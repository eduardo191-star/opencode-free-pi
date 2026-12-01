/**
 * Guards against a provider that reports a context overflow for a request that
 * plainly fits the model's window.
 *
 * free-pi returns `context_ceiling`/`context_too_long` when the upstream model
 * rejects a prompt as too long. The client turns that into OpenCode's
 * "prompt is too long" overflow, which is correct for a real overflow: the
 * runner compacts and retries. When the gateway is failing it can report the
 * same code for a small prompt, and then every compaction is followed by the
 * next rejection: an endless compact/retry storm that spends real credits on
 * summaries. A request far below the advertised window cannot be a window
 * overflow, so the plugin retries it on a fresh wire session and, if that
 * still fails, surfaces a provider error instead of asking for another
 * compaction.
 */

import type { Deps } from "../deps.js";

/**
 * A request smaller than this share of the model's window cannot be a real
 * overflow: the gateway has accepted prompts up to the window for that model,
 * so a rejection well below it is a provider failure and compacting again
 * cannot help.
 */
export const SPURIOUS_OVERFLOW_SHARE = 0.75;

/** Spurious rejections closer together than this belong to the same incident. */
const STORM_WINDOW_MS = 10 * 60_000;

/** Spurious rejections tolerated in a window before the error stops compacting. */
const STORM_LIMIT = 2;

const STORM_LIMIT_PER_SESSION = 512;

export const SPURIOUS_OVERFLOW_MESSAGE =
  "free-pi rejected this request as too long even though it fits the model's window; " +
  "this is a provider failure, not a context overflow. Retry the message, or start a new session if it persists.";

/** Part types that carry an inline image or file, which the provider bills in full. */
const MEDIA_PART_TYPES = new Set([
  "image",
  "image_url",
  "input_image",
  "file",
  "input_file",
]);

export type RequestProfile = {
  /** Approximate token count of the whole body. */
  readonly tokens: number;
  /** The upstream model the body asks for, when it can be read. */
  readonly model?: string;
  /** Whether the body carries an inline image or file. */
  readonly hasMedia: boolean;
};

/**
 * Approximate token count of a chat-completions body: every string in it,
 * message text and tool output alike, at the usual four characters per token.
 * Inline media counts at its base64 length, which is what the provider bills.
 *
 * The same walk reports the requested model and whether the body carries
 * inline media. A rejection caused by a large attachment says nothing about
 * the model's text window, so callers must not learn a ceiling from it.
 */
export function profileRequest(body: string): RequestProfile {
  try {
    const data = JSON.parse(body) as unknown;
    let chars = 0;
    let model: string | undefined;
    let hasMedia = false;
    const walk = (value: unknown): void => {
      if (typeof value === "string") {
        chars += value.length;
        if (value.startsWith("data:image/") || value.startsWith("data:application/")) {
          hasMedia = true;
        }
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) walk(item);
        return;
      }
      if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        if (typeof record.type === "string" && MEDIA_PART_TYPES.has(record.type)) {
          hasMedia = true;
        }
        if (
          model === undefined &&
          typeof record.model === "string" &&
          record.model.length > 0
        ) {
          model = record.model;
        }
        for (const [key, item] of Object.entries(record)) {
          chars += key.length;
          walk(item);
        }
      }
    };
    walk(data);
    return { tokens: Math.ceil(chars / 4), model, hasMedia };
  } catch {
    return { tokens: Math.ceil(body.length / 4), hasMedia: false };
  }
}

/**
 * Records a rejection of a request that fits, and returns the number of them
 * seen for the session inside the current window. A run of them means the
 * provider is failing, so compacting again cannot help.
 */
export function noteSpuriousOverflow(deps: Deps, sessionID: string): number {
  if (!sessionID) return 0;
  const now = Date.now();
  const previous = deps.state.spuriousOverflows.get(sessionID);
  const count =
    previous && now - previous.at <= STORM_WINDOW_MS ? previous.count + 1 : 1;
  // Delete first so an existing session moves to the end of the insertion
  // order: `Map.set` on a present key keeps its old position, and the trim
  // below would otherwise evict a session that is still being rejected.
  deps.state.spuriousOverflows.delete(sessionID);
  deps.state.spuriousOverflows.set(sessionID, { at: now, count });
  if (deps.state.spuriousOverflows.size > STORM_LIMIT_PER_SESSION) {
    const oldest = deps.state.spuriousOverflows.keys().next().value;
    if (oldest !== undefined) deps.state.spuriousOverflows.delete(oldest);
  }
  return count;
}

export function clearSpuriousOverflows(deps: Deps, sessionID: string): void {
  deps.state.spuriousOverflows.delete(sessionID);
}

/** Whether the session has had enough spurious rejections to stop compacting. */
export function overflowingSpuriously(deps: Deps, sessionID: string): boolean {
  const entry = deps.state.spuriousOverflows.get(sessionID);
  if (!entry) return false;
  if (Date.now() - entry.at > STORM_WINDOW_MS) return false;
  return entry.count > STORM_LIMIT;
}

/**
 * Turns an overflow response into a provider error OpenCode will not classify
 * as a context overflow. The session still shows a failure, but the runner
 * stops compacting and retrying a conversation that already fits.
 */
export function spuriousOverflowResponse(original: Response): Response {
  const headers = new Headers(original.headers);
  headers.delete("retry-after");
  headers.delete("retry-after-ms");
  headers.set("x-free-pi-spurious-overflow", "1");
  headers.set("content-type", "application/json");
  return new Response(
    JSON.stringify({
      error: { type: "provider_error", message: SPURIOUS_OVERFLOW_MESSAGE },
      message: SPURIOUS_OVERFLOW_MESSAGE,
    }),
    { status: 400, statusText: "Bad Request", headers },
  );
}
