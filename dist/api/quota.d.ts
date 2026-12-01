/** Account quota fetching shared by error handling and usage tracking. */
import type { Deps } from "../deps.js";
import type { QuotaSnapshot } from "../types.js";
export declare function fetchQuota(deps: Deps, opts?: {
    force?: boolean;
    stats?: boolean;
}): Promise<QuotaSnapshot>;
