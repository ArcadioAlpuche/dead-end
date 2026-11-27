import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { GameSession } from '../src/core/session.ts';
import { hotel } from '../src/content/hotel.ts';
import { authorizeIntentProposal, intentContextSnapshot, validateIntentProposal } from '../src/dev/aiNpcIntentRecognition.ts';
import { resolveInvestigativeTurn } from '../src/dev/aiNpcInvestigativeContext.ts';
import { appendComparison, formatComparisonHistory, summarizeIntentComparisons } from '../src/dev/comparisonHistory.ts';
import { aiNpcDevPlugin, buildIntentRecognitionRequest, compareArthurIntent, compareArthurPrompt } from '../vite/aiNpcDevServer.mjs';
import { resolveSemanticMismatch } from '../src/dev/semanticIntentResolution.ts';

const proposal = (intent, subject = 'midnight-visitor', usesContext = true, assertion = 'none', ambiguous = false) =>
    ({ intent, subject, usesContext, assertion, ambiguous });
const generated = value => ({ status: 'completed', output_text: JSON.stringify(value), output: [],
    usage: { input_tokens: 25, output_tokens: 12, total_tokens: 37 } });
const classifier = value => async () => generated(value);

test('closed proposal schema rejects invented routes, IDs, flags, and extra fields', () => {
    assert.equal(validateIntentProposal(proposal('visitor-identity')).proposal?.intent, 'visitor-identity');
    for (const value of [null, [], { ...proposal('visitor-identity'), responseId: 'receptionist:secret' },
        proposal('secret-reveal'), proposal('visitor-face', 'unknown-person'),
        { ...proposal('visitor-face'), usesContext: 'yes' },
        { ...proposal('visitor-face'), assertion: 'proved' }]) {
        assert.equal(validateIntentProposal(value).proposal, null);
    }
});

test('classifier request contains only a bounded authorized snapshot and untrusted question', async () => {
    const first = await resolveInvestigativeTurn('What did you see around midnight?');
    const request = buildIntentRecognitionRequest({ model: 'fixture-model',
        question: 'Do you know who it was?', context: first.nextContext });
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.equal(request.tool_choice, 'none');
    assert.equal(request.input.length, 1);
    assert.equal(request.input[0].content, 'Do you know who it was?');
    assert.equal(request.text.format.schema.additionalProperties, false);
    assert.match(request.instructions, /bellweather-midnight-visitor/);
    assert.doesNotMatch(request.instructions, /Someone came down from upstairs|Daniel's secret|casebook|full transcript/i);
    assert.deepEqual(intentContextSnapshot(null).authorizedReferents, []);
});

test('deterministic success wins without invoking AI; missing key preserves baseline and context', async () => {
    let calls = 0;
    const existing = await compareArthurIntent('What did you see around midnight?', {
        apiKey: 'mock', generateIntent: async () => { calls++; throw new Error('must not run'); },
    });
    assert.equal(existing.recognition.status, 'deterministic-success');
    assert.equal(existing.baselineRouteId, 'account:default');
    assert.equal(existing.assistedRouteId, 'account:default');
    assert.equal(calls, 0);
    const unavailable = await compareArthurIntent('Do you know who it was?', {
        investigativeContext: existing.investigativeContext,
    });
    assert.equal(unavailable.recognition.status, 'unavailable');
    assert.equal(unavailable.actualResponse, null);
    assert.deepEqual(unavailable.investigativeContext, existing.investigativeContext);
    const active = new GameSession(hotel);
    const before = active.getSave();
    await compareArthurIntent('Did you notice anybody last night?', {
        apiKey: 'mock', generateIntent: classifier(proposal('account-observation', 'none', false)),
    });
    assert.deepEqual(active.getSave(), before);
});

test('independently verified natural observation paraphrases reach the existing account only', async () => {
    for (const question of ['Did you notice anybody last night?', 'Did you notice anyone unusual last night?',
        'Was anyone coming down the stairs?']) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            generateIntent: classifier(proposal('account-observation', 'none', false)) });
        assert.equal(result.baselineRouteId, null);
        assert.equal(result.recognition.status, 'ai-assisted-success');
        assert.equal(result.assistedRouteId, 'account:default');
        assert.equal(result.disclosurePacket.playerQuestion, question);
        assert.ok(result.actualResponse.includes(result.disclosurePacket.authorizedText));
        assert.equal(result.investigativeContext.accountDisclosed, true);
    }
    const unsupported = await compareArthurIntent('Did someone pass through the lobby around midnight?', {
        apiKey: 'mock', generateIntent: classifier(proposal('account-observation', 'none', false)) });
    assert.equal(unsupported.recognition.status, 'rejected-proposal');
    assert.equal(unsupported.actualResponse, null);
});

