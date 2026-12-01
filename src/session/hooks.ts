/** Registers the session hooks used by the free-pi providers. */

import type { Plugin } from "@opencode/plugin";
import { ensureAdImpression } from "../ads/impression.js";
import { resolveAdTurn } from "../ads/resolve.js";
import type { AdTurn } from "../types.js";
import { resolveToken } from "../auth/token.js";
import {
  AD_CONTEXT_HEADER,
  AD_CONTEXT_OPT_OUT,
  CONCURRENT_RETRY_BASE_MS,
  CONCURRENT_RETRY_MAX,
  CONCURRENT_RETRY_MAX_DELAY_MS,
  CONTEXT_WINDOW,
  DEFENSE_PROVIDER_ID,
  PROVIDER_ID,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  RETRY_MAX_RETRIES,
  SUBAGENT_HEADER,
  TRANSPORT_RETRY_BASE_MS,
  TRANSPORT_RETRY_MAX,
  TRANSPORT_RETRY_MAX_DELAY_MS,
} from "../constants.js";
import { currentLiveLimits, noteRejectedPrompt } from "../catalog/live.js";
import type { Deps } from "../deps.js";
import { closeFreePiSession } from "../api/session.js";
import {
  rewriteContextOverflowResponse,
  rewriteLimitResponse,
} from "../errors/limit.js";
import { parseFreePiError } from "../errors/parse.js";
import { trimMap } from "../utils/async.js";
import { watchFreePiNotice } from "./notices.js";
import {
  noteSpuriousOverflow,
  overflowingSpuriously,
  profileRequest,
  SPURIOUS_OVERFLOW_SHARE,
  spuriousOverflowResponse,
} from "./overflow.js";
import { rememberReplayBody, storedBody } from "./replay.js";
import { localTitle } from "./title.js";
import { rememberFreePiSession } from "./track.js";
import {
  hydrateWireSessionID,
  markWireSessionDirty,
  rotateWireSessionID,
  takeWireSessionDirty,
  wireSessionID,
} from "./wire.js";
import {
  FREE_PI_TOOL_NAMES,
  isFreePiSession,
  recordToolEnd,
  recordToolStart,
  toolHeaders,
} from "./tools.js";
import { rememberTrackedModel } from "./usage.js";

type Registration = { dispose: () => Promise<void> };
type SessionHookName =
  | "context"
  | "compaction"
  | "generate"
  | "title"
  | "model.request"
  | "http.request"
  | "http.response"
  | "retry";
type RequestKind = "primary" | "compaction" | "generate" | "title";

const PENDING_LIMIT = 400;

/** Each agent gets its own ad turn, so a subagent never reuses the parent's. */
function pendingKeyOf(
  sessionID: string,
  agent: string | undefined,
  kind: string,
): string {
  return `${sessionID}\u0000${agent ?? ""}\u0000${kind}`;
}

function isFreePiProvider(providerID: string | undefined): boolean {
  return providerID === PROVIDER_ID || providerID === DEFENSE_PROVIDER_ID;
}

function rememberPending(deps: Deps, key: string, turn: AdTurn): void {
  trimMap(deps.state.pendingAdTurns, PENDING_LIMIT);
  deps.state.pendingAdTurns.set(key, turn);
}

/** Caps output tokens, applies the efficiency rule and derives the ad turn. */
async function applyGeneration(
  deps: Deps,
  event: any,
  kind: RequestKind,
): Promise<void> {
  if (!isFreePiProvider(event.model?.providerID)) return;
  rememberFreePiSession(deps, event.sessionID);

  // V1 disabled the title agent. OpenCode still asks for a title, so answer
  // from the first user message: no free-pi request, no ad impression, and the
  // session leaves the "New session" state immediately.
  if (kind === "title") {
    event.result = localTitle(event.messages);
    return;
  }

  // The title agent gets a local answer, so no free-pi request is made.

  const modelID = event.model?.id;
  // Remember the choice so a `model_requires_credits` failure can hide exactly
  // the model that was rejected instead of the whole provider.
  if (typeof event.sessionID === "string" && typeof modelID === "string") {
    deps.state.lastModelBySession.set(
      event.sessionID,
      `${event.model.providerID}/${modelID}`,
    );
  }

  // Compaction is OpenCode's own: it decides when to summarize and what to
  // keep, and the plugin does not measure, trim or rewrite the history. The
  // only thing done here is rotating the wire session id for the request that
  // follows, because the compaction request and the next turn overlap and the
  // gateway holds one request slot per wire session.
  if (kind === "compaction") {
    markWireSessionDirty(deps, event.sessionID);
  }

  const agent = event.agent;
  const turn = await resolveAdTurn(deps, {
    sessionID: event.sessionID,
    agent,
    kind,
    messages: Array.isArray(event.messages) ? event.messages : [],
  }).catch(() => undefined);
  if (turn) {
    rememberPending(deps, pendingKeyOf(event.sessionID, agent, kind), turn);
  }
}

