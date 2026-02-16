import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";

export type WriteTextFileProposal = {
  id: string;
  path: string;
  content: string;
  createdAtMs: number;
  /** sha256 du contenu au moment de la proposition (ou null si fichier absent) */
  baseSha256: string | null;
};

const proposalStore = new Map<string, WriteTextFileProposal>();

function sha256(text: string) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

async function readUtf8IfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf-8");
  } catch (e: any) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
}

export async function applyWriteTextFileProposal(
  proposalId: string
): Promise<{
  ok: true;
  path: string;
  bytesWritten: number;
  previousSha256: string | null;
  newSha256: string;
} | {
  ok: false;
  error: string;
  path?: string;
}> {
  const proposal = proposalStore.get(proposalId);
  if (!proposal) {
    return { ok: false, error: `Unknown proposalId: ${proposalId}` };
  }

  const current = await readUtf8IfExists(proposal.path);
  const currentSha = current == null ? null : sha256(current);

  if (proposal.baseSha256 !== currentSha) {
    return {
      ok: false,
      path: proposal.path,
      error:
        "Refused to apply: file changed since proposal was created (sha256 mismatch). Re-run /review to generate a fresh proposal.",
    };
  }

  await mkdir(dirname(proposal.path), { recursive: true });
  await writeFile(proposal.path, proposal.content, "utf-8");

  const newSha = sha256(proposal.content);
  const bytesWritten = Buffer.byteLength(proposal.content, "utf8");

  // Une fois appliquée, on supprime la proposition pour éviter des ré-applies accidentelles.
  proposalStore.delete(proposalId);

  return {
    ok: true,
    path: proposal.path,
    bytesWritten,
    previousSha256: currentSha,
    newSha256: newSha,
  };
}

export const writeTextFileTool = tool(
  async ({ path, content }) => {
    const existing = await readUtf8IfExists(path);
    const baseSha = existing == null ? null : sha256(existing);

    const id = randomUUID();
    const proposal: WriteTextFileProposal = {
      id,
      path,
      content,
      createdAtMs: Date.now(),
      baseSha256: baseSha,
    };

    proposalStore.set(id, proposal);

    return {
      proposalId: id,
      path,
      baseSha256: baseSha,
      newSha256: sha256(content),
      bytes: Buffer.byteLength(content, "utf8"),
      note:
        "Proposition créée. Aucun fichier n'a été modifié. L'application doit être validée par l'utilisateur.",
    };
  },
  {
    name: "write_text_file",
    description:
      "Propose une écriture de fichier texte. IMPORTANT: cette tool NE modifie PAS le disque. Elle crée une proposition (proposalId) à valider manuellement par l'utilisateur avant application.",
    schema: z.object({
      path: z.string().min(1),
      content: z.string(),
    }),
  }
);
