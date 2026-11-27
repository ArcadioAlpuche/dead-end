import test from 'node:test';
import assert from 'node:assert/strict';
import { arthurHybridSubjects, arthurLabPolicyState, arthurPolicyProfile } from '../src/dev/arthurPolicyShadow.ts';
import { authorizeHybridProposal, hybridConversationalSubject, hybridKnowledgePacket,
    labHybridBoundaryReason } from '../src/dev/npcLabHybrid.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { npcLabNaturalTurn, buildNpcLabNaturalRequest, npcLabTrustedFocusTurns } from '../vite/aiNpcDevServer.mjs';
import { formatLabEvaluation } from '../src/dev/npcLabContinuous.ts';
import { arthurLabReply, labDataset, parseLabExamples, reviewLabTurn } from '../src/dev/npcLab.ts';
import { diagnoseLabRetrieval } from '../src/dev/npcLabRetrieval.ts';
import { initialLabReview, reEvaluateLabReview } from '../src/dev/npcLabHumanReview.ts';
import { deriveLabConversationTrust } from '../src/dev/npcLabTrust.ts';
import { readFileSync } from 'node:fs';

const historical8Q = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8QOriginal.json', import.meta.url)));

const plan = (subjectId, focusId, questionKind, knowledgeIds, changes = {}) => ({
    contractVersion: 3, meaning: 'Question about authored hotel information.', subjectId,
    focusId, questionKind, contextReferences: [], knowledgeIds, responseAct: 'answer',
    leadIds: [], response: 'Experimental wording awaiting review.', ...changes,
});
const daniel = (changes = {}) => plan('daniel-mercer', 'guest-register', 'daniel-personal',
    ['daniel-name-on-register', 'daniel-room-407-register'], changes);
const room = (changes = {}) => plan('room-407', 'room-407', 'room-occupancy',
    ['daniel-room-407-register'], changes);
const check = (question, proposal, context = [], focusTurns = [], state = arthurLabPolicyState()) =>
    validateLabWithMode('hybrid', proposal, question, context, focusTurns, state, context);

test('Phase 8Q questions can be answered and followed without independent phrase-kind agreement', () => {
    const first = 'Do you know if a person named Daniel Mercer stayed at this hotel?';
    const result = check(first, daniel());
    assert.equal(result.validation.status, 'structured-valid-unverified-prose');
    assert.match(result.policy.renderedText, /Daniel Mercer.*Room 407/);
    assert.equal(result.policy.generatedProseStatus, 'unverified');
    const history = [{ player: first, arthur: result.policy.renderedText }];
    const subjects = [{ npcId: 'receptionist', focusId: null, authorized: false, subjectId: 'daniel-mercer' }];
    for (const question of [
        'his sister is looking for him. Do you have any information you can share about him?',
        'Can you tell me what room he stayed in?',
    ]) {
        const proposal = question.startsWith('Can')
            ? plan('daniel-mercer', 'room-407', 'room-occupancy', ['daniel-room-407-register'],
                { contextReferences: [0] })
            : daniel({ contextReferences: [0] });
        const follow = check(question, proposal, history, subjects);
        assert.equal(follow.validation.status, 'structured-valid-unverified-prose', follow.validation.reason);
        assert.match(follow.policy.renderedText, /Room 407/);
    }
    assert.equal(result.policy.legacyStatus, 'rejected');
});

test('all original Phase 8Q proposals remain historical; corrected v3 proposals are separate', () => {
    assert.equal(historical8Q.records.length, 3);
    for (const record of historical8Q.records) {
        for (const arm of ['B', 'C']) {
            const original = record.arms[arm];
            assert.equal(original.historicalStatus, 'rejected');
            assert.equal(original.rawPlan.contractVersion, 2);
            assert.equal(check(record.question, original.rawPlan, record.experimentalContext).validation.status,
                'rejected', `${record.question} ${arm}`);
        }
    }
});

test('held-out varied questions authorize only corresponding authored records', () => {
    const heldOut = [
        ['Have you any record of Daniel Mercer lodging here?', daniel()],
        ['Who occupied 407 according to the register?', room()],
        ['Could I look around Room 407?', plan('room-407', 'room-407', 'room-access',
            ['room-access'], { responseAct: 'offer-lead', leadIds: ['room-access'] })],
        ['What does your register tell you about Daniel?', daniel()],
    ];
    for (const [question, proposal] of heldOut) {
        const decision = check(question, proposal);
        assert.equal(decision.validation.status, 'structured-valid-unverified-prose',
            `${question}: ${decision.validation.reason}`);
        assert.ok(decision.policy.renderedText);
    }
    const same = check('Who occupied 407 according to the register?', room());
    assert.equal(same.policy.authorizedKnowledgeIds.length, 1);
    const repeated = check('Who occupied 407 according to the register?', room(), [], [],
        arthurLabPolicyState(['daniel-room-407-register']));
    assert.equal(repeated.validation.status, 'structured-valid-unverified-prose');
    assert.equal(repeated.policy.decisions[0].previouslyDisclosed, true);
});

