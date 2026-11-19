import type { ConversationDefinition, WorldSetting } from './model.ts';

// A deliberately small list of clearly later concepts, not a historical
// database or a keyword filter over arbitrary statements.
const laterConcepts = new Set(['smartphone', 'smartphones', 'internet', 'social media', 'moon landing']);
const explicitOtherLanguage = new Map<string, string>([
    ['¿habla español', 'es'],
    ['¿dónde está daniel', 'es'],
    ['parlez-vous français', 'fr'],
]);

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]$/, '');

export function conversationLimitMessage(text: string, profile?: ConversationDefinition,
    setting?: WorldSetting): string | null {
    const input = normalize(text);
    const language = explicitOtherLanguage.get(input);
    if (language && profile && !profile.understoodLanguages.includes(language)) {
        return 'Not sent. This person has no authored dialogue in that language.';
    }
    if (!setting) return null;
    const concept = /^(?:what is|what's|what do you know about|tell me about|do you use|do you have|have you seen) (?:a |an |the )?(.+)$/.exec(input)?.[1];
    const futureYear = /^(?:what happened in|tell me about(?: the year)?) (\d{4})$/.exec(input)?.[1];
    if ((concept && laterConcepts.has(concept)) || (futureYear && Number(futureYear) > setting.year)) {
        return `Not sent. That reference is outside the ${setting.season} ${setting.year} setting.`;
    }
    return null;
}
