/** Identifiers and defaults shared by every part of the plugin. */

export const PROVIDER_ID = "free-pi";
export const DEFENSE_PROVIDER_ID = "free-pi-defense";

export const DEFAULT_BASE_URL = "https://api.freepi.ai";
export const DEFAULT_CLIENT_VERSION = "0.6.30";
export const CONSENT_VERSION = "4";

/**
 * The model a fresh session gets when the user has not chosen one. The
 * catalog's own `default_model` (`particle`) is fast for simple chats, whereas
 * `glm-5.3-flash` reasons longest among the unlimited free models for coding.
 * The catalog default stays the fallback if this id disappears.
 */
export const DEFAULT_FREE_MODEL_ID = "glm-5.3-flash";

/** Starting context window; adjusted dynamically by observed prompt limits. */
export const CONTEXT_WINDOW = 200_000;
/** Largest window the plugin will ever advertise. */
export const MAX_CONTEXT_WINDOW = 1_000_000;
export const MAX_OUTPUT_TOKENS = 32_768;
/**
 * Upper bound for a model that publishes a larger output budget. Reasoning
 * tokens share this budget, so models with larger output limits must not be
 * pinned to 32k where long reasoning would starve content output.
 */
export const MAX_OUTPUT_TOKENS_CEILING = 131_072;

export const AD_CONTEXT_HEADER = "x-ad-context";
/** Explicit opt-out value expected by the gateway when context is suppressed. */
export const AD_CONTEXT_OPT_OUT = "none";
export const SUBAGENT_HEADER = "x-freepi-subagent";

/**
 * Default reasoning effort when no variant or agent override is selected.
 * Probing api.freepi.ai with curl_cffi showed `reasoning_effort` (`none`
 * through `max`) is accepted cleanly and `max` yields deep reasoning while
 * still allowing explicit opt-out via the `none` variant.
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

/** HTTP idle timeout for response headers and stream chunks. */
export const HEADER_TIMEOUT_MS = 300_000;
export const CHUNK_TIMEOUT_MS = 300_000;

/** Tool outcome headers emitted by the free-pi provider CLI. */
export const TOOL_META_HEADER = "x-freepi-tool-meta";
export const TOOL_ERRORS_HEADER = "x-freepi-tool-errors";
export const TOOL_META_BUDGET = 1_500;
export const TOOL_ID_LIMIT = 50;

export const SESSION_TRACK_LIMIT = 200;
export const AUTH_SKEW_MS = 60_000;
export const AUTH_TIMEOUT_MS = 15 * 60_000;
export const AUTH_NETWORK_FAILURES = 6;
/** Fallback token lifetime when the JWT carries no `exp` (90 days). */
export const DEFAULT_TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60_000;
export const REFRESH_PREFIX = "free-pi:v1:";

export const AD_CONTEXT_MAX_CHARS = 1_000;
export const AD_REQUEST_TIMEOUT_MS = 5_000;
export const AD_IMPRESSION_TIMEOUT_MS = 3_000;
export const AD_TURN_LIMIT = 200;
export const AD_IMPRESSION_LIMIT = 200;

export const CATALOG_TTL_MS = 10 * 60_000;
export const CATALOG_TIMEOUT_MS = 8_000;
export const CATALOG_ATTEMPTS = 2;
export const CATALOG_RETRY_MS = 1_000;

export const CATALOG_RECOVERY_DELAYS_MS = [
  2_000, 5_000, 10_000, 20_000, 30_000, 60_000,
] as const;
export const CATALOG_RECOVERY_INTERVAL_MS = 60_000;
export const CATALOG_RECOVERY_LOG_EVERY = 10;

export const REGISTRY_TTL_MS = 5 * 60_000;
export const REGISTRY_RETRY_MS = 60_000;
export const REGISTRY_TIMEOUT_MS = 3_500;
export const REGISTRY_BODY_TIMEOUT_MS = 60_000;
export const REGISTRY_ATTEMPTS = 2;
export const DEFAULT_MODELS_REGISTRY_URL = "https://models.opencode.ai";

export const QUOTA_TTL_MS = 30_000;
export const QUOTA_HTTP_TIMEOUT_MS = 5_000;

export const SESSION_RESET_COOLDOWN_MS = 15_000;
export const SESSION_RESET_TIMEOUT_MS = 6_000;

/**
 * Quiet delay before closing a primary session slot so background compaction
 * can start after the final step. Subagent sessions finalize faster to free
 * scarce concurrent server slots promptly.
 */
export const SESSION_FINALIZE_DELAY_MS = 2_000;
export const SUBAGENT_FINALIZE_DELAY_MS = 250;

export const OPENAI_COMPATIBLE_PACKAGE =
  "@opencode/ai/providers/openai-compatible";
