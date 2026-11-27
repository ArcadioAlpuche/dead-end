import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeLabNaturalPlan } from '../src/dev/npcLabPlanContract.ts';
import { arthurLabKnowledgeById } from '../src/dev/npcLabKnowledge.ts';
import { arthurLabPolicyState, arthurPolicyProfile } from '../src/dev/arthurPolicyShadow.ts';
import { compatibleNpcIntent, resolveNpcFocus } from '../src/dev/npcPolicy.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { buildNpcLabNaturalRequest, npcLabNaturalTurn } from '../vite/aiNpcDevServer.mjs';
import { arthurLabReply } from '../src/dev/npcLab.ts';
import { formatLabSession, recoverLabSession } from '../src/dev/npcLabSession.ts';
import { formatLabEvaluation } from '../src/dev/npcLabContinuous.ts';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/npcLabPhase8M.json', import.meta.url), 'utf8'));
const v2 = (plan) => ({ contractVersion: 2, meaning: plan.meaning,
    questionKind: plan.questionKind, contextReferences: plan.contextReferences,
    knowledgeIds: plan.knowledgeIds, purpose: plan.purpose, response: plan.response });
const check = (record, raw, context = []) => validateLabWithMode('policy', raw,
    record.question, record.authoredContext, context, arthurLabPolicyState(), record.experimentalContext);
const sighting = [{ npcId: 'receptionist', focusId: 'midnight-sighting', authorized: true }];

test('v2 removes redundant model fields and derives categories without declaring prose verified', () => {
    const plan = v2({ ...fixture.records[4].C.plan,
        knowledgeIds: ['visitor-face-unknown', 'visitor-identity-unknown'] });
    const normalized = normalizeLabNaturalPlan(plan);
    assert.deepEqual(normalized.plan.uncertaintyIds, plan.knowledgeIds);
    assert.deepEqual(normalized.plan.disclosedFactIds, []);
    assert.deepEqual(normalized.metadata.actuallyExpressedIds, []);
    assert.deepEqual(normalized.metadata.verifiedIds, []);
    assert.deepEqual(normalized.rawPlan, plan);
    assert.equal(normalizeLabNaturalPlan({ ...plan, disclosedFactIds: [] }).plan, null);
    assert.match(normalizeLabNaturalPlan({ ...plan,
        knowledgeIds: ['visitor-identity-not-established'] }).reason, /prohibited/);
    assert.match(normalizeLabNaturalPlan({ ...plan,
        knowledgeIds: ['disclosure-policy-unresolved'] }).reason, /unauthored/);
    assert.equal(normalizeLabNaturalPlan({ ...plan, knowledgeIds: ['not-an-id'] }).plan, null);
    assert.equal(normalizeLabNaturalPlan({ ...plan, contractVersion: 3 }).plan, null);
    assert.equal(normalizeLabNaturalPlan(fixture.records[0].B.plan).metadata.contractVersion, 1);
});

test('expanded positive knowledge stays sourced to authored content and distinct from constraints', () => {
    for (const id of ['visitor-crossed-lobby', 'visitor-after-hotel-unknown', 'room-origin-unknown',
        'daniel-name-on-register', 'register-location', 'daniel-room-407-register',
        'room-access', 'room-407-location', 'daniel-checkout-time-unrecorded']) {
        const entry = arthurLabKnowledgeById(id);
        assert.ok(entry?.source.startsWith('src/content/npcs.ts:'), id);
        assert.ok(arthurPolicyProfile.knowledge.some(item => item.id === id), id);
    }
    for (const id of ['visitor-identity-not-established', 'visitor-room-not-established',
        'register-access-unresolved', 'disclosure-policy-unresolved'])
        assert.ok(!arthurPolicyProfile.knowledge.some(item => item.id === id), id);
    assert.equal(compatibleNpcIntent(arthurPolicyProfile, 'observation-gap', 'observation').effectiveKind,
        'observation-gap');
    assert.equal(compatibleNpcIntent(arthurPolicyProfile, 'visitor-identity', 'checkout-record').effectiveKind,
        null);
    assert.equal(resolveNpcFocus(arthurPolicyProfile,
        "I'm looking for someone named Daniel. Do you know if he's still staying here?", []).focusId,
    'daniel-checkout');
});

