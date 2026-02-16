import "dotenv/config";

import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { AgentOutput, AgentOutputSchema } from "./types.js";

import { ChatOpenAI } from "@langchain/openai";
import { StructuredOutputParser } from "@langchain/core/output_parsers";
import { TOOL_REGISTRY, type ToolName } from "./tools.js";

import { BASE_LLM_PARAMS, DEFAULT_MAX_RETRIES } from "./llmConfig.js";

import { classifyIntent } from "./intentRouter.js";
import {
  extractToolCalls,
  isAbortError,
  nowMs,
  normalizeToolCall,
  readEnvInt,
  safeJsonStringify,
  safeParseWithExtraction,
  truncateForLogs,
  type ToolCall,
  withTimeout,
} from "./utils.js";

const parser = StructuredOutputParser.fromZodSchema(AgentOutputSchema);

const DEBUG_AGENT = process.env.DEBUG_AGENT === "1";

// Limits to avoid polluting the model context with huge tool outputs.
// These caps only affect what is sent back to the LLM (ToolMessages + fallback context),
// not what is stored in `usedTools`.
const TOOL_MESSAGE_MAX_CHARS = readEnvInt("AGENT_TOOL_MESSAGE_MAX_CHARS", 4000);
const TOOL_HISTORY_MAX_CHARS = readEnvInt("AGENT_TOOL_HISTORY_MAX_CHARS", 8000);

function shrinkJsonForModel(payload: unknown, maxChars: number) {
  const raw = safeJsonStringify(payload);
  if (raw.length <= maxChars) return raw;

  const previewMax = Math.max(200, Math.floor(maxChars * 0.8));
  return safeJsonStringify({
    truncated: true,
    originalLength: raw.length,
    preview: truncateForLogs(raw, previewMax),
  });
}

// --- LLM singletons ---
// Keep models and caches at module scope to avoid recreating them on every turn
// (lower latency, stable behavior in long-running CLI sessions).
const llmWithTools = new ChatOpenAI({
  ...BASE_LLM_PARAMS,
  maxRetries: DEFAULT_MAX_RETRIES,
  // Note: tools are optional by default; we may override tool_choice below.
}).bindTools(Object.values(TOOL_REGISTRY));

// Variant that tries to force at least one tool call.
// LangChain/OpenAI support `tool_choice`; typing may vary across versions.
const llmWithToolsRequired = new ChatOpenAI({
  ...BASE_LLM_PARAMS,
  maxRetries: DEFAULT_MAX_RETRIES,
}).bindTools(Object.values(TOOL_REGISTRY), {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tool_choice: "required" as any,
} as any);

const llmNoTools = new ChatOpenAI({
  ...BASE_LLM_PARAMS,
  maxRetries: DEFAULT_MAX_RETRIES,
});

// Cache for forced-tool variants (one per tool name).
const forcedToolModelCache = new Map<string, any>();
const getLlmWithForcedTool = (toolName: string) => {
  const cached = forcedToolModelCache.get(toolName);
  if (cached) return cached;

  const m = new ChatOpenAI({
    ...BASE_LLM_PARAMS,
    maxRetries: DEFAULT_MAX_RETRIES,
  }).bindTools(Object.values(TOOL_REGISTRY), {
    // OpenAI-style tool_choice for a specific tool.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool_choice: { type: "function", function: { name: toolName } } as any,
  } as any);

  forcedToolModelCache.set(toolName, m);
  return m;
};

/**
 * Contexte d'exécution partagé entre les 2 phases :
 * - `decideAndAct()` : décide si on utilise des tools, exécute la boucle tool-calls
 * - `verbalizeResult()` : transforme le résultat en `AgentOutput` (parse/repair/fallback)
 *
 * L'idée est d'éviter un énorme `invokeAgent()` monolithique :
 * on garde une séparation nette entre "agir" (tools) et "verbaliser" (JSON final).
 */