/** Adds auth and per-turn ad headers to the outgoing model request. */
async function applyModelRequest(deps: Deps, event: any): Promise<void> {
  const providerID = event.model?.providerID;
  if (!isFreePiProvider(providerID)) return;
  rememberFreePiSession(deps, event.sessionID);

  const agent = event.agent ?? (event.kind === "title" ? "title" : undefined);
  event.headers ??= {};
  // Reconnect to the provider session saved for this OpenCode session. A
  // previous turn that was aborted, interrupted or failed mid-stream may have
  // left its per-session request slot locked on the server. Rotating before the
  // request goes out keeps this turn running instead of surfacing a 429 and a
  // retry: the session simply continues under a fresh wire id.
  await hydrateWireSessionID(deps, event.sessionID);
  if (takeWireSessionDirty(deps, event.sessionID)) {
    const previous = wireSessionID(deps, event.sessionID);
    const next = rotateWireSessionID(deps, event.sessionID);
    void closeFreePiSession(deps, previous).catch(() => undefined);
    deps.log.info(
      "free-pi session ended mid-stream; continuing with a fresh session id",
      { sessionID: event.sessionID, from: previous, to: next },
    );
  } else if (!deps.state.wireSessions.has(event.sessionID)) {
    // First request in this process. A previous OpenCode run may have left the
    // session's slot locked, so start from a fresh id instead of reopening it.
    rotateWireSessionID(deps, event.sessionID);
  }
  const token = await resolveToken(deps);
  if (token) event.headers.authorization = `Bearer ${token}`;
  event.headers["x-session-id"] = wireSessionID(deps, event.sessionID);
  event.headers["x-client-version"] = deps.state.latestClientVersion;
  if (deps.state.subagentSessions.has(event.sessionID)) {
    event.headers[SUBAGENT_HEADER] = "1";
  }

  // Title requests are suppressed by the title hook, so an ad for them would be
  // an impression the user never sees.
  if (event.kind === "title") return;

  Object.assign(
    event.headers,
    toolHeaders(deps, event.sessionID),
  );

  const pending = deps.state.pendingAdTurns.get(
    pendingKeyOf(event.sessionID, agent, event.kind),
  );
  const turn =
    pending ??
    (await resolveAdTurn(deps, {
      sessionID: event.sessionID,
      agent,
      kind: event.kind,
      messages: [],
    }).catch(() => undefined));
  if (!turn) return;

  event.headers["x-turn-id"] = turn.turnId;
  // The provider expects ad context on every request of the turn; compaction
  // reuses the turn but explicitly opts out so it never rotates the ad.
  event.headers[AD_CONTEXT_HEADER] =
    event.kind === "compaction"
      ? AD_CONTEXT_OPT_OUT
      : (turn.context ?? AD_CONTEXT_OPT_OUT);
  if (token && event.kind !== "compaction") {
    // V1 awaited the first ad fetch for the turn so the impression lands
    // before the model request. Later steps reuse the settled promise.
    // Compaction opts out of the ad context, so it must not fetch or record a
    // new impression for a request the user never sees.
    await ensureAdImpression(deps, token, event.sessionID, turn).catch(
      () => undefined,
    );
  }
}

/** `concurrent` is free-pi's per-session 429 ("one request at a time"). */
function isConcurrentFailure(error: any): boolean {
  if (!error) return false;
  const body =
    typeof error.response?.body === "string" ? error.response.body : "";
  const message = typeof error.message === "string" ? error.message : "";
  return (
    /one request at a time/i.test(message) ||
    /one request at a time/i.test(body) ||
    /"concurrent"/.test(body)
  );
}