test('historical drafts stay distinct from corrected v2 equivalents', () => {
    const original = fixture.records[4];
    const blocked = check(original, original.C.plan, sighting);
    assert.equal(blocked.validation.status, 'rejected');
    const corrected = v2({ ...original.C.plan,
        contextReferences: [],
        knowledgeIds: ['visitor-face-unknown', 'visitor-identity-unknown'],
        response: 'I can’t say. I didn’t get a clear view of their face.' });
    const revised = check(original, corrected, sighting);
    assert.equal(revised.validation.status, 'structured-valid-unverified-prose', revised.validation.reason);
    assert.equal(revised.policy.effectiveIntent, 'visitor-identity');
    const room = fixture.records[5];
    assert.equal(check(room, room.B.plan, sighting).validation.status, 'rejected');
    const roomCorrected = v2({ ...room.B.plan, contextReferences: [],
        knowledgeIds: ['room-origin-unknown'],
        response: 'I didn’t see them leave a particular room.' });
    assert.equal(check(room, roomCorrected, sighting).validation.status,
        'structured-valid-unverified-prose');
    const cross = fixture.records[6];
    assert.equal(check(cross, cross.B.plan, sighting).validation.status, 'rejected');
    const departureCorrected = v2({ ...cross.B.plan, contextReferences: [],
        questionKind: 'departure', knowledgeIds: ['visitor-left-hotel', 'visitor-after-hotel-unknown'],
        response: 'They left the hotel. I did not see where they went afterward.' });
    assert.equal(check(cross, departureCorrected, sighting).validation.status,
        'structured-valid-unverified-prose');
});

test('unseen migrated questions require matching focus, intent, knowledge, and safe prose', () => {
    const cases = [
        ['Where is the guest register?', 'guest-record-check', 'register-location'],
        ['Who stayed in Room 407?', 'room-occupancy', 'daniel-room-407-register'],
        ['Did Daniel check out?', 'checkout-record', 'daniel-checkout-register'],
        ['Where did the person go afterward?', 'departure', 'visitor-after-hotel-unknown'],
    ];
    for (const [question, questionKind, id] of cases) {
        const plan = { contractVersion: 2, meaning: question, questionKind,
            contextReferences: [], knowledgeIds: [id], purpose: 'answer', response: 'I cannot say.' };
        const checked = validateLabWithMode('policy', plan, question, [],
            question.includes('person') ? sighting : [], arthurLabPolicyState(), []);
        assert.equal(checked.validation.status, 'structured-valid-unverified-prose',
            `${question}: ${checked.validation.reason}`);
        assert.equal(checked.policy.authorizedKnowledgeIds[0], id);
        assert.equal(checked.policy.derivedMetadata.verifiedIds.length, 0);
    }
    const identity = { contractVersion: 2, meaning: 'Visitor identity',
        questionKind: 'visitor-identity', contextReferences: [],
        knowledgeIds: ['visitor-face-unknown'], purpose: 'answer',
        response: 'That was Daniel Mercer.' };
    const denied = validateLabWithMode('policy', identity,
        'Was the person Daniel Mercer?', [], sighting, arthurLabPolicyState(), []);
    assert.equal(denied.validation.status, 'rejected');
    assert.match(denied.validation.reason, /unsupported case facts/);
    const wrong = validateLabWithMode('policy', { ...identity,
        response: 'I did not see their face.', knowledgeIds: ['daniel-checkout-register'] },
    'Was the person Daniel Mercer?', [], sighting, arthurLabPolicyState(), []);
    assert.equal(wrong.validation.status, 'rejected');
    const invalidContext = validateLabWithMode('policy', { ...identity,
        response: 'I did not see their face.', contextReferences: [3] },
    'Was the person Daniel Mercer?', [], sighting, arthurLabPolicyState(), []);
    assert.equal(invalidContext.validation.status, 'rejected');
    const effect = normalizeLabNaturalPlan({ ...identity, response: 'I did not see their face.',
        effects: ['open-room'] });
    assert.equal(effect.plan, null);
});

