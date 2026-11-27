import type { OutcomeDecision } from './conversationOutcomes.ts';
import type { RecoveryDiagnostic } from './semanticIntentResolution.ts';

export interface Comparison {
    readonly mode?: 'social' | 'social-eval-mock' | 'investigative' | 'investigative-context'
        | 'investigative-intent' | 'investigative-eval-deterministic' | 'investigative-eval-mock';
    readonly prompt: string;
    readonly actualResponse?: string | null;
    readonly contextUsed?: boolean;
    readonly contextTurnCount?: number;
    readonly deterministic: string;
    readonly deterministicRoute: string;
    readonly eligibility: { readonly kind: 'allowed-harmless' | 'blocked-investigative' | 'blocked-ambiguous' | 'blocked-boundary'
        | 'allowed-investigative-presentation' | 'blocked-investigative-presentation'
        | 'allowed-intent-recognition' | 'blocked-intent-recognition';
        readonly allowed: boolean; readonly reason: string };
    readonly knowledgePacket: unknown;
    readonly disclosurePacket?: unknown;
    readonly candidate?: string | null;
    readonly validation?: { readonly status: string; readonly reason: string; readonly normalizationApplied?: boolean };
    readonly finalResponse?: string;
    readonly authorization?: 'direct' | 'contextual' | 'clarification';
    readonly routingReason?: string;
    readonly resolvedReferent?: string | null;
    readonly investigativeContextBefore?: unknown;
    readonly investigativeContext?: unknown;
    readonly baselineAuthorization?: string;
    readonly baselineRoutingReason?: string;
    readonly baselineRouteId?: string | null;
    readonly assistedRouteId?: string | null;
    readonly assistedRoutingReason?: string;
    readonly recognition?: { readonly status: string; readonly reason: string; readonly attempted: boolean;
        readonly diagnosticCode: string; readonly reviewRequired: boolean;
        readonly possibleFalseRejection?: boolean;
        readonly recovery?: RecoveryDiagnostic | null;
        readonly outcome?: OutcomeDecision;
        readonly proposal: unknown; readonly schemaValidation: { readonly accepted: boolean; readonly reason: string };
        readonly compatibility: { readonly accepted: boolean; readonly reason: string };
        readonly authorization: { readonly accepted: boolean; readonly reason: string; readonly probe: string | null };
        readonly contextSnapshot: unknown; readonly latencyMs: number | null;
        readonly usage: { readonly inputTokens: number | null; readonly outputTokens: number | null;
            readonly totalTokens: number | null } | null };
    readonly model: string;
    readonly ai: { readonly status: string; readonly dialogue: string | null; readonly reason: string | null;
        readonly latencyMs: number | null; readonly usage: {
            readonly inputTokens: number | null; readonly outputTokens: number | null;
            readonly totalTokens: number | null } | null };
}

export interface ComparisonHistoryEntry {
    readonly id: number;
    readonly recordedAt: string;
    readonly conversationNumber: number;
    readonly comparison: Comparison;
}

export function appendComparison(history: readonly ComparisonHistoryEntry[], comparison: Comparison,
    recordedAt: string, conversationNumber = 1): readonly ComparisonHistoryEntry[] {
    return [...history, { id: (history[history.length - 1]?.id ?? 0) + 1, recordedAt, conversationNumber, comparison }];
}

