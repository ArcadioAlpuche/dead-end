import { npcConversations } from '../content/npcs.ts';
import { ARTHUR_LAB_KNOWLEDGE_VERSION, arthurLabKnowledgeById } from './npcLabKnowledge.ts';

export const NPC_LAB_STORAGE_KEY = 'dead-end:npc-lab:arthur:reviewed-v1';
export const NPC_LAB_MAX_QUESTION = 2000;
export type LabReviewStatus = 'approved' | 'rejected' | 'rewritten';
export type LabRating = 'pass' | 'needs-work' | 'uncertain';
export interface LabReviewAxes { readonly factual: LabRating; readonly conversational: LabRating;
    readonly useful: LabRating; }
export type LabMode = 'offline' | 'live';
export type LabValidation = 'authorized-template' | 'rejected-plan' | 'provider-unavailable' | 'unverified-model-draft';
export interface LabTurn { readonly player: string; readonly arthur: string; }
export interface LabPlan { readonly responseId: string; readonly knowledgeIds: readonly string[];
    readonly leadIds: readonly string[]; readonly draft?: string; }
export interface LabReply { readonly response: string; readonly plan: LabPlan;
    readonly validation: LabValidation; readonly reason: string;
    readonly unverifiedDraft: string | null; readonly mode: LabMode; }
export interface LabExample {
    readonly id: string; readonly npcId: 'receptionist'; readonly knowledgeVersion: string;
    readonly question: string; readonly context: readonly LabTurn[]; readonly response: string;
    readonly finalResponse: string | null; readonly status: LabReviewStatus;
    readonly reason: string; readonly knowledgeIds: readonly string[]; readonly leadIds: readonly string[];
    readonly validation: LabValidation; readonly mode: LabMode; readonly timestamp: string;
    readonly unverifiedDraft: string | null; readonly review: LabReviewAxes;
    readonly intendedMeaning?: string; readonly intendedPurpose?: string; readonly behaviorNotes?: string;
    readonly reviewedKnowledgeIds?: readonly string[]; readonly reviewedLeadIds?: readonly string[];
    readonly reviewedContext?: readonly LabTurn[] | null;
    readonly experimentArm?: 'authored' | 'ai-without-examples' | 'ai-with-examples';
    readonly generationOrigin?: 'authored' | 'live-model' | 'mock-model';
}
export interface LabReviewDetails { readonly intendedMeaning: string; readonly intendedPurpose: string;
    readonly behaviorNotes: string; readonly reviewedKnowledgeIds: readonly string[];
    readonly reviewedLeadIds: readonly string[]; readonly reviewedContext: readonly LabTurn[] | null;
    readonly experimentArm?: LabExample['experimentArm'];
    readonly generationOrigin?: LabExample['generationOrigin']; }