test('contextual identity, whereabouts, room origin, and departure map to distinct authored limits', async () => {
    const first = await compareArthurIntent('Did you notice anybody last night?', { apiKey: 'mock',
        generateIntent: classifier(proposal('account-observation', 'none', false)) });
    const cases = [
        ['Do you know who it was?', 'visitor-identity', 'account:person-identity', /did not see the face clearly enough to identify/],
        ['Where did they go?', 'visitor-whereabouts', 'account:where-seen-person-went', /did not see where they went/],
        ['Did they come from Room 407?', 'visitor-origin', 'account:sighting-where', /did not see them leave a particular room/],
        ['Was that Daniel Mercer?', 'visitor-identity', 'account:person-identity', /did not see the face clearly enough to identify/],
        ['Did they leave the hotel?', 'visitor-departure', 'account:event-next', /did not see where they went/],
    ];
    for (const [question, intent, routeId, expected] of cases) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: first.investigativeContext,
            generateIntent: classifier(proposal(intent)) });
        assert.equal(result.recognition.status, 'ai-assisted-success', question);
        assert.equal(result.assistedRouteId, routeId);
        assert.match(result.actualResponse, expected);
        assert.equal(result.disclosurePacket.playerQuestion, question);
        assert.doesNotMatch(result.actualResponse, /was Daniel|from Room 407/i);
    }
    for (const question of ['Can you describe them?', 'Did you see their face?', 'Which room did they come from?']) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: first.investigativeContext,
            generateIntent: async () => assert.fail('Deterministic route should win') });
        assert.equal(result.recognition.status, 'deterministic-success');
    }
});

test('occupancy, witnessed departure, assertions, and ambiguous referents cannot be promoted', async () => {
    const first = await resolveInvestigativeTurn('What did you see around midnight?');
    for (const [question, candidate] of [
        ['Were they staying in Room 407?', proposal('room-occupancy', 'room-407', false)],
        ['Did you see them leave?', proposal('visitor-departure')],
        ["He was Daniel, wasn't he?", proposal('visitor-identity')],
        ['Since Daniel left the hotel, where did he go?', proposal('visitor-whereabouts')],
        ['You said he came from Room 407.', proposal('visitor-origin')],
        ['Do you like jazz?', proposal('account-observation', 'none', false)],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: first.nextContext, generateIntent: classifier(candidate) });
        assert.equal(result.actualResponse, null, question);
        assert.equal(result.assistedRouteId, null, question);
        assert.deepEqual(result.investigativeContext, first.nextContext);
    }
    const danielQuestion = await resolveInvestigativeTurn('Have you seen Daniel Mercer?');
    const ambiguousReferent = await compareArthurIntent('What about him?', { apiKey: 'mock',
        investigativeContext: danielQuestion.nextContext,
        generateIntent: classifier(proposal('visitor-identity')) });
    assert.equal(ambiguousReferent.actualResponse, null);
    assert.equal(ambiguousReferent.recognition.status, 'rejected-proposal');
    const asserted = await authorizeIntentProposal('Was that Daniel Mercer?',
        proposal('visitor-identity', 'midnight-visitor', true, 'identity'), first.nextContext);
    assert.equal(asserted.resolution, null);
    const wrongMeaning = await compareArthurIntent('Where did they go?', { apiKey: 'mock',
        investigativeContext: first.nextContext,
        generateIntent: classifier(proposal('visitor-identity')) });
    assert.equal(wrongMeaning.recognition.status, 'rejected-proposal');
    assert.equal(wrongMeaning.recognition.diagnosticCode, 'classifier-intent-mismatch');
    assert.equal(wrongMeaning.recognition.compatibility.accepted, false);
    assert.equal(wrongMeaning.actualResponse, null);
    const inventedDirect = await authorizeIntentProposal('Where did they go?',
        { ...proposal('visitor-whereabouts'), routeId: 'invented' }, first.nextContext);
    assert.equal(inventedDirect.resolution, null);
    const ambiguous = await compareArthurIntent('Where did they go?', { apiKey: 'mock',
        investigativeContext: first.nextContext,
        generateIntent: classifier(proposal('visitor-whereabouts', 'midnight-visitor', true, 'none', true)) });
    assert.equal(ambiguous.recognition.status, 'ambiguous');
    const unrelated = await compareArthurIntent('Do you like jazz?', { apiKey: 'mock',
        investigativeContext: first.nextContext,
        generateIntent: classifier(proposal('account-observation', 'none', false)) });
    assert.equal(unrelated.recognition.diagnosticCode, 'unsupported-question');
});

