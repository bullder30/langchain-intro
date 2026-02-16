import type { PayloadRenderer } from "./types.js";
import { createDevReviewRenderer } from "./devReviewRenderer.js";

export function createDefaultPayloadRenderers(): PayloadRenderer[] {
  return [createDevReviewRenderer()];
}

export function findRenderer(
  payload: { kind?: unknown } | undefined,
  renderers: PayloadRenderer[]
): PayloadRenderer | undefined {
  const kind = payload?.kind;
  if (typeof kind !== "string") return undefined;
  return renderers.find((r) => r.kind === kind);
}
