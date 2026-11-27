import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { GameSession } from '../src/core/session.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';
import { arthurInvestigativePolicy } from '../src/conversation/arthurInvestigativeRoutes.ts';
import { arthurLabReply, reviewLabTurn } from '../src/dev/npcLab.ts';
import { labQuestionKind, validateNaturalPlan } from '../src/dev/npcLabNatural.ts';
import { continuousHistories, selectLabResponse } from '../src/dev/npcLabContinuous.ts';
import { diagnoseLabRetrieval } from '../src/dev/npcLabRetrieval.ts';

const questions = [
    "I'm looking into Daniel's disappearance. What can you tell me?",
    'Did Daniel check out?',
    'Did you see him leave?',
    'Was there anything unusual about his checkout?',
    'Do you know who processed it?',
    'You mentioned someone coming down the stairs. Tell me about that.',
    "Why didn't you get a better look?",
];
const routes = ['daniel', 'checkout', 'checkoutWitness', 'checkoutDetail', 'checkoutHandler',
    'observation', 'observationGap'];
const kinds = ['daniel-personal', 'checkout-record', 'checkout-witness', 'checkout-irregularity',
    'checkout-handler', 'observation', 'observation-gap'];
const plan = (response, knowledgeIds, extras = {}) => ({ meaning: 'A bounded answer.',
    questionKind: 'open', contextReferences: [], knowledgeIds, disclosedFactIds: [],
    uncertaintyIds: [], leadIds: [], purpose: 'answer', response, ...extras });

test('seven-turn Phase 8F sequence retains Daniel and checkout referents, then changes to the visitor', () => {
    const context = [];
    for (let i = 0; i < questions.length; i++) {
        const reply = arthurLabReply(questions[i], context);
        assert.equal(reply.plan.responseId, routes[i]);
        assert.equal(labQuestionKind(questions[i], context), kinds[i]);
        const draft = plan(reply.response, reply.plan.knowledgeIds,
            { contextReferences: i ? [i - 1] : [] });
        assert.equal(validateNaturalPlan(draft, questions[i], context).status,
            'structured-valid-unverified-prose', questions[i]);
        context.push({ player: questions[i], arthur: reply.response });
    }
    assert.match(context[2].arthur, /did not see Daniel Mercer leave/i);
    assert.match(context[3].arthur, /initials box.*blank/i);
    assert.match(context[4].arthur, /did not handle the checkout.*do not know who did/i);
    assert.match(context[5].arthur, /stairway.*coat/i);
});

test('sample grounded drafts pass structural review while unsupported claims and fields still fail', () => {
    const checkout = [{ player: questions[1], arthur: arthurLabReply(questions[1], []).response }];
    const witness = plan('No. I did not see Daniel Mercer leave. The register marks him checked out, but I did not process it.',
        ['daniel-checkout-unwitnessed', 'daniel-checkout-register'],
        { disclosedFactIds: ['daniel-checkout-unwitnessed'] });
    assert.equal(validateNaturalPlan(witness, questions[2], checkout).status,
        'structured-valid-unverified-prose');
    const detailContext = [...checkout, { player: questions[2], arthur: witness.response }];
    const detail = plan("The entry has no clerk's initials beside it. I did not handle the checkout, and I don't know why the box is blank.",
        ['daniel-checkout-initials-blank', 'daniel-checkout-handler-unknown'],
        { disclosedFactIds: ['daniel-checkout-initials-blank'], uncertaintyIds: ['daniel-checkout-handler-unknown'] });
    assert.equal(validateNaturalPlan(detail, questions[3], detailContext).status,
        'structured-valid-unverified-prose');
    const visitor = plan('I saw someone emerge from the stairway carrying a coat. I only looked up briefly.',
        ['midnight-account', 'desk-task-and-brief-look']);
    assert.equal(validateNaturalPlan(visitor, questions[5], detailContext).status,
        'structured-valid-unverified-prose');
    const lookContext = [...detailContext, { player: questions[5], arthur: visitor.response }];
    const look = plan('I was occupied with desk paperwork and only looked up briefly. I did not get a clear view of their face.',
        ['desk-task-and-brief-look', 'visitor-face-unknown'],
        { disclosedFactIds: ['desk-task-and-brief-look'], uncertaintyIds: ['visitor-face-unknown'] });
    assert.equal(validateNaturalPlan(look, questions[6], lookContext).status,
        'structured-valid-unverified-prose');
    assert.equal(validateNaturalPlan({ ...witness, response: 'I saw Daniel Mercer leave the hotel.' },
        questions[2], checkout).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...witness, response: 'Daniel left by the front door.' },
        questions[2], checkout).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...witness, knowledgeIds: ['secret-location'] }, questions[2], checkout).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...witness, effects: ['add-evidence'] }, questions[2], checkout).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...witness, contextReferences: [99] }, questions[2], checkout).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...detail, response: 'The checkout was forged.' },
        questions[3], detailContext).status, 'rejected');
    assert.equal(validateNaturalPlan({ ...visitor, knowledgeIds: ['daniel-checkout-register'] },
        questions[5], detailContext).status, 'rejected');
});

test('playable authored follow-ups use the current topic and leave case state untouched', async () => {
    const session = new GameSession(hotel, undefined, mockResponder, arthurInvestigativePolicy);
    assert.ok(session.moveTo({ x: 730, y: 660, facing: 1 }));
    assert.ok(session.interact('receptionist'));
    for (const question of questions.slice(1)) assert.equal(await session.submitMessage(question), true, question);
    const history = session.getSnapshot().conversation.history;
    assert.match(history.at(-1).text, /desk paperwork.*looked up briefly/i);
    assert.ok(history.some(line => /do not know who did/i.test(line.text)));
    assert.deepEqual(session.getSave().cases, {});
    assert.deepEqual(session.getSave().discoveries.map(item => item.id), [
        'receptionist-checkout-account', 'receptionist-checkout-irregularity', 'receptionist-midnight-account-v3',
    ]);
});

test('continuous selection carries chosen wording; retrieval explains empty and stale examples', () => {
    const first = arthurLabReply(questions[0], []);
    const candidate = { plan: plan('The register has his name. What would you like to know?', first.plan.knowledgeIds),
        validation: validateNaturalPlan(plan('The register has his name. What would you like to know?',
            first.plan.knowledgeIds), questions[0], []) };
    const selected = selectLabResponse('B', first.response, candidate, null, true);
    assert.equal(selected.selection?.origin, 'B');
    const turns = [{ id: 'one', question: questions[0], authoredResponse: first.response, selected: selected.selection }];
    assert.equal(continuousHistories(turns).experimental[0].arthur, candidate.plan.response);
    assert.equal(continuousHistories(turns).authored[0].arthur, first.response);
    assert.match(diagnoseLabRetrieval(questions[1], [], 'answer', [], []).summary,
        /No reviewed examples were supplied/);
    const approved = reviewLabTurn('old', questions[1], [], arthurLabReply(questions[1], []),
        'approved', '', '', 'now', { factual: 'pass', conversational: 'pass', useful: 'pass' });
    assert.match(diagnoseLabRetrieval(questions[1], [], 'answer', [], [{ ...approved,
        knowledgeVersion: 'arthur-authored-1' }]).summary, /stale or unrelated/i);
});
