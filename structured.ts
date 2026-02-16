import "dotenv/config";

import { ChatOpenAI } from "@langchain/openai";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { StructuredOutputParser } from "@langchain/core/output_parsers";
import { SystemMessage } from "@langchain/core/messages";
import { z } from "zod";

const ExplanationSchema = z.object({
  topic: z.string(),
  level: z.enum(["debutant", "intermediaire", "expert"]),
  summary: z.string(),
  examples: z.array(z.string()).min(2).max(5),
  quiz: z.object({
    question: z.string(),
    choices: z.array(z.string()).length(4),
    answerIndex: z.number().int().min(0).max(3),
  }),
});

type Explanation = z.infer<typeof ExplanationSchema>;

async function main() {
  const model = new ChatOpenAI({
    model: "gpt-5.2",
    temperature: 0.9,
  });

  const parser = StructuredOutputParser.fromZodSchema(ExplanationSchema);

  // ✅ System message "brut" (pas de templating, donc pas de crash avec { })
  const system = new SystemMessage([
    "Tu es un formateur technique.",
    "Tu dois répondre STRICTEMENT au format demandé.",
    "Si tu ne sais pas, indique-le dans summary mais respecte le format.",
    parser.getFormatInstructions(),
  ].join("\n"));

  // ✅ Le template ne contient QUE des variables simples {topic} {level}
  const prompt = ChatPromptTemplate.fromMessages([
    system,
    ["user", "Explique le sujet suivant: {topic}\nNiveau: {level}\nContraintes: donne 2 à 5 exemples concrets."],
  ]);

  const chain = prompt.pipe(model).pipe(parser);

  const result = (await chain.invoke({
    topic: "les embeddings",
    level: "debutant",
  })) as Explanation;

  console.log("\n✅ Objet typé et validé :\n");
  console.dir(result, { depth: null });
}

main().catch(console.error);
