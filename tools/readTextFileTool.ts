import { readFile } from "node:fs/promises";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

export const readTextFileTool = tool(
  async ({ path, maxChars }) => {
    const buf = await readFile(path, "utf-8");
    const limit = maxChars ?? 20000;

    if (buf.length <= limit) return buf;
    return buf.slice(0, limit) + "\n... (truncated)";
  },
  {
    name: "read_text_file",
    description:
      "Lit un fichier texte local (TypeScript, JSON, Markdown...) et retourne son contenu (tronqué si nécessaire).",
    schema: z.object({
      path: z.string().min(1),
      maxChars: z.number().int().positive().optional(),
    }),
  }
);