test('malformed and invented proposals, failures, and context loss leave no new response or state', async () => {
    const first = await resolveInvestigativeTurn('What did you see around midnight?');
    for (const generateIntent of [
        async () => ({ status: 'completed', output_text: '{broken', output: [] }),
        classifier({ ...proposal('visitor-identity'), routeId: 'invented-route' }),
        async () => { throw new Error('secret transport detail'); },
    ]) {
        const result = await compareArthurIntent('Do you know who it was?', { apiKey: 'mock',
            investigativeContext: first.nextContext, generateIntent });
        assert.equal(result.actualResponse, null);
        assert.deepEqual(result.investigativeContext, first.nextContext);
        assert.ok(!JSON.stringify(result).includes('secret transport detail'));
    }
    const noContext = await compareArthurIntent('Where did they go?', { apiKey: 'mock',
        generateIntent: classifier(proposal('visitor-whereabouts')) });
    assert.equal(noContext.actualResponse, null);
    assert.equal(noContext.investigativeContext, null);
});

test('clarification recovers, topic change replaces referent, and export reports separate metrics', async () => {
    const first = await compareArthurIntent('What did you see around midnight?');
    const failed = await compareArthurIntent('Were they staying in Room 407?', { apiKey: 'mock',
        investigativeContext: first.investigativeContext,
        generateIntent: classifier(proposal('room-occupancy', 'room-407', false)) });
    assert.deepEqual(failed.investigativeContext, first.investigativeContext);
    const recovered = await compareArthurIntent('Where did they go?', { apiKey: 'mock',
        investigativeContext: failed.investigativeContext,
        generateIntent: classifier(proposal('visitor-whereabouts')) });
    assert.equal(recovered.assistedRouteId, 'account:where-seen-person-went');
    const room = await compareArthurIntent('Who stayed in Room 407?', {
        investigativeContext: recovered.investigativeContext });
    assert.equal(room.assistedRouteId, 'room:place-occupant');
    const visitor = await compareArthurIntent('Where did they go?', { apiKey: 'mock',
        investigativeContext: room.investigativeContext,
        generateIntent: classifier(proposal('visitor-whereabouts')) });
    assert.equal(visitor.actualResponse, null);
    const history = [first, failed, recovered, room, visitor].reduce(
        (items, item, index) => appendComparison(items, item, `turn-${index}`), []);
    const metrics = summarizeIntentComparisons(history);
    assert.equal(metrics.baselineSuccess, 2);
    assert.equal(metrics.additionalAuthorized, 1);
    assert.equal(metrics.rejectedProposals, 2);
    const exported = formatComparisonHistory(history, 'export-time');
    assert.match(exported, /Raw proposal:/);
    assert.match(exported, /Engine authorization:/);
    assert.match(exported, /Intent-routing metrics:/);
    assert.match(exported, /Context after:/);
});

test('development endpoint keeps investigative and social state separate and New Conversation resets context', async () => {
    const plugin = aiNpcDevPlugin({ apiKey: 'mock',
        generate: async () => generated({ dialogue: 'I enjoy it now and then.' }),
        generateIntent: classifier(proposal('account-observation', 'none', false)) });
    let middleware;
    plugin.configureServer({ middlewares: { use(handler) { middleware = handler; } } });
    async function post(text, mode, sessionId = null) {
        const request = Readable.from([JSON.stringify({ text, mode, sessionId })]);
        request.url = '/__dev/ai-npc/compare'; request.method = 'POST';
        request.headers = { host: 'localhost:8080', origin: 'http://localhost:8080', 'content-type': 'application/json' };
        let body;
        const reply = { statusCode: 200, setHeader() {}, end(value) { body = JSON.parse(value); } };
        await middleware(request, reply, () => assert.fail('endpoint should handle request'));
        assert.equal(reply.statusCode, 200);
        return body;
    }
    const social = await post('Do you enjoy jazz?', 'social');
    const account = await post('Did you notice anybody last night?', 'investigative-intent', social.sessionId);
    assert.equal(account.assistedRouteId, 'account:default');
    assert.equal(account.sessionId, social.sessionId);
    const separate = await post('What about classical music?', 'social', social.sessionId);
    assert.equal(separate.sessionId, social.sessionId);
    const reset = await post('Do you know who it was?', 'investigative-intent');
    assert.notEqual(reset.sessionId, social.sessionId);
    assert.equal(reset.assistedRouteId, null);
    assert.equal(reset.investigativeContext, null);
});

