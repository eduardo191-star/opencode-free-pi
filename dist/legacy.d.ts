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
/** OpenCode's user-wide config directory. */
export declare function openCodeConfigDir(): string;
/**
 * Deletes the plugin-managed agent and skill files from previous versions and
 * returns their paths. User-owned files are never touched.
 */
export declare function removeLegacyFreePiFiles(configDir?: string): Promise<string[]>;
