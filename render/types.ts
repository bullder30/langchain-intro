export type CliLogger = {
  log: (...args: any[]) => void;
  warn: (...args: any[]) => void;
};

export type PayloadKind = string;

export type PayloadRenderer = {
  kind: PayloadKind;
  render: (output: any, cli: CliLogger) => void;
};
