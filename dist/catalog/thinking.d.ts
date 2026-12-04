/**
 * Thinking/reasoning capabilities and wire compatibility profiles per model family.
 *
 * Probed against https://api.freepi.ai with curl_cffi:
 * - Native streamed/replayed reasoning field is `reasoning_content`.
 * - Multi-turn tool_calls replay requires `reasoning_content` (even `""`) so
 *   DeepSeek models keep thinking across tool steps and retain T1 reasoning.
 * - Non-GLM reasoning models (DeepSeek, Particle, Qwen, etc.) ignore top-level
 *   `reasoning_effort: "none"` and require `chat_template_kwargs.enable_thinking: false`
 *   to disable thinking.
 * - GLM models reject `chat_template_kwargs.enable_thinking: false` with HTTP 502
 *   upstream_error, so GLM must rely on `reasoning_effort` without that template kwarg.
 */
import type { ModelCompatibility, ThinkingProfile } from "../types.js";
export declare function isGlmModel(modelID: string, statsID?: string): boolean;
export declare function resolveThinkingProfile(modelID: string, options?: {
    readonly statsID?: string;
    readonly reasoning?: boolean;
}): ThinkingProfile;
export declare function modelCompatibility(profile: ThinkingProfile): ModelCompatibility;
export declare function variantBodyForLevel(level: string, profile: ThinkingProfile): Record<string, unknown> | undefined;
