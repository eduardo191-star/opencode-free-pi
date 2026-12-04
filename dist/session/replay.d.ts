/**
 * Keeps the outgoing request body around for diagnostics and overflow sizing.
 * Outgoing wire normalization lives in `./wire-request.ts`.
 */
import type { Deps } from "../deps.js";
/** Normalizes and remembers the body so overflows can be sized after fetch. */
export declare function rememberReplayBody(deps: Deps, event: any): Promise<void>;
/** The request body, either remembered before the send or re-read from it. */
export declare function storedBody(deps: Deps, event: any): Promise<string | undefined>;
