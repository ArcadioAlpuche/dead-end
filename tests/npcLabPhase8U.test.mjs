import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arthurHybridSubjects, arthurLabPolicyState, arthurPolicyProfile } from '../src/dev/arthurPolicyShadow.ts';
import { authorizeHybridProposal, hybridDraftMetadataGaps } from '../src/dev/npcLabHybrid.ts';
import { deriveLabConversationTrust, labPrefixSignature } from '../src/dev/npcLabTrust.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { arthurLabReply } from '../src/dev/npcLab.ts';
import { formatLabSession, recoverLabSession } from '../src/dev/npcLabSession.ts';

const original = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8TOriginal.json', import.meta.url)));
const check = (question, proposal, turns = []) => {
    const focus = deriveLabConversationTrust(turns).focusTurns;
    const context = turns.map(turn => ({ player: turn.question, arthur: turn.selected.text }));
    return validateLabWithMode('hybrid', proposal, question, context, focus,
        arthurLabPolicyState(deriveLabConversationTrust(turns).disclosedIds), context);
};
const selected = (turns, question, proposal) => {
    const result = check(question, proposal, turns);
    assert.equal(result.validation.status, 'structured-valid-unverified-prose', result.validation.reason);
    const response = { origin: 'B', text: result.policy.renderedText,
        knowledgeIds: result.policy.authorizedKnowledgeIds, leadIds: result.policy.authorizedLeadIds,
        validation: result.validation.status, reviewStatus: 'acknowledged-unverified', reviewedExampleId: null };
    return { id: `turn-${turns.length}`, question, selected: response,
        trust: { prefixSignature: labPrefixSignature(turns), selectedText: response.text,
            focusId: result.policy.focus.focusId, subjectId: result.policy.subjectId,
            authorizedKnowledgeIds: result.policy.authorizedKnowledgeIds, verifiedKnowledgeIds: [],
            source: 'acknowledged-unverified' } };
};

test('Phase 8T original proposals retain recorded outcomes and replay without fabricated approval', () => {
    assert.equal(original.implementationRevision, 'phase-8s-hybrid-1');
    assert.equal(original.records.length, 6);
    const turns = [];
    let accepted = 0;
    let metadata = 0;
    for (const record of original.records) {
        for (const arm of ['B', 'C']) {
            assert.equal(record.arms[arm].status, 'rejected');
            const result = check(record.question, record.arms[arm].rawPlan, turns);
            if (result.validation.status !== 'rejected') accepted++;
            if (result.policy.metadataGaps?.length) metadata++;
        }
        turns.push({ id: record.turnId, question: record.question,
            selected: record.selection, trust: null });
    }
    assert.equal(accepted, 2); // social thanks only; no investigative draft is silently approved.
    assert.ok(metadata >= 3);
    assert.equal(deriveLabConversationTrust(turns.slice(0, 1)).focusTurns[0].subjectId, 'daniel-mercer');
    assert.deepEqual(deriveLabConversationTrust(turns.slice(0, 1)).disclosedIds, []);
});

test('corrected proposals form a six-turn selected Lab conversation without granting player assertions', () => {
    const questions = original.records.map(item => item.question);
    const plans = [
        { ...original.records[0].arms.B.rawPlan,
            knowledgeIds: ['daniel-name-on-register', 'daniel-room-407-register'] },
        { ...original.records[1].arms.C.rawPlan, referencedSubjectIds: ['room-407'],
            requestedInformation: 'Daniel current whereabouts',
            playerAssertions: ['I checked Room 407 and he was absent'],
            knowledgeIds: ['daniel-room-407-register', 'daniel-current-whereabouts-unknown'] },
        { ...original.records[2].arms.B.rawPlan, responseAct: 'answer',
            knowledgeIds: ['daniel-checkout-register', 'daniel-checkout-not-handled-by-arthur',
                'daniel-checkout-time-unrecorded'] },
        { ...original.records[3].arms.B.rawPlan,
            knowledgeIds: ['midnight-account', 'visitor-left-hotel', 'desk-task-and-brief-look'] },
        { ...original.records[4].arms.B.rawPlan, referencedSubjectIds: ['daniel-mercer'],
            proposedRelations: [{ subjectId: 'midnight-visitor', objectId: 'daniel-mercer', mode: 'hypothesis' }] },
        original.records[5].arms.B.rawPlan,
    ];
    const turns = [];
    for (let i = 0; i < questions.length; i++) {
        turns.push(selected(turns, questions[i], plans[i]));
        const trust = deriveLabConversationTrust(turns);
        if (i < 5) assert.notEqual(trust.turns[i].status, 'untrusted-or-stale-selection', questions[i]);
    }
    assert.equal(deriveLabConversationTrust(turns).focusTurns[3].subjectId, 'midnight-visitor');
    assert.equal(deriveLabConversationTrust(turns).focusTurns[4].subjectId, 'midnight-visitor');
    assert.equal(deriveLabConversationTrust(turns).focusTurns[5].subjectId, null);
    assert.deepEqual(deriveLabConversationTrust(turns).disclosedIds, []);
});

