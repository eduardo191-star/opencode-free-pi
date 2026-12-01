/**
 * Keeps the outgoing request body around for diagnostics and overflow sizing.
 *
 * The plugin never re-sends a request on its own: doing that ran the same
 * prompt (and its tool calls) twice for one user turn. Retries belong to
 * OpenCode's runner, which only retries after a failed attempt, and the wire
 * session id is rotated in the retry hook so that retry reaches a free slot.
 */

import type { Deps } from "../deps.js";
import { trimMap } from "../utils/async.js";
import { traceRequestBody } from "./trace.js";

const REPLAY_BODY_LIMIT = 24;

function requestKey(sessionID: string, request: Request): string {
  const turn = request.headers.get("x-turn-id") ?? "";
  return `${sessionID}\u0000${turn}\u0000${request.url}`;
}

function isJson(request: Request): boolean {
  return (request.headers.get("content-type") ?? "").includes("json");
}

/** Keeps the body around so an overflow can be sized after fetch consumed it. */
export async function rememberReplayBody(
  deps: Deps,
  event: any,
): Promise<void> {
  const request = event?.request;
  if (!(request instanceof Request) || !isJson(request) || !event.sessionID)
    return;
  const key = requestKey(event.sessionID, request);
  try {
    const body = await request.clone().text();
    if (!body) return;
    deps.state.replayBodies.delete(key);
    deps.state.replayBodies.set(key, body);
    trimMap(deps.state.replayBodies, REPLAY_BODY_LIMIT);
    traceRequestBody(deps, event.sessionID, body, request.headers);
  } catch {
    // A body that cannot be read simply has no overflow size to measure.
  }
}

/** The request body, either remembered before the send or re-read from it. */
export async function storedBody(
  deps: Deps,
  event: any,
): Promise<string | undefined> {
  const request = event?.request;
  if (!(request instanceof Request) || !event.sessionID) return;
  const remembered = deps.state.replayBodies.get(
    requestKey(event.sessionID, request),
  );
  if (remembered !== undefined) return remembered;
  if (!isJson(request)) return;
  return request
    .clone()
    .text()
    .catch(() => undefined);
}
