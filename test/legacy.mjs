import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { openCodeConfigDir, removeLegacyFreePiFiles } = await import(
  "../dist/legacy.js"
);

const dir = await mkdtemp(join(tmpdir(), "freepi-legacy-"));
try {
  const marker =
    "<!-- managed by @eduardo191labs/opencode-free-pi; delete this line to keep your own copy -->";

  const scout = join(dir, "agents", "free-pi", "scout.md");
  const planner = join(dir, "agents", "free-pi", "planner.md");
  const skill = join(dir, "skills", "free-pi", "SKILL.md");
  for (const path of [scout, planner, skill]) {
    await mkdir(join(path, ".."), { recursive: true });
  }
  await writeFile(scout, `---\nmode: all\n---\n\n${marker}\nold scout\n`, "utf8");
  await writeFile(
    planner,
    "---\nmode: subagent\n---\nmy own planner\n",
    "utf8",
  );
  await writeFile(skill, `---\nname: free-pi\n---\n\n${marker}\nold skill\n`, "utf8");

  const removed = await removeLegacyFreePiFiles(dir);
  assert.deepEqual(removed.sort(), [scout, skill].sort());
  await assert.rejects(readFile(scout, "utf8"), /ENOENT/);
  await assert.rejects(readFile(skill, "utf8"), /ENOENT/);

  // User-owned work is never deleted, and a second pass is a no-op.
  assert.equal(
    await readFile(planner, "utf8"),
    "---\nmode: subagent\n---\nmy own planner\n",
  );
  assert.deepEqual(await removeLegacyFreePiFiles(dir), []);

  // Respects OPENCODE_CONFIG_DIR like OpenCode's own loader.
  const previous = process.env.OPENCODE_CONFIG_DIR;
  process.env.OPENCODE_CONFIG_DIR = dir;
  assert.equal(openCodeConfigDir(), dir);
  if (previous === undefined) delete process.env.OPENCODE_CONFIG_DIR;
  else process.env.OPENCODE_CONFIG_DIR = previous;
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log("legacy ok");
