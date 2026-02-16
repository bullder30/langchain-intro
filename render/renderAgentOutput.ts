import type { CliLogger, PayloadRenderer } from "./types.js";

import type { AgentOutput } from "../agent/types.js";
import { findRenderer } from "./registry.js";

export type RenderAgentOutputOptions = {
  cli?: CliLogger;
  showTools?: boolean;
  payloadRenderers?: PayloadRenderer[];
  renderPayload?: boolean;
};

export function renderAgentOutput(result: AgentOutput, opts: RenderAgentOutputOptions = {}) {
  const cli = opts.cli ?? console;
  const showTools = opts.showTools ?? true;
  const payloadRenderers = opts.payloadRenderers ?? [];
  const renderPayload = opts.renderPayload ?? true;

  const renderer = renderPayload && result.payload
    ? findRenderer(result.payload as any, payloadRenderers)
    : undefined;

  cli.log("\n🤖 Assistant:");
  cli.log(result.answer);

  // Si un renderer spécifique gère ce payload, il peut gérer son propre footer
  // (ex: confiance). Sinon on affiche la confiance ici.
  if (!renderer) {
    cli.log("\n🔎 Confiance:", result.confidence);
  }

  if (showTools && result.usedTools.length) {
    cli.log("🛠 Tools utilisées:");
    for (const t of result.usedTools) {
      cli.log(
        `- ${t.name}(${JSON.stringify(t.args)}) → ${
          t.ok ? t.result : "ERROR: " + t.error
        } (${t.durationMs}ms)`
      );
    }
  }

  if (renderPayload && result.payload) {
    if (!renderer) {
      cli.warn(
        `\n⚠️ Payload non supporté: kind=${String((result.payload as any).kind)}`
      );
    } else {
      renderer.render(result as any, cli);
    }
  }

  cli.log("");
}
