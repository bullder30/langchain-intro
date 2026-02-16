import "dotenv/config";

import { ChatOpenAI } from "@langchain/openai";
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";

async function main() {
  const model = new ChatOpenAI({
    model: "gpt-4.1-mini",
    temperature: 0.9,
    // apiKey: process.env.OPENAI_API_KEY, // optionnel si OPENAI_API_KEY est dans l'env
  });

  const prompt = new PromptTemplate({
    template:
      "Tu es un assistant pédagogique. Explique-moi {topic} pour un niveau {level} en termes simples.",
    inputVariables: ["topic", "level"],
  });

  const chain = prompt.pipe(model).pipe(new StringOutputParser());

  const response = await chain.invoke({ topic: "ce qu'est un LLM", level: "neural network" });

  console.log("\nRéponse:\n", response);
}

main().catch(console.error);
