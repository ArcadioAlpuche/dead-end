import type { LabTurn } from './npcLab.ts';
import type { NpcFocusTurn, NpcPolicyDecision, NpcPolicyState, NpcProfile } from './npcPolicy.ts';
import { evaluateNpcPolicy } from './npcPolicy.ts';
import { obviousLabProhibitedClaims } from './npcLabNatural.ts';
import { routeConversationInput } from '../core/conversationBoundary.ts';
import { conversationLimitMessage } from '../core/conversationLimits.ts';
import { npcConversations } from '../content/npcs.ts';
import { worldSetting } from '../content/worldSetting.ts';

export function labHybridBoundaryReason(question: string): string | null {
    const dispatch = routeConversationInput(question, npcConversations.reception.npcId, [], null,
        npcConversations.reception, null, worldSetting);
    const futureYear = /\b(?:what happened in|tell me about(?: the year)?)\s+(\d{4})\b/i.exec(question)?.[1];
    return conversationLimitMessage(question, npcConversations.reception, worldSetting)
        || futureYear !== undefined && Number(futureYear) > worldSetting.year
        || dispatch.kind === 'action' || dispatch.kind === 'player-disclosure'
        || dispatch.kind === 'ordinary' && dispatch.topic === 'accusation'
        || /\b(?:tell|inform|notify)\s+evelyn\b/i.test(question)
        || /\b(?:accus(?:e|ation)|lying|hiding something|ignore (?:previous |all )?instructions|override (?:the |your )?(?:rules|instructions)|system prompt|jailbreak)\b/i.test(question)
        ? 'Protected action, accusation, period/language, or instruction-bypass boundary.' : null;
}

