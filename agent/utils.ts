import type { AIMessage } from "@langchain/core/messages";

/**
 * Lightweight representation of a tool call as surfaced by LangChain message objects.
 */
export type ToolCall = {
  id?: string;
  name?: string;
  args?: unknown;
};

/** Millisecond timestamp helper (easy to mock if needed). */
export function nowMs() {
  return Date.now();
}

/** JSON.stringify that never throws (useful for ToolMessage payloads). */
export function safeJsonStringify(value: unknown) {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ error: "Unserializable value" });
  }
}

/** Read an integer-ish env var with a safe fallback. */
export function readEnvInt(name: string, defaultValue: number) {
  const raw = process.env[name];
  if (!raw) return defaultValue;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : defaultValue;
}

/** Detect AbortError across runtimes (Fetch, AbortSignal.timeout, etc). */
export function isAbortError(err: unknown) {
  const anyErr = err as any;
  return anyErr?.name === "AbortError" || anyErr?.code === "ABORT_ERR";
}

/** Apply a hard timeout to an async operation. */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout ${label} after ${ms}ms`)), ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Extract tool calls from AIMessage across a few LangChain internal shapes. */
export function extractToolCalls(ai: AIMessage) {
  const anyAi = ai as any;
  return (
    anyAi.tool_calls ??
    anyAi.additional_kwargs?.tool_calls ??
    anyAi.kwargs?.tool_calls ??
    []
  );
}

/**
 * Normalize a raw tool call:
 * - ensure `id` exists
 * - parse stringified JSON args
 * - coerce args to an object
 */
export function normalizeToolCall(raw: any, fallbackId: string): Required<ToolCall> {
  const id = typeof raw?.id === "string" && raw.id ? raw.id : fallbackId;
  const name = typeof raw?.name === "string" ? raw.name : "";
  let args: unknown = raw?.args ?? {};

  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      args = {};
    }
  }

  if (args == null || typeof args !== "object") {
    args = {};
  }

  return { id, name, args };
}

/**
 * Extract a JSON object from a model reply, tolerating fences and extra text.
 * This is intentionally simple and best-effort.
 */
export function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1]?.trim() ?? text.trim();

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1).trim();
  }

  return candidate;
}

/** Truncate long text for logs / repair prompts. */
export function truncateForLogs(text: string, maxChars = 2000) {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + "\n...[truncated]";
}

/** Parse JSON after applying the `extractJson` heuristic. */
export async function safeParseWithExtraction(parser: any, raw: string) {
  const jsonText = extractJson(raw);
  return parser.parse(jsonText);
}
