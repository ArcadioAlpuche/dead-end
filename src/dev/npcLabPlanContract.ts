import { arthurLabKnowledgeById } from './npcLabKnowledge.ts';
import type { LabNaturalPlan, LabPurpose, LabQuestionKind } from './npcLabNatural.ts';

// V2 removes three model-authored projections of the same selected IDs.
// The game derives epistemic categories from its authored index; it does not
// infer that generated prose actually communicated or verified those facts.
export const LAB_PLAN_CONTRACT_VERSION = 2;
export interface LabNaturalPlanV2 {
    readonly contractVersion: 2;
    readonly meaning: string;
    readonly questionKind: LabQuestionKind;
    readonly contextReferences: readonly number[];
    readonly knowledgeIds: readonly string[];
    readonly purpose: LabPurpose;
    readonly response: string;
}
export interface LabDerivedMetadata {
    readonly contractVersion: 1 | 2;
    readonly source: 'authored-index';
    readonly selectedFactCategoryIds: readonly string[];
    readonly selectedUncertaintyCategoryIds: readonly string[];
    readonly selectedImpressionIds: readonly string[];
    readonly selectedLeadCandidateIds: readonly string[];
    readonly actuallyExpressedIds: readonly string[]; // Never inferred from model text.
    readonly verifiedIds: readonly string[]; // Only authored/reviewed wording can fill this later.
}
export interface LabPlanNormalization {
    readonly rawPlan: unknown;
    readonly plan: LabNaturalPlan | null;
    readonly metadata: LabDerivedMetadata | null;
    readonly reason: string;
}
const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
const validIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 8
    && value.every(id => typeof id === 'string' && id.length <= 100);
const categories = (ids: readonly string[], version: 1 | 2): LabDerivedMetadata => ({
    contractVersion: version, source: 'authored-index',
    selectedFactCategoryIds: ids.filter(id => ['observed', 'hotel-record', 'procedure', 'told', 'lead']
        .includes(arthurLabKnowledgeById(id)?.kind ?? '')),
    selectedUncertaintyCategoryIds: ids.filter(id => ['unknown', 'unconfirmed']
        .includes(arthurLabKnowledgeById(id)?.kind ?? '')),
    selectedImpressionIds: ids.filter(id => arthurLabKnowledgeById(id)?.kind === 'subjective-impression'),
    selectedLeadCandidateIds: ids.filter(id => arthurLabKnowledgeById(id)?.kind === 'lead'),
    actuallyExpressedIds: [], verifiedIds: [],
});

export function normalizeLabNaturalPlan(raw: unknown): LabPlanNormalization {
    if (!object(raw)) return { rawPlan: raw, plan: null, metadata: null, reason: 'Malformed response plan.' };
    if (raw.contractVersion !== 2) {
        if (raw.contractVersion !== undefined && raw.contractVersion !== 1)
            return { rawPlan: raw, plan: null, metadata: null, reason: 'Unsupported response contract version.' };
        const ids = validIds(raw.knowledgeIds) ? raw.knowledgeIds : [];
        return { rawPlan: raw, plan: raw as unknown as LabNaturalPlan,
            metadata: categories(ids, 1), reason: 'Historical v1 plan preserved without reinterpretation.' };
    }
    const allowed = ['contractVersion', 'meaning', 'questionKind', 'contextReferences',
        'knowledgeIds', 'purpose', 'response'];
    const extra = Object.keys(raw).find(key => !allowed.includes(key));
    if (extra) return { rawPlan: raw, plan: null, metadata: null,
        reason: `V2 plan contains unsupported field ${extra}.` };
    if (typeof raw.meaning !== 'string' || !raw.meaning.trim() || raw.meaning.length > 300
        || typeof raw.questionKind !== 'string' || !Array.isArray(raw.contextReferences)
        || !validIds(raw.knowledgeIds) || typeof raw.purpose !== 'string'
        || typeof raw.response !== 'string' || !raw.response.trim() || raw.response.length > 600)
        return { rawPlan: raw, plan: null, metadata: null, reason: 'Malformed v2 response fields.' };
    const ids = raw.knowledgeIds;
    const forbidden = ids.find(id => {
        const kind = arthurLabKnowledgeById(id)?.kind;
        return !kind || ['prohibited-claim', 'restricted', 'unspecified'].includes(kind);
    });
    if (forbidden) return { rawPlan: raw, plan: null, metadata: null,
        reason: `V2 knowledge ID ${forbidden} is unknown, prohibited, restricted, or unauthored.` };
    if (new Set(ids).size !== ids.length) return { rawPlan: raw, plan: null, metadata: null,
        reason: 'V2 knowledge IDs must be unique.' };
    const metadata = categories(ids, 2);
    const plan: LabNaturalPlan = { contractVersion: 2, meaning: raw.meaning,
        questionKind: raw.questionKind as LabQuestionKind,
        contextReferences: raw.contextReferences as number[], knowledgeIds: ids,
        disclosedFactIds: metadata.selectedFactCategoryIds,
        uncertaintyIds: metadata.selectedUncertaintyCategoryIds,
        leadIds: [], purpose: raw.purpose as LabPurpose, response: raw.response };
    return { rawPlan: raw, plan, metadata,
        reason: 'Epistemic categories derived from authored IDs; prose remains unverified.' };
}