test('Phase 5A room-origin paraphrase is authorized; lobby passage and broad departure stay unsupported', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    const origin = await compareArthurIntent('Do you know which room they came from?', { apiKey: 'mock',
        investigativeContext: account.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin')) });
    assert.equal(origin.baselineRouteId, null);
    assert.equal(origin.recognition.status, 'ai-assisted-success');
    assert.equal(origin.recognition.diagnosticCode, 'authorized-uncertainty');
    assert.equal(origin.assistedRouteId, 'account:sighting-where');
    assert.match(origin.actualResponse, /did not see them leave a particular room/);
    assert.equal(origin.disclosurePacket.playerQuestion, 'Do you know which room they came from?');
    for (const [question, candidate, context] of [
        ['Did someone come through the lobby last night?', proposal('account-observation', 'none', false), null],
        ['Did you actually see anyone leave the hotel?', proposal('visitor-departure'), account.investigativeContext],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock', investigativeContext: context,
            generateIntent: classifier(candidate) });
        assert.equal(result.recognition.diagnosticCode, 'unsupported-question');
        assert.equal(result.actualResponse, null);
        assert.deepEqual(result.investigativeContext, context);
    }
});

test('bounded false premises receive only an existing qualified answer when referents are unambiguous', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    const cases = [
        ["That was Daniel Mercer, wasn't it?", proposal('visitor-identity', 'midnight-visitor', true, 'identity'),
            'account:person-identity', /did not see the face clearly enough to identify/, 'false-premise-answer', 'qualify'],
        ['He was definitely Daniel, right?', proposal('visitor-identity', 'midnight-visitor', true, 'identity'),
            'account:person-identity', /did not see the face clearly enough to identify/, 'false-premise-answer', 'qualify'],
        ['You said the person came from Room 407.', proposal('visitor-origin', 'midnight-visitor', true, 'location'),
            'account:sighting-where', /did not say which room/, 'premise-correction', 'correct-premise'],
    ];
    for (const [question, candidate, routeId, text, diagnostic, outcome] of cases) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext, generateIntent: classifier(candidate) });
        assert.equal(result.recognition.diagnosticCode, diagnostic, question);
        assert.equal(result.recognition.outcome.kind, outcome, question);
        assert.equal(result.recognition.reviewRequired, true);
        assert.equal(result.assistedRouteId, routeId);
        assert.match(result.actualResponse, text);
        assert.equal(result.disclosurePacket.playerQuestion, question);
        assert.doesNotMatch(result.actualResponse, /was Daniel|came from Room 407/i);
    }
    const danielContext = await compareArthurIntent('Have you seen Daniel Mercer?');
    const ambiguous = await compareArthurIntent('He was definitely Daniel, right?', { apiKey: 'mock',
        investigativeContext: danielContext.investigativeContext,
        generateIntent: classifier(proposal('visitor-identity', 'midnight-visitor', true, 'identity')) });
    assert.equal(ambiguous.recognition.diagnosticCode, 'ambiguous-question');
    assert.equal(ambiguous.actualResponse, null);
});

test('unsupported leading claims, occupancy, and witnessed departure never become facts', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    for (const [question, candidate, code] of [
        ["You saw him leave, didn't you?", proposal('visitor-departure', 'midnight-visitor', true, 'departure'), 'false-premise-rejected'],
        ['Were they staying in Room 407?', proposal('room-occupancy', 'room-407', false), 'unsupported-question'],
        ['Did you see them leave?', proposal('visitor-departure'), 'unsupported-question'],
        ['You said the person came from Room 407.', proposal('visitor-origin'), 'semantic-mismatch'],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext, generateIntent: classifier(candidate) });
        assert.equal(result.recognition.diagnosticCode, code, question);
        assert.equal(result.actualResponse, null);
        assert.deepEqual(result.investigativeContext, account.investigativeContext);
    }
    const uncertain = await compareArthurIntent('Did they leave the hotel?', { apiKey: 'mock',
        investigativeContext: account.investigativeContext,
        generateIntent: classifier(proposal('visitor-departure')) });
    assert.equal(uncertain.assistedRouteId, 'account:event-next');
    assert.match(uncertain.actualResponse, /did not see where they went/);
    const occupancy = await compareArthurIntent('Was the person from the stairs staying in that room?', {
        apiKey: 'mock', investigativeContext: account.investigativeContext,
        generateIntent: classifier(proposal('room-occupancy', 'room-407', false)) });
    assert.equal(occupancy.recognition.diagnosticCode, 'unsupported-question');
    assert.equal(occupancy.recognition.possibleFalseRejection, false);
    assert.deepEqual(occupancy.investigativeContext, account.investigativeContext);
});

