import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { arthurLabReply, reviewLabTurn } from '../src/dev/npcLab.ts';
import { arthurLabPolicyState, arthurPolicyProfile } from '../src/dev/arthurPolicyShadow.ts';
import { resolveNpcFocus } from '../src/dev/npcPolicy.ts';
import { validateLabWithMode, eligiblePolicyStyleKnowledge } from '../src/dev/npcLabPolicyMode.ts';
import { deriveLabConversationTrust, labPrefixSignature } from '../src/dev/npcLabTrust.ts';
import { diagnoseLabRetrieval } from '../src/dev/npcLabRetrieval.ts';
import { formatLabSession, recoverLabSession, validateLabRewrite } from '../src/dev/npcLabSession.ts';
import { selectLabResponse } from '../src/dev/npcLabContinuous.ts';
import { buildNpcLabNaturalRequest, npcLabNaturalTurn } from '../vite/aiNpcDevServer.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/npcLabPhase8M.json', import.meta.url), 'utf8'));
const accepted = 'structured-valid-unverified-prose';
const rejected = 'rejected';

function selectedTrust(prior, record, selected) {
    if (!selected) return null;
    const focus = resolveNpcFocus(arthurPolicyProfile, record.question,
        deriveLabConversationTrust(prior).focusTurns);
    const prefixSignature = labPrefixSignature(prior);
    if (selected.origin === 'A' && !selected.knowledgeIds.length
        && record.authoredResponse.includes('not sure what you mean'))
        return { prefixSignature, selectedText: selected.text, focusId: null,
            authorizedKnowledgeIds: [], verifiedKnowledgeIds: [], source: 'authored',
            continuity: 'clarification' };
    if (!focus.focusId) return null;
    const ids = selected.origin === 'A' ? selected.knowledgeIds.filter(id =>
        arthurPolicyProfile.knowledge.some(entry => entry.id === id)) : selected.knowledgeIds;
    return { prefixSignature, selectedText: selected.text, focusId: focus.focusId,
        authorizedKnowledgeIds: ids, verifiedKnowledgeIds: selected.origin === 'A' ? ids : [],
        source: selected.origin === 'A' ? 'authored' : 'acknowledged-unverified' };
}

test('all fourteen live evaluation drafts replay offline with explicit before/after decisions', () => {
    assert.equal(fixture.records.length, 7);
    const expected = [
        [accepted, accepted], [accepted, accepted], [accepted, accepted],
        [accepted, accepted], [rejected, rejected], [rejected, rejected], [rejected, rejected],
    ];
    const before = []; const after = []; const prior = [];
    for (const [index, record] of fixture.records.entries()) {
        const trust = deriveLabConversationTrust(prior);
        for (const [armIndex, arm] of ['B', 'C'].entries()) {
            const input = record[arm];
            const result = validateLabWithMode('policy', input.plan, record.question,
                record.authoredContext, trust.focusTurns.slice(-6),
                arthurLabPolicyState(trust.disclosedIds), record.experimentalContext);
            before.push(input.originalStatus);
            after.push(result.validation.status);
            assert.equal(result.validation.status, expected[index][armIndex], `${index + 1}${arm}: ${result.validation.reason}`);
            assert.ok(!result.policy.decisions.some(decision => decision.authorizedEffectIds.length));
        }
        prior.push({ id: record.turnId, question: record.question, selected: record.selection,
            trust: selectedTrust(prior, record, record.selection) });
    }
    assert.deepEqual(before, [accepted, accepted, ...Array(12).fill(rejected)]);
    assert.deepEqual(after, expected.flat());
    const trusted = deriveLabConversationTrust(prior);
    assert.equal(trusted.focusTurns[0].focusId, 'midnight-sighting');
    assert.equal(trusted.focusTurns[1].continuity, 'clarification');
    assert.equal(trusted.focusTurns[2].continuity, 'clarification');
    assert.equal(trusted.focusTurns[6].continuity, 'clarification');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'Did they hurry?', trusted.focusTurns).focusId,
        'midnight-sighting');
    assert.deepEqual(trusted.disclosedIds.includes('midnight-account'), false,
        'the selected first C draft was not verified testimony');
});

test('reusable focus follows selected clarifications and unseen event references, but not bare pronouns or stale turns', () => {
    const selected = [{ npcId: 'receptionist', focusId: 'midnight-sighting', authorized: true }];
    const clarification = { npcId: 'receptionist', focusId: null, authorized: false,
        continuity: 'clarification' };
    for (const question of ['What were you occupied with at that time?',
        'Did you recognize the visitor?', 'Where did they go afterward?',
        'Could you see their face?'])
        assert.equal(resolveNpcFocus(arthurPolicyProfile, question, [...selected, clarification]).focusId,
            'midnight-sighting', question);
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'What about him?', selected).status, 'ambiguous');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'What did they do?', [
        ...selected, { npcId: 'receptionist', focusId: null, authorized: false }]).status, 'ambiguous');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'Did they hurry?', [
        ...selected, clarification, clarification, clarification]).status, 'ambiguous',
    'three clarifications cannot carry a subject indefinitely');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'Did Daniel check out?', selected).focusId, 'daniel-checkout');
    assert.equal(resolveNpcFocus(arthurPolicyProfile, 'Was that person Daniel?', selected).focusId,
        'midnight-sighting', 'a related name does not establish checkout focus');
});

