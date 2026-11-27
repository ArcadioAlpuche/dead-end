import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { npcConversations } from '../src/content/npcs.ts';
import { hotel } from '../src/content/hotel.ts';
import { arthurLabPolicyState, arthurPolicyProfile } from '../src/dev/arthurPolicyShadow.ts';
import { arthurLabKnowledgeById } from '../src/dev/npcLabKnowledge.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { resolveNpcFocus } from '../src/dev/npcPolicy.ts';
import { deriveLabConversationTrust } from '../src/dev/npcLabTrust.ts';
import { routeConversationInput } from '../src/core/conversationBoundary.ts';
import { GameSession } from '../src/core/session.ts';
import { parseSave } from '../src/core/validation.ts';
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/npcLabPhase8POriginal.json', import.meta.url)));
const state = arthurLabPolicyState();
const check = (question, raw, focus = [], authored = [], experimental = authored) =>
    validateLabWithMode('policy', raw, question, authored, focus, state, experimental);
const plan = (questionKind, knowledgeIds, response, extra = {}) => ({
    contractVersion: 2, meaning: 'Bounded response to the question', questionKind,
    contextReferences: [], knowledgeIds, purpose: 'answer', response, ...extra,
});

test('historical evaluation fixture preserves all 22 original decisions and six disagreements', () => {
    assert.equal(fixture.records.length, 11);
    assert.equal(fixture.disagreements.length, 6);
    assert.equal(fixture.reviewedExamples.length, 4);
    assert.equal(fixture.records.flatMap(r => [r.B, r.C]).length, 22);
    for (const record of fixture.records) for (const arm of ['B', 'C']) {
        assert.ok(record[arm].rawPlan);
        assert.ok(['rejected', 'structured-valid-unverified-prose'].includes(record[arm].validation.status));
    }
});

test('revised replay distinguishes old-canon rejections from newly authorized questions', () => {
    const focus = [];
    const outcomes = [];
    for (const record of fixture.records) {
        const result = {};
        for (const arm of ['B', 'C']) result[arm] = check(record.question, record[arm].rawPlan,
            focus, record.authoredContext, record.experimentalContext).validation.status;
        outcomes.push(result);
        const subject = resolveNpcFocus(arthurPolicyProfile, record.question, focus);
        focus.push({ npcId: 'receptionist', focusId: record.selectedTrust.focusId,
            authorized: !!record.selectedTrust.focusId, subjectFocusId: subject.focusId });
    }
    assert.equal(outcomes[0].B, 'rejected'); // Occupancy is not established by a checkout entry.
    assert.equal(outcomes[0].C, 'structured-valid-unverified-prose');
    assert.equal(outcomes[1].C, 'structured-valid-unverified-prose');
    assert.equal(outcomes[4].C, 'rejected'); // Retired old-canon checkout-time ID.
    assert.equal(outcomes[8].C, 'structured-valid-unverified-prose');
    assert.equal(outcomes[9].C, 'structured-valid-unverified-prose');
    assert.equal(outcomes[10].C, 'rejected'); // Omits the now-established hotel exit.
});

test('explicit subject and untrusted continuation do not grant facts', () => {
    const explicit = resolveNpcFocus(arthurPolicyProfile, 'Did you personally see Daniel Mercer leave?', []);
    assert.equal(explicit.focusId, 'daniel-checkout');
    const turns = deriveLabConversationTrust([{ id: 'a', question: 'Did you see someone last night?',
        selected: { origin: 'human-override', text: 'A person came downstairs.', knowledgeIds: [], leadIds: [],
            validation: 'developer-override-untrusted' }, trust: null }]);
    assert.equal(turns.focusTurns[0].authorized, false);
    assert.equal(turns.focusTurns[0].subjectFocusId, 'midnight-sighting');
    assert.deepEqual(turns.disclosedIds, []);
    const next = resolveNpcFocus(arthurPolicyProfile, 'Where did they go afterward?', turns.focusTurns);
    assert.equal(next.status, 'subject-supported');
    assert.equal(next.focusId, 'midnight-sighting');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'What about him?', []).status, 'ambiguous');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'Who stayed in Room 407?', turns.focusTurns).focusId, 'room-407');
    const unselected = deriveLabConversationTrust([{ id: 'b', question: 'Did you see someone last night?',
        selected: null, trust: null }]);
    assert.equal(unselected.focusTurns[0].subjectFocusId, null);
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'Where did they go afterward?',
        unselected.focusTurns).status, 'ambiguous');
});

