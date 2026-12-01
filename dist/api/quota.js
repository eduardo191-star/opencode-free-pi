/** Account quota fetching shared by error handling and usage tracking. */
import { resolveToken } from "../auth/token.js";
import { QUOTA_HTTP_TIMEOUT_MS, QUOTA_TTL_MS } from "../constants.js";
import { logInvalidToken } from "../errors/invalid.js";
import { trimMap } from "../utils/async.js";
import { readJson } from "../utils/json.js";
import { resolveBaseUrl } from "../utils/urls.js";
export function rememberTokenCheck(deps, token, state) {
    trimMap(deps.state.tokenChecks, 100);
    deps.state.tokenChecks.set(token, { at: Date.now(), state });
}
export async function fetchQuota(deps, opts = {}) {
    const current = deps.state.quotaCache;
    if (!opts.force &&
        current &&
        Date.now() - current.fetchedAt < QUOTA_TTL_MS &&
        (!opts.stats || current.stats)) {
        return current;
    }
    if (deps.state.quotaPromise) {
        const pending = deps.state.quotaPromise;
        if (!opts.stats)
            return pending;
        // A stats request cannot reuse an in-flight `/me`-only refresh: it would
        // resolve without the very numbers the usage tool asked for.
        const settled = await pending;
        if (settled.stats)
            return settled;
    }
    const pending = (async () => {
        const token = await resolveToken(deps);
        if (!token) {
            const missing = {
                fetchedAt: Date.now(),
                error: "No free-pi sign-in found. Run `opencode auth login -p free-pi`.",
                tokenInvalid: true,
            };
            deps.state.quotaCache = missing;
            return missing;
        }
        const headers = { authorization: `Bearer ${token}` };
        const meRequest = fetch(new URL("/me", resolveBaseUrl()), {
            headers,
            signal: AbortSignal.timeout(QUOTA_HTTP_TIMEOUT_MS),
        }).catch(() => undefined);
        const statsRequest = opts.stats
            ? fetch(new URL("/me/stats", resolveBaseUrl()), {
                headers,
                signal: AbortSignal.timeout(QUOTA_HTTP_TIMEOUT_MS),
            }).catch(() => undefined)
            : Promise.resolve(undefined);
        const [meResponse, statsResponse] = await Promise.all([
            meRequest,
            statsRequest,
        ]);
        if (meResponse?.status === 401 || statsResponse?.status === 401) {
            rememberTokenCheck(deps, token, "invalid");
            await logInvalidToken(deps, token);
            const invalid = {
                fetchedAt: Date.now(),
                token,
                tokenInvalid: true,
                error: "free-pi sign-in is invalid or expired. Run `opencode auth login -p free-pi`.",
            };
            deps.state.quotaCache = invalid;
            return invalid;
        }
        const me = meResponse?.ok
            ? (await readJson(meResponse))
            : undefined;
        const stats = statsResponse?.ok
            ? (await readJson(statsResponse))
            : undefined;
        if (meResponse?.ok || statsResponse?.ok)
            rememberTokenCheck(deps, token, "ok");
        if (typeof me?.notice === "string" &&
            me.notice &&
            me.notice !== deps.state.lastQuotaNotice) {
            deps.state.lastQuotaNotice = me.notice;
            deps.log.info("free-pi account notice", { notice: me.notice });
        }
        const snapshot = {
            fetchedAt: Date.now(),
            token,
            me: me ?? current?.me,
            stats: stats ?? current?.stats,
            ...(meResponse
                ? meResponse.ok
                    ? {}
                    : { error: `free-pi /me returned HTTP ${meResponse.status}` }
                : { error: "Could not reach free-pi /me" }),
        };
        deps.state.quotaCache = snapshot;
        return snapshot;
    })();
    deps.state.quotaPromise = pending;
    try {
        return await pending;
    }
    finally {
        if (deps.state.quotaPromise === pending)
            deps.state.quotaPromise = undefined;
    }
}
