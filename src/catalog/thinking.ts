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

const GLM_MODEL_PATTERN = /(?:^|\/|-)glm-/i;

export function isGlmModel(modelID: string, statsID?: string): boolean {
  return (
    GLM_MODEL_PATTERN.test(modelID) ||
    (typeof statsID === "string" && GLM_MODEL_PATTERN.test(statsID))
  );
}

export function resolveThinkingProfile(
  modelID: string,
  options: { readonly statsID?: string; readonly reasoning?: boolean } = {},
): ThinkingProfile {
  const reasoning = options.reasoning ?? true;
  const glm = isGlmModel(modelID, options.statsID);
  return {
    reasoning,
    reasoningField: "reasoning_content",
    requireReasoning: reasoning,
    disableMode: glm ? "effort_only" : "chat_template_enable_thinking",
  };
}

export function modelCompatibility(profile: ThinkingProfile): ModelCompatibility {
  return {
    reasoningField: profile.reasoningField,
    requireReasoning: profile.requireReasoning,
    requireFinishReason: true,
    supportsPromptCacheKey: false,
  };
}

export function variantBodyForLevel(
  level: string,
  profile: ThinkingProfile,
): Record<string, unknown> | undefined {
  if (!profile.reasoning) return undefined;
  if (level === "none" && profile.disableMode === "chat_template_enable_thinking") {
    return { chat_template_kwargs: { enable_thinking: false } };
  }
  return undefined;
}