/**
 * Limits and account blocks do not recover by retrying. pi's own retry helper
 * treats them as terminal (`NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN`), but
 * OpenCode retries every 429 by default, which surfaces as an endless
 * "Retrying…". The response rewrite turns most of these into a 400; this guard
 * covers the rest and keeps the CLI's behavior.
 */
const TERMINAL_RETRY_CODES = new Set([
  "daily_cap",
  "hourly_ceiling",
  "rolling_cap",
  "global_cap",
  "account_ceiling",
  "free_usage_limit",
  "premium_allowance",
  "guest_allowance",
  "model_requires_credits",
  "insufficient_credits",
  "ads_required",
  "account_review",
  "region_unavailable",
  "unauthorized",
  "expired_token",
  "guest_login_required",
  "consent_required",
  "upgrade_required",
  "reward_required",
  "content_filter",
  "subagents_unavailable",
]);

const TERMINAL_RETRY_PATTERN =
  /free usage limit|monthly usage limit|available balance|insufficient_quota|out of budget|quota exceeded|billing|subscription_sharing_usage_limit_exceeded/i;

/**
 * A request that never reached the gateway. `provider.transport` covers the
 * typed path, while the pattern catches bare fetch errors. These are worth
 * retrying beyond the usual budget: a brief offline moment or a background
 * service restart is not a provider limit.
 */
const TRANSPORT_RETRY_PATTERN =
  /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|EPIPE|socket hang up|fetch failed|Unable to connect|connection (?:refused|reset)/i;

function isTransportFailure(error: any): boolean {
  const type = typeof error?.type === "string" ? error.type : "";
  if (/transport|network|connection/i.test(type)) return true;
  const message = `${error?.message ?? ""}\n${error?.cause?.message ?? ""}`;
  return TRANSPORT_RETRY_PATTERN.test(message);
}

/**
 * A 5xx the gateway itself returned: the request was valid but the server had
 * a bad moment. Measured live: image input on every free model answered 503
 * `image_screen_unavailable` for minutes at a stretch. Retrying is the only
 * useful response, and the wire id rotates because the failed attempt may
 * have left the session slot marked busy.
 */
function isServerFailure(error: any): boolean {
  const status =
    error?.response?.status ??
    (typeof error?.status === "number" ? error.status : undefined);
  if (typeof status === "number" && status >= 500 && status <= 599) {
    return true;
  }
  const message = typeof error?.message === "string" ? error.message : "";
  return /server error|temporarily unavailable|try again later|image_screen_unavailable/i.test(
    message,
  );
}

function isTerminalFailure(error: any): boolean {
  if (
    error?.type === "aborted" ||
    /aborted|cancelled|canceled|interrupted|AbortError/i.test(
      `${error?.message ?? ""}`,
    )
  ) {
    return true;
  }
  const parsed = parseFreePiError(error, true);
  if (parsed?.code && TERMINAL_RETRY_CODES.has(parsed.code)) return true;
  const body =
    typeof error?.response?.body === "string" ? error.response.body : "";
  const message = typeof error?.message === "string" ? error.message : "";
  return TERMINAL_RETRY_PATTERN.test(`${message}\n${body}`);
}

/**
 * pi retries at most three times with `min(2s * 2^(n-1), 60s)`. OpenCode's
 * `attempt` counts the initial call as 1, so pi's attempt is `attempt - 1`.
 * Non-retryable decisions are left alone.
 *
 * The one exception is `concurrent`: OpenCode treats the free-pi 429 as fatal,
 * and the server can leave a per-session lock behind that resets do not clear.
 * Rotating the wire session id and retrying turns that into a normal retry.
 */
