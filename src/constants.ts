/** Identifiers and defaults shared by every part of the plugin. */

export const PROVIDER_ID = "free-pi";
export const DEFENSE_PROVIDER_ID = "free-pi-defense";
export const INTEGRATION_ID = PROVIDER_ID;

export const PROVIDER_NAME = "Free Pi";
export const DEFENSE_PROVIDER_NAME = "Free Pi Defense";

export const DEFAULT_BASE_URL = "https://api.freepi.ai";
export const DEFAULT_CLIENT_VERSION = "0.6.28";
export const CONSENT_VERSION = "4";

/**
 * The model a fresh session gets when the user has not chosen one. The
 * catalog's own `default_model` points at the fastest cheap model, which is
 * right for the phone app but wrong for coding work: an unset effort makes the
 * free models answer before they think. `glm-5.3-flash` reasons longest of the
 * free models, so it is the better default here; the catalog default stays the
 * fallback when this id ever disappears.
 */
export const DEFAULT_FREE_MODEL_ID = "glm-5.3-flash";

/**
 * The provider CLI's window. The gateway enforces its own ceiling but does not
 * publish it, so this is the starting point; `verifyGatewayWindow` replaces it
 * with what the server actually accepts.
 */
export const CONTEXT_WINDOW = 200_000;
/** Largest window the plugin will ever advertise after measuring the gateway. */
export const MAX_CONTEXT_WINDOW = 1_000_000;
export const MAX_OUTPUT_TOKENS = 32_768;
/**
 * Upper bound for a model that publishes a larger output budget. Reasoning
 * tokens share this budget, so a model that can emit more must not be pinned to
 * the CLI's 32k: a long chain of thought would consume it and leave `content`
 * empty.
 */
export const MAX_OUTPUT_TOKENS_CEILING = 131_072;
/** How long a measured gateway window is trusted before checking again. */
export const VERIFY_LIMITS_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

export const AD_CONTEXT_HEADER = "x-ad-context";
/**
 * The CLI sends `none` when the ad context is unavailable or private instead of
 * omitting the header; the server expects the explicit opt-out to rotate ads.
 */
export const AD_CONTEXT_OPT_OUT = "none";
export const SUBAGENT_HEADER = "x-freepi-subagent";

/**
 * The provider CLI starts with thinking off, but leaving `reasoning_effort`
 * unset makes the gateway answer in a hurry: the free models spend only a few
 * dozen reasoning tokens even on tasks that need planning. The gateway accepts
 * every level (measured with curl_cffi) but currently does not let the level
 * change how long the upstream thinks, so the plugin also asks for explicit
 * step-by-step checking in the prompt and defaults to `max`. The gateway
 * accepts every level (measured with curl_cffi) and the reasoning_tokens in
 * the usage response vary with the level, so `max` is the level that thinks
 * longest. `none`/`minimal` stay one pick away when speed matters more than
 * care.
 */
export const DEFAULT_REASONING_EFFORT = "max";
export const REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "max",
] as const;
export const DEFAULT_THINKING_LEVELS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "max",
] as const;


/** pi-ai's HTTP idle timeout for headers and body chunks. */
export const HEADER_TIMEOUT_MS = 300_000;
export const CHUNK_TIMEOUT_MS = 300_000;

/** pi's retry policy: 3 retries, 2s base, 60s cap. */
export const RETRY_MAX_RETRIES = 3;
export const RETRY_BASE_DELAY_MS = 2_000;
export const RETRY_MAX_DELAY_MS = 60_000;

/**
 * Transport failures (a refused or dropped connection, DNS blips) usually
 * clear on their own. OpenCode stops after its own retries, which can end a
 * turn during a brief local network or service restart, so the plugin gives
 * them a longer budget before giving up.
 */
export const TRANSPORT_RETRY_MAX = 5;
export const TRANSPORT_RETRY_BASE_MS = 2_000;
export const TRANSPORT_RETRY_MAX_DELAY_MS = 30_000;

/**
 * free-pi allows one in-flight request per `x-session-id` and answers a second
 * one with `429 concurrent`. OpenCode does not retry that itself, and a slot
 * can leak server-side, so the plugin rotates the wire session id and retries.
 */