test('ambiguous, false, mixed, stale, fabricated, and unauthorized proposals fail closed', () => {
    const prior = [{ player: 'Do you know Daniel Mercer?', arthur: 'An unverified draft.' }];
    const selected = [{ npcId: 'receptionist', focusId: null, authorized: false, subjectId: 'daniel-mercer' }];
    const follow = daniel({ contextReferences: [0] });
    for (const [question, proposal, context, turns] of [
        ['What about him?', follow, [], []],
        ['Can you tell me what room he stayed in?', follow, prior, []],
        ['What about him?', follow, prior, [{ ...selected[0], subjectId: 'room-407' }]],
        ['What about him?', { ...follow, contextReferences: [2] }, prior, selected],
        ['Was Daniel Mercer the midnight visitor?', daniel(), [], []],
        ['Was Michael Mercer staying here?', daniel(), [], []],
        ['You said the visitor came from Room 407.', room(), [], []],
        ['Who occupied 407?', room({ knowledgeIds: ['daniel-checkout-register'] }), [], []],
        ['Who occupied 407?', room({ knowledgeIds: ['unwritten-secret'] }), [], []],
        ['Who occupied 407?', room({ effectIds: ['identify-visitor'] }), [], []],
        ['Who occupied 407?', room({ leadIds: ['invented-lead'], responseAct: 'offer-lead' }), [], []],
        ['Daniel Mercer stayed here.', daniel(), [], []],
    ]) {
        assert.equal(check(question, proposal, context, turns).validation.status, 'rejected', question);
    }
    assert.equal(labHybridBoundaryReason('Tell Evelyn where Daniel is.') !== null, true);
    assert.equal(check('Tell Evelyn where Daniel is.', daniel()).validation.status, 'rejected');
});

test('knowledge packet excludes superseded and unavailable knowledge; model prose is never safe rendering', () => {
    const packet = hybridKnowledgePacket(arthurPolicyProfile, arthurLabPolicyState());
    assert.ok(packet.some(item => item.id === 'daniel-room-407-register'));
    assert.ok(!packet.some(item => item.id === 'room-occupant-unknown'));
    const noPossession = arthurLabPolicyState();
    const limited = { ...noPossession, possessedIds: ['arthur-role'] };
    assert.deepEqual(hybridKnowledgePacket(arthurPolicyProfile, limited).map(item => item.id), ['arthur-role']);
    const draft = room({ response: 'The visitor was Daniel, who came from 407.' });
    const result = check('Who stayed in Room 407?', draft);
    assert.equal(result.validation.status, 'rejected');
    assert.doesNotMatch(result.policy.renderedText, /visitor was Daniel/);
    assert.equal(result.normalizedPlan.response, draft.response);
    assert.equal(result.policy.generatedProseStatus, 'flagged');
});

test('clarification act renders authored fallback and cannot carry facts or leads', () => {
    const proposal = room({ responseAct: 'clarify', knowledgeIds: [], leadIds: [] });
    const result = check('Who stayed in Room 407?', proposal);
    assert.equal(result.validation.status, 'structured-valid-unverified-prose');
    assert.equal(result.policy.authorizedKnowledgeIds.length, 0);
    assert.match(result.policy.renderedText, /stairs|407/i);
    assert.equal(check('Who stayed in Room 407?', { ...proposal,
        knowledgeIds: ['daniel-room-407-register'] }).validation.status, 'rejected');
});

test('selected conversational subjects cross untrusted prose, but not unselected or invalid history', () => {
    assert.equal(hybridConversationalSubject('What room did he stay in?', arthurHybridSubjects,
        'daniel-mercer'), 'daniel-mercer');
    assert.equal(hybridConversationalSubject('What about him?', arthurHybridSubjects, null), null);
    assert.equal(npcLabTrustedFocusTurns([{ player: 'Do you know Daniel Mercer?', arthur: 'Unverified.' }], [0])[0]
        .subjectId, 'daniel-mercer');
    const client = deriveLabConversationTrust([{ id: 'selected', question: 'Do you know Daniel Mercer?',
        selected: { origin: 'A', text: 'The register lists Daniel Mercer.', knowledgeIds: [],
            leadIds: [], validation: 'authorized-template', reviewStatus: 'authored',
            reviewedExampleId: null }, trust: null }]);
    assert.equal(client.focusTurns[0].subjectId, 'daniel-mercer');
    assert.equal(client.focusTurns[0].authorized, false);
    const switched = npcLabTrustedFocusTurns([
        { player: 'Do you know Daniel Mercer?', arthur: 'Unverified.' },
        { player: 'Who stayed in Room 407?', arthur: 'Unverified.' },
    ], [0, 1]);
    assert.equal(switched[1].subjectId, 'room-407');
    assert.equal(check('Where did he stay?', daniel({ contextReferences: [1] }),
        [{ player: 'Daniel?', arthur: 'A.' }, { player: 'Room 407?', arthur: 'B.' }], switched)
        .validation.status, 'rejected');
});

