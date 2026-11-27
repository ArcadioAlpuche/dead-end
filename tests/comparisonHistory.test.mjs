import test from 'node:test';
import assert from 'node:assert/strict';
import { appendComparison, formatComparisonHistory } from '../src/dev/comparisonHistory.ts';

const comparison = (prompt, status, overrides = {}) => ({
    prompt, deterministic: `Authored answer to ${prompt}`, deterministicRoute: 'fallback: personal',
    eligibility: { kind: status === 'generated' ? 'allowed-harmless' : 'blocked-investigative',
        allowed: status === 'generated', reason: status === 'generated' ? 'Allowed social prompt.' : 'Protected topic.' },
    knowledgePacket: { npcId: 'receptionist', setting: { year: 1947 } },
    model: 'gpt-6-luna',
    ai: { status, dialogue: status === 'generated' ? 'A guarded answer.' : null,
        reason: status === 'generated' ? null : 'AI was blocked.', latencyMs: status === 'generated' ? 246 : null,
        usage: status === 'generated' ? { inputTokens: 48, outputTokens: 13, totalTokens: 61 } : null },
    ...overrides,
});

test('successful, blocked and unavailable comparisons append in call order without changing earlier entries', () => {
    const first = comparison('How are you doing?', 'generated');
    const second = comparison('Who stayed in Room 407?', 'blocked');
    const one = appendComparison([], first, '2026-11-20T10:00:00.000Z');
    const two = appendComparison(one, second, '2026-11-20T10:01:00.000Z');
    assert.equal(one.length, 1);
    assert.equal(two.length, 2);
    assert.deepEqual(two.map(entry => [entry.id, entry.comparison.prompt]),
        [[1, first.prompt], [2, second.prompt]]);
    assert.equal(one[0], two[0]);
    assert.deepEqual(appendComparison([], comparison('New session', 'unavailable'), 'later').map(entry => entry.id), [1]);
});

test('full plain-text export preserves every original prompt and per-comparison metadata', () => {
    const first = appendComparison([], comparison("What's your favorite food?", 'generated'), '2026-11-20T10:00:00.000Z');
    const history = appendComparison(first, comparison('Who stayed in Room 407?', 'blocked'), '2026-11-20T10:01:00.000Z');
    const exported = formatComparisonHistory(history, '2026-11-20T10:02:00.000Z');
    assert.match(exported, /Comparisons: 2/);
    assert.ok(exported.indexOf("What's your favorite food?") < exported.indexOf('Who stayed in Room 407?'));
    assert.match(exported, /AI status: generated/);
    assert.match(exported, /AI status: blocked/);
    assert.match(exported, /Eligibility: blocked-investigative — Protected topic\./);
    assert.match(exported, /Latency: 246 ms/);
    assert.match(exported, /Token usage: \{"inputTokens":48,"outputTokens":13,"totalTokens":61\}/);
    assert.match(exported, /Permitted knowledge: \{\n  "npcId": "receptionist"/);
    assert.match(exported, /Model: gpt-6-luna/);
    assert.match(exported, /Deterministic route: fallback: personal/);
    assert.match(exported, /AI: \[deterministic baseline retained\]/);
    assert.match(exported, /Exported: 2026-11-20T10:02:00.000Z/);
});

test('empty or cleared in-memory history exports no prior comparisons', () => {
    const prior = appendComparison([], comparison('One prompt', 'generated'), 'first');
    const empty = formatComparisonHistory([], 'later');
    assert.match(empty, /Comparisons: 0/);
    assert.doesNotMatch(empty, /One prompt/);
    assert.equal(prior.length, 1, 'clearing is a UI state reset, not a mutation of existing entries');
});

test('multi-turn export preserves conversation boundaries, actual replies and context metadata', () => {
    const one = appendComparison([], comparison('Do you enjoy jazz?', 'generated', {
        actualResponse: 'Now and then.', contextUsed: false, contextTurnCount: 0,
    }), 'first', 1);
    const two = appendComparison(one, comparison('What about classical music?', 'generated', {
        actualResponse: 'That as well.', contextUsed: true, contextTurnCount: 1,
    }), 'second', 1);
    const three = appendComparison(two, comparison('Who stayed in Room 407?', 'blocked', {
        actualResponse: 'I cannot say.', contextUsed: false, contextTurnCount: 0,
    }), 'third', 2);
    const exported = formatComparisonHistory(three, 'fourth');
    assert.ok(exported.indexOf('Do you enjoy jazz?') < exported.indexOf('What about classical music?'));
    assert.match(exported, /Conversation 1, turn 2/);
    assert.match(exported, /Conversation 2, turn 3/);
    assert.match(exported, /Arthur \(actual experimental reply\): That as well\./);
    assert.match(exported, /Conversational context used: yes \(1 prior social turns\)/);
});
