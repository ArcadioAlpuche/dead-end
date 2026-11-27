import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateNaturalPlan, labQuestionKind } from '../src/dev/npcLabNatural.ts';
import { arthurLabKnowledgeById } from '../src/dev/npcLabKnowledge.ts';
import { buildNpcLabNaturalRequest } from '../vite/aiNpcDevServer.mjs';
import { continuousHistories, selectLabResponse } from '../src/dev/npcLabContinuous.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8G.json', import.meta.url), 'utf8'));
const reasons = [
    /Invalid context reference 1: expected an index between 0 and 0/,
    /uncertaintyIds ID daniel-checkout-handler-unknown is absent from knowledgeIds/,
    /uncertaintyIds ID daniel-checkout-handler-unknown is absent from knowledgeIds/,
    /daniel-checkout-handler-unknown cannot be both a disclosed fact and an uncertainty/,
    /Invalid context reference 3: expected an index between 0 and 2/,
    /Invalid context reference 4: expected an index between 0 and 3/,
    /Invalid context reference 4: expected an index between 0 and 3/,
];

test('all seven original live plans remain rejected with specific independent causes', () => {
    assert.equal(fixture.failures.length, 7);
    for (const [index, item] of fixture.failures.entries()) {
        const result = validateNaturalPlan(item.plan, item.question, item.authoredContext);
        assert.equal(result.status, 'rejected', `${item.turn}:${item.arm}`);
        assert.match(result.reason, reasons[index]);
    }
});

test('seven corrected structured equivalents pass without relaxing context or fact checks', () => {
    const repaired = fixture.failures.map((item) => {
        const plan = structuredClone(item.plan);
        if (item.turn === 1) {
            plan.contextReferences = [0];
            plan.knowledgeIds.push('daniel-checkout-register');
        } else if (item.turn === 2) {
            plan.knowledgeIds.push('daniel-checkout-handler-unknown');
        } else if (item.turn === 3 && item.arm === 'B') {
            plan.knowledgeIds.push('daniel-checkout-not-handled-by-arthur');
            plan.disclosedFactIds = ['daniel-checkout-not-handled-by-arthur'];
        } else if (item.turn === 3) {
            plan.contextReferences = [2];
            plan.knowledgeIds = ['daniel-checkout-handler-unknown'];
            plan.disclosedFactIds = [];
        } else {
            plan.contextReferences = [];
        }
        return { ...item, plan };
    });
    for (const item of repaired) {
        assert.equal(validateNaturalPlan(item.plan, item.question, item.authoredContext).status,
            'structured-valid-unverified-prose', `${item.turn}:${item.arm}`);
    }
    assert.equal(labQuestionKind(repaired[1].question, repaired[1].authoredContext), 'checkout-irregularity');
    assert.equal(arthurLabKnowledgeById('daniel-checkout-initials-blank').kind, 'hotel-record');
    assert.equal(arthurLabKnowledgeById('daniel-checkout-not-handled-by-arthur').kind, 'observed');
    assert.equal(arthurLabKnowledgeById('daniel-checkout-handler-unknown').kind, 'unconfirmed');
});

test('diagnostics name wrong fields while unauthorized knowledge, claims, leads, and effects stay rejected', () => {
    const item = fixture.failures[1];
    const valid = { ...item.plan,
        knowledgeIds: ['daniel-checkout-initials-blank', 'daniel-checkout-handler-unknown'] };
    const check = plan => validateNaturalPlan(plan, item.question, item.authoredContext);
    assert.match(check({ ...valid, knowledgeIds: ['room-access'] }).reason,
        /Knowledge ID room-access is not permitted for checkout-irregularity/);
    assert.match(check({ ...valid, disclosedFactIds: ['daniel-checkout-handler-unknown'] }).reason,
        /cannot be both a disclosed fact and an uncertainty/);
    assert.match(check({ ...valid, disclosedFactIds: [], uncertaintyIds: ['daniel-checkout-initials-blank'] }).reason,
        /Uncertainty ID daniel-checkout-initials-blank has kind hotel-record/);
    assert.match(check({ ...valid, leadIds: ['daniel-checkout-initials-blank'] }).reason,
        /Lead ID daniel-checkout-initials-blank is not authorized/);
    assert.match(check({ ...valid, effects: ['discover-evidence'] }).reason, /Plans cannot propose game-state effects/);
    assert.match(check({ ...valid, response: 'The checkout was forged.' }).reason,
        /Draft appears to assert unsupported case facts/);
    const witness = fixture.failures[0];
    assert.equal(validateNaturalPlan({ ...witness.plan, contextReferences: [0],
        knowledgeIds: ['daniel-checkout-register', 'daniel-checkout-unwitnessed'],
        response: 'I saw Daniel Mercer leave the hotel.' }, witness.question, witness.authoredContext).status, 'rejected');
    assert.match(validateNaturalPlan({ ...valid, contextReferences: [2] }, item.question, item.authoredContext).reason,
        /Invalid context reference 2: expected an index between 0 and 1/);
});

test('request instructions enumerate valid prior indexes and authored category derivation', () => {
    const item = fixture.failures[4];
    const request = buildNpcLabNaturalRequest({ model: 'mock', question: item.question,
        context: item.authoredContext });
    assert.match(request.instructions, /3 prior turn\(s\); valid indexes are 0, 1, 2/);
    assert.match(request.instructions, /current player question is not indexed/);
    assert.match(request.instructions, /Prior-turn index map.*"index":2/);
    assert.match(request.instructions, /The game derives their epistemic categories/);
    assert.match(request.instructions, /Selection never proves your prose expressed or verified a fact/);
    const empty = buildNpcLabNaturalRequest({ model: 'mock', question: 'Hello.', context: [] });
    assert.match(empty.instructions, /0 prior turn\(s\); valid indexes are none/);
});

test('explicit continuation differs from a human preference and carries selected wording', () => {
    const candidate = { plan: { response: 'No, I did not see him leave.', knowledgeIds: ['daniel-checkout-unwitnessed'], leadIds: [] },
        validation: { status: 'structured-valid-unverified-prose', validStructure: true,
            reason: 'Bounded.', unsupportedClaims: [] } };
    const selected = selectLabResponse('B', 'Authored answer.', candidate, null, true);
    assert.equal(selected.selection?.origin, 'B');
    const history = continuousHistories([{ id: 'turn-1', question: 'Did you see him leave?',
        authoredResponse: 'Authored answer.', selected: selected.selection, preference: 'C' }]);
    assert.equal(history.experimental[0].arthur, candidate.plan.response);
    assert.equal(history.authored[0].arthur, 'Authored answer.');
});