test('newly approved facts require authored IDs and keep sensitive connections unresolved', () => {
    const sighting = [{ npcId: 'receptionist', focusId: 'midnight-sighting', authorized: true }];
    const cases = [
        ['Does the register say what time he checked out?', 'checkout-record',
            ['daniel-checkout-time-unrecorded'], 'The register has no checkout time recorded for Daniel Mercer.',
            [{ npcId: 'receptionist', focusId: 'daniel-checkout', authorized: true }]],
        ['Did the visitor leave the hotel?', 'departure', ['visitor-left-hotel'],
            'I saw the visitor leave the hotel.', sighting],
        ['Where did they go afterward?', 'departure', ['visitor-left-hotel', 'visitor-after-hotel-unknown'],
            'They left the hotel. I did not see where they went afterward.', sighting],
        ['Which room did the visitor come from?', 'visitor-room-origin', ['room-origin-unknown', 'room-access'],
            'I did not see their room. Room 407 is vacant and open for inspection, but I cannot connect them to it.', sighting],
    ];
    for (const [question, kind, ids, response, context] of cases) {
        const result = check(question, plan(kind, ids, response), context);
        assert.equal(result.validation.status, 'structured-valid-unverified-prose', `${question}: ${result.validation.reason}`);
        assert.deepEqual(result.policy.authorizedKnowledgeIds, ids);
        assert.ok(result.policy.decisions.every(d => d.authorizedEffectIds.length === 0));
    }
    for (const id of ['visitor-next-unknown', 'daniel-checkout-time-unknown'])
        assert.equal(arthurLabKnowledgeById(id), undefined);
    for (const [question, kind, ids, response] of [
        ['Which room did the visitor come from?', 'visitor-room-origin', ['room-origin-unknown'],
            'The visitor came from Room 407.'],
        ['Did the visitor leave the hotel?', 'departure', ['visitor-left-hotel'],
            'The visitor was Daniel Mercer and left the hotel.'],
        ['Where did they go afterward?', 'departure', ['visitor-left-hotel'],
            'They left the hotel for the garage.'],
    ]) assert.equal(check(question, plan(kind, ids, response), sighting).validation.status, 'rejected');
    const effect = check('Did the visitor leave the hotel?', { ...plan('departure', ['visitor-left-hotel'],
        'They left the hotel.'), effects: ['open-case'] }, sighting);
    assert.equal(effect.validation.status, 'rejected');
});

test('new account is attributed testimony while old saved testimony remains historically stable', () => {
    assert.equal(npcConversations.reception.topics.account.line.recordId, 'receptionist-midnight-account-v3');
    assert.match(hotel.records['receptionist-midnight-account-v3'].text, /leave the hotel/i);
    assert.doesNotMatch(hotel.records['receptionist-midnight-account-v2'].text, /leave the hotel/i);
    assert.match(npcConversations.reception.topics.checkout.contextualReplies['checkout-when'], /no checkout time recorded/i);
    const route = routeConversationInput('Does the register say what time he checked out?', 'receptionist', [],
        'checkout', npcConversations.reception, { npcId: 'receptionist', topicId: 'checkout',
            replyReferents: [{ id: 'daniel-mercer', kind: 'person' }] });
    assert.equal(route.kind, 'ordinary');
    assert.equal(route.intent, 'checkout-when');
    const base = new GameSession(hotel).getSave();
    const prior = { ...base, discoveries: [{ id: 'receptionist-midnight-account-v2', recordedAt: 123 }] };
    const restored = parseSave(prior, hotel);
    assert.ok(restored);
    assert.equal(restored.discoveries[0].id, 'receptionist-midnight-account-v2');
    assert.equal(new GameSession(hotel, restored).getSnapshot().entries[0].text,
        hotel.records['receptionist-midnight-account-v2'].text);
});
