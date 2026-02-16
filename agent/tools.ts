import {
  calculateTool,
  httpGetJsonTool,
  readTextFileTool,
  writeTextFileTool,
} from "../tools/index.js";

export const TOOL_REGISTRY = {
  calculate: calculateTool,
  http_get_json: httpGetJsonTool,
  read_text_file: readTextFileTool,
  write_text_file: writeTextFileTool,
} as const;

export type ToolName = keyof typeof TOOL_REGISTRY;
