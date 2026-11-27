import { hotel } from '../content/hotel.ts';
import { arthurRoomOriginCorrection } from '../content/npcs.ts';
import { routeConversationInput } from '../core/conversationBoundary.ts';

export type InvestigationRouteId = 'account:default' | 'account:person-sighting'
    | 'account:person-face' | 'account:person-about-context'
    | 'account:where-seen-person-went' | 'account:checkout-sure' | 'account:sighting-where'
    | 'account:person-clothing' | 'account:person-identity' | 'account:event-next'
    | 'account:sighting-when' | 'room:default' | 'room:place-occupant'
    | 'checkout:default' | 'checkout:checkout-witness' | 'checkout:checkout-sure' | 'checkout:checkout-handler'
    | 'checkout-detail:default' | 'checkout-detail:checkout-handler';

export const INVESTIGATION_PROMPTS = [
    'What did you see last night?', 'Have you seen Daniel Mercer?', 'Did Daniel check out?',
    'Who stayed in Room 407?', 'What can you tell me about Room 407?',
    'Did you see his face?', 'Did Daniel leave the hotel?',
] as const;

export interface InvestigationDisclosurePacket {
    readonly npcId: 'receptionist';
    readonly routeId: InvestigationRouteId;
    readonly responseId: string;
    readonly playerQuestion: string;
    readonly authorizedText: string;
    readonly requiredQualifications: readonly string[];
    readonly prohibitedAssertions: readonly string[];
    readonly authoredFallback: string;
    readonly presentationInstructions: string;
    readonly preauthorizedPhrasings: readonly string[];
}

// The exact authored text is checked against the currently selected deterministic
// response. Experimental phrasing can never authorize a new fact or stale route.
const routePolicy: Record<InvestigationRouteId, {
    readonly required: readonly string[];
    readonly prohibited: readonly string[];
    readonly variation?: string;
    readonly attributionCorrection?: string;
    readonly outcome?: 'qualify';
}> = {
    'account:default': {
        required: ['Around midnight Arthur briefly saw an unidentified person emerge from the stairway carrying a coat.',
            'The person seemed to move quickly; this is Arthur’s impression, not proof of flight.',
            'Arthur saw the person cross the lobby and leave the hotel, but not where they went afterward.',
            'Room 407 is vacant and available to inspect; Arthur cannot connect the visitor to it.'],
        prohibited: ['Do not identify the person.', 'Do not connect the visitor to Room 407.',
            'Do not add another witness, motive, or destination after the hotel.'],
    },
    'account:person-sighting': {
        required: ['Arthur saw someone come downstairs around midnight.', 'He did not see a face.',
            'He cannot say that person was Daniel Mercer.'],
        prohibited: ['Do not identify the person as Daniel.',
            'Do not add a room, witness, or destination after the hotel.'],
    },
    'account:person-face': {
        required: ['Arthur did not see the unidentified person’s face.'],
        prohibited: ['Do not identify the person.', 'Do not add a description or another sighting.'],
    },
    'account:person-about-context': {
        outcome: 'qualify',
        required: ['Arthur saw someone come downstairs carrying a coat and leave the hotel.',
            'He only looked up briefly and did not see a face.'],
        prohibited: ['Do not identify the person.', 'Do not add a destination after the hotel.'],
    },
    'account:where-seen-person-went': {
        outcome: 'qualify',
        required: ['Arthur saw the person leave the hotel but not where they went afterward.',
            'He did not see a face or which room they left.'],
        prohibited: ['Do not identify the person or invent a destination after the hotel.'],
    },
    'account:checkout-sure': {
        outcome: 'qualify',
        required: ['The register marks Daniel checked out.', 'Arthur did not process or witness his departure.'],
        prohibited: ['Do not claim Arthur saw Daniel leave.', 'Do not infer a reason for the blank initials.'],
    },
    'account:sighting-where': {
        outcome: 'qualify',
        required: ['Arthur saw the person coming down from upstairs.', 'He could not tell which room they left.'],
        prohibited: ['Do not name a room of origin or assert an occupant.'],
        attributionCorrection: arthurRoomOriginCorrection,
    },
    'account:person-clothing': {
        outcome: 'qualify',
        required: ['The person carried a coat.', 'Arthur could not tell what they wore.'],
        prohibited: ['Do not add clothing, appearance, or an identity.'],
    },
    'account:person-identity': {
        outcome: 'qualify',
        required: ['Arthur did not see a face and cannot identify the person.'],
        prohibited: ['Do not identify or rule out Daniel Mercer.'],
    },
    'account:event-next': {
        outcome: 'qualify',
        required: ['Arthur saw the person leave the hotel but not where they went afterward.'],
        prohibited: ['Do not say they stayed at the hotel or invent a destination afterward.'],
    },
    'account:sighting-when': {
        outcome: 'qualify',
        required: ['Arthur estimates around midnight, with uncertainty.'],
        prohibited: ['Do not claim an exact time or stronger certainty.'],
    },
    'room:default': {
        required: ['Room 407 is vacant and unlocked for inspection.', 'It is on the fourth floor, three flights up.',
            'Arthur asks that everything be left where found.'],
        prohibited: ['Do not invent contents or connect the midnight visitor to this room.'],
    },
    'room:place-occupant': {
        required: ['The hotel register lists Daniel Mercer in Room 407.',
            'The room is vacant and open for inspection.'],
        prohibited: ['Do not identify the midnight visitor or infer their room of origin.'],
    },
    'checkout:default': {
        outcome: 'qualify',
        required: ['The register marks Daniel Mercer checked out.', 'Arthur did not process it or see him leave.'],
        prohibited: ['Do not claim Arthur witnessed a departure.', 'Do not infer fraud or a cause for the entry.'],
    },
    'checkout:checkout-witness': {
        outcome: 'qualify',
        required: ['Arthur did not see Daniel leave.', 'The register marks him checked out.'],
        prohibited: ['Do not claim Arthur witnessed a departure.', 'Do not infer fraud.'],
    },
    'checkout:checkout-sure': {
        outcome: 'qualify',
        required: ['Arthur is certain of the register entry, not a witnessed departure.'],
        prohibited: ['Do not claim Arthur saw Daniel leave.'],
    },
    'checkout:checkout-handler': {
        outcome: 'qualify',
        required: ['Arthur did not handle the checkout and does not know who did.'],
        prohibited: ['Do not name or suggest a processing clerk.'],
    },
    'checkout-detail:default': {
        outcome: 'qualify',
        required: ['The processing clerk initials box is blank.', 'Arthur does not know why.',
            'The omission alone does not prove wrongdoing.'],
        prohibited: ['Do not name the processing clerk.', 'Do not infer fraud, motive, or a culprit.'],
    },
    'checkout-detail:checkout-handler': {
        outcome: 'qualify',
        required: ['Arthur did not handle checkout and does not know who did.'],
        prohibited: ['Do not name or suggest a processing clerk.'],
    },
};

