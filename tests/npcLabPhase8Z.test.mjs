import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arthurLabReply, reviewLabTurn } from '../src/dev/npcLab.ts';
import { arthurLabPolicyState } from '../src/dev/arthurPolicyShadow.ts';
import { hybridDraftMetadataGaps } from '../src/dev/npcLabHybrid.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { initialLabReview, labReviewChangeKind, reEvaluateLabReview,
    selectLabHumanContinuation } from '../src/dev/npcLabHumanReview.ts';
import { deriveLabConversationTrust, labPrefixSignature } from '../src/dev/npcLabTrust.ts';
import { diagnoseLabRetrieval } from '../src/dev/npcLabRetrieval.ts';
import { formatLabEvaluation } from '../src/dev/npcLabContinuous.ts';
import { formatLabSession, recoverLabSession } from '../src/dev/npcLabSession.ts';

const live = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8ZLiveOriginal.json', import.meta.url)));
const phase8X = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8XOriginal.json', import.meta.url)));
const validate = (raw, question, context = [], focus = []) =>
    validateLabWithMode('hybrid', raw, question, context, focus, arthurLabPolicyState(), context);

test('bounded prose checks retain natural register paraphrases and flag unsupported additions', () => {
    const room = ['daniel-room-407-register'];
    for (const text of ['The register lists him in Room 407.',
        'According to our records, he was in 407.', 'Room 407, according to the register.'])
        assert.deepEqual(hybridDraftMetadataGaps(text, room), [], text);
    for (const text of ['I know the name from the register, but I don’t know him personally.',
        'I know the name from the register, but I haven’t seen Daniel himself.'])
        assert.match(hybridDraftMetadataGaps(text, ['daniel-name-on-register']).join(' '),
            /personal acquaintance|ever seen Daniel/i);
    assert.match(hybridDraftMetadataGaps('I saw Daniel enter the room.', room).join(' '), /personal sighting/);
    assert.match(hybridDraftMetadataGaps('Daniel physically left the hotel.',
        ['daniel-checkout-register']).join(' '), /physically left/);
    assert.match(hybridDraftMetadataGaps('I couldn’t tell you where they went afterward.',
        ['visitor-left-hotel']).join(' '), /later destination/);
    assert.deepEqual(hybridDraftMetadataGaps('I couldn’t tell you where they went afterward.',
        ['visitor-after-hotel-unknown']), []);
    assert.deepEqual(hybridDraftMetadataGaps('I did not see Daniel leave.',
        ['daniel-checkout-unwitnessed']), []);
    const first = phase8X.records[0].arms.B.rawPlan;
    const rejected = validate(first, phase8X.records[0].question);
    assert.equal(rejected.policy.authorizedKnowledgeIds[0], 'daniel-name-on-register');
    assert.equal(rejected.policy.generatedProseStatus, 'flagged');
    assert.equal(rejected.validation.status, 'rejected');
    assert.match(rejected.policy.renderedText, /register/);
});

test('captured live reviews were unchanged; new approvals and corrections have distinct labels', () => {
    assert.equal(live.implementationRevision, 'phase-8y-hybrid-4');
    assert.equal(live.proposalContractVersion, 4);
    assert.equal(live.records.length, 5);
    assert.ok(live.records.every(record => record.humanReviews.length === 1
        && record.humanReviews[0].originalResponse === record.humanReviews[0].correction.response
        && record.selection.origin === 'human-corrected'));
    const social = phase8X.records[5];
    const checked = validate(social.arms.B.rawPlan, social.question);
    const start = initialLabReview('thanks', 'B', social.question, [], 'hybrid',
        { rawPlan: social.arms.B.rawPlan, plan: checked.normalizedPlan,
            validation: checked.validation, policy: checked.policy }, [], 'now');
    const approved = reEvaluateLabReview({ ...start, factual: 'acceptable', conversational: 'acceptable',
        knowledgeConfirmed: true }, [], [], arthurLabPolicyState(), [], 'later');
    assert.equal(labReviewChangeKind(approved), 'none');
    assert.equal(approved.outcome, 'human-approved-original');
    assert.equal(approved.changeKind, 'none');
    assert.equal(selectLabHumanContinuation(approved).origin, 'B');
    assert.equal(selectLabHumanContinuation(approved).reviewStatus, 'human-approved');
    assert.deepEqual(start.originalRawPlan, social.arms.B.rawPlan);
    const wording = reEvaluateLabReview({ ...start, correction: { ...start.correction,
        response: 'Much obliged.' }, factual: 'acceptable', conversational: 'acceptable' },
    [], [], arthurLabPolicyState(), [], 'later');
    assert.equal(wording.outcome, 'human-corrected-system-accepted');
    assert.equal(wording.changeKind, 'wording');
    assert.equal(selectLabHumanContinuation(wording).origin, 'human-corrected');
    const metadata = { ...start, correction: { ...start.correction, meaning: 'A polite closing.' } };
    assert.equal(labReviewChangeKind(metadata), 'metadata');
    assert.equal(JSON.parse(formatLabEvaluation([])).implementationRevision, 'phase-8z-hybrid-5');
});

