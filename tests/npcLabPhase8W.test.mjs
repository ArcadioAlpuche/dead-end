import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arthurHybridSubjects, arthurLabPolicyState, arthurPolicyProfile } from '../src/dev/arthurPolicyShadow.ts';
import { authorizeHybridProposal, hybridKnowledgePacket, parseHybridProposal } from '../src/dev/npcLabHybrid.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { buildNpcLabNaturalRequest, npcLabNaturalTurn } from '../vite/aiNpcDevServer.mjs';
import { initialLabReview, reEvaluateLabReview } from '../src/dev/npcLabHumanReview.ts';
import { formatLabEvaluation } from '../src/dev/npcLabContinuous.ts';
import { deriveLabConversationTrust, labPrefixSignature } from '../src/dev/npcLabTrust.ts';
import { validateLabRewrite } from '../src/dev/npcLabSession.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8TOriginal.json', import.meta.url)));
const v4 = (subjectId, knowledgeIds, changes = {}) => ({ contractVersion: 4, subjectId,
    referencedSubjectIds: [], contextReference: null, hypotheticalRelation: null,
    knowledgeIds, responseAct: 'answer', leadIds: [], response: 'A review draft.', ...changes });
const check = (question, proposal, context = [], focusTurns = [], state = arthurLabPolicyState()) =>
    validateLabWithMode('hybrid', proposal, question, context, focusTurns, state, context);

test('Phase 8T original proposals stay untouched and are evaluated separately from corrected v4 plans', () => {
    assert.equal(fixture.records.length, 6);
    assert.equal(fixture.records.flatMap(record => ['B', 'C'].map(arm => record.arms[arm]))
        .filter(arm => arm.status === 'rejected').length, 12);
    for (const record of fixture.records) for (const arm of ['B', 'C']) {
        assert.equal(record.arms[arm].rawPlan.contractVersion, 3);
        const parsed = parseHybridProposal(record.arms[arm].rawPlan);
        assert.ok(parsed.plan, `${record.question} ${arm}`);
    }
    const corrected = v4('daniel-mercer', ['daniel-name-on-register', 'daniel-room-407-register'],
        { response: 'I know his name from the register; it lists him in Room 407.' });
    const result = check(fixture.records[0].question, corrected);
    assert.equal(result.validation.status, 'structured-valid-unverified-prose', result.validation.reason);
    assert.deepEqual(result.policy.authorizedKnowledgeIds, corrected.knowledgeIds);
    assert.equal(result.policy.failureCategory, 'none');
});

test('v4 model request has nine fields, atomic citable claims and no redundant diagnostics', () => {
    const request = buildNpcLabNaturalRequest({ model: 'offline', question: fixture.records[0].question,
        context: [], authorizationMode: 'hybrid' });
    const schema = request.text.format.schema;
    assert.equal(schema.required.length, 9);
    assert.deepEqual(Object.keys(schema.properties).sort(), [...schema.required].sort());
    assert.equal(schema.properties.contractVersion.enum[0], 4);
    assert.ok(!('focusId' in schema.properties));
    assert.ok(!('questionKind' in schema.properties));
    assert.ok(!('meaning' in schema.properties));
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    const packet = hybridKnowledgePacket(arthurPolicyProfile, arthurLabPolicyState());
    assert.ok(packet.length >= 20);
    assert.equal(new Set(packet.map(entry => entry.id)).size, packet.length);
    assert.ok(packet.every(entry => entry.claim && entry.source && entry.focusIds.length));
    assert.equal(packet.find(entry => entry.id === 'daniel-name-on-register').claim,
        'I know Daniel Mercer’s name from the register.');
    assert.equal(packet.find(entry => entry.id === 'daniel-room-407-register').claim,
        'The register lists Daniel Mercer in Room 407.');
    assert.doesNotMatch(request.instructions, /secret location|Evelyn.s undisclosed involvement/i);
    assert.equal(JSON.parse(formatLabEvaluation([])).proposalContractVersion, 4);
});

test('v4 permits social, factual and volunteered answers but no invented leads or effects', () => {
    const social = check('Good afternoon.', v4('', [], { responseAct: 'greet', response: 'Good afternoon.' }));
    assert.equal(social.validation.status, 'structured-valid-unverified-prose');
    const fact = check('Do you know Daniel Mercer?', v4('daniel-mercer', ['daniel-name-on-register'],
        { responseAct: 'volunteer', response: 'I know the name from the register.' }));
    assert.equal(fact.validation.status, 'structured-valid-unverified-prose', fact.validation.reason);
    assert.deepEqual(fact.policy.authorizedLeadIds, []);
    assert.equal(check('Do you know Daniel Mercer?', v4('daniel-mercer', ['daniel-name-on-register'],
        { responseAct: 'offer-lead' })).policy.failureCategory, 'unauthorized-lead-or-effect');
    assert.equal(check('Do you know Daniel Mercer?', { ...v4('daniel-mercer', ['daniel-name-on-register']),
        effectIds: ['invented'] }).policy.failureCategory, 'invalid-structure');
});

