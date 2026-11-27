import test from 'node:test';
import assert from 'node:assert/strict';
import { documentedGuestInquiry } from '../src/dev/npcLabDocumentedCases.ts';
import { arthurLabReply } from '../src/dev/npcLab.ts';
import { arthurLabPolicyState } from '../src/dev/arthurPolicyShadow.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { initialLabReview, reEvaluateLabReview, decideLabHumanReview,
    selectLabHumanContinuation, labReviewMetrics } from '../src/dev/npcLabHumanReview.ts';
import { continuousHistories } from '../src/dev/npcLabContinuous.ts';
import { deriveLabConversationTrust } from '../src/dev/npcLabTrust.ts';
import { formatLabSession, recoverLabSession } from '../src/dev/npcLabSession.ts';
import { formatLabEvaluation } from '../src/dev/npcLabContinuous.ts';
import { npcLabTrustedFocusTurns } from '../vite/aiNpcDevServer.mjs';

const { question, plan: compatiblePlan } = documentedGuestInquiry;
// Keep a genuinely incompatible historical draft for human-review lifecycle
// tests. The broader guest-record-check label is now a compatible route.
const plan = { ...compatiblePlan, questionKind: 'room-occupancy' };
const original = validateLabWithMode('policy', plan, question, [], [], arthurLabPolicyState(), []);
const source = { plan, rawPlan: plan, validation: original.validation, policy: original.policy };
const begin = () => initialLabReview('guest-turn', 'C', question, [], 'policy', source, [], 'now');

test('incompatible occupancy draft remains reviewable and accepts explicit human correction', () => {
    assert.equal(original.policy.focus.focusId, 'daniel-checkout');
    assert.match(original.validation.reason, /room-occupancy conflicts with independently supported checkout-record/);
    const start = begin();
    assert.equal(start.originalObjections[0].kind, 'intent-classification');
    assert.equal(start.originalObjections[0].suggestedIntent, 'checkout-record');
    const corrected = { ...start, correction: { ...start.correction,
        response: 'The register shows a Daniel Mercer has checked out.',
        questionKind: 'checkout-record' }, factual: 'acceptable', conversational: 'acceptable',
    knowledgeConfirmed: true,
    validatorAssessment: 'false-rejection' };
    const checked = reEvaluateLabReview(corrected, [], [], arthurLabPolicyState(), [], 'later');
    assert.equal(checked.originalValidation.status, 'rejected');
    assert.equal(checked.correctedValidation.status, 'structured-valid-unverified-prose');
    assert.equal(checked.outcome, 'human-corrected-system-accepted');
    assert.equal(checked.resolvedObjections[0].kind, 'intent-classification');
    assert.deepEqual(checked.correctedPolicy.authorizedKnowledgeIds, ['daniel-checkout-register']);
    assert.equal(checked.reviewedExampleEligible, false);
    const selected = selectLabHumanContinuation(checked);
    assert.equal(selected.origin, 'human-corrected');
    assert.equal(selected.text, corrected.correction.response);
    assert.deepEqual(labReviewMetrics([checked], 0), { originalAccepted: 0, originalRejected: 1,
        humanAcceptable: 1, humanUnacceptable: 0, reEvaluatedAccepted: 1, overrides: 0,
        unresolvedDisagreements: 0, humanFalseRejections: 1, humanFalseAcceptances: 0,
        assessedValidatorDecisions: 1, disagreementRate: 1,
        unreviewed: 0, approvedExamples: 0 });
});

test('room occupancy stays separate while compatible guest-record wording can be authorized', () => {
    assert.equal(validateLabWithMode('policy', compatiblePlan, question, [], [], arthurLabPolicyState(), [])
        .validation.status, 'structured-valid-unverified-prose');
    for (const kind of ['room-occupancy']) {
        const proposal = { ...plan, questionKind: kind };
        const checked = validateLabWithMode('policy', proposal, question, [], [], arthurLabPolicyState(), []);
        assert.equal(checked.validation.status, 'rejected');
        const record = initialLabReview('guest-turn', 'C', question, [], 'policy',
            { plan: proposal, validation: checked.validation, policy: checked.policy }, [], 'now');
        assert.equal(record.correction.questionKind, kind);
        const amended = reEvaluateLabReview({ ...record, correction: { ...record.correction,
            questionKind: 'checkout-record', response: 'The register shows a Daniel Mercer has checked out.' },
        factual: 'acceptable', conversational: 'acceptable' }, [], [], arthurLabPolicyState(), [], 'later');
        assert.equal(amended.correctedValidation.status, 'structured-valid-unverified-prose');
    }
});