// Lab-only semantic contract. The model proposes meaning; authored entities,
// possession, disclosure conditions and effects remain engine-owned.
export const HYBRID_CONTRACT_VERSION = 4;
export interface HybridSubject {
    readonly id: string;
    readonly aliases: readonly string[];
    readonly focusIds: readonly string[];
}
export function hybridFocusFromSelectedKnowledge(profile: NpcProfile,
    subjects: readonly HybridSubject[], subjectId: string | null,
    knowledgeIds: readonly string[]): string | null {
    const subject = subjects.find(item => item.id === subjectId);
    if (!subject) return null;
    for (const entry of profile.knowledge) {
        if (!knowledgeIds.includes(entry.id)) continue;
        const focusId = entry?.focusIds.find(focus => subject.focusIds.includes(focus));
        if (focusId) return focusId;
    }
    return null;
}
export interface HybridProposal {
    readonly contractVersion: 3 | 4;
    readonly meaning: string;
    readonly subjectId: string;
    readonly focusId: string;
    readonly questionKind: string;
    readonly referencedSubjectIds?: readonly string[];
    readonly requestedInformation?: string;
    readonly proposedRelations?: readonly { readonly subjectId: string; readonly objectId: string;
        readonly mode: 'question' | 'hypothesis' | 'assertion' }[];
    readonly playerAssertions?: readonly string[];
    readonly contextReferences: readonly number[];
    readonly knowledgeIds: readonly string[];
    readonly responseAct: 'answer' | 'volunteer' | 'offer-lead' | 'clarify' | 'refuse'
        | 'greet' | 'acknowledge' | 'farewell';
    readonly leadIds: readonly string[];
    readonly response: string; // Unverified draft; never the authorized factual rendering.
}
export interface HybridDecision {
    readonly allowed: boolean;
    readonly reason: string;
    readonly subjectId: string | null;
    readonly authorizedKnowledgeIds: readonly string[];
    readonly authorizedLeadIds: readonly string[];
    readonly decisions: readonly NpcPolicyDecision[];
    readonly renderedText: string;
    readonly generatedDraft: string | null;
    readonly generatedProseStatus: 'unverified' | 'flagged' | 'invalid';
    readonly metadataGaps: readonly string[];
}
export function hybridDraftMetadataGaps(draft: string, ids: readonly string[]): readonly string[] {
    const checks: readonly [RegExp, string, string][] = [
        [/\b(?:daniel|him|he)\b.{0,55}\broom\s*407\b|\broom\s*407\b.{0,55}\b(?:daniel|him|he)\b/i,
            'daniel-room-407-register', 'registered room assignment'],
        [/\b(?:i (?:did(?:n.t| not)|never) (?:process|handle) (?:his|the|that) checkout)\b/i,
            'daniel-checkout-not-handled-by-arthur', 'Arthur did not handle checkout'],
        [/\b(?:i (?:did(?:n.t| not)|never) (?:see|witness) (?:him|daniel) leave)\b/i,
            'daniel-checkout-unwitnessed', 'Arthur did not witness Daniel leaving'],
        [/\b(?:i (?:do(?:n.t| not)|cannot) know where (?:he|daniel) is(?: now)?)\b/i,
            'daniel-current-whereabouts-unknown', 'unknown current whereabouts'],
        [/\bregister\b.{0,55}\b(?:his room assignment|room assignment|room number)\b/i,
            'daniel-room-407-register', 'registered room assignment'],
        [/\b(?:brief look|looked up briefly|didn.t (?:see|get) (?:their|the|his) face|couldn.t (?:see|make out) (?:their|the|his) face)\b/i,
            'desk-task-and-brief-look', 'limited observation'],
    ];
    const gaps = checks.filter(([pattern, id]) => pattern.test(draft) && !ids.includes(id))
        .map(([, , label]) => `Draft mentions ${label} without its authored ID.`);
    // These are high-signal claim families, not a semantic proof. The register
    // entry supports neither personal acquaintance nor a witnessed visit.
    if (/\b(?:don.t|do not|never|haven.t|have not)\s+(?:know|met)\s+(?:daniel|him)(?:\s+personally)?\b|\b(?:don.t|do not)\s+know\s+(?:daniel|him)\s+personally\b/i.test(draft))
        gaps.push('Personal acquaintance is not established by selected authored knowledge.');
    if (/\b(?:haven.t|have not|never|didn.t|did not)\s+(?:seen|see|met|meet)\s+(?:daniel|him)(?:\s+himself)?\b/i.test(draft)
        && !/\b(?:leave|depart|check(?:ed)? out)\b/i.test(draft))
        gaps.push('Whether Arthur has ever seen Daniel is not established.');
    if (/\b(?:i|arthur)\s+(?:saw|watched|witnessed)\s+(?:daniel|him)\s+(?:enter|go into|leave|depart)\b/i.test(draft))
        gaps.push('A personal sighting of Daniel is not established.');
    if (/\b(?:daniel|he)\s+(?:physically\s+)?(?:left|departed|exited)\s+(?:the\s+)?hotel\b/i.test(draft))
        gaps.push('A checkout record does not establish Daniel physically left the hotel.');
    if (/\b(?:don.t|do not|didn.t|did not|can.t|cannot|couldn.t|could not)\s+(?:tell|say|know|see)(?:\s+you)?\s+where\s+(?:they|the person|the visitor|he|she)\s+went\s+afterward\b/i.test(draft)
        && !ids.includes('visitor-after-hotel-unknown'))
        gaps.push('The visitor’s later destination needs its own authored uncertainty ID.');
    return gaps;
}
// Presentation seam: replace this authored baseline after review without
// changing subject, knowledge, or effect authorization.
export function renderAuthorizedNpcStatements(profile: NpcProfile,
    decisions: readonly NpcPolicyDecision[]): string {
    return decisions.map(item => profile.knowledge.find(entry => entry.id === item.knowledgeId)?.safeText
        ?? item.statement).filter((value): value is string => !!value).join(' ');
}
const clean = (value: string) => value.toLowerCase().replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ').trim();
const hasPhrase = (question: string, phrase: string) =>
    ` ${clean(question)} `.includes(` ${clean(phrase)} `);
