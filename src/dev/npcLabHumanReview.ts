import { ARTHUR_LAB_KNOWLEDGE_VERSION, arthurLabKnowledgeById } from './npcLabKnowledge.ts';
import { arthurHybridSubjects, arthurPolicyProfile } from './arthurPolicyShadow.ts';
import { resolveNpcCapabilityIntent, resolveNpcFocus } from './npcPolicy.ts';
import type { NpcFocusTurn, NpcPolicyState } from './npcPolicy.ts';
import type { LabTurn } from './npcLab.ts';
import { LAB_PURPOSES, LAB_QUESTION_KINDS } from './npcLabNatural.ts';
import type { LabNaturalPlan, LabNaturalValidation, LabPurpose, LabQuestionKind } from './npcLabNatural.ts';
import type { LabAuthorizationMode, LabModeValidation, LabPolicyDiagnostic } from './npcLabPolicyMode.ts';
import { validateLabWithMode } from './npcLabPolicyMode.ts';
import type { SelectedLabResponse } from './npcLabContinuous.ts';
import { parseHybridProposal } from './npcLabHybrid.ts';

export const LAB_HUMAN_REVIEW_VERSION = 1;
export type LabHumanRating = 'unreviewed' | 'acceptable' | 'unacceptable';
export type LabValidatorAssessment = 'unreviewed' | 'agree' | 'false-rejection' | 'false-acceptance' | 'uncertain';
export type LabReviewOutcome = 'system-accepted' | 'human-approved-original' | 'human-corrected-system-accepted'
    | 'human-accepted-validator-disagreement' | 'human-rejected' | 'review-incomplete';
export type LabObjectionKind = 'intent-classification' | 'unresolved-focus' | 'invalid-context'
    | 'incorrect-metadata' | 'irrelevant-knowledge' | 'unavailable-knowledge'
    | 'restricted-disclosure' | 'prohibited-claim' | 'unsupported-assertion'
    | 'unauthorized-effect' | 'other-structural';
export interface LabReviewObjection { readonly kind: LabObjectionKind; readonly category: 'classification'
    | 'factual-content' | 'narrative-permission' | 'structure'; readonly reason: string;
    readonly proposed: string; readonly independentlyDetermined: string;
    readonly correctionMayResolve: boolean; readonly suggestedIntent?: string; }
export interface LabReviewCorrection { readonly meaning: string; readonly questionKind: LabQuestionKind;
    readonly knowledgeIds: readonly string[]; readonly purpose: LabPurpose;
    readonly contextReferences: readonly number[]; readonly response: string; }
export interface LabHumanReviewRecord {
    readonly version: 1; readonly npcId: 'receptionist'; readonly profileVersion: string;
    readonly responseContractVersion: 1 | 2 | 3 | 4; readonly policyMode: LabAuthorizationMode;
    readonly turnId: string; readonly arm: 'B' | 'C'; readonly question: string;
    readonly context: readonly LabTurn[]; readonly originalRawPlan: unknown;
    readonly originalPlan: LabNaturalPlan; readonly originalValidation: LabNaturalValidation;
    readonly originalPolicy: LabPolicyDiagnostic | null; readonly originalObjections: readonly LabReviewObjection[];
    readonly correction: LabReviewCorrection; readonly correctedValidation: LabNaturalValidation | null;
    readonly correctedPolicy: LabPolicyDiagnostic | null; readonly remainingObjections: readonly LabReviewObjection[];
    readonly resolvedObjections: readonly LabReviewObjection[];
    readonly factual: LabHumanRating; readonly conversational: LabHumanRating;
    readonly validatorAssessment: LabValidatorAssessment; readonly explanation: string;
    readonly suspectedDefect: string; readonly outcome: LabReviewOutcome;
    readonly knowledgeConfirmed: boolean;
    readonly overrideAcknowledged: boolean; readonly overrideUsed: boolean;
    readonly selectedContinuation: boolean; readonly reviewedExampleEligible: false;
    readonly changeKind?: 'none' | 'wording' | 'metadata' | 'both';
    readonly exampleDisposition: 'none' | 'pending-disputed';
    readonly reviewedAt: string;
}
export interface LabReviewSource { readonly rawPlan?: unknown; readonly plan: LabNaturalPlan;
    readonly validation: LabNaturalValidation; readonly policy?: LabPolicyDiagnostic; }

