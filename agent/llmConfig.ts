/**
 * Central place for default LLM parameters.
 *
 * Goal: avoid repeating the same ChatOpenAI config everywhere.
 * Keep it boring and explicit for workshop readability.
 */

import "dotenv/config";

function readEnvString(name: string) {
  const v = process.env[name];
  if (!v) return undefined;
  const trimmed = v.trim();
  return trimmed ? trimmed : undefined;
}

function readEnvNumber(name: string) {
  const raw = readEnvString(name);
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function readEnvInt(name: string) {
  const n = readEnvNumber(name);
  if (n == null) return undefined;
  return Math.trunc(n);
}

function readEnvBool(name: string) {
  const raw = readEnvString(name);
  if (!raw) return undefined;
  const v = raw.toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(v)) return true;
  if (["0", "false", "no", "n", "off"].includes(v)) return false;
  return undefined;
}

// All defaults are overridable via env.
// Keep stable defaults for the workshop, but allow easy experimentation.
export const DEFAULT_LLM_MODEL =
  readEnvString("OPENAI_MODEL") ?? readEnvString("MODEL") ?? "gpt-4.1";

export const DEFAULT_LLM_TEMPERATURE =
  readEnvNumber("OPENAI_TEMPERATURE") ?? readEnvNumber("TEMPERATURE") ?? 0;

export const DEFAULT_LLM_STREAMING =
  readEnvBool("OPENAI_STREAMING") ?? readEnvBool("STREAMING") ?? false;

export const DEFAULT_LLM_VERBOSE =
  readEnvBool("OPENAI_VERBOSE") ?? readEnvBool("VERBOSE") ?? false;

export const BASE_LLM_PARAMS = {
  model: DEFAULT_LLM_MODEL,
  temperature: DEFAULT_LLM_TEMPERATURE,
  streaming: DEFAULT_LLM_STREAMING,
  verbose: DEFAULT_LLM_VERBOSE,
} as const;

export const DEFAULT_MAX_RETRIES =
  readEnvInt("OPENAI_MAX_RETRIES") ?? readEnvInt("MAX_RETRIES") ?? 3;

export const ROUTER_MAX_RETRIES =
  readEnvInt("OPENAI_ROUTER_MAX_RETRIES") ?? readEnvInt("ROUTER_MAX_RETRIES") ?? 2;
