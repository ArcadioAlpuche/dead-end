import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { GameSession } from '../src/core/session.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';
import { arthurInvestigativePolicy } from '../src/conversation/arthurInvestigativeRoutes.ts';
import { createArthurGameplayAssistant } from '../src/conversation/arthurGameplayAssistant.ts';
import { intentContextSnapshot } from '../src/dev/aiNpcIntentRecognition.ts';
import { AI_NPC_GAMEPLAY_CLASSIFY_PATH, aiNpcDevPlugin, classifyArthurGameplay,
    validGameplayContextSnapshot } from '../vite/aiNpcDevServer.mjs';

const proposal = (intent, subject = 'midnight-visitor', assertion = 'none', usesContext = true) =>
    ({ intent, subject, assertion, usesContext, ambiguous: false });
const accountProposal = proposal('account-observation', 'none', 'none', false);
const faceMismatch = proposal('visitor-face');

function open(assistant) {
    const session = new GameSession(hotel, undefined, mockResponder, arthurInvestigativePolicy, assistant);
    assert.ok(session.moveTo({ x: 730, y: 660, facing: 1 }));
    assert.ok(session.interact('receptionist'));
    return session;
}
function withProposals(proposals) {
    const requests = [];
    const assistant = createArthurGameplayAssistant(async (url, init) => {
        requests.push({ url, body: JSON.parse(init.body) });
        const next = proposals.shift();
        return next instanceof Response ? next : new Response(JSON.stringify({ proposal: next }), { status: 200 });
    });
    return { assistant, requests };
}
const last = session => session.getSnapshot().conversation.history.at(-1).text;

test('recognized authored routes and protected actions never request classification', async () => {
    const { assistant, requests } = withProposals([]);
    const session = open(assistant);
    assert.equal(await session.submitMessage('What did you see last night?'), true);
    assert.equal(await session.submitMessage('Did you see their face?'), true);
    assert.equal(await session.submitMessage('Tell Evelyn where Daniel is.'), false);
    assert.equal(await session.submitMessage('I accuse you.'), true);
    assert.deepEqual(requests, []);
    assert.deepEqual(session.getSave().discoveries.map(item => item.id), ['receptionist-midnight-account-v3']);
});

test('assisted paraphrase and Phase 5F bounded recovery use authored text and exact-once testimony', async () => {
    const { assistant, requests } = withProposals([accountProposal, faceMismatch]);
    const session = open(assistant);
    assert.equal(await session.submitMessage('Did you notice anybody last night?'), true);
    assert.match(last(session), /Around midnight.*stairway.*coat.*moving quickly/);
    assert.equal(requests[0].url, AI_NPC_GAMEPLAY_CLASSIFY_PATH);
    assert.deepEqual(requests[0].body.contextSnapshot, intentContextSnapshot(null));
    const firstDiscovery = session.getSave().discoveries[0];
    assert.equal(firstDiscovery.id, 'receptionist-midnight-account-v3');
    assert.equal(await session.submitMessage('Did you recognize their face?'), true);
    assert.equal(last(session), '“It could have been Daniel Mercer, but I did not see the face clearly enough to identify the person.”');
    assert.equal(requests[1].body.contextSnapshot.authorizedReferents[0].id, 'bellweather-midnight-visitor');
    assert.deepEqual(session.getSave().discoveries, [firstDiscovery]);
    assert.equal(session.getSave().npcMemories.filter(event => event.kind === 'statement').length, 1);
});

test('incompatible intent, wrong referent, unsupported claims and ambiguity remain clarifications', async () => {
    const { assistant, requests } = withProposals([
        proposal('visitor-origin', 'room-407', 'location'), proposal('visitor-identity', 'daniel-mercer'),
    ]);
    const session = open(assistant);
    assert.equal(await session.submitMessage('What did you see last night?'), true);
    const before = session.getSave();
    assert.equal(await session.submitMessage('Did you recognize their face?'), false);
    assert.equal(await session.submitMessage('Are you sure you didn’t recognize them?'), false);
    assert.equal(await session.submitMessage('Did someone come through the lobby last night?'), false);
    assert.equal(await session.submitMessage('Did you actually see anyone leave the hotel?'), false);
    assert.equal(await session.submitMessage('Were they staying in Room 407?'), false);
    assert.equal(await session.submitMessage('What about him?'), true);
    assert.match(last(session), /only looked up briefly/);
    assert.equal(await session.submitMessage('Did you see their face?'), true);
    assert.equal(last(session), '“I only looked up briefly and did not get a clear view of their face.”', 'Rejected proposals did not damage authorized context');
    assert.equal(requests.length, 2);
    assert.deepEqual(session.getSave().discoveries, before.discoveries);
    assert.deepEqual(session.getSave().npcIdentities, before.npcIdentities);
    assert.equal(await session.submitMessage('You said the person came from Room 407.'), true);
    assert.match(last(session), /I did not say which room/);
    assert.deepEqual(session.getSave().discoveries, before.discoveries);
});

