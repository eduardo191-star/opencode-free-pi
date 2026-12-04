/**
 * Diagnostic dump of what the plugin actually sends to free-pi.
 *
 * Enabled with `FREE_PI_TRACE=1`. Reports tool completeness, retained
 * reasoning across turns, and normalized thinking parameters without mutating
 * normal runtime behavior.
 */
import type { Deps } from "../deps.js";
export declare function traceRequestBody(deps: Deps, sessionID: string, body: string, headers?: Headers): void;