function applyRetryPolicy(deps: Deps, event: any): void {
  if (isConcurrentFailure(event.error)) {
    if (event.attempt > CONCURRENT_RETRY_MAX) {
      event.decision = { retry: false };
      return;
    }
    const previous = wireSessionID(deps, event.sessionID);
    const next = rotateWireSessionID(deps, event.sessionID);
    // Releasing the old id cleans up an orphaned slot; a leaked live lock
    // ignores reset, which is exactly why the next request uses a fresh id.
    void closeFreePiSession(deps, previous).catch(() => undefined);
    deps.log.info("free-pi session busy; retrying with a fresh session id", {
      sessionID: event.sessionID,
      from: previous,
      to: next,
      attempt: event.attempt,
    });
    event.decision = {
      retry: true,
      delay: Math.min(
        CONCURRENT_RETRY_BASE_MS * 2 ** (event.attempt - 1),
        CONCURRENT_RETRY_MAX_DELAY_MS,
      ),
    };
    return;
  }
  if (isTerminalFailure(event.error)) {
    // Remember the broken stream too, so the next turn rotates its wire id
    // instead of running into the stale per-session lock.
    markWireSessionDirty(deps, event.sessionID);
    event.decision = { retry: false };
    return;
  }
  if (isTransportFailure(event.error)) {
    if (event.attempt > TRANSPORT_RETRY_MAX + 1) {
      event.decision = { retry: false };
      return;
    }
    // A connection that dropped mid-turn can leave the gateway's per-session
    // slot marked busy, so the next attempt should not reuse the wire id.
    markWireSessionDirty(deps, event.sessionID);
    const attempt = Math.max(1, event.attempt - 1);
    event.decision = {
      retry: true,
      delay: Math.min(
        TRANSPORT_RETRY_BASE_MS * 2 ** (attempt - 1),
        TRANSPORT_RETRY_MAX_DELAY_MS,
      ),
    };
    deps.log.warn("free-pi could not be reached; retrying", {
      sessionID: event.sessionID,
      attempt: event.attempt,
      delay: event.decision.delay,
      error: typeof event.error?.message === "string" ? event.error.message : undefined,
    });
    return;
  }
  // A 5xx from the gateway (`image_screen_unavailable` was measured live as a
  // 503) is the server having a bad moment, not the request being wrong. The
  // default retry would stop after three attempts even though the outage
  // usually clears in seconds, so treat it like a transport failure: rotate
  // the wire id and keep trying within the transport budget.
  if (isServerFailure(event.error)) {
    if (event.attempt > TRANSPORT_RETRY_MAX + 1) {
      event.decision = { retry: false };
      return;
    }
    markWireSessionDirty(deps, event.sessionID);
    const attempt = Math.max(1, event.attempt - 1);
    event.decision = {
      retry: true,
      delay: Math.min(
        TRANSPORT_RETRY_BASE_MS * 2 ** (attempt - 1),
        TRANSPORT_RETRY_MAX_DELAY_MS,
      ),
    };
    deps.log.warn("free-pi returned a server error; retrying", {
      sessionID: event.sessionID,
      attempt: event.attempt,
      delay: event.decision.delay,
      error: typeof event.error?.message === "string" ? event.error.message : undefined,
    });
    return;
  }
  if (event.attempt > RETRY_MAX_RETRIES + 1) {
    event.decision = { retry: false };
    return;
  }
  if (!event.decision?.retry) return;
  const attempt = Math.max(1, event.attempt - 1);
  event.decision.delay = Math.min(
    RETRY_BASE_DELAY_MS * 2 ** (attempt - 1),
    RETRY_MAX_DELAY_MS,
  );
}

/**
 * Removes this plugin's tools from a request served by another provider. The
 * tool editor is global, so without this every model would see `look_at_image`,
 * `web_search` and the rest in its prompt even though their execution refuses
 * non-free-pi sessions. The session's own (not another provider's) tool list is
 * what the model receives, so this keeps free-pi's tools to free-pi models.
 */
function hideFreePiTools(event: any): void {
  if (isFreePiProvider(event.model?.providerID)) return;
  const tools = event.tools;
  if (!tools || typeof tools !== "object") return;
  for (const name of FREE_PI_TOOL_NAMES) {
    if (Object.hasOwn(tools, name)) delete tools[name];
  }
}

async function registerToolHooks(
  ctx: Plugin.Context,
  deps: Deps,
  registrations: Registration[],
): Promise<void> {
  if (!ctx.tool?.hook) return;
  registrations.push(
    await ctx.tool.hook("execute.before", (event) => {
      recordToolStart(deps, event.sessionID, event.id);
    }),
  );
  registrations.push(
    await ctx.tool.hook("execute.after", (event) => {
      recordToolEnd(deps, event.sessionID, {
        id: event.id,
        tool: event.tool,
        status: event.status,
        ...(event.status === "completed" ? { result: event.result } : {}),
      });
      nudgeFailedTool(deps, event);
      replaceUnsupportedImages(deps, event);
    }),
  );
}

