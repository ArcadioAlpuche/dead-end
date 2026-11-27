// Phase 8J foundation. Authored profiles and current game state are inputs;
// a model may propose IDs, but cannot supply conditions or authorize effects.
export type NpcKnowledgeKind = 'world-fact' | 'observation' | 'reported' | 'impression'
    | 'belief' | 'uncertainty' | 'unknown' | 'authored-lie';
export type NpcCondition =
    | { readonly kind: 'always' }
    | { readonly kind: 'direct-question' }
    | { readonly kind: 'evidence'; readonly id: string }
    | { readonly kind: 'prior-conversation'; readonly id: string }
    | { readonly kind: 'milestone'; readonly id: string }
    | { readonly kind: 'evidence-absent'; readonly id: string }
    | { readonly kind: 'never' };
export interface NpcKnowledge {
    readonly id: string;
    readonly kind: NpcKnowledgeKind;
    readonly statement: string; // Authored utterance, not a world-fact mutation.
    // Optional Lab presentation of one source-backed claim. The authored
    // statement remains unchanged for historical testimony and old modes.
    readonly modelClaim?: string;
    readonly safeText?: string;
    readonly source: string;
    readonly focusIds: readonly string[];
    readonly questionKinds?: readonly string[]; // Optional authored narrowing within a focus.
    readonly relevance: 'primary' | 'supporting';
    readonly disclosure: {
        readonly conditions: readonly NpcCondition[];
        readonly blocked: 'withhold' | 'refuse' | 'evade';
        readonly blockedText?: string; // Authored response; never model-generated.
        readonly requiresWillingness?: boolean;
    };
    readonly leadIds?: readonly string[];
    readonly effectIds?: readonly string[];
}
export interface NpcProfile {
    readonly id: string;
    readonly name: string;
    readonly role: string;
    readonly background: readonly string[];
    readonly relationships: readonly { readonly npcId: string; readonly description: string }[];
    readonly personality: {
        readonly temperament: string; readonly speakingStyle: string;
        readonly typicalLength: 'brief' | 'moderate'; readonly formality: 'casual' | 'professional';
        readonly cooperation: string; readonly attitude: string; readonly tendencies: readonly string[];
    };
    readonly motivation: {
        readonly objectives: readonly string[]; readonly concerns: readonly string[];
        readonly loyalties: readonly string[]; readonly conflicts: readonly string[];
    };
    readonly capabilities: readonly { readonly topicId: string; readonly questionKinds: readonly string[];
        readonly focusIds: readonly string[]; readonly fallbackText: string }[];
    readonly focusSignals?: readonly NpcFocusSignals[];
    // Authored semantic cues for bounded contextual questions. The shared
    // resolver knows no character vocabulary; a model label alone is never a cue.
    readonly intentSignals?: readonly NpcIntentSignal[];
    readonly intentFamilies?: readonly { readonly broad: string; readonly narrow: string }[];
    readonly fallbackText: string;
    readonly knowledge: readonly NpcKnowledge[];
}
export interface NpcIntentSignal {
    readonly questionKind: string;
    readonly focusIds: readonly string[];
    // Every group requires at least one matching term. Entries are concepts
    // and common inflections, not complete example questions.
    readonly groups: readonly (readonly string[])[];
}
export interface NpcFocusSignals {
    readonly focusId: string;
    readonly explicit: readonly string[];
    readonly contextual: readonly string[];
    readonly explicitGroups?: readonly (readonly string[])[];
}
export interface NpcFocusTurn {
    readonly npcId: string;
    readonly focusId: string | null;
    readonly authorized: boolean; // Set by deterministic game routing, never a model response.
    readonly subjectId?: string | null; // Selected conversational subject; never a verified story claim.
    // A subject identified from the player's question can carry conversation
    // focus after an untrusted reply. It is never a trusted disclosure.
    readonly subjectFocusId?: string | null;
    // A selected, authored clarification can preserve an earlier subject
    // without authorizing any knowledge or establishing a new subject.
    readonly continuity?: 'clarification';
}
export interface NpcFocusDecision {
    readonly status: 'recognized' | 'context-supported' | 'subject-supported' | 'ambiguous' | 'conflicting' | 'unresolved';
    readonly focusId: string | null;
    readonly reason: string;
}
const words = (value: string) => value.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
const mentions = (question: string, signal: string) => !!signal && ` ${words(question)} `.includes(` ${words(signal)} `);
// Grammatical links to an established event, person, or time. These establish
// a conversational referent only; capability and knowledge checks come later.
// Bare pronouns remain ambiguous and cannot be promoted by a model label.
const contextualReference = (question: string): boolean => {
    const text = words(question);
    return /\b(?:at (?:that|the) time|back then|that night|afterward|after that|the person|that person|the visitor|the entry|the register)\b/.test(text)
        || /\b(?:they|them|their|he|him|his|she|her|it|that)\b/.test(text)
        && /\b(?:see|saw|look|recognize|identify|notice|seem|appear|hurry|hurried|moving|go|went|come|came|leave|left|handle|handled|process|processed|initial|sign|room|face|coat|doing|do)\b/.test(text);
};
export function resolveNpcFocus(profile: NpcProfile, question: string,
    history: readonly NpcFocusTurn[], proposedFocusId?: string): NpcFocusDecision {
    const decision = (status: NpcFocusDecision['status'], focusId: string | null,
        reason: string): NpcFocusDecision => ({ status, focusId, reason });
    const signals = profile.focusSignals ?? [];
    const explicit = signals.filter(item => item.explicit.some(signal => mentions(question, signal))
        || !!item.explicitGroups?.length && item.explicitGroups.every(group => group.some(term => mentions(question, term))));
    if (explicit.length > 1) return decision('conflicting', null, 'The question spans multiple authored focuses.');
    if (explicit.length === 1) return proposedFocusId && proposedFocusId !== explicit[0].focusId
        ? decision('conflicting', null, 'Proposed focus contradicts explicit question content.')
        : decision('recognized', explicit[0].focusId, 'Explicit authored focus cue.');
    // Only explicitly selected clarifications may be skipped. An unselected,
    // stale, rejected, or unrelated turn cuts the chain; earlier focus cannot
    // be recovered merely by searching for a convenient old subject.
    let latest: NpcFocusTurn | undefined;
    let clarifications = 0;
    for (let index = history.length - 1; index >= 0; index -= 1) {
        const turn = history[index];
        if (turn.npcId !== profile.id) break;
        if (turn.continuity === 'clarification' && !turn.authorized && !turn.focusId) {
            clarifications += 1;
            if (clarifications > 2) break;
            continue;
        }
        latest = turn;
        break;
    }
    if (latest?.authorized && latest.focusId) {
        const matching = signals.find(item => item.focusId === latest.focusId);
        if (matching?.contextual.some(signal => mentions(question, signal)) || contextualReference(question))
            return proposedFocusId && proposedFocusId !== latest.focusId
                ? decision('conflicting', null, 'Proposed focus contradicts independently established context.')
                : decision('context-supported', latest.focusId, 'Selected prior focus supports this contextual reference.');
    }
    if (latest?.subjectFocusId && contextualReference(question)) {
        return proposedFocusId && proposedFocusId !== latest.subjectFocusId
            ? decision('conflicting', null, 'Proposed focus contradicts the latest conversational subject.')
            : decision('subject-supported', latest.subjectFocusId,
                'The player’s prior question established the subject, without authorizing its claims.');
    }
    if (/\b(?:him|her|them|it|that|his|their|they|he|she)\b/.test(words(question)))
        return decision('ambiguous', null, 'No independently supported referent for the pronoun.');
    return decision('unresolved', null, 'No authored cue or current authorized context supports a focus.');
}
export function resolveNpcCapabilityIntent(profile: NpcProfile, question: string,
    focusId: string, proposedKind: string): { readonly authorizedKind: string | null; readonly reason: string } {
    const supported = profile.capabilities.some(item => item.focusIds.includes(focusId)
        && item.questionKinds.includes(proposedKind));
    if (!supported) return { authorizedKind: null, reason: 'No authored capability supports that question kind and focus.' };
    const matches = (profile.intentSignals ?? []).filter(item => item.focusIds.includes(focusId)
        && item.groups.length > 0 && item.groups.every(group => group.length > 0
            && group.some(term => mentions(question, term))));
    const kinds = [...new Set(matches.map(item => item.questionKind))];
    return kinds.length === 1 && kinds[0] === proposedKind
        ? { authorizedKind: proposedKind, reason: 'Authored semantic question cues independently support this intent.' }
        : { authorizedKind: null, reason: kinds.length > 1
            ? `Question matches conflicting authored intents: ${kinds.join(', ')}.`
            : kinds.length === 1 ? `Question supports ${kinds[0]}, not proposed ${proposedKind}.`
                : 'No authored semantic question cue supports this interpretation.' };
}
export function compatibleNpcIntent(profile: NpcProfile, independentlySupported: string,
    proposed: string): { readonly effectiveKind: string | null; readonly reason: string } {
    if (independentlySupported === proposed)
        return { effectiveKind: proposed, reason: 'Model intent matches an independently supported capability.' };
    const relation = profile.intentFamilies?.find(item => item.broad === independentlySupported
        && item.narrow === proposed || item.broad === proposed && item.narrow === independentlySupported);
    if (!relation) return { effectiveKind: null,
        reason: `Proposed ${proposed} conflicts with independently supported ${independentlySupported}.` };
    return { effectiveKind: relation.narrow,
        reason: `Compatible ${relation.broad}/${relation.narrow} intent family; policy checks the narrower capability.` };
}
export interface NpcPolicyState {
    readonly npcId: string;
    readonly possessedIds: readonly string[];
    readonly disclosedIds: readonly string[];
    readonly evidenceIds: readonly string[];
    readonly conversationIds: readonly string[];
    readonly milestoneIds: readonly string[];
    readonly willingIds: readonly string[];
}
export interface NpcPolicyRequest {
    readonly npcId: string;
    readonly topicId: string;
    readonly questionKind: string;
    readonly focusId: string; // Independently resolved by the game, not a model label alone.
    readonly directQuestion: boolean;
    readonly proposedKnowledgeIds: readonly string[];
    readonly proposedLeadIds: readonly string[];
    readonly proposedEffectIds: readonly string[];
}
export type NpcPolicyReason = 'authorized' | 'invalid-profile' | 'invalid-request' | 'unsupported-capability'
    | 'unknown-knowledge' | 'irrelevant' | 'not-possessed' | 'condition-unsatisfied'
    | 'unwilling' | 'refused' | 'evasive' | 'unauthorized-lead' | 'unauthorized-effect';