test('held-out person/location, open inquiry, hypothesis, and genuine ambiguity remain distinct', () => {
    const base = { contractVersion: 3, meaning: 'A hotel inquiry', subjectId: 'daniel-mercer',
        focusId: 'guest-register', questionKind: 'open', contextReferences: [],
        knowledgeIds: ['daniel-room-407-register'], responseAct: 'answer', leadIds: [],
        response: 'The register lists Daniel Mercer in Room 407.' };
    for (const question of ['Could you tell me where Mercer was lodged?',
        'Which room does your register have for Daniel?', 'Is there a room number for Daniel Mercer?']) {
        const result = check(question, base);
        assert.equal(result.validation.status, 'structured-valid-unverified-prose', question);
    }
    const mixed = { ...base, referencedSubjectIds: ['room-407'],
        requestedInformation: 'historical assignment, not present whereabouts' };
    assert.equal(check('I looked in Room 407. Where is Daniel now?', mixed).validation.status,
        'structured-valid-unverified-prose');
    const bad = { ...base, response: 'The register proves Daniel is in Room 407 now.' };
    assert.equal(check('Where is Daniel now?', bad).policy.generatedProseStatus, 'unverified');
    assert.match(check('Where is Daniel now?', bad).policy.renderedText, /register/i);
    assert.equal(check('What about him?', base).validation.status, 'rejected');
    assert.equal(check('Did Michael Mercer stay here?', base).validation.status, 'rejected');
    assert.equal(check('Was Daniel the person from the stairs?', { ...base,
        referencedSubjectIds: ['midnight-visitor'], proposedRelations: [
            { subjectId: 'daniel-mercer', objectId: 'midnight-visitor', mode: 'assertion' }] }).validation.status,
    'rejected');
});

test('metadata gaps are separate from authored knowledge decisions', () => {
    const ids = ['daniel-name-on-register'];
    assert.match(hybridDraftMetadataGaps('It lists Daniel in Room 407.', ids)[0], /room assignment/);
    assert.ok(hybridDraftMetadataGaps('I did not process his checkout.', ids).length);
    assert.ok(hybridDraftMetadataGaps('I did not see Daniel leave.', ids).length);
    assert.ok(hybridDraftMetadataGaps('I only caught a brief look.', ids).length);
});

test('social greeting, acknowledgment, and farewell render without case knowledge', () => {
    for (const [question, act, expected] of [
        ['Good morning.', 'greet', 'Good day.'],
        ['Thank you for your time.', 'acknowledge', 'You are welcome.'],
        ['Goodbye.', 'farewell', 'Good day to you.'],
    ]) {
        const proposal = { contractVersion: 3, meaning: 'Ordinary social exchange',
            subjectId: '', focusId: '', questionKind: 'social', contextReferences: [],
            knowledgeIds: [], responseAct: act, leadIds: [], response: expected };
        const result = check(question, proposal);
        assert.equal(result.validation.status, 'structured-valid-unverified-prose');
        assert.equal(result.policy.renderedText, expected);
        assert.deepEqual(result.policy.authorizedKnowledgeIds, []);
    }
});

test('Lab session recovery rebuilds authorized authored subject and verified IDs', () => {
    const question = 'Do you know who Daniel Mercer is?';
    const reply = arthurLabReply(question, []);
    const selected = { origin: 'A', text: reply.response, knowledgeIds: reply.plan.knowledgeIds,
        leadIds: reply.plan.leadIds, validation: 'authorized-template', reviewStatus: 'authored',
        reviewedExampleId: null };
    const snapshot = { authorizationMode: 'hybrid', continuous: true, question: '',
        conversation: [{ id: 'first', question, context: [], baselineContext: [],
            authoredResponse: reply.response, reply, selected, trust: null, timestamp: 'now' }],
        comparisons: {}, acknowledged: {}, preferences: {}, edits: {} };
    const restored = recoverLabSession(formatLabSession(snapshot), []);
    assert.equal(restored.status, 'restored');
    const trust = deriveLabConversationTrust(restored.snapshot.conversation);
    assert.equal(trust.focusTurns[0].subjectId, 'daniel-mercer');
    assert.ok(trust.disclosedIds.includes('daniel-name-on-register'));
    assert.ok(trust.disclosedIds.includes('daniel-room-407-register'));
});

test('cross-NPC disclosure conditions remain authoritative without exact question-kind agreement', () => {
    const base = { ...arthurPolicyProfile, id: 'fixture',
        knowledge: [{ id: 'fixture-fact', kind: 'observation', statement: 'A fixture observation.',
            source: 'test', focusIds: ['fixture-focus'], questionKinds: ['observation'], relevance: 'primary',
            disclosure: { conditions: [{ kind: 'evidence', id: 'key' }], blocked: 'withhold' } }],
        capabilities: [{ topicId: 'event', focusIds: ['fixture-focus'], questionKinds: ['observation'],
            fallbackText: 'Please clarify.' }] };
    const state = { npcId: 'fixture', possessedIds: ['fixture-fact'], disclosedIds: [],
        evidenceIds: [], conversationIds: [], milestoneIds: [], willingIds: [] };
    const proposal = { contractVersion: 3, meaning: 'An event inquiry', subjectId: 'fixture-person',
        focusId: 'fixture-focus', questionKind: 'open', contextReferences: [],
        knowledgeIds: ['fixture-fact'], responseAct: 'answer', leadIds: [], response: 'A fixture observation.' };
    const subjects = [{ id: 'fixture-person', aliases: ['morgan'], focusIds: ['fixture-focus'] }];
    assert.equal(authorizeHybridProposal(base, state, 'What can Morgan tell me?', proposal, [], [], subjects).allowed,
        false);
    assert.equal(authorizeHybridProposal(base, { ...state, evidenceIds: ['key'] },
        'What can Morgan tell me?', proposal, [], [], subjects).allowed, true);
    assert.equal(arthurHybridSubjects.length > 0, true);
});