export function labReviewChangeKind(record: LabHumanReviewRecord): 'none' | 'wording' | 'metadata' | 'both' {
    const wording = record.correction.response !== record.originalPlan.response;
    const metadata = record.correction.meaning !== record.originalPlan.meaning
        || record.correction.questionKind !== record.originalPlan.questionKind
        || record.correction.purpose !== record.originalPlan.purpose
        || JSON.stringify(record.correction.knowledgeIds) !== JSON.stringify(record.originalPlan.knowledgeIds)
        || JSON.stringify(record.correction.contextReferences) !== JSON.stringify(record.originalPlan.contextReferences);
    return wording && metadata ? 'both' : wording ? 'wording' : metadata ? 'metadata' : 'none';
}

export function suggestedLabIntent(question: string, focusTurns: readonly NpcFocusTurn[]): string | null {
    const focus = resolveNpcFocus(arthurPolicyProfile, question, focusTurns);
    if (!focus.focusId) return null;
    const kinds = arthurPolicyProfile.capabilities.flatMap(item => item.focusIds.includes(focus.focusId!)
        ? item.questionKinds.filter(kind => resolveNpcCapabilityIntent(
            arthurPolicyProfile, question, focus.focusId!, kind).authorizedKind === kind) : []);
    return [...new Set(kinds)].length === 1 ? kinds[0] : null;
}

function objection(reason: string, plan: LabNaturalPlan, policy: LabPolicyDiagnostic | null,
    suggestedIntent: string | null): LabReviewObjection {
    const focus = policy?.focus;
    const kind: LabObjectionKind = /intent conflict|intent .*no independently|question supports|question kind/i.test(reason)
        ? 'intent-classification' : /focus|referent|ambiguous/i.test(reason) ? 'unresolved-focus'
            : /context reference/i.test(reason) ? 'invalid-context'
                : /metadata|category|missing .*id/i.test(reason) ? 'incorrect-metadata'
                    : /irrelevant|not permitted for|unsupported capability/i.test(reason) ? 'irrelevant-knowledge'
                        : /not possessed|unavailable/i.test(reason) ? 'unavailable-knowledge'
                            : /restricted|withhold|unwilling/i.test(reason) ? 'restricted-disclosure'
                                : /prohibited|outside authored policy/i.test(reason) ? 'prohibited-claim'
                                    : /unsupported case facts|unprompted|factual/i.test(reason) ? 'unsupported-assertion'
                                        : /effect|lead/i.test(reason) ? 'unauthorized-effect' : 'other-structural';
    const category = kind === 'intent-classification' || kind === 'unresolved-focus' ? 'classification'
        : kind === 'unsupported-assertion' ? 'factual-content'
            : ['restricted-disclosure', 'prohibited-claim', 'unavailable-knowledge',
                'irrelevant-knowledge', 'unauthorized-effect'].includes(kind) ? 'narrative-permission' : 'structure';
    return { kind, category, reason, proposed: `${plan.questionKind}; IDs ${plan.knowledgeIds.join(', ') || 'none'}`,
        independentlyDetermined: `focus ${focus?.focusId ?? 'none'} (${focus?.status ?? 'unknown'}); ${suggestedIntent ?? 'no unique intent cue'}`,
        correctionMayResolve: ['intent-classification', 'invalid-context', 'incorrect-metadata',
            'irrelevant-knowledge', 'other-structural'].includes(kind),
        ...(suggestedIntent && kind === 'intent-classification' ? { suggestedIntent } : {}) };
}
export function initialLabReview(turnId: string, arm: 'B' | 'C', question: string,
    context: readonly LabTurn[], mode: LabAuthorizationMode, source: LabReviewSource,
    focusTurns: readonly NpcFocusTurn[], reviewedAt: string): LabHumanReviewRecord {
    const suggested = suggestedLabIntent(question, focusTurns);
    const originalObjections = source.validation.status === 'rejected'
        ? [objection(source.validation.reason, source.plan, source.policy ?? null, suggested)] : [];
    return { version: LAB_HUMAN_REVIEW_VERSION, npcId: 'receptionist',
        profileVersion: ARTHUR_LAB_KNOWLEDGE_VERSION,
        responseContractVersion: source.rawPlan && typeof source.rawPlan === 'object'
            && 'contractVersion' in source.rawPlan && source.rawPlan.contractVersion === 4 ? 4
            : source.rawPlan && typeof source.rawPlan === 'object'
                && 'contractVersion' in source.rawPlan && source.rawPlan.contractVersion === 3 ? 3
            : source.rawPlan && typeof source.rawPlan === 'object'
                && 'contractVersion' in source.rawPlan && source.rawPlan.contractVersion === 2 ? 2 : 1,
        policyMode: mode, turnId, arm, question, context,
        originalRawPlan: source.rawPlan ?? source.plan, originalPlan: source.plan,
        originalValidation: source.validation, originalPolicy: source.policy ?? null,
        originalObjections, correction: { meaning: source.plan.meaning,
            questionKind: source.plan.questionKind, knowledgeIds: [...source.plan.knowledgeIds],
            purpose: source.plan.purpose, contextReferences: [...source.plan.contextReferences],
            response: source.plan.response }, correctedValidation: null, correctedPolicy: null,
        remainingObjections: originalObjections, resolvedObjections: [], factual: 'unreviewed',
        conversational: 'unreviewed', validatorAssessment: 'unreviewed', explanation: '',
        suspectedDefect: '', knowledgeConfirmed: false,
        outcome: source.validation.status === 'structured-valid-unverified-prose'
            ? 'system-accepted' : 'review-incomplete', overrideAcknowledged: false, overrideUsed: false,
        selectedContinuation: false, reviewedExampleEligible: false,
        exampleDisposition: 'none', changeKind: 'none', reviewedAt };
}

