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
import { SESSION_TRACK_LIMIT } from "../constants.js";
import type { Deps } from "../deps.js";
import type { AgentRequestOverlay } from "../types.js";
import { trimSet } from "../utils/async.js";

const AGENT_LOOKUP_TTL_MS = 30_000;

type AgentCacheEntry = {
  fetchedAt: number;
  settings?: Record<string, unknown>;
  overlay?: AgentRequestOverlay;
};

const agentCache = new Map<string, AgentCacheEntry>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function clearAgentCache(): void {
  agentCache.clear();
}

export async function resolveAgentRequest(
  ctx: Plugin.Context,
  agentID: string | undefined,
): Promise<{
  readonly settings?: Record<string, unknown>;
  readonly overlay?: AgentRequestOverlay;
}> {
  if (!agentID) return {};
  const cached = agentCache.get(agentID);
  if (cached && Date.now() - cached.fetchedAt < AGENT_LOOKUP_TTL_MS) {
    return { settings: cached.settings, overlay: cached.overlay };
  }

  let agentInfo: any;
  const agentApi = ctx.agent as any;
  try {
    if (typeof agentApi?.get === "function") {
      agentInfo = await agentApi.get({ id: agentID }).catch(() => undefined);
    }
    if (!agentInfo && typeof agentApi?.list === "function") {
      const list = await agentApi.list().catch(() => undefined);
      if (Array.isArray(list)) {
        agentInfo = list.find(
          (item: any) => item?.id === agentID || item?.name === agentID,
        );
      }
    }
  } catch {
    agentInfo = undefined;
  }

  const req = agentInfo?.request;
  const settings = isRecord(req?.settings) ? { ...req.settings } : undefined;
  const headers = isRecord(req?.headers)
    ? Object.fromEntries(
        Object.entries(req.headers).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : undefined;
  const body = isRecord(req?.body) ? { ...req.body } : undefined;
  const overlay =
    (headers && Object.keys(headers).length > 0) ||
    (body && Object.keys(body).length > 0)
      ? {
          ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
          ...(body && Object.keys(body).length > 0 ? { body } : {}),
        }
      : undefined;

  agentCache.delete(agentID);
  agentCache.set(agentID, { fetchedAt: Date.now(), settings, overlay });
  if (agentCache.size > 64) {
    const oldest = agentCache.keys().next().value;
    if (oldest !== undefined) agentCache.delete(oldest);
  }
  return { settings, overlay };
}

/**
 * Applies non-intrusive agent request defaults onto `event.options` without
 * clobbering caller options or an explicit turn variant selection.
 */
export function applyAgentSettingsToOptions(
  event: any,
  settings: Record<string, unknown> | undefined,
): void {
  if (!settings || event.model?.variant) return;
  event.options ??= {};
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) continue;
    // Connection/transport keys belong to provider/model config, not request options.
    if (
      key === "compaction" ||
      key === "cache" ||
      key === "encoding" ||
      key === "timeout" ||
      key === "headerTimeout" ||
      key === "chunkTimeout"
    ) {
      continue;
    }
    if (event.options[key] === undefined) {
      event.options[key] = value;
    }
  }
}

/**
 * Resolves whether `sessionID` belongs to a child/subagent session. Uses an
 * in-flight coalesced `ctx.session.get` lookup when `session.created` has not
 * populated the cache yet (e.g. race at child creation or session resume).
 */
export async function resolveSubagentSession(
  ctx: Plugin.Context,
  deps: Deps,
  sessionID: string,
): Promise<boolean> {
  if (!sessionID) return false;
  if (deps.state.subagentSessions.has(sessionID)) return true;
  if (deps.state.primarySessions.has(sessionID)) return false;

  const existing = deps.state.subagentLookups.get(sessionID);
  if (existing) return existing;

  const sessionApi = ctx.session as any;
  if (typeof sessionApi?.get !== "function") return false;

  const pending = (async () => {
    try {
      const info = await sessionApi.get({ sessionID }).catch(() => undefined);
      const record = info?.data ?? info;
      if (!record || typeof record !== "object") return false;
      const isChild =
        typeof record.parentID === "string" && record.parentID.length > 0;
      if (isChild) {
        deps.state.subagentSessions.add(sessionID);
        trimSet(deps.state.subagentSessions, SESSION_TRACK_LIMIT);
      } else {
        deps.state.primarySessions.add(sessionID);
        trimSet(deps.state.primarySessions, SESSION_TRACK_LIMIT);
      }
      return isChild;
    } catch {
      return false;
    } finally {
      deps.state.subagentLookups.delete(sessionID);
    }
  })();

  deps.state.subagentLookups.set(sessionID, pending);
  return pending;
}
