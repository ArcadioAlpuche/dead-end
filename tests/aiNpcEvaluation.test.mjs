import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { aiNpcDevPlugin } from '../vite/aiNpcDevServer.mjs';
import { LiveBudgetTracker, readLiveBudget } from '../tests/e2e/liveBudget.ts';

const proposal = { intent: 'account-observation', subject: 'none', usesContext: false,
    assertion: 'none', ambiguous: false };

test('offline evaluation modes cannot use live intent or social provider functions', async () => {
    let providerCalls = 0;
    const plugin = aiNpcDevPlugin({ apiKey: 'configured-but-unused',
        generateIntent: async () => { providerCalls++; throw new Error('live intent called'); },
        generate: async () => { providerCalls++; throw new Error('live social called'); } });
    let middleware;
    plugin.configureServer({ middlewares: { use(handler) { middleware = handler; } } });
    async function post(body) {
        const request = Readable.from([JSON.stringify(body)]);
        request.url = '/__dev/ai-npc/compare'; request.method = 'POST';
        request.headers = { host: 'localhost:8080', origin: 'http://localhost:8080',
            'content-type': 'application/json' };
        let result;
        const response = { statusCode: 200, setHeader() {}, end(value) { result = JSON.parse(value); } };
        await middleware(request, response, () => assert.fail('Endpoint should handle request'));
        return { status: response.statusCode, body: result };
    }
    const originalFetch = globalThis.fetch;
    let networkAttempts = 0;
    globalThis.fetch = async () => { networkAttempts++; throw new Error('network transport called'); };
    try {
        const deterministic = await post({ npcId: 'receptionist', mode: 'investigative-eval-deterministic',
            text: 'Did you notice anybody last night?' });
        assert.equal(deterministic.status, 200);
        assert.equal(deterministic.body.recognition.status, 'deterministic-only');
        assert.equal(deterministic.body.assistedRouteId, null);
        const mocked = await post({ npcId: 'receptionist', mode: 'investigative-eval-mock',
            text: 'Did you notice anybody last night?', mockProposal: proposal,
            sessionId: deterministic.body.sessionId });
        assert.equal(mocked.status, 200);
        assert.equal(mocked.body.assistedRouteId, 'account:default');
        const social = await post({ npcId: 'receptionist', mode: 'social-eval-mock',
            text: 'Do you enjoy jazz?', mockDialogue: 'I enjoy it now and then.', sessionId: mocked.body.sessionId });
        assert.equal(social.status, 200);
        assert.equal(social.body.ai.status, 'generated');
        assert.deepEqual(social.body.investigativeContext, mocked.body.investigativeContext);
        const wrongNpc = await post({ npcId: 'synthetic-test-npc', mode: 'investigative-eval-mock',
            text: 'Who are you?', mockProposal: proposal, sessionId: mocked.body.sessionId });
        assert.equal(wrongNpc.status, 400);
        const resumed = await post({ npcId: 'receptionist', mode: 'investigative-eval-deterministic',
            text: 'Did you see their face?', sessionId: mocked.body.sessionId });
        assert.equal(resumed.body.assistedRouteId, 'account:person-face');
        assert.equal(providerCalls, 0);
        assert.equal(networkAttempts, 0);
    } finally { globalThis.fetch = originalFetch; }
});

test('live budgets fail closed without opt-in, complete limits, or usage accounting', () => {
    assert.throws(() => readLiveBudget({}), /opt-in|requires/i);
    assert.throws(() => readLiveBudget({ DEAD_END_EVAL_LIVE: '1' }), /must be a positive number/);
    const config = readLiveBudget({ DEAD_END_EVAL_LIVE: '1', DEAD_END_EVAL_MAX_CALLS: '2',
        DEAD_END_EVAL_MAX_TOKENS: '1000', DEAD_END_EVAL_MAX_DURATION_MS: '60000',
        DEAD_END_EVAL_MAX_ESTIMATED_USD: '1', DEAD_END_EVAL_INPUT_USD_PER_MILLION: '1',
        DEAD_END_EVAL_OUTPUT_USD_PER_MILLION: '2' });
    const budget = new LiveBudgetTracker(config);
    budget.beforeCall();
    budget.afterCall({ inputTokens: 100, outputTokens: 20, totalTokens: 120 });
    assert.equal(budget.calls, 1);
    assert.equal(budget.tokens, 120);
    budget.beforeCall();
    budget.afterCall(null);
    assert.throws(() => budget.beforeCall(), /usage was unavailable/);
});