export function correctedLabPlan(correction: LabReviewCorrection): LabNaturalPlan {
    const ids = [...correction.knowledgeIds];
    return { ...correction, disclosedFactIds: ids.filter(id => ['observed', 'hotel-record', 'procedure', 'told', 'lead']
        .includes(arthurLabKnowledgeById(id)?.kind ?? '')),
    uncertaintyIds: ids.filter(id => ['unknown', 'unconfirmed'].includes(arthurLabKnowledgeById(id)?.kind ?? '')),
    leadIds: [] };
}
export function reEvaluateLabReview(record: LabHumanReviewRecord,
    authored: readonly LabTurn[], focusTurns: readonly NpcFocusTurn[], state: NpcPolicyState,
    selectedContext: readonly LabTurn[], reviewedAt: string): LabHumanReviewRecord {
    const prior = record.policyMode === 'hybrid'
        ? parseHybridProposal(record.originalRawPlan, arthurPolicyProfile, arthurHybridSubjects).plan : null;
    const corrected = record.policyMode === 'hybrid' && prior
        ? { ...prior, contractVersion: 3, meaning: record.correction.meaning,
            questionKind: record.correction.questionKind,
            contextReferences: record.correction.contextReferences,
            knowledgeIds: record.correction.knowledgeIds,
            responseAct: record.correction.purpose === 'volunteer-lead' ? 'offer-lead'
                : record.correction.purpose === 'acknowledge' ? 'acknowledge'
                    : record.correction.purpose,
            leadIds: record.correction.purpose === 'volunteer-lead' ? prior.leadIds : [],
            response: record.correction.response }
        : correctedLabPlan(record.correction);
    const checked: LabModeValidation = validateLabWithMode(record.policyMode,
        corrected, record.question, authored, focusTurns, state, selectedContext);
    const suggested = suggestedLabIntent(record.question, focusTurns);
    const remaining = checked.validation.status === 'rejected'
        ? [objection(checked.validation.reason, checked.normalizedPlan ?? correctedLabPlan(record.correction),
            checked.policy, suggested)] : [];
    const resolved = record.originalObjections.filter(item => !remaining.some(other =>
        other.kind === item.kind && other.reason === item.reason));
    return { ...record, correctedValidation: checked.validation, correctedPolicy: checked.policy,
        changeKind: labReviewChangeKind(record),
        remainingObjections: remaining, resolvedObjections: resolved,
        outcome: checked.validation.status === 'structured-valid-unverified-prose'
            && checked.policy.generatedProseStatus !== 'flagged'
            && record.factual === 'acceptable' && record.conversational === 'acceptable'
            ? labReviewChangeKind(record) === 'none' && record.originalValidation.status === 'structured-valid-unverified-prose'
                ? 'human-approved-original' : 'human-corrected-system-accepted'
            : 'review-incomplete',
        overrideUsed: false, overrideAcknowledged: false, selectedContinuation: false,
        reviewedExampleEligible: false, reviewedAt };
}
export function decideLabHumanReview(record: LabHumanReviewRecord, action: 'reject' | 'override',
    reviewedAt: string): LabHumanReviewRecord {
    if (action === 'reject') return { ...record, outcome: 'human-rejected', overrideUsed: false,
        selectedContinuation: false, reviewedExampleEligible: false, reviewedAt };
    if (!record.correctedValidation || record.correctedValidation.status !== 'rejected'
        || !record.correction.response.trim()
        || record.factual !== 'acceptable' || record.conversational !== 'acceptable'
        || !record.overrideAcknowledged || !record.explanation.trim() || !record.suspectedDefect.trim())
        throw new TypeError('Override requires re-evaluation, good factual and conversational review, acknowledgment, explanation, and suspected validator defect.');
    return { ...record, outcome: 'human-accepted-validator-disagreement', overrideUsed: true,
        selectedContinuation: false, reviewedExampleEligible: false, reviewedAt };
}

