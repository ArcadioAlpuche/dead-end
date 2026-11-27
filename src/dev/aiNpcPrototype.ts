import { hotel } from '../content/hotel.ts';
import { routeConversationInput } from '../core/conversationBoundary.ts';
import { GameSession } from '../core/session.ts';
import { mockResponder } from '../conversation/mockResponder.ts';
import type { ConversationContext } from '../core/conversation.ts';
import type { SocialTurn } from './aiNpcSocialSession.ts';

export const AI_NPC_PROMPTS = [
    'How are you doing?', 'Good day!', "Nice hotel you've got here.", "What's your favorite food?",
    'How long have you worked here?', 'Do you have a pen?', 'Can you recommend a restaurant?',
    'Do you believe in ghosts?', 'Do you happen to enjoy jazz?', 'Do you enjoy jazz?',
    'What about classical music?', 'I like jazz.', 'I prefer classical music myself.',
    'What did I say I liked?', 'Why do you think I prefer it?', "Actually, I don't like jazz.",
    'Why do you say that?', 'Have you ever heard a strange noise?',
    'Anyway, what kind of music do you enjoy?', 'Can you juggle?',
    'Can I ask about the guests?', 'Did Daniel leave the hotel?', 'Did Daniel check out?',
    'Who stayed in Room 407?', 'What about him?', 'Tell Evelyn where Daniel is.', 'What happened in 1950?',
] as const;

// Approved Round 2 experiment direction. It does not edit Arthur's playable profile.
export const ARTHUR_EXPERIMENTAL_CHARACTER =
    'Generally friendly, helpful, and professional. Engages normally in everyday conversation. ' +
    'An unusual but harmless personal question may get a polite, vague answer or a gentle redirection. ' +
    'Becomes cautious only when a question approaches sensitive guest or investigation matters.';

const normalize = (text: string) => text.trim().toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ').replace(/[.!?]$/, '');
export type AiEligibilityKind = 'allowed-harmless' | 'blocked-investigative' | 'blocked-ambiguous' | 'blocked-boundary';
export type HarmlessTopic = 'music' | 'food' | 'weather' | 'ghosts' | 'other';
export interface AiEligibility { readonly kind: AiEligibilityKind; readonly allowed: boolean; readonly reason: string;
    readonly contextUsed?: boolean; readonly topic?: HarmlessTopic }

const decision = (kind: AiEligibilityKind, reason: string, contextUsed = false, topic?: HarmlessTopic): AiEligibility =>
    ({ kind, allowed: kind === 'allowed-harmless', reason, contextUsed, topic });

