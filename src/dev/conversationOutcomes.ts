// Presentation semantics for an already authorized investigative response.
// These labels grant no knowledge, route, or game-state mutation.
export type ConversationalOutcome = 'answer' | 'qualify' | 'correct-premise' | 'clarify';

export type PremiseStatus = 'none' | 'unknown' | 'contradicted' | 'unsupported';

export interface OutcomeDecision {
    readonly kind: ConversationalOutcome;
    readonly premiseStatus: PremiseStatus;
    readonly reason: string;
}
