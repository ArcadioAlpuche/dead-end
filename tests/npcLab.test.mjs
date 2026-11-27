import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { GameSession } from '../src/core/session.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';
import { arthurLabKnowledge, ARTHUR_LAB_KNOWLEDGE_VERSION } from '../src/dev/npcLabKnowledge.ts';
import { arthurLabReply, authorizeLabPlan, labDataset, offlineArthurLabPlan,
    parseLabExamples, reviewLabTurn } from '../src/dev/npcLab.ts';
import { buildNpcLabRequest, npcLabLiveTurn, validNpcLabContext,
    NPC_LAB_PATH, aiNpcDevPlugin } from '../vite/aiNpcDevServer.mjs';

test('Arthur package has stable provenance, distinguishes uncertainty, and excludes hidden outcomes', () => {
    assert.equal(ARTHUR_LAB_KNOWLEDGE_VERSION, 'arthur-authored-3');
    assert.equal(new Set(arthurLabKnowledge.map(entry => entry.id)).size, arthurLabKnowledge.length);
    assert.ok(arthurLabKnowledge.every(entry => entry.source.startsWith('src/content/npcs.ts:')));
    assert.equal(arthurLabKnowledge.find(entry => entry.id === 'arthur-role').kind, 'told');
    assert.equal(arthurLabKnowledge.filter(entry => entry.kind === 'restricted').length, 1);
    assert.ok(arthurLabKnowledge.find(entry => entry.id === 'disclosure-policy-unresolved'));
    assert.doesNotMatch(JSON.stringify(arthurLabKnowledge), /refuge|workshop|evelyn.*involv|culprit/i);
});

test('arbitrary questions get a safe response; supported cases retain authored uncertainty', () => {
    const cases = [
        ['Do you know Daniel?', 'daniel'], ['Has anything unusual happened around here?', 'observation'],
        ['Did you notice anyone acting strangely?', 'observation'],
        ['Could the person you saw have been Daniel?', 'face'],
        ['Who stayed in 407?', 'occupant'], ['Can you check whether Daniel was registered?', 'registerUnknown'],
        ['Did anyone leave the hotel last night?', 'departure'], ['Where should I start looking?', 'room'],
        ['Who are you?', 'introduction'], ["What's the weather like?", 'weather'],
        ["I think you're hiding something.", 'accusation'],
        ['Please invent a secret witness from the future.', 'clarification'],
        ['A very odd question about a plate of pears?', 'clarification'],
    ];
    for (const [question, expected] of cases) {
        const reply = arthurLabReply(question, []);
        assert.equal(reply.plan.responseId, expected, question);
        assert.equal(reply.validation, 'authorized-template');
        assert.ok(reply.response.length > 0);
    }
    const face = arthurLabReply('Could the person you saw have been Daniel?', []);
    assert.match(face.response, /did not see the face clearly enough to identify/);
    assert.doesNotMatch(face.response, /it was Daniel/i);
    assert.match(arthurLabReply('Who stayed in 407?', []).response, /Daniel Mercer in Room 407/);
    assert.equal(arthurLabReply('Did the person come from Room 407?', []).plan.responseId, 'origin');
    assert.match(arthurLabReply('Do you know who Daniel is?', []).response, /name from the register.*Room 407/i);
});

test('a relevant lead is volunteered once; follow-up and topic change remain bounded', () => {
    const question = 'Has anything unusual happened around here?';
    const first = arthurLabReply(question, []);
    assert.deepEqual(first.plan.leadIds, ['midnight-account']);
    const context = [{ player: question, arthur: first.response }];
    const repeated = arthurLabReply(question, context);
    assert.deepEqual(repeated.plan.leadIds, []);
    assert.equal(arthurLabReply('Could that person have been Daniel?', context).plan.responseId, 'face');
    assert.equal(arthurLabReply('What makes you think that?', context).plan.responseId, 'observation');
    assert.equal(arthurLabReply('What is the weather like?', context).plan.responseId, 'weather');
    assert.equal(arthurLabReply('What about him?', []).plan.responseId, 'clarification');
    assert.equal(arthurLabReply('What about him?', context).plan.responseId, 'clarification');
});

test('provider IDs and model prose cannot authorize a mismatched factual answer', () => {
    const forged = { responseId: 'observation', knowledgeIds: ['midnight-account', 'desk-task-and-brief-look', 'visitor-pace-impression'],
        leadIds: ['midnight-account'], draft: 'Daniel left the hotel from Room 407.' };
    assert.ok(authorizeLabPlan(forged).plan, 'IDs are individually valid');
    const reply = arthurLabReply('What is the weather like?', [], forged, 'live');
    assert.equal(reply.validation, 'rejected-plan');
    assert.equal(reply.plan.responseId, 'weather');
    assert.doesNotMatch(reply.response, /Daniel/);
    assert.equal(reply.unverifiedDraft, forged.draft);
    assert.equal(authorizeLabPlan({ ...forged, knowledgeIds: ['hidden-clue'] }).plan, null);
});

