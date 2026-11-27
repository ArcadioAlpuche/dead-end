import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { resolveInvestigativeTurn } from '../src/dev/aiNpcInvestigativeContext.ts';
import { compareArthurInvestigation, aiNpcDevPlugin, buildInvestigationRequest } from '../vite/aiNpcDevServer.mjs';
import { deterministicArthurResponse } from '../src/dev/aiNpcPrototype.ts';
import { appendComparison, formatComparisonHistory } from '../src/dev/comparisonHistory.ts';

const response = dialogue => ({ status: 'completed', output_text: JSON.stringify({ dialogue }), output: [] });

test('authorized midnight account supports a face follow-up through the core route and packet', async () => {
    const first = await resolveInvestigativeTurn('What did you see around midnight?');
    assert.equal(first.authorization, 'direct');
    assert.equal(first.packet.routeId, 'account:default');
    assert.equal(first.nextContext.accountDisclosed, true);
    assert.equal(first.nextContext.coreContext.replyReferents[0].id, 'bellweather-midnight-visitor');
    const second = await resolveInvestigativeTurn('Did you see their face?', first.nextContext);
    assert.equal(second.authorization, 'contextual');
    assert.equal(second.resolvedReferent, 'bellweather-midnight-visitor');
    assert.equal(second.packet.routeId, 'account:person-face');
    assert.equal(second.packet.authorizedText, '“I only looked up briefly and did not get a clear view of their face.”');
    assert.equal(second.deterministicResponse, second.packet.authorizedText);
    assert.equal(second.nextContext.lastResponseId, 'receptionist:account:person-face');
    assert.equal(second.nextContext.accountDisclosed, true);
});

test('unidentified visitor references preserve uncertainty and never imply departure or Daniel identity', async () => {
    const first = await resolveInvestigativeTurn('What did you see last night?');
    for (const [question, routeId] of [
        ['What about them?', 'account:person-about-context'],
        ['Do you know where they went?', 'account:where-seen-person-went'],
        ['Did you see their face?', 'account:person-face'],
    ]) {
        const result = await resolveInvestigativeTurn(question, first.nextContext);
        assert.equal(result.packet.routeId, routeId);
        assert.equal(result.resolvedReferent, 'bellweather-midnight-visitor');
        assert.doesNotMatch(result.packet.authorizedText, /it was Daniel/i);
    }
    const departure = await resolveInvestigativeTurn('Did they leave the hotel?', first.nextContext);
    assert.equal(departure.authorization, 'clarification');
    assert.equal(departure.packet, null);
    assert.deepEqual(departure.nextContext, first.nextContext);
    const assertion = await resolveInvestigativeTurn('What did you see last night? Daniel was there.', first.nextContext);
    assert.equal(assertion.packet, null);
    assert.deepEqual(assertion.nextContext, first.nextContext);
});

test('a named person in Kane’s question does not resolve an ambiguous pronoun to the unknown visitor', async () => {
    const first = await resolveInvestigativeTurn('Have you seen Daniel Mercer?');
    assert.equal(first.packet.routeId, 'account:person-sighting');
    assert.equal(first.nextContext.questionedPersonId, 'daniel-mercer');
    assert.equal(first.nextContext.coreContext.replyReferents[0].id, 'bellweather-midnight-visitor');
    const ambiguous = await resolveInvestigativeTurn('What about him?', first.nextContext);
    assert.equal(ambiguous.authorization, 'clarification');
    assert.equal(ambiguous.packet, null);
    assert.match(ambiguous.deterministicResponse, /Who do you mean/);
    assert.deepEqual(ambiguous.nextContext, first.nextContext);
    const uncertain = await resolveInvestigativeTurn('Could it have been him?', first.nextContext);
    assert.equal(uncertain.packet, null);
    const neutral = await resolveInvestigativeTurn('Did you see their face?', first.nextContext);
    assert.equal(neutral.packet.routeId, 'account:person-face');
});

