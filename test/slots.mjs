import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "freepi-slots-"));
process.env.FREE_PI_DATA_DIR = dir;
process.env.FREEPI_CREDENTIALS_PATH = join(dir, "missing-credentials.json");
process.env.FREEPI_BASE_URL = "https://api.test";
delete process.env.FREEPI_JWT;

const { createRuntimeState } = await import("../dist/state.js");
const { rememberFreePiSession, forgetFreePiSession } = await import(
  "../dist/session/track.js"
);
const { SESSION_TRACK_LIMIT } = await import("../dist/constants.js");

const resets = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof URL ? input.href : input);
  resets.push({ url, sessionID: init.headers?.["x-session-id"] ?? null });
  return new Response("{}", { status: 200 });
};

/** The slot release runs detached (`void closeFreePiSession`), so let it settle. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 200));

const deps = {
  state: createRuntimeState(),
  log: { log() {}, info() {}, warn() {}, error() {} },
  activeCredential: async () => ({
    type: "key",
    key: "test-token",
    metadata: { expires: String(Date.now() + 3_600_000) },
  }),
  readContext: async () => [],
};

try {
  // A session below the cap keeps its slot and is tracked.
  rememberFreePiSession(deps, "ses_a");
  assert.equal(deps.state.freePiSessions.has("ses_a"), true);
  assert.equal(resets.length, 0, "no slot is released while under the cap");

  // Filling past the cap evicts the oldest session and releases its server
  // slot. free-pi allows four concurrent sessions per account, so an evicted
  // session that never closes would leak a slot until the gateway times it out.
  for (let i = 0; i < SESSION_TRACK_LIMIT; i += 1) {
    rememberFreePiSession(deps, `ses_${i}`);
  }
  await flush();
  assert.equal(
    deps.state.freePiSessions.size,
    SESSION_TRACK_LIMIT,
    "the tracked set stays bounded",
  );
  assert.equal(
    deps.state.freePiSessions.has("ses_a"),
    false,
    "the oldest session was evicted",
  );
  assert.equal(resets.length, 1, "the evicted session released its slot");
  assert.equal(resets[0].url, "https://api.test/session/reset");

  // The sessions that remain are still tracked and hold their slots.
  assert.equal(deps.state.freePiSessions.has("ses_0"), true);

  // forgetFreePiSession still releases a session that is still tracked.
  const before = resets.length;
  forgetFreePiSession(deps, "ses_0");
  await flush();
  assert.equal(deps.state.freePiSessions.has("ses_0"), false);
  assert.equal(resets.length > before, true, "forget releases the slot");

  console.log("slots ok");
} finally {
  await rm(dir, { recursive: true, force: true });
}
