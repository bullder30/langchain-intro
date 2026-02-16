import "dotenv/config";

import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";

import { ChatOpenAI } from "@langchain/openai";
import { StructuredOutputParser } from "@langchain/core/output_parsers";
import { calculateTool } from "./tools/calculateTool.js";
import { z } from "zod";

// ✅ Sortie structurée (prête UI)
const FinalSchema = z.object({
  answer: z.string(),
  usedTools: z.array(
    z.object({
      name: z.string(),
      args: z.any(),
      ok: z.boolean(),
      result: z.any().optional(),
      error: z.string().optional(),
      durationMs: z.number().int().nonnegative(),
    })
  ),
  confidence: z.number().min(0).max(1),
});

type FinalOutput = z.infer<typeof FinalSchema>;
const finalParser = StructuredOutputParser.fromZodSchema(FinalSchema);

// ✅ Allowlist des tools
const TOOL_REGISTRY = {
  calculate: calculateTool,
} as const;

type ToolName = keyof typeof TOOL_REGISTRY;

function nowMs() {
  return Date.now();
}

function extractToolCalls(ai: AIMessage) {
  // Compat multi-versions
  const anyAi = ai as any;
  return (
    anyAi.tool_calls ??
    anyAi.additional_kwargs?.tool_calls ??
    anyAi.kwargs?.tool_calls ??
    []
  );
}

async function runToolCall(call: any) {
  const name: string = call?.name;
  const id: string = call?.id;
  const args: any = call?.args ?? {};

  const started = nowMs();

  if (!(name in TOOL_REGISTRY)) {
    const durationMs = nowMs() - started;
    return {
      toolMessage: new ToolMessage({
        tool_call_id: id,
        content: JSON.stringify({ error: `Tool non autorisée: ${name}` }),
      }),
      log: {
        name,
        args,
        ok: false,
        error: `Tool non autorisée: ${name}`,
        durationMs,
      },
    };
  }

  const tool = TOOL_REGISTRY[name as ToolName];

  try {
    // invoke() valide via le schema Zod défini dans la tool
    const result = await tool.invoke(args);
    const durationMs = nowMs() - started;

    return {
      toolMessage: new ToolMessage({
        tool_call_id: id,
        content: JSON.stringify({ result }),
      }),
      log: {
        name,
        args,
        ok: true,
        result,
        durationMs,
      },
    };
  } catch (e: any) {
    const durationMs = nowMs() - started;
    const msg = e?.message ?? String(e);

    return {
      toolMessage: new ToolMessage({
        tool_call_id: id,
        content: JSON.stringify({ error: msg }),
      }),
      log: {
        name,
        args,
        ok: false,
        error: msg,
        durationMs,
      },
    };
  }
}

async function invokeWithManualTools(userText: string): Promise<FinalOutput> {
  const llm = new ChatOpenAI({
    model: "gpt-4.1-mini",
    temperature: 0,
    streaming: false, // ✅ évite ton bug de streaming
  }).bindTools(Object.values(TOOL_REGISTRY));

  // On demande une sortie finale JSON strictement validable
  const system = new SystemMessage(
    [
      "Tu es un assistant technique.",
      "Utilise les tools quand nécessaire.",
      "Tu ne dois pas inventer de résultats numériques : utilise les tools.",
      "Quand tu donnes la réponse finale, respecte STRICTEMENT le format demandé.",
      finalParser.getFormatInstructions(),
    ].join("\n")
  );

  const messages: (SystemMessage | HumanMessage | AIMessage | ToolMessage)[] = [
    system,
    new HumanMessage(userText),
  ];

  const usedTools: FinalOutput["usedTools"] = [];

  const MAX_STEPS = 3;

  for (let step = 0; step < MAX_STEPS; step++) {
    const ai = (await llm.invoke(messages)) as AIMessage;
    messages.push(ai);

    const toolCalls = extractToolCalls(ai);

    // ✅ Si pas de tool call -> on tente de parser la réponse finale
    if (!toolCalls.length) {
      // Le modèle doit sortir le JSON final ici
      const content =
        typeof ai.content === "string" ? ai.content : JSON.stringify(ai.content);
      try {
        const parsed = (await finalParser.parse(content)) as FinalOutput;
        // On injecte les logs tools qu’on a réellement exécutées (source de vérité)
        return { ...parsed, usedTools };
      } catch {
        // Si le modèle a répondu en texte, on force une dernière passe "format strict"
        const formatFix = await llm.invoke([
          system,
          new HumanMessage(
            [
              "Ta réponse précédente n'était pas au format attendu.",
              "Réponds à nouveau en respectant STRICTEMENT le JSON demandé.",
              "Voici ta réponse précédente :",
              content,
              "",
              "Important: ne mets aucun texte hors JSON.",
            ].join("\n")
          ),
        ]);

        const fixedContent =
          typeof (formatFix as any).content === "string"
            ? (formatFix as any).content
            : JSON.stringify((formatFix as any).content);

        const parsed = (await finalParser.parse(fixedContent)) as FinalOutput;
        return { ...parsed, usedTools };
      }
    }

    // ✅ Exécuter tous les tool calls (allowlist + logs)
    const toolMessages: ToolMessage[] = [];
    for (const call of toolCalls) {
      const { toolMessage, log } = await runToolCall(call);
      usedTools.push(log);
      toolMessages.push(toolMessage);
    }

    messages.push(...toolMessages);
    // Puis boucle: le modèle verra les ToolMessages et décidera soit d'appeler d'autres tools, soit de finaliser.
  }

  // Si on sort de la boucle sans réponse finale, on force une réponse finale.
  const fallback = await llm.invoke([
    system,
    new HumanMessage(
      [
        "Tu dois maintenant fournir la réponse finale au format JSON demandé.",
        "Ne fais plus d'appels d'outils.",
        "Historique des tools déjà exécutées:",
        JSON.stringify(usedTools),
      ].join("\n")
    ),
  ]);

  const fallbackContent =
    typeof (fallback as any).content === "string"
      ? (fallback as any).content
      : JSON.stringify((fallback as any).content);

  const parsed = (await finalParser.parse(fallbackContent)) as FinalOutput;
  return { ...parsed, usedTools };
}

async function main() {
  const out = await invokeWithManualTools(
    "Calcule 12 * 4 puis explique le résultat simplement."
  );
  console.dir(out, { depth: null });
}

main().catch(console.error);