type DecideAndActContext = {
  /** Message système racine (contrat JSON + format instructions). */
  system: SystemMessage;

  /** Décision du routeur d'intention (phase 0): tools ou non, toolHint éventuel. */
  decision: Awaited<ReturnType<typeof classifyIntent>>;

  /** Historique complet des messages envoyés au modèle (inclut ToolMessages). */
  messages: (SystemMessage | HumanMessage | AIMessage | ToolMessage)[];

  /** Journal d'exécution des tools réellement appelées (source de vérité). */
  usedTools: AgentOutput["usedTools"];

  /** Helper d'invocation LLM (gère tool_choice, timeouts, fallback forced-tool). */
  invokeLlm: (
    msgs: (SystemMessage | HumanMessage | AIMessage | ToolMessage)[]
  ) => Promise<AIMessage>;

  /** Construit un AbortSignal de timeout (0 => pas de timeout). */
  makeSignal: (ms: number) => AbortSignal | undefined;

  /** Timeout global côté modèle, configuré par `AGENT_LLM_TIMEOUT_MS`. */
  LLM_TIMEOUT_MS: number;

  /** Max steps de la boucle agent (réduit si tools non nécessaires). */
  MAX_STEPS: number;

  /** Modèle bindé avec tools (tool_choice auto). */
  llmWithTools: any;

  /** Modèle sans tools, utilisé pour les requêtes simples. */
  llmNoTools: any;
};

/**
 * Résultat de `decideAndAct()` :
 * - `timeout` : on renvoie déjà un `AgentOutput` prêt à afficher
 * - `model_reply` : le modèle a rendu une réponse "finale" à parser/réparer
 * - `exhausted` : la boucle a consommé ses steps -> on passe au fallback final
 */
type DecideAndActResult =
  | { kind: "timeout"; output: AgentOutput }
  | { kind: "model_reply"; context: DecideAndActContext; content: string }
  | { kind: "exhausted"; context: DecideAndActContext };

/**
 * Phase "décision + action":
 * - route l'intention (tools ou non, toolHint)
 * - exécute la boucle agent (LLM -> tool_calls -> tools -> ToolMessages)
 * - retourne soit une réponse modèle à verbaliser, soit un état "exhausted".
 */
