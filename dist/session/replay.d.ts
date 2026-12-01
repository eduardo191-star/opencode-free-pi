/**
 * Keeps the outgoing request body around for diagnostics and overflow sizing.
 *
 * The plugin never re-sends a request on its own: doing that ran the same
 * prompt (and its tool calls) twice for one user turn. Retries belong to
 * OpenCode's runner, which only retries after a failed attempt, and the wire
 * session id is rotated in the retry hook so that retry reaches a free slot.
 */
import type { Deps } from "../deps.js";
/** Keeps the body around so an overflow can be sized after fetch consumed it. */
export declare function rememberReplayBody(deps: Deps, event: any): Promise<void>;
/** The request body, either remembered before the send or re-read from it. */
export declare function storedBody(deps: Deps, event: any): Promise<string | undefined>;