test('human-reviewed social selections have accurate diagnostics but no facts, leads, or stale trust', () => {
    for (const [question, text] of [['Hello.', 'Good day.'], ['Thank you', "You're welcome."],
        ['Goodbye.', 'Good day to you.']]) {
        const selected = { origin: 'B', text, knowledgeIds: [], leadIds: [],
            validation: 'structured-valid-unverified-prose', reviewStatus: 'human-approved' };
        const turn = { id: question, question, selected, trust: { prefixSignature: labPrefixSignature([]),
            selectedText: text, focusId: null, subjectId: null, authorizedKnowledgeIds: [],
            verifiedKnowledgeIds: [], source: 'human-reviewed', continuity: 'social' } };
        const result = deriveLabConversationTrust([turn]);
        assert.equal(result.turns[0].status, 'selected-social-no-facts');
        assert.deepEqual(result.disclosedIds, []);
        assert.equal(result.focusTurns[0].authorized, false);
        assert.equal(deriveLabConversationTrust([{ ...turn, trust: { ...turn.trust,
            prefixSignature: 'stale' } }]).turns[0].status, 'untrusted-or-stale-selection');
        assert.equal(deriveLabConversationTrust([{ ...turn, selected: { ...selected,
            text: 'I saw Daniel leave.' }, trust: { ...turn.trust,
            selectedText: 'I saw Daniel leave.' } }]).turns[0].status, 'untrusted-or-stale-selection');
    }
});

test('unchanged human-approved social response survives Lab session recovery without acquiring facts', () => {
    const record = phase8X.records[5];
    const rawPlan = record.arms.B.rawPlan;
    const checked = validate(rawPlan, record.question);
    const initial = initialLabReview('social-turn', 'B', record.question, [], 'hybrid',
        { rawPlan, plan: checked.normalizedPlan, validation: checked.validation,
            policy: checked.policy }, [], 'now');
    const approved = reEvaluateLabReview({ ...initial, factual: 'acceptable',
        conversational: 'acceptable', knowledgeConfirmed: true }, [], [],
    arthurLabPolicyState(), [], 'later');
    const selected = selectLabHumanContinuation(approved);
    const reply = arthurLabReply(record.question, []);
    const result = { mode: 'without-examples', origin: 'mock-model', model: 'offline',
        rawPlan, plan: checked.normalizedPlan, validation: checked.validation,
        policy: checked.policy, retrievedExampleIds: [], requestCount: 0, requestLimit: 0, usage: null };
    const snapshot = { authorizationMode: 'hybrid', continuous: true, question: '',
        conversation: [{ id: 'social-turn', question: record.question, context: [], baselineContext: [],
            authoredResponse: reply.response, reply, selected, trust: null, timestamp: 'now' }],
        comparisons: { 'social-turn': { contextUsed: [], authoredContext: [], without: result, timestamp: 'now' } },
        acknowledged: {}, preferences: {}, edits: {}, humanReviews: { 'social-turn:B': approved } };
    const restored = recoverLabSession(formatLabSession(snapshot), []);
    assert.equal(restored.status, 'restored', restored.reason);
    assert.equal(restored.snapshot.conversation[0].selected.origin, 'B');
    assert.equal(deriveLabConversationTrust(restored.snapshot.conversation).turns[0].status,
        'selected-social-no-facts');
    assert.deepEqual(deriveLabConversationTrust(restored.snapshot.conversation).disclosedIds, []);
});