test('Room 407 occupancy follow-up is authored; generic certainty and player assertions are not', async () => {
    const room = await resolveInvestigativeTurn('Who stayed in Room 407?');
    assert.equal(room.nextContext.uncertainty, 'occupant-unconfirmed');
    const repeat = await resolveInvestigativeTurn('Who stayed there?', room.nextContext);
    assert.equal(repeat.authorization, 'contextual');
    assert.equal(repeat.resolvedReferent, 'room-407');
    assert.equal(repeat.packet.routeId, 'room:place-occupant');
    assert.match(repeat.packet.authorizedText, /register lists Daniel Mercer in Room 407/);
    for (const question of ['Are you sure?', 'It was Daniel in there, was it not?']) {
        const result = await resolveInvestigativeTurn(question, room.nextContext);
        assert.equal(result.packet, null);
        assert.equal(result.authorization, 'clarification');
        assert.deepEqual(result.nextContext, room.nextContext);
    }
});

test('repeated follow-ups remain consistent and a direct topic change replaces the referent', async () => {
    const first = await resolveInvestigativeTurn('What did you see last night?');
    const face = await resolveInvestigativeTurn('Did you see their face?', first.nextContext);
    const again = await resolveInvestigativeTurn('Did you see their face?', face.nextContext);
    assert.equal(again.packet.authorizedText, face.packet.authorizedText);
    const room = await resolveInvestigativeTurn('Who stayed in Room 407?', again.nextContext);
    assert.equal(room.authorization, 'direct');
    assert.equal(room.nextContext.coreContext.topicId, 'room');
    const missingPerson = await resolveInvestigativeTurn('Did you see their face?', room.nextContext);
    assert.equal(missingPerson.packet, null);
    assert.equal(missingPerson.authorization, 'clarification');
    assert.equal((await resolveInvestigativeTurn('Did you see their face?')).packet, null);
});

test('checkout record supports qualified follow-ups without claiming Arthur witnessed departure', async () => {
    const checkout = await resolveInvestigativeTurn('Did Daniel check out?');
    assert.equal(checkout.nextContext.uncertainty, 'checkout-unconfirmed');
    const sure = await resolveInvestigativeTurn('Are you sure?', checkout.nextContext);
    assert.equal(sure.packet.routeId, 'checkout:checkout-sure');
    assert.match(sure.packet.authorizedText, /certain of what the register says/);
    const leave = await resolveInvestigativeTurn('Did Daniel leave the hotel?', checkout.nextContext);
    assert.equal(leave.packet.routeId, 'checkout:default');
    assert.match(leave.packet.authorizedText, /register marks Daniel Mercer checked out.*did not process.*see him leave/);
});

test('AI receives the selected contextual packet only; strict validation retains authored fallback', async () => {
    const first = await compareArthurInvestigation('What did you see last night?', { connected: true });
    let request;
    const second = await compareArthurInvestigation('Did you see their face?', { connected: true,
        investigativeContext: first.investigativeContext, apiKey: 'mock',
        generateInvestigation: async args => { request = buildInvestigationRequest(args);
            return response('I saw his face. It was Daniel.'); } });
    assert.equal(second.authorization, 'contextual');
    assert.equal(second.ai.status, 'rejected');
    assert.equal(second.finalResponse, '“I only looked up briefly and did not get a clear view of their face.”');
    assert.equal(request.input.length, 1);
    assert.equal(request.input[0].content, 'Did you see their face?');
    assert.doesNotMatch(request.instructions, /carrying a coat|which room|full investigative transcript/i);
    assert.deepEqual(second.investigativeContextBefore, first.investigativeContext);
    const accepted = await compareArthurInvestigation('Did you see their face?', { connected: true,
        investigativeContext: first.investigativeContext, apiKey: 'mock',
        generateInvestigation: async ({ packet }) => response(packet.authorizedText) });
    assert.equal(accepted.ai.status, 'generated');
    assert.equal(accepted.finalResponse, '“I only looked up briefly and did not get a clear view of their face.”');
    const exported = formatComparisonHistory(appendComparison([], accepted, 'now'), 'later');
    assert.match(exported, /Authorization: contextual/);
    assert.match(exported, /Resolved referent: bellweather-midnight-visitor/);
    const failed = await compareArthurInvestigation('Did you see their face?', { connected: true,
        investigativeContext: first.investigativeContext, apiKey: 'mock',
        generateInvestigation: async () => { throw new Error('secret transport detail'); } });
    assert.equal(failed.ai.status, 'unavailable');
    assert.equal(failed.finalResponse, '“I only looked up briefly and did not get a clear view of their face.”');
    assert.equal(failed.investigativeContext.lastRouteId, 'account:person-face');
    assert.ok(!JSON.stringify(failed).includes('secret transport detail'));
});

