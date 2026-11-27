import test from 'node:test';
import assert from 'node:assert/strict';
import { continuousHistories, formatLabEvaluation, replaceLabSelection, selectLabResponse } from '../src/dev/npcLabContinuous.ts';
import { arthurLabReply, reviewLabTurn } from '../src/dev/npcLab.ts';
import { diagnoseLabRetrieval } from '../src/dev/npcLabRetrieval.ts';
import { npcLabNaturalTurn } from '../vite/aiNpcDevServer.mjs';

const valid = { status: 'structured-valid-unverified-prose', validStructure: true,
    reason: 'References bounded; prose unverified.', unsupportedClaims: [] };
const candidate = text => ({ plan: { response: text, knowledgeIds: ['midnight-account'], leadIds: [],
    meaning: 'a sighting', questionKind: 'observation', contextReferences: [],
    disclosedFactIds: ['midnight-account'], uncertaintyIds: [], purpose: 'answer' }, validation: valid });
const ratings = { factual: 'pass', conversational: 'pass', useful: 'pass' };

test('continuous histories preserve separate authored and explicitly selected replies', () => {
    const a = selectLabResponse('A', 'Authored A', null, null, false, ['arthur-role'], []).selection;
    const b = selectLabResponse('B', 'Authored B', candidate('Experimental B'), null, true).selection;
    const turns = [{ id: '1', question: 'Who are you?', authoredResponse: 'Authored A', selected: a },
        { id: '2', question: 'What did you see?', authoredResponse: 'Authored B', selected: b }];
    const histories = continuousHistories(turns);
    assert.deepEqual(histories.authored.map(item => item.arthur), ['Authored A', 'Authored B']);
    assert.deepEqual(histories.experimental.map(item => item.arthur), ['Authored A', 'Experimental B']);
    assert.deepEqual(histories.topicQuestions, ['Who are you?', 'What did you see?']);
    const changed = replaceLabSelection(turns, '1', selectLabResponse('B', '', candidate('New B'), null, true).selection);
    assert.deepEqual(continuousHistories(changed).experimental.map(item => item.arthur), ['New B', 'Experimental B']);
    assert.equal(continuousHistories(replaceLabSelection(changed, '1', null)).experimental.length, 0,
        'A gap cannot be silently skipped.');
    assert.deepEqual(continuousHistories(turns, 1).experimental.map(item => item.arthur), ['Experimental B']);
});

test('unverified B/C require acknowledgment; rejected or unsafe drafts cannot enter history', () => {
    assert.equal(selectLabResponse('B', '', candidate('A draft'), null, false).selection, null);
    assert.equal(selectLabResponse('C', '', { ...candidate('Bad'), validation: { ...valid, status: 'rejected',
        unsupportedClaims: ['visitor-identified'] } }, null, true).selection, null);
    const reply = arthurLabReply('Have you seen anything unusual?', []);
    const rejected = reviewLabTurn('reject', 'Have you seen anything unusual?', [], reply,
        'rejected', '', 'wrong facts', 'now', ratings);
    assert.equal(selectLabResponse('B', '', candidate('Bad'), rejected, true).selection, null);
    const rewritten = reviewLabTurn('rewrite', 'Have you seen anything unusual?', [], reply,
        'rewritten', 'I only saw a coat.', 'corrected', 'now', ratings);
    assert.equal(selectLabResponse('B', '', candidate('Old wording'), rewritten, true).selection, null);
    const chosen = selectLabResponse('rewrite', '', null, rewritten, false).selection;
    assert.equal(chosen.text, 'I only saw a coat.');
    assert.equal(chosen.reviewStatus, 'rewritten');
    assert.deepEqual(chosen.knowledgeIds, [], 'Rewritten examples do not inherit source facts.');
});