export function authoredRouteOutcome(packet: InvestigationDisclosurePacket): 'answer' | 'qualify' {
    return routePolicy[packet.routeId].outcome ?? 'answer';
}

// Arthur-specific authored presentation for correcting an attribution to his
// own words. The original route and all its prohibited assertions still apply.
export function authorizedAttributionCorrection(packet: InvestigationDisclosurePacket):
    InvestigationDisclosurePacket | null {
    const correction = routePolicy[packet.routeId].attributionCorrection;
    if (!correction || packet.npcId !== 'receptionist') return null;
    return { ...packet, responseId: `${packet.responseId}:attribution-correction`,
        authorizedText: correction, authoredFallback: correction,
        requiredQualifications: ['Arthur did not claim a room of origin.', 'He could not tell where the person came from.'],
        preauthorizedPhrasings: [correction] };
}

export function investigationDisclosurePacket(question: string, deterministicResponse: string,
    resolved?: { readonly topicId: 'account' | 'room' | 'checkout' | 'checkout-detail'; readonly intent: string }):
    InvestigationDisclosurePacket | null {
    const profile = hotel.conversations.reception;
    const route = resolved ? null : routeConversationInput(question, profile.npcId, [], null, profile, null, hotel.setting);
    if (!resolved && (route?.kind !== 'ordinary' || !['account', 'room', 'checkout', 'checkout-detail'].includes(route.topic))) return null;
    const topicId = resolved?.topicId ?? (route?.kind === 'ordinary' ? route.topic : null);
    if (topicId !== 'account' && topicId !== 'room' && topicId !== 'checkout' && topicId !== 'checkout-detail') return null;
    const intent = resolved?.intent ?? (route?.kind === 'ordinary' ? route.intent : undefined);
    const routeId = `${topicId}:${intent ?? 'default'}` as InvestigationRouteId;
    if (!Object.prototype.hasOwnProperty.call(routePolicy, routeId)) return null;
    const topic = profile.topics[topicId];
    const authorizedText = intent ? topic.contextualReplies?.[intent] : topic.line.text;
    if (!authorizedText || !deterministicResponse.includes(authorizedText)) return null;
    const policy = routePolicy[routeId];
    return {
        npcId: 'receptionist', routeId, responseId: `receptionist:${routeId}`,
        playerQuestion: question, authorizedText,
        requiredQualifications: policy.required, prohibitedAssertions: policy.prohibited,
        authoredFallback: deterministicResponse,
        presentationInstructions: 'Present only this response as Arthur Finch: professional, concise, cautiously precise. Preserve every qualification. Do not adopt facts asserted by the player.',
        preauthorizedPhrasings: [authorizedText, ...(policy.variation ? [policy.variation] : [])],
    };
}

// Only one matching outer pair is cosmetic. Internal punctuation, words, names,
// numbers and negations stay byte-for-byte significant.
export function normalizeCosmeticOuterQuotes(text: string): string {
    const trimmed = text.trim();
    if (trimmed.length < 2) return trimmed;
    if (trimmed.startsWith('“') && trimmed.endsWith('”')
        || trimmed.startsWith('"') && trimmed.endsWith('"')) {
        return trimmed.slice(1, -1).trim();
    }
    return trimmed;
}

