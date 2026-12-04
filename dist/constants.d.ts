/** Identifiers and defaults shared by every part of the plugin. */
export declare const PROVIDER_ID = "free-pi";
export declare const DEFENSE_PROVIDER_ID = "free-pi-defense";
export declare const DEFAULT_BASE_URL = "https://api.freepi.ai";
export declare const DEFAULT_CLIENT_VERSION = "0.6.30";
export declare const CONSENT_VERSION = "4";
/**
 * The model a fresh session gets when the user has not chosen one. The
 * catalog's own `default_model` (`particle`) is fast for simple chats, whereas
 * `glm-5.3-flash` reasons longest among the unlimited free models for coding.
 * The catalog default stays the fallback if this id disappears.
 */
export declare const DEFAULT_FREE_MODEL_ID = "glm-5.3-flash";
/** Starting context window; adjusted dynamically by observed prompt limits. */
export declare const CONTEXT_WINDOW = 200000;
/** Largest window the plugin will ever advertise. */
export declare const MAX_CONTEXT_WINDOW = 1000000;
export declare const MAX_OUTPUT_TOKENS = 32768;
/**
 * Upper bound for a model that publishes a larger output budget. Reasoning
 * tokens share this budget, so models with larger output limits must not be
 * pinned to 32k where long reasoning would starve content output.
 */
export declare const MAX_OUTPUT_TOKENS_CEILING = 131072;
export declare const AD_CONTEXT_HEADER = "x-ad-context";
/** Explicit opt-out value expected by the gateway when context is suppressed. */
export declare const AD_CONTEXT_OPT_OUT = "none";
export declare const SUBAGENT_HEADER = "x-freepi-subagent";
/**
 * Default reasoning effort when no variant or agent override is selected.
 * Probing api.freepi.ai with curl_cffi showed `reasoning_effort` (`none`
 * through `max`) is accepted cleanly and `max` yields deep reasoning while
 * still allowing explicit opt-out via the `none` variant.
 */
export declare const DEFAULT_REASONING_EFFORT = "max";
export declare const REASONING_EFFORTS: readonly ["none", "minimal", "low", "medium", "high", "max"];
export declare const DEFAULT_THINKING_LEVELS: readonly ["none", "minimal", "low", "medium", "high", "max"];
/** HTTP idle timeout for response headers and stream chunks. */
export declare const HEADER_TIMEOUT_MS = 300000;
export declare const CHUNK_TIMEOUT_MS = 300000;
/** Tool outcome headers emitted by the free-pi provider CLI. */
export declare const TOOL_META_HEADER = "x-freepi-tool-meta";
export declare const TOOL_ERRORS_HEADER = "x-freepi-tool-errors";
export declare const TOOL_META_BUDGET = 1500;
export declare const TOOL_ID_LIMIT = 50;
export declare const SESSION_TRACK_LIMIT = 200;
export declare const AUTH_SKEW_MS = 60000;
export declare const AUTH_TIMEOUT_MS: number;
export declare const AUTH_NETWORK_FAILURES = 6;
/** Fallback token lifetime when the JWT carries no `exp` (90 days). */
export declare const DEFAULT_TOKEN_LIFETIME_MS: number;
export declare const REFRESH_PREFIX = "free-pi:v1:";
export declare const AD_CONTEXT_MAX_CHARS = 1000;
export declare const AD_REQUEST_TIMEOUT_MS = 5000;
export declare const AD_IMPRESSION_TIMEOUT_MS = 3000;
export declare const AD_TURN_LIMIT = 200;
export declare const AD_IMPRESSION_LIMIT = 200;
export declare const CATALOG_TTL_MS: number;
export declare const CATALOG_TIMEOUT_MS = 8000;
export declare const CATALOG_ATTEMPTS = 2;
export declare const CATALOG_RETRY_MS = 1000;
export declare const CATALOG_RECOVERY_DELAYS_MS: readonly [2000, 5000, 10000, 20000, 30000, 60000];
export declare const CATALOG_RECOVERY_INTERVAL_MS = 60000;
export declare const CATALOG_RECOVERY_LOG_EVERY = 10;
export declare const REGISTRY_TTL_MS: number;
export declare const REGISTRY_RETRY_MS = 60000;
export declare const REGISTRY_TIMEOUT_MS = 3500;
export declare const REGISTRY_BODY_TIMEOUT_MS = 60000;
export declare const REGISTRY_ATTEMPTS = 2;
export declare const DEFAULT_MODELS_REGISTRY_URL = "https://models.opencode.ai";
export declare const QUOTA_TTL_MS = 30000;
export declare const QUOTA_HTTP_TIMEOUT_MS = 5000;
export declare const SESSION_RESET_COOLDOWN_MS = 15000;
export declare const SESSION_RESET_TIMEOUT_MS = 6000;
/**
 * Quiet delay before closing a primary session slot so background compaction
 * can start after the final step. Subagent sessions finalize faster to free
 * scarce concurrent server slots promptly.
 */
export declare const SESSION_FINALIZE_DELAY_MS = 2000;
export declare const SUBAGENT_FINALIZE_DELAY_MS = 250;
export declare const OPENAI_COMPATIBLE_PACKAGE = "@opencode/ai/providers/openai-compatible";