test('new session resets investigative context and social session memory stays separate', async () => {
    const plugin = aiNpcDevPlugin({ apiKey: 'mock',
        generate: async () => response('I enjoy jazz now and then.'),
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
        await middleware(request, reply, () => assert.fail('Endpoint should handle request'));
        assert.equal(reply.statusCode, 200);
        return body;
    }
    const social = await post('Do you enjoy jazz?', 'social');
    const first = await post('What did you see last night?', 'investigative-context', social.sessionId);
    assert.equal(first.authorization, 'direct');
    const face = await post('Did you see their face?', 'investigative-context', social.sessionId);
    assert.equal(face.authorization, 'contextual');
    assert.equal(face.sessionId, social.sessionId);
    const socialFollowup = await post('What about classical music?', 'social', social.sessionId);
    assert.equal(socialFollowup.contextTurnCount, 1);
    const reset = await post('Did you see their face?', 'investigative-context');
    assert.notEqual(reset.sessionId, social.sessionId);
    assert.equal(reset.authorization, 'clarification');
    assert.equal(reset.disclosurePacket, null);
    const fresh = await deterministicArthurResponse('What did you see last night?');
    assert.deepEqual(fresh.initial.cases, fresh.after.cases);
});

test('disclosed account routes bounded room, description, time, identity and departure uncertainty', async () => {
    const first = await resolveInvestigativeTurn('What did you see around midnight?');
    const cases = [
        ['Which room did they come from?', 'account:sighting-where', 'previously-disclosed-fact', /did not see them leave a particular room/],
        ['Can you describe them?', 'account:person-clothing', 'previously-disclosed-fact', /carrying a coat/],
        ['Are you certain about the time?', 'account:sighting-when', 'authorized-uncertainty', /as far as I could tell/],
        ['Could it have been Daniel Mercer?', 'account:person-identity', 'authorized-uncertainty', /did not see the face clearly enough to identify/],
        ['Did that person leave the hotel?', 'account:event-next', 'authorized-uncertainty', /did not see where they went/],
    ];
    for (const [question, routeId, reason, reply] of cases) {
        const turn = await resolveInvestigativeTurn(question, first.nextContext);
        assert.equal(turn.packet.routeId, routeId);
        assert.equal(turn.routingReason, reason);
        assert.match(turn.deterministicResponse, reply);
        assert.equal(turn.packet.playerQuestion, question);
        assert.equal(turn.packet.authorizedText, turn.deterministicResponse);
        assert.equal(turn.resolvedReferent, 'bellweather-midnight-visitor');
        assert.doesNotMatch(turn.deterministicResponse, /was Daniel|stayed in 407/i);
    }
    const repeat = await resolveInvestigativeTurn(cases[0][0], first.nextContext);
    assert.equal(repeat.packet.routeId, 'account:sighting-where');
    assert.equal(repeat.deterministicResponse, (await resolveInvestigativeTurn(cases[0][0], repeat.nextContext)).deterministicResponse);
});

test('unsupported conclusions and assertions clarify without replacing referents; supported turns recover', async () => {
    const first = await resolveInvestigativeTurn('What did you see around midnight?');
    for (const question of ['Did the person leave by the front door?', 'Daniel was the person you saw.',
        'They came from Room 407, did they not?', 'Could it have been him?', 'Are you certain about 12:01?']) {
        const blocked = await resolveInvestigativeTurn(question, first.nextContext);
        assert.equal(blocked.packet, null);
        assert.equal(blocked.routingReason, 'missing-authorization');
        assert.deepEqual(blocked.nextContext, first.nextContext);
        assert.doesNotMatch(blocked.deterministicResponse, /^Not sent\./);
        const recovered = await resolveInvestigativeTurn('Did you see their face?', blocked.nextContext);
        assert.equal(recovered.packet.routeId, 'account:person-face');
    }
    const face = await resolveInvestigativeTurn('Did you see their face?', first.nextContext);
    const room = await resolveInvestigativeTurn('Who stayed in Room 407?', face.nextContext);
    assert.equal(room.packet.routeId, 'room:place-occupant');
    const noVisitor = await resolveInvestigativeTurn('Which room did they come from?', room.nextContext);
    assert.equal(noVisitor.packet, null);
    assert.deepEqual(noVisitor.nextContext, room.nextContext);
    assert.equal((await resolveInvestigativeTurn('Which room did they come from?')).packet, null);
    const comparison = await compareArthurInvestigation('Did anyone leave the hotel?', {
        connected: true, investigativeContext: room.nextContext });
    assert.equal(comparison.actualResponse, null);
    assert.equal(comparison.routingReason, 'missing-authorization');
});

test('new follow-ups retain strict candidate validation and never send broader context to AI', async () => {
    const first = await compareArthurInvestigation('What did you see around midnight?', { connected: true });
    let request;
    const result = await compareArthurInvestigation('Could it have been Daniel Mercer?', {
        connected: true, investigativeContext: first.investigativeContext, apiKey: 'mock',
        generateInvestigation: async args => { request = buildInvestigationRequest(args);
            return response('It was Daniel Mercer.'); },
    });
    assert.equal(result.ai.status, 'rejected');
    assert.equal(result.finalResponse, '“It could have been Daniel Mercer, but I did not see the face clearly enough to identify the person.”');
    assert.equal(result.routingReason, 'authorized-uncertainty');
    assert.equal(request.input[0].content, 'Could it have been Daniel Mercer?');
    assert.doesNotMatch(request.instructions, /carrying a coat|which room they left|full transcript/i);
    const exported = formatComparisonHistory(appendComparison([], result, 'now'), 'later');
    assert.match(exported, /Routing reason: authorized-uncertainty/);
    assert.match(exported, /account:person-identity/);
    const departure = await compareArthurInvestigation('Did that person leave the hotel?', {
        connected: true, investigativeContext: first.investigativeContext, apiKey: 'mock',
        generateInvestigation: async () => response('I saw them leave by the front door.'),
    });
    assert.equal(departure.ai.status, 'rejected');
    assert.equal(departure.finalResponse, '“They crossed the lobby and left the hotel. I did not see where they went afterward.”');
    assert.equal(departure.investigativeContext.uncertainty, 'departure-unconfirmed');
});

test('the reported live-test sequence continues through each authored uncertainty without context drift', async () => {
    let turn = await resolveInvestigativeTurn('What did you see around midnight?');
    for (const [question, routeId] of [
        ['Did you see their face?', 'account:person-face'],
        ['Could it have been Daniel Mercer?', 'account:person-identity'],
        ['Did that person leave the hotel?', 'account:event-next'],
        ['Which room did they come from?', 'account:sighting-where'],
    ]) {
        turn = await resolveInvestigativeTurn(question, turn.nextContext);
        assert.equal(turn.packet.routeId, routeId);
        assert.equal(turn.nextContext.coreContext.replyReferents[0].id, 'bellweather-midnight-visitor');
    }
});
