import "dotenv/config";

import { HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";

import { ChatOpenAI } from "@langchain/openai";
import { calculateTool } from "./tools/calculateTool.js";

async function main() {
  // IMPORTANT: streaming:false pour éviter le chemin _streamResponseChunks
  const llm = new ChatOpenAI({
    model: "gpt-4.1-mini",
    temperature: 0,
    streaming: false,
  }).bindTools([calculateTool]);

  const messages = [
    new SystemMessage(
      [
        "Tu es un assistant technique.",
        "Quand un calcul est nécessaire, utilise l'outil calculate.",
        "Ne fais jamais le calcul toi-même.",
      ].join("\n")
    ),
    new HumanMessage("Explique la multiplication de 12 par 15 et donne le résultat."),
  ];

  // 1) Le modèle décide s'il appelle un tool
  const ai = await llm.invoke(messages);

  // Si aucun tool call, on affiche directement
  const toolCalls = (ai as any).tool_calls ?? (ai as any).additional_kwargs?.tool_calls ?? [];
  if (!toolCalls.length) {
    console.log("\nRéponse:\n", ai.content);
    return;
  }

  // 2) Exécuter les tools demandées
  const toolMessages: ToolMessage[] = [];

  for (const call of toolCalls) {
    const toolName = call.name;
    const args = call.args ?? {};

    if (toolName !== "calculate") {
      toolMessages.push(
        new ToolMessage({
          tool_call_id: call.id,
          content: JSON.stringify({ error: `Tool inconnue: ${toolName}` }),
        })
      );
      continue;
    }

    const result = await calculateTool.invoke(args);

    toolMessages.push(
      new ToolMessage({
        tool_call_id: call.id,
        content: JSON.stringify({ result }),
      })
    );
  }

  // 3) On renvoie au modèle : son message + résultats tools
  const final = await llm.invoke([...messages, ai, ...toolMessages]);

  console.log("\nRéponse finale:\n", final.content);
}

main().catch(console.error);
