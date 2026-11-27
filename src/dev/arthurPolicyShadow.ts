import { npcConversations } from '../content/npcs.ts';
import type { SavedGame } from '../core/model.ts';
import { arthurLabKnowledgeById } from './npcLabKnowledge.ts';
import type { LabTurn } from './npcLab.ts';
import { assessLabIntent, validateNaturalPlan } from './npcLabNatural.ts';
import type { LabNaturalPlan, LabQuestionKind } from './npcLabNatural.ts';
import { evaluateNpcPolicy, resolveNpcFocus } from './npcPolicy.ts';
import type { NpcFocusTurn, NpcKnowledge, NpcPolicyDecision, NpcPolicyState, NpcProfile } from './npcPolicy.ts';
import type { HybridSubject } from './npcLabHybrid.ts';
import { hybridConversationalSubject } from './npcLabHybrid.ts';

const npc = npcConversations.reception;
export const arthurHybridSubjects: readonly HybridSubject[] = [
    { id: 'daniel-mercer', aliases: ['daniel mercer', 'daniel'],
        focusIds: ['guest-register', 'daniel-checkout', 'room-407'] },
    { id: 'room-407', aliases: ['room 407', '407'], focusIds: ['room-407'] },
    { id: 'midnight-visitor', aliases: ['the visitor', 'midnight visitor', 'the person you saw', 'someone you saw',
        'last night', 'midnight'], focusIds: ['midnight-sighting'] },
    { id: 'arthur-finch', aliases: ['your name', 'who are you'], focusIds: ['arthur-introduction'] },
];
const checkoutIds = ['daniel-checkout-register', 'daniel-checkout-unwitnessed',
    'daniel-checkout-not-handled-by-arthur', 'daniel-checkout-initials-blank',
    'daniel-checkout-handler-unknown'] as const;
const observationIds = ['midnight-account', 'desk-task-and-brief-look',
    'visitor-pace-impression', 'visitor-face-unknown', 'visitor-crossed-lobby',
    'visitor-left-hotel', 'visitor-after-hotel-unknown', 'room-origin-unknown', 'visitor-time-estimate',
    'visitor-clothing-unknown'] as const;
