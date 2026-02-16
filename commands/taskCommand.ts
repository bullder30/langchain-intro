export type TaskCommandContext = {
  historySummary: string;
};

export type TaskCommandResult = {
  handled: boolean;
};

export interface TaskCommand {
  name: string;
  description: string;
  usage: string;

  match: (input: string) => boolean;
  run: (input: string, ctx: TaskCommandContext) => Promise<void>;
}

export async function runFirstMatchingCommand(
  input: string,
  ctx: TaskCommandContext,
  commands: TaskCommand[]
): Promise<TaskCommandResult> {
  for (const cmd of commands) {
    if (!cmd.match(input)) continue;
    await cmd.run(input, ctx);
    return { handled: true };
  }

  return { handled: false };
}