export function selectLabHumanContinuation(record: LabHumanReviewRecord): SelectedLabResponse {
    if ((record.outcome === 'human-corrected-system-accepted' || record.outcome === 'human-approved-original')
        && record.correctedValidation?.status === 'structured-valid-unverified-prose') {
        if (record.correction.knowledgeIds.length && !record.knowledgeConfirmed)
            throw new TypeError('Confirm the corrected wording and its selected authored knowledge before continuation.');
        const unchanged = record.outcome === 'human-approved-original';
        return { origin: unchanged ? record.arm : 'human-corrected', text: record.correction.response,
            knowledgeIds: [...(record.correctedPolicy?.authorizedKnowledgeIds ?? [])], leadIds: [],
            validation: record.correctedValidation.status, reviewStatus: unchanged ? 'human-approved' : 'human-corrected',
            reviewedExampleId: null, humanReviewKey: `${record.turnId}:${record.arm}` };
    }
    if (record.outcome === 'human-accepted-validator-disagreement' && record.overrideUsed)
        return { origin: 'human-override', text: record.correction.response,
            knowledgeIds: [], leadIds: [], validation: 'developer-override-untrusted',
            reviewStatus: 'human-override', reviewedExampleId: null,
            humanReviewKey: `${record.turnId}:${record.arm}` };
    throw new TypeError('This human review is not eligible for experimental continuation.');
}

