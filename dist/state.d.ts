/** Per-plugin-instance mutable state. */
import type { AdTurn, AgentRequestOverlay, Catalog, ModelRegistry, QuotaSnapshot, SessionResetOutcome, ThinkingProfile, ToolStats, TrackedModel } from "./types.js";
export type RuntimeState = {
    latestClientVersion: string;
    providerToken?: string;
    cachedCatalog?: Catalog;
    cachedCatalogAt: number;
    catalogPromise?: Promise<Catalog | undefined>;
    cachedRegistry?: ModelRegistry;
    cachedRegistryAt: number;
    registryAttemptAt: number;
    registryPromise?: Promise<ModelRegistry | undefined>;
    lastCatalogNotice?: string;
    lastQuotaNotice?: string;
    /** `provider/model` ids whose upstream accepts image input. */
    imageModels: Set<string>;
    /** `modelID` -> resolved thinking/compatibility profile for wire normalization. */
    thinkingProfiles: Map<string, ThinkingProfile>;
    quotaCache?: QuotaSnapshot;
    quotaPromise?: Promise<QuotaSnapshot>;
    lastErrorLogKey?: string;
    lastErrorLogAt: number;
    lastInvalidToken?: string;
    lastExpiredToken?: string;
    sessionClosePromises: Map<string, Promise<void>>;
    sessionResetPromise?: Promise<SessionResetOutcome>;
    lastSessionResetAt: number;
    freePiSessions: Set<string>;
    wireSessions: Map<string, string>;
    wireHydrated: Set<string>;
    replayBodies: Map<string, string>;
    /** Rejections of requests that fit the model window, per session. */
    spuriousOverflows: Map<string, {
        at: number;
        count: number;
    }>;
    dirtySessions: Set<string>;
    finalizedSessions: Set<string>;
    activeExecutions: Set<string>;
    sessionActivity: Map<string, number>;
    finalizeTimers: Map<string, ReturnType<typeof setTimeout>>;
    adTurns: Map<string, AdTurn>;
    pendingAdTurns: Map<string, AdTurn>;
    pendingAgentOverlays: Map<string, AgentRequestOverlay>;
    adImpressions: Map<string, Promise<void>>;
    trackedModels: Map<string, TrackedModel>;
    /** Last `provider/model` each session asked for, used to hide rejected models. */
    lastModelBySession: Map<string, string>;
    /** `provider/model` ids the gateway rejected as premium-only for this account. */
    deniedModels: Set<string>;
    toolStats: Map<string, ToolStats>;
    subagentSessions: Set<string>;
    primarySessions: Set<string>;
    subagentLookups: Map<string, Promise<boolean>>;
};
export declare function createRuntimeState(): RuntimeState;