test('retrieval diagnostics record selected, rejected, stale, match signals and reasons', () => {
    const question = 'Has anything unusual happened around here?';
    const reply = arthurLabReply(question, []);
    const approved = reviewLabTurn('good', question, [], reply, 'approved', '', '', 'now', ratings);
    const rejected = reviewLabTurn('bad', question, [], reply, 'rejected', '', 'wrong', 'now', ratings);
    const stale = { ...approved, id: 'stale', knowledgeVersion: 'old' };
    const report = diagnoseLabRetrieval('Did you notice anything unusual?', [], 'answer',
        ['midnight-account', 'desk-task-and-brief-look', 'visitor-pace-impression'], [approved, rejected, stale]);
    assert.equal(report.technique, 'weighted-lexical-overlap-v1');
    assert.equal(report.suppliedToModel, true);
    assert.deepEqual(report.selected.map(item => item.id), ['good']);
    assert.ok(report.candidates.find(item => item.id === 'good').signals.questionTokens > 0);
    assert.match(report.candidates.find(item => item.id === 'bad').reason, /rejected/);
    assert.match(report.candidates.find(item => item.id === 'stale').reason, /Knowledge version/);
});

test('server sends selected experimental dialogue but validates against reconstructed authored context', async () => {
    const previous = [{ player: 'What did you see last night?', arthur: 'Daniel left the hotel.' }];
    let captured;
    const model = async request => {
        captured = request;
        return { status: 'completed', output: [], output_text: JSON.stringify({
            meaning: 'Ask about another observation.', questionKind: 'observation',
            contextReferences: [0], knowledgeIds: ['midnight-account'],
            disclosedFactIds: ['midnight-account'], uncertaintyIds: [], leadIds: [],
            purpose: 'answer', response: 'Someone came downstairs around midnight carrying a coat.',
        }) };
    };
    const result = await npcLabNaturalTurn('Have you seen anything unusual?', previous,
        'without-examples', [], { apiKey: 'test-only', npcLabLiveEnabled: true,
            generateNpcLabNatural: model }, { used: 0 }, ['What did you see last night?']);
    assert.equal(result.status, 200);
    assert.equal(result.body.validation.status, 'structured-valid-unverified-prose');
    assert.equal(captured.context[0].arthur, 'Daniel left the hotel.');
    assert.deepEqual(captured.topicReferences[0].authoredKnowledgeIds,
        ['midnight-account', 'desk-task-and-brief-look', 'visitor-pace-impression']);
    assert.equal(result.body.topicReferences[0].questionKind, 'observation');
    assert.equal(result.body.retrieval.suppliedToModel, false);
});

test('evaluation export keeps both arms, retrieval provenance, independent ratings and preference', () => {
    const record = { turnId: 'one', question: 'What happened?', authoredContext: [], experimentalContext: [],
        authoredResponse: 'I cannot say.', B: { response: 'B', model: 'mock', origin: 'mock-model', plan: null,
            validation: valid, review: ratings, reviewStatus: 'approved' },
        C: { response: 'C', model: 'mock', origin: 'mock-model', plan: null, validation: valid,
            review: { factual: 'needs-work', conversational: 'pass', useful: 'pass' }, reviewStatus: 'rejected' },
        retrieval: { technique: 'weighted-lexical-overlap-v1', candidates: [], selected: [], suppliedToModel: false },
        responsesDiffer: true, preference: 'B', explanation: 'More direct.', selection: null,
        contextMode: 'authored-baseline', effectiveContinuation: 'A-fallback',
        timestamp: '2026-11-23T12:00:00Z' };
    const parsed = JSON.parse(formatLabEvaluation([record]));
    assert.equal(parsed.format, 'dead-end-npc-lab-evaluation-v1');
    assert.equal(parsed.records[0].preference, 'B');
    assert.equal(parsed.records[0].C.review.factual, 'needs-work');
    assert.equal(parsed.records[0].retrieval.suppliedToModel, false);
    assert.equal(parsed.records[0].effectiveContinuation, 'A-fallback');
});
