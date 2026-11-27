export interface LiveBudgetConfig {
    maxCalls: number;
    maxTokens: number;
    maxDurationMs: number;
    maxEstimatedUsd: number;
    inputUsdPerMillion: number;
    outputUsdPerMillion: number;
}

export function readLiveBudget(env: NodeJS.ProcessEnv): LiveBudgetConfig {
    if (env.DEAD_END_EVAL_LIVE !== '1') throw new Error('Live evaluation requires DEAD_END_EVAL_LIVE=1.');
    const read = (key: string): number => {
        const raw = env[key];
        const value = Number(raw);
        if (!raw || !Number.isFinite(value) || value <= 0) throw new Error(`${key} must be a positive number.`);
        return value;
    };
    const config = {
        maxCalls: read('DEAD_END_EVAL_MAX_CALLS'),
        maxTokens: read('DEAD_END_EVAL_MAX_TOKENS'),
        maxDurationMs: read('DEAD_END_EVAL_MAX_DURATION_MS'),
        maxEstimatedUsd: read('DEAD_END_EVAL_MAX_ESTIMATED_USD'),
        inputUsdPerMillion: read('DEAD_END_EVAL_INPUT_USD_PER_MILLION'),
        outputUsdPerMillion: read('DEAD_END_EVAL_OUTPUT_USD_PER_MILLION'),
    };
    if (!Number.isInteger(config.maxCalls) || !Number.isInteger(config.maxTokens)) {
        throw new Error('Live call and token budgets must be integers.');
    }
    return config;
}

export class LiveBudgetTracker {
    readonly startedAt = Date.now();
    calls = 0;
    tokens = 0;
    estimatedUsd = 0;
    private usageUnavailable = false;
    readonly config: LiveBudgetConfig;

    constructor(config: LiveBudgetConfig) { this.config = config; }

    beforeCall(): void {
        if (this.usageUnavailable) throw new Error('Live usage was unavailable; further calls are blocked.');
        if (this.calls >= this.config.maxCalls) throw new Error('Live provider call budget exhausted.');
        if (this.tokens >= this.config.maxTokens) throw new Error('Live token budget exhausted.');
        if (Date.now() - this.startedAt >= this.config.maxDurationMs) throw new Error('Live duration budget exhausted.');
        // This reserve is only a local estimate, not a billing guarantee.
        const reserve = (1000 * this.config.inputUsdPerMillion + 180 * this.config.outputUsdPerMillion) / 1_000_000;
        if (this.estimatedUsd + reserve > this.config.maxEstimatedUsd) {
            throw new Error('Live estimated-cost budget has insufficient headroom for another call.');
        }
    }

    afterCall(usage: { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null } | null): void {
        this.calls++;
        if (!usage || usage.inputTokens === null || usage.outputTokens === null || usage.totalTokens === null) {
            this.usageUnavailable = true;
            return;
        }
        this.tokens += usage.totalTokens;
        this.estimatedUsd += (usage.inputTokens * this.config.inputUsdPerMillion
            + usage.outputTokens * this.config.outputUsdPerMillion) / 1_000_000;
    }
}