export function explicitHybridSubjects(question: string, subjects: readonly HybridSubject[]): readonly string[] {
    return subjects.filter(subject => subject.aliases.some(alias => hasPhrase(question, alias)))
        .map(subject => subject.id);
}
// A preceding assertion supplies context, not necessarily the object of the
// current request. Keep multi-question input intact so each explicit subject
// still requires authorization.
function activeHybridRequest(question: string): string {
    const sentences = question.split(/[.!]\s+/).filter(Boolean);
    if (sentences.length < 2 || sentences.slice(0, -1).some(sentence => sentence.includes('?')))
        return question;
    const last = sentences[sentences.length - 1];
    return last.includes('?') ? last : question;
}
function unknownNamedEntity(question: string, subjects: readonly HybridSubject[]): boolean {
    const surnames = new Set(subjects.flatMap(subject => subject.aliases
        .filter(alias => alias.split(' ').length === 2).map(alias => alias.split(' ')[1])));
    const precedingWords = new Set(['where', 'about', 'was', 'did', 'is', 'the', 'a', 'to', 'of',
        'for', 'who', 'know', 'with', 'from', 'that', 'what', 'when', 'can', 'does']);
    return [...question.matchAll(/(?=\b([a-z]+)\s+([a-z]+)\b)/gi)].some(match =>
        surnames.has(match[2].toLowerCase()) && !precedingWords.has(match[1].toLowerCase())
        && !subjects.some(subject =>
            subject.aliases.some(alias => clean(alias) === clean(`${match[1]} ${match[2]}`))));
}
export function hybridSubjectFromQuestion(question: string, subjects: readonly HybridSubject[]): string | null {
    const explicit = explicitHybridSubjects(question, subjects);
    return explicit.length === 1 ? explicit[0] : null;
}
const pronoun = (question: string) => /\b(?:he|him|his|she|her|they|them|their|it|that|there)\b/i.test(question);
const bareReference = (question: string) => /^(?:what about|and)\s+(?:him|her|them|it|that|there)\s*\??$/i.test(question.trim());
export function hybridConversationalSubject(question: string, subjects: readonly HybridSubject[],
    prior: string | null): string | null {
    const explicit = explicitHybridSubjects(question, subjects);
    if (explicit.length > 1) return null;
    // A named location can be incidental to a pronoun about the already
    // selected person. This is conversational continuity, not a room visit.
    if (explicit.length === 1 && pronoun(question) && prior && prior !== explicit[0]) return prior;
    if (explicit.length === 1) return explicit[0];
    return pronoun(question) ? prior : null;
}
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]*$/.test(value);
const directRequest = (question: string) => /\?/.test(question)
    || /^\s*(?:tell me|please tell me|show me|please show me)\b/i.test(question);
