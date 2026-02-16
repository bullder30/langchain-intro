import { bold, dim } from "./ansi.js";

import type { CliLogger } from "./types.js";
import type { TaskCommand } from "../commands/taskCommand.js";

function padRight(s: string, width: number) {
  if (s.length >= width) return s;
  return s + " ".repeat(width - s.length);
}

export type HelpViewModel = {
  commands: TaskCommand[];
  supportedPayloadKinds: string[];
};

export function renderHelp(vm: HelpViewModel, cli: CliLogger = console) {
  const commands = [...vm.commands].sort((a, b) => a.name.localeCompare(b.name));
  const supportedPayloadKinds = [...vm.supportedPayloadKinds].sort();

  const nameWidth = Math.min(
    24,
    Math.max(6, ...commands.map((c) => c.name.length))
  );

  cli.log("");
  cli.log(bold("📚 Aide"));
  cli.log(dim("────────────────────────────────────────"));
  cli.log("");

  cli.log(bold(`Commandes (${commands.length})`));
  for (const cmd of commands) {
    cli.log(`${bold(padRight(cmd.name, nameWidth))}  ${cmd.description}`);
    cli.log(dim(`  Usage: ${cmd.usage}`));
  }

  if (supportedPayloadKinds.length) {
    cli.log("");
    cli.log(bold(`Payloads supportés (${supportedPayloadKinds.length})`));
    for (const k of supportedPayloadKinds) {
      cli.log(`- ${k}`);
    }
  }

  cli.log("");
}