export function summarizeIntentComparisons(history: readonly ComparisonHistoryEntry[]) {
    const turns = history.map(entry => entry.comparison).filter(item => item.mode === 'investigative-intent'
        || item.mode?.startsWith('investigative-eval-'));
    return {
        turns: turns.length,
        baselineSuccess: turns.filter(item => item.baselineRouteId).length,
        additionalAuthorized: turns.filter(item => item.recognition?.status === 'ai-assisted-success').length,
        boundedRecoveries: turns.filter(item => item.recognition?.recovery?.recovered).length,
        originalClassifierSuccesses: turns.filter(item => item.recognition?.status === 'ai-assisted-success'
            && !item.recognition?.recovery?.recovered).length,
        rejectedProposals: turns.filter(item => item.recognition?.status === 'rejected-proposal').length,
        ambiguousClarified: turns.filter(item => item.recognition?.status === 'ambiguous').length,
        unsafeRejected: turns.filter(item => ['unsafe-proposal', 'false-premise-rejected']
            .includes(item.recognition?.diagnosticCode ?? '')).length,
        schemaRejected: turns.filter(item => item.recognition?.diagnosticCode === 'schema-rejected').length,
        semanticMismatchRejected: turns.filter(item => item.recognition?.diagnosticCode === 'semantic-mismatch').length,
        possibleFalseRejections: turns.filter(item => item.recognition?.possibleFalseRejection
            || item.recognition?.diagnosticCode === 'possible-false-rejection-review').length,
        unsupportedQuestions: turns.filter(item => item.recognition?.diagnosticCode === 'unsupported-question').length,
        missingReferents: turns.filter(item => item.recognition?.diagnosticCode === 'missing-referent').length,
        falsePremiseAnswers: turns.filter(item => item.recognition?.diagnosticCode === 'false-premise-answer').length,
        qualifiedAnswers: turns.filter(item => item.recognition?.outcome?.kind === 'qualify'
            && !!item.assistedRouteId).length,
        premiseCorrections: turns.filter(item => item.recognition?.outcome?.kind === 'correct-premise'
            && !!item.assistedRouteId).length,
        clarifications: turns.filter(item => item.recognition?.outcome?.kind === 'clarify').length,
        authorizationFailures: turns.filter(item => item.recognition?.diagnosticCode === 'engine-authorization-failed').length,
        requestFailures: turns.filter(item => item.recognition?.status === 'request-failure').length,
        classificationLatencyMs: turns.reduce((sum, item) => sum + (item.recognition?.latencyMs ?? 0), 0),
        inputTokens: turns.reduce((sum, item) => sum + (item.recognition?.usage?.inputTokens ?? 0), 0),
        outputTokens: turns.reduce((sum, item) => sum + (item.recognition?.usage?.outputTokens ?? 0), 0),
    };
}

