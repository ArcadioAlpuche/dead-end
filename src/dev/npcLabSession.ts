import { arthurLabReply, NPC_LAB_MAX_QUESTION } from './npcLab.ts';
import type { LabExample, LabTurn } from './npcLab.ts';
import { continuousHistories, selectLabResponse } from './npcLabContinuous.ts';
import type { LabPreference, SelectedLabResponse } from './npcLabContinuous.ts';
import { arthurAuthorizedFocusTurns, arthurHybridSubjects, arthurLabPolicyState, arthurPolicyProfile } from './arthurPolicyShadow.ts';
import { resolveNpcCapabilityIntent, resolveNpcFocus } from './npcPolicy.ts';
import type { NpcFocusTurn, NpcPolicyState } from './npcPolicy.ts';
import { validateLabWithMode } from './npcLabPolicyMode.ts';
import type { LabAuthorizationMode } from './npcLabPolicyMode.ts';
import { hybridConversationalSubject, hybridFocusFromSelectedKnowledge, parseHybridProposal } from './npcLabHybrid.ts';
import type { LabNaturalPlan } from './npcLabNatural.ts';
import { deriveLabConversationTrust, labPrefixSignature } from './npcLabTrust.ts';
import type { LabTrustedSelection } from './npcLabTrust.ts';
import type { LabEdit, NaturalPair, NaturalResult, ScreenTurn } from './NpcLabApp.tsx';
import { ARTHUR_LAB_KNOWLEDGE_VERSION } from './npcLabKnowledge.ts';
import { recoverLabHumanReview, selectLabHumanContinuation } from './npcLabHumanReview.ts';
import type { LabHumanReviewRecord } from './npcLabHumanReview.ts';

export const NPC_LAB_SESSION_KEY = 'dead-end:npc-lab:arthur:session-v1';
const FORMAT = 'dead-end-npc-lab-session-v2';
const OLD_FORMAT = 'dead-end-npc-lab-session-v1';
export interface LabSessionSnapshot {
    readonly conversation: readonly ScreenTurn[];
    readonly comparisons: Readonly<Record<string, NaturalPair>>;
    readonly acknowledged: Readonly<Record<string, boolean>>;
    readonly preferences: Readonly<Record<string, { choice: LabPreference; explanation: string }>>;
    readonly edits: Readonly<Record<string, LabEdit>>;
    readonly authorizationMode: LabAuthorizationMode;
    readonly continuous: boolean;
    readonly question: string;
    readonly humanReviews?: Readonly<Record<string, LabHumanReviewRecord>>;
}
export interface LabSessionLoad { readonly status: 'empty' | 'restored' | 'invalid';
    readonly reason: string; readonly snapshot: LabSessionSnapshot | null; }

const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max: number): value is string =>
    typeof value === 'string' && value.length <= max;
const stringIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 10
    && value.every(id => text(id, 100));
const modeValid = (value: unknown): value is LabAuthorizationMode =>
    value === 'legacy' || value === 'shadow' || value === 'policy' || value === 'hybrid';