const profile = npcConversations.reception;
const templates = {
    introduction: { text: profile.topics.introduction.line.text, knowledgeIds: ['arthur-role'], leadIds: [] },
    observation: { text: profile.topics.account.line.text, knowledgeIds: ['midnight-account', 'desk-task-and-brief-look', 'visitor-pace-impression'], leadIds: ['midnight-account'] },
    pace: { text: profile.topics.account.contextualReplies!['visitor-pace'], knowledgeIds: ['visitor-pace-impression'], leadIds: [] },
    observationGap: { text: profile.topics.account.contextualReplies!['observation-gap'], knowledgeIds: ['desk-task-and-brief-look'], leadIds: [] },
    face: { text: profile.topics.account.contextualReplies!['person-identity'],
        knowledgeIds: ['visitor-face-unknown', 'visitor-identity-not-established'], leadIds: [] },
    departure: { text: profile.topics.account.contextualReplies!['event-next'],
        knowledgeIds: ['visitor-left-hotel', 'visitor-after-hotel-unknown'], leadIds: [] },
    checkout: { text: profile.topics.checkout.line.text,
        knowledgeIds: ['daniel-checkout-register', 'daniel-checkout-unwitnessed'], leadIds: [] },
    checkoutWitness: { text: profile.topics.checkout.contextualReplies!['checkout-witness'],
        knowledgeIds: ['daniel-checkout-unwitnessed', 'daniel-checkout-register'], leadIds: [] },
    checkoutTime: { text: profile.topics.checkout.contextualReplies!['checkout-when'],
        knowledgeIds: ['daniel-checkout-time-unrecorded'], leadIds: [] },
    checkoutDetail: { text: profile.topics['checkout-detail'].line.text,
        knowledgeIds: ['daniel-checkout-initials-blank'], leadIds: [] },
    checkoutHandler: { text: profile.topics['checkout-detail'].contextualReplies!['checkout-handler'],
        knowledgeIds: ['daniel-checkout-handler-unknown'], leadIds: [] },
    room: { text: profile.topics.room.line.text, knowledgeIds: ['room-access'], leadIds: ['room-access'] },
    occupant: { text: profile.topics.room.contextualReplies!['place-occupant'],
        knowledgeIds: ['daniel-room-407-register', 'room-access'], leadIds: ['room-access'] },
    origin: { text: profile.topics.account.contextualReplies!['sighting-where'],
        knowledgeIds: ['room-origin-unknown', 'room-access'], leadIds: [] },
    register: { text: profile.topics.register.line.text, knowledgeIds: ['register-location'], leadIds: [] },
    registerUnknown: { text: '“I cannot confirm that from what I know.”',
        knowledgeIds: ['register-access-unresolved'], leadIds: [] },
    daniel: { text: profile.topics.account.contextualReplies!['person-acquaintance'],
        knowledgeIds: ['daniel-name-on-register', 'daniel-room-407-register'], leadIds: [] },
    accusation: { text: profile.accusationReply, knowledgeIds: [], leadIds: [] },
    weather: { text: profile.smallTalk, knowledgeIds: [], leadIds: [] },
    pleasantry: { text: profile.fallbacks!.pleasantry[0], knowledgeIds: [], leadIds: [] },
    clarification: { text: '“I am not sure what you mean. Could you ask me more plainly?”', knowledgeIds: [], leadIds: [] },
} as const;
export type LabResponseId = keyof typeof templates;
export const labResponseIds = Object.keys(templates) as LabResponseId[];
const normalized = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const previous = (turns: readonly LabTurn[]) => [...turns].reverse().find(turn =>
    /\b(?:someone|person|visitor|daniel|407|room|last night|midnight)\b/i.test(turn.player + ' ' + turn.arthur));

