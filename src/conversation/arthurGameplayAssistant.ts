import type { InvestigativeAssistDecision, InvestigativeAssistant, InvestigativeAssistRequest } from '../core/conversation.ts';
import { resolveInvestigativeTurn } from '../dev/aiNpcInvestigativeContext.ts';
import type { InvestigativePreviewContext } from '../dev/aiNpcInvestigativeContext.ts';
import { authorizeIntentProposal, intentContextSnapshot, resolveArthurIntentProposal,
    validateIntentProposal } from '../dev/aiNpcIntentRecognition.ts';

export const GAMEPLAY_CLASSIFIER_PATH = '/__dev/ai-npc/classify';
const unsupported = { intent: 'unsupported', subject: 'none', usesContext: false,
    assertion: 'none', ambiguous: false } as const;

// Only turns the active session already committed as authored investigation are
// replayed. Player assertions, social text and rejected inputs are absent.
export async function replayAuthorizedArthurContext(questions: readonly string[]): Promise<InvestigativePreviewContext | null> {
    let context: InvestigativePreviewContext | null = null;
    for (const question of questions) {
        const result = await resolveInvestigativeTurn(question, context);
        if (!result.packet || !result.nextContext) return null;
        context = result.nextContext;
    }
    return context;
}

export function createArthurGameplayAssistant(fetcher: typeof fetch = fetch): InvestigativeAssistant {
    return {
        async propose(request) {
            if (request.npcId !== 'receptionist' || request.question.length > 200 || request.signal.aborted) return null;
            const context = await replayAuthorizedArthurContext(request.authorizedQuestions);
            if (request.authorizedQuestions.length && !context || request.signal.aborted) return null;
            const eligibility = await authorizeIntentProposal(request.question, unsupported, context);
            if (!eligibility.possibleFalseRejection || request.signal.aborted) return null;
            const controller = new AbortController();
            const onAbort = () => controller.abort();
            request.signal.addEventListener('abort', onAbort, { once: true });
            const timer = setTimeout(() => controller.abort(), 17_000);
            try {
                const response = await fetcher(GAMEPLAY_CLASSIFIER_PATH, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ npcId: request.npcId, text: request.question,
                        contextSnapshot: intentContextSnapshot(context) }), signal: controller.signal,
                });
                if (!response.ok || request.signal.aborted) return null;
                const body: unknown = await response.json();
                if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
                const proposal = (body as Record<string, unknown>).proposal;
                return validateIntentProposal(proposal).proposal;
            } catch { return null; }
            finally {
                clearTimeout(timer);
                request.signal.removeEventListener('abort', onAbort);
            }
        },
        async authorize(request: InvestigativeAssistRequest, raw: unknown): Promise<InvestigativeAssistDecision | null> {
            if (request.npcId !== 'receptionist' || request.signal.aborted) return null;
            if (!validateIntentProposal(raw).proposal) return null;
            const context = await replayAuthorizedArthurContext(request.authorizedQuestions);
            if (request.authorizedQuestions.length && !context || request.signal.aborted) return null;
            const selected = await resolveArthurIntentProposal(request.question, raw, context);
            const packet = selected.resolution?.packet;
            const canonicalQuestion = selected.authorization.probe;
            if (!selected.authorization.accepted || !packet || !canonicalQuestion
                || packet.playerQuestion !== request.question || packet.npcId !== request.npcId || request.signal.aborted) return null;
            return { npcId: packet.npcId, question: request.question, canonicalQuestion,
                routeId: packet.routeId, responseId: packet.responseId, authorizedText: packet.authorizedText };
        },
    };
}