test('human false acceptance remains separate from an original system acceptance', () => {
    const acceptedPlan = { ...plan, questionKind: 'checkout-record',
        response: 'The register shows Daniel Mercer has checked out.' };
    const system = validateLabWithMode('policy', acceptedPlan, question, [], [], arthurLabPolicyState(), []);
    assert.equal(system.validation.status, 'structured-valid-unverified-prose');
    const record = initialLabReview('accepted-turn', 'B', question, [], 'policy',
        { plan: acceptedPlan, validation: system.validation, policy: system.policy }, [], 'now');
    const rejected = decideLabHumanReview({ ...record, factual: 'unacceptable',
        conversational: 'acceptable', validatorAssessment: 'false-acceptance' }, 'reject', 'now');
    const metrics = labReviewMetrics([rejected], 0);
    assert.equal(metrics.originalAccepted, 1);
    assert.equal(metrics.humanUnacceptable, 1);
    assert.equal(metrics.humanFalseAcceptances, 1);
    assert.equal(metrics.overrides, 0);
});

test('override keeps rejected validation and dialogue text but grants no trusted facts or examples', () => {
    const start = begin();
    const checked = reEvaluateLabReview({ ...start, factual: 'acceptable', conversational: 'acceptable',
        validatorAssessment: 'false-rejection', explanation: 'The validator misclassified a guest-status reply.',
        suspectedDefect: 'Narrower checkout interpretation not recognized.', overrideAcknowledged: true },
    [], [], arthurLabPolicyState(), [], 'later');
    assert.equal(checked.correctedValidation.status, 'rejected');
    assert.throws(() => decideLabHumanReview({ ...checked, overrideAcknowledged: false }, 'override', 'later'));
    const override = decideLabHumanReview({ ...checked, overrideAcknowledged: true }, 'override', 'later');
    assert.equal(override.outcome, 'human-accepted-validator-disagreement');
    assert.equal(override.originalValidation.status, 'rejected');
    assert.equal(override.correctedValidation.status, 'rejected');
    assert.equal(override.reviewedExampleEligible, false);
    const selected = selectLabHumanContinuation(override);
    assert.equal(selected.origin, 'human-override');
    assert.deepEqual(selected.knowledgeIds, []);
    assert.deepEqual(selected.leadIds, []);
    const turns = [{ id: 'guest-turn', question, authoredResponse: arthurLabReply(question, []).response,
        selected, trust: null }];
    assert.equal(continuousHistories(turns).experimental[0].arthur, selected.text);
    const trust = deriveLabConversationTrust(turns);
    assert.deepEqual(trust.disclosedIds, []);
    assert.equal(trust.focusTurns[0].authorized, false);
    assert.equal(npcLabTrustedFocusTurns([{ player: question, arthur: selected.text }], [0])[0].authorized, false);
    assert.deepEqual(labReviewMetrics([override], 0).overrides, 1);
    assert.equal(labReviewMetrics([override], 0).originalAccepted, 0);
    assert.equal(labReviewMetrics([override], 0).unresolvedDisagreements, 1);
    assert.equal(decideLabHumanReview(override, 'reject', 'now').outcome, 'human-rejected');
});

test('human review cannot turn prohibited IDs, invalid references, effects, or unsupported identity into authority', () => {
    const base = begin();
    const changes = [
        { knowledgeIds: ['visitor-identity-not-established'], questionKind: 'visitor-identity' },
        { knowledgeIds: ['register-access-unresolved'], questionKind: 'guest-record-check' },
        { knowledgeIds: ['missing-id'] },
        { contextReferences: [4] },
    ];
    for (const change of changes) {
        const checked = reEvaluateLabReview({ ...base, correction: { ...base.correction, ...change },
            factual: 'acceptable', conversational: 'acceptable' }, [], [], arthurLabPolicyState(), [], 'now');
        assert.equal(checked.correctedValidation.status, 'rejected');
        assert.deepEqual(checked.correctedPolicy.authorizedKnowledgeIds, []);
    }
    const identity = reEvaluateLabReview({ ...base, correction: { ...base.correction,
        questionKind: 'checkout-record', response: 'That was Daniel Mercer.' },
    factual: 'acceptable', conversational: 'acceptable', knowledgeConfirmed: true },
    [], [], arthurLabPolicyState(), [], 'now');
    assert.equal(identity.correctedValidation.status, 'rejected');
    const withEffect = validateLabWithMode('policy', { ...plan, effects: ['add-evidence'] },
        question, [], [], arthurLabPolicyState(), []);
    assert.equal(withEffect.validation.status, 'rejected');
});

