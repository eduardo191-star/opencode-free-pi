/**
 * Outgoing wire request normalization and diagnostics for free-pi.
 *
 * Ensures every OpenAI-compatible JSON request sent to api.freepi.ai aligns
 * with the gateway's real thinking/reasoning behavior (measured with curl_cffi):
 * - Promotes camelCase thinking keys to snake_case when forwarded raw.
 * - Translates thinking opt-out (`none`/`disabled`/`enable_thinking: false`) to
 *   `chat_template_kwargs.enable_thinking: false` on DeepSeek/Particle/Qwen
 *   while avoiding that flag on GLM (where it causes HTTP 502).
 * - Guarantees `reasoning_content` (even `""`) on assistant tool-call turns so
 *   DeepSeek and Particle retain chain-of-thought across multi-step agent loops.
 */
import type { Deps } from "../deps.js";
import type { AgentRequestOverlay } from "../types.js";
export declare function normalizeThinkingPayload(payload: Record<string, unknown>, modelID: string, deps?: Deps): boolean;
export declare function normalizeReplayMessages(payload: Record<string, unknown>, modelID: string, deps?: Deps): boolean;
export declare function rememberAgentOverlay(deps: Deps, sessionID: string, agent: string | undefined, kind: string | undefined, overlay: AgentRequestOverlay): void;
export declare function getAgentOverlay(deps: Deps, sessionID: string, agent: string | undefined, kind: string | undefined): AgentRequestOverlay | undefined;
/**
 * Normalizes thinking parameters and multi-turn tool replay on outgoing JSON
 * requests, then caches the exact wire body for overflow diagnosis and tracing.
 */
export declare function prepareWireRequest(deps: Deps, event: any): Promise<void>;