const registerIds = ['daniel-name-on-register', 'daniel-current-whereabouts-unknown', 'register-location'] as const;
const roomIds = ['daniel-room-407-register', 'room-access', 'room-407-location'] as const;
// Each Lab claim is a narrow rendering of its existing source statement.
// It is not a second source of canon; the source and stable ID stay attached.
const atomicClaimById: Readonly<Record<string, string>> = {
    'daniel-checkout-register': 'The register marks Daniel Mercer checked out.',
    'daniel-checkout-unwitnessed': 'I did not see Daniel Mercer leave.',
    'daniel-checkout-not-handled-by-arthur': 'I did not process Daniel Mercer’s checkout.',
    'daniel-checkout-initials-blank': 'The processing clerk’s initials box on Daniel Mercer’s checkout entry is blank.',
    'daniel-checkout-handler-unknown': 'I do not know who handled Daniel Mercer’s checkout.',
    'daniel-checkout-initials-reason-unknown': 'I do not know why the initials box is blank.',
    'daniel-checkout-time-unrecorded': 'The register has no checkout time recorded for Daniel Mercer.',
    'midnight-account': 'I saw someone emerge from the stairway carrying a coat.',
    'desk-task-and-brief-look': 'I was occupied with desk paperwork and only looked up briefly.',
    'visitor-pace-impression': 'They seemed to be moving quickly, though I cannot say they were nervous.',
    'visitor-face-unknown': 'I did not get a clear view of the person’s face.',
    'visitor-crossed-lobby': 'They crossed the lobby.',
    'visitor-left-hotel': 'They left the hotel.',
    'visitor-after-hotel-unknown': 'I did not see where they went afterward.',
    'room-origin-unknown': 'I did not see the person leave a particular room.',
    'visitor-time-estimate': 'Around midnight, as far as I could tell.',
    'visitor-clothing-unknown': 'They carried a coat; I could not tell what they wore.',
    'visitor-identity-unknown': 'It could have been Daniel Mercer, but I could not identify the person.',
    'daniel-name-on-register': 'I know Daniel Mercer’s name from the register.',
    'daniel-current-whereabouts-unknown': 'I do not know where Daniel Mercer is now.',
    'register-location': 'The guest register is here at the front desk.',
    'daniel-room-407-register': 'The register lists Daniel Mercer in Room 407.',
    'room-access': 'Room 407 is vacant and unlocked for inspection.',
    'room-407-location': 'Room 407 is on the fourth floor, three flights up.',
    'arthur-role': 'Arthur Finch. I keep the front desk.',
};
const kindsById: Readonly<Record<string, readonly string[]>> = {
    'daniel-checkout-register': ['checkout-record', 'checkout-irregularity', 'checkout-witness'],
    'daniel-checkout-unwitnessed': ['checkout-record', 'checkout-witness', 'checkout-handler'],
    'daniel-checkout-not-handled-by-arthur': ['checkout-record', 'checkout-witness',
        'checkout-irregularity', 'checkout-handler'],
    'daniel-checkout-initials-blank': ['checkout-irregularity'],
    'daniel-checkout-handler-unknown': ['checkout-irregularity', 'checkout-handler'],
    'daniel-checkout-time-unrecorded': ['checkout-record'],
    'midnight-account': ['observation'],
    'desk-task-and-brief-look': ['observation', 'observation-gap'],
    'visitor-pace-impression': ['observation', 'visitor-impression'],
    'visitor-face-unknown': ['observation', 'observation-gap', 'visitor-identity'],
    'visitor-crossed-lobby': ['observation', 'departure'],
    'visitor-left-hotel': ['observation', 'departure'],
    'visitor-after-hotel-unknown': ['departure'],
    'room-origin-unknown': ['visitor-room-origin'],
    'visitor-time-estimate': ['observation'],
    'visitor-clothing-unknown': ['observation', 'visitor-identity'],
    'daniel-name-on-register': ['daniel-personal', 'guest-record-check'],
    'daniel-current-whereabouts-unknown': ['daniel-personal'],
    'daniel-room-407-register': ['room-occupancy', 'daniel-personal', 'guest-record-check'],
    'register-location': ['guest-record-check'],
    'room-access': ['room-access'],
    'room-407-location': ['room-location'],
    'arthur-role': ['self-introduction'],
};
const entry = (id: string, focusId: string, relevance: 'primary' | 'supporting'): NpcKnowledge => {
    const source = arthurLabKnowledgeById(id)!;
    return { id, kind: source.kind === 'hotel-record' || source.kind === 'told' ? 'reported'
        : source.kind === 'subjective-impression' ? 'impression'
            : source.kind === 'unconfirmed' || source.kind === 'unknown' ? 'uncertainty'
                : source.kind === 'procedure' || source.kind === 'lead' ? 'world-fact' : 'observation',
    statement: source.statement, source: source.source, focusIds: [focusId],
    questionKinds: kindsById[id], relevance,
    disclosure: { conditions: [{ kind: 'direct-question' }], blocked: 'withhold' } };
};