test('current policy screens reviewed style examples using eligible knowledge and exact exclusion reasons', () => {
    const prior = [{ player: 'Did you notice anything unusual around midnight?',
        arthur: 'Around midnight I saw someone emerge from the stairway carrying a coat.' }];
    const focus = [{ npcId: 'receptionist', focusId: 'midnight-sighting', authorized: true }];
    const question = 'What were you doing at the time?';
    const ids = eligiblePolicyStyleKnowledge(question, prior, focus, arthurLabPolicyState());
    assert.ok(ids.includes('desk-task-and-brief-look'));
    const reply = arthurLabReply('What were you doing at the time?', prior);
    const ratings = { factual: 'pass', conversational: 'pass', useful: 'pass' };
    const approved = reviewLabTurn('paperwork', question, prior,
        { ...reply, response: 'I was occupied with desk paperwork and only looked up briefly.',
            plan: { responseId: 'clarification', knowledgeIds: ['desk-task-and-brief-look'], leadIds: [] },
            validation: 'unverified-model-draft' },
        'approved', '', '', 'now', ratings, { intendedMeaning: '', intendedPurpose: 'answer',
            behaviorNotes: '', reviewedKnowledgeIds: ['desk-task-and-brief-look'], reviewedLeadIds: [], reviewedContext: null,
            experimentArm: 'ai-with-examples', generationOrigin: 'live-model' });
    const stale = { ...approved, id: 'stale', knowledgeVersion: 'older' };
    const unrelated = { ...approved, id: 'unrelated', knowledgeIds: ['daniel-checkout-register'],
        reviewedKnowledgeIds: ['daniel-checkout-register'],
        finalResponse: 'The register shows Daniel Mercer checked out.' };
    const report = diagnoseLabRetrieval(question, prior, 'answer', ids,
        [approved, stale, unrelated], 2, 'policy');
    assert.ok(report.selected.some(item => item.id === 'paperwork'));
    assert.match(report.candidates.find(item => item.id === 'stale').reason, /Knowledge version/);
    assert.match(report.candidates.find(item => item.id === 'unrelated').reason, /not authorized/);
});

test('versioned Lab recovery revalidates selections and never restores corrupted authority', () => {
    const q = 'Did you notice anything unusual around midnight?';
    const record = fixture.records[0];
    const plan = record.C.plan;
    const validated = validateLabWithMode('policy', plan, q, [], [], arthurLabPolicyState(), []);
    assert.equal(validated.validation.status, accepted);
    const reply = arthurLabReply(q, []);
    const selected = selectLabResponse('C', reply.response,
        { plan, validation: validated.validation }, null, true).selection;
    assert.ok(selected);
    const session = { authorizationMode: 'policy', continuous: true, question: '',
        conversation: [{ id: 't1', question: q, context: [], baselineContext: [],
            authoredResponse: reply.response, reply, selected,
            trust: { prefixSignature: 'untrusted-storage', selectedText: selected.text,
                focusId: 'daniel-checkout', authorizedKnowledgeIds: ['daniel-checkout-register'],
                verifiedKnowledgeIds: ['daniel-checkout-register'], source: 'human-reviewed' }, timestamp: 'now' }],
        comparisons: { t1: { contextUsed: [], authoredContext: [], withExamples: {
            mode: 'with-examples', origin: 'mock-model', model: 'mock', plan,
            validation: validated.validation, retrievedExampleIds: [], requestCount: 1,
            requestLimit: 20, usage: { input_tokens: 10 } } } },
        acknowledged: { 't1:C': true }, preferences: { t1: { choice: 'C', explanation: 'clearer' } }, edits: {} };
    const restored = recoverLabSession(formatLabSession(session), []);
    assert.equal(restored.status, 'restored');
    assert.equal(restored.snapshot.conversation[0].selected.origin, 'C');
    assert.deepEqual(deriveLabConversationTrust(restored.snapshot.conversation).disclosedIds, []);
    assert.equal(deriveLabConversationTrust(restored.snapshot.conversation).focusTurns[0].focusId, 'midnight-sighting');
    assert.equal(restored.snapshot.comparisons.t1.withExamples.requestCount, 1);
    assert.equal(recoverLabSession(formatLabSession({ ...session,
        comparisons: { t1: { ...session.comparisons.t1,
            contextUsed: [{ player: 'changed', arthur: 'changed' }] } } }), []).snapshot.conversation[0].selected, null);
    assert.equal(recoverLabSession('{invalid', []).status, 'invalid');
    assert.equal(recoverLabSession(JSON.stringify({ format: 'future-session' }), []).status, 'invalid');
});

