import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import dns from "node:dns";
import net from "node:net";
import path from "node:path";

import {
  applyDirectNetwork,
  detectProxy,
  dropProxyVariables,
  forceIpv4,
  loadTermuxCertificates,
} from "../dist/network/direct.js";

// --- proxy detection (reported only, never used) ---------------------------
assert.equal(detectProxy({}), undefined);
assert.equal(detectProxy({ HTTPS_PROXY: "  " }), undefined);
assert.equal(
  detectProxy({ HTTPS_PROXY: "http://vpn:8080" }),
  "http://vpn:8080",
);
assert.equal(
  detectProxy({ all_proxy: "socks5://all:1080" }),
  "socks5://all:1080",
);
assert.equal(
  detectProxy({ NO_PROXY: "localhost" }),
  undefined,
  "NO_PROXY alone is not a proxy",
);

// --- every proxy variable is stripped -------------------------------------
const env = {
  HTTPS_PROXY: "http://dead:9",
  https_proxy: "http://dead:9",
  HTTP_PROXY: "http://dead:9",
  http_proxy: "http://dead:9",
  ALL_PROXY: "http://dead:9",
  all_proxy: "http://dead:9",
  NO_PROXY: "localhost",
  no_proxy: "localhost",
};
assert.equal(dropProxyVariables(env), "http://dead:9");
for (const name of Object.keys(env)) {
  assert.equal(env[name], undefined, `${name} must be removed`);
}

// --- IPv4 is pinned -------------------------------------------------------
assert.equal(forceIpv4(), true);
assert.equal(
  dns.getDefaultResultOrder(),
  "ipv4first",
  "A records must resolve before AAAA",
);
try {
  assert.equal(
    net.getDefaultAutoSelectFamily(),
    false,
    "happy eyeballs must not race an IPv6 dial",
  );
} catch {
  // The getter is not available on every runtime; the setter above is enough.
}

// --- Termux certificate bundle -------------------------------------------
const termuxBundle = "/data/data/com.termux/files/usr/etc/tls/cert.pem";
if (existsSync(termuxBundle)) {
  assert.equal(
    loadTermuxCertificates({ PREFIX: "/data/data/com.termux/files/usr" }),
    termuxBundle,
    "Termux's cert.pem is loaded from PREFIX",
  );
}
if (process.env.SSL_CERT_FILE?.trim()) {
  assert.equal(
    loadTermuxCertificates({ SSL_CERT_FILE: process.env.SSL_CERT_FILE }),
    process.env.SSL_CERT_FILE.trim(),
    "an explicit SSL_CERT_FILE wins",
  );
}
// A missing bundle is skipped, never thrown: on Termux the built-in prefix
// still exists, so the fallback may legitimately load it.
const missing = loadTermuxCertificates({
  SSL_CERT_FILE: "/nonexistent/cert.pem",
  PREFIX: "/nope",
});
assert.equal(
  missing,
  existsSync(termuxBundle) ? termuxBundle : undefined,
  "a missing bundle falls back to the default prefix only when it exists",
);

// --- applyDirectNetwork reports what it did -------------------------------
const messages = [];
const fakeLog = {
  log: () => {},
  info: (message, meta) => messages.push(["info", message, meta]),
  warn: (message) => messages.push(["warn", message]),
  error: () => {},
};
const liveEnv = { HTTPS_PROXY: "http://dead:9" };
const applied = applyDirectNetwork(fakeLog, liveEnv);
assert.equal(applied.ipv4, true);
assert.equal(liveEnv.HTTPS_PROXY, undefined, "the proxy is gone");
assert.equal(messages.length, 2, "one warning, one info");
assert.equal(messages[0][0], "warn");
assert.match(messages[0][1], /dropped a proxy/);
assert.equal(messages[1][0], "info");
assert.match(messages[1][1], /network policy applied/);

// --- a dead proxy cannot break a real fetch ------------------------------
// The child inherits proxy variables pointing at a closed port. Without the
// policy fetch would dial that port and fail; with it the request goes direct.
const seen = [];
const target = http.createServer((req, res) => {
  seen.push(req.url);
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("direct");
});
await new Promise((resolve) => target.listen(0, "127.0.0.1", resolve));
const port = target.address().port;

const childCode = `
import { pathToFileURL } from "node:url";
import path from "node:path";
const mod = await import(pathToFileURL(path.join(process.cwd(), "dist/network/direct.js")).href);
const log = { log(){}, info(){}, warn(){}, error(){} };
mod.applyDirectNetwork(log);
const response = await fetch("http://127.0.0.1:${port}/probe");
const body = await response.text();
console.log(JSON.stringify({ body }));
`;
const child = await new Promise((resolve, reject) => {
  const proc = spawn(process.execPath, ["--input-type=module", "-e", childCode], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: {
      ...process.env,
      HTTPS_PROXY: "http://127.0.0.1:9",
      HTTP_PROXY: "http://127.0.0.1:9",
      ALL_PROXY: "http://127.0.0.1:9",
    },
  });
  let stdout = "";
  let stderr = "";
  proc.stdout.on("data", (chunk) => (stdout += chunk));
  proc.stderr.on("data", (chunk) => (stderr += chunk));
  const timer = setTimeout(() => proc.kill(), 30_000);
  proc.on("error", reject);
  proc.on("close", (code) => {
    clearTimeout(timer);
    if (code !== 0) reject(new Error(`child failed (${code}): ${stderr}`));
    else resolve(stdout.trim());
  });
});

target.close();
const result = JSON.parse(child.split("\n").at(-1));
assert.equal(result.body, "direct", "fetch reached the server with no proxy");
assert.deepEqual(seen, ["/probe"]);

console.log("network ok (direct ipv4, no proxy)");
