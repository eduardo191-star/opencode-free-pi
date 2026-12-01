/** Translates OpenCode V2 credentials into free-pi tokens. */

import type { Credential } from "@opencode/schema/credential";
import { tokenExpiry } from "./jwt.js";

export function tokenFromCredential(
  credential: Credential.Value | undefined,
): string | undefined {
  if (!credential) return undefined;
  if (credential.type === "oauth") return credential.access;
  if (credential.type === "key") return credential.key;
  return undefined;
}

export function expiryFromCredential(
  credential: Credential.Value | undefined,
): number | undefined {
  if (!credential) return undefined;
  if (credential.type === "oauth" && credential.expires > 0)
    return credential.expires;
  if (credential.type === "key" && credential.metadata?.expires) {
    const parsed = Number(credential.metadata.expires);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const token = tokenFromCredential(credential);
  return token ? tokenExpiry(token) : undefined;
}
