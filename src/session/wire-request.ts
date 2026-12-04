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

import { resolveThinkingProfile } from "../catalog/thinking.js";
import type { Deps } from "../deps.js";
import type { AgentRequestOverlay } from "../types.js";
import { trimMap } from "../utils/async.js";
import { traceRequestBody } from "./trace.js";

const REPLAY_BODY_LIMIT = 24;

const CAMEL_TO_SNAKE_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ["reasoningEffort", "reasoning_effort"],
  ["enableThinking", "enable_thinking"],
  ["thinkingBudget", "thinking_budget"],
  ["reasoningBudget", "reasoning_budget"],
  ["clearThinking", "clear_thinking"],
  ["preserveThinking", "preserve_thinking"],
  ["reasoningSplit", "reasoning_split"],
  ["chatTemplateKwargs", "chat_template_kwargs"],
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requestKey(sessionID: string, request: Request): string {
  const turn = request.headers.get("x-turn-id") ?? "";
  return `${sessionID}\u0000${turn}\u0000${request.url}`;
}

function isJson(request: Request): boolean {
  return (request.headers.get("content-type") ?? "").includes("json");
}

function mergeJsonObject(
  base: Record<string, unknown>,
  overlay: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    if (value === undefined) continue;
    const existing = merged[key];
    if (isRecord(existing) && isRecord(value)) {
      merged[key] = mergeJsonObject(existing, value);
    } else if (!(key in merged)) {
      merged[key] = value;
    }
  }
  return merged;
}

export function normalizeThinkingPayload(
  payload: Record<string, unknown>,
  modelID: string,
  deps?: Deps,
): boolean {
  let changed = false;

  for (const [camel, snake] of CAMEL_TO_SNAKE_OPTIONS) {
    if (!(camel in payload)) continue;
    if (payload[camel] !== undefined && payload[snake] === undefined) {
      payload[snake] = payload[camel];
    }
    delete payload[camel];
    changed = true;
  }

  if (isRecord(payload.thinking)) {
    const thinking = { ...payload.thinking };
    let thinkingChanged = false;
    if ("clearThinking" in thinking) {
      if (
        typeof thinking.clearThinking === "boolean" &&
        thinking.clear_thinking === undefined
      ) {
        thinking.clear_thinking = thinking.clearThinking;
      }
      delete thinking.clearThinking;
      thinkingChanged = true;
    }
    if ("budgetTokens" in thinking) {
      if (
        typeof thinking.budgetTokens === "number" &&
        thinking.budget_tokens === undefined
      ) {
        thinking.budget_tokens = thinking.budgetTokens;
      }
      delete thinking.budgetTokens;
      thinkingChanged = true;
    }
    if (thinkingChanged) {
      payload.thinking = thinking;
      changed = true;
    }
  }

  const profile =
    deps?.state.thinkingProfiles.get(modelID) ??
    resolveThinkingProfile(modelID);
  const templateKwargs = isRecord(payload.chat_template_kwargs)
    ? { ...payload.chat_template_kwargs }
    : undefined;
  const thinkingObj = isRecord(payload.thinking) ? payload.thinking : undefined;
  const reasoningObj = isRecord(payload.reasoning)
    ? payload.reasoning
    : undefined;

  const isOff =
    payload.reasoning_effort === "none" ||
    payload.enable_thinking === false ||
    thinkingObj?.type === "disabled" ||
    templateKwargs?.enable_thinking === false ||
    templateKwargs?.thinking === false ||
    reasoningObj?.enabled === false;

  const isOn =
    !isOff &&
    ((typeof payload.reasoning_effort === "string" &&
      payload.reasoning_effort !== "none") ||
      payload.enable_thinking === true ||
      thinkingObj?.type === "enabled" ||
      thinkingObj?.type === "adaptive" ||
      templateKwargs?.enable_thinking === true ||
      templateKwargs?.thinking === true ||
      reasoningObj?.enabled === true);

  if (profile.disableMode === "effort_only") {
    // GLM models reject `chat_template_kwargs.enable_thinking = false` with 502.
    if (templateKwargs && templateKwargs.enable_thinking === false) {
      delete templateKwargs.enable_thinking;
      if (Object.keys(templateKwargs).length === 0) {
        delete payload.chat_template_kwargs;
      } else {
        payload.chat_template_kwargs = templateKwargs;
      }
      changed = true;
    }
    if (isOff && payload.reasoning_effort === undefined) {
      payload.reasoning_effort = "none";
      changed = true;
    }
  } else if (profile.reasoning) {
    // DeepSeek / Particle / Qwen need chat_template_kwargs to actually turn off.
    if (isOff) {
      if (templateKwargs?.enable_thinking !== false) {
        payload.chat_template_kwargs = {
          ...(templateKwargs ?? {}),
          enable_thinking: false,
        };
        changed = true;
      }
    } else if (isOn && templateKwargs?.enable_thinking === false) {
      templateKwargs.enable_thinking = true;
      payload.chat_template_kwargs = templateKwargs;
      changed = true;
    }
  }

  return changed;
}

