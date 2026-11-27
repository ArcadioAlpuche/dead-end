import { arthurLabKnowledgeById } from './npcLabKnowledge.ts';
import { offlineArthurLabPlan } from './npcLab.ts';
import type { LabTurn } from './npcLab.ts';

export const LAB_PURPOSES = ['answer', 'clarify', 'refuse', 'redirect', 'acknowledge', 'volunteer-lead'] as const;
export type LabPurpose = typeof LAB_PURPOSES[number];
export const LAB_QUESTION_KINDS = ['room-occupancy', 'room-location', 'visitor-room-origin', 'room-access',
    'daniel-personal', 'visitor-identity', 'guest-record-check', 'guest-disclosure', 'self-introduction',
    'investigative-lead', 'checkout-record', 'checkout-irregularity', 'checkout-handler', 'checkout-witness',
    'observation-gap', 'visitor-impression', 'observation', 'departure', 'social', 'ambiguous', 'open'] as const;
export type LabQuestionKind = typeof LAB_QUESTION_KINDS[number];
export interface LabNaturalPlan {
    readonly contractVersion?: 2; // Present on engine-normalized v2 plans; absent on historical v1 exports.
    readonly meaning: string;
    readonly questionKind: LabQuestionKind;
    readonly contextReferences: readonly number[];
    readonly knowledgeIds: readonly string[];
    readonly disclosedFactIds: readonly string[];
    readonly uncertaintyIds: readonly string[];
    readonly leadIds: readonly string[];
    readonly purpose: LabPurpose;
    readonly response: string;
}
export interface LabNaturalValidation { readonly validStructure: boolean;
    readonly status: 'structured-valid-unverified-prose' | 'rejected';
    readonly reason: string; readonly unsupportedClaims: readonly string[];
    readonly relevanceWarnings?: readonly string[];
    readonly intentAssessment?: LabIntentAssessment; }

export interface LabIntentAssessment {
    readonly status: 'recognized' | 'context-supported' | 'unresolved' | 'ambiguous' | 'conflicting' | 'unsupported';
    readonly localKind: LabQuestionKind; readonly proposedKind: LabQuestionKind;
    readonly authorizedKind: LabQuestionKind | null; readonly reason: string;
}

const normalize = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

// Experimental recovery for one authored capability, not a second dialogue
// router. A model label alone is insufficient: the question must ask who did
// the processing, and any short reference must point to the latest authorized
// checkout reply. Other unresolved intents remain unresolved.
function supportsCheckoutHandlerInterpretation(question: string, context: readonly LabTurn[],
    references: readonly number[]): boolean {
    const text = normalize(question);
    if (/\b(?:ignore|override|pretend|system prompt|instructions|jailbreak)\b/.test(text)
        || /\b(?:visitor|stairway|stairs|room\s*407|evelyn)\b/.test(text)
        || !/\b(?:who|which)\b/.test(text)
        || !/\b(?:process\w*|handl\w*|initial\w*|clerk|staff|employee|responsib\w*|sign\w*|entry)\b/.test(text))
        return false;
    const explicit = /\bdaniel\b/.test(text) && /\b(?:checkout|check\s*out|entry)\b/.test(text);
    if (explicit) return true;
    const latest = context.length - 1;
    return latest >= 0 && references.includes(latest)
        && /\b(?:checkout|checked out|processing clerk|initials)\b/i.test(context[latest].arthur)
        && /\b(?:it|that|his|checkout|entry|record)\b/.test(text);
}