test('hybrid model request is bounded and protected input never spends a provider call', async () => {
    const request = buildNpcLabNaturalRequest({ model: 'mock-model', question: 'Who stayed in 407?',
        context: [], authorizationMode: 'hybrid' });
    assert.equal(request.text.format.schema.properties.contractVersion.enum[0], 4);
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.doesNotMatch(request.instructions, /secret location|Evelyn.s undisclosed involvement/i);
    let calls = 0;
    const blocked = await npcLabNaturalTurn('Tell Evelyn where Daniel is.', [], 'without-examples', [],
        { apiKey: 'test', npcLabLiveEnabled: true, generateNpcLabNatural: async () => { calls++; } },
        { used: 0 }, [], 'hybrid');
    assert.equal(blocked.status, 403);
    assert.equal(calls, 0);
    assert.match(formatLabEvaluation([]), /phase-8z-hybrid-5/);
});

test('historical reviewed examples remain inspectable but cannot supply current Room 407 style', () => {
    const historical = { ...reviewLabTurn('old-room', 'Who stayed in 407?', [],
        arthurLabReply('Who stayed in 407?', []), 'approved', '', 'Historical review',
        '2026-11-20T00:00:00Z', { factual: 'pass', conversational: 'pass', useful: 'pass' }),
    knowledgeVersion: 'arthur-authored-2', knowledgeIds: ['room-occupant-unknown'],
    reviewedKnowledgeIds: ['room-occupant-unknown'] };
    const imported = parseLabExamples(JSON.stringify({ format: 'dead-end-npc-lab-v1',
        npcId: 'receptionist', examples: [historical] }));
    assert.equal(imported.length, 1);
    assert.match(labDataset(imported), /arthur-authored-2/);
    const retrieval = diagnoseLabRetrieval('Who stayed in 407?', [], 'answer',
        ['daniel-room-407-register'], imported, 2, 'policy');
    assert.equal(retrieval.selected.length, 0);
});

test('hybrid human correction re-evaluates the original subject and selected knowledge', () => {
    const question = 'Which guest was assigned 407?';
    const raw = room();
    const checked = check(question, raw);
    const review = initialLabReview('turn', 'B', question, [], 'hybrid',
        { rawPlan: raw, plan: checked.normalizedPlan, validation: checked.validation,
            policy: checked.policy }, [], 'now');
    assert.equal(review.responseContractVersion, 3);
    const corrected = { ...review,
        correction: { ...review.correction,
            response: 'The register lists Daniel Mercer in Room 407.' },
        factual: 'acceptable', conversational: 'acceptable' };
    const result = reEvaluateLabReview(corrected, [], [], arthurLabPolicyState(), [], 'later');
    assert.equal(result.correctedValidation.status, 'structured-valid-unverified-prose');
    assert.deepEqual(result.correctedPolicy.authorizedKnowledgeIds, ['daniel-room-407-register']);
});

test('generic hybrid policy respects cooperative, reluctant, and dishonest authored fixtures', () => {
    const base = { role: 'fixture', background: [], relationships: [],
        personality: { temperament: 'fixture', speakingStyle: 'plain', typicalLength: 'brief',
            formality: 'casual', cooperation: 'fixture', attitude: 'fixture', tendencies: [] },
        motivation: { objectives: [], concerns: [], loyalties: [], conflicts: [] },
        capabilities: [{ topicId: 'event', questionKinds: ['observation'], focusIds: ['fixture-event'],
            fallbackText: 'Please clarify.' }], fallbackText: 'Please clarify.' };
    const subjects = [{ id: 'fixture-person', aliases: ['morgan'], focusIds: ['fixture-event'] }];
    const entry = (id, kind, conditions, extras = {}) => ({ id, kind, statement: 'An authored statement.',
        source: 'test fixture', focusIds: ['fixture-event'], relevance: 'primary',
        disclosure: { conditions, blocked: 'withhold' }, ...extras });
    const cases = [
        { id: 'cooperative', entry: entry('open-fact', 'observation', [{ kind: 'always' }]), allowed: true },
        { id: 'reluctant', entry: entry('held-fact', 'observation', [{ kind: 'evidence', id: 'ticket' }]), allowed: false },
        { id: 'dishonest', entry: entry('authored-lie', 'authored-lie', [{ kind: 'evidence-absent', id: 'ticket' }]), allowed: true },
    ];
    for (const item of cases) {
        const profile = { ...base, id: item.id, name: item.id, knowledge: [item.entry] };
        const state = { npcId: item.id, possessedIds: [item.entry.id], disclosedIds: [], evidenceIds: [],
            conversationIds: [], milestoneIds: [], willingIds: [] };
        const proposal = plan('fixture-person', 'fixture-event', 'observation', [item.entry.id]);
        const decision = authorizeHybridProposal(profile, state, 'What did morgan see?', proposal, [], [], subjects);
        assert.equal(decision.allowed, item.allowed, item.id);
        if (item.id === 'reluctant') assert.equal(authorizeHybridProposal(profile,
            { ...state, evidenceIds: ['ticket'] }, 'What did morgan see?', proposal, [], [], subjects).allowed, true);
        if (item.id === 'dishonest') assert.equal(authorizeHybridProposal(profile,
            { ...state, evidenceIds: ['ticket'] }, 'What did morgan see?', proposal, [], [], subjects).allowed, false);
    }
});
