/**
 * Diagnostic dump of what the plugin actually sends to free-pi.
 *
 * Enabled with `FREE_PI_TRACE=1`. Reports tool completeness, retained
 * reasoning across turns, and normalized thinking parameters without mutating
 * normal runtime behavior.
 */

import type { Deps } from "../deps.js";

type TraceMessage = {
  role?: string;
  content?: unknown;
  tool_calls?: unknown;
  reasoning_content?: unknown;
};

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: any) =>
      typeof part?.text === "string"
        ? part.text
        : typeof part?.thinking === "string"
          ? part.thinking
          : "",
    )
    .join("");
}

export function traceRequestBody(
  deps: Deps,
  sessionID: string,
  body: string,
  headers?: Headers,
): void {
  if (process.env.FREE_PI_TRACE !== "1") return;
  try {
    const parsed = JSON.parse(body) as {
      model?: string;
      messages?: TraceMessage[];
      tools?: Array<{ function?: { name?: string } }>;
      reasoning_effort?: unknown;
      thinking?: unknown;
      enable_thinking?: unknown;
      chat_template_kwargs?: unknown;
    };
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const roles: Record<string, number> = {};
    let textChars = 0;
    let reasoningChars = 0;
    let toolChars = 0;
    let assistantToolMessages = 0;
    let assistantWithReasoningContent = 0;
    for (const message of messages) {
      const role = message.role ?? "?";
      roles[role] = (roles[role] ?? 0) + 1;
      if (role === "assistant" && typeof message.reasoning_content === "string") {
        assistantWithReasoningContent += 1;
        reasoningChars += message.reasoning_content.length;
      }
      if (
        role === "assistant" &&
        Array.isArray(message.tool_calls) &&
        message.tool_calls.length > 0
      ) {
        assistantToolMessages += 1;
      }
      if (Array.isArray(message.content)) {
        for (const part of message.content as any[]) {
          if (part?.type === "text" && typeof part.text === "string") {
            textChars += part.text.length;
          } else if (
            (part?.type === "reasoning" || part?.type === "thinking") &&
            typeof part.text === "string"
          ) {
            reasoningChars += part.text.length;
          } else if (part?.type === "tool-result") {
            toolChars += JSON.stringify(part.result ?? "").length;
          }
        }
      }
      if (typeof message.content === "string") {
        if (role === "tool") toolChars += message.content.length;
        else textChars += message.content.length;
      }
      if (Array.isArray(message.tool_calls)) {
        toolChars += JSON.stringify(message.tool_calls).length;
      }
    }
    const tools = Array.isArray(parsed.tools)
      ? parsed.tools.map((tool) => tool?.function?.name ?? "?")
      : [];
    const last = messages.at(-1);
    const lastRealUser = [...messages]
      .reverse()
      .find((message) => message.role === "user") as
      | Record<string, unknown>
      | undefined;
    deps.log.info("free-pi trace request", {
      sessionID,
      model: parsed.model,
      messages: messages.length,
      roles,
      textChars,
      reasoningChars,
      toolChars,
      assistantToolMessages,
      assistantWithReasoningContent,
      reasoningEffort: parsed.reasoning_effort,
      thinking: parsed.thinking,
      enableThinking: parsed.enable_thinking,
      chatTemplateKwargs: parsed.chat_template_kwargs,
      tools: tools.length,
      toolNames: tools,
      lastRole: last?.role,
      lastStart: textOf(last?.content).slice(0, 80).replace(/\n/g, " "),
      lastRealUserKeys: lastRealUser ? Object.keys(lastRealUser) : [],
      lastRealUserSynthetic:
        (lastRealUser as any)?.synthetic ??
        (lastRealUser as any)?.metadata?.source ??
        null,
      ...headerTrace(headers),
    });
  } catch {
    // Non-JSON bodies have nothing structured to trace.
  }
}

/** Summarizes diagnostic headers without logging tokens or full ad prompts. */
function headerTrace(headers: Headers | undefined): Record<string, unknown> {
  if (!headers) return {};
  const ad = headers.get("x-ad-context");
  let adUserChars = 0;
  let adAssistantChars = 0;
  let adUserStart = "";
  if (ad && ad !== "none") {
    try {
      const payload = JSON.parse(
        Buffer.from(ad, "base64url").toString("utf8"),
      ) as { user?: string; assistant?: string };
      adUserChars = payload.user?.length ?? 0;
      adAssistantChars = payload.assistant?.length ?? 0;
      adUserStart = (payload.user ?? "").slice(0, 60).replace(/\s+/g, " ");
    } catch {
      adUserChars = ad.length;
    }
  }
  const session = headers.get("x-session-id") ?? "";
  return {
    xTurnID: headers.get("x-turn-id") ?? "",
    xSessionSuffix: session.includes("-r") ? session.slice(session.indexOf("-r")) : "",
    xAdContext: ad === "none" ? "none" : `${adUserChars}u/${adAssistantChars}a`,
    xAdUserStart: adUserStart,
    xSubagent: headers.get("x-freepi-subagent") ?? "",
    xToolMeta: headers.get("x-freepi-tool-meta") ?? "",
  };
}
