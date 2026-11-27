import test from 'node:test';
import assert from 'node:assert/strict';
import { arthurLabReply, labDataset, mergeLabExamples, parseLabExamples, reviewLabTurn } from '../src/dev/npcLab.ts';
import { labQuestionKind, validateNaturalPlan } from '../src/dev/npcLabNatural.ts';
import { retrieveLabExamples, diagnoseLabRetrieval } from '../src/dev/npcLabRetrieval.ts';
import { arthurLabKnowledge, arthurLabKnowledgeById } from '../src/dev/npcLabKnowledge.ts';
import { arthurLabCharacter } from '../src/dev/npcLabCharacter.ts';
import { buildNpcLabNaturalRequest, npcLabNaturalTurn, NPC_LAB_NATURAL_PATH } from '../vite/aiNpcDevServer.mjs';

const ratings = { factual: 'pass', conversational: 'pass', useful: 'pass' };
const plan = (questionKind, response, knowledgeIds = [], extras = {}) => ({
    meaning: 'A question about the stated subject.', questionKind, contextReferences: [],
    knowledgeIds, disclosedFactIds: [], uncertaintyIds: [], leadIds: [],
    purpose: 'answer', response, ...extras,
});

test('room, Daniel, and record questions have distinct local comparison frames', () => {
    const cases = [
        ['Who stayed in Room 407?', 'room-occupancy'], ['Where is Room 407?', 'room-location'],
        ['Did the visitor come from Room 407?', 'visitor-room-origin'],
        ['Can I inspect Room 407?', 'room-access'], ['Do you know who Daniel is?', 'daniel-personal'],
        ['Could the person you saw have been Daniel?', 'visitor-identity'],
        ['Can you check whether Daniel is staying here?', 'guest-record-check'],
        ['Can you show me who was registered?', 'guest-disclosure'],
        ['Who are you?', 'self-introduction'], ['Where should I start looking?', 'investigative-lead'],
        ['Did anyone leave the hotel last night?', 'departure'],
        ['I think you are hiding something.', 'open'],
    ];
    for (const [question, kind] of cases) assert.equal(labQuestionKind(question, []), kind, question);
    assert.equal(labQuestionKind('What about him?', []), 'ambiguous');
    assert.equal(labQuestionKind('What about him?', [{ player: 'Who is Daniel?', arthur: 'Which person?' }]), 'ambiguous');
});

test('structured plan validation bounds facts, unknowns, leads, context, and state effects', () => {
    const question = 'Has anything unusual happened around here?';
    const good = plan('observation', 'Someone came downstairs around midnight.', ['midnight-account'],
        { disclosedFactIds: ['midnight-account'], leadIds: ['midnight-account'] });
    assert.equal(validateNaturalPlan(good, question, []).status, 'structured-valid-unverified-prose');
    assert.equal(validateNaturalPlan({ ...good, knowledgeIds: ['unknown-secret'] }, question, []).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...good, questionKind: 'room-occupancy' }, question, []).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...good, effects: ['add-evidence'] }, question, []).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...good, leadIds: ['room-access'], knowledgeIds: ['midnight-account', 'room-access'] }, question, []).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...good, contextReferences: [0] }, question, []).status, 'rejected');
    assert.equal(validateNaturalPlan(plan('guest-disclosure', 'Here is every guest.', ['disclosure-policy-unresolved'],
        { disclosedFactIds: ['disclosure-policy-unresolved'] }), 'Can you show me who was registered?', []).status, 'rejected');
    const falseOrigin = plan('visitor-room-origin', 'The person came from Room 407.',
        ['room-origin-unknown'], { uncertaintyIds: ['room-origin-unknown'] });
    assert.deepEqual(validateNaturalPlan(falseOrigin, 'Did the person come from Room 407?', []).unsupportedClaims,
        ['room-origin-407']);
    assert.deepEqual(validateNaturalPlan(plan('visitor-identity', 'Daniel Mercer is the visitor.'),
        'Who was that visitor?', []).unsupportedClaims, ['unprompted-daniel-surname']);
    assert.deepEqual(validateNaturalPlan(plan('guest-disclosure', 'Policy says I cannot show guest records.',
        ['disclosure-policy-unresolved'], { uncertaintyIds: ['disclosure-policy-unresolved'] }),
    'Can you show me who was registered?', []).unsupportedClaims, ['invented-register-policy']);
    assert.equal(validateNaturalPlan(plan('social', 'Good day.', []), 'How are you?', []).status,
        'structured-valid-unverified-prose');
});