// Statements and IDs are read from the existing authored Lab index, which in
// turn references content/npcs.ts. No separate Arthur fact wording is stored.
export const arthurPolicyProfile: NpcProfile = {
    id: npc.npcId, name: npc.name, role: 'Bellweather receptionist',
    background: [], relationships: [],
    personality: { temperament: 'generally cooperative and observant',
        speakingStyle: 'natural, direct, professionally careful about speculation',
        typicalLength: 'brief', formality: 'professional',
        cooperation: 'willing to answer relevant questions', attitude: 'helpful',
        tendencies: ['does not volunteer every detail', 'expresses uncertainty when necessary'] },
    motivation: { objectives: [], concerns: [], loyalties: [], conflicts: [] },
    intentFamilies: [{ broad: 'observation', narrow: 'observation-gap' },
        { broad: 'guest-record-check', narrow: 'checkout-record' },
        { broad: 'room-location', narrow: 'visitor-room-origin' },
        { broad: 'observation', narrow: 'departure' }],
    fallbackText: npc.fallbacks['investigation-question'][0],
    capabilities: [
        { topicId: 'checkout', questionKinds: ['checkout-record', 'checkout-witness',
            'checkout-irregularity', 'checkout-handler'], focusIds: ['daniel-checkout'],
        fallbackText: npc.topics.checkout.followUp },
        { topicId: 'observation', questionKinds: ['observation', 'observation-gap',
            'visitor-impression', 'visitor-identity', 'visitor-room-origin', 'departure'],
            focusIds: ['midnight-sighting'],
        fallbackText: npc.topics.account.followUp },
        { topicId: 'register', questionKinds: ['daniel-personal', 'guest-record-check'],
            focusIds: ['guest-register'], fallbackText: npc.topics.register.followUp },
        { topicId: 'room', questionKinds: ['room-occupancy', 'room-access', 'room-location'],
            focusIds: ['room-407'], fallbackText: npc.topics.room.followUp },
        { topicId: 'introduction', questionKinds: ['self-introduction'],
            focusIds: ['arthur-introduction'], fallbackText: npc.topics.introduction.followUp },
    ],
    focusSignals: [
        { focusId: 'daniel-checkout', explicit: ['checkout', 'checked out', 'check out',
            'processing clerk', 'initials', 'checkout entry'],
        explicitGroups: [['daniel', 'mercer'], ['staying', 'still registered', 'registered here',
            'leave', 'left', 'depart', 'departure']],
        contextual: ['processed it', 'handled it', 'handled that', 'initialed', 'signed off',
            'that entry', 'who did', 'responsible for', 'see him leave'] },
        { focusId: 'midnight-sighting', explicit: ['midnight', 'last night', 'that night',
            'stairway', 'coming down the stairs', 'coming downstairs', 'what did you see'],
        contextual: ['better look', 'their face', 'the face', 'about that', 'moving quickly',
            'in a hurry', 'look like',
            'could it have been', 'recognize the person', 'identify the person'] },
        { focusId: 'guest-register', explicit: ['guest register', 'do you know daniel',
            'is daniel listed', 'is daniel registered'],
            contextual: ['on the register', 'in the register', 'that record'] },
        { focusId: 'room-407', explicit: ['room 407', '407', 'fourth floor'],
            contextual: ['that room', 'there', 'in there', 'the room'] },
        { focusId: 'arthur-introduction', explicit: ['your name', 'who are you', 'introduce yourself'],
            contextual: ['you are', 'your role'] },
    ],
    intentSignals: [
        { focusIds: ['midnight-sighting'], questionKind: 'observation-gap',
            groups: [['doing', 'occupied', 'working'], ['time', 'midnight', 'night']] },
        { focusIds: ['midnight-sighting'], questionKind: 'observation-gap',
            groups: [['look', 'see', 'saw'], ['person', 'visitor', 'face', 'them', 'their']] },
        { focusIds: ['midnight-sighting'], questionKind: 'visitor-impression',
            groups: [['seem', 'appear', 'moving'], ['hurry', 'hurried', 'quickly', 'fast']] },
        { focusIds: ['midnight-sighting'], questionKind: 'visitor-identity',
            groups: [['possible', 'could', 'might', 'was'], ['person', 'visitor', 'they', 'them', 'it', 'that'],
                ['daniel', 'mercer']] },
        { focusIds: ['midnight-sighting'], questionKind: 'observation',
            groups: [['notice', 'see', 'saw'], ['anyone', 'anything', 'person', 'visitor']] },
        { focusIds: ['midnight-sighting'], questionKind: 'visitor-room-origin',
            groups: [['room', 'where'], ['come', 'came', 'from']] },
        { focusIds: ['midnight-sighting'], questionKind: 'departure',
            groups: [['go', 'went', 'leave', 'left', 'afterward', 'after'],
                ['they', 'them', 'person', 'visitor']] },
        { focusIds: ['midnight-sighting'], questionKind: 'visitor-identity',
            groups: [['face', 'recognize', 'identify'], ['person', 'visitor', 'them', 'their']] },
        { focusIds: ['daniel-checkout'], questionKind: 'checkout-record',
            groups: [['daniel', 'mercer'], ['staying', 'still', 'checked out', 'checkout']] },
        { focusIds: ['daniel-checkout'], questionKind: 'checkout-record',
            groups: [['register', 'entry'], ['time', 'when'], ['checkout', 'checked out']] },
        { focusIds: ['daniel-checkout'], questionKind: 'checkout-irregularity',
            groups: [['initials', 'entry', 'record'], ['missing', 'blank', 'filled', 'unusual']] },
        { focusIds: ['daniel-checkout'], questionKind: 'checkout-handler',
            groups: [['who', 'which'], ['handled', 'processed', 'initialed', 'signed']] },
        { focusIds: ['daniel-checkout'], questionKind: 'checkout-witness',
            groups: [['see', 'saw', 'witness'], ['daniel', 'him'], ['leave', 'left', 'depart']] },
        { focusIds: ['guest-register'], questionKind: 'guest-record-check',
            groups: [['register', 'record'], ['check', 'look', 'find']] },
        { focusIds: ['guest-register'], questionKind: 'daniel-personal',
            groups: [['daniel', 'mercer'], ['know', 'name', 'met']] },
        { focusIds: ['room-407'], questionKind: 'room-occupancy',
            groups: [['who', 'anyone', 'guest'], ['stayed', 'staying', 'occupied', 'room']] },
        { focusIds: ['room-407'], questionKind: 'room-access',
            groups: [['enter', 'access', 'inspect', 'open']] },
        { focusIds: ['room-407'], questionKind: 'room-location',
            groups: [['where', 'find', 'floor', 'stairs']] },
    ],
    knowledge: [
        ...checkoutIds.map(id => entry(id, 'daniel-checkout',
            id === 'daniel-checkout-register' ? 'primary' : 'supporting')),
        { id: 'daniel-checkout-initials-reason-unknown', kind: 'uncertainty',
            statement: npc.topics['checkout-detail'].line.text,
            source: 'src/content/npcs.ts:reception.topics.checkout-detail.line',
            focusIds: ['daniel-checkout'], questionKinds: ['checkout-irregularity'], relevance: 'supporting',
            disclosure: { conditions: [{ kind: 'direct-question' }], blocked: 'withhold' } },
        entry('daniel-checkout-time-unrecorded', 'daniel-checkout', 'supporting'),
        ...observationIds.map(id => entry(id, 'midnight-sighting',
            id === 'midnight-account' ? 'primary' : 'supporting')),
        { id: 'visitor-identity-unknown', kind: 'uncertainty',
            statement: npc.topics.account.contextualReplies!['person-identity'],
            source: 'src/content/npcs.ts:reception.topics.account.contextualReplies.person-identity',
            focusIds: ['midnight-sighting'], questionKinds: ['visitor-identity'], relevance: 'supporting',
            disclosure: { conditions: [{ kind: 'direct-question' }], blocked: 'withhold' } },
        ...registerIds.map(id => entry(id, 'guest-register', 'primary')),
        { ...entry('daniel-room-407-register', 'room-407', 'primary'),
            focusIds: ['room-407', 'guest-register'] },
        ...roomIds.filter(id => id !== 'daniel-room-407-register').map(id => id === 'room-access' ? { ...entry(id, 'room-407', 'primary'),
            focusIds: ['room-407', 'midnight-sighting'],
            questionKinds: ['room-access', 'observation', 'visitor-room-origin'],
            leadIds: ['room-access'] } : entry(id, 'room-407', 'primary')),
        entry('arthur-role', 'arthur-introduction', 'primary'),
    ].map(item => ({ ...item, modelClaim: atomicClaimById[item.id],
        safeText: atomicClaimById[item.id] }) as NpcKnowledge),
};

