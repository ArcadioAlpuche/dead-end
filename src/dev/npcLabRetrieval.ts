import { arthurLabKnowledgeById, ARTHUR_LAB_KNOWLEDGE_VERSION } from './npcLabKnowledge.ts';
import type { LabExample, LabTurn } from './npcLab.ts';
import { labQuestionKind, validateNaturalPlan } from './npcLabNatural.ts';
import { hybridDraftMetadataGaps } from './npcLabHybrid.ts';

export interface RetrievedLabExample {
    readonly id: string;
    readonly question: string;
    readonly context: readonly LabTurn[];
    readonly desiredResponse: string;
    readonly purpose: string;
    readonly knowledgeIds: readonly string[];
    readonly leadIds: readonly string[];
    readonly use: 'style-only';
    readonly score: number;
}
export interface LabRetrievalDiagnostic {
    readonly id: string; readonly selected: boolean; readonly score: number;
    readonly signals: { readonly questionTokens: number; readonly contextTokens: number;
        readonly purpose: boolean; readonly knowledgeIds: number };
    readonly reviewEligible: boolean; readonly knowledgeCompatible: boolean;
    readonly relevanceEligible: boolean;
    readonly questionClassification: { readonly kind: string; readonly compatible: boolean;
        readonly reason: string };
    readonly suppliedToModel: boolean;
    readonly reason: string;
}
export interface LabRetrievalReport { readonly technique: 'weighted-lexical-overlap-v1';
    readonly candidates: readonly LabRetrievalDiagnostic[];
    readonly selected: readonly RetrievedLabExample[];
    readonly suppliedToModel: boolean; readonly summary: string;
    readonly sourceCounts?: { readonly loaded: number; readonly excludedCurrentTurn: number }; }

const stop = new Set(['a', 'an', 'are', 'about', 'can', 'could', 'did', 'do', 'does', 'have', 'i', 'in',
    'is', 'it', 'me', 'of', 'the', 'there', 'this', 'to', 'was', 'what', 'where', 'who', 'you', 'your']);
const tokens = (text: string) => new Set(text.toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\b(?:407|fourth floor)\b/g, ' room407 ')
    .replace(/\b(?:visitor|person|someone|anyone)\b/g, ' visitor ')
    .replace(/\b(?:daniel|mercer)\b/g, ' daniel ')
    .match(/[a-z0-9]+/g)?.filter(item => !stop.has(item)) ?? []);
const overlap = (a: Set<string>, b: Set<string>) => [...a].filter(item => b.has(item)).length;
const reviewedIds = (example: LabExample) => example.status === 'rewritten'
    ? example.reviewedKnowledgeIds ?? []
    : example.reviewedKnowledgeIds?.length ? example.reviewedKnowledgeIds : example.knowledgeIds;
const reviewedLeads = (example: LabExample) => example.status === 'rewritten'
    ? example.reviewedLeadIds ?? []
    : example.reviewedLeadIds?.length ? example.reviewedLeadIds : example.leadIds;
function reviewIssue(example: LabExample): string | null {
    if (!['approved', 'rewritten'].includes(example.status) || !example.finalResponse)
        return 'Response was rejected or has no final wording.';
    if (example.review?.factual !== 'pass') return 'Factual review is not approved.';
    if (example.generationOrigin !== 'authored') {
        if (example.knowledgeIds.length && !example.reviewedKnowledgeIds?.length)
            return 'Generated example needs explicit review of its selected knowledge IDs.';
        const concerns = hybridDraftMetadataGaps(example.finalResponse, reviewedIds(example));
        if (concerns.length) return `Generated wording needs further factual review: ${concerns.join(' ')}`;
    }
    if (example.status === 'rewritten' && example.generationOrigin !== 'authored' && example.knowledgeIds.length
        && !reviewedIds(example).length) return 'Generated example lacks explicitly reviewed knowledge IDs.';
    return null;
}
function knowledgeIssue(example: LabExample, available: readonly string[]): string | null {
    if (example.npcId !== 'receptionist') return 'Example belongs to another NPC.';
    if (example.knowledgeVersion !== ARTHUR_LAB_KNOWLEDGE_VERSION)
        return `Knowledge version ${example.knowledgeVersion} differs from ${ARTHUR_LAB_KNOWLEDGE_VERSION}.`;
    for (const id of [...reviewedIds(example), ...reviewedLeads(example)]) {
        const entry = arthurLabKnowledgeById(id);
        if (!entry) return `Unknown reviewed knowledge or lead ID: ${id}.`;
        if (entry.kind === 'restricted' || entry.kind === 'prohibited-claim'
            || id === 'register-access-unresolved' || id === 'disclosure-policy-unresolved')
            return `Reviewed ID ${id} is restricted or unresolved.`;
        if (!available.includes(id)) return `Reviewed ID ${id} is not authorized for this question.`;
    }
    return null;
}

