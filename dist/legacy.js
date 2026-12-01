/**
 * One-time cleanup for files older plugin versions wrote into OpenCode's config
 * directory.
 *
 * Agents, skills and their prompts belong to OpenCode. Earlier releases seeded
 * a free-pi skill and four Markdown agents next to the user's own files, which
 * kept those prompts active after the plugin stopped owning them. This removes
 * only files that still carry the old management marker; anything the user
 * edited or replaced is left untouched.
 */
import { readFile, rm, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
const MARKER = "<!-- managed by @eduardo191labs/opencode-free-pi; delete this line to keep your own copy -->";
const LEGACY_FILES = [
    ["agents", "free-pi", "scout.md"],
    ["agents", "free-pi", "planner.md"],
    ["agents", "free-pi", "worker.md"],
    ["agents", "free-pi", "reviewer.md"],
    ["skills", "free-pi", "SKILL.md"],
];
/** OpenCode's user-wide config directory. */
export function openCodeConfigDir() {
    const explicit = process.env.OPENCODE_CONFIG_DIR?.trim();
    if (explicit)
        return explicit;
    const xdg = process.env.XDG_CONFIG_HOME?.trim();
    if (xdg)
        return join(xdg, "opencode");
    return join(homedir(), ".config", "opencode");
}
/**
 * Deletes the plugin-managed agent and skill files from previous versions and
 * returns their paths. User-owned files are never touched.
 */
export async function removeLegacyFreePiFiles(configDir = openCodeConfigDir()) {
    const removed = [];
    for (const parts of LEGACY_FILES) {
        const path = join(configDir, ...parts);
        try {
            const current = await readFile(path, "utf8");
            if (!current.slice(0, 1024).includes(MARKER))
                continue;
            await rm(path, { force: true });
            removed.push(path);
        }
        catch {
            // Missing or unreadable: nothing to clean up.
        }
    }
    if (removed.length > 0) {
        // Drop the now-empty plugin folders without touching user-owned entries.
        for (const parts of [["agents", "free-pi"], ["skills", "free-pi"]]) {
            await rmdir(join(configDir, ...parts)).catch(() => undefined);
        }
    }
    return removed;
}
