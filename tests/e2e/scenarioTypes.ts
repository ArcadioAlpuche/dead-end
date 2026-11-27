export type EvaluationMode = 'deterministic' | 'mock' | 'live';

export interface TurnExpectation {
    /** null means clarification/no authored route; alternatives are explicit. */
    readonly routes: readonly (string | null)[];
    readonly diagnostic?: string | readonly string[];
    readonly outcome?: 'answer' | 'qualify' | 'correct-premise' | 'clarify';
    /** Review-only semantic alternatives for a context-equivalence group. */
    readonly equivalentOutcomes?: readonly ('answer' | 'qualify' | 'correct-premise' | 'clarify')[];
    readonly contextTopic?: 'account' | 'room' | null;
    readonly contextReferents?: readonly string[];
    readonly contextUnchanged?: boolean;
    readonly responseContains?: readonly string[];
    readonly socialStatus?: string;
    readonly recoveryStatus?: string;
    readonly originalCompatibilityRejected?: boolean;
    readonly recoveredAlternative?: string;
}

export interface QuestionStep {
    readonly kind: 'question';
    readonly text: string;
    readonly channel?: 'investigative' | 'social';
    /** Test-only raw classifier result. The server still validates its schema. */
    readonly mockProposal?: unknown;
    readonly mockDialogue?: string;
    /** Overrides the request recipient to verify cross-NPC isolation. */
    readonly requestNpcId?: string;
    readonly expectedHttpStatus?: number;
    readonly expected: Readonly<Record<EvaluationMode, TurnExpectation>>;
    readonly prohibitedFacts?: readonly string[];
    readonly humanReview?: readonly string[];
    readonly equivalenceGroup?: string;
}

export interface ResetStep {
    readonly kind: 'reset';
    readonly description: string;
}

export interface ConversationScenario {
    readonly id: string;
    readonly description: string;
    readonly npcId: string;
    readonly reset: 'new-conversation';
    readonly steps: readonly (QuestionStep | ResetStep)[];
    readonly prohibitedFacts: readonly string[];
    readonly humanReview?: readonly string[];
}

export interface AssertionResult {
    readonly name: string;
    readonly passed: boolean;
    readonly detail: string;
}

export interface TurnResult {
    readonly index: number;
    readonly player: string;
    readonly npcId: string;
    readonly httpStatus: number;
    readonly deterministicRoute: string | null;
    readonly deterministicResponse: string | null;
    readonly proposal: unknown;
    readonly compatibility: unknown;
    readonly authorization: unknown;
    readonly recovery: unknown;
    readonly finalRoute: string | null;
    readonly actualResponse: string | null;
    readonly diagnostic: string | null;
    readonly outcome: { readonly kind: string; readonly premiseStatus: string; readonly reason: string } | null;
    readonly equivalenceGroup: string | null;
    readonly expectedEquivalentOutcomes: readonly string[] | null;
    readonly consistency: { readonly status: 'consistent' | 'possible-false-rejection' | 'inconsistent' | 'not-evaluated';
        readonly reason: string };
    readonly possibleFalseRejection: boolean;
    readonly contextBefore: unknown;
    readonly contextAfter: unknown;
    readonly latencyMs: number | null;
    readonly tokenUsage: unknown;
    readonly providerCalls: number;
    readonly assertions: readonly AssertionResult[];
    readonly humanReview: readonly string[];
}

export interface ScenarioResult {
    readonly scenarioId: string;
    readonly description: string;
    readonly npcId: string;
    readonly mode: EvaluationMode;
    readonly turns: readonly TurnResult[];
    readonly assertions: readonly AssertionResult[];
    readonly providerCalls: number;
    readonly status: 'passed' | 'passed-with-review' | 'failed' | 'browser-error';
    readonly error?: string;
}