export interface NpcPolicyDecision {
    readonly allowed: boolean;
    readonly reason: NpcPolicyReason;
    readonly knowledgeId?: string;
    readonly statement?: string;
    readonly fallbackText: string;
    readonly previouslyDisclosed: boolean;
    readonly authorizedLeadIds: readonly string[];
    readonly authorizedEffectIds: readonly string[];
    readonly diagnostics: readonly string[];
}

const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]*$/.test(value);
const has = (ids: readonly string[], id: string) => ids.includes(id);
function conditionMet(condition: NpcCondition, state: NpcPolicyState, direct: boolean): boolean {
    switch (condition.kind) {
        case 'always': return true;
        case 'direct-question': return direct;
        case 'evidence': return validId(condition.id) && has(state.evidenceIds, condition.id);
        case 'prior-conversation': return validId(condition.id) && has(state.conversationIds, condition.id);
        case 'milestone': return validId(condition.id) && has(state.milestoneIds, condition.id);
        case 'evidence-absent': return validId(condition.id) && !has(state.evidenceIds, condition.id);
        case 'never': return false;
        default: return false;
    }
}
export function evaluateNpcPolicy(profile: NpcProfile, state: NpcPolicyState,
    request: NpcPolicyRequest): NpcPolicyDecision {
    const deny = (reason: NpcPolicyReason, knowledgeId?: string, statement?: string,
        diagnostics: string[] = []): NpcPolicyDecision => ({ allowed: false, reason, knowledgeId,
            statement, fallbackText: profile.fallbackText,
            previouslyDisclosed: !!knowledgeId && has(state.disclosedIds, knowledgeId),
            authorizedLeadIds: [], authorizedEffectIds: [], diagnostics });
    if (!validId(profile.id) || !profile.fallbackText
        || !Array.isArray(profile.knowledge) || !Array.isArray(profile.capabilities)
        || new Set(profile.knowledge.map(k => k.id)).size !== profile.knowledge.length
        || profile.knowledge.some(k => !validId(k.id) || !k.source || !k.statement
            || !['world-fact', 'observation', 'reported', 'impression', 'belief', 'uncertainty', 'unknown', 'authored-lie'].includes(k.kind)
            || !Array.isArray(k.focusIds) || !k.focusIds.every(validId)
            || (k.questionKinds !== undefined && (!Array.isArray(k.questionKinds)
                || !k.questionKinds.every(validId)))
            || !['primary', 'supporting'].includes(k.relevance)
            || !Array.isArray(k.disclosure?.conditions)
            || !['withhold', 'refuse', 'evade'].includes(k.disclosure.blocked)
            || !k.disclosure.conditions.every((c: NpcCondition) => c && ['always', 'direct-question', 'evidence',
                'prior-conversation', 'milestone', 'evidence-absent', 'never'].includes(c.kind)
                && (!('id' in c) || validId(c.id)))
            || (k.leadIds ?? []).some((id: string) => !validId(id)) || (k.effectIds ?? []).some((id: string) => !validId(id)))
        || profile.capabilities.some((c: NpcProfile['capabilities'][number]) => !validId(c.topicId) || !c.questionKinds.every(validId)
            || !c.focusIds.every(validId) || !c.fallbackText))
        return deny('invalid-profile');
    if (request.npcId !== profile.id || state.npcId !== profile.id || !validId(request.focusId)
        || !validId(request.topicId) || !validId(request.questionKind)
        || request.proposedKnowledgeIds.length !== 1 || !request.proposedKnowledgeIds.every(validId)
        || !request.proposedLeadIds.every(validId) || !request.proposedEffectIds.every(validId))
        return deny('invalid-request');
    const capability = profile.capabilities.find(c => c.topicId === request.topicId
        && c.questionKinds.includes(request.questionKind) && c.focusIds.includes(request.focusId));
    if (!capability) return deny('unsupported-capability');
    const knowledgeId = request.proposedKnowledgeIds[0];
    const entry = profile.knowledge.find(k => k.id === knowledgeId);
    if (!entry) return deny('unknown-knowledge', knowledgeId);
    // A shared topic does not expose every entry: each primary or supporting
    // item must name the independently resolved focus explicitly.
    if (!entry.focusIds.includes(request.focusId)) return deny('irrelevant', knowledgeId);
    if (entry.questionKinds && !entry.questionKinds.includes(request.questionKind))
        return deny('irrelevant', knowledgeId);
    if (!has(state.possessedIds, knowledgeId)) return deny('not-possessed', knowledgeId);
    const previouslyDisclosed = has(state.disclosedIds, knowledgeId);
    const diagnostics = [`${entry.relevance} knowledge`, `${entry.kind} from ${entry.source}`,
        previouslyDisclosed ? 'already disclosed' : 'first disclosure'];
    if (!entry.disclosure.conditions.every((c: NpcCondition) => conditionMet(c, state, request.directQuestion))) {
        const blocked = entry.disclosure.blocked;
        return deny(blocked === 'withhold' ? 'condition-unsatisfied' : blocked === 'refuse' ? 'refused' : 'evasive',
            knowledgeId, entry.disclosure.blockedText, [...diagnostics, 'authored disclosure condition unmet']);
    }
    if (entry.disclosure.requiresWillingness && !has(state.willingIds, knowledgeId))
        return deny('unwilling', knowledgeId, entry.disclosure.blockedText, [...diagnostics, 'NPC willingness absent']);
    if (request.proposedLeadIds.some(id => !entry.leadIds?.includes(id)))
        return deny('unauthorized-lead', knowledgeId);
    if (request.proposedEffectIds.some(id => !entry.effectIds?.includes(id)))
        return deny('unauthorized-effect', knowledgeId);
    return { allowed: true, reason: 'authorized', knowledgeId, statement: entry.statement,
        fallbackText: capability.fallbackText,
        previouslyDisclosed, authorizedLeadIds: [...request.proposedLeadIds],
        authorizedEffectIds: [...request.proposedEffectIds], diagnostics };
}
