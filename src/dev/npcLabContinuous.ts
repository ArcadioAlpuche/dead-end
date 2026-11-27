import type { LabExample, LabTurn } from './npcLab.ts';
import type { LabNaturalPlan, LabNaturalValidation } from './npcLabNatural.ts';
import type { LabRetrievalReport } from './npcLabRetrieval.ts';
import { labQuestionKind, validateNaturalPlan } from './npcLabNatural.ts';

export type SelectionOrigin = 'A' | 'B' | 'C' | 'rewrite' | 'human-corrected' | 'human-override';
export interface SelectedLabResponse {
    readonly origin: SelectionOrigin; readonly text: string;
    readonly knowledgeIds: readonly string[]; readonly leadIds: readonly string[];
    readonly validation: string; readonly reviewStatus: 'authored' | 'acknowledged-unverified'
        | 'rewritten' | 'human-approved' | 'human-corrected' | 'human-override';
    readonly reviewedExampleId: string | null;
    readonly humanReviewKey?: string;
}
export interface ContinuousTurn {
    readonly id: string; readonly question: string; readonly authoredResponse: string;
    readonly selected: SelectedLabResponse | null;
}
export interface ContinuousHistories { readonly authored: readonly LabTurn[];
    readonly experimental: readonly LabTurn[]; readonly topicQuestions: readonly string[]; }
export interface NaturalCandidate { readonly plan: LabNaturalPlan;
    readonly validation: LabNaturalValidation; }

export function continuousHistories(turns: readonly ContinuousTurn[], max = 6): ContinuousHistories {
    const selectedPrefix: ContinuousTurn[] = [];
    for (const turn of turns) {
        if (!turn.selected) break;
        selectedPrefix.push(turn);
    }
    return { authored: turns.slice(-max).map(turn => ({ player: turn.question, arthur: turn.authoredResponse })),
        experimental: selectedPrefix.slice(-max)
            .map(turn => ({ player: turn.question, arthur: turn.selected!.text })),
        topicQuestions: turns.slice(-8).map(turn => turn.question.slice(0, 200)) };
}

export function selectLabResponse(origin: SelectionOrigin, authoredResponse: string,
    candidate: NaturalCandidate | null, review: LabExample | null, acknowledged: boolean,
    authoredKnowledgeIds: readonly string[] = [], authoredLeadIds: readonly string[] = [],
    reviewedValidation?: LabNaturalValidation):
    { selection: SelectedLabResponse | null; reason: string } {
    if (origin === 'A') return { selection: { origin, text: authoredResponse,
        knowledgeIds: [...authoredKnowledgeIds], leadIds: [...authoredLeadIds], validation: 'authorized-template',
        reviewStatus: 'authored', reviewedExampleId: null }, reason: 'Authored baseline selected.' };
    if (origin === 'rewrite') {
        if (review?.status !== 'rewritten' || review.review.factual !== 'pass'
            || !review.finalResponse?.trim()) return { selection: null, reason: 'Select a factually reviewed rewrite.' };
        const reviewContext = review.reviewedContext ?? review.context;
        const screened = reviewedValidation ?? validateNaturalPlan({ meaning: 'Human reviewed rewrite.',
            questionKind: labQuestionKind(review.question, reviewContext), contextReferences: [],
            knowledgeIds: review.reviewedKnowledgeIds ?? [], disclosedFactIds: [], uncertaintyIds: [],
            leadIds: review.reviewedLeadIds ?? [], purpose: 'answer', response: review.finalResponse },
        review.question, reviewContext);
        if (screened.status === 'rejected') return { selection: null,
            reason: `Correct the rewrite before continuation: ${screened.reason}` };
        return { selection: { origin, text: review.finalResponse,
            knowledgeIds: review.reviewedKnowledgeIds ?? [], leadIds: review.reviewedLeadIds ?? [],
            validation: 'human-rewritten-unverified-canon', reviewStatus: 'rewritten', reviewedExampleId: review.id },
        reason: 'Reviewed rewrite selected for experimental conversation only.' };
    }
    if (!candidate || candidate.validation.status !== 'structured-valid-unverified-prose'
        || candidate.validation.unsupportedClaims.length) {
        return { selection: null, reason: 'The proposal has a structural or unsupported-claim warning. Correct it first.' };
    }
    if (review?.status === 'rejected' || review?.status === 'rewritten') {
        return { selection: null, reason: 'The original proposal was rejected or rewritten; select its corrected replacement.' };
    }
    if (!acknowledged) return { selection: null,
        reason: 'Acknowledge that this wording has been read and remains factually unverified.' };
    return { selection: { origin, text: candidate.plan.response,
        knowledgeIds: [...candidate.plan.knowledgeIds], leadIds: [...candidate.plan.leadIds],
        validation: candidate.validation.status, reviewStatus: 'acknowledged-unverified',
        reviewedExampleId: review?.status === 'approved' ? review.id : null },
    reason: 'Unverified model wording selected for this experimental conversation only.' };
}

export function replaceLabSelection<T extends ContinuousTurn>(turns: readonly T[], id: string,
    selected: SelectedLabResponse | null): T[] {
    return turns.map(turn => turn.id === id ? { ...turn, selected } : turn);
}

export type LabPreference = 'B' | 'C' | 'tie' | 'neither' | null;
export interface LabEvaluationArm { readonly response: string | null; readonly model: string | null;
    readonly origin: string | null; readonly plan: LabNaturalPlan | null;
    readonly rawPlan?: unknown; readonly normalizedMetadata?: unknown;
    readonly validation: LabNaturalValidation | null; readonly review: LabExample['review'] | null;
    readonly reviewStatus: LabExample['status'] | null;
    readonly requestCount?: number | null; readonly requestLimit?: number | null;
    readonly retrievedExampleIds?: readonly string[]; readonly usage?: unknown;
    readonly policy?: unknown; readonly serverValidation?: LabNaturalValidation | null; }
export interface LabEvaluationRecord {
    readonly turnId: string; readonly question: string;
    readonly authoredContext: readonly LabTurn[]; readonly experimentalContext: readonly LabTurn[];
    readonly authoredResponse: string; readonly B: LabEvaluationArm; readonly C: LabEvaluationArm;
    readonly retrieval: LabRetrievalReport | null; readonly responsesDiffer: boolean | null;
    readonly preference: LabPreference; readonly explanation: string;
    readonly selection: SelectedLabResponse | null; readonly timestamp: string;
    readonly contextMode?: 'continuous' | 'authored-baseline';
    readonly effectiveContinuation?: SelectionOrigin | 'A-fallback' | 'awaiting-selection';
    readonly contextStale?: boolean; readonly currentExperimentalContext?: readonly LabTurn[];
    readonly selectedHumanReviewStatus?: LabExample['status'] | null;
    readonly authorizationMode?: 'legacy' | 'shadow' | 'policy' | 'hybrid';
    readonly selectedTrust?: unknown;
    readonly humanReviews?: readonly unknown[];
}

export function formatLabEvaluation(records: readonly LabEvaluationRecord[], humanReviewMetrics?: unknown): string {
    return JSON.stringify({ format: 'dead-end-npc-lab-evaluation-v1', npcId: 'receptionist',
        implementationRevision: 'phase-8z-hybrid-5', proposalContractVersion: 4,
        retrievalTechnique: 'weighted-lexical-overlap-v1', records,
        ...(humanReviewMetrics === undefined ? {} : { humanReviewMetrics }) }, null, 2) + '\n';
}