test('v4 holds missing references and unauthorized knowledge closed while retaining safe rendering', () => {
    const q = 'Who stayed in Room 407?';
    assert.equal(check(q, v4('room-407', ['invented-secret'])).validation.status, 'rejected');
    assert.equal(check(q, v4('room-407', ['daniel-room-407-register'],
        { contextReference: 9 })).policy.failureCategory, 'unresolved-reference');
    const missing = check(q, v4('room-407', ['daniel-room-407-register'],
        { response: 'I looked up briefly. The register lists Daniel in Room 407.' }));
    assert.equal(missing.policy.failureCategory, 'incomplete-draft-metadata');
    assert.equal(missing.validation.status, 'rejected');
    assert.match(missing.policy.renderedText, /Daniel Mercer.*Room 407/);
    const falseFact = check(q, v4('room-407', ['daniel-room-407-register'],
        { response: 'The visitor was Daniel Mercer, coming from Room 407.' }));
    assert.equal(falseFact.policy.failureCategory, 'generated-prose-concern');
    assert.doesNotMatch(falseFact.policy.renderedText, /visitor was Daniel/);
});

test('v4 packet and authorization use each NPC profile and its disclosure conditions', () => {
    const subjects = [{ id: 'fixture-person', aliases: ['morgan'], focusIds: ['fixture-event'] }];
    const base = { ...arthurPolicyProfile, id: 'fixture',
        capabilities: [{ topicId: 'event', questionKinds: ['observation'], focusIds: ['fixture-event'],
            fallbackText: 'Please clarify.' }],
        knowledge: [{ id: 'fixture-fact', kind: 'observation', statement: 'An authored observation.',
            modelClaim: 'An authored observation.', source: 'fixture source',
            focusIds: ['fixture-event'], questionKinds: ['observation'], relevance: 'primary',
            disclosure: { conditions: [{ kind: 'evidence', id: 'ticket' }], blocked: 'withhold' } }] };
    const state = { npcId: 'fixture', possessedIds: ['fixture-fact'], disclosedIds: [],
        evidenceIds: [], conversationIds: [], milestoneIds: [], willingIds: [] };
    const proposal = v4('fixture-person', ['fixture-fact'], { response: 'An authored observation.' });
    assert.deepEqual(hybridKnowledgePacket(base, state), []);
    assert.equal(authorizeHybridProposal(base, state, 'What did Morgan see?', proposal, [], [], subjects).allowed,
        false);
    const available = { ...state, evidenceIds: ['ticket'] };
    assert.equal(hybridKnowledgePacket(base, available)[0].claim, 'An authored observation.');
    assert.equal(authorizeHybridProposal(base, available, 'What did Morgan see?', proposal, [], [], subjects).allowed,
        true);
    const dishonest = { ...base, knowledge: [{ ...base.knowledge[0], kind: 'authored-lie',
        disclosure: { conditions: [{ kind: 'evidence-absent', id: 'ticket' }], blocked: 'withhold' } }] };
    assert.equal(authorizeHybridProposal(dishonest, state, 'What did Morgan see?', proposal, [], [], subjects).allowed,
        true);
    assert.equal(authorizeHybridProposal(dishonest, available, 'What did Morgan see?', proposal, [], [], subjects).allowed,
        false);
});

test('held-out v4 requests distinguish explicit guests, rooms, open inquiries, and ambiguity', () => {
    for (const [question, proposal] of [
        ['Could you tell me which room Daniel Mercer was assigned?', v4('daniel-mercer',
            ['daniel-room-407-register'])],
        ['Is there anything the register says about Daniel Mercer?', v4('daniel-mercer',
            ['daniel-name-on-register'])],
        ['Who was assigned to Room 407?', v4('room-407', ['daniel-room-407-register'])],
        ['What can you tell me about the midnight visitor?', v4('midnight-visitor',
            ['midnight-account'])],
    ]) { const result = check(question, proposal); assert.equal(result.validation.status,
        'structured-valid-unverified-prose', `${question}: ${result.validation.reason}`); }
    assert.equal(check('What about him?', v4('daniel-mercer', ['daniel-name-on-register']))
        .validation.status, 'rejected');
    assert.equal(check('Was the visitor Daniel Mercer?', v4('midnight-visitor',
        ['visitor-identity-unknown'], { referencedSubjectIds: ['daniel-mercer'],
            hypotheticalRelation: { subjectId: 'midnight-visitor', objectId: 'daniel-mercer' } }))
        .validation.status, 'structured-valid-unverified-prose');
    assert.equal(check('The visitor was Daniel Mercer.', v4('midnight-visitor',
        ['visitor-identity-unknown'], { referencedSubjectIds: ['daniel-mercer'],
            hypotheticalRelation: { subjectId: 'midnight-visitor', objectId: 'daniel-mercer' } }))
        .validation.status, 'rejected');
});

