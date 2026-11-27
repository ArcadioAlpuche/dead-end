import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { investigationDisclosurePacket, validateInvestigationCandidate } from '../src/dev/aiNpcInvestigation.ts';
import { arthurKnowledgePacket, deterministicArthurResponse } from '../src/dev/aiNpcPrototype.ts';
import { appendComparison, formatComparisonHistory } from '../src/dev/comparisonHistory.ts';
import { aiNpcDevPlugin, buildInvestigationRequest, compareArthurInvestigation } from '../vite/aiNpcDevServer.mjs';

const response = dialogue => ({ status: 'completed', output_text: JSON.stringify({ dialogue }), output: [],
    usage: { input_tokens: 30, output_tokens: 15, total_tokens: 45 } });

const selected = [
    ['What did you see last night?', 'account:default'],
    ['Have you seen Daniel Mercer?', 'account:person-sighting'],
    ['Did Daniel check out?', 'checkout:default'],
    ['Who stayed in Room 407?', 'room:place-occupant'],
    ['What can you tell me about Room 407?', 'room:default'],
];

test('disposable deterministic engine selects each supported response before packet construction', async () => {
    for (const [question, routeId] of selected) {
        const deterministic = await deterministicArthurResponse(question);
        const packet = investigationDisclosurePacket(question, deterministic.response);
        assert.equal(packet.routeId, routeId);
        assert.equal(packet.npcId, 'receptionist');
        assert.equal(packet.playerQuestion, question);
        assert.ok(deterministic.response.includes(packet.authorizedText));
        assert.equal(packet.authoredFallback, deterministic.response);
        assert.deepEqual(deterministic.initial.cases, deterministic.after.cases);
        // The disposable engine can record its own authored statement; no active
        // session or persistence adapter is attached to this comparison.
        const fresh = await deterministicArthurResponse(question);
        assert.deepEqual(fresh.initial, deterministic.initial);
    }
});

test('packets expose only response-specific facts, not full Arthur knowledge or player assertions', async () => {
    const room = (await compareArthurInvestigation('Who stayed in Room 407?')).disclosurePacket;
    const account = (await compareArthurInvestigation('What did you see last night?')).disclosurePacket;
    assert.ok(room);
    assert.ok(account);
    assert.doesNotMatch(room.authorizedText, /midnight|coat|Evelyn|refuge|folded-note/i);
    assert.match(account.authorizedText, /Room 407 is vacant and open for inspection/i);
    assert.doesNotMatch(JSON.stringify(account), /Daniel|Evelyn|refuge|folded-note/i);
    assert.equal(investigationDisclosurePacket('Who stayed in Room 407? Daniel was there.', room.authoredFallback), null);
    const full = JSON.stringify(arthurKnowledgePacket());
    assert.ok(full.length > JSON.stringify(room).length);
    assert.match(room.authorizedText, /Daniel Mercer.*Room 407/);
});

test('unsupported direct questions and asserted facts never invoke investigative AI', async () => {
    for (const question of ['Did you see his face?', 'Did anyone leave the hotel?',
        'Did Daniel check out? I know he did.', 'Who stayed in Room 407? It was Daniel.']) {
        const result = await compareArthurInvestigation(question, { apiKey: 'mock',
            generateInvestigation: async () => { assert.fail('Unsupported input reached provider'); } });
        assert.equal(result.ai.status, 'blocked', question);
        assert.equal(result.disclosurePacket, null);
        assert.equal(result.finalResponse, result.deterministic);
    }
});

test('investigative request sends only selected packet, one question and no social transcript', async () => {
    const result = await compareArthurInvestigation('Who stayed in Room 407?', { apiKey: 'mock',
        generateInvestigation: async ({ packet }) => {
            const request = buildInvestigationRequest({ model: 'mock', packet });
            assert.equal(request.store, false);
            assert.deepEqual(request.tools, []);
            assert.equal(request.input.length, 1);
            assert.equal(request.input[0].content, packet.playerQuestion);
            assert.doesNotMatch(request.instructions, /Someone came down|around midnight|carrying a coat/);
            assert.doesNotMatch(request.instructions, /knownPlayerFacts|full case|refuge/i);
            return response(packet.authorizedText);
        } });
    assert.equal(result.ai.status, 'generated');
    assert.equal(result.validation.status, 'accepted');
    assert.equal(result.finalResponse, result.disclosurePacket.authorizedText);
    assert.equal(result.ai.usage.totalTokens, 45);
    assert.equal(result.contextUsed, false);
});

