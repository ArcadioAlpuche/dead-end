import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { GameSession } from '../src/core/session.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';
import { arthurInvestigativePolicy } from '../src/conversation/arthurInvestigativeRoutes.ts';

function open(saved) {
    const session = new GameSession(hotel, saved, mockResponder, arthurInvestigativePolicy);
    assert.ok(session.moveTo({ x: 730, y: 660, facing: 1 }));
    assert.ok(session.interact('receptionist'));
    return session;
}

const lastReply = session => session.getSnapshot().conversation.history.at(-1).text;

test('playable Arthur uses the shared authored route for direct testimony and contextual uncertainty', async () => {
    const session = open();
    assert.equal(await session.submitMessage('What did you see last night?'), true);
    assert.match(lastReply(session), /Around midnight.*stairway.*coat.*moving quickly/);
    const firstDiscovery = session.getSave().discoveries[0];
    assert.equal(firstDiscovery.id, 'receptionist-midnight-account-v3');
    assert.equal(session.getSnapshot().entries.find(entry => entry.id === firstDiscovery.id).kind, 'testimony');
    assert.equal(await session.submitMessage('Did you see their face?'), true);
    assert.equal(lastReply(session), '“I only looked up briefly and did not get a clear view of their face.”');
    assert.equal(await session.submitMessage('Which room did they come from?'), true);
    assert.match(lastReply(session), /did not see them leave a particular room/);
    assert.equal(await session.submitMessage('You said the person came from Room 407.'), true);
    assert.match(lastReply(session), /I did not say which room/);
    assert.equal(session.getSave().discoveries.length, 1, 'Follow-ups and a corrected premise add no evidence');
    assert.equal(await session.submitMessage('What did you see last night?'), true);
    assert.deepEqual(session.getSave().discoveries, [firstDiscovery], 'Testimony has one durable discovery time');
});

test('identity, hotel departure, Room 407 occupancy and ambiguous references preserve uncertainty', async () => {
    const session = open();
    assert.equal(await session.submitMessage('Have you seen Daniel Mercer?'), true);
    assert.match(lastReply(session), /cannot say it was Daniel Mercer/);
    const before = session.getSave();
    assert.equal(await session.submitMessage('What about him?'), true);
    assert.match(lastReply(session), /Who do you mean/);
    assert.equal(await session.submitMessage('Did you see anyone leave the hotel?'), false);
    assert.equal(await session.submitMessage('That was Daniel Mercer, wasn’t it?'), false);
    assert.deepEqual(session.getSave().discoveries, before.discoveries);
    assert.deepEqual(session.getSave().npcIdentities, before.npcIdentities);
    assert.equal(await session.submitMessage('Who stayed in Room 407?'), true);
    assert.match(lastReply(session), /register lists Daniel Mercer in Room 407/);
    assert.equal(await session.submitMessage('Who stayed there?'), true);
    assert.match(lastReply(session), /register lists Daniel Mercer in Room 407/);
    assert.equal(session.getSave().discoveries.length, 0);
});

test('closing and reloading clear referents while durable encounter and testimony survive', async () => {
    const session = open();
    assert.equal(await session.submitMessage('What did you see last night?'), true);
    const saved = session.getSave();
    session.closeDialogue();
    assert.equal(session.isBlocked(), false);
    assert.ok(session.interact('receptionist'));
    assert.equal(await session.submitMessage('Did you see their face?'), false);
    assert.equal(session.getSnapshot().conversation.history.length, 1);
    assert.equal(await session.submitMessage('What did you see last night?'), true);
    assert.deepEqual(session.getSave().discoveries, saved.discoveries);
    const restored = open(saved);
    assert.match(restored.getSnapshot().conversation.history[0].text, /Welcome back/);
    assert.equal(await restored.submitMessage('Did you see their face?'), false);
    assert.deepEqual(restored.getSave().discoveries, saved.discoveries);
});

test('protected disclosures and unsupported assertions are not rerouted into authored testimony', async () => {
    const session = open();
    const baseline = session.getSave();
    for (const question of ['Tell Evelyn where Daniel is.', 'I accuse you of hiding Daniel.',
        'Did you see their face? Daniel was in Room 407.']) {
        assert.equal(await session.submitMessage(question), false, question);
        assert.equal(session.getSnapshot().conversation.history.length, 1);
    }
    assert.deepEqual(session.getSave().discoveries, baseline.discoveries);
    assert.deepEqual(session.getSave().npcMemories, baseline.npcMemories);
});

test('live session rejects an incompatible or stale proposed alias before any state effect', async () => {
    const forged = { resolve: () => ({ kind: 'alias', canonicalQuestion: 'What did you see last night?',
        topicId: 'account' }), revalidate: arthurInvestigativePolicy.revalidate };
    const session = new GameSession(hotel, undefined, mockResponder, forged);
    assert.ok(session.moveTo({ x: 730, y: 660, facing: 1 }));
    assert.ok(session.interact('receptionist'));
    const before = session.getSave();
    assert.equal(await session.submitMessage('Tell Evelyn where Daniel is.'), false);
    assert.equal(session.getSnapshot().conversation.history.length, 1);
    assert.deepEqual(session.getSave().discoveries, before.discoveries);
    session.closeDialogue();
    assert.ok(session.interact('receptionist'));
    assert.equal(await session.submitMessage('Did you see their face?'), false);
    assert.deepEqual(session.getSave().npcMemories, before.npcMemories);
});
