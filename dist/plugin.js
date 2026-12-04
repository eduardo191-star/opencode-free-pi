/** OpenCode V2 plugin entry point for free-pi. */
import { Plugin } from "@opencode/plugin";
import { fetchQuota } from "./api/quota.js";
import { closeFreePiSession } from "./api/session.js";
import { readCredentialsToken } from "./auth/credentials.js";
import { tokenFromCredential } from "./auth/credential.js";
import { fetchCatalog } from "./catalog/catalog.js";
import { currentLiveLimits, loadLiveLimits } from "./catalog/live.js";
import { accountAccess, buildModels, filterAccessibleModels, isReasoningEffort, modelRegistryCandidates, partitionModels, } from "./catalog/models.js";
import { fetchModelsRegistry } from "./catalog/registry.js";
import { applyProvider } from "./catalog/v2.js";
import { CATALOG_RECOVERY_DELAYS_MS, CATALOG_RECOVERY_INTERVAL_MS, CATALOG_RECOVERY_LOG_EVERY, DEFAULT_FREE_MODEL_ID, DEFENSE_PROVIDER_ID, PROVIDER_ID, } from "./constants.js";
import { registerIntegration } from "./integration/setup.js";
import { createLogger } from "./logging.js";
import { removeLegacyFreePiFiles } from "./legacy.js";
import { applyDirectNetwork } from "./network/direct.js";
import { subscribeEvents } from "./session/events.js";
import { registerSessionHooks } from "./session/hooks.js";
import { cancelAllFinalizeTimers } from "./session/track.js";
import { createRuntimeState } from "./state.js";
import { registerGenerateImageTool } from "./tools/image-generate.js";
import { registerUsageTool } from "./tools/usage.js";
import { registerVisionTool } from "./tools/vision.js";
import { registerWebTools } from "./tools/web.js";
import { settle } from "./utils/async.js";
function activeCredentialResolver(ctx) {
    return async () => {
        try {
            const connection = await ctx.integration.connection.active(PROVIDER_ID);
            if (!connection)
                return undefined;
            return await ctx.integration.connection.resolve(connection);
        }
        catch {
            return undefined;
        }
    };
}
async function setup(ctx) {
    const log = createLogger("free-pi");
    // Go direct before the first catalog request: no proxy, IPv4 only, and the
    // Termux trust store. A proxy inherited from the environment is the failure
    // mode that left the picker with zero models and `ModelUnavailableError`.
    applyDirectNetwork(log);
    const state = createRuntimeState();
    const includeDefense = ctx.options?.includeDefense !== false;
    const deps = {
        state,
        log,
        activeCredential: activeCredentialResolver(ctx),
        readContext: async (sessionID) => {
            try {
                return await ctx.session.context({ sessionID });
            }
            catch {
                return [];
            }
        },
        storage: ctx.storage,
    };
    // Agents, skills and their prompts are OpenCode's. Remove the files earlier
    // releases seeded so their prompts stop applying; user-owned files stay.
    try {
        const removed = await removeLegacyFreePiFiles();
        if (removed.length > 0) {
            log.info(`Removed ${removed.length} legacy free-pi agent/skill file(s); OpenCode now owns them`, removed);
            // Let OpenCode's own registry drop the files it loaded from disk.
            await ctx.agent.reload().catch(() => undefined);
            await ctx.skill.reload().catch(() => undefined);
        }
    }
    catch (error) {
        log.warn("Could not remove the legacy free-pi agent/skill files", error);
    }
    const [catalogResult, registryResult, quotaResult] = await Promise.all([
        settle(fetchCatalog(deps), undefined),
        settle(fetchModelsRegistry(deps), undefined),
        settle(fetchQuota(deps), undefined),
    ]);
    // The fetch may finish just after `settle` gives up; reuse whatever landed.
    const catalog = catalogResult ?? state.cachedCatalog;
    const registry = registryResult ?? state.cachedRegistry;
    const quota = quotaResult ?? state.quotaCache;
    // The picker must only offer models this account can actually use: premium
    // models need premium credits, and paid models need allowance or wallet.
    // Without a quota snapshot every model stays visible.
    const access = accountAccess(quota?.me);
    const { main: catalogMain, defense: catalogDefense } = partitionModels(catalog);
    let currentCatalog = catalog;
    let currentMain = filterAccessibleModels(catalogMain, access);
    let currentDefense = filterAccessibleModels(catalogDefense, access);
    const candidates = modelRegistryCandidates(registry);
    // Measurements learned from real traffic and real gateway rejections survive
    // a restart. Loading them is cheap and does not probe the gateway; it only
    // keeps the advertised window honest.
    const live = await loadLiveLimits();
    const configuredEffort = ctx.options?.reasoningEffort;
    const buildOptions = {
        ...(configuredEffort === false
            ? { reasoningEffort: false }
            : isReasoningEffort(configuredEffort)
                ? { reasoningEffort: configuredEffort }
                : {}),
    };
    // A model the gateway refused with `model_requires_credits` stays hidden until
    // the credential or the catalog changes, so the picker only offers choices
    // that work for this account.
    const withoutDenied = (providerID, models) => {
        if (state.deniedModels.size === 0)
            return models;
        const kept = {};
        for (const [id, model] of Object.entries(models)) {
            if (!state.deniedModels.has(`${providerID}/${id}`))
                kept[id] = model;
        }
        return kept;
    };
    // Rebuilt on every call so a recovered catalog, a refreshed quota or a window
    // just learned from a real rejection applies without restarting OpenCode.
    const buildWithLive = (models) => buildModels(models, candidates, {
        ...buildOptions,
        live: currentLiveLimits() ?? live,
    });
    const buildMain = () => withoutDenied(PROVIDER_ID, buildWithLive(currentMain));
    const buildDefense = () => withoutDenied(DEFENSE_PROVIDER_ID, buildWithLive(currentDefense));
    function indexModelState() {
        // Rebuilt on every catalog transform: image capability and thinking profiles
        // stay synchronized with the live catalog for wire normalization and routing.
        const images = new Set();
        const profiles = new Map(state.thinkingProfiles);
        profiles.clear();
        for (const [id, model] of Object.entries(buildMain())) {
            if (model.modalities.input.includes("image")) {
                images.add(`${PROVIDER_ID}/${id}`);
            }
            if (model.thinkingProfile)
                profiles.set(id, model.thinkingProfile);
        }
        for (const [id, model] of Object.entries(buildDefense())) {
            if (model.modalities.input.includes("image")) {
                images.add(`${DEFENSE_PROVIDER_ID}/${id}`);
            }
            if (model.thinkingProfile)
                profiles.set(id, model.thinkingProfile);
        }
        state.imageModels = images;
        state.thinkingProfiles = profiles;
    }
    indexModelState();
    const credential = await deps.activeCredential().catch(() => undefined);
    state.providerToken =
        tokenFromCredential(credential) ?? (await readCredentialsToken());
    await registerIntegration(ctx, deps);
    await ctx.provider.transform((editor) => {
        // Re-index on every transform: a learned context/output ceiling changes the
        // built model, and the maxTokens cap reads these maps. Refreshing
        // only at setup would keep budgeting against the old window after a reload.
        indexModelState();
        applyProvider(editor, PROVIDER_ID, "Free Pi", buildMain(), state.providerToken);
        if (includeDefense && currentDefense.length > 0) {
            applyProvider(editor, DEFENSE_PROVIDER_ID, "Free Pi Defense", buildDefense(), state.providerToken);
        }
    });
    // A fresh session gets the model that reasons longest of the free ones, not
    // the catalog's phone-app default (`particle`, the fastest cheap model). The
    // catalog default stays the fallback for the day this id disappears.
    await ctx.model.transform((editor) => {
        if (editor.default.get())
            return;
        const models = buildMain();
        const preferred = (models[DEFAULT_FREE_MODEL_ID] ? DEFAULT_FREE_MODEL_ID : undefined) ??
            (currentCatalog?.default_model && models[currentCatalog.default_model]
                ? currentCatalog.default_model
                : undefined) ??
            Object.keys(models)[0];
        if (preferred)
            editor.default.set(PROVIDER_ID, preferred);
    });
    const registrations = await registerSessionHooks(ctx, deps);
    const tools = [
        { name: "look_at_image", register: () => registerVisionTool(ctx, deps) },
        { name: "free_pi_usage", register: () => registerUsageTool(ctx, deps) },
        { name: "web", register: () => registerWebTools(ctx, deps) },
        { name: "generate_image", register: () => registerGenerateImageTool(ctx, deps) },
    ];
    for (const tool of tools) {
        try {
            registrations.push(await tool.register());
        }
        catch (error) {
            log.warn(`Could not register the ${tool.name} tools`, {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    const abort = new AbortController();
    const eventTask = subscribeEvents(ctx, deps, abort.signal);
    // A failed catalog fetch registers the provider with zero models, which
    // hides every free-pi entry from the model picker for this location until
    // OpenCode restarts. Retry in the background and re-register the models as
    // soon as the gateway answers, so a transient timeout heals on its own.
    const waitForAbort = (ms) => new Promise((resolve) => {
        if (abort.signal.aborted)
            return resolve();
        const finish = () => {
            clearTimeout(timer);
            abort.signal.removeEventListener("abort", finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);
        // The recovery wait must never be the reason the process stays alive.
        timer.unref?.();
        abort.signal.addEventListener("abort", finish, { once: true });
    });
    const catalogRecovery = (async () => {
        // Keep going while the provider has no models: a failed cold start must heal
        // even if the outage outlasts the initial burst. An empty list because the
        // account filter removed everything is also temporary (quota refreshes).
        let attempt = 0;
        while (!abort.signal.aborted && currentMain.length === 0) {
            const delay = CATALOG_RECOVERY_DELAYS_MS[attempt] ?? CATALOG_RECOVERY_INTERVAL_MS;
            attempt += 1;
            await waitForAbort(delay);
            if (abort.signal.aborted || currentMain.length > 0)
                return;
            const next = await fetchCatalog(deps).catch(() => undefined);
            if (!next) {
                if (attempt % CATALOG_RECOVERY_LOG_EVERY === 0) {
                    log.warn("free-pi catalog is still unreachable; models stay unavailable", {
                        attempts: attempt,
                    });
                }
                continue;
            }
            const parts = partitionModels(next);
            const accessNow = accountAccess(state.quotaCache?.me);
            const nextMain = filterAccessibleModels(parts.main, accessNow);
            if (nextMain.length === 0)
                continue;
            currentCatalog = next;
            currentMain = nextMain;
            currentDefense = filterAccessibleModels(parts.defense, accessNow);
            indexModelState();
            await ctx.provider.reload().catch(() => undefined);
            await ctx.model.reload().catch(() => undefined);
            log.info(`free-pi catalog recovered; registered ${currentMain.length} model(s)`, {
                defaultModel: currentCatalog?.default_model,
                clientVersion: state.latestClientVersion,
                models: currentMain.map((model) => model.id),
            });
            return;
        }
    })();
    void catalogRecovery.catch(() => undefined);
    log.info(`Loaded ${currentMain.length} free-pi model(s) and ${includeDefense ? currentDefense.length : 0} defense model(s)`, {
        defaultModel: currentCatalog?.default_model,
        clientVersion: state.latestClientVersion,
        capabilities: candidates.length,
        models: currentMain.map((model) => model.id),
    });
    return async () => {
        abort.abort();
        cancelAllFinalizeTimers(deps);
        await eventTask.catch(() => undefined);
        for (const registration of registrations.reverse()) {
            await registration.dispose().catch(() => undefined);
        }
        await closeFreePiSession(deps).catch(() => undefined);
    };
}
export const FreePiPlugin = Plugin.define({
    id: PROVIDER_ID,
    setup,
});
export default FreePiPlugin;
