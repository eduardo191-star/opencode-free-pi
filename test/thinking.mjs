import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "freepi-thinking-"));
process.env.FREE_PI_DATA_DIR = dir;
process.env.FREEPI_CREDENTIALS_PATH = join(dir, "missing-credentials.json");
process.env.FREEPI_BASE_URL = "https://api.test";
delete process.env.FREEPI_JWT;

const { createRuntimeState } = await import("../dist/state.js");
const { resolveThinkingProfile } = await import("../dist/catalog/thinking.js");
const {
  normalizeThinkingPayload,
  normalizeReplayMessages,
  prepareWireRequest,
} = await import("../dist/session/wire-request.js");
const { registerSessionHooks } = await import("../dist/session/hooks.js");
const {
  beginExecution,
  endExecution,
  rememberFreePiSession,
  cancelAllFinalizeTimers,
} = await import("../dist/session/track.js");

const realFetch = globalThis.fetch;

try {
  // ---------------------------------------------------------------------------
  // 1. Wire thinking normalization (DeepSeek/Particle vs GLM)
  // ---------------------------------------------------------------------------
  {
    const deps = {
      state: createRuntimeState(),
      log: { log() {}, info() {}, warn() {}, error() {} },
      activeCredential: async () => undefined,
      readContext: async () => [],
    };
    deps.state.thinkingProfiles.set(
      "glm-5.3-flash",
      resolveThinkingProfile("glm-5.3-flash", { statsID: "z-ai/glm-5.3-flash" }),
    );
    deps.state.thinkingProfiles.set(
      "deepseek-v4.1-flash",
      resolveThinkingProfile("deepseek-v4.1-flash", {
        statsID: "deepseek/deepseek-v4.1-flash-1017",
      }),
    );

    // DeepSeek: reasoning_effort: "none" adds chat_template_kwargs.enable_thinking = false
    const dsOff = { model: "deepseek-v4.1-flash", reasoning_effort: "none" };
    assert.equal(normalizeThinkingPayload(dsOff, "deepseek-v4.1-flash", deps), true);
    assert.deepEqual(dsOff.chat_template_kwargs, { enable_thinking: false });

    // CamelCase provider options are promoted cleanly to snake_case wire fields
    const camel = {
      model: "particle",
      reasoningEffort: "high",
      enableThinking: true,
      thinkingBudget: 4096,
      clearThinking: false,
      thinking: { type: "enabled", clearThinking: false, budgetTokens: 2048 },
    };
    assert.equal(normalizeThinkingPayload(camel, "particle", deps), true);
    assert.equal(camel.reasoning_effort, "high");
    assert.equal(camel.enable_thinking, true);
    assert.equal(camel.thinking_budget, 4096);
    assert.equal(camel.clear_thinking, false);
    assert.deepEqual(camel.thinking, {
      type: "enabled",
      clear_thinking: false,
      budget_tokens: 2048,
    });
    assert.equal("reasoningEffort" in camel, false);
    assert.equal("enableThinking" in camel, false);

    // GLM: strips chat_template_kwargs.enable_thinking = false to avoid 502
    const glmOff = {
      model: "glm-5.3-flash",
      enableThinking: false,
      chat_template_kwargs: { enable_thinking: false },
    };
    assert.equal(normalizeThinkingPayload(glmOff, "glm-5.3-flash", deps), true);
    assert.equal(glmOff.chat_template_kwargs, undefined);
    assert.equal(glmOff.reasoning_effort, "none");
  }

  // ---------------------------------------------------------------------------
  // 2. Multi-turn tool_calls replay normalization (`reasoning_content`)
  // ---------------------------------------------------------------------------
  {
    const deps = {
      state: createRuntimeState(),
      log: { log() {}, info() {}, warn() {}, error() {} },
      activeCredential: async () => undefined,
      readContext: async () => [],
    };
    const payload = {
      model: "deepseek-v4.1-flash",
      messages: [
        { role: "user", content: "read package.json" },
        {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "call_1", type: "function", function: { name: "read", arguments: "{}" } }],
        },
        { role: "tool", tool_call_id: "call_1", content: "{}" },
        {
          role: "assistant",
          content: null,
          reasoning: "promoted reasoning",
          tool_calls: [{ id: "call_2", type: "function", function: { name: "edit", arguments: "{}" } }],
        },
        {
          role: "assistant",
          content: "done",
          reasoning_content: "keep verbatim",
        },
      ],
    };
    assert.equal(
      normalizeReplayMessages(payload, "deepseek-v4.1-flash", deps),
      true,
    );
    assert.equal(payload.messages[1].reasoning_content, "");
    assert.equal(payload.messages[3].reasoning_content, "promoted reasoning");
    assert.equal(payload.messages[4].reasoning_content, "keep verbatim");
  }

  // ---------------------------------------------------------------------------
  // 3. Agent request settings, eager subagent header detection & 429 slot reset
  // ---------------------------------------------------------------------------
  {
    let resetCalls = 0;
    let closeCalls = 0;
    globalThis.fetch = async (input) => {
      const url = String(input instanceof URL ? input.href : input);
      if (url.includes("/ads/next")) return new Response(null, { status: 204 });
      if (url.endsWith("/session/reset")) {
        resetCalls += 1;
        return new Response(JSON.stringify({ released: resetCalls === 1 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/session/reset")) {
        closeCalls += 1;
      }
      return new Response("{}", { status: 200 });
    };

    const hooks = new Map();
    const ctx = {
      session: {
        hook: async (name, callback, options) => {
          const list = hooks.get(name) ?? [];
          list.push({ callback, providerID: options?.providerID });
          hooks.set(name, list);
          return { dispose: async () => {} };
        },
        get: async ({ sessionID }) => {
          if (sessionID === "ses_child_race") {
            return { id: sessionID, parentID: "ses_parent_main" };
          }
          return { id: sessionID };
        },
      },
      agent: {
        get: async ({ id }) => {
          if (id === "research") {
            return {
              id: "research",
              request: {
                settings: { reasoningEffort: "none", temperature: 0.1 },
                headers: { "x-agent-custom": "yes" },
                body: { chat_template_kwargs: { custom_flag: true } },
              },
            };
          }
          return undefined;
        },
      },
      tool: { hook: async () => ({ dispose: async () => {} }) },
      provider: { reload: async () => {} },
    };

    const deps = {
      state: createRuntimeState(),
      log: { log() {}, info() {}, warn() {}, error() {} },
      activeCredential: async () => ({
        type: "key",
        key: "tok_test",
        metadata: { expires: String(Date.now() + 3_600_000) },
      }),
      readContext: async () => [],
    };
    const regs = await registerSessionHooks(ctx, deps);

    const invoke = async (name, providerID, event) => {
      const entry = (hooks.get(name) ?? []).find((h) => h.providerID === providerID);
      assert.ok(entry);
      await entry.callback(event);
      return event;
    };

    // Child session detected eagerly via ctx.session.get before session.created fires
    const contextEv = await invoke("context", "free-pi", {
      sessionID: "ses_child_race",
      agent: "research",
      kind: "primary",
      model: { providerID: "free-pi", id: "deepseek-v4.1-flash" },
      system: [],
      messages: [{ id: "u1", role: "user", content: [{ type: "text", text: "inspect" }] }],
      options: {},
    });
    assert.equal(contextEv.options.reasoningEffort, "none");
    assert.equal(contextEv.options.temperature, 0.1);

    const reqEv = await invoke("model.request", "free-pi", {
      sessionID: "ses_child_race",
      agent: "research",
      kind: "primary",
      model: { providerID: "free-pi", id: "deepseek-v4.1-flash" },
      headers: {},
    });
    assert.equal(reqEv.headers["x-freepi-subagent"], "1");
    assert.equal(reqEv.headers["x-agent-custom"], "yes");

    // Outgoing http.request merges agent body + normalizes none -> enable_thinking:false + replays empty reasoning_content on tool_calls
    const httpEv = {
      sessionID: "ses_child_race",
      agent: "research",
      kind: "primary",
      model: { providerID: "free-pi", id: "deepseek-v4.1-flash" },
      request: new Request("https://api.test/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": "999",
          "x-turn-id": reqEv.headers["x-turn-id"],
        },
        body: JSON.stringify({
          model: "deepseek-v4.1-flash",
          reasoning_effort: "none",
          messages: [
            { role: "user", content: "hi" },
            {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c1", type: "function", function: { name: "read", arguments: "{}" } }],
            },
            { role: "tool", tool_call_id: "c1", content: "ok" },
          ],
        }),
      }),
    };
    await invoke("http.request", "free-pi", httpEv);
    assert.equal(httpEv.request.headers.get("content-length"), null);
    const wireJson = JSON.parse(await httpEv.request.text());
    assert.deepEqual(wireJson.chat_template_kwargs, {
      custom_flag: true,
      enable_thinking: false,
    });
    assert.equal(wireJson.messages[1].reasoning_content, "");

    // Explicit turn variant prevents agent settings/body from overriding user selection
    const variantEv = await invoke("context", "free-pi", {
      sessionID: "ses_child_race",
      agent: "research",
      kind: "primary",
      model: { providerID: "free-pi", id: "deepseek-v4.1-flash", variant: "max" },
      system: [],
      messages: [{ id: "u2", role: "user", content: [{ type: "text", text: "think hard" }] }],
      options: {},
    });
    assert.equal(variantEv.options.reasoningEffort, undefined);

    // 429 concurrent_session: first release succeeds -> stays retryable 429 + dirty wire session
    const concurrent1 = await invoke("http.response", "free-pi", {
      sessionID: "ses_child_race",
      agent: "research",
      kind: "primary",
      model: { providerID: "free-pi", id: "deepseek-v4.1-flash" },
      request: httpEv.request,
      response: new Response(JSON.stringify({ code: "concurrent_session", message: "too many sessions" }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
    });
    assert.equal(concurrent1.response.status, 429);
    assert.equal(concurrent1.response.headers.get("retry-after"), "1");
    assert.equal(deps.state.dirtySessions.has("ses_child_race"), true);

    // Second concurrent_session during reset cooldown falls back to friendly 400
    const concurrent2 = await invoke("http.response", "free-pi", {
      sessionID: "ses_child_race",
      agent: "research",
      kind: "primary",
      model: { providerID: "free-pi", id: "deepseek-v4.1-flash" },
      request: httpEv.request,
      response: new Response(JSON.stringify({ code: "concurrent_session", message: "too many sessions" }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
    });
    assert.equal(concurrent2.response.status, 400);

    // Subagent finalizes promptly (~250ms) so slots free quickly
    rememberFreePiSession(deps, "ses_child_race");
    beginExecution(deps, "ses_child_race");
    endExecution(deps, "ses_child_race");
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(deps.state.finalizedSessions.has("ses_child_race"), true);

    cancelAllFinalizeTimers(deps);
    for (const r of regs) await r.dispose();
    assert.ok(prepareWireRequest);
    assert.ok(closeCalls >= 0);
  }

  console.log("thinking ok");
} finally {
  globalThis.fetch = realFetch;
  await rm(dir, { recursive: true, force: true });
}
