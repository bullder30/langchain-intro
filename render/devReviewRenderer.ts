import type { CliLogger, PayloadRenderer } from "./types.js";
import { bold, color, dim } from "./ansi.js";

import type { AgentOutput } from "../agent/types.js";

function severityLabel(sev: "low" | "medium" | "high") {
  switch (sev) {
    case "high":
      return color.red("HIGH");
    case "medium":
      return color.yellow("MEDIUM");
    case "low":
      return color.green("LOW");
  }
}

export const devReviewRenderer: PayloadRenderer = {
  kind: "dev_review",

  render(output: AgentOutput, cli: CliLogger) {
    const payload = output.payload;
    if (!payload || payload.kind !== "dev_review") return;

    const review = payload.data;

    cli.log("");
    cli.log(bold("🧾 Code Review"));
    cli.log(dim("────────────────────────────────────────"));
    cli.log("");

    // Résumé
    cli.log(bold("Résumé"));
    cli.log(review.summary);
    cli.log("");

    // Issues
    cli.log(bold(`Issues (${review.issues.length})`));
    for (const issue of review.issues) {
      cli.log(`- [${severityLabel(issue.severity)}] ${bold(issue.title)}`);
      cli.log(`  ${issue.details}`);
      cli.log(dim(`  Suggestion: ${issue.suggestion}`));
      cli.log("");
    }

    // Quick wins
    cli.log(bold("Quick wins"));
    for (const win of review.quickWins) {
      cli.log(`- ${win}`);
    }

    cli.log("");
    cli.log(dim(`Confiance modèle: ${(output.confidence * 100).toFixed(0)}%`));
    cli.log("");
  },
};

export function createDevReviewRenderer(): PayloadRenderer {
  return devReviewRenderer;
}
