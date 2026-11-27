import { hotel } from '../content/hotel.ts';
import type { ConversationContext } from '../core/conversation.ts';
import { questionSubject, routeConversationInput } from '../core/conversationBoundary.ts';
import { resolveArthurInvestigativeRoute } from '../conversation/arthurInvestigativeRoutes.ts';
import { deterministicArthurResponse } from './aiNpcPrototype.ts';
import { investigationDisclosurePacket } from './aiNpcInvestigation.ts';
import type { InvestigationDisclosurePacket, InvestigationRouteId } from './aiNpcInvestigation.ts';

type DirectRouteId = 'account:default' | 'account:person-sighting'
    | 'room:default' | 'room:place-occupant' | 'checkout:default' | 'checkout:checkout-witness'
    | 'checkout-detail:default';

const canonicalSeed: Record<DirectRouteId, string> = {
    'account:default': 'What did you see last night?',
    'account:person-sighting': 'Have you seen Daniel Mercer?',
    'room:default': 'What can you tell me about Room 407?',
    'room:place-occupant': 'Who stayed in Room 407?',
    'checkout:default': 'Did Daniel check out?',
    'checkout:checkout-witness': 'Did you see Daniel leave?',
    'checkout-detail:default': 'Was there anything unusual about Daniel’s checkout?',
};

export interface InvestigativePreviewContext {
    readonly npcId: 'receptionist';
    readonly anchorRouteId: DirectRouteId;
    readonly coreContext: ConversationContext;
    readonly questionedPersonId: string | null; // a question, never an established identity
    readonly lastRouteId: InvestigationRouteId;
    readonly lastResponseId: string;
    readonly lastAuthorizedText: string;
    readonly accountDisclosed: boolean;
    readonly uncertainty: 'identity-unconfirmed' | 'checkout-unconfirmed' | 'occupant-unconfirmed'
        | 'origin-unconfirmed' | 'departure-unconfirmed' | 'time-approximate' | null;
}

export interface InvestigativeResolution {
    readonly contextBefore: InvestigativePreviewContext | null;
    readonly nextContext: InvestigativePreviewContext | null;
    readonly packet: InvestigationDisclosurePacket | null;
    readonly deterministicResponse: string;
    readonly deterministicRoute: string;
    readonly authorization: 'direct' | 'contextual' | 'clarification';
    readonly routingReason: 'direct-authored' | 'contextual-follow-up' | 'previously-disclosed-fact'
        | 'authorized-uncertainty' | 'ambiguous-reference' | 'missing-authorization';
    readonly resolvedReferent: string | null;
}

function previewClarification(message: string): string {
    return message.replace(/^Not sent\.\s*/, '');
}

function uncertaintyFor(routeId: InvestigationRouteId): InvestigativePreviewContext['uncertainty'] {
    if (routeId === 'account:checkout-sure'
        || routeId.startsWith('checkout:') || routeId.startsWith('checkout-detail:')) return 'checkout-unconfirmed';
    if (routeId === 'room:place-occupant') return 'occupant-unconfirmed';
    if (routeId === 'account:sighting-where') return 'origin-unconfirmed';
    if (routeId === 'account:event-next') return 'departure-unconfirmed';
    if (routeId === 'account:sighting-when') return 'time-approximate';
    if (routeId.startsWith('account:')) return 'identity-unconfirmed';
    return null;
}

function directContext(question: string, packet: InvestigationDisclosurePacket,
    previous: InvestigativePreviewContext | null): InvestigativePreviewContext {
    const profile = hotel.conversations.reception;
    const route = routeConversationInput(question, profile.npcId, [], null, profile, null, hotel.setting);
    if (route.kind !== 'ordinary' || (route.topic !== 'account' && route.topic !== 'room'
        && route.topic !== 'checkout' && route.topic !== 'checkout-detail')) {
        throw new TypeError('Direct investigative route changed.');
    }
    const reply = profile.topics[route.topic].replyContext?.[route.intent ?? 'default']
        ?? profile.topics[route.topic].replyContext?.default;
    const subject = questionSubject(question, profile);
    return { npcId: 'receptionist', anchorRouteId: packet.routeId as DirectRouteId,
        coreContext: { npcId: profile.npcId, topicId: route.topic,
            replyReferents: reply?.referents ?? [], focus: reply?.focus },
        questionedPersonId: subject?.kind === 'person' ? subject.id : null,
        lastRouteId: packet.routeId, lastResponseId: packet.responseId,
        lastAuthorizedText: packet.authorizedText,
        accountDisclosed: previous?.accountDisclosed === true
            || packet.routeId === 'account:default' || packet.routeId === 'account:person-sighting',
        uncertainty: uncertaintyFor(packet.routeId) };
}

export async function resolveInvestigativeTurn(question: string,
    context: InvestigativePreviewContext | null = null): Promise<InvestigativeResolution> {
    const proposed = resolveArthurInvestigativeRoute({ question, npcId: 'receptionist', context: context?.coreContext ?? null,
        questionedPersonId: context?.questionedPersonId, accountDisclosed: context?.accountDisclosed });
    if (proposed.kind === 'clarification') {
        return { contextBefore: context, nextContext: context, packet: null,
            deterministicResponse: proposed.message, deterministicRoute: 'clarify',
            authorization: 'clarification', routingReason: 'ambiguous-reference', resolvedReferent: null };
    }
    if (context && (proposed.kind === 'contextual' || proposed.kind === 'alias')) {
        const seeded = await deterministicArthurResponse(proposed.canonicalQuestion, {
            seedQuestion: canonicalSeed[context.anchorRouteId], routeContext: context.coreContext });
        const packet = investigationDisclosurePacket(question, seeded.response,
            { topicId: proposed.topicId, intent: proposed.intent });
        if (packet) {
            const person = context.coreContext.replyReferents.filter(item => item.kind === 'person');
            const place = context.coreContext.replyReferents.filter(item => item.kind === 'place');
            const referent = proposed.intent === 'place-occupant' ? place : person;
            return { contextBefore: context, packet,
                nextContext: { ...context, lastRouteId: packet.routeId, lastResponseId: packet.responseId,
                    lastAuthorizedText: packet.authorizedText, uncertainty: uncertaintyFor(packet.routeId) },
                deterministicResponse: seeded.response, deterministicRoute: `authored: ${packet.routeId}`,
                authorization: 'contextual', routingReason: proposed.kind === 'contextual' ? 'contextual-follow-up'
                    : proposed.intent === 'sighting-where' || proposed.intent === 'person-clothing'
                        ? 'previously-disclosed-fact' : 'authorized-uncertainty',
                resolvedReferent: referent.length === 1 ? referent[0].id : null };
        }
    }
    const direct = await deterministicArthurResponse(question);
    const packet = investigationDisclosurePacket(question, direct.response);
    if (packet) return { contextBefore: context, packet, nextContext: directContext(question, packet, context),
        deterministicResponse: direct.response, deterministicRoute: direct.route,
        authorization: 'direct', routingReason: 'direct-authored', resolvedReferent: null };
    return { contextBefore: context, nextContext: context, packet: null,
        deterministicResponse: previewClarification(direct.response), deterministicRoute: direct.route,
        authorization: 'clarification', routingReason: 'missing-authorization', resolvedReferent: null };
}
