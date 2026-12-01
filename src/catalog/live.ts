/**
 * Live limits and capabilities.
 *
 * free-pi's HTTP API never publishes per-model limits: `/client-version` only
 * carries id/name/free/section/note/stats_id, `/me` carries the quota, and chat
 * responses carry usage but no window. The plugin therefore learns only from
 * traffic that already happened: a step proves the gateway accepted its prompt,
 * and a real "too long" rejection proves the model's hard ceiling. Nothing is
 * probed, so learning never spends allowance; the values survive a restart.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Deps } from "../deps.js";
import type { TokenUsageLike } from "../types.js";
import { dataPath } from "../utils/data-dir.js";

const FILE = "live-limits.json";
const WRITE_DEBOUNCE_MS = 2_000;
/** `buildModels` never advertises a window larger than this. */
const MAX_WINDOW = 1_000_000;

export type ModelObservation = {
  /** Largest prompt the gateway accepted for this model. */
  maxPromptTokens?: number;
  /** Smallest prompt the gateway rejected as too long for this model. */
  rejectedPromptTokens?: number;
  /** Whether a real response carried reasoning tokens. */
  reasoning?: boolean;
  updatedAt: number;
};

export type LiveLimits = {
  version: 1;
  /** Largest window real traffic proved, used for the next catalog build. */
  window?: { tokens: number; verifiedAt: number; model?: string };
  /** What real traffic showed for each model. */
  models: Record<string, ModelObservation>;
};

let cached: LiveLimits | undefined;
let loaded = false;
let writeTimer: ReturnType<typeof setTimeout> | undefined;

function emptyLimits(): LiveLimits {
  return { version: 1, models: {} };
}

function sanitize(value: unknown): LiveLimits {
  if (!value || typeof value !== "object") return emptyLimits();
  const limits = value as Partial<LiveLimits>;
  const models: Record<string, ModelObservation> = {};
  for (const [id, entry] of Object.entries(limits.models ?? {})) {
    if (!entry || typeof entry !== "object") continue;
    const observation: ModelObservation = {
      updatedAt:
        typeof entry.updatedAt === "number" ? entry.updatedAt : Date.now(),
    };
    if (Number.isFinite(entry.maxPromptTokens) && entry.maxPromptTokens! > 0) {
      observation.maxPromptTokens = Math.floor(entry.maxPromptTokens!);
    }
    if (
      Number.isFinite(entry.rejectedPromptTokens) &&
      entry.rejectedPromptTokens! > 0
    ) {
      observation.rejectedPromptTokens = Math.floor(
        entry.rejectedPromptTokens!,
      );
    }
    if (typeof entry.reasoning === "boolean") {
      observation.reasoning = entry.reasoning;
    }
    models[id] = observation;
  }
  const window = limits.window;
  return {
    version: 1,
    models,
    ...(window &&
    Number.isFinite(window.tokens) &&
    window.tokens > 0 &&
    Number.isFinite(window.verifiedAt)
      ? {
          window: {
            tokens: Math.floor(window.tokens),
            verifiedAt: window.verifiedAt,
            ...(typeof window.model === "string" ? { model: window.model } : {}),
          },
        }
      : {}),
  };
}

/** Reads the persisted measurements once per process. Never throws. */
export async function loadLiveLimits(): Promise<LiveLimits> {
  if (loaded && cached) return cached;
  try {
    cached = sanitize(JSON.parse(await readFile(dataPath(FILE), "utf8")));
  } catch {
    cached = emptyLimits();
  }
  loaded = true;
  return cached;
}

/** The measurements loaded for this process. */
export function currentLiveLimits(): LiveLimits | undefined {
  return cached;
}

async function persist(): Promise<void> {
  if (!cached) return;
  try {
    const file = dataPath(FILE);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(cached), "utf8");
  } catch {
    // Measurements are an optimization; failing to persist changes nothing.
  }
}

function scheduleWrite(): void {
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = undefined;
    void persist();
  }, WRITE_DEBOUNCE_MS);
  writeTimer.unref?.();
}

function observation(modelID: string): ModelObservation {
  const limits = (cached ??= emptyLimits());
  limits.models[modelID] ??= { updatedAt: Date.now() };
  return limits.models[modelID]!;
}

/**
 * Folds a real step's usage into the model's record: the prompt size proves the
 * gateway accepted at least that much context, and reasoning tokens prove the
 * model really reasoned for this account.
 */
export function noteStepTokens(
  _deps: Deps,
  modelID: string,
  tokens: TokenUsageLike | undefined,
): void {
  if (!modelID || !tokens) return;
  const prompt =
    (tokens.input ?? 0) + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0);
  const entry = observation(modelID);
  let changed = false;
  if (prompt > 0 && prompt >= (entry.maxPromptTokens ?? 0)) {
    entry.maxPromptTokens = Math.floor(prompt);
    changed = true;
  }
  if ((tokens.reasoning ?? 0) > 0 && entry.reasoning !== true) {
    entry.reasoning = true;
    changed = true;
  }
  if (!changed) return;
  entry.updatedAt = Date.now();
  scheduleWrite();
}

/** Keeps the advertised window this far below the smallest rejected prompt. */
const REJECTION_HEADROOM = 0.85;

/**
 * Safe context window for a model whose real ceiling is only known from a
 * rejection. The gateway never publishes it, so the smallest prompt it refused
 * is the only evidence available; the advertised window stays a margin below
 * that, which lets OpenCode compact before the summarizer request is refused
 * too.
 */
export function learnedContextWindow(
  limits: LiveLimits | undefined,
  modelID: string,
): number | undefined {
  const rejected = limits?.models[modelID]?.rejectedPromptTokens;
  if (!rejected || rejected <= 0) return undefined;
  return Math.max(
    2_048,
    Math.min(Math.floor(rejected * REJECTION_HEADROOM), MAX_WINDOW),
  );
}

/**
 * Records a request the gateway refused as too long. Real traffic is the only
 * probe that costs nothing, and a rejection is a hard upper bound on the
 * model's window, so it lowers what the catalog advertises for that model from
 * the next build on. Returns the window that now applies, if it changed.
 */
export function noteRejectedPrompt(
  deps: Deps,
  modelID: string,
  tokens: number,
): number | undefined {
  if (!modelID || !Number.isFinite(tokens) || tokens <= 0) return undefined;
  const rejected = Math.floor(tokens);
  const entry = observation(modelID);
  if (
    entry.rejectedPromptTokens !== undefined &&
    entry.rejectedPromptTokens <= rejected
  ) {
    return undefined;
  }
  const previous = learnedContextWindow(cached, modelID);
  entry.rejectedPromptTokens = rejected;
  entry.updatedAt = Date.now();
  scheduleWrite();
  const window = learnedContextWindow(cached, modelID);
  deps.log.warn(
    "free-pi rejected a prompt as too long; lowering the advertised window",
    { model: modelID, rejectedTokens: rejected, previous, window },
  );
  return window;
}