export function validateLabRewrite(mode: LabAuthorizationMode, question: string,
    result: NaturalResult | undefined, review: LabExample | null,
    authored: readonly LabTurn[], experimental: readonly LabTurn[],
    focusTurns: readonly NpcFocusTurn[], state: NpcPolicyState) {
    if (!result || !review || review.status !== 'rewritten' || review.review.factual !== 'pass'
        || !review.finalResponse) return null;
    if (mode === 'hybrid') {
        const original = parseHybridProposal(result.rawPlan, arthurPolicyProfile, arthurHybridSubjects).plan;
        if (!original) return null;
        const revised = { ...original, contractVersion: 3, response: review.finalResponse,
            knowledgeIds: review.reviewedKnowledgeIds ?? [],
            leadIds: review.reviewedLeadIds ?? [],
            responseAct: (review.reviewedLeadIds ?? []).length ? 'offer-lead' : 'answer' };
        return validateLabWithMode(mode, revised, question, authored, focusTurns, state, experimental);
    }
    const focus = resolveNpcFocus(arthurPolicyProfile, question, focusTurns);
    const kinds = arthurPolicyProfile.capabilities.flatMap(capability => capability.focusIds.includes(focus.focusId ?? '')
        ? capability.questionKinds.filter(kind => resolveNpcCapabilityIntent(
            arthurPolicyProfile, question, focus.focusId!, kind).authorizedKind === kind) : []);
    const questionKind = kinds.length === 1 ? kinds[0] as LabNaturalPlan['questionKind'] : result.plan.questionKind;
    const ids = review.reviewedKnowledgeIds ?? [];
    const revised: LabNaturalPlan = { meaning: result.plan.meaning,
        purpose: result.plan.purpose, contextReferences: result.plan.contextReferences,
        response: review.finalResponse,
        questionKind, knowledgeIds: ids, leadIds: review.reviewedLeadIds ?? [],
        disclosedFactIds: ids.filter(id => ['observation', 'reported', 'world-fact'].includes(
            arthurPolicyProfile.knowledge.find(entry => entry.id === id)?.kind ?? '')),
        uncertaintyIds: ids.filter(id => arthurPolicyProfile.knowledge.find(entry => entry.id === id)?.kind === 'uncertainty') };
    return validateLabWithMode(mode, revised, question, authored, focusTurns, state, experimental);
}

function recoveredResult(raw: unknown, mode: LabAuthorizationMode, question: string,
    authored: readonly LabTurn[], experimental: readonly LabTurn[],
    focusTurns: ReturnType<typeof arthurAuthorizedFocusTurns>,
    disclosedIds: readonly string[]): NaturalResult | null {
    if (!object(raw) || !object(raw.plan) || !text(raw.model, 100)
        || (raw.origin !== 'live-model' && raw.origin !== 'mock-model')
        || (raw.mode !== 'without-examples' && raw.mode !== 'with-examples')
        || !Number.isSafeInteger(raw.requestCount) || !Number.isSafeInteger(raw.requestLimit)
        || !stringIds(raw.retrievedExampleIds)) return null;
    const checked = validateLabWithMode(mode, raw.rawPlan ?? raw.plan, question, authored, focusTurns,
        arthurLabPolicyState(disclosedIds), experimental);
    // The plan and its decision are re-evaluated from source content. A cached
    // provider result is display-only until the current policy accepts it.
    return { mode: raw.mode, origin: raw.origin, model: raw.model,
        plan: checked.normalizedPlan ?? raw.plan as unknown as NaturalResult['plan'], validation: checked.validation,
        policy: checked.policy, serverValidation: checked.legacy,
        rawPlan: raw.rawPlan ?? raw.plan, normalizedMetadata: checked.policy.derivedMetadata,
        retrievedExampleIds: raw.retrievedExampleIds,
        requestCount: raw.requestCount as number, requestLimit: raw.requestLimit as number,
        usage: object(raw.usage) ? raw.usage : null };
}