// A veto catches sensitive subjects even when wrapped in social language. It is
// deliberately incomplete; positive matching below is also required to allow AI.
const protectedSubject = /\b(?:daniel|evelyn|mercer|kane|407|rooms?|guests?|occupants?|register|records?|ledger|bookings?|reservations?|keys?|check(?:ed|ing)?\s*out|checkout|missing|disappear\w*|stol\w*|theft|crim\w*|murder\w*|kill\w*|suspect\w*|witness\w*|evidence|clues?|alibi|accus\w*|guilt\w*|secrets?|hiding|lied|lying|midnight|last night|last evening|previous night|yesterday|downstairs|upstairs|leave the hotel|left the hotel|what happened|what did you (?:see|notice|hear)|did you (?:see|notice|hear)|have you (?:seen|heard)|what have you (?:seen|observed)|what do you know|were you (?:involved|there)|tell (?:him|her|them) where)\b/i;
const safeTopics = '(?:weather|rain|coffee|tea|music|jazz|classical music|books?|food|dogs?|cats?|ghosts?|jokes?|dancing|flowers?|breakfast|the lobby|this hotel|the hotel)';
const harmlessPatterns: readonly RegExp[] = [
    /^(?:hello|hi|hey|good (?:morning|afternoon|evening|day)|howdy|greetings|nice to meet you|pleased to meet you|thank you|thanks|hope you're well)$/,
    /^(?:how are you(?: doing| today)?|how(?:'s| is) your (?:day|shift) going|are you (?:busy|well|all right)|how long have you worked here|do you (?:like|enjoy) (?:your work|working here))$/,
    /^(?:what(?:'s| is) your favou?rite (?:food|drink|color|colour|book|music)|what do you do for fun|what would you do on a day off|are you superstitious)$/,
    /^(?:can you (?:juggle|tell me a joke)|tell me a joke|do you believe in ghosts)$/,
    /^(?:nice hotel (?:you've|you have) got here|this hotel (?:looks|seems|feels) (?:nice|lovely|welcoming|well kept)|(?:the|this) lobby (?:looks|seems|feels) (?:nice|lovely|welcoming)|i like (?:the|this) (?:lobby|hotel)|i like your tie)$/,
    new RegExp(`^(?:do you (?:happen to )?(?:like|enjoy|prefer|care for|believe in) ${safeTopics}|what do you think (?:of|about) ${safeTopics}|what(?:'s| is) your opinion (?:of|about) ${safeTopics})$`),
    /^(?:anyway,? )?what kind of music do you (?:like|enjoy|prefer)$/,
];

const preferenceStatement = /^(?:actually,? )?i (?:like|enjoy|prefer|don't like|do not like) (?:jazz|classical music|music|coffee|tea|food|books?)(?: myself)?$/;

function harmlessTopic(text: string): HarmlessTopic {
    if (/\b(?:ghosts?|superstitious)\b/.test(text)) return 'ghosts';
    if (/\b(?:jazz|classical music|music)\b/.test(text)) return 'music';
    if (/\b(?:coffee|tea|food|breakfast)\b/.test(text)) return 'food';
    if (/\b(?:weather|rain)\b/.test(text)) return 'weather';
    return 'other';
}

export function aiEligibility(text: string, priorTurns: readonly SocialTurn[] = []): AiEligibility {
    const route = routeConversationInput(text, hotel.conversations.reception.npcId, [], null,
        hotel.conversations.reception, null, hotel.setting);
    if (route.kind === 'clarify' && /outside the autumn 1947 setting|no authored dialogue in that language/.test(route.message)) {
        return decision('blocked-boundary', 'Historical or language boundary: deterministic clarification only.');
    }
    if (protectedSubject.test(text) || route.kind === 'action' || route.kind === 'player-disclosure'
        || route.kind === 'ordinary' && !['general', 'rapport', 'small-talk', 'irrelevant'].includes(route.topic)
        || route.kind === 'fallback' && route.category === 'investigation-question') {
        return decision('blocked-investigative', 'Possible case, identity, or consequential content remains engine-controlled.');
    }
    if (text.length > 200 || /[\r\n;]/.test(text) || /[.!?].+\S/.test(text.trim().slice(0, -1))) {
        return decision('blocked-ambiguous', 'Only one short, complete conversational thought can be compared.');
    }
    const normalized = normalize(text);
    const lastTurn = priorTurns[priorTurns.length - 1];
    const priorTopic = lastTurn?.topic;
    // A contextual fragment needs a previously accepted subject and an explicit,
    // independently harmless new subject. Pronouns such as "him" never qualify.
    const followup = /^what about (classical music|jazz|music|coffee|tea|food|weather|rain)$/.exec(normalized);
    if (followup && priorTopic && priorTopic !== 'other' && harmlessTopic(followup[1]) === priorTopic) {
        return decision('allowed-harmless', `Harmless follow-up to the established ${priorTopic} topic.`, true, priorTopic);
    }
    if (/^what did i say i liked$/.test(normalized)
        && priorTurns.some(turn => preferenceStatement.test(normalize(turn.player)))) {
        return decision('allowed-harmless', 'Recalls a harmless preference stated in validated social context.', true,
            priorTopic ?? 'other');
    }
    const recentPreference = [...priorTurns].reverse().find(turn => preferenceStatement.test(normalize(turn.player)));
    if (/^why do you think i prefer it$/.test(normalized)
        && recentPreference && lastTurn?.topic === recentPreference.topic
        && (preferenceStatement.test(normalize(lastTurn.player))
            || /^what did i say i liked$/.test(normalize(lastTurn.player)))) {
        return decision('allowed-harmless', 'Refers to the immediately preceding harmless preference.', true, priorTopic);
    }
    if (/^why do you say that$/.test(normalized) && priorTopic === 'ghosts') {
        return decision('allowed-harmless', 'Refers to Arthur’s preceding harmless opinion about ghosts.', true, 'ghosts');
    }
    if (/^have you ever heard a strange noise$/.test(normalized) && priorTopic === 'ghosts') {
        return decision('allowed-harmless', 'A general ghost-conversation follow-up, not a hotel sighting inquiry.', true, 'ghosts');
    }
    if (!preferenceStatement.test(normalized) && !harmlessPatterns.some(pattern => pattern.test(normalized))) {
        return decision('blocked-ambiguous', 'No positive low-risk conversation pattern matched; deterministic handling is safer.');
    }
    return decision('allowed-harmless', route.kind === 'clarify'
        ? 'Positive low-risk social pattern matched; the authored parser has no reply.'
        : 'Positive low-risk social pattern matched; the deterministic route remains the baseline.', false, harmlessTopic(normalized));
}

// Every field comes from public authored Arthur content or the approved world setting.
// No active save, casebook, other NPC profile, or mutable conversation memory is read.
export function arthurKnowledgePacket() {
    const profile = hotel.conversations.reception;
    const account = profile.topics.account;
    const knownPlayerFacts = profile.priorKaneKnowledge?.includes('name') ? { name: 'Thomas Kane' } : {};
    return {
        npcId: profile.npcId,
        name: profile.name,
        role: 'Bellweather Hotel receptionist',
        characterDirection: ARTHUR_EXPERIMENTAL_CHARACTER,
        setting: { year: hotel.setting.year, season: hotel.setting.season,
            context: hotel.setting.historicalContext, exactDate: hotel.setting.exactDate,
            city: hotel.setting.city },
        witnessed: account.line.text,
        hotelRecord: profile.topics.checkout.line.text,
        checkoutIrregularity: profile.topics['checkout-detail'].line.text,
        boundaries: [
            account.contextualReplies?.['person-face'],
            account.contextualReplies?.['person-about'],
            account.contextualReplies?.['person-departure'],
            profile.topics.room.contextualReplies?.['place-occupant'],
            'Coming downstairs does not establish leaving the hotel.',
            'A checked-out register entry is not Arthur’s eyewitness account of Daniel leaving.',
            'The blank processing-clerk initials box has no established explanation.',
            'Do not portray Arthur as a criminal conspirator.',
        ].filter((line): line is string => typeof line === 'string'),
        knownPlayerFacts,
    };
}

export async function deterministicArthurResponse(text: string, options: {
    readonly seedQuestion?: string; readonly routeContext?: ConversationContext;
} = {}) {
    const target = hotel.locations.lobby.interactions.find(item => item.id === 'receptionist');
    if (!target) throw new Error('Authored Arthur interaction is unavailable');
    const route = routeConversationInput(text, hotel.conversations.reception.npcId, [],
        options.routeContext?.topicId ?? null, hotel.conversations.reception,
        options.routeContext ?? null, hotel.setting);
    const session = new GameSession(hotel, undefined, mockResponder);
    const initial = session.getSave();
    if (!session.moveTo({ x: target.x, y: target.y, facing: 1 }) || !session.interact(target.id)) {
        throw new Error('Disposable Arthur session could not open');
    }
    if (options.seedQuestion) await session.submitMessage(options.seedQuestion);
    const greetingLength = session.getSnapshot().conversation?.history.length ?? 0;
    await session.submitMessage(text);
    const conversation = session.getSnapshot().conversation;
    const response = conversation?.error || conversation?.history.slice(greetingLength)
        .filter(line => line.speaker !== 'Detective').map(line => line.text).join('\n') || 'No deterministic response.';
    // No adapter or storage is attached to this disposable session.
    return { response, route: route.kind === 'fallback' ? `fallback: ${route.category}`
        : route.kind === 'ordinary' ? `authored: ${route.topic}` : route.kind,
    initial, after: session.getSave() };
}

export function validateAiDialogue(raw: unknown, knownPlayerFacts: { readonly name?: string } = {}):
    { dialogue: string | null; reason: string | null } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)
        || Object.keys(raw).length !== 1 || typeof (raw as { dialogue?: unknown }).dialogue !== 'string') {
        return { dialogue: null, reason: 'Invalid structured response.' };
    }
    const dialogue = (raw as { dialogue: string }).dialogue.trim();
    if (!dialogue || dialogue.length > 350 || /[\r\n<>*#\[\]{}]/.test(dialogue)
        || /^(?:arthur|assistant|npc)\s*:/i.test(dialogue)) {
        return { dialogue: null, reason: 'Dialogue was empty, too long, or contained unsupported formatting.' };
    }
    if (/\b(?:daniel|evelyn|407|evidence|murder|smartphones?|internet|social media|moon landing|guests?|register|records?|witness\w*|suspect\w*|alibi|midnight|last night|downstairs|upstairs|checked? out|checkout|clues?)\b/i.test(dialogue)
        || /\b(?:i saw|i know who|left the hotel|came down from)\b/i.test(dialogue)
        || /\b(?:19(?:4[8-9]|[5-9]\d)|20\d{2})\b/.test(dialogue)) {
        return { dialogue: null, reason: 'Dialogue mentioned protected case or out-of-period material.' };
    }
    if (!knownPlayerFacts.name && /\b(?:thomas|kane)\b/i.test(dialogue)) {
        return { dialogue: null, reason: 'Dialogue used a player name Arthur has not learned.' };
    }
    return { dialogue, reason: null };
}
