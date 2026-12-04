/**
 * Agent configuration and child-session role resolution helpers.
 *
 * Bridges two host gaps cleanly without touching OpenCode core:
 * 1. Child/subagent sessions are resolved eagerly via `ctx.session.get` when
 *    not yet seen on `session.created`, preventing missed `x-freepi-subagent`
 *    headers on fast-spawned or resumed child sessions.
 * 2. Agent-level `request.settings` / `request.headers` / `request.body` are
 *    resolved from `ctx.agent` and applied when no explicit turn variant overrides
 *    them, so custom agents' thinking/temperature/provider settings work.
 */
import type { Plugin } from "@opencode/plugin";
import type { Deps } from "../deps.js";
import type { AgentRequestOverlay } from "../types.js";
export declare function clearAgentCache(): void;
export declare function resolveAgentRequest(ctx: Plugin.Context, agentID: string | undefined): Promise<{
    readonly settings?: Record<string, unknown>;
    readonly overlay?: AgentRequestOverlay;
}>;
/**
 * Applies non-intrusive agent request defaults onto `event.options` without
 * clobbering caller options or an explicit turn variant selection.
 */
export declare function applyAgentSettingsToOptions(event: any, settings: Record<string, unknown> | undefined): void;
/**
 * Resolves whether `sessionID` belongs to a child/subagent session. Uses an
 * in-flight coalesced `ctx.session.get` lookup when `session.created` has not
 * populated the cache yet (e.g. race at child creation or session resume).
 */
export declare function resolveSubagentSession(ctx: Plugin.Context, deps: Deps, sessionID: string): Promise<boolean>;
