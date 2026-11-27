import type { IntentAuthorization, IntentProposal } from './aiNpcIntentRecognition.ts';

// The resolver knows nothing about Arthur's routes or facts. Its caller supplies
// one independently recognized alternative; the existing validator remains the
// only path to an authored response.
export interface SemanticAlternative {
    readonly proposal: IntentProposal;
    readonly evidence: readonly string[];
    readonly unique: boolean;
}

export type RecoveryStatus = 'not-needed' | 'original-rejected' | 'alternative-ambiguous'
    | 'alternative-semantic-rejected' | 'alternative-missing-referent'
    | 'alternative-engine-rejected' | 'recovered';

export interface RecoveryDiagnostic {
    readonly status: RecoveryStatus;
    readonly considered: boolean;
    readonly independentlySupported: boolean;
    readonly recovered: boolean;
    readonly reason: string;
    readonly originalCompatibility: IntentAuthorization['compatibility'];
    readonly originalAuthorization: IntentAuthorization['authorization'];
    readonly alternative: IntentProposal | null;
    readonly evidence: readonly string[];
    readonly alternativeCompatibility: IntentAuthorization['compatibility'] | null;
    readonly alternativeAuthorization: IntentAuthorization['authorization'] | null;
}

export interface ResolvedIntent extends IntentAuthorization {
    readonly recovery: RecoveryDiagnostic;
}

export async function resolveSemanticMismatch(original: IntentAuthorization,
    alternative: SemanticAlternative | null,
    authorizeAlternative: (proposal: IntentProposal) => Promise<IntentAuthorization>): Promise<ResolvedIntent> {
    const base = { originalCompatibility: original.compatibility,
        originalAuthorization: original.authorization, alternative: alternative?.proposal ?? null,
        evidence: alternative?.evidence ?? [] };
    const unchanged = (status: RecoveryStatus, reason: string, considered = false): ResolvedIntent => ({
        ...original, recovery: { ...base, status, considered, independentlySupported: false,
            recovered: false, reason, alternativeCompatibility: null, alternativeAuthorization: null },
    });
    if (original.resolution) return unchanged('not-needed', 'The original proposal passed authorization.');
    if (original.diagnosticCode !== 'classifier-intent-mismatch') {
        return unchanged('original-rejected', 'Recovery is limited to a classifier intent mismatch.');
    }
    if (!alternative) return unchanged('alternative-semantic-rejected',
        'No independently recognized, compatible conversational relation exists.');
    if (!alternative.unique) return unchanged('alternative-ambiguous',
        'More than one local interpretation is plausible.', true);
    const checked = await authorizeAlternative(alternative.proposal);
    const details = { ...base, considered: true, alternativeCompatibility: checked.compatibility,
        alternativeAuthorization: checked.authorization, evidence: alternative.evidence };
    if (!checked.resolution) {
        const status: RecoveryStatus = checked.diagnosticCode === 'missing-referent'
            ? 'alternative-missing-referent'
            : checked.compatibility.accepted ? 'alternative-engine-rejected' : 'alternative-semantic-rejected';
        return { ...original, recovery: { ...details, status, independentlySupported: false,
            recovered: false, reason: checked.compatibility.accepted
                ? checked.authorization.reason : checked.compatibility.reason } };
    }
    return { ...checked, diagnosticCode: 'bounded-recovery', possibleFalseRejection: false,
        recovery: { ...details, status: 'recovered', independentlySupported: true, recovered: true,
            reason: 'Unique local relation, referent, premise, and authored engine route independently validated.' } };
}