// Deliberately lexical token matching with a few explicit normalizations.
// It does not compute embeddings or infer semantic equivalence.
export function retrieveLabExamples(question: string, context: readonly LabTurn[], purpose: string,
    knowledgeIds: readonly string[], examples: readonly LabExample[], max = 2,
    screening: 'legacy' | 'policy' = 'legacy'): RetrievedLabExample[] {
    const query = tokens(question);
    const recent = tokens(context.slice(-2).map(turn => turn.player).join(' '));
    return examples.flatMap(example => {
        if (reviewIssue(example) || knowledgeIssue(example, knowledgeIds)) return [];
        const selectedIds = reviewedIds(example);
        const selectedLeads = reviewedLeads(example);
        // A reviewed example may have volunteered a lead on its original turn
        // even when the current turn must not volunteer it again. It is only a
        // style cue; require the same permitted knowledge, then screen the
        // example against its own originally authorized context below.
        const exampleContext = example.reviewedContext ?? example.context;
        const screened = validateNaturalPlan({ meaning: 'Reviewer example.',
            questionKind: labQuestionKind(example.question, exampleContext), contextReferences: [],
            knowledgeIds: selectedIds, disclosedFactIds: [], uncertaintyIds: [], leadIds: selectedLeads,
            purpose: 'answer', response: example.finalResponse }, example.question, exampleContext);
        if (screening === 'legacy' && screened.status === 'rejected') return [];
        const wordScore = overlap(query, tokens(example.question));
        const contextScore = overlap(recent, tokens(example.context.slice(-2).map(turn => turn.player).join(' ')));
        const purposeScore = example.intendedPurpose === purpose ? 2 : 0;
        const knowledgeScore = selectedIds.filter(id => knowledgeIds.includes(id)).length;
        const score = wordScore * 3 + contextScore + purposeScore + knowledgeScore * 2;
        if (score < 2) return [];
        return [{ id: example.id, question: example.question,
            context: exampleContext.slice(-2),
            desiredResponse: example.finalResponse!, purpose: example.intendedPurpose ?? 'unreviewed-purpose',
            knowledgeIds: selectedIds, leadIds: selectedLeads,
            use: 'style-only' as const, score }];
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, Math.max(0, Math.min(3, max)));
}

export function diagnoseLabRetrieval(question: string, context: readonly LabTurn[], purpose: string,
    knowledgeIds: readonly string[], examples: readonly LabExample[], max = 2,
    screening: 'legacy' | 'policy' = 'legacy'): LabRetrievalReport {
    const selected = retrieveLabExamples(question, context, purpose, knowledgeIds, examples, max, screening);
    const selectedIds = new Set(selected.map(item => item.id));
    const query = tokens(question);
    const recent = tokens(context.slice(-2).map(turn => turn.player).join(' '));
    const candidates = examples.map(example => {
        const reviewProblem = reviewIssue(example);
        const knowledgeProblem = knowledgeIssue(example, knowledgeIds);
        const reviewEligible = !reviewProblem;
        const references = reviewedIds(example);
        const leads = reviewedLeads(example);
        const knowledgeCompatible = !knowledgeProblem;
        const questionTokens = overlap(query, tokens(example.question));
        const contextTokens = overlap(recent, tokens(example.context.slice(-2).map(turn => turn.player).join(' ')));
        const purposeMatch = example.intendedPurpose === purpose;
        const knowledgeMatches = references.filter(id => knowledgeIds.includes(id)).length;
        const score = questionTokens * 3 + contextTokens + (purposeMatch ? 2 : 0) + knowledgeMatches * 2;
        const classification = labQuestionKind(example.question, example.reviewedContext ?? example.context);
        const screened = reviewEligible && knowledgeCompatible ? validateNaturalPlan({ meaning: 'Reviewer example.',
            questionKind: classification,
            contextReferences: [], knowledgeIds: references, disclosedFactIds: [], uncertaintyIds: [],
            leadIds: leads, purpose: 'answer', response: example.finalResponse! },
        example.question, example.reviewedContext ?? example.context) : null;
        const classificationScreen = reviewEligible && knowledgeCompatible ? validateNaturalPlan({
            meaning: 'Question classification check.', questionKind: classification, contextReferences: [],
            knowledgeIds: references, disclosedFactIds: [], uncertaintyIds: [], leadIds: leads,
            purpose: 'answer', response: 'I cannot add to that.' },
        example.question, example.reviewedContext ?? example.context) : null;
        const selectedHere = selectedIds.has(example.id);
        return { id: example.id, selected: selectedHere, suppliedToModel: selectedHere, score,
            signals: { questionTokens, contextTokens, purpose: purposeMatch, knowledgeIds: knowledgeMatches },
            reviewEligible, knowledgeCompatible, relevanceEligible: score >= 2,
            questionClassification: { kind: classification,
                compatible: classificationScreen?.status !== 'rejected' && !!classificationScreen,
                reason: classificationScreen?.reason ?? 'Not screened: review or knowledge ineligible.' },
            reason: selectedHere ? 'Human-reviewed style cue; generated prose is not independently verified. Current policy still controls disclosure.' : reviewProblem
                ? reviewProblem : knowledgeProblem
                    ? knowledgeProblem : screening === 'legacy' && screened?.status === 'rejected'
                        ? `Example screening failed: ${screened.reason}` : score < 2
                            ? 'Insufficient lexical/context match.' : 'Below the top ranked examples.' };
    });
    const summary = selected.length ? `${selected.length} human-reviewed, compatible style cue(s); generated prose remains independently unverified.`
        : examples.length === 0 ? 'No reviewed examples were supplied for this comparison.'
            : candidates.every(item => !item.reviewEligible) ? 'No factually approved positive reviews are available.'
                : candidates.every(item => !item.knowledgeCompatible) ? 'Reviewed examples have stale or unrelated knowledge references.'
                    : candidates.some(item => item.questionClassification.compatible === false)
                        ? 'Reviewed examples failed question or response screening.'
                        : 'No reviewed example met the relevance threshold.';
    return { technique: 'weighted-lexical-overlap-v1', candidates, selected,
        suppliedToModel: selected.length > 0, summary };
}
