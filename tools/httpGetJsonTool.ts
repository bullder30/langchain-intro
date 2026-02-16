import { tool } from "@langchain/core/tools";
import { z } from "zod";

export const httpGetJsonTool = tool(
  async ({ url, timeoutMs }) => {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs ?? 10_000);

    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });

      const text = await res.text();

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 500)}`);
      }

      try {
        return JSON.parse(text);
      } catch (e: any) {
        throw new Error(`Réponse non-JSON (début): ${text.slice(0, 200)}`);
      }
    } catch (e: any) {
      // Normalise toutes les erreurs en Error avec message
      const msg =
        e?.name === "AbortError"
          ? `Timeout après ${timeoutMs ?? 10_000}ms`
          : e?.message ?? String(e);

      throw new Error(`http_get_json failed: ${msg}`);
    } finally {
      clearTimeout(t);
    }
  },
  {
    name: "http_get_json",
    description:
      "Appelle une URL HTTP GET et retourne le JSON. Utiliser uniquement pour des URLs fournies par l'utilisateur.",
    schema: z.object({
      url: z.string().url(),
      timeoutMs: z.number().int().positive().optional(),
    }),
  }
);
