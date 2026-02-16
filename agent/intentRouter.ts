import {
  AIMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { BASE_LLM_PARAMS, ROUTER_MAX_RETRIES } from "./llmConfig.js";
import { safeParseWithExtraction, truncateForLogs } from "./utils.js";

import { ChatOpenAI } from "@langchain/openai";
import { StructuredOutputParser } from "@langchain/core/output_parsers";
import { z } from "zod";

/**
 * Phase 0 router output: tiny JSON, temperature=0.
 * - `intent` helps the caller shape the response (answer/explain/code)
 * - `shouldUseTool` decides whether binding tools is worth it
 * - `toolHint` (optional) suggests which tool should be used first
 */
export const IntentDecisionSchema = z.object({
  intent: z.enum(["answer", "tool", "explain", "code"]),
  shouldUseTool: z.boolean(),
  toolHint: z.string().optional(),
});

export type IntentDecision = z.infer<typeof IntentDecisionSchema>;

const intentParser = StructuredOutputParser.fromZodSchema(IntentDecisionSchema);

export type ClassifyIntentInput = {
  userText: string;
  historySummary: string;
  timeoutMs: number;
  model?: string;
  availableTools: string[];
};

/**
 * Best-effort intent classifier. In doubt, it returns `shouldUseTool=true`
 * (favor correctness/safety over minimal calls).
 */
export async function classifyIntent(input: ClassifyIntentInput): Promise<IntentDecision> {
  const routerLlm = new ChatOpenAI({
    ...BASE_LLM_PARAMS,
    model: input.model ?? BASE_LLM_PARAMS.model,
    maxRetries: ROUTER_MAX_RETRIES,
  });

  const routerSystem = new SystemMessage(
    [
      "Tu es un routeur d'intention ultra fiable.",
      "Réponds UNIQUEMENT avec un objet JSON valide. Aucun texte. Aucun markdown.",
      "intent ∈ {answer, tool, explain, code}.",
      "shouldUseTool = true uniquement si une tool est nécessaire pour être exact (calcul, lecture fichier, requête HTTP, etc).",
      "toolHint (optionnel) = le nom exact de la tool la plus adaptée si shouldUseTool=true.",
      `Tools disponibles: ${input.availableTools.join(", ")}.`,
      intentParser.getFormatInstructions(),
    ].join("\n")
  );

  const routerMessages: (SystemMessage | HumanMessage)[] = [
    routerSystem,
    new HumanMessage(
      [
        "Contexte résumé :",
        input.historySummary || "(aucun)",
        "",
        "Message utilisateur :",
        input.userText,
      ].join("\n")
    ),
  ];

  const signal = input.timeoutMs > 0 ? AbortSignal.timeout(input.timeoutMs) : undefined;

  let ai: AIMessage;
  try {
    ai = (await routerLlm.invoke(
      routerMessages,
      signal ? { signal } : undefined
    )) as AIMessage;
  } catch {
    return { intent: "answer", shouldUseTool: true };
  }

  const content =
    typeof ai.content === "string" ? ai.content : JSON.stringify(ai.content);

  try {
    return (await safeParseWithExtraction(intentParser, content)) as IntentDecision;
  } catch (e: any) {
    const parseError = e?.message ? String(e.message) : "parse_error";

    // One repair attempt (tiny schema)
    let repair: AIMessage;
    try {
      repair = (await routerLlm.invoke(
        [
          routerSystem,
          new HumanMessage(
            [
              "Ta réponse précédente n'était pas un JSON valide au format requis.",
              "Renvoie UNIQUEMENT un JSON valide conforme au schéma.",
              "Aucun texte. Aucun markdown.",
              "",
              `Erreur de parsing: ${parseError}`,
              "",
              "Réponse précédente :",
              truncateForLogs(content, 800),
            ].join("\n")
          ),
        ],
        signal ? { signal } : undefined
      )) as AIMessage;
    } catch {
      return { intent: "answer", shouldUseTool: true };
    }

    const repairContent =
      typeof (repair as any).content === "string"
        ? (repair as any).content
        : JSON.stringify((repair as any).content);

    try {
      return (await safeParseWithExtraction(
        intentParser,
        repairContent
      )) as IntentDecision;
    } catch {
      return { intent: "answer", shouldUseTool: true };
    }
  }
}
