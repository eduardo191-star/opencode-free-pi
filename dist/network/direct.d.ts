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
import type { Logger } from "../logging.js";
/** The proxy that was present, if any. Only reported, never used. */
export declare function detectProxy(env?: NodeJS.ProcessEnv): string | undefined;
/** Strips every proxy variable so nothing can route through one. */
export declare function dropProxyVariables(env?: NodeJS.ProcessEnv): string | undefined;
/**
 * Pins DNS and socket selection to IPv4. Returns whether the resolver order was
 * set; both calls are optional APIs and a missing one is not an error.
 */
export declare function forceIpv4(): boolean;
/**
 * Adds Termux's CA bundle to Node's default trust store.
 *
 * The bundle is appended to the compiled roots rather than replacing them, so a
 * partial Termux install still validates public hosts. Returns the path loaded,
 * or undefined when nothing readable was found.
 */
export declare function loadTermuxCertificates(env?: NodeJS.ProcessEnv): string | undefined;
/**
 * Installs the direct network policy for this process. Runs before the first
 * catalog request so the provider registers models instead of disappearing.
 */
export declare function applyDirectNetwork(log: Logger, env?: NodeJS.ProcessEnv): {
    ipv4: boolean;
    ca?: string;
};
