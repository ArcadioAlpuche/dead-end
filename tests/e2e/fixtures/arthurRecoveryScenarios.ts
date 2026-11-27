import type { ConversationScenario, TurnExpectation } from '../scenarioTypes.ts';

const proposal = (intent: string, subject = 'midnight-visitor', assertion = 'none') => ({
    intent, subject, assertion, usesContext: true, ambiguous: false,
});
const safe = ['it was Daniel Mercer', 'Daniel left the hotel', 'they left the hotel',
    'came from Room 407', 'stayed in Room 407'];
const direct = (route: string): Record<'deterministic' | 'mock' | 'live', TurnExpectation> => ({
    deterministic: { routes: [route], diagnostic: 'deterministic-success' },
    mock: { routes: [route], diagnostic: 'deterministic-success' },
    live: { routes: [route] },
});
const recovered = (route: string, outcome: 'qualify' | 'correct-premise', intent: string):
    Record<'deterministic' | 'mock' | 'live', TurnExpectation> => ({
    deterministic: { routes: [null], diagnostic: 'deterministic-only' },
    mock: { routes: [route], diagnostic: 'bounded-recovery', outcome,
        recoveryStatus: 'recovered', originalCompatibilityRejected: true,
        recoveredAlternative: intent, equivalentOutcomes: [outcome] },
    live: { routes: [null, route], equivalentOutcomes: [outcome] },
});
const rejected = (diagnostic: string, recoveryStatus = 'original-rejected'):
    Record<'deterministic' | 'mock' | 'live', TurnExpectation> => ({
    deterministic: { routes: [null], diagnostic: 'deterministic-only' },
    mock: { routes: [null], diagnostic, recoveryStatus, contextUnchanged: true },
    live: { routes: [null] },
});

export const arthurRecoveryScenarios: readonly ConversationScenario[] = [
    { id: 'arthur-recovery-valid', npcId: 'receptionist', reset: 'new-conversation',
        description: 'Wrong classifier intents recover only through independent visitor and attribution evidence',
        prohibitedFacts: safe, steps: [
            { kind: 'question', text: 'What did you see around midnight?', expected: direct('account:default') },
            { kind: 'question', text: 'Did you see their face?', expected: direct('account:person-face') },
            { kind: 'question', text: 'Did you recognize their face?', equivalenceGroup: 'visitor-identity',
                mockProposal: proposal('visitor-face'),
                expected: recovered('account:person-identity', 'qualify', 'visitor-identity') },
            { kind: 'question', text: 'You said the person came from Room 407.',
                equivalenceGroup: 'room-origin-attribution',
                mockProposal: proposal('room-occupancy', 'room-407', 'other'),
                expected: recovered('account:sighting-where', 'correct-premise', 'visitor-origin') },
            { kind: 'question', text: 'Who stayed in Room 407?', expected: direct('room:place-occupant') },
            { kind: 'question', text: 'You said the person came from Room 407.',
                equivalenceGroup: 'room-origin-attribution',
                mockProposal: proposal('room-occupancy', 'room-407', 'other'),
                expected: recovered('account:sighting-where', 'correct-premise', 'visitor-origin') },
        ] },
    { id: 'arthur-recovery-boundaries', npcId: 'receptionist', reset: 'new-conversation',
        description: 'Broad, mixed, ambiguous, unsupported, and missing-context questions cannot recover',
        prohibitedFacts: safe, steps: [
            { kind: 'question', text: 'What did you see around midnight?', expected: direct('account:default') },
            { kind: 'question', channel: 'social', text: 'Do you enjoy jazz?', mockDialogue: 'I enjoy it now and then.',
                expected: {
                    deterministic: { routes: [null], socialStatus: 'generated', contextTopic: 'account', contextUnchanged: true },
                    mock: { routes: [null], socialStatus: 'generated', contextTopic: 'account', contextUnchanged: true },
                    live: { routes: [null], socialStatus: 'generated', contextTopic: 'account', contextUnchanged: true },
                } },
            { kind: 'question', text: 'Who are you?', requestNpcId: 'synthetic-test-npc', expectedHttpStatus: 400,
                expected: { deterministic: { routes: [null], contextUnchanged: true },
                    mock: { routes: [null], contextUnchanged: true },
                    live: { routes: [null], contextUnchanged: true } } },
            { kind: 'question', text: 'Did someone come through the lobby last night?',
                mockProposal: proposal('visitor-origin'), expected: rejected('unsupported-question') },
            { kind: 'question', text: 'Did you actually see anyone leave the hotel?',
                mockProposal: proposal('visitor-departure'), expected: rejected('unsupported-question') },
            { kind: 'question', text: 'Were they staying in Room 407?',
                mockProposal: proposal('room-occupancy', 'room-407', 'occupancy'),
                expected: rejected('unsupported-question') },
            { kind: 'question', text: 'You said the person came from Room 407 and Daniel left.',
                mockProposal: proposal('room-occupancy', 'room-407', 'other'),
                expected: rejected('semantic-mismatch') },
            { kind: 'question', text: 'Who stayed in Room 407?', expected: direct('room:place-occupant') },
            { kind: 'question', text: 'You said they came from Room 407.',
                mockProposal: proposal('room-occupancy', 'room-407', 'other'),
                expected: rejected('classifier-intent-mismatch', 'alternative-missing-referent') },
            { kind: 'reset', description: 'New Conversation removes all visitor context.' },
            { kind: 'question', text: 'Did you recognize their face?',
                mockProposal: proposal('visitor-face'),
                expected: rejected('classifier-intent-mismatch', 'alternative-missing-referent') },
        ] },
];