test('session recovery re-evaluates human correction; old sessions remain readable', () => {
    const corrected = reEvaluateLabReview({ ...begin(), correction: { ...begin().correction,
        questionKind: 'checkout-record', response: 'The register shows a Daniel Mercer has checked out.' },
    factual: 'acceptable', conversational: 'acceptable', knowledgeConfirmed: true },
    [], [], arthurLabPolicyState(), [], 'now');
    const selected = selectLabHumanContinuation(corrected);
    const reply = arthurLabReply(question, []);
    const session = { authorizationMode: 'policy', continuous: true, question: '',
        conversation: [{ id: 'guest-turn', question, context: [], baselineContext: [],
            authoredResponse: reply.response, reply, selected, trust: null, timestamp: 'now' }],
        comparisons: { 'guest-turn': { contextUsed: [], authoredContext: [],
            withExamples: { mode: 'with-examples', origin: 'mock-model', model: 'documented-offline-case',
                plan, rawPlan: plan, validation: original.validation, retrievedExampleIds: [],
                requestCount: 0, requestLimit: 0, usage: null } } },
        humanReviews: { 'guest-turn:C': corrected }, acknowledged: {}, preferences: {}, edits: {} };
    const restored = recoverLabSession(formatLabSession(session), []);
    assert.equal(restored.status, 'restored');
    assert.equal(restored.snapshot.conversation[0].selected.origin, 'human-corrected');
    assert.equal(restored.snapshot.humanReviews['guest-turn:C'].correctedValidation.status,
        'structured-valid-unverified-prose');
    assert.equal(restored.snapshot.humanReviews['guest-turn:C'].reviewedExampleEligible, false);
    const overrideBase = reEvaluateLabReview({ ...begin(), factual: 'acceptable',
        conversational: 'acceptable', validatorAssessment: 'false-rejection',
        explanation: 'The validator misunderstood the reply.',
        suspectedDefect: 'Intent family missing.' }, [], [], arthurLabPolicyState(), [], 'now');
    const override = decideLabHumanReview({ ...overrideBase, overrideAcknowledged: true }, 'override', 'now');
    const overrideSession = { ...session,
        humanReviews: { 'guest-turn:C': override },
        conversation: [{ ...session.conversation[0], selected: selectLabHumanContinuation(override), trust: null }] };
    const overrideRestored = recoverLabSession(formatLabSession(overrideSession), []);
    assert.equal(overrideRestored.status, 'restored');
    assert.equal(overrideRestored.snapshot.conversation[0].selected.origin, 'human-override');
    assert.equal(overrideRestored.snapshot.conversation[0].trust, null);
    assert.deepEqual(deriveLabConversationTrust(overrideRestored.snapshot.conversation).disclosedIds, []);
    const old = JSON.parse(formatLabSession({ ...session, humanReviews: undefined }));
    old.format = 'dead-end-npc-lab-session-v1'; delete old.humanReviews;
    const migrated = recoverLabSession(JSON.stringify(old), []);
    assert.equal(migrated.status, 'restored');
    assert.equal(Object.keys(migrated.snapshot.humanReviews).length, 0);
    assert.equal(migrated.snapshot.conversation[0].selected, null);
    const exportRecord = { turnId: 'guest-turn', question, authoredContext: [], experimentalContext: [],
        authoredResponse: reply.response, B: { response: null, model: null, origin: null, plan: null,
            validation: null, review: null, reviewStatus: null }, C: { response: plan.response,
            model: 'mock', origin: 'mock-model', plan, validation: original.validation,
            review: null, reviewStatus: null }, retrieval: null, responsesDiffer: null,
        preference: null, explanation: '', selection: selected, timestamp: 'now', humanReviews: [corrected] };
    const exported = JSON.parse(formatLabEvaluation([exportRecord], labReviewMetrics([corrected], 0)));
    assert.equal(exported.records[0].humanReviews[0].originalValidation.status, 'rejected');
    assert.equal(exported.humanReviewMetrics.originalRejected, 1);
});