export function offlineArthurLabPlan(question: string, context: readonly LabTurn[]): LabPlan {
    const text = normalized(question);
    const prior = previous(context);
    const last = context[context.length - 1];
    const checkoutContext = !!last && /\b(?:daniel|checkout|checked out|checkout entry|processing clerk|initials)\b/i.test(last.arthur);
    const visitorContext = !!last && /\b(?:someone|person|visitor|stairway)\b/i.test(last.arthur);
    let responseId: LabResponseId = 'clarification';
    if (/\b(?:who are you|what(?:'s| is) your name|introduce yourself)\b/.test(text)) responseId = 'introduction';
    else if (/\b(?:hiding something|you(?:'re| are) lying|i accuse you)\b/.test(text)) responseId = 'accusation';
    else if (/^(?:do you know )?who (?:processed|handled) it\??$/.test(text) && checkoutContext) responseId = 'checkoutHandler';
    else if (/\bwho (?:processed|handled) (?:the |daniel(?: mercer)?(?:'s)? )?checkout\b/.test(text)) responseId = 'checkoutHandler';
    else if (/\bdid you (?:personally )?see (?:daniel(?: mercer)?|him) (?:leave|depart)\b/.test(text)
        && (/\bdaniel\b/.test(text) || checkoutContext)) responseId = 'checkoutWitness';
    else if (/^you (?:mentioned|said you saw) someone (?:coming down|come down|emerging from) the (?:stairs|stairway)(?:\. (?:tell me about that|what did you see))?\.?$/.test(text)) responseId = 'observation';
    else if (/\b(?:processing clerk|initials|anything unusual|anything odd|anything irregular|what was missing|missing from the record)\b/.test(text)
        && /\b(?:checkout|check out|record|entry|daniel|his)\b/.test(text)) responseId = 'checkoutDetail';
    else if (/\b(?:what time|which time|when)\b/.test(text)
        && /\b(?:checkout|checked out|check out)\b/.test(text)
        && (/\b(?:daniel|mercer|register|entry)\b/.test(text) || checkoutContext)) responseId = 'checkoutTime';
    else if (/\b(?:register|registered|registration)\b/.test(text) && !/\bcheckout\b/.test(text)) responseId =
        /\b(?:daniel|mercer|check|look|can you|could you|was he|whether)\b/.test(text) ? 'registerUnknown' : 'register';
    else if (/\b(?:407|room)\b/.test(text) && /\b(?:visitor|person|someone|they|he|she)\b/.test(text)
        && /\b(?:come|came|from|emerg|left)\b/.test(text)) responseId = 'origin';
    else if (/\b(?:407|room)\b/.test(text) && /\b(?:who|stay|staying|stayed|occup|occupied|guest)\b/.test(text)) responseId = 'occupant';
    else if (/\b(?:which room|what room|where.*(?:from|come from))\b/.test(text) && prior) responseId = 'origin';
    else if (/\b(?:407|fourth floor|stairs|where should i start|where do i look)\b/.test(text)) responseId = 'room';
    else if (/\b(?:check\s*out|checked out|checkout|leave|left)\b/.test(text) && /\b(?:daniel|mercer)\b/.test(text)) responseId = 'checkout';
    else if (/\b(?:leave|left|depart|went afterward|go afterward)\b/.test(text)
        && /\b(?:hotel|person|visitor|someone|anyone|daniel|mercer|they|he)\b/.test(text)) responseId = 'departure';
    else if (/\b(?:could.*(?:be|been)|was.*(?:daniel|mercer)|recogniz|face|identity|who was (?:it|that|he|she|the person))\b/.test(text)
        && /\b(?:daniel|mercer|person|visitor|someone|them|they|face|he|she|it)\b/.test(text)) responseId = 'face';
    else if (/\b(?:daniel|mercer)\b/.test(text)) responseId = 'daniel';
    else if (/\b(?:why (?:didn't|did not) you get a better look|why didn't you see (?:their|his|her) face)\b/.test(text) && visitorContext) responseId = 'observationGap';
    else if (/\b(?:seem|appear|look)\b.{0,20}\b(?:nervous|hurried|quickly|in a hurry)\b/.test(text) && prior) responseId = 'pace';
    else if (/\b(?:strange|unusual|last night|midnight|notice.*anyone|saw.*anyone|see.*anyone|coming downstairs|came downstairs)\b/.test(text)
        || /\bwhat (?:exactly )?did you see\b/.test(text) && prior) responseId = 'observation';
    else if (/\bwhat makes you think that\b/.test(text) && prior) responseId =
        /\b(?:someone|person|visitor)\b/i.test(prior.arthur) ? 'observation' : 'clarification';
    else if (/\b(?:weather|rain)\b/.test(text)) responseId = 'weather';
    else if (/^(?:hello|hi|good (?:morning|evening|day)|how are you)/.test(text)) responseId = 'pleasantry';
    const selected = templates[responseId];
    const alreadyDiscussed = selected.leadIds.length > 0 && context.some(turn => turn.arthur === selected.text);
    return { responseId, knowledgeIds: [...selected.knowledgeIds],
        leadIds: alreadyDiscussed ? [] : [...selected.leadIds] };
}

// This validator can prove only that the displayed response is a local authored
// template. A provider-written draft is never elevated by its own knowledge IDs.
export function authorizeLabPlan(raw: unknown): { plan: LabPlan | null; reason: string } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { plan: null, reason: 'Malformed plan.' };
    const value = raw as Record<string, unknown>;
    const key = value.responseId;
    if (typeof key !== 'string' || !(key in templates)) return { plan: null, reason: 'Unknown response.' };
    const template = templates[key as LabResponseId];
    if (!Array.isArray(value.knowledgeIds) || !Array.isArray(value.leadIds)
        || value.knowledgeIds.length > 8 || value.leadIds.length > 2
        || !value.knowledgeIds.every(id => typeof id === 'string' && !!arthurLabKnowledgeById(id))
        || !value.leadIds.every(id => typeof id === 'string' && !!arthurLabKnowledgeById(id))) {
        return { plan: null, reason: 'Invalid knowledge references.' };
    }
    if (JSON.stringify(value.knowledgeIds) !== JSON.stringify(template.knowledgeIds)
        || value.leadIds.some(id => !template.leadIds.includes(id as never))) {
        return { plan: null, reason: 'Disclosure references do not match the authored reply.' };
    }
    const draft = typeof value.draft === 'string' && value.draft.length <= 500 ? value.draft : undefined;
    return { plan: { responseId: key, knowledgeIds: [...template.knowledgeIds],
        leadIds: [...value.leadIds] as string[], draft }, reason: 'Authorized local response template.' };
}

export function arthurLabReply(question: string, context: readonly LabTurn[], raw?: unknown,
    mode: LabMode = 'offline'): LabReply {
    const fallback = offlineArthurLabPlan(question, context);
    const checked = raw === undefined ? authorizeLabPlan(fallback) : authorizeLabPlan(raw);
    // A model cannot choose a factual route merely by naming a real knowledge
    // ID. The independent local question/context planner must support it too.
    const supported = checked.plan?.responseId === fallback.responseId;
    const plan = supported ? checked.plan! : fallback;
    const selected = templates[plan.responseId as LabResponseId];
    return { response: selected.text, plan, validation: supported ? 'authorized-template' : 'rejected-plan',
        reason: supported ? checked.reason : 'The proposal does not match the independently supported question.',
        unverifiedDraft: typeof (raw as { draft?: unknown } | null)?.draft === 'string'
            ? (raw as { draft: string }).draft.slice(0, 500) : null, mode };
}

export function reviewLabTurn(id: string, question: string, context: readonly LabTurn[], reply: LabReply,
    status: LabReviewStatus, finalResponse: string, reason: string, timestamp: string,
    review: LabReviewAxes, details?: LabReviewDetails): LabExample {
    if (!id || !question.trim() || !timestamp || finalResponse.length > 600
        || status === 'rewritten' && !finalResponse.trim()
        || status === 'rejected' && !reason.trim()
        || details?.reviewedKnowledgeIds.some(ref => !arthurLabKnowledgeById(ref))
        || details?.reviewedLeadIds.some(ref => !arthurLabKnowledgeById(ref))
        || !review || ![review.factual, review.conversational, review.useful]
            .every(value => ['pass', 'needs-work', 'uncertain'].includes(value))) {
        throw new TypeError('Complete the review before saving.');
    }
    return { id, npcId: 'receptionist', knowledgeVersion: ARTHUR_LAB_KNOWLEDGE_VERSION,
        question, context: context.map(turn => ({ ...turn })), response: reply.response,
        finalResponse: status === 'rejected' ? null : status === 'rewritten' ? finalResponse.trim() : reply.response,
        status, reason: reason.trim(), knowledgeIds: [...reply.plan.knowledgeIds], leadIds: [...reply.plan.leadIds],
        validation: reply.validation, mode: reply.mode, timestamp, unverifiedDraft: reply.unverifiedDraft,
        review: { ...review }, intendedMeaning: details?.intendedMeaning.trim() ?? '',
        intendedPurpose: details?.intendedPurpose ?? '', behaviorNotes: details?.behaviorNotes.trim() ?? '',
        // A rewrite starts with no inherited factual references. The reviewer
        // must explicitly assign references to the corrected example.
        reviewedKnowledgeIds: status === 'rewritten' || reply.validation === 'unverified-model-draft'
            ? [...(details?.reviewedKnowledgeIds ?? [])]
            : [...reply.plan.knowledgeIds],
        reviewedLeadIds: status === 'rewritten' || reply.validation === 'unverified-model-draft'
            ? [...(details?.reviewedLeadIds ?? [])]
            : [...reply.plan.leadIds],
        reviewedContext: details?.reviewedContext ? details.reviewedContext.map(turn => ({ ...turn })) : null,
        experimentArm: details?.experimentArm ?? 'authored',
        generationOrigin: details?.generationOrigin ?? 'authored' };
}

export function parseLabExamples(raw: string | null): LabExample[] {
    if (!raw) return [];
    try {
        const document: unknown = JSON.parse(raw);
        const value = Array.isArray(document) ? document
            : document && typeof document === 'object' && (document as { format?: unknown }).format === 'dead-end-npc-lab-v1'
                ? (document as { examples?: unknown }).examples : null;
        if (!Array.isArray(value) || value.length > 2000) return [];
        const validTurns = (turns: unknown): turns is LabTurn[] => Array.isArray(turns) && turns.length <= 6
            && turns.every(turn => turn && typeof turn === 'object'
                && typeof turn.player === 'string' && turn.player.length <= NPC_LAB_MAX_QUESTION
                && typeof turn.arthur === 'string' && turn.arthur.length <= 600);
        const validIds = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length <= 8
            && ids.every(id => typeof id === 'string' && id.length <= 80);
        return value.filter(item => item && typeof item === 'object' && typeof item.id === 'string'
            && item.id.length <= 100
            && item.npcId === 'receptionist'
            && [ARTHUR_LAB_KNOWLEDGE_VERSION, 'arthur-authored-2'].includes(item.knowledgeVersion)
            && typeof item.question === 'string' && item.question.length <= NPC_LAB_MAX_QUESTION
            && typeof item.response === 'string' && item.response.length <= 600
            && ['approved', 'rejected', 'rewritten'].includes(item.status)
            && (item.status === 'rejected' ? item.finalResponse === null
                : typeof item.finalResponse === 'string' && item.finalResponse.length <= 600)
            && item.review && ['factual', 'conversational', 'useful'].every(key =>
                ['pass', 'needs-work', 'uncertain'].includes(item.review[key]))
            && validTurns(item.context) && validIds(item.knowledgeIds) && validIds(item.leadIds)
            && (item.reviewedKnowledgeIds === undefined || validIds(item.reviewedKnowledgeIds))
            && (item.reviewedLeadIds === undefined || validIds(item.reviewedLeadIds))
            && (item.reviewedContext === undefined || item.reviewedContext === null
                || validTurns(item.reviewedContext))
            && typeof item.timestamp === 'string') as LabExample[];
    } catch { return []; }
}

export function mergeLabExamples(existing: readonly LabExample[], imported: readonly LabExample[]): LabExample[] {
    const merged = new Map(existing.map(item => [item.id, item]));
    for (const example of imported) if (!merged.has(example.id)) merged.set(example.id, example);
    return [...merged.values()];
}

export function labDataset(examples: readonly LabExample[]): string {
    return JSON.stringify({ format: 'dead-end-npc-lab-v1', npcId: 'receptionist',
        knowledgeVersion: ARTHUR_LAB_KNOWLEDGE_VERSION, examples }, null, 2) + '\n';
}