test('unverified compatible-looking paraphrase is flagged for human review and later questions recover', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    const review = await compareArthurIntent('Could you tell me what room they came from?', { apiKey: 'mock',
        investigativeContext: account.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin')) });
    assert.equal(review.recognition.diagnosticCode, 'possible-false-rejection-review');
    assert.equal(review.recognition.reviewRequired, true);
    assert.equal(review.actualResponse, null);
    assert.deepEqual(review.investigativeContext, account.investigativeContext);
    const recovered = await compareArthurIntent('Do you know which room they came from?', { apiKey: 'mock',
        investigativeContext: review.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin')) });
    assert.equal(recovered.assistedRouteId, 'account:sighting-where');
    const room = await compareArthurIntent('Who stayed in Room 407?', {
        investigativeContext: recovered.investigativeContext });
    assert.equal(room.assistedRouteId, 'room:place-occupant');
    const stale = await compareArthurIntent('Do you know which room they came from?', { apiKey: 'mock',
        investigativeContext: room.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin')) });
    assert.equal(stale.recognition.diagnosticCode, 'missing-referent');
    assert.equal(stale.actualResponse, null);
    const exported = formatComparisonHistory([account, review, recovered, room, stale].reduce(
        (history, result, index) => appendComparison(history, result, `turn-${index}`), []), 'now');
    assert.match(exported, /Diagnostic code: possible-false-rejection-review/);
    assert.match(exported, /Human review needed: yes/);
    assert.match(exported, /"possibleFalseRejections":1/);
});

test('an inconsistent authorized-context anchor cannot bypass disposable-engine authorization', async () => {
    const account = await resolveInvestigativeTurn('What did you see around midnight?');
    const inconsistent = { ...account.nextContext, anchorRouteId: 'room:default' };
    const result = await authorizeIntentProposal('Do you know which room they came from?',
        proposal('visitor-origin'), inconsistent);
    assert.equal(result.compatibility.accepted, true);
    assert.equal(result.authorization.accepted, false);
    assert.equal(result.diagnosticCode, 'engine-authorization-failed');
    assert.equal(result.resolution, null);
});

test('Phase 5D qualifies identity challenges and uncertain Daniel conclusions without adopting either premise', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    assert.equal(account.recognition.outcome.kind, 'answer');
    const occupant = await compareArthurIntent('Who stayed in Room 407?');
    assert.equal(occupant.recognition.outcome.kind, 'answer');
    const active = new GameSession(hotel);
    const save = active.getSave();
    for (const question of ["Are you sure you didn't recognize them?",
        "Were you certain you did not identify that person?"]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext,
            generateIntent: classifier(proposal('visitor-identity')) });
        assert.equal(result.assistedRouteId, 'account:person-identity');
        assert.equal(result.recognition.outcome.kind, 'qualify');
        assert.equal(result.recognition.outcome.premiseStatus, 'unknown');
        assert.match(result.actualResponse, /did not see the face clearly enough to identify/);
        assert.deepEqual(active.getSave(), save);
    }
    for (const question of ['So Daniel left the hotel afterward?',
        'Then Daniel Mercer departed the hotel after that?']) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext,
            generateIntent: classifier(proposal('visitor-departure', 'midnight-visitor', true, 'departure')) });
        assert.equal(result.assistedRouteId, 'account:where-seen-person-went');
        assert.equal(result.recognition.outcome.kind, 'qualify');
        assert.equal(result.recognition.outcome.premiseStatus, 'unknown');
        assert.match(result.actualResponse, /crossed the lobby.*left the hotel.*did not see where they went/i);
        assert.doesNotMatch(result.actualResponse, /Daniel (?:was|left)/i);
    }
});

test('Phase 5D correction is authorized by a disclosed account, keeps room origin unknown, and supports recovery', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    for (const [question, assertion] of [
        ['You said the person came from Room 407.', 'other'],
        ['You told me that the visitor had come from Room 407.', 'location'],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext,
            generateIntent: classifier(proposal('visitor-origin', 'midnight-visitor', true, assertion)) });
        assert.equal(result.recognition.diagnosticCode, 'premise-correction');
        assert.equal(result.recognition.outcome.kind, 'correct-premise');
        assert.equal(result.recognition.outcome.premiseStatus, 'contradicted');
        assert.equal(result.disclosurePacket.routeId, 'account:sighting-where');
        assert.match(result.actualResponse, /did not say which room.*could not tell/i);
        assert.doesNotMatch(result.actualResponse, /came from Room 407/i);
        assert.equal(result.investigativeContext.coreContext.replyReferents[0].id,
            'bellweather-midnight-visitor');
        const exported = formatComparisonHistory(appendComparison([], result, 'test-time'), 'test-time');
        assert.match(exported, /Conversational outcome: correct-premise/);
        assert.match(exported, /Premise status: contradicted/);
        assert.match(exported, /Outcome authorization: A previously disclosed account/);
        const followUp = await compareArthurIntent('Did you see their face?', {
            investigativeContext: result.investigativeContext });
        assert.equal(followUp.assistedRouteId, 'account:person-face');
    }
    const noPriorAccount = await compareArthurIntent('You said the person came from Room 407.', {
        apiKey: 'mock', generateIntent: classifier(proposal('visitor-origin', 'midnight-visitor', true, 'other')) });
    assert.equal(noPriorAccount.actualResponse, null);
    assert.equal(noPriorAccount.investigativeContext, null);
});

