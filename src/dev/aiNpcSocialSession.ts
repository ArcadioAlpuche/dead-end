import type { AiEligibility, HarmlessTopic } from './aiNpcPrototype.ts';

export const MAX_SOCIAL_CONTEXT_TURNS = 6;

// This is ephemeral experiment context, never game memory or testimony.
export interface SocialTurn {
    readonly player: string;
    readonly arthur: string;
    readonly topic: HarmlessTopic;
}

export function selectSocialContext(turns: readonly SocialTurn[]): readonly SocialTurn[] {
    return turns.slice(-MAX_SOCIAL_CONTEXT_TURNS);
}

export function advanceSocialContext(turns: readonly SocialTurn[], player: string,
    eligibility: AiEligibility, generatedDialogue: string | null): readonly SocialTurn[] {
    // An unsafe or uncertain turn breaks the social thread. It is still retained
    // by the comparison log, but never becomes model context or a learned fact.
    if (!eligibility.allowed) return [];
    if (!generatedDialogue || !eligibility.topic) return selectSocialContext(turns);
    return selectSocialContext([...turns, { player, arthur: generatedDialogue, topic: eligibility.topic }]);
}