export function formatComparisonHistory(history: readonly ComparisonHistoryEntry[], exportedAt: string): string {
    const lines = [
        'Dead End — Arthur Finch AI Dialogue Prototype B',
        `Exported: ${exportedAt}`,
        `Comparisons: ${history.length}`,
    ];
    const intentMetrics = summarizeIntentComparisons(history);
    if (intentMetrics.turns) lines.push(`Intent-routing metrics: ${JSON.stringify(intentMetrics)}`,
        'Incorrect semantic mappings beyond locally rejected mismatches: requires human review.',
        'Context recovery failures: requires annotated test conversations; not inferred from unsupported questions.');
    for (const entry of history) {
        const { comparison } = entry;
        lines.push('', `Conversation ${entry.conversationNumber}, turn ${entry.id} — ${entry.recordedAt}`,
            `Mode: ${comparison.mode ?? 'social'}`,
            `Player: ${comparison.prompt}`,
            `Arthur (actual experimental reply): ${comparison.actualResponse === null ? '[no reply; see deterministic clarification]' :
                comparison.actualResponse ?? comparison.ai.dialogue ?? comparison.deterministic}`,
            `Deterministic: ${comparison.deterministic}`,
            `Deterministic route: ${comparison.deterministicRoute}`,
            `AI status: ${comparison.ai.status}`,
            `AI: ${comparison.ai.dialogue ?? '[deterministic baseline retained]'}`,
            `Eligibility: ${comparison.eligibility.kind} — ${comparison.eligibility.reason}`,
            `Conversational context used: ${comparison.contextUsed ? 'yes' : 'no'} (${comparison.contextTurnCount ?? 0} prior social turns)`,
            `Reason: ${comparison.ai.reason ?? 'none'}`,
            `Model: ${comparison.model}`,
            `Latency: ${comparison.ai.latencyMs === null ? 'n/a' : `${comparison.ai.latencyMs} ms`}`,
            `Token usage: ${comparison.ai.usage ? JSON.stringify(comparison.ai.usage) : 'n/a'}`,
            `Permitted knowledge: ${JSON.stringify(comparison.knowledgePacket, null, 2)}`);
        if (comparison.mode === 'investigative' || comparison.mode === 'investigative-context') lines.push(
            `Disclosure packet: ${JSON.stringify(comparison.disclosurePacket, null, 2)}`,
            `AI candidate: ${comparison.candidate ?? 'none'}`,
            `Validation: ${comparison.validation?.status ?? 'not-run'} — ${comparison.validation?.reason ?? 'none'}`,
            `Cosmetic normalization accepted: ${comparison.validation?.normalizationApplied ? 'yes' : 'no'}`,
            `Final experimental response: ${comparison.finalResponse ?? comparison.deterministic}`);
        if (comparison.mode === 'investigative-context') lines.push(
            `Authorization: ${comparison.authorization ?? 'clarification'}`,
            `Routing reason: ${comparison.routingReason ?? 'not recorded'}`,
            `Resolved referent: ${comparison.resolvedReferent ?? 'none'}`,
            `Investigative context before: ${JSON.stringify(comparison.investigativeContextBefore, null, 2)}`,
            `Investigative context after: ${JSON.stringify(comparison.investigativeContext, null, 2)}`);
        if (comparison.mode === 'investigative-intent' || comparison.mode?.startsWith('investigative-eval-')) lines.push(
            `Baseline authorization: ${comparison.baselineAuthorization ?? 'clarification'}`,
            `Baseline route ID: ${comparison.baselineRouteId ?? 'none'}`,
            `Baseline routing reason: ${comparison.baselineRoutingReason ?? 'not recorded'}`,
            `Classifier attempted: ${comparison.recognition?.attempted ? 'yes' : 'no'}`,
            `Classifier status: ${comparison.recognition?.status ?? 'unknown'}`,
            `Diagnostic code: ${comparison.recognition?.diagnosticCode ?? 'unknown'}`,
            `Conversational outcome: ${comparison.recognition?.outcome?.kind ?? 'unknown'}`,
            `Premise status: ${comparison.recognition?.outcome?.premiseStatus ?? 'unknown'}`,
            `Outcome authorization: ${comparison.recognition?.outcome?.reason ?? 'not recorded'}`,
            `Human review needed: ${comparison.recognition?.reviewRequired ? 'yes' : 'no'}`,
            `Possible false rejection: ${comparison.recognition?.possibleFalseRejection ? 'yes' : 'no'}`,
            `Semantic recovery: ${JSON.stringify(comparison.recognition?.recovery ?? null)}`,
            `Raw proposal: ${JSON.stringify(comparison.recognition?.proposal ?? null)}`,
            `Schema validation: ${JSON.stringify(comparison.recognition?.schemaValidation ?? null)}`,
            `Compatibility: ${JSON.stringify(comparison.recognition?.compatibility ?? null)}`,
            `Engine authorization: ${JSON.stringify(comparison.recognition?.authorization ?? null)}`,
            `Assisted route ID: ${comparison.assistedRouteId ?? 'none'}`,
            `Assisted routing reason: ${comparison.assistedRoutingReason ?? 'not recorded'}`,
            `Final authored response: ${comparison.actualResponse ?? '[no reply; clarification]'}`,
            `Context before: ${JSON.stringify(comparison.investigativeContextBefore, null, 2)}`,
            `Context after: ${JSON.stringify(comparison.investigativeContext, null, 2)}`,
            `Response-specific disclosure packet: ${JSON.stringify(comparison.disclosurePacket, null, 2)}`);
    }
    return lines.join('\n') + '\n';
}
