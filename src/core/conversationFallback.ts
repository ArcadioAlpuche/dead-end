import type { FallbackCategory } from './conversation.ts';

// Whole, low-stakes utterances only. This does not infer meaning from arbitrary
// text or accept mixed clauses that might disclose protected information.
const patterns: readonly { category: FallbackCategory; pattern: RegExp }[] = [
    { category: 'pleasantry', pattern: /^(?:good day|nice to meet you|pleased to meet you|hope you're well)$/ },
    { category: 'observation', pattern: /^(?:the lobby looks nice|this hotel looks well kept|nice hotel (?:you've|you have) got here)$/ },
    { category: 'personal', pattern: /^(?:how are you doing|how is your shift going|are you busy|do you enjoy your work|do you like your job|what(?:'s| is) your favorite food)$/ },
    { category: 'general-question', pattern: /^(?:what time is it|do you have a pen|can you recommend a restaurant|where can i get coffee)$/ },
    { category: 'investigation-question', pattern: /^(?:can you tell me about the hotel|can i ask about the guests|what can you tell me about the lobby|can i ask about the register)$/ },
];

export function fallbackCategory(text: string): FallbackCategory | null {
    if (text.length > 120 || /[\r\n;]/.test(text)) return null;
    const normalized = text.trim().toLowerCase().replace(/[’‘]/g, "'")
        .replace(/\s+/g, ' ').replace(/[.!?]$/, '');
    return patterns.find(entry => entry.pattern.test(normalized))?.category ?? null;
}