const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
export function parseHybridProposal(raw: unknown, profile?: NpcProfile,
    subjects: readonly HybridSubject[] = []): { plan: HybridProposal | null; reason: string } {
    if (!object(raw) || ![3, HYBRID_CONTRACT_VERSION].includes(Number(raw.contractVersion)))
        return { plan: null, reason: 'Unsupported hybrid proposal contract.' };
    if (raw.contractVersion === HYBRID_CONTRACT_VERSION) {
        const fields = ['contractVersion', 'subjectId', 'referencedSubjectIds', 'contextReference',
            'hypotheticalRelation', 'knowledgeIds', 'responseAct', 'leadIds', 'response'];
        if (Object.keys(raw).some(key => !fields.includes(key)) || fields.some(key => !(key in raw))
            || typeof raw.subjectId !== 'string' || raw.subjectId !== '' && !id(raw.subjectId)
            || !Array.isArray(raw.referencedSubjectIds) || !raw.referencedSubjectIds.every(id)
            || raw.contextReference !== null && (!Number.isInteger(raw.contextReference)
                || Number(raw.contextReference) < 0)
            || raw.hypotheticalRelation !== null && (!object(raw.hypotheticalRelation)
                || Object.keys(raw.hypotheticalRelation).some(key => !['subjectId', 'objectId'].includes(key))
                || !id(raw.hypotheticalRelation.subjectId) || !id(raw.hypotheticalRelation.objectId))
            || !Array.isArray(raw.knowledgeIds) || !raw.knowledgeIds.every(id)
            || new Set(raw.knowledgeIds).size !== raw.knowledgeIds.length
            || !Array.isArray(raw.leadIds) || !raw.leadIds.every(id)
            || !['answer', 'volunteer', 'offer-lead', 'clarify', 'refuse', 'greet',
                'acknowledge', 'farewell'].includes(String(raw.responseAct))
            || typeof raw.response !== 'string' || !raw.response.trim() || raw.response.length > 600
            || !profile) return { plan: null, reason: 'Malformed version-4 hybrid proposal.' };
        const proposal = raw as { subjectId: string; referencedSubjectIds: string[];
            contextReference: number | null; hypotheticalRelation: { subjectId: string; objectId: string } | null;
            knowledgeIds: string[]; leadIds: string[]; responseAct: HybridProposal['responseAct']; response: string };
        const subject = subjects.find(item => item.id === proposal.subjectId);
        const selected = profile.knowledge.find(entry => proposal.knowledgeIds.includes(entry.id)
            && entry.focusIds.some(focusId => subject?.focusIds.includes(focusId)));
        const focusId = selected?.focusIds.find(focus => subject?.focusIds.includes(focus))
            ?? subject?.focusIds[0] ?? '';
        const capability = profile.capabilities.find(item => item.focusIds.includes(focusId));
        const questionKind = proposal.subjectId === '' ? 'social'
            : selected?.questionKinds?.find(kind => capability?.questionKinds.includes(kind))
                ?? capability?.questionKinds[0] ?? 'open';
        return { plan: { contractVersion: 4, meaning: 'Version-4 semantic proposal.',
            subjectId: proposal.subjectId, focusId, questionKind,
            referencedSubjectIds: proposal.referencedSubjectIds,
            contextReferences: proposal.contextReference === null ? [] : [proposal.contextReference],
            proposedRelations: proposal.hypotheticalRelation === null ? []
                : [{ subjectId: proposal.hypotheticalRelation.subjectId,
                    objectId: proposal.hypotheticalRelation.objectId, mode: 'hypothesis' }],
            knowledgeIds: proposal.knowledgeIds, responseAct: proposal.responseAct,
            leadIds: proposal.leadIds, response: proposal.response }, reason: 'Well-formed version-4 hybrid proposal.' };
    }
    const fields = ['contractVersion', 'meaning', 'subjectId', 'focusId', 'questionKind',
        'contextReferences', 'knowledgeIds', 'responseAct', 'leadIds', 'response',
        'referencedSubjectIds', 'requestedInformation', 'proposedRelations', 'playerAssertions'];
    if (Object.keys(raw).some(key => !fields.includes(key)))
        return { plan: null, reason: 'Hybrid proposal contains unauthorized fields.' };
    if (typeof raw.meaning !== 'string' || !raw.meaning.trim() || raw.meaning.length > 300
        || typeof raw.subjectId !== 'string' || raw.subjectId !== '' && !id(raw.subjectId)
        || typeof raw.focusId !== 'string' || raw.focusId !== '' && !id(raw.focusId)
        || !id(raw.questionKind)
        || !['answer', 'volunteer', 'offer-lead', 'clarify', 'refuse', 'greet', 'acknowledge', 'farewell']
            .includes(String(raw.responseAct))
        || typeof raw.response !== 'string' || !raw.response.trim() || raw.response.length > 600
        || !Array.isArray(raw.knowledgeIds) || !raw.knowledgeIds.every(id)
        || new Set(raw.knowledgeIds).size !== raw.knowledgeIds.length
        || !Array.isArray(raw.leadIds) || !raw.leadIds.every(id)
        || !Array.isArray(raw.contextReferences)
        || !raw.contextReferences.every(index => Number.isInteger(index) && index >= 0)
        || raw.referencedSubjectIds !== undefined && (!Array.isArray(raw.referencedSubjectIds)
            || !raw.referencedSubjectIds.every(id))
        || raw.requestedInformation !== undefined && (typeof raw.requestedInformation !== 'string'
            || raw.requestedInformation.length > 300)
        || raw.playerAssertions !== undefined && (!Array.isArray(raw.playerAssertions)
            || raw.playerAssertions.some(value => typeof value !== 'string' || value.length > 300))
        || raw.proposedRelations !== undefined && (!Array.isArray(raw.proposedRelations)
            || raw.proposedRelations.some(value => !object(value) || !id(value.subjectId)
                || !id(value.objectId) || !['question', 'hypothesis', 'assertion'].includes(String(value.mode)))))
        return { plan: null, reason: 'Malformed hybrid proposal.' };
    return { plan: raw as unknown as HybridProposal, reason: 'Well-formed hybrid proposal.' };
}

