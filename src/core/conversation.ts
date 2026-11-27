import type { DialogueLine, NpcMemoryEvent } from './model.ts';

export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_HISTORY_LINES = 80;
export type ConversationTopic = 'accusation' | 'account' | 'checkout' | 'checkout-detail' | 'room' | 'register' | 'assignment' | 'introduction' | 'general' | 'rapport' | 'small-talk' | 'irrelevant' | 'follow-up';
export const FALLBACK_CATEGORIES = ['pleasantry', 'observation', 'personal', 'general-question', 'investigation-question'] as const;
export type FallbackCategory = typeof FALLBACK_CATEGORIES[number];

// Ephemeral interpretation only. A mentioned name or questioned event is not
// established world knowledge, NPC memory, or a saved conversation transcript.
export interface ConversationReferent {
    readonly id: string;
    readonly kind: 'person' | 'place' | 'object' | 'event';
    readonly identity?: 'named' | 'unknown' | 'questioned';
}
export interface ConversationContext {
    readonly npcId: string;
    readonly topicId: string;
    readonly questionSubject?: ConversationReferent;
    readonly replyReferents: readonly ConversationReferent[];
    readonly focus?: 'sighting' | 'checkout' | 'room' | 'assignment';
    readonly statementId?: string;
}

// A resolver proposes an authored route; only GameSession may check and apply
// it. The interface carries no testimony text, record IDs, or effects.
export interface InvestigativeRouteRequest {
    readonly question: string;
    readonly npcId: string;
    readonly context: ConversationContext | null;
}
export type InvestigativeRouteProposal =
    | { readonly kind: 'direct'; readonly canonicalQuestion: string;
        readonly topicId: string; readonly intent?: string }
    | { readonly kind: 'contextual' | 'alias'; readonly canonicalQuestion: string;
        readonly topicId: string; readonly intent: string }
    | { readonly kind: 'clarification'; readonly message: string }
    | { readonly kind: 'unresolved' };
export type InvestigativeRouteResolver = (request: InvestigativeRouteRequest) => InvestigativeRouteProposal;
export interface InvestigativeRoutePolicy {
    readonly resolve: InvestigativeRouteResolver;
    readonly revalidate: (request: InvestigativeRouteRequest, proposal: InvestigativeRouteProposal) => boolean;
}

// Optional classification may propose an interpretation, never a game effect.
// The active session checks the returned authored route and exact response.
export interface InvestigativeAssistRequest {
    readonly npcId: string;
    readonly question: string;
    readonly authorizedQuestions: readonly string[];
    readonly signal: AbortSignal;
}
export interface InvestigativeAssistDecision {
    readonly npcId: string;
    readonly question: string;
    readonly canonicalQuestion: string;
    readonly routeId: string;
    readonly responseId: string;
    readonly authorizedText: string;
}
export interface InvestigativeAssistant {
    propose(request: InvestigativeAssistRequest): Promise<unknown | null>;
    authorize(request: InvestigativeAssistRequest, proposal: unknown): Promise<InvestigativeAssistDecision | null>;
}

// Deliberately exact: questions, quotations, negation, and criticism are not accusations.
export function classifyMessage(text: string): ConversationTopic {
    const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (/^i accuse (you|the receptionist)[.!]?$/.test(normalized)) return 'accusation';
    if (/\b(last night|midnight|what did you see)\b/.test(normalized)) return 'account';
    if (/\b(407|room|stairs|fourth floor)\b/.test(normalized)) return 'room';
    return 'general';
}

export interface ConversationRequest {
    readonly npcId: string;
    readonly text: string;
    readonly topic: ConversationTopic;
    readonly history: readonly DialogueLine[];
    readonly memories: readonly NpcMemoryEvent[];
}
// Presentation only: no record IDs, effects, session reference, or hidden case truth.
// Async so a future server adapter can implement this boundary without UI changes.
export interface ConversationResponder {
    respond(request: ConversationRequest): Promise<string>;
}