export const CONCURRENT_RETRY_MAX = 6;
export const CONCURRENT_RETRY_BASE_MS = 1_000;
export const CONCURRENT_RETRY_MAX_DELAY_MS = 15_000;

/** Tool outcome headers emitted by the free-pi provider CLI. */
export const TOOL_META_HEADER = "x-freepi-tool-meta";
export const TOOL_ERRORS_HEADER = "x-freepi-tool-errors";
export const COMPACTED_HEADER = "x-freepi-compacted";
export const TOOL_META_BUDGET = 1_500;
export const TOOL_ID_LIMIT = 50;

export const SESSION_TRACK_LIMIT = 200;
export const AUTH_SKEW_MS = 60_000;
export const AUTH_TIMEOUT_MS = 15 * 60_000;
export const AUTH_NETWORK_FAILURES = 6;
/** Fallback token lifetime when the JWT carries no `exp`. Measured free-pi
 * tokens live 90 days; this fallback only applies when the header is missing. */
export const DEFAULT_TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60_000;
export const REFRESH_PREFIX = "free-pi:v1:";

export const AD_CONTEXT_MAX_CHARS = 1_000;
export const AD_REQUEST_TIMEOUT_MS = 5_000;
export const AD_IMPRESSION_TIMEOUT_MS = 3_000;
export const AD_TURN_LIMIT = 200;
export const AD_IMPRESSION_LIMIT = 200;

export const CREDITS_PER_USD = 40_000 / 3;

export const CATALOG_TTL_MS = 10 * 60_000;
export const CATALOG_TIMEOUT_MS = 8_000;
export const CATALOG_ATTEMPTS = 2;
export const CATALOG_RETRY_MS = 1_000;
/**
 * When the catalog cannot be fetched, the provider is registered with no models
 * and the model picker loses every free-pi entry for that location. These are
 * the delays before each background attempt to fetch it again and re-register
 * the models, so a transient timeout heals without restarting OpenCode.
 */
export const CATALOG_RECOVERY_DELAYS_MS = [
  2_000, 5_000, 10_000, 20_000, 30_000, 60_000,
] as const;
/**
 * Once the burst above is exhausted, keep trying at this interval for as long
 * as no model is registered. A cold start during a long outage (VPN down, DPI
 * blocking the gateway) otherwise leaves the provider with zero models, and
 * OpenCode answers every free-pi prompt with "Model unavailable … not available
 * in this session's location" until the app is restarted.
 */
export const CATALOG_RECOVERY_INTERVAL_MS = 60_000;
/** Log one warning every N background attempts instead of one per minute. */
export const CATALOG_RECOVERY_LOG_EVERY = 10;
export const REGISTRY_TTL_MS = 5 * 60_000;
export const REGISTRY_RETRY_MS = 60_000;
export const REGISTRY_TIMEOUT_MS = 3_500;
/** The registry body is ~7 MB; reading it needs far more than the header budget. */
export const REGISTRY_BODY_TIMEOUT_MS = 60_000;
export const REGISTRY_ATTEMPTS = 2;
export const DEFAULT_MODELS_REGISTRY_URL = "https://models.opencode.ai";

export const QUOTA_TTL_MS = 30_000;
export const QUOTA_HTTP_TIMEOUT_MS = 5_000;
export const QUOTA_REFRESH_DEBOUNCE_MS = 1_000;

export const SESSION_RESET_COOLDOWN_MS = 15_000;
/**
 * Releasing a server slot is a tiny POST, but a VPN or a proxy adds a round
 * trip; 3s let the reset expire before the gateway answered and left the slot
 * locked until the next 429.
 */
export const SESSION_RESET_TIMEOUT_MS = 6_000;

/**
 * How long a free-pi session must stay quiet before its server slot is closed.
 * Background compaction can start right after the last step, so closing on the
 * execution event alone would race with it.
 */
export const SESSION_FINALIZE_DELAY_MS = 2_000;

export const OPENAI_COMPATIBLE_PACKAGE =
  "@opencode/ai/providers/openai-compatible";