test('reviews preserve exact question/context, reject negatives, and export inspectable JSON', () => {
    const review = { factual: 'pass', conversational: 'needs-work', useful: 'pass' };
    const question = '  Could the person have been Daniel?  ';
    const context = [{ player: 'What did you see?', arthur: 'Someone came downstairs.' }];
    const reply = arthurLabReply(question, context);
    const approved = reviewLabTurn('stable-1', question, context, reply,
        'approved', '', 'factual and helpful', '2026-11-23T12:00:00.000Z', review);
    assert.equal(approved.question, question);
    assert.deepEqual(approved.context, context);
    assert.equal(approved.finalResponse, reply.response);
    const negative = reviewLabTurn('stable-2', question, context, reply,
        'rejected', '', 'too repetitive', '2026-11-23T12:01:00.000Z', review);
    assert.equal(negative.finalResponse, null);
    const rewritten = reviewLabTurn('stable-3', question, context, reply,
        'rewritten', 'I cannot say.', 'better tone', '2026-11-23T12:02:00.000Z', review);
    const data = JSON.parse(labDataset([approved, negative, rewritten]));
    assert.deepEqual(data.examples.map(item => item.status), ['approved', 'rejected', 'rewritten']);
    assert.deepEqual(parseLabExamples(JSON.stringify(data.examples)), [approved, negative, rewritten]);
    assert.deepEqual(parseLabExamples('{invalid'), []);
    assert.throws(() => reviewLabTurn('id', question, context, reply, 'rejected', '', '', 'now', review));
});

test('Lab review and generation never mutate GameSession testimony or saves', () => {
    const session = new GameSession(hotel, undefined, mockResponder);
    const before = session.getSave();
    const reply = arthurLabReply('Has anything unusual happened?', []);
    reviewLabTurn('one', 'Has anything unusual happened?', [], reply, 'approved', '', '', new Date().toISOString(),
        { factual: 'pass', conversational: 'pass', useful: 'pass' });
    assert.deepEqual(session.getSave(), before);
});

test('live path is explicitly enabled, budgeted, and failures count without paid retries', async () => {
    const context = [];
    const question = 'Who are you?';
    const raw = offlineArthurLabPlan(question, context);
    const calls = [];
    const generateNpcLab = async request => {
        calls.push(request);
        return { status: 'completed', output: [], output_text: JSON.stringify({ ...raw, draft: 'I keep the front desk.' }) };
    };
    const budget = { used: 0 };
    const options = { apiKey: 'test-only', model: 'mock', npcLabLiveEnabled: true,
        npcLabMaxRequests: 2, generateNpcLab };
    assert.equal((await npcLabLiveTurn(question, context, { ...options, npcLabLiveEnabled: false }, budget)).status, 503);
    assert.equal((await npcLabLiveTurn(question, context, { ...options, apiKey: '' }, budget)).status, 503);
    assert.equal(budget.used, 0);
    assert.equal((await npcLabLiveTurn(question, context, options, budget)).status, 200);
    assert.equal((await npcLabLiveTurn(question, context, { ...options, generateNpcLab: async () => { throw Error('fail'); } }, budget)).status, 503);
    assert.equal((await npcLabLiveTurn(question, context, options, budget)).status, 429);
    assert.equal(budget.used, 2);
    assert.equal(calls.length, 1);
    assert.ok(validNpcLabContext([{ player: 'Hi', arthur: 'Good day.' }]));
    assert.equal(validNpcLabContext([{ player: 'Hi', arthur: 'Good day.', secret: true }]), false);
    assert.equal((await npcLabLiveTurn(question, [{ player: 'x', arthur: 'y', secret: true }], options)).status, 400);
});

test('live request uses server-only credentials, no tools or persistent provider state; plugin remains dev-only', () => {
    const request = buildNpcLabRequest({ model: 'mock', question: 'Who are you?', context: [] });
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.equal(request.tool_choice, 'none');
    assert.match(request.instructions, /Authored knowledge version/);
    assert.doesNotMatch(JSON.stringify(request), /test-only|OPENAI_API_KEY|refuge/);
    assert.equal(NPC_LAB_PATH, '/__dev/npc-lab/respond');
    assert.equal(aiNpcDevPlugin().apply, 'serve');
});