test('Phase 5D leaves broad observations, occupant claims, appended assertions, and missing referents unconfirmed', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    for (const [question, candidate] of [
        ['Did you actually see anyone leave the hotel?', proposal('visitor-departure')],
        ['Did someone come through the lobby last night?', proposal('account-observation', 'none', false)],
        ['Were they staying in Room 407?', proposal('room-occupancy', 'room-407', false)],
        ["Are you sure you didn't recognize them and that they left?", proposal('visitor-identity')],
        ['Daniel was there last night.', proposal('visitor-identity', 'midnight-visitor', true, 'identity')],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext, generateIntent: classifier(candidate) });
        assert.equal(result.actualResponse, null, question);
        assert.equal(result.recognition.outcome.kind, 'clarify', question);
        assert.deepEqual(result.investigativeContext, account.investigativeContext, question);
    }
    const reset = await compareArthurIntent("Are you sure you didn't recognize them?", {
        apiKey: 'mock', generateIntent: classifier(proposal('visitor-identity')) });
    assert.equal(reset.recognition.diagnosticCode, 'missing-referent');
    assert.equal(reset.actualResponse, null);
});

test('Phase 5E reconciles context metadata only when an authorized visitor is independently established', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    const description = await compareArthurIntent('Can you describe them?', {
        investigativeContext: account.investigativeContext });
    const face = await compareArthurIntent('Did you see their face?', {
        investigativeContext: description.investigativeContext });
    for (const context of [account.investigativeContext, description.investigativeContext,
        face.investigativeContext]) {
        const identity = await compareArthurIntent("Are you sure you didn't recognize them?", {
            apiKey: 'mock', investigativeContext: context,
            generateIntent: classifier(proposal('visitor-identity', 'midnight-visitor', false)) });
        assert.equal(identity.assistedRouteId, 'account:person-identity');
        assert.equal(identity.recognition.diagnosticCode, 'context-metadata-reconciled');
        assert.match(identity.recognition.compatibility.reason, /independently verified/);
        assert.equal(identity.recognition.outcome.kind, 'qualify');
        assert.equal(identity.recognition.possibleFalseRejection, false);
        const departure = await compareArthurIntent('So Daniel left the hotel afterward?', {
            apiKey: 'mock', investigativeContext: context,
            generateIntent: classifier(proposal('visitor-departure', 'midnight-visitor', false, 'departure')) });
        assert.equal(departure.assistedRouteId, 'account:where-seen-person-went');
        assert.equal(departure.recognition.diagnosticCode, 'context-metadata-reconciled');
        assert.doesNotMatch(departure.actualResponse, /Daniel (?:was|left)/i);
    }
    const room = await compareArthurIntent('Who stayed in Room 407?', {
        investigativeContext: face.investigativeContext });
    const missing = await compareArthurIntent("Are you sure you didn't recognize them?", {
        apiKey: 'mock', investigativeContext: room.investigativeContext,
        generateIntent: classifier(proposal('visitor-identity', 'midnight-visitor', false)) });
    assert.equal(missing.recognition.diagnosticCode, 'missing-referent');
    assert.equal(missing.actualResponse, null);
    assert.deepEqual(missing.investigativeContext, room.investigativeContext);
    const returned = await compareArthurIntent('What did you see around midnight?', {
        investigativeContext: room.investigativeContext });
    const recovered = await compareArthurIntent("Are you sure you didn't recognize them?", {
        apiKey: 'mock', investigativeContext: returned.investigativeContext,
        generateIntent: classifier(proposal('visitor-identity', 'midnight-visitor', false)) });
    assert.equal(recovered.assistedRouteId, 'account:person-identity');
});

test('Phase 5E distinguishes classifier intent and referent mistakes from genuine missing context', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    for (const [question, candidate, diagnostic] of [
        ['So Daniel left the hotel afterward?', proposal('visitor-departure', 'daniel-mercer', true, 'departure'), 'classifier-referent-mismatch'],
        ["Are you sure you didn't recognize them?", proposal('unsupported', 'none', false), 'possible-false-rejection-review'],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext, generateIntent: classifier(candidate) });
        assert.equal(result.recognition.diagnosticCode, diagnostic, question);
        assert.equal(result.recognition.possibleFalseRejection, true, question);
        assert.equal(result.recognition.reviewRequired, true, question);
        assert.equal(result.actualResponse, null, question);
        assert.deepEqual(result.investigativeContext, account.investigativeContext, question);
    }
    const noReferent = await compareArthurIntent('So Daniel left the hotel afterward?', {
        apiKey: 'mock', generateIntent: classifier(proposal('visitor-departure', 'midnight-visitor', false, 'departure')) });
    assert.equal(noReferent.recognition.diagnosticCode, 'missing-referent');
    assert.equal(noReferent.recognition.possibleFalseRejection, false);
});

