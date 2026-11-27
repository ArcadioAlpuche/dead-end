import { test, expect } from '@playwright/test';
import { arthurScenarios } from './fixtures/arthurScenarios.ts';
import { arthurEquivalenceScenarios } from './fixtures/arthurEquivalenceScenarios.ts';
import { arthurRecoveryScenarios } from './fixtures/arthurRecoveryScenarios.ts';
import { previewAdapters } from './previewAdapters.ts';
import { runConversationScenario } from './conversationRunner.ts';
import { LiveBudgetTracker, readLiveBudget } from './liveBudget.ts';

const scenarios = [...arthurScenarios, ...arthurEquivalenceScenarios, ...arthurRecoveryScenarios];

for (const mode of ['deterministic', 'mock'] as const) {
    test.describe(`@${mode} offline conversation scenarios`, () => {
        for (const scenario of scenarios) {
            test(`${scenario.id} (${mode})${scenario.id.includes('equivalent') ? ' @equivalence' : ''}`, async ({ page }) => {
                const adapter = previewAdapters[scenario.npcId];
                expect(adapter, `No preview adapter for ${scenario.npcId}`).toBeDefined();
                const result = await runConversationScenario(page, scenario, mode, adapter);
                expect(result.status, result.error ?? JSON.stringify(result.assertions.filter(item => !item.passed)))
                    .toMatch(/^passed/);
            });
        }
    });
}

test.describe('@live opt-in conversation scenarios', () => {
    test.skip(process.env.DEAD_END_EVAL_LIVE !== '1', 'Live provider evaluation requires explicit opt-in.');
    const budget = process.env.DEAD_END_EVAL_LIVE === '1'
        ? new LiveBudgetTracker(readLiveBudget(process.env)) : undefined;
    for (const scenario of scenarios) {
        test(`${scenario.id} (live)${scenario.id.includes('equivalent') ? ' @equivalence' : ''}`, async ({ page }) => {
            const adapter = previewAdapters[scenario.npcId];
            expect(adapter, `No preview adapter for ${scenario.npcId}`).toBeDefined();
            const result = await runConversationScenario(page, scenario, 'live', adapter, budget);
            expect(result.status, result.error ?? JSON.stringify(result.assertions.filter(item => !item.passed)))
                .toMatch(/^passed/);
        });
    }
});