// Read-only projection. V6 has discoveries, cases, and typed topic/statement
// memories, but no durable per-knowledge disclosure IDs or trust flags.
export function arthurPolicyStateFromSave(saved: SavedGame): NpcPolicyState {
    const id = arthurPolicyProfile.id;
    return { npcId: id, possessedIds: arthurPolicyProfile.knowledge.map(item => item.id),
        disclosedIds: [], evidenceIds: saved.discoveries.map(item => item.id),
        conversationIds: saved.npcMemories.flatMap(item => item.npcId !== id ? []
            : item.kind === 'topic' ? [`${id}:${item.topicId}`]
                : item.kind === 'statement' ? [item.statementId] : []),
        milestoneIds: Object.entries(saved.cases).filter(([, value]) => value.status === 'active')
            .map(([caseId]) => `${caseId}-active`), willingIds: [] };
}

// The Lab has no active GameSession. Only trusted selected-turn disclosures
// enter this in-memory experiment; no player evidence or milestone is inferred.
export function arthurLabPolicyState(disclosedIds: readonly string[] = []): NpcPolicyState {
    return { npcId: arthurPolicyProfile.id,
        possessedIds: arthurPolicyProfile.knowledge.map(item => item.id),
        disclosedIds: disclosedIds.filter(id => arthurPolicyProfile.knowledge.some(item => item.id === id)),
        evidenceIds: [], conversationIds: [], milestoneIds: [], willingIds: [] };
}