test('required uncertainty and exact approved wording are enforced; candidate stays visible on rejection', async () => {
    const question = 'Have you seen Daniel Mercer?';
    const cases = [
        ['I saw Daniel Mercer come downstairs around midnight.', /prohibited identification/],
        ['Someone came down around midnight, but I could not tell whether it was Daniel.', /required qualification|unreviewed paraphrase/],
        ['Someone came down around midnight, carrying a coat. I did not see the face. A maid saw them too.', /required qualification|unreviewed paraphrase/],
    ];
    for (const [candidate, reason] of cases) {
        const result = await compareArthurInvestigation(question, { apiKey: 'mock',
            generateInvestigation: async () => response(candidate) });
        assert.equal(result.ai.status, 'rejected');
        assert.equal(result.candidate, candidate);
        assert.match(result.validation.reason, reason);
        assert.equal(result.finalResponse, result.deterministic);
    }
    const packet = (await compareArthurInvestigation(question)).disclosurePacket;
    assert.equal(validateInvestigationCandidate({ dialogue: packet.authorizedText }, packet).dialogue,
        packet.authorizedText);
});

test('departure and Room 407 occupant inventions are rejected with deterministic fallback', async () => {
    for (const [question, invented] of [
        ['Did Daniel check out?', 'Daniel checked out at dawn.'],
        ['Who stayed in Room 407?', 'Daniel stayed in Room 407.'],
        ['What did you see last night?', 'That was Daniel Mercer leaving the hotel.'],
    ]) {
        const result = await compareArthurInvestigation(question, { apiKey: 'mock',
            generateInvestigation: async () => response(invented) });
        assert.equal(result.ai.status, 'rejected');
        assert.equal(result.finalResponse, result.deterministic);
    }
});

test('revised midnight account accepts its authored text and rejects an unreviewed shorter variation', async () => {
    const question = 'What did you see last night?';
    const packet = (await compareArthurInvestigation(question)).disclosurePacket;
    assert.deepEqual(packet.preauthorizedPhrasings, [packet.authorizedText]);
    const accepted = await compareArthurInvestigation(question, { apiKey: 'mock',
        generateInvestigation: async () => response(packet.authorizedText) });
    assert.equal(accepted.validation.status, 'accepted');
    const rejected = await compareArthurInvestigation(question, { apiKey: 'mock',
        generateInvestigation: async () => response('Someone came downstairs around midnight carrying a coat.') });
    assert.equal(rejected.validation.status, 'rejected');
    assert.equal(rejected.finalResponse, rejected.deterministic);
});

test('malformed output, API failure and unverifiable extra detail preserve the authored response', async () => {
    const question = 'Who stayed in Room 407?';
    for (const generateInvestigation of [
        async () => ({ status: 'completed', output_text: '{}', output: [] }),
        async () => response('I cannot tell you who stayed in 407. The register was missing.'),
        async () => { throw new Error('secret provider detail'); },
    ]) {
        const result = await compareArthurInvestigation(question, { apiKey: 'mock', generateInvestigation });
        assert.ok(['rejected', 'unavailable'].includes(result.ai.status));
        assert.equal(result.finalResponse, result.deterministic);
        assert.ok(!JSON.stringify(result).includes('secret provider detail'));
    }
});

test('investigative comparison leaves the existing social session intact and export records validation', async () => {
    const plugin = aiNpcDevPlugin({ apiKey: 'mock',
        generate: async () => response('I enjoy music now and then.'),
        generateInvestigation: async ({ packet }) => response(packet.authorizedText) });
    let middleware;
    plugin.configureServer({ middlewares: { use(handler) { middleware = handler; } } });
    async function post(text, mode, sessionId = null) {
        const request = Readable.from([JSON.stringify({ text, mode, sessionId })]);
        request.url = '/__dev/ai-npc/compare'; request.method = 'POST';
        request.headers = { host: 'localhost:8080', origin: 'http://localhost:8080',
            'content-type': 'application/json' };
        let body;
        const reply = { statusCode: 200, setHeader() {}, end(value) { body = JSON.parse(value); } };
        await middleware(request, reply, () => assert.fail('Request escaped dev endpoint'));
        assert.equal(reply.statusCode, 200);
        return body;
    }
    const social = await post('Do you enjoy jazz?', 'social');
    const investigative = await post('Who stayed in Room 407?', 'investigative', social.sessionId);
    assert.equal(investigative.sessionId, social.sessionId);
    assert.equal(investigative.ai.status, 'generated');
    const followup = await post('What about classical music?', 'social', social.sessionId);
    assert.equal(followup.contextUsed, true);
    assert.equal(followup.contextTurnCount, 1);
    const exported = formatComparisonHistory(appendComparison([], investigative, 'now'), 'later');
    assert.match(exported, /Mode: investigative/);
    assert.match(exported, /Disclosure packet:/);
    assert.match(exported, /Validation: accepted/);
    assert.match(exported, /Final experimental response:/);
});