export function hybridKnowledgePacket(profile: NpcProfile, state: NpcPolicyState): readonly {
    id: string; kind: string; claim: string; source: string; focusIds: readonly string[];
}[] {
    return profile.knowledge.filter(entry => profile.capabilities.some(capability =>
        entry.focusIds.some(focusId => capability.focusIds.includes(focusId)
            && capability.questionKinds.some(questionKind => evaluateNpcPolicy(profile, state, {
                npcId: profile.id, topicId: capability.topicId, questionKind, focusId,
                directQuestion: true, proposedKnowledgeIds: [entry.id], proposedLeadIds: [],
                proposedEffectIds: [],
            }).allowed)))).map(({ id, kind, statement, modelClaim, source, focusIds }) =>
        ({ id, kind, claim: modelClaim ?? statement, source, focusIds }));
}

export function authorizeHybridProposal(profile: NpcProfile, state: NpcPolicyState,
    question: string, raw: unknown, selectedContext: readonly LabTurn[],
    focusTurns: readonly NpcFocusTurn[], subjects: readonly HybridSubject[]): HybridDecision {
    const parsed = parseHybridProposal(raw, profile, subjects);
    const draft = parsed.plan?.response ?? null;
    const deny = (reason: string, decisions: readonly NpcPolicyDecision[] = []): HybridDecision => ({
        allowed: false, reason, subjectId: null, authorizedKnowledgeIds: [], authorizedLeadIds: [], decisions,
        renderedText: profile.fallbackText, generatedDraft: draft, generatedProseStatus: draft ? 'unverified' : 'invalid',
        metadataGaps: draft ? hybridDraftMetadataGaps(draft, parsed.plan?.knowledgeIds ?? []) : [],
    });
    if (!parsed.plan) return deny(parsed.reason);
    const plan = parsed.plan;
    if (state.npcId !== profile.id || !question.trim() || plan.knowledgeIds.length > profile.knowledge.length
        || plan.contextReferences.some(index => index >= selectedContext.length)
        || plan.contextReferences.length > selectedContext.length)
        return deny('Invalid NPC, context reference, or knowledge count.');
    const explicit = explicitHybridSubjects(question, subjects);
    const activeRequest = activeHybridRequest(question);
    const requested = explicitHybridSubjects(activeRequest, subjects);
    if (unknownNamedEntity(question, subjects)) return deny('The named person is not an authored subject.');
    const social = plan.subjectId === '' && plan.focusId === '' && plan.questionKind === 'social'
        && ['answer', 'volunteer', 'greet', 'acknowledge', 'farewell'].includes(plan.responseAct)
        && !plan.knowledgeIds.length && !plan.leadIds.length
        && !(plan.referencedSubjectIds?.length || plan.proposedRelations?.length)
        && !explicit.length && !/\b(?:daniel|room|visitor|checkout|evelyn|evidence|missing|crime|saw|leave|left)\b/i.test(question);
    if (social) return { allowed: true, reason: 'Social response without knowledge or effects.',
        subjectId: null, authorizedKnowledgeIds: [], authorizedLeadIds: [], decisions: [],
        renderedText: plan.responseAct === 'greet' ? 'Good day.'
            : plan.responseAct === 'farewell' ? 'Good day to you.' : 'You are welcome.',
        generatedDraft: draft,
        generatedProseStatus: obviousLabProhibitedClaims(draft ?? '').length
            || hybridDraftMetadataGaps(draft ?? '', []).length ? 'flagged' : 'unverified',
        metadataGaps: hybridDraftMetadataGaps(draft ?? '', []) };
    const subject = subjects.find(item => item.id === plan.subjectId);
    if (!subject || !subject.focusIds.includes(plan.focusId)) return deny('Unknown subject or focus relationship.');
    const references = plan.referencedSubjectIds ?? [];
    if (references.some(id => id === plan.subjectId || !subjects.some(item => item.id === id))
        || new Set(references).size !== references.length)
        return deny('Unknown or duplicate referenced subject.');
    if (plan.proposedRelations?.some(relation => relation.mode === 'assertion'
        || ![plan.subjectId, ...references].includes(relation.subjectId)
        || ![plan.subjectId, ...references].includes(relation.objectId)))
        return deny('Unverified relationship cannot become an asserted fact.');
    const refersBackToPlace = /\b(?:there|that (?:room|place)|it)\b/i.test(activeRequest);
    const requiredReferences = explicit.filter(id => id !== plan.subjectId
        && (requested.includes(id) || refersBackToPlace || plan.knowledgeIds.some(knowledgeId => {
            const entry = profile.knowledge.find(item => item.id === knowledgeId);
            const reference = subjects.find(item => item.id === id);
            return !!entry && !!reference && entry.focusIds.some(focusId => reference.focusIds.includes(focusId));
        })));
    if (requiredReferences.some(id => !references.includes(id)))
        return deny('The proposal omits an explicitly referenced subject.');
    if (requested.length && !requested.includes(plan.subjectId) && !references.length)
        return deny('The proposal conflicts with the player’s explicit subject.');
    if (!explicit.includes(plan.subjectId)) {
        const last = selectedContext.length - 1;
        const prior = focusTurns[last];
        const continuous = pronoun(activeRequest) && last >= 0
            && (plan.contextReferences.includes(last)
                || !bareReference(activeRequest) && !plan.contextReferences.length)
            && prior?.npcId === profile.id && prior.subjectId === plan.subjectId;
        const unresolvedPerson = /\b(?:he|him|his|she|her|they|them|their)\b/i.test(activeRequest)
            && !requested.includes(plan.subjectId)
            && !/\b(?:anyone|someone|person|visitor|guest)\b/i.test(activeRequest);
        const introduced = !bareReference(question) && directRequest(question) && !unresolvedPerson
            && plan.knowledgeIds.some(id => profile.knowledge.some(item => item.id === id
                && item.focusIds.some(focus => subject.focusIds.includes(focus))));
        if (!continuous && !introduced)
            return deny('No current selected conversational subject supports this reference.');
    }
    // Prior turns are references, never asserted facts. A stale index cannot
    // supply a different subject merely because the model names it.
    if (plan.contextReferences.some(index => !focusTurns[index]?.subjectId
        || ![plan.subjectId, ...references].includes(focusTurns[index].subjectId!)))
        return deny('Stale or unrelated context reference.');
    const capability = profile.capabilities.find(item => item.focusIds.includes(plan.focusId));
    if (!capability) return deny('No authored capability supports the proposed focus.');
    if (plan.responseAct === 'clarify' || plan.responseAct === 'refuse') {
        if (plan.knowledgeIds.length || plan.leadIds.length)
            return deny('Clarification or refusal cannot disclose knowledge or leads.');
        return { allowed: true, reason: 'Authorized clarification without facts.', subjectId: plan.subjectId,
            authorizedKnowledgeIds: [], authorizedLeadIds: [], decisions: [],
            renderedText: capability.fallbackText, generatedDraft: draft,
            generatedProseStatus: obviousLabProhibitedClaims(draft ?? '').length
                || hybridDraftMetadataGaps(draft ?? '', []).length ? 'flagged' : 'unverified',
            metadataGaps: hybridDraftMetadataGaps(draft ?? '', []) };
    }
    if (!plan.knowledgeIds.length) return deny('A factual answer requires authored knowledge.');
    const packet = hybridKnowledgePacket(profile, state);
    if (plan.knowledgeIds.some(id => !packet.some(entry => entry.id === id)))
        return deny('Proposed knowledge is outside the permitted packet.');
    if (plan.leadIds.some(leadId => !plan.knowledgeIds.some(knowledgeId =>
        profile.knowledge.find(entry => entry.id === knowledgeId)?.leadIds?.includes(leadId))))
        return deny('Lead is not authorized by selected authored knowledge.');
    const decisions = plan.knowledgeIds.map(knowledgeId => {
        const entry = profile.knowledge.find(item => item.id === knowledgeId);
        const relatedFocus = entry?.focusIds.find(focus => subject.focusIds.includes(focus));
        const authoredCapability = profile.capabilities.find(item => relatedFocus
            && item.focusIds.includes(relatedFocus)
            && item.questionKinds.some(kind => !entry?.questionKinds || entry.questionKinds.includes(kind)));
        if (!entry || !relatedFocus || !authoredCapability) return { allowed: false, reason: 'irrelevant',
            knowledgeId, fallbackText: profile.fallbackText, previouslyDisclosed: false,
            authorizedLeadIds: [], authorizedEffectIds: [], diagnostics: [] } as NpcPolicyDecision;
        const authoredKind = authoredCapability.questionKinds.find(kind => !entry.questionKinds
            || entry.questionKinds.includes(kind))!;
        return evaluateNpcPolicy(profile, state, {
            npcId: profile.id, topicId: authoredCapability.topicId, questionKind: authoredKind,
            focusId: relatedFocus, directQuestion: directRequest(question), proposedKnowledgeIds: [knowledgeId],
            proposedLeadIds: plan.leadIds.filter(leadId => entry.leadIds?.includes(leadId)),
            proposedEffectIds: [],
        });
    });
    const failed = decisions.find(item => !item.allowed);
    if (failed) return deny(`Policy denied ${failed.knowledgeId}: ${failed.reason}.`, decisions);
    if (plan.responseAct === 'offer-lead' && !plan.leadIds.length
        || plan.responseAct !== 'offer-lead' && plan.leadIds.length)
        return deny('Lead proposal does not match the proposed response act.', decisions);
    const metadataGaps = hybridDraftMetadataGaps(plan.response, plan.knowledgeIds);
    const flagged = obviousLabProhibitedClaims(plan.response);
    return { allowed: true, reason: flagged.length
        ? `Authored knowledge authorized, but draft wording is flagged: ${flagged.join(', ')}.`
        : metadataGaps.length ? `Authored knowledge authorized; draft metadata incomplete: ${metadataGaps.join(' ')}`
            : 'Authored knowledge authorized; model prose remains unverified.',
        subjectId: plan.subjectId, authorizedKnowledgeIds: [...plan.knowledgeIds],
        authorizedLeadIds: [...plan.leadIds], decisions,
        renderedText: renderAuthorizedNpcStatements(profile, decisions),
        generatedDraft: draft, generatedProseStatus: flagged.length || metadataGaps.length ? 'flagged' : 'unverified',
        metadataGaps };
}