test('Phase 8D follow-ups use independently grounded relations without inventing a reason or room origin', () => {
    const context = [{ player: 'Did you see anyone last night?',
        arthur: 'Someone came down from upstairs around midnight carrying a coat. I did not see a face.' }];
    const sighting = 'You mentioned someone coming downstairs. What exactly did you see?';
    const look = "Why didn't you get a better look at them?";
    const stay = 'Could that person have been staying in Room 407?';
    assert.equal(labQuestionKind(sighting, context), 'observation');
    assert.equal(labQuestionKind(look, context), 'observation-gap');
    assert.equal(labQuestionKind(stay, context), 'room-occupancy');
    assert.equal(arthurLabReply(sighting, context).plan.responseId, 'observation');
    assert.equal(arthurLabReply(look, context).plan.responseId, 'observationGap');
    assert.equal(arthurLabReply(stay, context).plan.responseId, 'occupant');
    assert.equal(validateNaturalPlan(plan('open', 'Someone came down carrying a coat.', ['midnight-account'],
        { disclosedFactIds: ['midnight-account'] }), sighting, context).status, 'structured-valid-unverified-prose');
    assert.equal(validateNaturalPlan(plan('visitor-identity', 'I did not see their face.',
        ['visitor-face-unknown'], { uncertaintyIds: ['visitor-face-unknown'] }), look, context).status,
    'structured-valid-unverified-prose');
    assert.equal(validateNaturalPlan(plan('open', 'The register lists Daniel Mercer in Room 407.',
        ['daniel-room-407-register'], { disclosedFactIds: ['daniel-room-407-register'] }), stay, context).status,
    'rejected', 'the visitor is not established as the registered Room 407 guest');
    assert.equal(validateNaturalPlan(plan('visitor-room-origin', 'They came from Room 407.',
        ['room-origin-unknown']), stay, context).status, 'rejected');
    assert.deepEqual(validateNaturalPlan(plan('observation-gap', 'I was occupied with desk paperwork and only looked up briefly.',
        ['desk-task-and-brief-look'], { disclosedFactIds: ['desk-task-and-brief-look'] }), look, context).unsupportedClaims,
    []);
    assert.deepEqual(validateNaturalPlan(plan('observation', 'Someone came down. I could not tell which room.',
        ['midnight-account'], { disclosedFactIds: ['midnight-account'] }), sighting, context).relevanceWarnings,
    ['unrelated-room-caveat']);
    assert.equal(labQuestionKind('Why did you miss their face?', []), 'open', 'ungrounded pronoun stays open');
});

test('knowledge inventory separates unspecified gaps from observations and uncertainty', () => {
    assert.equal(arthurLabKnowledgeById('register-access-unresolved').kind, 'unspecified');
    assert.equal(arthurLabKnowledgeById('disclosure-policy-unresolved').kind, 'unspecified');
    assert.equal(arthurLabKnowledgeById('midnight-account').kind, 'observed');
    assert.ok(arthurLabKnowledge.every(item => item.source));
    assert.equal(arthurLabKnowledgeById('desk-task-and-brief-look').kind, 'observed');
    assert.equal(arthurLabKnowledgeById('visitor-pace-impression').kind, 'subjective-impression');
});

