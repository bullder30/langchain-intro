import { stdin as input, stdout as output } from "node:process";

import { invokeAgent } from "./agent/invokeAgent.js";
import {
  createHelpCommand,
  createReviewCommand,
  runFirstMatchingCommand,
  type TaskCommand,
} from "./commands/index.js";
import {
  createDefaultPayloadRenderers,
  renderAgentOutput,
} from "./render/index.js";
import readline from "node:readline/promises";

const history: string[] = [];

function summarizeHistory(): string {
  return history.slice(-6).join("\n");
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input, output });

  console.log("🤖 CLI Agentique — 'exit' pour quitter\n");

  const payloadRenderers = createDefaultPayloadRenderers();

  const commands: TaskCommand[] = [
    createHelpCommand(() => commands, {
      getSupportedPayloadKinds: (): string[] =>
        Array.from(new Set(payloadRenderers.map((r) => r.kind))).sort(),
    }),
    createReviewCommand(),
  ];

  try {
    while (true) {
      let userRaw: string;
      try {
        userRaw = await rl.question("👤 Toi: ");
      } catch {
        // EOF / stdin closed (ex: when piping input)
        break;
      }

      const user: string = userRaw.trim();
      if (user.toLowerCase() === "exit") break;

      const { handled }: { handled: boolean } = await runFirstMatchingCommand(user, {
        historySummary: summarizeHistory(),
      }, commands);

      if (handled) continue;

      let result: Awaited<ReturnType<typeof invokeAgent>>;
      try {
        result = await invokeAgent(user, summarizeHistory());
      } catch (e: unknown) {
        let msg: string;
        if (typeof e === "object" && e !== null && "message" in e && typeof (e as any).message === "string") {
          msg = (e as any).message;
        } else {
          msg = String(e);
        }
        console.log("\n❌ Erreur agent:", msg);
        console.log(
          "Astuce: augmente AGENT_LLM_TIMEOUT_MS (ex: 180000) si c'est un timeout.\n"
        );
        continue;
      }

      renderAgentOutput(result, {
        payloadRenderers,
        showTools: true,
        renderPayload: false,
      });
      history.push(`User: ${user}`);
      history.push(`Assistant: ${result.answer}`);
    }
  } finally {
    rl.close();
  }
}

main().catch(console.error);
