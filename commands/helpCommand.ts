import type { TaskCommand } from "./taskCommand.js";
import { renderHelp } from "../render/helpRenderer.js";

export function createHelpCommand(
  getCommands: () => TaskCommand[],
  opts?: {
    getSupportedPayloadKinds?: () => string[];
  }
): TaskCommand {
  return {
    name: "/help",
    description: "Affiche les commandes disponibles.",
    usage: "/help",

    match: (input: string) => input.trim() === "/help",

    run: async () => {
      const commands = getCommands();
      const supportedPayloadKinds = opts?.getSupportedPayloadKinds?.() ?? [];

      renderHelp({
        commands,
        supportedPayloadKinds,
      });
    },
  };
}