test('repetition, topic switches, pronouns, and accusations remain bounded', () => {
    const account = [{ player: 'What did you see last night?',
        arthur: 'Someone came down from upstairs carrying a coat.' }];
    assert.equal(labQuestionKind('What exactly did you see?', account), 'observation');
    assert.equal(labQuestionKind('What about him?', account), 'open',
        'the Lab classifier cannot resolve an ungrounded pronoun into an identity');
    assert.equal(labQuestionKind('Where is Room 407?', account), 'room-location');
    assert.equal(labQuestionKind('What exactly did you see?', [{ player: 'Where is Room 407?',
        arthur: 'Fourth floor, three flights up.' }]), 'open');
    assert.equal(arthurLabReply('I think you are hiding something.', account).plan.responseId, 'accusation');
    assert.equal(arthurLabReply('What did you see last night?', account).plan.responseId, 'observation');
    assert.equal(validateNaturalPlan(plan('open', 'Daniel Mercer was the visitor.',
        ['visitor-identity-not-established']), 'What about him?', account).status, 'rejected');
});

test('retrieval diagnostics expose classification separately from factual and supply decisions', () => {
    const context = [{ player: 'Did you see anyone?', arthur: 'Someone came downstairs carrying a coat.' }];
    const question = 'You mentioned someone coming downstairs. What exactly did you see?';
    const reply = arthurLabReply(question, context);
    const approved = reviewLabTurn('phase-8d', question, context, reply, 'approved', '', '', 'now', ratings,
        { intendedMeaning: 'Observation', intendedPurpose: 'answer', behaviorNotes: '',
            reviewedKnowledgeIds: [], reviewedLeadIds: [], reviewedContext: null });
    const report = diagnoseLabRetrieval(question, context, 'answer', reply.plan.knowledgeIds, [approved]);
    assert.equal(report.candidates[0].questionClassification.kind, 'observation');
    assert.equal(report.candidates[0].questionClassification.compatible, true);
    assert.equal(report.candidates[0].reviewEligible, true);
    assert.equal(report.candidates[0].suppliedToModel, true);
});

test('six-turn mock natural conversation keeps references separate and no invented canon is authorized', () => {
    const questions = [
        ['Do you know who Daniel is?', 'daniel-personal', [], 'Who do you mean by Daniel?'],
        ['Have you seen anything strange lately?', 'observation', ['midnight-account'], 'Someone came downstairs around midnight carrying a coat.'],
        ['Do you think the person you saw could have been Daniel?', 'visitor-identity',
            ['visitor-face-unknown'], 'I did not see a face, so I cannot say who it was.'],
        ['Can you check whether Daniel is staying here?', 'guest-record-check',
            ['register-access-unresolved'], 'I cannot confirm that from what I know.'],
        ['Did the person you saw come from Room 407?', 'visitor-room-origin',
            ['room-origin-unknown'], 'I could not tell which room they came from.'],
        ['Is there anything else you think I should know?', 'open', [], 'Could you be more specific?'],
    ];
    const context = [];
    for (const [question, kind, ids, draft] of questions) {
        const proposal = plan(kind, draft, ids,
            { uncertaintyIds: ids.filter(id => id !== 'midnight-account'
                && arthurLabKnowledgeById(id)?.kind !== 'unspecified'),
                disclosedFactIds: ids.filter(id => id === 'midnight-account') });
        assert.equal(validateNaturalPlan(proposal, question, context).status,
            'structured-valid-unverified-prose', question);
        context.push({ player: question, arthur: arthurLabReply(question, context).response });
    }
    assert.equal(context.length, 6);
    assert.ok(arthurLabCharacter.traits.includes('professional and courteous'));
});