async function decideAndAct(
  userText: string,
  historySummary: string
): Promise<DecideAndActResult> {
  const system = new SystemMessage(
    [
      "Tu es un assistant technique.",
      "Tu peux utiliser des tools pour obtenir des résultats exacts.",
      "Tu ne dois jamais inventer de chiffres.",
      "IMPORTANT: Réponds UNIQUEMENT avec un objet JSON valide. Pas de markdown, pas de ```.",
      "IMPORTANT: Le champ answer est une string (tu peux inclure du code dedans), mais le JSON global doit rester valide.",
      parser.getFormatInstructions(),
    ].join("\n")
  );

  const messages: (SystemMessage | HumanMessage | AIMessage | ToolMessage)[] = [
    system,
    new HumanMessage(
      [
        "Contexte résumé :",
        historySummary || "(aucun)",
        "",
        "Message utilisateur :",
        userText,
      ].join("\n")
    ),
  ];

  const usedTools: AgentOutput["usedTools"] = [];
  // Configurable via env (ms). Mets 0 pour désactiver le timeout.
  // Ex: AGENT_LLM_TIMEOUT_MS=180000 (3 min)
  const LLM_TIMEOUT_MS = readEnvInt("AGENT_LLM_TIMEOUT_MS", 120_000);
  const TOOL_TIMEOUT_MS = readEnvInt("AGENT_TOOL_TIMEOUT_MS", 30_000);

  // --- Phase 0: intent routing (tiny JSON, temperature=0) ---
  const decision = await classifyIntent({
    userText,
    historySummary,
    timeoutMs: Math.min(LLM_TIMEOUT_MS, 20_000),
    availableTools: Object.keys(TOOL_REGISTRY),
  });

  if (DEBUG_AGENT) {
    console.log("[agent] intent_decision", decision);
  }

  const toolHint =
    decision.shouldUseTool &&
    typeof decision.toolHint === "string" &&
    decision.toolHint in TOOL_REGISTRY
      ? decision.toolHint
      : undefined;

  const MAX_STEPS = decision.shouldUseTool ? 3 : 1;
  const makeSignal = (ms: number) => (ms > 0 ? AbortSignal.timeout(ms) : undefined);

  const invokeLlm = async (
    msgs: (SystemMessage | HumanMessage | AIMessage | ToolMessage)[]
  ) => {
    const signal = makeSignal(LLM_TIMEOUT_MS);

    // If tools are needed, we can force a tool call initially,
    // but we must allow a final JSON answer later.
    const modelToUse = decision.shouldUseTool
      ? usedTools.length === 0
        ? toolHint
          ? getLlmWithForcedTool(toolHint)
          : llmWithToolsRequired
        : llmWithTools
      : llmNoTools;

    if (decision.shouldUseTool && usedTools.length === 0 && DEBUG_AGENT) {
      console.log("[agent] tool_choice", toolHint ? { forced: toolHint } : "required");
    }

    try {
      return (await modelToUse.invoke(
        msgs,
        signal ? { signal } : undefined
      )) as AIMessage;
    } catch (err) {
      // If the forced-tool tool_choice is not supported by the backend/version,
      // fall back to the generic "required" behavior.
      if (decision.shouldUseTool && usedTools.length === 0 && toolHint) {
        return (await llmWithToolsRequired.invoke(
          msgs,
          signal ? { signal } : undefined
        )) as AIMessage;
      }
      throw err;
    }
  };

  if (!decision.shouldUseTool) {
    // Ajoute une contrainte explicite (même si aucune tool n'est bindée)
    // pour éviter les réponses qui "parlent" d'outils.
    messages.splice(
      1,
      0,
      new SystemMessage(
        "IMPORTANT: Ne propose pas d'appeler des tools. Réponds directement."
      )
    );
  }

  if (decision.shouldUseTool) {
    // Important: binding tools does NOT force the model to call them.
    // We add a strict instruction so arithmetic / exact tasks actually go through tools.
    messages.splice(
      1,
      0,
      new SystemMessage(
        [
          "IMPORTANT: Quand tu as besoin d'exactitude, tu DOIS utiliser les tools.",
          "- Pour tout calcul numérique, utilise la tool `calculate` (tu peux l'appeler plusieurs fois).",
          "- Ne fais aucun calcul mental : décompose l'expression en opérations simples.",
          "- Interprète 'x' comme une multiplication.",
          toolHint
            ? `- Hint: si une tool est nécessaire, commence par appeler: ${toolHint}`
            : "",
        ].join("\n")
      )
    );
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    let ai: AIMessage;
    try {
      ai = await invokeLlm(messages);
    } catch (err: any) {
      if (isAbortError(err)) {
        return {
          kind: "timeout",
          output: {
            answer:
              "La requête vers le modèle a expiré (timeout). " +
              "Augmente AGENT_LLM_TIMEOUT_MS (ex: 180000) ou réessaie.",
            usedTools,
            confidence: 0,
          },
        };
      }
      throw err;
    }
    messages.push(ai);

    const toolCalls = extractToolCalls(ai) as ToolCall[];

    // ✅ Behavioral guard: if tools are required but the model didn't call any,
    // refuse the answer and force a tool call (independent from tool_choice support).
    if (decision.shouldUseTool && usedTools.length === 0 && toolCalls.length === 0) {
      messages.push(
        new HumanMessage(
          [
            "Tu DOIS commencer par appeler une tool.",
            "N'écris pas de réponse finale tant qu'aucune tool n'a été utilisée.",
            toolHint ? `Commence par appeler: ${toolHint}` : "",
          ]
            .filter(Boolean)
            .join("\n")
        )
      );
      continue;
    }

    // ✅ Si pas de tool call -> on verbalise la réponse finale (parse + repair)
    if (!toolCalls.length) {
      const content =
        typeof ai.content === "string" ? ai.content : JSON.stringify(ai.content);

      return {
        kind: "model_reply",
        context: {
          system,
          decision,
          messages,
          usedTools,
          invokeLlm,
          makeSignal,
          LLM_TIMEOUT_MS,
          MAX_STEPS,
          llmWithTools,
          llmNoTools,
        },
        content,
      };
    }

    for (let i = 0; i < toolCalls.length; i++) {
      const normalized = normalizeToolCall(toolCalls[i], `call_${step}_${i}`);
      const started = nowMs();
      const name = normalized.name;
      const args = normalized.args;

      if (DEBUG_AGENT) {
        console.log("[agent] tool_call", { id: normalized.id, name, args });
      }

      if (!name || !(name in TOOL_REGISTRY)) {
        const durationMs = nowMs() - started;
        const error = `Tool non autorisée: ${name || "(missing name)"}`;

        usedTools.push({
          name: name || "",
          args,
          ok: false,
          error,
          durationMs,
        });

        messages.push(
          new ToolMessage({
            tool_call_id: normalized.id,
            content: shrinkJsonForModel({ error }, TOOL_MESSAGE_MAX_CHARS),
          })
        );

        continue;
      }

      const tool = TOOL_REGISTRY[name as ToolName];

      try {
        const result = await withTimeout(
          (tool as any).invoke(args),
          TOOL_TIMEOUT_MS,
          `tool:${name}`
        );
        const durationMs = nowMs() - started;

        usedTools.push({
          name,
          args,
          ok: true,
          result,
          durationMs,
        });

        messages.push(
          new ToolMessage({
            tool_call_id: normalized.id,
            content: shrinkJsonForModel({ result }, TOOL_MESSAGE_MAX_CHARS),
          })
        );
      } catch (e: any) {
        const durationMs = nowMs() - started;
        const error = e?.message ?? String(e);

        usedTools.push({
          name,
          args,
          ok: false,
          error,
          durationMs,
        });

        messages.push(
          new ToolMessage({
            tool_call_id: normalized.id,
            content: shrinkJsonForModel({ error }, TOOL_MESSAGE_MAX_CHARS),
          })
        );
      }
    }
  }

  return {
    kind: "exhausted",
    context: {
      system,
      decision,
      messages,
      usedTools,
      invokeLlm,
      makeSignal,
      LLM_TIMEOUT_MS,
      MAX_STEPS,
      llmWithTools,
      llmNoTools,
    },
  };
}