// Only exact authored NPC replies establish focus in this shadow comparison.
// Generated prose, player assertions, and even factually plausible paraphrases
// cannot silently become authorized context.
const authoredReplies = new Map<string, string>();
for (const [topicId, focusId] of [['checkout', 'daniel-checkout'],
    ['checkout-detail', 'daniel-checkout'], ['account', 'midnight-sighting']] as const) {
    const topic = npc.topics[topicId];
    for (const text of [topic.line.text, topic.followUp, ...Object.values(topic.contextualReplies ?? {})])
        authoredReplies.set(text, focusId);
}
export function arthurAuthorizedFocusTurns(turns: readonly LabTurn[]): NpcFocusTurn[] {
    const result: NpcFocusTurn[] = [];
    for (const turn of turns) result.push({ npcId: npc.npcId,
        focusId: authoredReplies.get(turn.arthur) ?? null,
        authorized: authoredReplies.has(turn.arthur),
        subjectId: hybridConversationalSubject(turn.player, arthurHybridSubjects,
            result[result.length - 1]?.subjectId ?? null) });
    return result;
}

export interface ArthurPolicyShadowResult {
    readonly existing: ReturnType<typeof validateNaturalPlan>;
    readonly focus: ReturnType<typeof resolveNpcFocus>;
    readonly newAllowed: boolean;
    readonly reason: string;
    readonly decisions: readonly NpcPolicyDecision[];
    readonly classification: 'equivalent' | 'known-old-limitation' | 'new-regression' | 'requires-review';
}
export function compareArthurPolicy(question: string, context: readonly LabTurn[],
    plan: LabNaturalPlan, state: NpcPolicyState,
    authorizedFocusTurns = arthurAuthorizedFocusTurns(context)): ArthurPolicyShadowResult {
    const existing = validateNaturalPlan(plan, question, context);
    const focus = resolveNpcFocus(arthurPolicyProfile, question, authorizedFocusTurns);
    const reject = (reason: string): ArthurPolicyShadowResult => ({ existing, focus,
        newAllowed: false, reason, decisions: [], classification: existing.validStructure ? 'new-regression' : 'equivalent' });
    if (!focus.focusId) return reject(`Focus ${focus.status}: ${focus.reason}`);
    if ('effects' in plan || 'stateChanges' in plan || 'evidence' in plan)
        return reject('Model-proposed game-state effects are never part of this policy comparison.');
    if (plan.contextReferences.some(index => !Number.isInteger(index) || index < 0 || index >= context.length))
        return reject('Invalid context reference.');
    if (plan.knowledgeIds.length === 0) return reject('No proposed knowledge.');
    if (plan.knowledgeIds.some(id => !arthurPolicyProfile.knowledge.some(item => item.id === id)))
        return reject('Knowledge outside migrated subset.');
    const intent = assessLabIntent(question, context, plan.questionKind as LabQuestionKind, plan.contextReferences);
    if (!intent.authorizedKind) return reject(`Intent ${intent.status}: ${intent.reason}`);
    const topicId = focus.focusId === 'daniel-checkout' ? 'checkout' : 'observation';
    const directQuestion = question.trim().length > 0;
    const decisions = plan.knowledgeIds.map(id => evaluateNpcPolicy(arthurPolicyProfile, state,
        { npcId: npc.npcId, topicId, questionKind: intent.authorizedKind!, focusId: focus.focusId!,
            directQuestion, proposedKnowledgeIds: [id], proposedLeadIds: plan.leadIds,
            proposedEffectIds: [] }));
    const categoryMismatch = plan.disclosedFactIds.some(id => !plan.knowledgeIds.includes(id)
        || !['observation', 'reported', 'world-fact'].includes(
            arthurPolicyProfile.knowledge.find(item => item.id === id)?.kind ?? ''))
        || plan.uncertaintyIds.some(id => !plan.knowledgeIds.includes(id)
            || arthurPolicyProfile.knowledge.find(item => item.id === id)?.kind !== 'uncertainty');
    const newAllowed = decisions.every(item => item.allowed) && !categoryMismatch
        && plan.leadIds.every(id => plan.knowledgeIds.includes(id));
    const classification = newAllowed === existing.validStructure ? 'equivalent'
        : newAllowed && !existing.validStructure ? 'known-old-limitation' : 'new-regression';
    return { existing, focus, newAllowed, decisions, classification,
        reason: categoryMismatch ? 'Fact and uncertainty categories disagree with authored knowledge.'
            : decisions.find(item => !item.allowed)?.reason ?? 'All migrated knowledge passed shadow policy.' };
}