test('reviewed retrieval uses lexical/context overlap, filters negatives and stale policies, and keeps rewrites separate', () => {
    const context = [{ player: 'Who was that person?', arthur: 'I did not see a face.' }];
    const reply = arthurLabReply('Did you see the visitor?', context);
    const base = reviewLabTurn('approved-one', 'Did you see the visitor?', context, reply,
        'approved', '', '', '2026-11-23T12:00:00Z', ratings,
        { intendedMeaning: 'Arthur sighting', intendedPurpose: 'answer', behaviorNotes: 'brief',
            reviewedKnowledgeIds: [], reviewedLeadIds: [], reviewedContext: null });
    const rejected = reviewLabTurn('rejected-one', 'Did you see the visitor?', context, reply,
        'rejected', '', 'bad', '2026-11-23T12:01:00Z', ratings);
    const rewrite = reviewLabTurn('rewrite-one', 'Did you notice that person?', context, reply,
        'rewritten', 'I only saw someone come downstairs.', 'clearer', '2026-11-23T12:02:00Z', ratings);
    assert.deepEqual(rewrite.reviewedKnowledgeIds, [], 'A rewrite does not inherit original factual references');
    assert.equal(rewrite.response, reply.response);
    assert.equal(rewrite.finalResponse, 'I only saw someone come downstairs.');
    assert.deepEqual(rewrite.reviewedContext, null);
    const stale = { ...base, id: 'stale', reviewedKnowledgeIds: ['disclosure-policy-unresolved'],
        knowledgeIds: ['disclosure-policy-unresolved'] };
    const picked = retrieveLabExamples('Have you seen that visitor?', context, 'answer',
        ['midnight-account'], [base, rejected, rewrite, stale]);
    assert.ok(picked.some(item => item.id === base.id));
    assert.ok(picked.some(item => item.id === rewrite.id));
    assert.ok(picked.every(item => item.use === 'style-only'));
    assert.ok(!picked.some(item => ['rejected-one', 'stale'].includes(item.id)));
    assert.deepEqual(parseLabExamples(labDataset([base, rejected, rewrite])), [base, rejected, rewrite]);
    assert.deepEqual(parseLabExamples(JSON.stringify([{ ...base, reviewedContext: 'not turns' }])), []);
    assert.deepEqual(mergeLabExamples([base], [base, rewrite]).map(item => item.id), ['approved-one', 'rewrite-one']);
});

test('the live natural endpoint uses two explicit arms, reviewed style cues, and a shared failure-counting budget', async () => {
    const question = 'Has anything unusual happened around here?';
    const base = arthurLabReply(question, []);
    const reviewed = reviewLabTurn('example-1', question, [], base, 'approved', '', '', 'now', ratings);
    const calls = [];
    const budget = { used: 0 };
    const mock = async request => {
        calls.push(request);
        return { status: 'completed', output: [], output_text: JSON.stringify(plan('observation',
            'Someone came down around midnight.', ['midnight-account'], { disclosedFactIds: ['midnight-account'] })) };
    };
    const options = { apiKey: 'test-key', model: 'mock', npcLabLiveEnabled: true,
        npcLabMaxRequests: 2, generateNpcLabNatural: mock };
    assert.equal((await npcLabNaturalTurn(question, [], 'without-examples', [],
        { ...options, npcLabLiveEnabled: false }, budget)).status, 503);
    const no = await npcLabNaturalTurn(question, [], 'without-examples', [reviewed], options, budget);
    assert.equal(no.status, 200);
    assert.deepEqual(no.body.retrievedExampleIds, []);
    const yes = await npcLabNaturalTurn(question, [], 'with-examples', [reviewed], options, budget);
    assert.equal(yes.status, 200);
    assert.deepEqual(yes.body.retrievedExampleIds, ['example-1']);
    assert.equal((await npcLabNaturalTurn(question, [], 'with-examples', [reviewed], options, budget)).status, 429);
    assert.equal(budget.used, 2);
    assert.equal(calls[0].examples.length, 0);
    assert.equal(calls[1].examples[0].use, 'style-only');
    const request = buildNpcLabNaturalRequest({ model: 'mock', question, context: [], examples: calls[1].examples });
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.match(request.instructions, /STYLE CUES ONLY/);
    assert.doesNotMatch(JSON.stringify(request), /test-key|OPENAI_API_KEY|refuge/);
    assert.equal(NPC_LAB_NATURAL_PATH, '/__dev/npc-lab/natural');
});
