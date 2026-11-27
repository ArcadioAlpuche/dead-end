import type { EvaluationMode } from './scenarioTypes.ts';

export interface ConversationPreviewAdapter {
    readonly url: string;
    readonly modeOption: Readonly<Record<EvaluationMode, string>>;
    readonly socialMockOption: string;
    readonly modeLabel: string;
    readonly questionSelector: string;
    readonly submitButton: string;
    readonly newConversationButton: string;
    readonly turnTestId: string;
}

// Future NPCs can supply a preview adapter and fixtures without changing the
// runner. The current development preview intentionally supports Arthur only.
export const previewAdapters: Readonly<Record<string, ConversationPreviewAdapter>> = {
    receptionist: {
        url: '/?aiNpcPreview=1',
        modeOption: {
            deterministic: 'investigative-eval-deterministic',
            mock: 'investigative-eval-mock',
            live: 'investigative-intent',
        },
        socialMockOption: 'social-eval-mock',
        modeLabel: 'Comparison mode',
        questionSelector: '#ai-npc-prompt',
        submitButton: 'Compare responses',
        newConversationButton: 'New conversation',
        turnTestId: 'comparison-history-entry',
    },
};