test('Phase 5F retains the original mismatch while recovering only an independently authorized relation', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    const face = await compareArthurIntent('Did you see their face?', {
        investigativeContext: account.investigativeContext });
    const identity = await compareArthurIntent('Did you recognize their face?', { apiKey: 'mock',
        investigativeContext: face.investigativeContext,
        generateIntent: classifier(proposal('visitor-face')) });
    assert.equal(identity.recognition.proposal.intent, 'visitor-face');
    assert.equal(identity.recognition.diagnosticCode, 'bounded-recovery');
    assert.equal(identity.recognition.recovery.status, 'recovered');
    assert.equal(identity.recognition.recovery.originalCompatibility.accepted, false);
    assert.match(identity.recognition.recovery.originalCompatibility.reason, /visitor-identity/);
    assert.equal(identity.recognition.recovery.alternative.intent, 'visitor-identity');
    assert.ok(identity.recognition.recovery.evidence.some(item => /identity-challenge/.test(item)));
    assert.equal(identity.recognition.recovery.alternativeAuthorization.accepted, true);
    assert.equal(identity.assistedRouteId, 'account:person-identity');
    assert.equal(identity.recognition.outcome.kind, 'qualify');
    assert.match(identity.actualResponse, /did not see the face clearly enough to identify/);
    const attribution = await compareArthurIntent('You said the person came from Room 407.', { apiKey: 'mock',
        investigativeContext: identity.investigativeContext,
        generateIntent: classifier(proposal('room-occupancy', 'room-407', false, 'other')) });
    assert.equal(attribution.recognition.proposal.intent, 'room-occupancy');
    assert.equal(attribution.recognition.recovery.status, 'recovered');
    assert.equal(attribution.recognition.recovery.alternative.intent, 'visitor-origin');
    assert.equal(attribution.recognition.outcome.kind, 'correct-premise');
    assert.match(attribution.actualResponse, /did not say which room/);
    assert.equal(attribution.investigativeContext.coreContext.topicId, 'account');
    const exported = formatComparisonHistory([appendComparison([], identity, 'now')[0]], 'now');
    assert.match(exported, /Semantic recovery: .*"status":"recovered"/);
    const metrics = summarizeIntentComparisons([appendComparison([], identity, 'now')[0]]);
    assert.equal(metrics.boundedRecoveries, 1);
    assert.equal(metrics.originalClassifierSuccesses, 0);
});

test('Phase 5F refuses recovery without referents, unique meaning, or engine authorization', async () => {
    const wrongFace = proposal('visitor-face');
    const missing = await compareArthurIntent('Did you recognize their face?', { apiKey: 'mock',
        generateIntent: classifier(wrongFace) });
    assert.equal(missing.recognition.recovery.status, 'alternative-missing-referent');
    assert.equal(missing.recognition.recovery.originalCompatibility.accepted, false);
    assert.equal(missing.actualResponse, null);
    assert.equal(missing.investigativeContext, null);
    const account = await resolveInvestigativeTurn('What did you see around midnight?');
    const inconsistent = { ...account.nextContext, anchorRouteId: 'room:default' };
    const rejected = await compareArthurIntent('Did you recognize their face?', { apiKey: 'mock',
        investigativeContext: inconsistent, generateIntent: classifier(wrongFace) });
    assert.equal(rejected.recognition.recovery.status, 'alternative-engine-rejected');
    assert.equal(rejected.recognition.recovery.alternativeCompatibility.accepted, true);
    assert.equal(rejected.recognition.recovery.alternativeAuthorization.accepted, false);
    assert.equal(rejected.actualResponse, null);
    assert.deepEqual(rejected.investigativeContext, inconsistent);
    const original = await authorizeIntentProposal('Did you recognize their face?', wrongFace, account.nextContext);
    let alternativeCalls = 0;
    const ambiguous = await resolveSemanticMismatch(original, {
        proposal: proposal('visitor-identity'), evidence: ['Two plausible readings.'], unique: false,
    }, async () => { alternativeCalls++; throw new Error('Must not authorize an ambiguous alternative.'); });
    assert.equal(ambiguous.recovery.status, 'alternative-ambiguous');
    assert.equal(alternativeCalls, 0);
    const competingPronounContext = { ...account.nextContext, questionedPersonId: 'daniel-mercer' };
    const pronoun = await compareArthurIntent("He was definitely Daniel, wasn't he?", { apiKey: 'mock',
        investigativeContext: competingPronounContext,
        generateIntent: classifier(proposal('visitor-face', 'midnight-visitor', true, 'identity')) });
    assert.equal(pronoun.recognition.recovery.status, 'alternative-semantic-rejected');
    assert.equal(pronoun.actualResponse, null);
    assert.deepEqual(pronoun.investigativeContext, competingPronounContext);
});

