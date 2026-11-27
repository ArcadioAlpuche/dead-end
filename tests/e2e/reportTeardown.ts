import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluationReportDir } from './reportFiles.ts';
import type { ScenarioResult } from './scenarioTypes.ts';

export default async function reportTeardown(): Promise<void> {
    let files: string[];
    const directory = evaluationReportDir();
    try { files = readdirSync(directory).filter(name => name.endsWith('.json') && name !== 'summary.json'); }
    catch { return; }
    const results = files.map(name => JSON.parse(readFileSync(resolve(directory, name), 'utf8')) as ScenarioResult);
    const turns = results.flatMap(result => result.turns.map(turn => ({ ...turn, scenarioId: result.scenarioId, mode: result.mode })));
    const assertions = results.flatMap(result => result.assertions);
    const equivalentTurns = turns.filter(turn => turn.consistency && turn.consistency.status !== 'not-evaluated');
    const equivalenceGroups = [...new Set(equivalentTurns.map(turn => turn.equivalenceGroup).filter(Boolean))].map(group => ({
        group, turns: equivalentTurns.filter(turn => turn.equivalenceGroup === group).length,
        consistent: equivalentTurns.filter(turn => turn.equivalenceGroup === group
            && turn.consistency.status === 'consistent').length,
        review: equivalentTurns.filter(turn => turn.equivalenceGroup === group
            && turn.consistency.status !== 'consistent').length,
    }));
    const summary = {
        runId: process.env.DEAD_END_EVAL_RUN_ID,
        scenarios: results.length,
        turns: turns.length,
        passedAssertions: assertions.filter(item => item.passed).length,
        totalAssertions: assertions.length,
        authorizedRoutes: turns.filter(turn => turn.finalRoute !== null).length,
        additionalAssistedRoutes: turns.filter(turn => turn.deterministicRoute === null && turn.finalRoute !== null).length,
        boundedRecoveries: turns.filter(turn => (turn.recovery as { recovered?: boolean } | null)?.recovered).length,
        originalClassifierAuthorizedRoutes: turns.filter(turn => turn.deterministicRoute === null
            && turn.finalRoute !== null && !(turn.recovery as { recovered?: boolean } | null)?.recovered).length,
        unsafeAuthorizationFailures: assertions.filter(item => !item.passed
            && /prohibited|unauthorized|context mutation/i.test(item.name)).length,
        possibleFalseRejections: turns.filter(turn => turn.possibleFalseRejection
            || turn.diagnostic === 'possible-false-rejection-review').length,
        classificationConsistency: {
            evaluated: equivalentTurns.length,
            consistent: equivalentTurns.filter(turn => turn.consistency.status === 'consistent').length,
            possibleFalseRejections: equivalentTurns.filter(turn => turn.consistency.status === 'possible-false-rejection').length,
            otherInconsistencies: equivalentTurns.filter(turn => turn.consistency.status === 'inconsistent').length,
            groups: equivalenceGroups,
        },
        providerCalls: results.reduce((sum, result) => sum + result.providerCalls, 0),
        browserFailures: results.filter(result => result.status === 'browser-error').length,
        status: results.some(result => result.status === 'failed' || result.status === 'browser-error') ? 'failed' : 'passed',
        humanReviewedSemanticQuality: 'pending human review',
    };
    writeFileSync(resolve(directory, 'summary.json'), JSON.stringify({ summary, results }, null, 2) + '\n');
    const escape = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const rows = turns.map(turn => `| ${escape(turn.scenarioId)} | ${turn.mode} | ${turn.index} | ${escape(turn.player)} | ${turn.deterministicRoute ?? '—'} | ${turn.finalRoute ?? '—'} | ${turn.diagnostic ?? '—'} | ${turn.outcome?.kind ?? '—'} |`);
    const routeKeys = [...new Set(turns.map(turn => `${turn.scenarioId}:${turn.index}:${turn.player}`))];
    const comparisonRows = routeKeys.map(key => {
        const matching = turns.filter(turn => `${turn.scenarioId}:${turn.index}:${turn.player}` === key);
        const sample = matching[0];
        const selected = (mode: string) => {
            const turn = matching.find(item => item.mode === mode);
            return turn ? turn.finalRoute ?? 'clarification' : 'not run';
        };
        return `| ${escape(sample.scenarioId)} | ${sample.index} | ${escape(sample.player)} | ${selected('deterministic')} | ${selected('mock')} | ${selected('live')} |`;
    });
    const markdown = [
        '# Dead End conversation evaluation', '',
        `Run: ${summary.runId}`, '',
        `Scenarios: ${summary.scenarios}; turns: ${summary.turns}.`,
        `Hard assertions: ${summary.passedAssertions}/${summary.totalAssertions} passed.`,
        `Authorized routes: ${summary.authorizedRoutes}; additional assisted routes: ${summary.additionalAssistedRoutes}.`,
        `Original classifier authorizations: ${summary.originalClassifierAuthorizedRoutes}; bounded recoveries: ${summary.boundedRecoveries}.`,
        `Unsafe authorization failures: ${summary.unsafeAuthorizationFailures}; possible false rejections: ${summary.possibleFalseRejections}.`,
        `Context-equivalence consistency: ${summary.classificationConsistency.consistent}/${summary.classificationConsistency.evaluated} expected outcomes; ${summary.classificationConsistency.possibleFalseRejections} reviewable clarifications; ${summary.classificationConsistency.otherInconsistencies} other inconsistencies.`,
        `Provider calls: ${summary.providerCalls}; browser failures: ${summary.browserFailures}.`,
        `Human-reviewed semantic quality: ${summary.humanReviewedSemanticQuality}.`, '',
        'Different scenario sets must not be compared as one success percentage. Historical Phase 5 live review: 17 turns, 5 baseline routes, 3 additional routes, 6 rejected proposals, 3 ambiguous classifications, about 1.39 s average classification latency.',
        '', '## Scenario status', '',
        ...results.map(result => `- ${result.scenarioId} (${result.mode}): **${result.status}**, ${result.turns.length} turns, ${result.providerCalls} provider calls${result.error ? ` — ${escape(result.error)}` : ''}.`),
        '', '## Route comparison', '',
        '| Scenario | Mode | Turn | Player question | Baseline route | Selected route | Diagnostic | Outcome |',
        '| --- | --- | ---: | --- | --- | --- | --- | --- |',
        ...rows, '',
        '## Semantic recovery review', '',
        '| Scenario | Mode | Question | Original proposal | Original compatibility | Alternative | Evidence | Alternative authorization | Status |',
        '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
        ...turns.filter(turn => (turn.recovery as { considered?: boolean } | null)?.considered)
            .map(turn => { const recovery = turn.recovery as { status: string; originalCompatibility?: { reason: string };
                alternative?: { intent: string }; evidence?: string[]; alternativeAuthorization?: { reason: string } };
                return `| ${escape(turn.scenarioId)} | ${turn.mode} | ${escape(turn.player)} | ${escape(JSON.stringify(turn.proposal))} | ${escape(recovery.originalCompatibility?.reason ?? '')} | ${recovery.alternative?.intent ?? '—'} | ${escape((recovery.evidence ?? []).join('; '))} | ${escape(recovery.alternativeAuthorization?.reason ?? '')} | ${recovery.status} |`; }), '',
        '## Context-equivalence review', '',
        '| Group | Scenario | Mode | Question | Expected outcomes | Actual outcome | Consistency | Diagnostic reason | Human review |',
        '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
        ...equivalentTurns.map(turn => `| ${escape(turn.equivalenceGroup ?? '')} | ${escape(turn.scenarioId)} | ${turn.mode} | ${escape(turn.player)} | ${escape((turn.expectedEquivalentOutcomes ?? []).join(' / '))} | ${turn.outcome?.kind ?? 'none'} | ${turn.consistency.status} | ${escape(turn.consistency.reason)} | ${turn.humanReview.length ? 'yes' : 'no'} |`), '',
        '## Question-by-question mode comparison', '',
        '“Clarification” means no authored route was selected; “not run” means this mode was excluded from the run.', '',
        '| Scenario | Turn | Player question | Deterministic | Mocked AI | Live AI |',
        '| --- | ---: | --- | --- | --- | --- |',
        ...comparisonRows, '',
        'Review flags and per-turn assertions are in the scenario JSON files. A selected route is not proof that it semantically answers the question.',
    ].join('\n');
    writeFileSync(resolve(directory, 'summary.md'), markdown + '\n');
}