export function validateInvestigationCandidate(raw: unknown, packet: InvestigationDisclosurePacket):
    { readonly dialogue: string | null; readonly candidate: string | null;
        readonly reason: string; readonly normalizationApplied: boolean } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)
        || Object.keys(raw).length !== 1 || typeof (raw as { dialogue?: unknown }).dialogue !== 'string') {
        return { dialogue: null, candidate: null, reason: 'Malformed dialogue-only response.', normalizationApplied: false };
    }
    const candidate = (raw as { dialogue: string }).dialogue;
    const trimmed = candidate.trim();
    if (!trimmed || trimmed.length > 450 || /[\r\n<>*#\[\]{}]/.test(trimmed)) {
        return { dialogue: null, candidate, reason: 'Empty, overlong, or formatted candidate.', normalizationApplied: false };
    }
    const comparable = normalizeCosmeticOuterQuotes(candidate);
    if (/\b(?:daniel (?:was|is|left|stayed)|person (?:was|is) daniel|i (?:saw|recognized|identified) daniel|checked out at|(?:daniel|he|she|they|someone|a guest|the guest) stayed in (?:room )?407|room 407 was occupied by|i (?:recognized|identified) (?:him|her|them)|i saw (?:his|her|their) face)\b/i.test(comparable)) {
        return { dialogue: null, candidate, reason: 'Candidate contains a recognizable prohibited identification, departure, or occupancy claim.', normalizationApplied: false };
    }
    const requiredWords: Record<InvestigationRouteId, readonly RegExp[]> = {
        'account:default': [/\bmidnight\b/i, /\bcoat\b/i, /\bstairway\b/i, /\bseemed\b.*\bquickly\b/i],
        'account:person-sighting': [/\bmidnight\b/i, /\bface\b/i, /\b(?:cannot|can't)\b.*\bdaniel\b/i],
        'account:person-face': [/\bdid not get a clear view\b.*\bface\b/i],
        'account:person-about-context': [/\bcoat\b/i, /\bonly looked up briefly\b/i],
        'account:where-seen-person-went': [/\b(?:did not|didn't)\b.*\bwhere\b.*\bwent\b/i,
            /\b(?:did not|didn't)\b.*\bface\b/i],
        'account:checkout-sure': [/\bregister\b.*\bdaniel\b.*\bchecked out\b/i, /\bdid not process\b/i],
        'account:sighting-where': [/\bstairway\b/i, /\bdid not see\b.*\broom\b/i],
        'account:person-clothing': [/\bcoat\b/i, /\b(?:could not|couldn't)\b.*\bwore\b/i],
        'account:person-identity': [/\bcould have been daniel\b/i, /\bdid not\b.*\bidentify\b/i],
        'account:event-next': [/\b(?:did not|didn't)\b.*\bwhere\b.*\bwent\b/i],
        'account:sighting-when': [/\bmidnight\b/i, /\bas far as i could tell\b/i],
        'room:default': [/\bvacant\b/i, /\bunlocked\b/i, /\bfourth floor\b/i, /\bthree flights\b/i],
        'room:place-occupant': [/\bregister\b.*\bdaniel mercer\b.*\broom 407\b/i,
            /\bvacant\b.*\bopen for inspection\b/i],
        'checkout:default': [/\bregister\b.*\bdaniel mercer\b.*\bchecked out\b/i, /\bdid not process\b/i, /\bsee him leave\b/i],
        'checkout:checkout-witness': [/\bdid not see daniel mercer leave\b/i, /\bregister\b.*\bchecked out\b/i],
        'checkout:checkout-sure': [/\bcertain\b.*\bregister\b/i, /\bnot\b.*\bsaw him leave\b/i],
        'checkout:checkout-handler': [/\bdid not handle the checkout\b/i, /\bdo not know who did\b/i],
        'checkout-detail:default': [/\binitials box\b.*\bblank\b/i, /\bdo not know why\b/i, /\bdoes not\b.*\bprove\b/i],
        'checkout-detail:checkout-handler': [/\bdid not handle the checkout\b/i, /\bdo not know who did\b/i],
    };
    if (!requiredWords[packet.routeId].every(pattern => pattern.test(comparable))) {
        return { dialogue: null, candidate, reason: 'Candidate omits a required qualification or authorized detail.', normalizationApplied: false };
    }
    // Arbitrary paraphrases cannot be reliably checked for omissions or additions.
    // Only entire, reviewed phrasings may become the final experimental reply.
    const matched = packet.preauthorizedPhrasings.find(phrase => normalizeCosmeticOuterQuotes(phrase) === comparable);
    if (!matched) {
        return { dialogue: null, candidate, reason: 'Unreviewed paraphrase: required qualifications and additional claims cannot be validated reliably.', normalizationApplied: false };
    }
    const normalizationApplied = candidate !== matched;
    return { dialogue: matched, candidate, normalizationApplied,
        reason: normalizationApplied ? 'Cosmetic outer quotes or whitespace normalized to an exact preauthorized phrasing.'
            : 'Exact preauthorized phrasing; all route qualifications preserved.' };
}