export function normalizeReplayMessages(
  payload: Record<string, unknown>,
  modelID: string,
  deps?: Deps,
): boolean {
  const profile =
    deps?.state.thinkingProfiles.get(modelID) ??
    resolveThinkingProfile(modelID);
  if (!profile.requireReasoning || !Array.isArray(payload.messages)) {
    return false;
  }

  let changed = false;
  for (const message of payload.messages) {
    if (!isRecord(message) || message.role !== "assistant") continue;
    if (typeof message.reasoning_content === "string") continue;

    if (typeof message.reasoning_text === "string") {
      message.reasoning_content = message.reasoning_text;
      changed = true;
      continue;
    }
    if (typeof message.reasoning === "string") {
      message.reasoning_content = message.reasoning;
      changed = true;
      continue;
    }
    if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
      // Sending `reasoning_content: ""` when empty prevents DeepSeek from
      // halting reasoning on the follow-up tool step.
      message.reasoning_content = "";
      changed = true;
    }
  }
  return changed;
}

function overlayKey(
  sessionID: string,
  agent: string | undefined,
  kind: string | undefined,
): string {
  return `${sessionID}\u0000${agent ?? ""}\u0000${kind ?? "primary"}`;
}

export function rememberAgentOverlay(
  deps: Deps,
  sessionID: string,
  agent: string | undefined,
  kind: string | undefined,
  overlay: AgentRequestOverlay,
): void {
  const key = overlayKey(sessionID, agent, kind);
  deps.state.pendingAgentOverlays.delete(key);
  deps.state.pendingAgentOverlays.set(key, overlay);
  trimMap(deps.state.pendingAgentOverlays, 400);
}

export function getAgentOverlay(
  deps: Deps,
  sessionID: string,
  agent: string | undefined,
  kind: string | undefined,
): AgentRequestOverlay | undefined {
  return deps.state.pendingAgentOverlays.get(overlayKey(sessionID, agent, kind));
}

function recordReplayBody(
  deps: Deps,
  sessionID: string,
  request: Request,
  body: string,
): void {
  const key = requestKey(sessionID, request);
  deps.state.replayBodies.delete(key);
  deps.state.replayBodies.set(key, body);
  trimMap(deps.state.replayBodies, REPLAY_BODY_LIMIT);
  traceRequestBody(deps, sessionID, body, request.headers);
}

/**
 * Normalizes thinking parameters and multi-turn tool replay on outgoing JSON
 * requests, then caches the exact wire body for overflow diagnosis and tracing.
 */
export async function prepareWireRequest(
  deps: Deps,
  event: any,
): Promise<void> {
  const request = event?.request;
  if (!(request instanceof Request) || !isJson(request) || !event.sessionID) {
    return;
  }

  let bodyText: string;
  try {
    bodyText = await request.clone().text();
  } catch {
    return;
  }
  if (!bodyText) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    recordReplayBody(deps, event.sessionID, request, bodyText);
    return;
  }

  if (!isRecord(parsed)) {
    recordReplayBody(deps, event.sessionID, request, bodyText);
    return;
  }

  let changed = false;
  const agentOverlay = getAgentOverlay(
    deps,
    event.sessionID,
    event.agent,
    event.kind,
  );
  if (agentOverlay?.body && !event.model?.variant) {
    const merged = mergeJsonObject(parsed, agentOverlay.body);
    Object.assign(parsed, merged);
    changed = true;
  }

  const modelID =
    typeof parsed.model === "string" && parsed.model.length > 0
      ? parsed.model
      : String(event.model?.id ?? "");

  if (normalizeThinkingPayload(parsed, modelID, deps)) changed = true;
  if (normalizeReplayMessages(parsed, modelID, deps)) changed = true;

  if (!changed) {
    recordReplayBody(deps, event.sessionID, request, bodyText);
    return;
  }

  const nextBody = JSON.stringify(parsed);
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const updated = new Request(request.url, {
    method: request.method,
    headers,
    body: nextBody,
  });
  event.request = updated;
  recordReplayBody(deps, event.sessionID, updated, nextBody);
}