test('a Daniel question does not let an ambiguous pronoun acquire the unknown visitor', async () => {
    const { assistant, requests } = withProposals([]);
    const session = open(assistant);
    assert.equal(await session.submitMessage('Have you seen Daniel Mercer?'), true);
    assert.equal(await session.submitMessage('What about him?'), true);
    assert.match(last(session), /Who do you mean/);
    assert.equal(requests.length, 0);
    assert.equal(session.getSave().discoveries.length, 0);
});

test('malformed responses, HTTP failures, timeout and provider failure release pending input', async () => {
    for (const answer of [
        new Response('not json', { status: 200 }),
        new Response(JSON.stringify({ error: 'unavailable' }), { status: 503 }),
        new Response(JSON.stringify({ proposal: { ...accountProposal, routeId: 'secret' } }), { status: 200 }),
    ]) {
        const { assistant } = withProposals([answer]);
        const session = open(assistant);
        assert.equal(await session.submitMessage('Did you notice anybody last night?'), false);
        assert.equal(session.getSnapshot().conversation.pending, false);
        assert.match(session.getSnapshot().conversation.error, /Not sent/);
        assert.equal(session.getSnapshot().conversation.history.length, 1);
        assert.equal(await session.submitMessage('What did you see last night?'), true);
    }
    const failed = open({ propose: async () => { throw new Error('provider secret'); }, authorize: async () => assert.fail() });
    assert.equal(await failed.submitMessage('Did you notice anybody last night?'), false);
    assert.doesNotMatch(failed.getSnapshot().conversation.error, /provider secret/);
    assert.equal(failed.getSnapshot().conversation.pending, false);
    const timedOut = open(createArthurGameplayAssistant(async () => { throw new DOMException('Timed out', 'AbortError'); }));
    assert.equal(await timedOut.submitMessage('Did you notice anybody last night?'), false);
    assert.equal(timedOut.getSnapshot().conversation.pending, false);
});

test('closing or replacing a session discards late proposals and prevents duplicate or reordered turns', async () => {
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    const assistant = { propose: async () => delayed, authorize: async () => assert.fail('stale proposal must not authorize') };
    const session = open(assistant);
    const pending = session.submitMessage('Did you notice anybody last night?');
    assert.equal(session.getSnapshot().conversation.pending, true);
    assert.equal(await session.submitMessage('What did you see last night?'), false, 'Concurrent submission stays blocked');
    session.closeDialogue();
    assert.equal(session.isBlocked(), false);
    release(accountProposal);
    assert.equal(await pending, false);
    assert.equal(session.getSnapshot().conversation, null);
    assert.equal(session.getSave().discoveries.length, 0);
    assert.ok(session.interact('receptionist'));
    assert.equal(session.getSnapshot().conversation.history.length, 1);
    const second = session.submitMessage('Did you notice anybody last night?');
    session.dispose(); // Runtime does this before load, restart, or session replacement.
    assert.equal(await second, false);
    assert.equal(session.getSave().discoveries.length, 0);
});

test('active core rejects a fabricated or stale authored decision even after a classifier proposal', async () => {
    const assistant = { propose: async () => accountProposal, authorize: async request => ({
        npcId: request.npcId, question: request.question, canonicalQuestion: 'What did you see last night?',
        routeId: 'account:default', responseId: 'receptionist:account:default', authorizedText: 'Daniel left the hotel.',
    }) };
    const session = open(assistant);
    assert.equal(await session.submitMessage('Did you notice anybody last night?'), false);
    assert.equal(session.getSave().discoveries.length, 0);
    assert.equal(session.getSnapshot().conversation.history.length, 1);
});

test('development classification endpoint returns proposals only, validates context and has no production plugin', async () => {
    const snapshot = intentContextSnapshot(null);
    assert.equal(validGameplayContextSnapshot(snapshot), true);
    assert.equal(validGameplayContextSnapshot({ ...snapshot, secret: 'hidden' }), false);
    assert.equal(validGameplayContextSnapshot({ ...snapshot, authorizedReferents: [{ id: 'hidden', kind: 'person' }] }), false);
    const unavailable = await classifyArthurGameplay('Did you notice anybody last night?', snapshot);
    assert.equal(unavailable.status, 503);
    const mocked = await classifyArthurGameplay('Did you notice anybody last night?', snapshot, {
        apiKey: 'offline-mock', generateIntent: async () => ({ status: 'completed',
            output_text: JSON.stringify(accountProposal), output: [] }),
    });
    assert.deepEqual(mocked, { status: 200, body: { proposal: accountProposal } });
    assert.equal(JSON.stringify(mocked).includes('responseId'), false);
    assert.equal((await classifyArthurGameplay('x', snapshot, { apiKey: 'offline-mock',
        generateIntent: async () => ({ status: 'completed', output_text: '{', output: [] }) })).status, 502);
    assert.equal((await classifyArthurGameplay('x', snapshot, { apiKey: 'offline-mock',
        generateIntent: async () => { throw new Error('do not expose this'); } })).status, 503);
    assert.equal(aiNpcDevPlugin().apply, 'serve');
});