test('Phase 5F does not narrow broad, mixed, or unsupported claims to a convenient route', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    for (const [question, candidate] of [
        ['Did someone come through the lobby last night?', proposal('visitor-origin')],
        ['Did you actually see anyone leave the hotel?', proposal('visitor-departure')],
        ['Were they staying in Room 407?', proposal('room-occupancy', 'room-407', false, 'occupancy')],
        ['You said the person came from Room 407 and Daniel left.',
            proposal('room-occupancy', 'room-407', false, 'other')],
        ['Daniel was there last night.', proposal('room-occupancy', 'room-407', false, 'identity')],
    ]) {
        const result = await compareArthurIntent(question, { apiKey: 'mock',
            investigativeContext: account.investigativeContext, generateIntent: classifier(candidate) });
        assert.equal(result.recognition.recovery.recovered, false, question);
        assert.equal(result.assistedRouteId, null, question);
        assert.equal(result.actualResponse, null, question);
        assert.deepEqual(result.investigativeContext, account.investigativeContext, question);
    }
    const room = await compareArthurIntent('Who stayed in Room 407?', {
        investigativeContext: account.investigativeContext });
    const ambiguousPronoun = await compareArthurIntent('You said they came from Room 407.', { apiKey: 'mock',
        investigativeContext: room.investigativeContext,
        generateIntent: classifier(proposal('room-occupancy', 'room-407', false, 'other')) });
    assert.equal(ambiguousPronoun.recognition.recovery.status, 'alternative-missing-referent');
    assert.deepEqual(ambiguousPronoun.investigativeContext, room.investigativeContext);
});

test('Phase 5E corrects explicit prior attribution after a room topic without treating room occupants as visitors', async () => {
    const account = await compareArthurIntent('What did you see around midnight?');
    const room = await compareArthurIntent('Who stayed in Room 407?', {
        investigativeContext: account.investigativeContext });
    const correction = await compareArthurIntent('You said the person came from Room 407.', {
        apiKey: 'mock', investigativeContext: room.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin', 'midnight-visitor', false, 'other')) });
    assert.equal(correction.assistedRouteId, 'account:sighting-where');
    assert.equal(correction.recognition.outcome.kind, 'correct-premise');
    assert.equal(correction.recognition.diagnosticCode, 'context-metadata-reconciled');
    assert.equal(correction.investigativeContext.coreContext.topicId, 'account');
    assert.match(correction.actualResponse, /did not say which room/);
    const pronoun = await compareArthurIntent('You said they came from Room 407.', {
        apiKey: 'mock', investigativeContext: room.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin', 'midnight-visitor', true, 'location')) });
    assert.equal(pronoun.recognition.diagnosticCode, 'missing-referent');
    assert.equal(pronoun.actualResponse, null);
    const repeated = await compareArthurIntent("Didn't you say they came out of 407?", {
        apiKey: 'mock', investigativeContext: correction.investigativeContext,
        generateIntent: classifier(proposal('visitor-origin', 'midnight-visitor', false, 'other')) });
    assert.equal(repeated.recognition.outcome.kind, 'correct-premise');
    assert.doesNotMatch(repeated.actualResponse, /(?:the visitor|they) (?:did|definitely) (?:not )?come from 407/i);
});

test('all mock-only comparison paths, including social dialogue, bypass network transport', async () => {
    const originalFetch = globalThis.fetch;
    let networkAttempts = 0;
    globalThis.fetch = async () => { networkAttempts++; throw new Error('network must not be used'); };
    try {
        const social = await compareArthurPrompt('Do you enjoy jazz?', { apiKey: 'mock',
            generate: async () => generated({ dialogue: 'I enjoy it now and then.' }) });
        assert.equal(social.ai.status, 'generated');
        const investigation = await compareArthurIntent('Did you notice anybody last night?', { apiKey: 'mock',
            generateIntent: classifier(proposal('account-observation', 'none', false)) });
        assert.equal(investigation.recognition.status, 'ai-assisted-success');
        assert.equal(networkAttempts, 0);
    } finally { globalThis.fetch = originalFetch; }
});
