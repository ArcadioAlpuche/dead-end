import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ScenarioResult } from './scenarioTypes.ts';

export function evaluationReportDir(): string {
    const runId = process.env.DEAD_END_EVAL_RUN_ID;
    if (!runId || !/^[a-zA-Z0-9_-]+$/.test(runId)) throw new Error('A safe evaluation run ID is required.');
    return resolve('.dev-output/ai-npc-eval', runId);
}

export function writeScenarioResult(result: ScenarioResult): void {
    const directory = evaluationReportDir();
    mkdirSync(directory, { recursive: true });
    const name = `${result.scenarioId}-${result.mode}`;
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('Unsafe scenario report name.');
    writeFileSync(resolve(directory, `${name}.json`), JSON.stringify(result, null, 2) + '\n');
}