test('reviewed examples with known unsupported claims are visible but cannot be retrieved', () => {
    const question = 'Do you know Daniel Mercer?';
    const reply = { ...arthurLabReply(question, []), response: 'I know the name from the register.',
        plan: { responseId: 'daniel', knowledgeIds: ['daniel-name-on-register'], leadIds: [] },
        validation: 'unverified-model-draft' };
    const details = { intendedMeaning: 'Name on register', intendedPurpose: 'answer', behaviorNotes: '',
        reviewedKnowledgeIds: ['daniel-name-on-register'], reviewedLeadIds: [], reviewedContext: null,
        generationOrigin: 'live-model' };
    const ratings = { factual: 'pass', conversational: 'pass', useful: 'pass' };
    const good = reviewLabTurn('good', question, [], reply, 'approved', '', '', 'now', ratings, details);
    const bad = { ...good, id: 'bad', response: 'I know the name, but I don’t know him personally.',
        finalResponse: 'I know the name, but I don’t know him personally.' };
    const unresolved = { ...good, id: 'unresolved', reviewedKnowledgeIds: [] };
    const stale = { ...good, id: 'stale', knowledgeVersion: 'old' };
    const report = diagnoseLabRetrieval(question, [], 'answer', ['daniel-name-on-register'],
        [good, bad, unresolved, stale], 2, 'policy');
    assert.ok(report.selected.some(item => item.id === 'good'));
    assert.ok(!report.selected.some(item => item.id === 'bad'));
    assert.match(report.candidates.find(item => item.id === 'bad').reason, /further factual review/);
    assert.match(report.candidates.find(item => item.id === 'unresolved').reason, /explicit review/);
    assert.match(report.candidates.find(item => item.id === 'stale').reason, /Knowledge version/);
    assert.match(report.summary, /independently unverified/);
});

test('captured incremental Daniel-to-room-to-checkout-to-access questions retain natural context', () => {
    const turns = [];
    const expected = ['daniel-name-on-register', 'daniel-room-407-register',
        'daniel-checkout-register', 'room-access'];
    for (const [index, record] of live.records.entries()) {
        const context = turns.map(turn => ({ player: turn.question, arthur: turn.selected.text }));
        const prior = deriveLabConversationTrust(turns);
        const arm = record.humanReviews[0].arm;
        const original = record.arms[arm].rawPlan;
        // The captured first draft has a known unsupported personal-sighting
        // addition. This separately authored test correction removes only it.
        const plan = index === 0 ? { ...original, response: 'I know his name from the register.' } : original;
        const result = validateLabWithMode('hybrid', plan, record.question,
            context, prior.focusTurns, arthurLabPolicyState(prior.disclosedIds), context);
        assert.equal(result.validation.status, 'structured-valid-unverified-prose',
            `${record.question}: ${result.validation.reason}`);
        assert.deepEqual(result.policy.authorizedKnowledgeIds, index < expected.length ? [expected[index]] : []);
        const social = result.policy.subjectId === null;
        const selected = { origin: 'B', text: result.policy.renderedText,
            knowledgeIds: result.policy.authorizedKnowledgeIds, leadIds: [],
            validation: result.validation.status, reviewStatus: 'acknowledged-unverified' };
        const trust = { prefixSignature: labPrefixSignature(turns), selectedText: selected.text,
            focusId: social ? null : result.policy.focus.focusId,
            subjectId: result.policy.subjectId, authorizedKnowledgeIds: result.policy.authorizedKnowledgeIds,
            verifiedKnowledgeIds: [], source: 'acknowledged-unverified',
            ...(social ? { continuity: 'social' } : {}) };
        turns.push({ id: record.turnId, question: record.question, selected, trust });
    }
    const trust = deriveLabConversationTrust(turns);
    assert.equal(trust.turns.at(-1).status, 'selected-social-no-facts');
    assert.deepEqual(trust.disclosedIds, []);
    assert.equal(trust.focusTurns[4].authorized, false);
});
