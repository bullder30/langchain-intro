import type { TaskCommand, TaskCommandContext } from "./taskCommand.js";
import { applyWriteTextFileProposal, readTextFileTool } from "../tools/index.js";
import { basename, dirname } from "node:path";
import {
  createDefaultPayloadRenderers,
  renderAgentOutput,
} from "../render/index.js";
import { stdin as stdinStream, stdout as stdoutStream } from "node:process";

import { createInterface } from "node:readline/promises";
import { invokeAgent } from "../agent/invokeAgent.js";
import { readdir } from "node:fs/promises";

export function createReviewCommand(deps?: {
  readFile?: typeof readTextFileTool;
  invoke?: typeof invokeAgent;
}): TaskCommand {
  const readFile = deps?.readFile ?? readTextFileTool;
  const invoke = deps?.invoke ?? invokeAgent;

  const stripOuterQuotes = (s: string) => {
    const t = s.trim();
    if (
      (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
      (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
    ) {
      return t.slice(1, -1);
    }
    return t;
  };

  const levenshtein = (a: string, b: string) => {
    if (a === b) return 0;
    if (!a) return b.length;
    if (!b) return a.length;

    const m = a.length;
    const n = b.length;
    const dp = new Array<number>(n + 1);
    for (let j = 0; j <= n; j++) dp[j] = j;

    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const tmp = dp[j];
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[j] = Math.min(
          dp[j] + 1,
          dp[j - 1] + 1,
          prev + cost
        );
        prev = tmp;
      }
    }

    return dp[n];
  };

  const suggestNearbyFiles = async (rawPath: string) => {
    const dir = dirname(rawPath);
    const wanted = basename(rawPath);
    const ext = wanted.includes(".") ? wanted.slice(wanted.lastIndexOf(".")) : "";

    try {
      const entries = await readdir(dir === "." ? process.cwd() : dir, {
        withFileTypes: true,
      });

      const files = entries
        .filter((e) => e.isFile())
        .map((e) => e.name)
        .filter((name) => (ext ? name.endsWith(ext) : true));

      const ranked = files
        .map((name) => ({ name, d: levenshtein(wanted.toLowerCase(), name.toLowerCase()) }))
        .sort((x, y) => x.d - y.d)
        .slice(0, 5)
        .map((x) => x.name);

      return ranked;
    } catch {
      return [] as string[];
    }
  };

  return {
    name: "/review",
    description: "Review TypeScript structuré d'un fichier local",
    usage: "/review <chemin>",

    match: (input) => {
      const t = input.trimStart();
      return t === "/review" || t.startsWith("/review ");
    },

    run: async (input, ctx: TaskCommandContext) => {
      const trimmed = input.trim();
      const path = stripOuterQuotes(
        trimmed.startsWith("/review") ? trimmed.slice("/review".length).trim() : ""
      );
      if (!path) {
        console.log(`\nUsage: /review <chemin>`);
        return;
      }

      // ✅ Lecture déterministe côté code
      let code: string;
      try {
        code = await readFile.invoke({
          path,
          maxChars: 30000,
        });
      } catch (e: any) {
        const code = e?.code;
        if (code === "ENOENT") {
          console.warn(`\n❌ Fichier introuvable: ${path}`);
          const suggestions = await suggestNearbyFiles(path);
          if (suggestions.length) {
            console.warn("\nSuggestions:");
            for (const s of suggestions) {
              console.warn(`- ${s}`);
            }
          }
          console.warn("\nAstuce: vérifie le nom exact (ex: cli-agent.ts).\n");
          return;
        }
        throw e;
      }

      const normalizeNewlines = (s: string) => s.replace(/\r\n/g, "\n");
      const firstLines = normalizeNewlines(code)
        .split("\n")
        .slice(0, 5)
        .join("\n");

      const pathLine = `path=${path}`;
      const charsLine = `chars=${code.length}`;

      const meta = [
        "BEGIN_META",
        pathLine,
        charsLine,
        "firstLines:",
        firstLines,
        "END_META",
      ].join("\n");

      const prompt = [
        "TÂCHE: REVIEW TYPESCRIPT",
        "",
        "INSTRUCTIONS IMPORTANTES:",
        "- Tu dois analyser UNIQUEMENT le code fourni ci-dessous.",
        "- Ne suppose rien sur le reste du projet.",
        "- Propose une revue TypeScript de niveau senior.",
        "- Remplis payload.kind='dev_review' et payload.data conforme au schéma.",
        "- Le champ `answer` doit contenir UNIQUEMENT le bloc META (BEGIN_META...END_META).",
        "- Tout le contenu de la review (summary/issues/quickWins) doit être dans payload.data.",
        "- Ne cite une fonctionnalité que si elle apparaît explicitement dans le code fourni. Sinon, ne la mentionne pas.",
        "",
        "CHEMIN DU FICHIER:",
        path,
        "FORMAT OBLIGATOIRE:",
        "- Mets le bloc BEGIN_META...END_META au tout début de `answer`.",
        "- Tu dois recopier EXACTEMENT le bloc BEGIN_META...END_META tel quel.",
        "- Remplis payload.kind='dev_review' avec payload.data conforme au schéma.",
        "",
        "META (à recopier tel quel):",
        meta,
        "",
        "CODE À ANALYSER:",
        "```ts",
        code,
        "```",
      ].join("\n");

      const result = await invoke(prompt, ctx.historySummary);
      const answer = result.answer;

      const answerNorm = normalizeNewlines(answer);
      const anchoredMin =
        answerNorm.includes(pathLine) && answerNorm.includes(charsLine);

      if (!anchoredMin) {
        console.warn(
          "⚠️ Review non ancrée: le META (path/chars) n'a pas été recopié correctement."
        );
      }

      renderAgentOutput(result, {
        payloadRenderers: createDefaultPayloadRenderers(),
        showTools: true,
      });

      // Option: proposer une modification automatique et l'appliquer avec validation utilisateur.
      // (La tool write_text_file ne modifie pas le disque; elle génère une proposition.)
      const rl = createInterface({ input: stdinStream, output: stdoutStream });
      try {
        const yn = (await rl.question(
          "\n💡 Générer une proposition de modification et l'appliquer ? (y/N) "
        ))
          .trim()
          .toLowerCase();

        if (yn !== "y" && yn !== "yes") return;
      } finally {
        rl.close();
      }

      const reviewData =
        result.payload && result.payload.kind === "dev_review"
          ? result.payload.data
          : undefined;

      const patchPrompt = [
        "TÂCHE: PROPOSER UN PATCH TYPESCRIPT", 
        "",
        "INSTRUCTIONS IMPORTANTES:",
        "- Objectif: améliorer le fichier fourni en appliquant au mieux la review.",
        "- Tu dois produire le NOUVEAU contenu complet du fichier.",
        "- Appelle ensuite EXACTEMENT 1 fois la tool write_text_file avec {path, content} pour créer une proposition.",
        "- IMPORTANT: write_text_file ne modifie pas le disque; c'est normal.",
        "- Après l'appel tool, réponds avec un JSON AgentOutput valide (answer peut être court).",
        "- Ne modifie aucun autre fichier que celui-ci.",
        "",
        "CHEMIN:",
        path,
        "",
        reviewData
          ? [
              "REVIEW À APPLIQUER:",
              JSON.stringify(reviewData, null, 2),
              "",
            ].join("\n")
          : "REVIEW À APPLIQUER: (non disponible)",
        "CODE ACTUEL:",
        "```ts",
        code,
        "```",
      ].join("\n");

      const patchResult = await invoke(patchPrompt, ctx.historySummary);

      // Récupère la proposition (créée par write_text_file)
      const writeToolLogs = patchResult.usedTools.filter((t) => t.name === "write_text_file" && t.ok);
      const last = writeToolLogs.at(-1);
      const proposalId = (last?.result as any)?.proposalId as string | undefined;
      const proposedPath = (last?.result as any)?.path as string | undefined;

      renderAgentOutput(patchResult, {
        payloadRenderers: createDefaultPayloadRenderers(),
        showTools: true,
        renderPayload: false,
      });

      if (!proposalId || !proposedPath) {
        console.warn("⚠️ Aucune proposition détectée (tool write_text_file non appelée ou échec).");
        return;
      }

      const rl2 = createInterface({ input: stdinStream, output: stdoutStream });
      let apply = false;
      try {
        const yn2 = (await rl2.question(
          `\n✅ Proposition prête (${proposedPath}). Appliquer l'écriture ? (y/N) `
        ))
          .trim()
          .toLowerCase();
        apply = yn2 === "y" || yn2 === "yes";
      } finally {
        rl2.close();
      }

      if (!apply) return;

      const applied = await applyWriteTextFileProposal(proposalId);
      if (!applied.ok) {
        console.warn(`⚠️ Écriture refusée: ${applied.error}`);
        return;
      }

      console.log(
        `\n✍️ Fichier écrit: ${applied.path} (bytes=${applied.bytesWritten})`
      );
    },
  };
}
