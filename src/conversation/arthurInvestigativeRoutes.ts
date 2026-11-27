import { hotel } from '../content/hotel.ts';
import { arthurRoomOriginCorrection } from '../content/npcs.ts';
import type { InvestigativeRouteProposal, InvestigativeRouteRequest } from '../core/conversation.ts';
import { routeConversationInput } from '../core/conversationBoundary.ts';

export interface ArthurInvestigativeRequest extends InvestigativeRouteRequest {
    readonly questionedPersonId?: string | null;
    readonly accountDisclosed?: boolean;
}

export type ArthurInvestigativeRoute =
    | { readonly kind: 'direct'; readonly canonicalQuestion: string;
        readonly topicId: 'account' | 'room' | 'checkout' | 'checkout-detail'; readonly intent?: string }
    | { readonly kind: 'contextual' | 'alias'; readonly canonicalQuestion: string;
        readonly topicId: 'account' | 'room' | 'checkout' | 'checkout-detail'; readonly intent: string }
    | { readonly kind: 'clarification'; readonly message: string }
    | { readonly kind: 'unresolved' };

// These complete-question aliases are Arthur-specific. Each still has to route
// through the authored core grammar before either caller may use it.
const disclosedFollowUps = [
    { pattern: /^which room did (?:they|that person|the person) come from$/, canonical: 'Where?', intent: 'sighting-where' },
    { pattern: /^can you describe (?:them|that person)$/, canonical: 'What was they wearing?', intent: 'person-clothing' },
    { pattern: /^are you (?:certain|sure) about the time$/, canonical: 'When?', intent: 'sighting-when' },
    { pattern: /^could (?:it|that|that person) have been daniel(?: mercer)?$/, canonical: 'Who?', intent: 'person-identity' },
    { pattern: /^did that person leave the hotel$/, canonical: 'What happened next?', intent: 'event-next' },
] as const;

export function resolveArthurInvestigativeRoute(request: ArthurInvestigativeRequest): ArthurInvestigativeRoute {
    if (request.npcId !== 'receptionist') return { kind: 'unresolved' };
    const { question, context } = request;
    const profile = hotel.conversations.reception;
    const route = routeConversationInput(question, profile.npcId, [], context?.topicId ?? null,
        profile, context, hotel.setting);
    const questionedPersonId = request.questionedPersonId ?? context?.questionSubject?.id;
    if (questionedPersonId === 'daniel-mercer' && /\b(?:he|him|his)\b/i.test(question)
        && context?.replyReferents.some(item => item.id === 'bellweather-midnight-visitor')
        && route.kind === 'ordinary' && route.topic === 'follow-up') {
        return { kind: 'clarification', message: 'Who do you mean?' };
    }
    if (context && route.kind === 'ordinary' && route.topic === 'follow-up') {
        if (!route.intent || (context.topicId !== 'account' && context.topicId !== 'room'
            && context.topicId !== 'checkout' && context.topicId !== 'checkout-detail')) {
            return { kind: 'clarification', message: 'What are you referring to?' };
        }
        return { kind: 'contextual', canonicalQuestion: question, topicId: context.topicId, intent: route.intent };
    }
    const normalized = question.trim().toLowerCase().replace(/[’‘]/g, "'")
        .replace(/\s+/g, ' ').replace(/[.!?]$/, '');
    if (/^you said (?:the person|that person|they) came from room 407$/.test(normalized)
        && context?.topicId === 'account' && context.focus === 'sighting'
        && context.replyReferents.some(item => item.id === 'bellweather-midnight-visitor')) {
        return { kind: 'clarification', message: arthurRoomOriginCorrection };
    }
    const disclosed = request.accountDisclosed ?? (context?.topicId === 'account' && context.focus === 'sighting');
    const alias = disclosed && context?.topicId === 'account' && context.focus === 'sighting'
        && context.replyReferents.filter(item => item.kind === 'person').length === 1
        ? disclosedFollowUps.find(item => item.pattern.test(normalized)) : undefined;
    if (alias) {
        const canonical = routeConversationInput(alias.canonical, profile.npcId, [], context!.topicId,
            profile, context, hotel.setting);
        if (canonical.kind === 'ordinary' && canonical.topic === 'follow-up' && canonical.intent === alias.intent) {
            return { kind: 'alias', canonicalQuestion: alias.canonical, topicId: 'account', intent: alias.intent };
        }
    }
    if (route.kind === 'ordinary' && (route.topic === 'account' || route.topic === 'room'
        || route.topic === 'checkout' || route.topic === 'checkout-detail')) {
        return { kind: 'direct', canonicalQuestion: question, topicId: route.topic, intent: route.intent };
    }
    return { kind: 'unresolved' };
}

export const arthurInvestigativePolicy = {
    resolve: resolveArthurInvestigativeRoute,
    revalidate(request: InvestigativeRouteRequest, proposal: InvestigativeRouteProposal): boolean {
        const expected = resolveArthurInvestigativeRoute(request);
        if (expected.kind !== proposal.kind) return false;
        if (expected.kind === 'unresolved') return true;
        if (expected.kind === 'clarification') return proposal.kind === 'clarification'
            && expected.message === proposal.message;
        return proposal.kind !== 'unresolved' && proposal.kind !== 'clarification'
            && expected.canonicalQuestion === proposal.canonicalQuestion
            && expected.topicId === proposal.topicId && expected.intent === proposal.intent;
    },
};