function recoveredTrust(prefix: readonly ScreenTurn[], question: string,
    selected: SelectedLabResponse, authorizedIds: readonly string[], review: LabExample | null,
    clarification: boolean, policySubjectId: string | null = null,
    social = false): LabTrustedSelection | null {
    const base = { prefixSignature: labPrefixSignature(prefix), selectedText: selected.text };
    if (clarification) return { ...base, focusId: null, authorizedKnowledgeIds: [],
        verifiedKnowledgeIds: [], source: 'authored', continuity: 'clarification' };
    if (social && !selected.knowledgeIds.length && !selected.leadIds.length)
        return { ...base, focusId: null, subjectId: null, authorizedKnowledgeIds: [],
            verifiedKnowledgeIds: [], source: 'acknowledged-unverified', continuity: 'social' };
    const priorFocus = deriveLabConversationTrust(prefix).focusTurns;
    const focus = resolveNpcFocus(arthurPolicyProfile, question, priorFocus);
    const subjectId = policySubjectId ?? hybridConversationalSubject(question, arthurHybridSubjects,
        priorFocus[priorFocus.length - 1]?.subjectId ?? null);
    if ((!focus.focusId && !subjectId) || selected.origin !== 'A' && !selected.knowledgeIds.length) return null;
    const approved = review && ['approved', 'rewritten'].includes(review.status)
        && review.review.factual === 'pass' && review.finalResponse === selected.text
        && (review.reviewedKnowledgeIds ?? review.knowledgeIds).every(id => authorizedIds.includes(id));
    const source = selected.origin === 'A' ? 'authored'
        : approved ? 'human-reviewed' : 'acknowledged-unverified';
    return { ...base, focusId: hybridFocusFromSelectedKnowledge(arthurPolicyProfile,
        arthurHybridSubjects, subjectId, authorizedIds) ?? focus.focusId,
        subjectId, authorizedKnowledgeIds: authorizedIds,
        verifiedKnowledgeIds: source === 'acknowledged-unverified' ? []
            : source === 'authored' ? authorizedIds
                : review?.reviewedKnowledgeIds ?? review?.knowledgeIds ?? [], source };
}