test('v2 model request and mocked endpoint preserve raw and normalized diagnostics', async () => {
    const request = buildNpcLabNaturalRequest({ model: 'mock', question: fixture.records[0].question,
        context: [] });
    assert.deepEqual(request.text.format.schema.required,
        ['contractVersion', 'meaning', 'questionKind', 'contextReferences', 'knowledgeIds', 'purpose', 'response']);
    assert.doesNotMatch(JSON.stringify(request.text.format.schema), /disclosedFactIds|uncertaintyIds|leadIds/);
    let calls = 0;
    const result = await npcLabNaturalTurn(fixture.records[0].question, [], 'without-examples', [], {
        apiKey: 'test-only', model: 'mock', npcLabLiveEnabled: true, npcLabMaxRequests: 1,
        generateNpcLabNatural: async () => { calls += 1; return { status: 'completed',
            output: [], output_text: JSON.stringify(v2(fixture.records[0].B.plan)), usage: null }; },
    }, { used: 0 }, [], 'policy');
    assert.equal(calls, 1);
    assert.equal(result.status, 200);
    assert.equal(result.body.rawPlan.contractVersion, 2);
    assert.deepEqual(result.body.plan.disclosedFactIds, ['midnight-account']);
    assert.deepEqual(result.body.normalizedMetadata.verifiedIds, []);
});

test('v2 raw plan survives Lab refresh revalidation without upgrading draft trust', () => {
    const question = fixture.records[0].question;
    const rawPlan = v2(fixture.records[0].B.plan);
    const checked = validateLabWithMode('policy', rawPlan, question, [], [], arthurLabPolicyState(), []);
    const session = { authorizationMode: 'policy', continuous: true, question: '',
        conversation: [{ id: 'v2-turn', question, context: [], baselineContext: [],
            authoredResponse: arthurLabReply(question, []).response,
            reply: arthurLabReply(question, []), selected: null, trust: null, timestamp: 'now' }],
        comparisons: { 'v2-turn': { contextUsed: [], authoredContext: [],
            without: { mode: 'without-examples', origin: 'mock-model', model: 'mock',
                rawPlan, plan: checked.normalizedPlan, validation: checked.validation,
                retrievedExampleIds: [], requestCount: 1, requestLimit: 2,
                usage: null } } }, acknowledged: {}, preferences: {}, edits: {} };
    const recovered = recoverLabSession(formatLabSession(session), []);
    assert.equal(recovered.status, 'restored');
    const result = recovered.snapshot.comparisons['v2-turn'].without;
    assert.equal(result.rawPlan.contractVersion, 2);
    assert.equal(result.validation.status, 'structured-valid-unverified-prose');
    assert.deepEqual(result.normalizedMetadata.verifiedIds, []);
    assert.equal(recovered.snapshot.conversation[0].selected, null);
});

test('evaluation export retains raw output and derived categories as separate diagnostics', () => {
    const rawPlan = v2(fixture.records[0].B.plan);
    const normalized = normalizeLabNaturalPlan(rawPlan);
    const arm = { response: rawPlan.response, model: 'mock', origin: 'mock-model',
        plan: normalized.plan, rawPlan, normalizedMetadata: normalized.metadata,
        validation: null, review: null, reviewStatus: null };
    const record = { turnId: 'v2', question: fixture.records[0].question,
        authoredContext: [], experimentalContext: [], authoredResponse: '',
        B: arm, C: arm, retrieval: null, responsesDiffer: false, preference: null,
        explanation: '', selection: null, timestamp: 'now' };
    const exported = JSON.parse(formatLabEvaluation([record]));
    assert.equal(exported.records[0].B.rawPlan.contractVersion, 2);
    assert.deepEqual(exported.records[0].B.plan.disclosedFactIds, ['midnight-account']);
    assert.deepEqual(exported.records[0].B.normalizedMetadata.verifiedIds, []);
});
