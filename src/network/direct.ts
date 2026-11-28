/**
 * Direct network policy for free-pi: IPv4-only sockets and Termux's CA bundle.
 *
 * There is no proxy support on purpose. A proxy exported in the environment
 * (VPN client, corporate agent, a dead local port) is what breaks the plugin on
 * Termux/Android: Node's `fetch` honors it, every request fails, the catalog
 * falls back to zero models and the picker shows `ModelUnavailableError`.
 * Going direct removes that entire failure mode instead of trying to repair it.
 *
 * Two Android-specific fixups are applied here:
 *
 * - IPv4 only. Android networks often advertise an IPv6 route that never
 *   completes. With the default `verbatim` order and `autoSelectFamily` on,
 *   Node races an AAAA dial and can burn the whole request timeout on a family
 *   that has no connectivity. `ipv4first` plus a disabled happy-eyeballs dial
 *   keeps every request on the A record.
 * - Termux's trust store. Node ships Mozilla's roots, but Termux keeps the
 *   bundle Android actually trusts in `$PREFIX/etc/tls/cert.pem`. Certificates
 *   intercepted or re-issued by the local network validate against that bundle
 *   and fail against the compiled one, which surfaced as
 *   `UNABLE_TO_VERIFY_LEAF_SIGNATURE` / `self-signed certificate in chain`.
 */

import dns from "node:dns";
import net from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import tls from "node:tls";
import type { Logger } from "../logging.js";

/** Variables that make a runtime dial a proxy instead of the target host. */
const PROXY_VARIABLES = [
  "HTTPS_PROXY",
  "https_proxy",
  "HTTP_PROXY",
  "http_proxy",
  "ALL_PROXY",
  "all_proxy",
  "NO_PROXY",
  "no_proxy",
] as const;

/** The proxy that was present, if any. Only reported, never used. */
export function detectProxy(env: NodeJS.ProcessEnv = process.env): string | undefined {
  for (const name of PROXY_VARIABLES) {
    const value = env[name]?.trim();
    if (value && !name.toLowerCase().startsWith("no_")) return value;
  }
  return undefined;
}

/** Strips every proxy variable so nothing can route through one. */
export function dropProxyVariables(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const found = detectProxy(env);
  for (const name of PROXY_VARIABLES) delete env[name];
  return found;
}

/**
 * Pins DNS and socket selection to IPv4. Returns whether the resolver order was
 * set; both calls are optional APIs and a missing one is not an error.
 */
export function forceIpv4(): boolean {
  let applied = false;
  try {
    dns.setDefaultResultOrder("ipv4first");
    applied = true;
  } catch {
    // Old runtime: happy-eyeballs below still limits the damage.
  }
  try {
    net.setDefaultAutoSelectFamily(false);
  } catch {
    // Not available: the resolver order is the only lever here.
  }
  return applied;
}

/** Files that may carry a usable CA bundle, most explicit first. */
function certificateCandidates(env: NodeJS.ProcessEnv): string[] {
  const found: string[] = [];
  for (const name of ["SSL_CERT_FILE", "CURL_CA_BUNDLE", "NODE_EXTRA_CA_CERTS"]) {
    const value = env[name]?.trim();
    if (value) found.push(value);
  }
  const prefix = env.PREFIX?.trim();
  if (prefix) found.push(join(prefix, "etc/tls/cert.pem"));
  found.push("/data/data/com.termux/files/usr/etc/tls/cert.pem");
  return [...new Set(found)];
}

/**
 * Adds Termux's CA bundle to Node's default trust store.
 *
 * The bundle is appended to the compiled roots rather than replacing them, so a
 * partial Termux install still validates public hosts. Returns the path loaded,
 * or undefined when nothing readable was found.
 */
export function loadTermuxCertificates(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (typeof tls.setDefaultCACertificates !== "function") return undefined;
  let builtIn: string[] = [];
  try {
    builtIn = tls.getCACertificates("default");
  } catch {
    builtIn = [];
  }
  for (const path of certificateCandidates(env)) {
    if (!existsSync(path)) continue;
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const certificates = text.match(
      /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
    );
    if (!certificates || certificates.length === 0) continue;
    try {
      tls.setDefaultCACertificates([...builtIn, ...certificates]);
    } catch {
      continue;
    }
    return path;
  }
  return undefined;
}

/**
 * Installs the direct network policy for this process. Runs before the first
 * catalog request so the provider registers models instead of disappearing.
 */
export function applyDirectNetwork(
  log: Logger,
  env: NodeJS.ProcessEnv = process.env,
): { ipv4: boolean; ca?: string } {
  const dropped = dropProxyVariables(env);
  const ipv4 = forceIpv4();
  const ca = loadTermuxCertificates(env);
  if (dropped) {
    log.warn("free-pi dropped a proxy from the environment; requests go direct", {
      proxy: dropped,
    });
  }
  log.info("free-pi network policy applied", {
    ipv4: ipv4 ? "forced" : "default",
    ca: ca ?? "builtin",
  });
  return { ipv4, ...(ca ? { ca } : {}) };
}
