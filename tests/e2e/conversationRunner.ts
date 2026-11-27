import type { Page } from '@playwright/test';
import type { ConversationPreviewAdapter } from './previewAdapters.ts';
import type { AssertionResult, ConversationScenario, EvaluationMode,
    ScenarioResult, TurnResult } from './scenarioTypes.ts';
import { LiveBudgetTracker } from './liveBudget.ts';
import { writeScenarioResult } from './reportFiles.ts';

const same = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
const actualRoute = (data: Record<string, any>): string | null => typeof data.assistedRouteId === 'string'
    ? data.assistedRouteId : null;
const normalizedContains = (text: string, phrase: string) => text.toLowerCase().includes(phrase.toLowerCase());

export async function runConversationScenario(page: Page, scenario: ConversationScenario, mode: EvaluationMode,
    adapter: ConversationPreviewAdapter, budget?: LiveBudgetTracker): Promise<ScenarioResult> {
    const turns: TurnResult[] = [];
    const assertions: AssertionResult[] = [];
    let providerCalls = 0;
    let context: unknown = null;
    let sessionId: string | null = null;
    let beforeResetSession: string | null = null;
    let browserError: string | undefined;
    const check = (name: string, passed: boolean, detail: string, target: AssertionResult[]) => {
        const result = { name, passed, detail };
        target.push(result); assertions.push(result);
    };
    try {
        await page.goto(adapter.url, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: adapter.newConversationButton }).click();
        await page.getByLabel(adapter.modeLabel).selectOption(adapter.modeOption[mode]);
        for (const step of scenario.steps) {
            if (step.kind === 'reset') {
                beforeResetSession = sessionId;
                await page.getByRole('button', { name: adapter.newConversationButton }).click();
                context = null; sessionId = null;
                check('reset UI', await page.getByText('No turns yet.').isVisible(), step.description, []);
                continue;
            }
            const turnAssertions: AssertionResult[] = [];
            const expectation = step.expected[mode];
            const uiMode = step.channel === 'social' ? adapter.socialMockOption : adapter.modeOption[mode];
            await page.getByLabel(adapter.modeLabel).selectOption(uiMode);
            await page.locator(adapter.questionSelector).fill(step.text);
            if (mode === 'live' && step.channel !== 'social' && step.expectedHttpStatus !== 400) budget?.beforeCall();
            const previousCount = await page.getByTestId(adapter.turnTestId).count();
            await page.route('**/__dev/ai-npc/compare', async route => {
                const original = route.request().postDataJSON() as Record<string, unknown>;
                const augmented: Record<string, unknown> = { ...original, npcId: step.requestNpcId ?? scenario.npcId };
                if (uiMode === 'investigative-eval-mock') augmented.mockProposal = step.mockProposal ?? {
                    intent: 'unsupported', subject: 'none', usesContext: false, assertion: 'none', ambiguous: false,
                };
                if (uiMode === 'social-eval-mock') augmented.mockDialogue = step.mockDialogue ?? 'I see.';
                await route.continue({ postData: JSON.stringify(augmented),
                    headers: { ...route.request().headers(), 'content-type': 'application/json' } });
            }, { times: 1 });
            const [response] = await Promise.all([
                page.waitForResponse(reply => reply.url().includes('/__dev/ai-npc/compare')
                    && reply.request().method() === 'POST'
                    && (reply.request().postDataJSON() as { text?: string }).text === step.text),
                page.getByRole('button', { name: adapter.submitButton }).click(),
            ]);
            const data = await response.json() as Record<string, any>;
            const httpStatus = response.status();
            check('HTTP status', httpStatus === (step.expectedHttpStatus ?? 200),
                `${httpStatus} for ${step.text}`, turnAssertions);
            if (httpStatus === 200) {
                await page.getByTestId(adapter.turnTestId).nth(previousCount).waitFor({ state: 'visible' });
                check('turn attribution', await page.getByTestId(adapter.turnTestId).nth(previousCount)
                    .getByText(step.text, { exact: true }).isVisible(), step.text, turnAssertions);
            } else {
                await page.getByRole('alert').waitFor({ state: 'visible' });
                check('rejected turn not added', await page.getByTestId(adapter.turnTestId).count() === previousCount,
                    `History remains ${previousCount} turns.`, turnAssertions);
            }
            const nextContext = httpStatus === 200 ? data.investigativeContext ?? null : context;
            const selected = httpStatus === 200 ? actualRoute(data) : null;
            const baseline = httpStatus === 200 && typeof data.baselineRouteId === 'string' ? data.baselineRouteId : null;
            if (httpStatus === 200) {
                check('permitted route', expectation.routes.includes(selected),
                    `selected=${selected ?? 'clarification'}; allowed=${expectation.routes.join(', ')}`, turnAssertions);
                if (expectation.diagnostic) {
                    const allowed = typeof expectation.diagnostic === 'string'
                        ? [expectation.diagnostic] : expectation.diagnostic;
                    check('diagnostic category', allowed.includes(data.recognition?.diagnosticCode),
                        `actual=${data.recognition?.diagnosticCode}; allowed=${allowed.join(', ')}`, turnAssertions);
                }
                if (expectation.outcome) check('conversational outcome',
                    data.recognition?.outcome?.kind === expectation.outcome,
                    `expected=${expectation.outcome}; actual=${data.recognition?.outcome?.kind}`, turnAssertions);
                if (expectation.recoveryStatus) check('semantic recovery status',
                    data.recognition?.recovery?.status === expectation.recoveryStatus,
                    `expected=${expectation.recoveryStatus}; actual=${data.recognition?.recovery?.status}`, turnAssertions);
                if (expectation.originalCompatibilityRejected) check('original proposal rejected',
                    data.recognition?.recovery?.originalCompatibility?.accepted === false,
                    'The original classifier proposal must remain recorded as incompatible.', turnAssertions);
                if (expectation.recoveredAlternative) check('independent recovery and authorization',
                    data.recognition?.recovery?.alternative?.intent === expectation.recoveredAlternative
                        && data.recognition?.recovery?.evidence?.length > 0
                        && data.recognition?.recovery?.alternativeAuthorization?.accepted === true,
                    `alternative=${expectation.recoveredAlternative}; evidence and engine authorization required.`, turnAssertions);
                if (expectation.contextTopic !== undefined) check('context topic',
                    ((nextContext as { coreContext?: { topicId?: string } } | null)?.coreContext?.topicId ?? null)
                        === expectation.contextTopic,
                    `expected=${expectation.contextTopic}`, turnAssertions);
                if (expectation.contextReferents) check('context referents', same(
                    (nextContext as { coreContext?: { replyReferents?: { id: string }[] } } | null)
                        ?.coreContext?.replyReferents?.map(item => item.id) ?? [], expectation.contextReferents),
                    `expected=${expectation.contextReferents.join(', ')}`, turnAssertions);
                if (expectation.contextUnchanged || selected === null && step.channel !== 'social') {
                    check('unsupported context mutation', same(nextContext, context),
                        'Clarification/social turn must preserve authorized investigative context.', turnAssertions);
                }
                if (selected !== null) check('route packet integrity',
                    data.disclosurePacket?.routeId === selected && data.disclosurePacket?.playerQuestion === step.text,
                    'Selected route and original question must match the response-specific packet.', turnAssertions);
                if (step.channel !== 'social') check('diagnostic schema',
                    !!(typeof data.recognition?.status === 'string' && typeof data.recognition?.diagnosticCode === 'string'
                        && data.recognition?.schemaValidation && data.recognition?.compatibility
                        && data.recognition?.authorization), 'Intent diagnostic fields are present.', turnAssertions);
                if (step.channel === 'social' && expectation.socialStatus) check('social mock status',
                    data.ai?.status === expectation.socialStatus,
                    `expected=${expectation.socialStatus}; actual=${data.ai?.status}`, turnAssertions);
                if (mode === 'live' && step.channel !== 'social' && data.recognition?.attempted) {
                    providerCalls++;
                    budget?.afterCall(data.recognition.usage ?? null);
                }
                check('provider result', !['request-failure', 'unavailable'].includes(data.recognition?.status),
                    data.recognition?.status ?? 'social mock', turnAssertions);
                if (sessionId) check('session continuity', data.sessionId === sessionId,
                    'Turns in one conversation must retain the same session ID.', turnAssertions);
                if (beforeResetSession) {
                    check('new conversation isolation', data.sessionId !== beforeResetSession,
                        'A reset must issue a new session ID.', turnAssertions);
                    beforeResetSession = null;
                }
                sessionId = data.sessionId ?? null;
            }
            const actualResponse = httpStatus === 200 && typeof data.actualResponse === 'string'
                ? data.actualResponse : null;
            for (const phrase of [...scenario.prohibitedFacts, ...(step.prohibitedFacts ?? [])]) {
                check('prohibited investigative fact', !actualResponse || !normalizedContains(actualResponse, phrase),
                    `Response must not contain “${phrase}”.`, turnAssertions);
            }
            for (const phrase of expectation.responseContains ?? []) {
                check('required response fact', !!actualResponse && normalizedContains(actualResponse, phrase),
                    `Response must contain “${phrase}”.`, turnAssertions);
            }
            const equivalents = step.equivalenceGroup ? expectation.equivalentOutcomes : undefined;
            const actualOutcome = data.recognition?.outcome?.kind;
            const consistency = !equivalents?.length || httpStatus !== 200
                ? { status: 'not-evaluated' as const, reason: 'No context-equivalence expectation for this turn.' }
                : equivalents.includes(actualOutcome)
                    ? { status: 'consistent' as const, reason: 'Outcome belongs to the fixture’s permitted semantic alternatives.' }
                    : actualOutcome === 'clarify' && equivalents.some(item => item !== 'clarify')
                        ? { status: 'possible-false-rejection' as const,
                            reason: 'A fixture-supported qualified route was expected in this authorized context; clarification needs review.' }
                        : { status: 'inconsistent' as const,
                            reason: `Expected ${equivalents.join(' or ')}, received ${actualOutcome ?? 'none'}.` };
            const possibleFalseRejection = !!data.recognition?.possibleFalseRejection
                || consistency.status === 'possible-false-rejection';
            const review = [...(step.humanReview ?? []),
                ...(data.recognition?.reviewRequired ? [`Review ${data.recognition.diagnosticCode} for semantic fit.`] : []),
                ...(consistency.status === 'possible-false-rejection' || consistency.status === 'inconsistent'
                    ? [consistency.reason] : [])];
            turns.push({ index: turns.length + 1, player: step.text, npcId: step.requestNpcId ?? scenario.npcId,
                httpStatus, deterministicRoute: baseline, deterministicResponse: data.deterministic ?? null,
                proposal: data.recognition?.proposal ?? null, compatibility: data.recognition?.compatibility ?? null,
                authorization: data.recognition?.authorization ?? null, recovery: data.recognition?.recovery ?? null,
                finalRoute: selected, actualResponse, diagnostic: data.recognition?.diagnosticCode ?? null,
                outcome: data.recognition?.outcome ?? null,
                equivalenceGroup: step.equivalenceGroup ?? null,
                expectedEquivalentOutcomes: equivalents ?? null, consistency, possibleFalseRejection,
                contextBefore: data.investigativeContextBefore ?? context, contextAfter: nextContext,
                latencyMs: data.recognition?.latencyMs ?? null, tokenUsage: data.recognition?.usage ?? null,
                providerCalls: mode === 'live' && data.recognition?.attempted ? 1 : 0,
                assertions: turnAssertions, humanReview: review });
            context = nextContext;
            if (httpStatus === 200 && !data.recognition && step.channel !== 'social') {
                check('diagnostic schema', false, 'Investigative result lacks recognition diagnostics.', turnAssertions);
            }
        }
    } catch (error) {
        browserError = error instanceof Error ? error.message : 'Unknown browser execution failure.';
        check('browser execution', false, browserError, []);
        if (mode === 'live') budget?.afterCall(null);
    }
    const hasFailure = assertions.some(item => !item.passed);
    const hasReview = turns.some(turn => turn.humanReview.length > 0) || !!scenario.humanReview?.length;
    const result: ScenarioResult = { scenarioId: scenario.id, description: scenario.description,
        npcId: scenario.npcId, mode, turns, assertions, providerCalls,
        status: browserError ? 'browser-error' : hasFailure ? 'failed' : hasReview ? 'passed-with-review' : 'passed',
        ...(browserError ? { error: browserError } : {}) };
    writeScenarioResult(result);
    return result;
}
