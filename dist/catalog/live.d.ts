/**
 * Live limits and capabilities.
 *
 * free-pi's HTTP API never publishes per-model limits: `/client-version` only
 * carries id/name/free/section/note/stats_id, `/me` carries the quota, and chat
 * responses carry usage but no window. The plugin therefore learns only from
 * traffic that already happened: a step proves the gateway accepted its prompt,
 * and a real "too long" rejection proves the model's hard ceiling. Nothing is
 * probed, so learning never spends allowance; the values survive a restart.
 */
import type { Deps } from "../deps.js";
import type { TokenUsageLike } from "../types.js";
export type ModelObservation = {
    /** Largest prompt the gateway accepted for this model. */
    maxPromptTokens?: number;
    /** Smallest prompt the gateway rejected as too long for this model. */
    rejectedPromptTokens?: number;
    /** Whether a real response carried reasoning tokens. */
    reasoning?: boolean;
    updatedAt: number;
};
export type LiveLimits = {
    version: 1;
    /** Window verified against the gateway, used for the next catalog build. */
    window?: {
        tokens: number;
        verifiedAt: number;
        model?: string;
    };
    /** What real traffic showed for each model. */
    models: Record<string, ModelObservation>;
};
/** Reads the persisted measurements once per process. Never throws. */
export declare function loadLiveLimits(): Promise<LiveLimits>;
/** The measurements loaded for this process. */
export declare function currentLiveLimits(): LiveLimits | undefined;
/**
 * Folds a real step's usage into the model's record: the prompt size proves the
 * gateway accepted at least that much context, and reasoning tokens prove the
 * model really reasoned for this account.
 */
export declare function noteStepTokens(_deps: Deps, modelID: string, tokens: TokenUsageLike | undefined): void;
/**
 * Safe context window for a model whose real ceiling is only known from a
 * rejection. The gateway never publishes it, so the smallest prompt it refused
 * is the only evidence available; the advertised window stays a margin below
 * that, which lets OpenCode compact before the summarizer request is refused
 * too.
 */
export declare function learnedContextWindow(limits: LiveLimits | undefined, modelID: string): number | undefined;
/**
 * Records a request the gateway refused as too long. Real traffic is the only
 * probe that costs nothing, and a rejection is a hard upper bound on the
 * model's window, so it lowers what the catalog advertises for that model from
 * the next build on. Returns the window that now applies, if it changed.
 */
export declare function noteRejectedPrompt(deps: Deps, modelID: string, tokens: number): number | undefined;