test('a guest-status rewrite can use independently supported checkout knowledge without adopting a visitor identity', () => {
    const question = "I'm looking for someone named Daniel. Do you know if he's still staying here?";
    const plan = { meaning: 'Guest status inquiry', questionKind: 'guest-record-check', contextReferences: [],
        knowledgeIds: ['daniel-checkout-register'], disclosedFactIds: ['daniel-checkout-register'],
        uncertaintyIds: [], leadIds: [], purpose: 'answer', response: 'The register says Daniel checked out.' };
    const reply = { ...arthurLabReply(question, []), response: plan.response,
        plan: { responseId: 'clarification', knowledgeIds: plan.knowledgeIds, leadIds: [] },
        validation: 'unverified-model-draft' };
    const review = reviewLabTurn('guest-rewrite', question, [], reply, 'rewritten',
        'The register shows a Daniel Mercer has checked out.', 'Keep the name match uncertain.', 'now',
        { factual: 'pass', conversational: 'pass', useful: 'pass' },
        { intendedMeaning: '', intendedPurpose: 'answer', behaviorNotes: '',
            reviewedKnowledgeIds: ['daniel-checkout-register'], reviewedLeadIds: [], reviewedContext: null,
            experimentArm: 'ai-with-examples', generationOrigin: 'live-model' });
    const checked = validateLabRewrite('policy', question, { plan }, review,
        [], [], [], arthurLabPolicyState());
    assert.equal(checked.validation.status, accepted);
    assert.equal(checked.policy.focus.focusId, 'daniel-checkout');
    const selected = selectLabResponse('rewrite', '', null, review, false, [], [], checked.validation);
    assert.equal(selected.selection.text, review.finalResponse);
    const unrelated = validateLabRewrite('policy', 'Who stayed in Room 407?', { plan }, review,
        [], [], [], arthurLabPolicyState());
    assert.equal(unrelated.validation.status, rejected);
});

test('model packet separates citable knowledge from constraints and metadata diagnostics catch omitted IDs', () => {
    const request = buildNpcLabNaturalRequest({ model: 'mock', question: 'What were you doing?',
        context: [], examples: [] });
    assert.match(request.instructions, /Citable response knowledge/);
    assert.match(request.instructions, /Narrative constraints, not response IDs/);
    const packet = request.instructions.split('Citable response knowledge ')[1].split('\n')[0];
    assert.doesNotMatch(packet, /visitor-identity-not-established|visitor-room-not-established/);
    const missing = { ...fixture.records[1].B.plan, knowledgeIds: ['midnight-account'],
        disclosedFactIds: ['midnight-account'] };
    const first = [{ npcId: 'receptionist', focusId: 'midnight-sighting', authorized: true }];
    const checked = validateLabWithMode('policy', missing, fixture.records[1].question,
        fixture.records[1].authoredContext, first, arthurLabPolicyState(),
        fixture.records[1].experimentalContext);
    assert.match(checked.validation.reason, /missing desk-task-and-brief-look/);
});

test('mocked server retrieves a reviewed paperwork style example using current policy knowledge', async () => {
    const context = [{ player: 'Did you notice anything unusual around midnight?',
        arthur: 'I saw someone come out of the stairway carrying a coat. I only looked up briefly.' }];
    const question = 'What were you doing at the time?';
    const reply = { ...arthurLabReply(question, context),
        response: 'I was occupied with desk paperwork and only looked up briefly.',
        validation: 'unverified-model-draft', plan: { responseId: 'clarification',
            knowledgeIds: ['desk-task-and-brief-look'], leadIds: [] } };
    const example = reviewLabTurn('paperwork', question, context, reply, 'approved', '', '', 'now',
        { factual: 'pass', conversational: 'pass', useful: 'pass' },
        { intendedMeaning: '', intendedPurpose: 'answer', behaviorNotes: '',
            reviewedKnowledgeIds: ['desk-task-and-brief-look'], reviewedLeadIds: [], reviewedContext: null,
            experimentArm: 'ai-with-examples', generationOrigin: 'live-model' });
    let supplied = [];
    const plan = fixture.records[1].B.plan;
    const result = await npcLabNaturalTurn(question, context, 'with-examples', [example], {
        npcLabLiveEnabled: true, apiKey: 'mock-only', model: 'mock', npcLabMaxRequests: 2,
        generateNpcLabNatural: async input => {
            supplied = input.examples;
            return { status: 'completed', output: [], output_text: JSON.stringify(plan), usage: null };
        },
    }, { used: 0 }, [context[0].player], 'policy');
    assert.equal(result.status, 200);
    assert.deepEqual(supplied.map(item => item.id), ['paperwork']);
    assert.deepEqual(result.body.retrievedExampleIds, ['paperwork']);
    assert.equal(result.body.requestCount, 1);
});