/**
 * Phase "verbalisation":
 * - tente de parser la réponse en JSON (AgentOutput)
 * - si parsing échoue : 1 à 2 passes de repair
 * - si la boucle agent s'est épuisée : fallback final (sans tools) + parse
 */
async function verbalizeResult(result: DecideAndActResult): Promise<AgentOutput> {
  if (result.kind === "timeout") {
    return result.output;
  }

  const invokeNoTools = async (
    context: DecideAndActContext,
    msgs: (SystemMessage | HumanMessage | AIMessage | ToolMessage)[]
  ) => {
    const signal = context.makeSignal(context.LLM_TIMEOUT_MS);
    return (await context.llmNoTools.invoke(
      msgs,
      signal ? { signal } : undefined
    )) as AIMessage;
  };

  if (result.kind === "model_reply") {
    const { context, content } = result;

    try {
      const parsed = (await safeParseWithExtraction(parser, content)) as AgentOutput;
      return { ...parsed, usedTools: context.usedTools };
    } catch (e: any) {
      const parseError = e?.message ? String(e.message) : "parse_error";

      // Repair: on force une réponse JSON strict
      let repair: AIMessage;
      try {
        // Note: repairs are formatting-only; force a no-tools model to avoid tool_calls.
        repair = await invokeNoTools(context, [
          context.system,
          new HumanMessage(
            [
              "Ta réponse précédente n'était pas un JSON valide au format requis.",
              "Renvoie UNIQUEMENT un JSON valide conforme au schéma.",
              "Aucun texte, aucun markdown, aucun ```.",
              "N'utilise jamais '...' ou de placeholders.",
              "",
              `Erreur de parsing: ${parseError}`,
              "",
              "Réponse précédente :",
              truncateForLogs(content),
            ].join("\n")
          ),
        ]);
      } catch (err: any) {
        if (isAbortError(err)) {
          return {
            answer:
              "Timeout pendant la phase de repair JSON. " +
              "Augmente AGENT_LLM_TIMEOUT_MS (ex: 180000) ou réessaie.",
            usedTools: context.usedTools,
            confidence: 0,
          };
        }
        throw err;
      }

      const repairContent =
        typeof (repair as any).content === "string"
          ? (repair as any).content
          : JSON.stringify((repair as any).content);

      try {
        const parsed =
          (await safeParseWithExtraction(parser, repairContent)) as AgentOutput;
        return { ...parsed, usedTools: context.usedTools };
      } catch {
        // 2e réparation: on insiste une dernière fois sur le JSON strict.
        let repair2: AIMessage;
        try {
          repair2 = await invokeNoTools(context, [
            context.system,
            new HumanMessage(
              [
                "Tu n'as toujours pas respecté le format JSON demandé.",
                "Renvoie UNIQUEMENT un objet JSON valide conforme au schéma.",
                "Aucun texte, aucun markdown, aucun ```.",
                "N'utilise jamais '...' ou de placeholders.",
                "",
                "Réponse invalide précédente :",
                truncateForLogs(repairContent),
              ].join("\n")
            ),
          ]);
        } catch (err: any) {
          if (isAbortError(err)) {
            return {
              answer:
                "Timeout pendant la 2e phase de repair JSON. " +
                "Augmente AGENT_LLM_TIMEOUT_MS (ex: 180000) ou réessaie.",
              usedTools: context.usedTools,
              confidence: 0,
            };
          }
          throw err;
        }

        const repair2Content =
          typeof (repair2 as any).content === "string"
            ? (repair2 as any).content
            : JSON.stringify((repair2 as any).content);

        try {
          const parsed =
            (await safeParseWithExtraction(parser, repair2Content)) as AgentOutput;
          return { ...parsed, usedTools: context.usedTools };
        } catch {
          // Fallback ultime: on renvoie un JSON valide côté code.
          return {
            answer:
              "Impossible d'obtenir une sortie JSON valide du modèle. " +
              "Voici la réponse brute (tronquée) :\n" +
              truncateForLogs(repair2Content),
            usedTools: context.usedTools,
            confidence: 0,
          };
        }
      }
    }
  }

  // result.kind === "exhausted"
  const { context } = result;

  // Fallback pro: forcer une réponse finale JSON sans appeler de tools.
  let fallback: AIMessage;
  try {
    // IMPORTANT: use a no-tools model so the response cannot request tool_calls.
    // Also keep the full context (question + prior tool calls/messages) so the final
    // answer stays on-topic.
    fallback = await invokeNoTools(context, [
      ...context.messages,
      new HumanMessage(
        [
          "Tu dois maintenant fournir la réponse finale au format JSON demandé.",
          "IMPORTANT: n'appelle plus aucune tool.",
          "Historique des tools exécutées (source de vérité):",
          shrinkJsonForModel(context.usedTools, TOOL_HISTORY_MAX_CHARS),
        ].join("\n")
      ),
    ]);
  } catch (err: any) {
    if (isAbortError(err)) {
      return {
        answer:
          "Timeout pendant le fallback final. " +
          "Augmente AGENT_LLM_TIMEOUT_MS (ex: 180000) ou réessaie.",
        usedTools: context.usedTools,
        confidence: 0,
      };
    }
    throw err;
  }

  const fallbackContent =
    typeof (fallback as any).content === "string"
      ? (fallback as any).content
      : JSON.stringify((fallback as any).content);

  try {
    const parsed = (await safeParseWithExtraction(parser, fallbackContent)) as AgentOutput;
    return { ...parsed, usedTools: context.usedTools };
  } catch {
    return {
      answer:
        "Le fallback final n'a pas pu être parsé en JSON valide. Réponse brute (tronquée) :\n" +
        truncateForLogs(fallbackContent),
      usedTools: context.usedTools,
      confidence: 0,
    };
  }
}

export async function invokeAgent(
  userText: string,
  historySummary: string
): Promise<AgentOutput> {
  const act = await decideAndAct(userText, historySummary);
  return verbalizeResult(act);
}