export function recoverLabSession(raw: string | null, reviewed: readonly LabExample[]): LabSessionLoad {
    if (raw === null) return { status: 'empty', reason: '', snapshot: null };
    try {
        if (raw.length > 2_000_000) throw new TypeError('Lab session exceeds the recovery limit.');
        const data: unknown = JSON.parse(raw);
        if (!object(data) || (data.format !== FORMAT && data.format !== OLD_FORMAT)
            || data.knowledgeVersion !== ARTHUR_LAB_KNOWLEDGE_VERSION
            || !modeValid(data.authorizationMode) || typeof data.continuous !== 'boolean'
            || !text(data.question, NPC_LAB_MAX_QUESTION) || !Array.isArray(data.conversation)
            || data.conversation.length > 100 || !object(data.comparisons)
            || Object.keys(data.comparisons).length > 100
            || !object(data.acknowledged) || !object(data.preferences) || !object(data.edits)
            || data.humanReviews !== undefined && (!object(data.humanReviews)
                || Object.keys(data.humanReviews).length > 200))
            throw new TypeError('Incompatible or malformed Lab session.');
        const mode = data.authorizationMode;
        const continuous = data.continuous;
        const acknowledgments = Object.fromEntries(Object.entries(data.acknowledged)
            .filter(([key, value]) => key.length <= 150 && typeof value === 'boolean')) as Record<string, boolean>;
        const preferences = Object.fromEntries(Object.entries(data.preferences)
            .filter(([key, value]) => key.length <= 100 && object(value)
                && [null, 'B', 'C', 'tie', 'neither'].includes(value.choice as string | null)
                && text(value.explanation, 2000))) as Record<string, { choice: LabPreference; explanation: string }>;
        const edits = Object.fromEntries(Object.entries(data.edits)
            .filter(([key, value]) => key.length <= 150 && object(value)
                && ['correction', 'reason', 'intendedMeaning', 'intendedPurpose', 'behaviorNotes',
                    'knowledgeIds', 'leadIds', 'reviewedContext'].every(field => text(value[field], 2000))
                && object(value.review) && ['factual', 'conversational', 'useful'].every(axis =>
                    ['pass', 'needs-work', 'uncertain'].includes((value.review as Record<string, unknown>)[axis] as string)))) as Record<string, LabEdit>;
        const conversation: ScreenTurn[] = [];
        const comparisons: Record<string, NaturalPair> = {};
        const humanReviews: Record<string, LabHumanReviewRecord> = {};
        const ids = new Set<string>();
        for (const input of data.conversation) {
            if (!object(input) || !text(input.id, 100) || !input.id || ids.has(input.id)
                || !text(input.question, NPC_LAB_MAX_QUESTION) || !input.question.trim()
                || !text(input.timestamp, 80)) throw new TypeError('Invalid Lab turn.');
            ids.add(input.id);
            const histories = continuousHistories(conversation);
            const authored = histories.authored;
            const experimental = continuous ? histories.experimental : authored;
            const reply = arthurLabReply(input.question, authored);
            const trusted = deriveLabConversationTrust(conversation);
            const focusTurns = continuous ? trusted.focusTurns.slice(-6) : arthurAuthorizedFocusTurns(authored);
            const rawPair = data.comparisons[input.id];
            if (rawPair !== undefined) {
                if (!object(rawPair)) throw new TypeError('Invalid saved comparison.');
                const current = JSON.stringify(rawPair.contextUsed) === JSON.stringify(experimental);
                const without = current && recoveredResult(rawPair.without, mode, input.question,
                    authored, experimental, focusTurns, trusted.disclosedIds);
                const withExamples = current && recoveredResult(rawPair.withExamples, mode, input.question,
                    authored, experimental, focusTurns, trusted.disclosedIds);
                comparisons[input.id] = { ...(without ? { without } : {}),
                    ...(withExamples ? { withExamples } : {}), contextUsed: experimental,
                    authoredContext: authored, timestamp: text(rawPair.timestamp, 80) ? rawPair.timestamp : input.timestamp,
                    error: text(rawPair.error, 1000) ? rawPair.error : undefined,
                    retrieval: object(rawPair.retrieval) ? rawPair.retrieval as unknown as NaturalPair['retrieval'] : undefined };
            }
            const currentTrust = deriveLabConversationTrust(conversation);
            for (const arm of ['B', 'C'] as const) {
                const key = `${input.id}:${arm}`;
                const source = arm === 'B' ? comparisons[input.id]?.without : comparisons[input.id]?.withExamples;
                const rawReview = object(data.humanReviews) ? data.humanReviews[key] : undefined;
                if (!source || !rawReview) continue;
                const restored = recoverLabHumanReview(rawReview, input.id, arm, input.question,
                    experimental, mode, source, authored, focusTurns,
                    arthurLabPolicyState(currentTrust.disclosedIds), experimental);
                if (restored) humanReviews[key] = restored;
            }
            let selected: SelectedLabResponse | null = null;
            let trust: LabTrustedSelection | null = null;
            if (object(input.selected)) {
                const origin = input.selected.origin;
                const reviewId = origin === 'B' ? `${input.id}:ai-without-examples`
                    : origin === 'C' ? `${input.id}:ai-with-examples`
                        : text(input.selected.reviewedExampleId, 150) ? input.selected.reviewedExampleId : null;
                const review = reviewed.find(item => item.id === reviewId) ?? null;
                const result = origin === 'B' ? comparisons[input.id]?.without
                    : origin === 'C' ? comparisons[input.id]?.withExamples : null;
                if (origin === 'A' && input.selected.text === reply.response)
                    selected = selectLabResponse('A', reply.response, null, null,
                        false, reply.plan.knowledgeIds, reply.plan.leadIds).selection;
                else if ((origin === 'B' || origin === 'C') && typeof input.selected.humanReviewKey === 'string') {
                    const key = input.selected.humanReviewKey;
                    const found = humanReviews[key];
                    if (found && key === `${input.id}:${origin}` && found.correction.response === input.selected.text
                        && found.outcome === 'human-approved-original') {
                        selected = selectLabHumanContinuation(found);
                        humanReviews[key] = { ...found, selectedContinuation: true };
                    }
                } else if (origin === 'B' || origin === 'C') {
                    if (result && input.selected.text === result.plan.response) selected = selectLabResponse(origin,
                        reply.response, { plan: result.plan, validation: result.validation }, review,
                        acknowledgments[`${input.id}:${origin}`] === true).selection;
                } else if (origin === 'rewrite' && review?.status === 'rewritten'
                    && review.finalResponse === input.selected.text) {
                    const original = reviewId?.endsWith('without-examples')
                        ? comparisons[input.id]?.without : comparisons[input.id]?.withExamples;
                    const checked = validateLabRewrite(mode, input.question, original, review,
                        authored, experimental, focusTurns, arthurLabPolicyState(trusted.disclosedIds));
                    if (checked?.validation.status === 'structured-valid-unverified-prose')
                        selected = selectLabResponse('rewrite', reply.response, null, review,
                            false, [], [], checked.validation).selection;
                } else if (origin === 'human-corrected' || origin === 'human-override') {
                    const selectedText = input.selected.text;
                    const key = input.selected.humanReviewKey;
                    const found = typeof key === 'string' ? humanReviews[key] : undefined;
                    const eligible = found && key === `${input.id}:${found.arm}`
                        && found.correction.response === selectedText
                        && (origin === 'human-corrected'
                            ? found.outcome === 'human-corrected-system-accepted'
                            : found.outcome === 'human-accepted-validator-disagreement');
                    if (eligible && found) {
                        try { selected = selectLabHumanContinuation(found);
                            humanReviews[`${input.id}:${found.arm}`] = { ...found, selectedContinuation: true }; }
                        catch { selected = null; }
                    }
                }
                if (continuous && conversation.some(turn => !turn.selected)) selected = null;
                if (selected?.humanReviewKey && selected.origin !== 'human-override') {
                    const found = (['B', 'C'] as const).map(arm => humanReviews[`${input.id}:${arm}`])
                        .find(item => item?.selectedContinuation && item.correction.response === selected!.text);
                    const focus = resolveNpcFocus(arthurPolicyProfile, input.question,
                        deriveLabConversationTrust(conversation).focusTurns);
                    const ids = found?.correctedPolicy?.authorizedKnowledgeIds ?? [];
                    const social = found && !ids.length && !found.correctedPolicy?.subjectId
                        && found.correctedPolicy?.generatedProseStatus !== 'flagged';
                    trust = found && (ids.length && (focus.focusId || found.correctedPolicy?.subjectId) || social) ? {
                        prefixSignature: labPrefixSignature(conversation), selectedText: selected.text,
                        focusId: social ? null : found.correctedPolicy?.focus.focusId ?? focus.focusId,
                        subjectId: found.correctedPolicy?.subjectId ?? null,
                        authorizedKnowledgeIds: ids, verifiedKnowledgeIds: ids,
                        source: 'human-reviewed', ...(social ? { continuity: 'social' as const } : {}) } : null;
                } else if (selected?.origin === 'human-override') trust = null;
                else if (selected) trust = recoveredTrust(conversation, input.question, selected,
                    selected.origin === 'A' ? selected.knowledgeIds.filter(id =>
                        arthurPolicyProfile.knowledge.some(entry => entry.id === id))
                        : selected.origin === 'rewrite' ? selected.knowledgeIds
                            : result?.policy?.authorizedKnowledgeIds ?? [], review,
                    selected.origin === 'A' && reply.plan.responseId === 'clarification'
                        && reply.validation === 'authorized-template' && !selected.knowledgeIds.length,
                    result?.policy?.subjectId ?? null,
                    mode === 'hybrid' && (selected.origin === 'B' || selected.origin === 'C')
                        && result?.validation.status === 'structured-valid-unverified-prose'
                        && result.policy?.subjectId === null
                        && result.policy.generatedProseStatus !== 'flagged');
            }
            conversation.push({ id: input.id, question: input.question, context: experimental,
                baselineContext: authored, authoredResponse: reply.response, reply,
                selected, trust, timestamp: input.timestamp });
        }
        return { status: 'restored', reason: 'Lab session restored. Live requests remain off until re-enabled.',
            snapshot: { conversation, comparisons, acknowledged: acknowledgments,
                preferences, edits, humanReviews, authorizationMode: mode, continuous, question: data.question } };
    } catch {
        return { status: 'invalid', reason: 'Saved Lab session is incompatible or corrupt; it was left untouched.',
            snapshot: null };
    }
}

export function formatLabSession(snapshot: LabSessionSnapshot): string {
    return JSON.stringify({ format: FORMAT, knowledgeVersion: ARTHUR_LAB_KNOWLEDGE_VERSION,
        ...snapshot }, null, 0);
}