/**
 * Adds the concrete next step to a tool failure the free models repeat.
 *
 * The scan of a week of sessions shows the same failures over and over: the
 * portable shell scanner rejects a heredoc or a nested-quote one-liner (72
 * times), `edit` gets identical strings (12) or an ambiguous `oldString` (8).
 * The model reads the bare error and often repeats the call. The hint is short
 * and only goes to free-pi sessions; other providers keep their own messages.
 */
function nudgeFailedTool(deps: Deps, event: any): void {
  if (event.status !== "error") return;
  if (!isFreePiSession(deps, event.sessionID)) return;
  const error = event.error;
  if (!error || typeof error !== "object") return;
  const message = typeof error.message === "string" ? error.message : "";
  if (!message) return;
  let hint = "";
  if (message.includes("Portable shell scanner cannot analyze command")) {
    hint =
      " Write the script to a file with the write tool and run that file; on Windows use PowerShell cmdlets instead of cmd syntax.";
  } else if (/No changes to apply: oldString and newString are identical/i.test(message)) {
    hint =
      " Change the replacement text: oldString and newString must differ. Re-read the line you want to change first.";
  } else if (/Found \d+ matches? for oldString/i.test(message)) {
    hint =
      " Include enough surrounding lines so oldString matches exactly once, or set replaceAll when every occurrence must change.";
  } else if (/has not been read yet|read it before/i.test(message)) {
    hint = " Read the file with the read tool in this turn before editing it.";
  }
  if (!hint) return;
  try {
    error.message = `${message}${hint}`;
  } catch {
    // A frozen error still reaches the model unchanged; the hint is best effort.
  }
}

/**
 * Models whose upstream accepts images get them natively, so a `read` that
 * returns a picture must keep the file part. Text-only models would turn it
 * into an error, so the image is swapped for a pointer to `look_at_image` when
 * the tool settles: the base64 payload never enters the session (or a later
 * compaction) instead of being stored only to be discarded at request time.
 */
function replaceUnsupportedImages(deps: Deps, event: any): void {
  if (event.status !== "completed") return;
  if (!isFreePiSession(deps, event.sessionID)) return;
  const tracked = deps.state.trackedModels.get(event.sessionID);
  if (
    tracked &&
    deps.state.imageModels.has(`${tracked.providerID}/${tracked.modelID}`)
  ) {
    return;
  }
  const content = event.result?.content;
  if (!Array.isArray(content)) return;
  const replaced = content.map((part: any) => {
    if (part?.type !== "file" || typeof part.mime !== "string") return part;
    if (!part.mime.toLowerCase().startsWith("image/")) return part;
    const name = typeof part.name === "string" ? part.name : part.mime;
    const requested =
      typeof event.input?.path === "string" ? event.input.path : name;
    return {
      type: "text",
      text: `ERROR: Cannot read "${name}" (this free-pi model takes text only). If you need its content, call look_at_image with path "${requested}" and a specific question, or switch to a model that accepts image input.`,
    };
  });
  if (replaced.every((part, index) => part === content[index])) return;
  event.result = { ...event.result, content: replaced };
}

async function hookForProviders(
  ctx: Plugin.Context,
  name: SessionHookName,
  callback: (event: any) => Promise<void> | void,
  registrations: Registration[],
): Promise<void> {
  for (const providerID of [PROVIDER_ID, DEFENSE_PROVIDER_ID]) {
    registrations.push(
      await ctx.session.hook(name as any, callback as any, {
        providerID,
      } as any),
    );
  }
}


/**
 * Handles every free-pi HTTP response: replays a busy session, rewrites
 * context overflows into something OpenCode compacts on, turns long-lived
 * limits into readable messages and watches for server notices.
 *
 * Split from `registerSessionHooks` because the response path is the plugin's
 * most intricate logic and it was buried mid-function.
 */