test('v4 human review retains original raw contract and re-evaluates corrected wording', () => {
    const question = 'Who stayed in Room 407?';
    const raw = v4('room-407', ['daniel-room-407-register']);
    const checked = check(question, raw);
    const review = initialLabReview('turn', 'B', question, [], 'hybrid',
        { rawPlan: raw, plan: checked.normalizedPlan, validation: checked.validation,
            policy: checked.policy }, [], 'now');
    assert.equal(review.responseContractVersion, 4);
    assert.deepEqual(review.originalRawPlan, raw);
    const revised = reEvaluateLabReview({ ...review, correction: { ...review.correction,
        response: 'The register lists Daniel Mercer in Room 407.' } }, [], [], arthurLabPolicyState(), [], 'later');
    assert.equal(revised.correctedValidation.status, 'structured-valid-unverified-prose');
});

test('v4 reviewed rewrite re-enters policy through session recovery without changing the raw proposal', () => {
    const question = 'Who stayed in Room 407?';
    const raw = v4('room-407', ['daniel-room-407-register']);
    const result = validateLabRewrite('hybrid', question, { rawPlan: raw },
        { status: 'rewritten', review: { factual: 'pass' },
            finalResponse: 'The register lists Daniel Mercer in Room 407.',
            reviewedKnowledgeIds: ['daniel-room-407-register'], reviewedLeadIds: [] },
        [], [], [], arthurLabPolicyState());
    assert.equal(result.validation.status, 'structured-valid-unverified-prose', result.validation.reason);
    assert.equal(raw.contractVersion, 4);
    assert.deepEqual(result.policy.authorizedKnowledgeIds, ['daniel-room-407-register']);
});

test('corrected v4 proposals sustain the original six-turn selected conversation', () => {
    const plans = [
        v4('daniel-mercer', ['daniel-name-on-register', 'daniel-room-407-register'],
            { response: 'I know his name from the register; it lists him in Room 407.' }),
        v4('daniel-mercer', ['daniel-room-407-register', 'daniel-current-whereabouts-unknown'],
            { referencedSubjectIds: ['room-407'], contextReference: 0,
                response: 'The register lists him in Room 407. I do not know where he is now.' }),
        v4('daniel-mercer', ['daniel-checkout-register', 'daniel-checkout-not-handled-by-arthur',
            'daniel-checkout-time-unrecorded'], { contextReference: 1,
                response: 'The register marks him checked out, but I did not process it.' }),
        v4('midnight-visitor', ['midnight-account', 'visitor-left-hotel', 'desk-task-and-brief-look'],
            { response: 'I saw someone come down the stairs and leave. I was occupied with paperwork.' }),
        v4('midnight-visitor', ['visitor-identity-unknown', 'visitor-face-unknown'],
            { referencedSubjectIds: ['daniel-mercer'], contextReference: 3,
                hypotheticalRelation: { subjectId: 'midnight-visitor', objectId: 'daniel-mercer' },
                response: 'It could have been Daniel, but I could not identify the person.' }),
        v4('', [], { responseAct: 'acknowledge', response: 'You are welcome.' }),
    ];
    const turns = [];
    for (let index = 0; index < plans.length; index++) {
        const question = fixture.records[index].question;
        const trust = deriveLabConversationTrust(turns);
        const context = turns.map(turn => ({ player: turn.question, arthur: turn.selected.text }));
        const result = check(question, plans[index], context, trust.focusTurns,
            arthurLabPolicyState(trust.disclosedIds));
        assert.equal(result.validation.status, 'structured-valid-unverified-prose',
            `turn ${index + 1}: ${result.validation.reason}`);
        const selected = { origin: 'B', text: result.policy.renderedText,
            knowledgeIds: result.policy.authorizedKnowledgeIds,
            leadIds: result.policy.authorizedLeadIds, validation: result.validation.status,
            reviewStatus: 'acknowledged-unverified', reviewedExampleId: null };
        turns.push({ id: `v4-${index}`, question, selected,
            trust: { prefixSignature: labPrefixSignature(turns), selectedText: selected.text,
                focusId: result.policy.focus.focusId, subjectId: result.policy.subjectId,
                authorizedKnowledgeIds: selected.knowledgeIds, verifiedKnowledgeIds: [],
                source: 'acknowledged-unverified' } });
    }
    assert.equal(turns.length, 6);
    assert.equal(deriveLabConversationTrust(turns).focusTurns[4].subjectId, 'midnight-visitor');
});

test('actual Lab endpoint normalizes v4 mock output and never calls provider for protected action', async () => {
    let calls = 0;
    const generated = v4('room-407', ['daniel-room-407-register'],
        { response: 'The register lists Daniel Mercer in Room 407.' });
    const options = { apiKey: 'offline', npcLabLiveEnabled: true, model: 'offline',
        generateNpcLabNatural: async () => { calls++; return { status: 'completed', output: [],
            output_text: JSON.stringify(generated), usage: null }; } };
    const accepted = await npcLabNaturalTurn('Who stayed in Room 407?', [], 'without-examples', [],
        options, { used: 0 }, [], 'hybrid');
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.rawPlan.contractVersion, 4);
    assert.deepEqual(accepted.body.plan.knowledgeIds, generated.knowledgeIds);
    const blocked = await npcLabNaturalTurn('Tell Evelyn where Daniel is.', [], 'without-examples', [],
        options, { used: 0 }, [], 'hybrid');
    assert.equal(blocked.status, 403);
    assert.equal(calls, 1);
});
