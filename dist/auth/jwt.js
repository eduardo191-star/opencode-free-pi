/** JWT and refresh-token encoding helpers. */
import { AUTH_SKEW_MS, REFRESH_PREFIX, } from "../constants.js";
export function parseJwtClaims(token) {
    const payload = token.split(".")[1];
    if (!payload)
        return undefined;
    try {
        const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        return parsed && typeof parsed === "object"
            ? parsed
            : undefined;
    }
    catch {
        return undefined;
    }
}
export function tokenExpiry(token) {
    const exp = parseJwtClaims(token)?.exp;
    return typeof exp === "number" && Number.isFinite(exp) && exp > 0
        ? exp * 1000
        : undefined;
}
export function tokenNeedsRefresh(token, expires) {
    const now = Date.now();
    const jwtExpiry = tokenExpiry(token);
    return ((jwtExpiry !== undefined && jwtExpiry - now <= AUTH_SKEW_MS) ||
        (typeof expires === "number" &&
            expires > 0 &&
            expires - now <= AUTH_SKEW_MS));
}
export function encodeRefreshToken(token, issuer) {
    const payload = JSON.stringify(issuer ? { token, issuer } : { token });
    return `${REFRESH_PREFIX}${Buffer.from(payload).toString("base64url")}`;
}
