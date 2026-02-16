import "dotenv/config";

import { stdin as input, stdout as output } from "node:process";

import { ChatOpenAI } from "@langchain/openai";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { StructuredOutputParser } from "@langchain/core/output_parsers";
import { SystemMessage } from "@langchain/core/messages";
import readline from "node:readline/promises";
import { z } from "zod";

// ----- Schéma de sortie (à chaque tour) -----
const AssistantReplySchema = z.object({
  answer: z.string(),
  followUpQuestions: z.array(z.string()).min(1).max(3),
  confidence: z.number().min(0).max(1),
});

type AssistantReply = z.infer<typeof AssistantReplySchema>;

const model = new ChatOpenAI({
  model: "gpt-5.2",
  temperature: 0.9,
});

const parser = StructuredOutputParser.fromZodSchema(AssistantReplySchema);

const system = new SystemMessage(
  [
    "Tu es un assistant pédagogique concis.",
    "Tu réponds en français.",
    "Tu DOIS produire une réponse STRICTEMENT au format demandé.",
    parser.getFormatInstructions(),
  ].join("\n")
);

const prompt = ChatPromptTemplate.fromMessages([
  system,
  [
    "user",
    [
      "Contexte de la conversation (résumé) :",
      "{history}",
      "",
      "Message utilisateur : {userMessage}",
      "",
      "Réponds au format JSON demandé.",
    ].join("\n"),
  ],
]);

// ----- Mémoire simple : on stocke une version courte des échanges -----
const history: string[] = [];
const HISTORY_MAX_CHARS = 2500;

// ----- Utilitaire : tronquer l’historique -----
function getHistoryText(): string {
  const joined = history.join("\n");
  if (joined.length <= HISTORY_MAX_CHARS) return joined;
  return joined.slice(joined.length - HISTORY_MAX_CHARS);
}

// ----- Repair mode : retry contrôlé -----
async function invokeWithRepair(userMessage: string): Promise<AssistantReply> {
  const chain = prompt.pipe(model).pipe(parser);

  try {
    return (await chain.invoke({
      history: getHistoryText(),
      userMessage,
    })) as AssistantReply;
  } catch (err: any) {
    // 1er échec : on demande au modèle de corriger sa sortie
    const repairSystem = new SystemMessage(
      [
        "Tu as renvoyé une sortie invalide.",
        "Renvoie UNIQUEMENT un JSON valide qui respecte strictement le schéma.",
        "Aucun texte hors JSON.",
        parser.getFormatInstructions(),
      ].join("\n")
    );

    const repairPrompt = ChatPromptTemplate.fromMessages([
      repairSystem,
      [
        "user",
        [
          "Historique :",
          "{history}",
          "",
          "Message utilisateur : {userMessage}",
          "",
          "IMPORTANT: renvoie seulement un JSON valide.",
        ].join("\n"),
      ],
    ]);

    const repairChain = repairPrompt.pipe(model).pipe(parser);

    return (await repairChain.invoke({
      history: getHistoryText(),
      userMessage,
    })) as AssistantReply;
  }
}

async function main() {
  const rl = readline.createInterface({ input, output });

  console.log("🤖 Chat LangChain CLI — tape 'exit' pour quitter.\n");

  while (true) {
    const userMessage = (await rl.question("👤 Toi: ")).trim();
    if (!userMessage) continue;
    if (userMessage.toLowerCase() === "exit") break;

    const reply = await invokeWithRepair(userMessage);

    console.log("\n🤖 Assistant:", reply.answer);
    console.log("🔎 Confiance:", reply.confidence);
    console.log("➡️ Questions:", reply.followUpQuestions.map((q) => `- ${q}`).join("\n"));
    console.log("");

    // Update mémoire
    history.push(`User: ${userMessage}`);
    history.push(`Assistant: ${reply.answer}`);
  }

  rl.close();
}

main().catch(console.error);
