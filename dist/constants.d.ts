/** Identifiers and defaults shared by every part of the plugin. */
export declare const PROVIDER_ID = "free-pi";
export declare const DEFENSE_PROVIDER_ID = "free-pi-defense";
export declare const INTEGRATION_ID = "free-pi";
export declare const PROVIDER_NAME = "Free Pi";
export declare const DEFENSE_PROVIDER_NAME = "Free Pi Defense";
export declare const DEFAULT_BASE_URL = "https://api.freepi.ai";
export declare const DEFAULT_CLIENT_VERSION = "0.6.28";
export declare const CONSENT_VERSION = "4";
/**
 * The model a fresh session gets when the user has not chosen one. The
 * catalog's own `default_model` points at the fastest cheap model, which is
 * right for the phone app but wrong for coding work: an unset effort makes the
 * free models answer before they think. `glm-5.3-flash` reasons longest of the
 * free models, so it is the better default here; the catalog default stays the
 * fallback when this id ever disappears.
 */
export declare const DEFAULT_FREE_MODEL_ID = "glm-5.3-flash";
/**
 * The provider CLI's window. The gateway enforces its own ceiling but does not
 * publish it, so this is the starting point; `verifyGatewayWindow` replaces it
 * with what the server actually accepts.
 */
export declare const CONTEXT_WINDOW = 200000;
/** Largest window the plugin will ever advertise after measuring the gateway. */
export declare const MAX_CONTEXT_WINDOW = 1000000;
export declare const MAX_OUTPUT_TOKENS = 32768;
/**
 * Upper bound for a model that publishes a larger output budget. Reasoning
 * tokens share this budget, so a model that can emit more must not be pinned to
 * the CLI's 32k: a long chain of thought would consume it and leave `content`
 * empty.
 */
export declare const MAX_OUTPUT_TOKENS_CEILING = 131072;
/** How long a measured gateway window is trusted before checking again. */
export declare const VERIFY_LIMITS_TTL_MS: number;
export declare const AD_CONTEXT_HEADER = "x-ad-context";
/**
 * The CLI sends `none` when the ad context is unavailable or private instead of
 * omitting the header; the server expects the explicit opt-out to rotate ads.
 */
export declare const AD_CONTEXT_OPT_OUT = "none";
export declare const SUBAGENT_HEADER = "x-freepi-subagent";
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
export declare const DEFAULT_REASONING_EFFORT = "max";
export declare const REASONING_EFFORTS: readonly ["none", "minimal", "low", "medium", "high", "max"];
export declare const DEFAULT_THINKING_LEVELS: readonly ["none", "minimal", "low", "medium", "high", "max"];
/** pi-ai's HTTP idle timeout for headers and body chunks. */
export declare const HEADER_TIMEOUT_MS = 300000;
export declare const CHUNK_TIMEOUT_MS = 300000;
/** pi's retry policy: 3 retries, 2s base, 60s cap. */
export declare const RETRY_MAX_RETRIES = 3;
export declare const RETRY_BASE_DELAY_MS = 2000;
export declare const RETRY_MAX_DELAY_MS = 60000;
/**
 * Transport failures (a refused or dropped connection, DNS blips) usually
 * clear on their own. OpenCode stops after its own retries, which can end a
 * turn during a brief local network or service restart, so the plugin gives
 * them a longer budget before giving up.
 */
export declare const TRANSPORT_RETRY_MAX = 5;
export declare const TRANSPORT_RETRY_BASE_MS = 2000;
export declare const TRANSPORT_RETRY_MAX_DELAY_MS = 30000;
/**
 * free-pi allows one in-flight request per `x-session-id` and answers a second
 * one with `429 concurrent`. OpenCode does not retry that itself, and a slot
 * can leak server-side, so the plugin rotates the wire session id and retries.
 */