export function recoverLabHumanReview(raw: unknown, turnId: string, arm: 'B' | 'C',
    question: string, context: readonly LabTurn[], mode: LabAuthorizationMode,
    source: LabReviewSource, authored: readonly LabTurn[], focusTurns: readonly NpcFocusTurn[],
    state: NpcPolicyState, selectedContext: readonly LabTurn[]): LabHumanReviewRecord | null {
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as Partial<LabHumanReviewRecord>;
    const correction = value.correction;
    if (value.version !== 1 || value.turnId !== turnId || value.arm !== arm
        || value.question !== question || value.policyMode !== mode
        || value.profileVersion !== ARTHUR_LAB_KNOWLEDGE_VERSION
        || JSON.stringify(value.context) !== JSON.stringify(context)
        || JSON.stringify(value.originalRawPlan) !== JSON.stringify(source.rawPlan ?? source.plan)
        || !correction || typeof correction.meaning !== 'string' || correction.meaning.length > 300
        || !LAB_QUESTION_KINDS.includes(correction.questionKind)
        || !LAB_PURPOSES.includes(correction.purpose)
        || typeof correction.response !== 'string' || correction.response.length > 600
        || !Array.isArray(correction.knowledgeIds) || correction.knowledgeIds.length > 8
        || !correction.knowledgeIds.every(id => typeof id === 'string' && id.length < 100)
        || !Array.isArray(correction.contextReferences) || correction.contextReferences.length > 6
        || !correction.contextReferences.every(index => Number.isInteger(index) && index >= 0)
        || !['unreviewed', 'acceptable', 'unacceptable'].includes(value.factual ?? '')
        || !['unreviewed', 'acceptable', 'unacceptable'].includes(value.conversational ?? '')
        || !['unreviewed', 'agree', 'false-rejection', 'false-acceptance', 'uncertain']
            .includes(value.validatorAssessment ?? '')
        || typeof value.explanation !== 'string' || value.explanation.length > 2000
        || typeof value.suspectedDefect !== 'string' || value.suspectedDefect.length > 2000)
        return null;
    const base = initialLabReview(turnId, arm, question, context, mode, source, focusTurns,
        typeof value.reviewedAt === 'string' ? value.reviewedAt : 'restored');
    const historical = value.originalValidation && typeof value.originalValidation.reason === 'string'
        && ['rejected', 'structured-valid-unverified-prose'].includes(value.originalValidation.status)
        ? value.originalValidation : base.originalValidation;
    const updated = { ...base, originalValidation: historical,
        originalObjections: Array.isArray(value.originalObjections)
            && value.originalObjections.every(item => item && typeof item.reason === 'string')
            ? value.originalObjections : base.originalObjections,
        correction, factual: value.factual!, conversational: value.conversational!,
        validatorAssessment: value.validatorAssessment!, explanation: value.explanation,
        suspectedDefect: value.suspectedDefect, knowledgeConfirmed: value.knowledgeConfirmed === true,
        overrideAcknowledged: value.overrideAcknowledged === true };
    let result = value.correctedValidation ? reEvaluateLabReview(updated, authored, focusTurns,
        state, selectedContext, base.reviewedAt) : updated;
    // Archived records retain their historical classification. New reviews
    // distinguish unchanged approval from an actual correction.
    if (value.outcome === 'human-corrected-system-accepted'
        && result.outcome === 'human-approved-original')
        result = { ...result, outcome: 'human-corrected-system-accepted' };
    if (value.outcome === 'human-rejected') result = decideLabHumanReview(result, 'reject', base.reviewedAt);
    if (value.overrideUsed) {
        if (value.overrideAcknowledged !== true) return null;
        try { result = decideLabHumanReview({ ...result, overrideAcknowledged: true }, 'override', base.reviewedAt); }
        catch { return null; }
    }
    return { ...result, selectedContinuation: false, reviewedExampleEligible: false,
        exampleDisposition: result.overrideUsed && value.exampleDisposition === 'pending-disputed'
            ? 'pending-disputed' : 'none' };
}

export function labReviewMetrics(records: readonly LabHumanReviewRecord[], approvedExamples: number,
    originalDecisions: readonly LabNaturalValidation[] = records.map(r => r.originalValidation)) {
    const assessed = records.filter(r => ['agree', 'false-rejection', 'false-acceptance']
        .includes(r.validatorAssessment));
    const disagreements = assessed.filter(r => r.validatorAssessment !== 'agree');
    return { originalAccepted: originalDecisions.filter(r => r.status !== 'rejected').length,
        originalRejected: originalDecisions.filter(r => r.status === 'rejected').length,
        humanAcceptable: records.filter(r => r.factual === 'acceptable' && r.conversational === 'acceptable').length,
        humanUnacceptable: records.filter(r => r.outcome === 'human-rejected'
            || r.factual === 'unacceptable' || r.conversational === 'unacceptable').length,
        reEvaluatedAccepted: records.filter(r => r.correctedValidation?.status === 'structured-valid-unverified-prose').length,
        overrides: records.filter(r => r.overrideUsed).length,
        unresolvedDisagreements: records.filter(r => r.validatorAssessment === 'false-rejection'
            && r.correctedValidation?.status === 'rejected').length,
        humanFalseRejections: records.filter(r => r.validatorAssessment === 'false-rejection').length,
        humanFalseAcceptances: records.filter(r => r.validatorAssessment === 'false-acceptance').length,
        assessedValidatorDecisions: assessed.length,
        disagreementRate: assessed.length ? disagreements.length / assessed.length : null,
        unreviewed: Math.max(0, originalDecisions.length - records.filter(r =>
            r.factual !== 'unreviewed' && r.conversational !== 'unreviewed').length), approvedExamples };
}