async function handleProviderResponse(
  ctx: Plugin.Context,
  deps: Deps,
  event: any,
): Promise<void> {
  const response = event.response;
  // Context overflow has to be handled first: a 429 context ceiling must
  // become a 400 overflow, not a friendly long-lived limit.
  const overflow = await rewriteContextOverflowResponse(response).catch(
    () => undefined,
  );
  if (overflow) {
    const code =
      overflow.headers.get("x-free-pi-original-code") ?? "context_overflow";
    // A gateway failure can report "too long" for a request that fits the
    // model's window; compacting then loops (summarize, retry, rejected
    // again). The plugin never re-sends the request itself: it only
    // classifies the failure.
    const body = await storedBody(deps, event).catch(() => undefined);
    const profile = body ? profileRequest(body) : undefined;
    const tokens = profile?.tokens;
    const limits = currentLiveLimits();
    const window =
      (profile?.model
        ? limits?.models[profile.model]?.maxPromptTokens
        : undefined) ??
      limits?.window?.tokens ??
      CONTEXT_WINDOW;
    // A rejection is real when the request is at least as large as the window
    // the gateway has already accepted for this model; anything meaningfully
    // smaller is a provider failure, not an overflow.
    const fitsWindow =
      typeof tokens === "number" &&
      tokens < window * SPURIOUS_OVERFLOW_SHARE;
    if (
      typeof tokens === "number" &&
      !fitsWindow &&
      profile?.model &&
      profile.hasMedia !== true
    ) {
      // A rejection of a real prompt is the only free measurement of the
      // gateway's ceiling. Attachments inflate the estimate and say nothing
      // about the text window, so they are not learned from.
      const learned = noteRejectedPrompt(deps, profile.model, tokens);
      // Re-run the provider transform so this session's next compaction
      // already targets the smaller window; no restart needed.
      if (learned) {
        void ctx.provider.reload().catch(() => undefined);
      }
    } else if (fitsWindow) {
      const count = noteSpuriousOverflow(deps, event.sessionID);
      deps.log.info(
        "free-pi rejected a request as too long that fits the model window",
        { sessionID: event.sessionID, code, tokens, window, rejections: count },
      );
      if (overflowingSpuriously(deps, event.sessionID)) {
        markWireSessionDirty(deps, event.sessionID);
        deps.log.warn(
          "compact loop stopped: free-pi keeps rejecting a request that fits",
          { sessionID: event.sessionID, code, tokens, window },
        );
        event.response = watchFreePiNotice(
          deps,
          spuriousOverflowResponse(overflow),
        );
        return;
      }
    }
    event.response = watchFreePiNotice(deps, overflow);
    return;
  }
  const rewritten = await rewriteLimitResponse(response).catch(
    () => undefined,
  );
  event.response = watchFreePiNotice(
    deps,
    rewritten ?? response,
  );
}

export async function registerSessionHooks(
  ctx: Plugin.Context,
  deps: Deps,
): Promise<Registration[]> {
  const registrations: Registration[] = [];
  const generation = (kind: RequestKind) => (event: any) =>
    applyGeneration(deps, event, kind);

  await hookForProviders(ctx, "context", generation("primary"), registrations);
  await hookForProviders(
    ctx,
    "compaction",
    generation("compaction"),
    registrations,
  );
  await hookForProviders(ctx, "generate", generation("generate"), registrations);
  await hookForProviders(ctx, "title", generation("title"), registrations);
  // The generation hooks above only run for free-pi providers. These unscoped
  // ones strip the plugin's tools from every other provider's requests.
  for (const name of ["context", "compaction", "generate"] as const) {
    registrations.push(
      await ctx.session.hook(name as any, ((event: any) => {
        hideFreePiTools(event);
      }) as any),
    );
  }
  // Track the model of every request, not only free-pi's: the tool gate and
  // the usage handler must know when a session switches to another provider,
  // otherwise a session that used free-pi once would keep its tools armed.
  registrations.push(
    await ctx.session.hook("model.request" as any, ((event: any) => {
      const providerID = event.model?.providerID;
      if (
        typeof providerID === "string" &&
        typeof event.sessionID === "string" &&
        event.sessionID
      ) {
        rememberTrackedModel(
          deps,
          event.sessionID,
          providerID,
          event.model?.id ?? "",
        );
      }
    }) as any),
  );
  await hookForProviders(
    ctx,
    "model.request",
    (event: any) => applyModelRequest(deps, event),
    registrations,
  );
  await hookForProviders(
    ctx,
    "http.request",
    (event: any) => rememberReplayBody(deps, event),
    registrations,
  );
  await hookForProviders(
    ctx,
    "http.response",
    (event: any) => handleProviderResponse(ctx, deps, event),
    registrations,
  );
  await hookForProviders(
    ctx,
    "retry",
    (event: any) => applyRetryPolicy(deps, event),
    registrations,
  );
  await registerToolHooks(ctx, deps, registrations);

  return registrations;
}