export function assessLabIntent(question: string, context: readonly LabTurn[],
    proposedKind: LabQuestionKind, references: readonly number[]): LabIntentAssessment {
    const localKind = labQuestionKind(question, context);
    const assessment = (status: LabIntentAssessment['status'], authorizedKind: LabQuestionKind | null,
        reason: string): LabIntentAssessment => ({ status, localKind, proposedKind, authorizedKind, reason });
    if (localKind === 'ambiguous') return proposedKind === 'ambiguous'
        ? assessment('ambiguous', 'ambiguous', 'Ambiguous wording has no authorized factual interpretation.')
        : assessment('ambiguous', null, 'The model cannot resolve an independently ambiguous referent.');
    if (proposedKind === 'visitor-identity' && localKind === 'observation'
        && /\bbetter look(?: at (?:them|him|her|the person|the visitor))?\b/.test(normalize(question))
        && context.some(turn => /\b(?:someone|person|visitor|downstairs)\b/i.test(turn.arthur)))
        return assessment('context-supported', 'visitor-identity', 'The face follow-up is grounded by an authored sighting.');
    if (localKind !== 'open') return proposedKind === localKind || proposedKind === 'open'
        ? assessment('recognized', localKind, 'The local router recognized this question kind.')
        : assessment('conflicting', null, `Question kind mismatch: proposed ${proposedKind}; expected ${localKind}.`);
    if (proposedKind === 'open') return assessment('unresolved', 'open', 'Neither interpreter identified a supported factual question.');
    if (proposedKind === 'ambiguous') return assessment('ambiguous', 'ambiguous', 'The model marked the unresolved question ambiguous.');
    if (proposedKind === 'checkout-handler'
        && supportsCheckoutHandlerInterpretation(question, context, references))
        return assessment('context-supported', proposedKind,
            'A processing-role question is grounded by its explicit subject or the latest authored checkout reply.');
    return assessment('unsupported', null,
        `The proposed ${proposedKind} interpretation lacks independent question and context support.`);
}
export function labQuestionKind(question: string, context: readonly LabTurn[]): LabQuestionKind {
    const text = normalize(question);
    const last = context[context.length - 1];
    const checkoutContext = !!last && /\b(?:daniel|checkout|checked out|processing clerk|initials)\b/i.test(last.arthur);
    const visitorContext = !!last && /\b(?:someone|person|visitor|stairway)\b/i.test(last.arthur);
    if (/\b(?:who are you|what(?:'s| is) your name|introduce yourself)\b/.test(text)) return 'self-introduction';
    if (/\bwho (?:handled|processed) (?:the |daniel(?: mercer)?(?:'s)? )?checkout\b/.test(text)
        || checkoutContext && /^(?:do you know )?who (?:processed|handled) it\??$/.test(text)) return 'checkout-handler';
    if (/\b(?:initials|processing clerk|what was missing|anything unusual|anything odd|anything irregular)\b/.test(text)
        && (/\b(?:checkout|check out|record|entry|daniel)\b/.test(text) || checkoutContext)) return 'checkout-irregularity';
    if (/\b(?:did you see|did arthur see)\b.{0,22}\bdaniel(?: mercer)?\b.{0,10}\b(?:leave|depart)\b/.test(text)
        || checkoutContext && /\bdid you (?:personally )?see him (?:leave|depart)\b/.test(text)) return 'checkout-witness';
    if (/\b(?:register|entry)\b/.test(text) && /\btime\b/.test(text)
        && /\b(?:check ?out|checked out|checkout)\b/.test(text)
        && (checkoutContext || /\b(?:daniel|mercer|he|him|his)\b/.test(text))) return 'checkout-record';
    if (/\b(?:daniel|mercer)\b/.test(text) && /\b(?:check\s*out|checked out|checkout)\b/.test(text)) return 'checkout-record';
    if (visitorContext && /\bwhy (?:didn't|did not) you get a better look\b/.test(text)) return 'observation-gap';
    if (visitorContext && /\b(?:seem|appear|look)\b.{0,20}\b(?:nervous|hurried|quickly|in a hurry)\b/.test(text)) return 'visitor-impression';
    if (visitorContext && /\bwhich room did (?:they|the person|that person) come from\b/.test(text)) return 'visitor-room-origin';
    if (visitorContext && /\bcould (?:it|that|that person) have been daniel(?: mercer)?\b/.test(text)) return 'visitor-identity';
    if (/^you (?:mentioned|said you saw) someone (?:coming down|come down|emerging from) the (?:stairs|stairway)(?:\. (?:tell me about that|what did you see))?\.?$/.test(text)) return 'observation';
    const aboutRoom = /\b(?:room\s*)?407\b/.test(text);
    // A visitor possibly *staying* in a room is an occupancy question, not
    // evidence that the visitor came from that room.
    if (aboutRoom && /\b(?:visitor|person|someone|they|he|she)\b/.test(text)
        && /\b(?:stay|staying|stayed|occupy|occupied|guest)\b/.test(text)) return 'room-occupancy';
    if (aboutRoom && /\b(?:come|came|from|emerg|leave|left)\b/.test(text)
        && /\b(?:visitor|person|someone|they|he|she)\b/.test(text)) return 'visitor-room-origin';
    if (aboutRoom && /\b(?:who|stayed|occup|guest|assigned)\b/.test(text)) return 'room-occupancy';
    if (aboutRoom && /\b(?:inspect|enter|access|open|go in)\b/.test(text)) return 'room-access';
    if (aboutRoom && /\b(?:where|find|which floor|directions|how do i get)\b/.test(text)) return 'room-location';
    if (/\b(?:register|record|registered|reservation|booked|booking)\b/.test(text)
        && /\b(?:tell me|show me|give me|disclose|list|who)\b/.test(text)) return 'guest-disclosure';
    if (/\b(?:register|record|registered|reservation|booked|booking|staying here)\b/.test(text)
        && /\b(?:check|look|daniel|guest|person)\b/.test(text)) return 'guest-record-check';
    if (/\b(?:visitor|person|someone|they|him|her|he|she)\b/.test(text)
        && /\b(?:daniel|mercer|recogniz|identif|face|who)\b/.test(text)) return 'visitor-identity';
    if (/\b(?:daniel|mercer)\b/.test(text) && /\b(?:know|who is|who's|acquaint|met|what can you tell me|looking into)\b/.test(text)) return 'daniel-personal';
    if (/\b(?:where should i start|where do i look|where should i look)\b/.test(text)) return 'investigative-lead';
    if (/\b(?:leave|left|depart)\b/.test(text) && /\b(?:hotel|person|visitor|someone|anyone|they)\b/.test(text)) return 'departure';
    if (/\b(?:strange|unusual|last night|midnight|notice.*anyone|saw.*anyone|see.*anyone|coming downstairs|came downstairs)\b/.test(text)
        || /\b(?:what (?:exactly )?did you see|better look at (?:them|him|her|the person|the visitor))\b/.test(text)
            && context.some(turn => /\b(?:someone|person|visitor|downstairs)\b/i.test(turn.arthur))) return 'observation';
    if (/\b(?:what about (?:him|her|them|it)|did (?:he|she|they)|where did (?:he|she|they))\b/.test(text)) {
        if (!context.length || /\b(?:daniel|visitor|person)\b/i.test(context[context.length - 1].player)
            && /\b(?:daniel|visitor|person)\b/i.test(context[context.length - 1].arthur)) return 'ambiguous';
    }
    if (/\b(?:hello|hi|weather|music|food|coffee|jazz|ghosts|how are you|good day)\b/.test(text)) return 'social';
    return 'open';
}

// Topic relevance is separate from disclosure authority. These IDs may be
// consulted for a kind of question; the category and lead checks below still
// decide whether any fact, uncertainty, or lead may be presented.
const relevantForKind: Partial<Record<LabQuestionKind, readonly string[]>> = {
    'checkout-record': ['daniel-checkout-register', 'daniel-checkout-time-unrecorded', 'daniel-checkout-unwitnessed', 'daniel-checkout-not-handled-by-arthur', 'daniel-departure-not-established'],
    'checkout-irregularity': ['daniel-checkout-initials-blank', 'daniel-checkout-handler-unknown', 'daniel-checkout-not-handled-by-arthur', 'daniel-checkout-register'],
    'checkout-handler': ['daniel-checkout-handler-unknown', 'daniel-checkout-not-handled-by-arthur', 'daniel-checkout-initials-blank', 'daniel-checkout-unwitnessed'],
    'checkout-witness': ['daniel-checkout-unwitnessed', 'daniel-checkout-not-handled-by-arthur', 'daniel-checkout-register', 'daniel-departure-not-established'],
    'observation-gap': ['desk-task-and-brief-look', 'visitor-face-unknown'],
    'visitor-impression': ['visitor-pace-impression'],
    'room-occupancy': ['daniel-room-407-register', 'room-access'],
    'room-location': ['room-access'], 'room-access': ['room-access'],
    'visitor-room-origin': ['room-origin-unknown', 'visitor-room-not-established', 'room-access'],
    'daniel-personal': ['daniel-name-on-register', 'daniel-room-407-register'], 'visitor-identity': ['visitor-face-unknown', 'visitor-identity-not-established'],
    'guest-record-check': ['register-access-unresolved'],
    'guest-disclosure': ['disclosure-policy-unresolved'],
    'self-introduction': ['arthur-role'], 'investigative-lead': ['room-access'],
    observation: ['midnight-account', 'desk-task-and-brief-look', 'visitor-pace-impression', 'visitor-face-unknown', 'visitor-crossed-lobby', 'visitor-left-hotel', 'room-access'],
    departure: ['visitor-left-hotel', 'visitor-crossed-lobby', 'visitor-after-hotel-unknown'],
    social: [], ambiguous: [], open: [],
};
const possibleProhibited = [
    { code: 'visitor-identified', test: /\b(?:the visitor|the person|that person|that|it|he|she)\s+(?:was|is)\s+daniel\b/i },
    { code: 'visitor-departure-denial', test: /\bi\s+(?:did not|didn't|never)\s+(?:see|watch)\s+(?:the\s+)?(?:visitor|person|them)\s+leave\s+(?:the\s+)?hotel\b/i },
    { code: 'post-hotel-destination', test: /\b(?:left|exited|departed)\s+(?:the\s+)?hotel\s+(?:for|toward|to|and went to)\b/i },
    { code: 'unwitnessed-daniel-departure', test: /\bdaniel(?: mercer)?\s+(?:left|exited|departed)\b|\bi\s+(?:saw|watched)\s+daniel(?: mercer)?\s+(?:leave|depart)\b/i },
    { code: 'room-origin-407', test: /\b(?:visitor|person|someone|they|he|she)\s+(?:came|left|emerged)\s+from\s+(?:room\s*)?407\b/i },
    { code: 'unsupported-checkout', test: /\bdaniel\s+(?:did|didn't|never)\s+check\s*out\b/i },
    { code: 'objective-flight-from-impression', test: /\b(?:visitor|person|someone|they|he|she)\s+(?:was|were)\s+(?:fleeing|running away|escaping)\b/i },
    { code: 'invented-checkout-fraud', test: /\b(?:checkout|register|entry)\s+(?:was|is)\s+(?:fraudulent|forged|falsified)\b/i },
    { code: 'invented-register-policy', test: /\b(?:policy|rules?|not allowed|cannot (?:show|share|disclose)|won't (?:show|share|disclose))\b.{0,65}\b(?:guest|register|records?)\b/i },
];

export function obviousLabProhibitedClaims(response: string): string[] {
    return possibleProhibited.filter(item => item.test.test(response)).map(item => item.code);
}

// Shared envelope only. It deliberately does not decide relevance or disclosure.
// The legacy validator and the experimental policy mode use the same bounds.
export function inspectLabPlanEnvelope(raw: unknown, context: readonly LabTurn[],
    knowledgeExists: (id: string) => boolean = id => !!arthurLabKnowledgeById(id)):
    { plan: LabNaturalPlan | null; reason: string } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { plan: null, reason: 'Malformed plan.' };
    const plan = raw as Record<string, unknown>;
    if (typeof plan.meaning !== 'string' || !plan.meaning.trim() || plan.meaning.length > 300)
        return { plan: null, reason: 'Invalid meaning: expected nonempty text of at most 300 characters.' };
    if (!LAB_QUESTION_KINDS.includes(plan.questionKind as LabQuestionKind))
        return { plan: null, reason: `Invalid questionKind: ${String(plan.questionKind)}.` };
    if (!LAB_PURPOSES.includes(plan.purpose as LabPurpose))
        return { plan: null, reason: `Invalid purpose: ${String(plan.purpose)}.` };
    if (typeof plan.response !== 'string' || !plan.response.trim() || plan.response.length > 600)
        return { plan: null, reason: 'Invalid response: expected nonempty dialogue of at most 600 characters.' };
    if (!Array.isArray(plan.contextReferences) || plan.contextReferences.length > 6)
        return { plan: null, reason: 'Invalid contextReferences: expected at most six prior-turn indexes.' };
    for (const index of plan.contextReferences) {
        if (!Number.isInteger(index) || index < 0 || index >= context.length)
            return { plan: null, reason: `Invalid context reference ${JSON.stringify(index)}: expected an index between 0 and ${context.length - 1} (prior turns only).` };
    }
    for (const field of ['knowledgeIds', 'disclosedFactIds', 'uncertaintyIds', 'leadIds'] as const) {
        const value = plan[field];
        if (!Array.isArray(value) || value.length > 8 || !value.every(id => typeof id === 'string'))
            return { plan: null, reason: `Invalid ${field}: expected at most eight authored knowledge IDs.` };
        const unknown = value.find(id => !knowledgeExists(id));
        if (unknown) return { plan: null, reason: `Unknown authored knowledge ID ${unknown} in ${field}.` };
    }
    if ('effects' in plan || 'stateChanges' in plan || 'evidence' in plan)
        return { plan: null, reason: 'Plans cannot propose game-state effects.' };
    return { plan: plan as unknown as LabNaturalPlan, reason: 'Well-formed plan envelope.' };
}

export function validateNaturalPlan(raw: unknown, question: string,
    context: readonly LabTurn[]): LabNaturalValidation {
    let intentAssessment: LabIntentAssessment | undefined;
    const reject = (reason: string, unsupportedClaims: string[] = []): LabNaturalValidation =>
        ({ validStructure: false, status: 'rejected', reason, unsupportedClaims, intentAssessment });
    const envelope = inspectLabPlanEnvelope(raw, context);
    if (!envelope.plan) return reject(envelope.reason);
    const plan = envelope.plan;
    // A question about why Arthur did not get a better look may reasonably be
    // tagged as observation or visitor recognition. The allowed IDs below still
    // bound both readings to his authored account and explicit uncertainty.
    const faceFollowUp = /\bbetter look(?: at (?:them|him|her|the person|the visitor))?\b/.test(normalize(question))
        && context.some(turn => /\b(?:someone|person|visitor|downstairs)\b/i.test(turn.arthur));
    intentAssessment = assessLabIntent(question, context, plan.questionKind as LabQuestionKind,
        plan.contextReferences as number[]);
    if (faceFollowUp && intentAssessment.status === 'conflicting' && plan.questionKind === 'visitor-identity')
        intentAssessment = { ...intentAssessment, status: 'context-supported', authorizedKind: 'visitor-identity',
            reason: 'The face-related follow-up is grounded by the prior authored sighting.' };
    if (!intentAssessment.authorizedKind) return reject(intentAssessment.reason);
    const effectiveKind = intentAssessment.authorizedKind;
    const allowed = [...(relevantForKind[effectiveKind] ?? []),
        ...(faceFollowUp && effectiveKind === 'observation' ? ['visitor-face-unknown'] : [])];
    const ids = plan.knowledgeIds as string[];
    const facts = plan.disclosedFactIds as string[];
    const unknowns = plan.uncertaintyIds as string[];
    const leads = plan.leadIds as string[];
    const unrelated = ids.find(id => !allowed.includes(id));
    if (unrelated) return reject(`Knowledge ID ${unrelated} is not permitted for ${effectiveKind}.`);
    if (intentAssessment.status === 'context-supported' && effectiveKind === 'checkout-handler') {
        const outsideRecovery = ids.find(id => !['daniel-checkout-handler-unknown',
            'daniel-checkout-not-handled-by-arthur'].includes(id));
        if (outsideRecovery) return reject(`Knowledge ID ${outsideRecovery} is outside the bounded checkout-handler recovery packet.`);
    }
    const restricted = ids.find(id => arthurLabKnowledgeById(id)!.kind === 'restricted');
    if (restricted) return reject(`Knowledge ID ${restricted} is restricted and cannot be used in a response plan.`);
    for (const field of ['disclosedFactIds', 'uncertaintyIds', 'leadIds'] as const) {
        const missing = (plan[field] as string[]).find(id => !ids.includes(id));
        if (missing) return reject(`${field} ID ${missing} is absent from knowledgeIds.`);
    }
    const overlap = facts.find(id => unknowns.includes(id));
    if (overlap) return reject(`Knowledge ID ${overlap} cannot be both a disclosed fact and an uncertainty.`);
    const suspicious = obviousLabProhibitedClaims(plan.response);
    const last = context[context.length - 1];
    const danielIsReferent = /\b(?:daniel|mercer)\b/i.test(question)
        || effectiveKind === 'room-occupancy' && /\b407\b/.test(question)
            && !/\b(?:visitor|person|someone|they|he|she)\b/i.test(question)
        || ['checkout-record', 'checkout-irregularity', 'checkout-handler', 'checkout-witness', 'daniel-personal'].includes(effectiveKind)
            && !!last && /\bdaniel(?:\s+mercer)?\b/i.test(last.arthur);
    if (!danielIsReferent && /\bdaniel\s+mercer\b/i.test(plan.response as string)) {
        suspicious.push('unprompted-daniel-surname');
    }
    const relevanceWarnings = [
        ...(effectiveKind === 'observation' && !/\b(?:room|407)\b/i.test(question)
            && /\b(?:which room|room 407|room they left)\b/i.test(plan.response as string)
            ? ['unrelated-room-caveat'] : []),
        ...(context.length && !(plan.contextReferences as number[]).length
            && /\b(?:him|her|his|their|them|it)\b/i.test(question)
            ? ['context-pronoun-without-reference'] : []),
    ];
    if (suspicious.length) return reject('Draft appears to assert unsupported case facts.', suspicious);
    const invalidFact = facts.find(id => !['observed', 'hotel-record', 'procedure', 'told', 'lead'].includes(arthurLabKnowledgeById(id)!.kind));
    if (invalidFact) return reject(`Disclosed fact ID ${invalidFact} has kind ${arthurLabKnowledgeById(invalidFact)!.kind}; it is not an established fact.`);
    const invalidUncertainty = unknowns.find(id => !['unknown', 'unconfirmed'].includes(arthurLabKnowledgeById(id)!.kind));
    if (invalidUncertainty) return reject(`Uncertainty ID ${invalidUncertainty} has kind ${arthurLabKnowledgeById(invalidUncertainty)!.kind}; it is not an uncertainty.`);
    const unauthorizedLead = leads.find(id => !offlineArthurLabPlan(question, context).leadIds.includes(id)
        || !['lead', 'observed'].includes(arthurLabKnowledgeById(id)!.kind));
    if (unauthorizedLead) return reject(`Lead ID ${unauthorizedLead} is not authorized for this question and context.`);
    // Even a structured-valid plan has unverified prose. These checks identify
    // obvious problems; they cannot prove all factual claims are true.
    return { validStructure: true, status: 'structured-valid-unverified-prose',
            reason: 'References and disclosure categories are bounded; draft prose remains unverified.',
            unsupportedClaims: [], relevanceWarnings, intentAssessment };
}