export declare const CONCURRENT_RETRY_MAX = 6;
export declare const CONCURRENT_RETRY_BASE_MS = 1000;
export declare const CONCURRENT_RETRY_MAX_DELAY_MS = 15000;
/** Tool outcome headers emitted by the free-pi provider CLI. */
export declare const TOOL_META_HEADER = "x-freepi-tool-meta";
export declare const TOOL_ERRORS_HEADER = "x-freepi-tool-errors";
export declare const COMPACTED_HEADER = "x-freepi-compacted";
export declare const TOOL_META_BUDGET = 1500;
export declare const TOOL_ID_LIMIT = 50;
export declare const SESSION_TRACK_LIMIT = 200;
export declare const AUTH_SKEW_MS = 60000;
export declare const AUTH_TIMEOUT_MS: number;
export declare const AUTH_NETWORK_FAILURES = 6;
/** Fallback token lifetime when the JWT carries no `exp`. Measured free-pi
 * tokens live 90 days; this fallback only applies when the header is missing. */
export declare const DEFAULT_TOKEN_LIFETIME_MS: number;
export declare const REFRESH_PREFIX = "free-pi:v1:";
export declare const AD_CONTEXT_MAX_CHARS = 1000;
export declare const AD_REQUEST_TIMEOUT_MS = 5000;
export declare const AD_IMPRESSION_TIMEOUT_MS = 3000;
export declare const AD_TURN_LIMIT = 200;
export declare const AD_IMPRESSION_LIMIT = 200;
export declare const CREDITS_PER_USD: number;
export declare const CATALOG_TTL_MS: number;
export declare const CATALOG_TIMEOUT_MS = 8000;
export declare const CATALOG_ATTEMPTS = 2;
export declare const CATALOG_RETRY_MS = 1000;
/**
 * When the catalog cannot be fetched, the provider is registered with no models
 * and the model picker loses every free-pi entry for that location. These are
 * the delays before each background attempt to fetch it again and re-register
 * the models, so a transient timeout heals without restarting OpenCode.
 */
export declare const CATALOG_RECOVERY_DELAYS_MS: readonly [2000, 5000, 10000, 20000, 30000, 60000];
/**
 * Once the burst above is exhausted, keep trying at this interval for as long
 * as no model is registered. A cold start during a long outage (VPN down, DPI
 * blocking the gateway) otherwise leaves the provider with zero models, and
 * OpenCode answers every free-pi prompt with "Model unavailable … not available
 * in this session's location" until the app is restarted.
 */
export declare const CATALOG_RECOVERY_INTERVAL_MS = 60000;
/** Log one warning every N background attempts instead of one per minute. */
export declare const CATALOG_RECOVERY_LOG_EVERY = 10;
export declare const REGISTRY_TTL_MS: number;
export declare const REGISTRY_RETRY_MS = 60000;
export declare const REGISTRY_TIMEOUT_MS = 3500;
/** The registry body is ~7 MB; reading it needs far more than the header budget. */
export declare const REGISTRY_BODY_TIMEOUT_MS = 60000;
export declare const REGISTRY_ATTEMPTS = 2;
export declare const DEFAULT_MODELS_REGISTRY_URL = "https://models.opencode.ai";
export declare const QUOTA_TTL_MS = 30000;
export declare const QUOTA_HTTP_TIMEOUT_MS = 5000;
export declare const QUOTA_REFRESH_DEBOUNCE_MS = 1000;
export declare const SESSION_RESET_COOLDOWN_MS = 15000;
/**
 * Releasing a server slot is a tiny POST, but a VPN or a proxy adds a round
 * trip; 3s let the reset expire before the gateway answered and left the slot
 * locked until the next 429.
 */
export declare const SESSION_RESET_TIMEOUT_MS = 6000;
/**
 * How long a free-pi session must stay quiet before its server slot is closed.
 * Background compaction can start right after the last step, so closing on the
 * execution event alone would race with it.
 */
export declare const SESSION_FINALIZE_DELAY_MS = 2000;
export declare const OPENAI_COMPATIBLE_PACKAGE = "@opencode/ai/providers/openai-compatible";
