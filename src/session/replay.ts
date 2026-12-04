/**
 * Keeps the outgoing request body around for diagnostics and overflow sizing.
 * Outgoing wire normalization lives in `./wire-request.ts`.
 */

import type { Deps } from "../deps.js";
import { prepareWireRequest } from "./wire-request.js";

function requestKey(sessionID: string, request: Request): string {
  const turn = request.headers.get("x-turn-id") ?? "";
  return `${sessionID}\u0000${turn}\u0000${request.url}`;
}

function isJson(request: Request): boolean {
  return (request.headers.get("content-type") ?? "").includes("json");
}

/** Normalizes and remembers the body so overflows can be sized after fetch. */
export async function rememberReplayBody(
  deps: Deps,
  event: any,
): Promise<void> {
  await prepareWireRequest(deps, event);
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
