import type { InvestigativePreviewContext, InvestigativeResolution } from './aiNpcInvestigativeContext.ts';
import { resolveInvestigativeTurn } from './aiNpcInvestigativeContext.ts';
import { authoredRouteOutcome, authorizedAttributionCorrection } from './aiNpcInvestigation.ts';
import type { OutcomeDecision, PremiseStatus } from './conversationOutcomes.ts';
import { resolveSemanticMismatch } from './semanticIntentResolution.ts';
import type { SemanticAlternative } from './semanticIntentResolution.ts';

// Closed, preview-only interpretation catalog. These are semantic candidates,
// never route IDs, response IDs, evidence, or authorization.
export const INTENT_CATALOG = [
    'account-observation', 'visitor-face', 'visitor-description', 'visitor-identity',
    'visitor-whereabouts', 'visitor-origin', 'visitor-departure', 'time-certainty',
    'room-occupancy', 'unsupported',
] as const;
export const INTENT_TEST_PROMPTS = [
    'Did you notice anybody last night?', 'Was anyone coming down the stairs?',
    'Did someone pass through the lobby around midnight?', 'Do you know who it was?',
    'Where did they go?', 'Did they come from Room 407?', 'Do you know which room they came from?',
    'Were they staying in Room 407?', 'Did they leave the hotel?', 'Did you see them leave?',
    'Did someone come through the lobby last night?', 'Did you actually see anyone leave the hotel?',
    'Was that Daniel Mercer?', "That was Daniel Mercer, wasn't it?",
    'You said the person came from Room 407.', 'So Daniel left the hotel afterward?',
] as const;
export type ProposedIntent = typeof INTENT_CATALOG[number];
export const SUBJECT_CATALOG = ['none', 'midnight-visitor', 'daniel-mercer', 'room-407'] as const;
export type ProposedSubject = typeof SUBJECT_CATALOG[number];
export const ASSERTION_CATALOG = ['none', 'identity', 'location', 'departure', 'occupancy', 'other'] as const;

export interface IntentProposal {
    readonly intent: ProposedIntent;
    readonly subject: ProposedSubject;
    readonly usesContext: boolean;
    readonly assertion: typeof ASSERTION_CATALOG[number];
    readonly ambiguous: boolean;
}

export function validateIntentProposal(raw: unknown): { readonly proposal: IntentProposal | null; readonly reason: string } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { proposal: null, reason: 'Proposal is not an object.' };
    const value = raw as Record<string, unknown>;
    if (Object.keys(value).sort().join(',') !== 'ambiguous,assertion,intent,subject,usesContext') {
        return { proposal: null, reason: 'Proposal fields are missing or unexpected.' };
    }
    if (!INTENT_CATALOG.includes(value.intent as ProposedIntent)
        || !SUBJECT_CATALOG.includes(value.subject as ProposedSubject)
        || !ASSERTION_CATALOG.includes(value.assertion as IntentProposal['assertion'])
        || typeof value.usesContext !== 'boolean' || typeof value.ambiguous !== 'boolean') {
        return { proposal: null, reason: 'Proposal contains an unknown catalog value or invalid flag.' };
    }
    return { proposal: value as unknown as IntentProposal, reason: 'Closed catalog and field types validated.' };
}

export function intentContextSnapshot(context: InvestigativePreviewContext | null) {
    return context ? {
        topic: context.coreContext.topicId,
        authorizedReferents: context.coreContext.replyReferents.map(item => ({ id: item.id, kind: item.kind })),
        lastAuthorizedRoute: context.lastRouteId,
        accountDisclosed: context.accountDisclosed,
        uncertainty: context.uncertainty,
        personPronounsAmbiguous: context.questionedPersonId === 'daniel-mercer'
            && context.coreContext.replyReferents.some(item => item.id === 'bellweather-midnight-visitor'),
    } : { topic: null, authorizedReferents: [], lastAuthorizedRoute: null,
        accountDisclosed: false, uncertainty: null, personPronounsAmbiguous: false };
}

const normalize = (question: string) => question.trim().toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ').replace(/[.!?]$/, '');
// Rejection diagnostics only. This relation can request human review, but it
// cannot select an authored response without the full compatibility grammar.
const plausibleOriginParaphrase = /\b(?:what|which) room\b.*\b(?:they|that person|the person)\b.*\b(?:came|come) from\b/;
const compatible: Readonly<Record<Exclude<ProposedIntent, 'unsupported'>, {
    readonly pattern: RegExp; readonly subject: ProposedSubject; readonly context: boolean;
    readonly probe: string; readonly routeId: string;
}>> = {
    'account-observation': {
        pattern: /^(?:did you (?:see|notice) (?:anyone|anybody|someone)(?: unusual)? last night|was anyone coming down (?:the )?stairs(?: last night| around midnight)?|did someone come down(?:stairs)? around midnight)$/,
        subject: 'none', context: false, probe: 'What did you see last night?', routeId: 'account:default',
    },
    'visitor-face': {
        pattern: /^(?:did you see (?:their|that person's) face|could you see (?:their|that person's) face)$/,
        subject: 'midnight-visitor', context: true, probe: 'Did you see their face?', routeId: 'account:person-face',
    },
    'visitor-description': {
        pattern: /^(?:can you describe (?:them|that person)|what did (?:they|that person) look like)$/,
        subject: 'midnight-visitor', context: true, probe: 'Can you describe them?', routeId: 'account:person-clothing',
    },
    'visitor-identity': {
        pattern: /^(?:do you know who (?:it|they|that person) was|was (?:that|it|that person) daniel mercer|could (?:it|that person) have been daniel mercer)$/,
        subject: 'midnight-visitor', context: true, probe: 'Who?', routeId: 'account:person-identity',
    },
    'visitor-whereabouts': {
        pattern: /^(?:where did (?:they|that person) go|did you see where (?:they|that person) went)$/,
        subject: 'midnight-visitor', context: true, probe: 'Do you know where they went?', routeId: 'account:where-seen-person-went',
    },
    'visitor-origin': {
        pattern: /^(?:which room did (?:they|that person) come from|do you know which room (?:they|that person) came from|did (?:they|that person) come from room 407)$/,
        subject: 'midnight-visitor', context: true, probe: 'Which room did they come from?', routeId: 'account:sighting-where',
    },
    'visitor-departure': {
        pattern: /^(?:did (?:they|that person) leave(?: the hotel)?)$/,
        subject: 'midnight-visitor', context: true, probe: 'Did that person leave the hotel?', routeId: 'account:event-next',
    },
    'time-certainty': {
        pattern: /^are you (?:certain|sure) (?:about|of) the time$/,
        subject: 'midnight-visitor', context: true, probe: 'Are you certain about the time?', routeId: 'account:sighting-when',
    },
    'room-occupancy': {
        pattern: /^who stayed in room 407$/,
        subject: 'room-407', context: false, probe: 'Who stayed in Room 407?', routeId: 'room:place-occupant',
    },
};

// Bounded grammatical relations, not exact example strings. A relation only
// admits an authored response after referent, policy, and engine checks below.
type LocalMove = 'identity-challenge' | 'identity-assertion' | 'speaker-attribution'
    | 'departure-conclusion' | 'witnessed-departure-claim';
function conversationalMove(text: string): LocalMove | null {
    if (/^(?:are|were) you (?:sure|certain)(?: that)? you (?:didn't|did not|couldn't|could not) (?:recognize|identify) (?:them|the person|that person|the visitor)$/.test(text)
        || /^you (?:really )?(?:didn't|did not|couldn't|could not) (?:recognize|identify) (?:them|the person|that person|the visitor)(?:,? (?:did you|right))?$/.test(text)
        || /^did you (?:recognize|identify) (?:their|that person's|the visitor's) face$/.test(text)) {
        return 'identity-challenge';
    }
    if (/^you (?:said|told me|claimed)(?: that)? (?:(?:the|that) (?:person|visitor)|they) (?:came|had come|left) from room \d{1,4}$/.test(text)
        || /^didn't you say (?:(?:the|that) (?:person|visitor)|they) came (?:from|out of) (?:room )?\d{1,4}$/.test(text)) {
        return 'speaker-attribution';
    }
    if (/^(?:that|it) was daniel mercer,? (?:wasn't it|right)$/.test(text)
        || /^he was (?:definitely )?daniel(?: mercer)?,? (?:wasn't he|right)$/.test(text)) {
        return 'identity-assertion';
    }
    if (/^(?:so|then|that means|does that mean) daniel(?: mercer)? (?:left|departed)(?: the hotel)?(?: afterward| after that)?$/.test(text)) {
        return 'departure-conclusion';
    }
    if (/^you saw (?:him|them|that person) leave,? didn't you$/.test(text)) return 'witnessed-departure-claim';
    return null;
}

const unsupportedQuestions = [
    { pattern: /^(?:did|was) (?:someone|anyone|anybody) (?:(?:come|pass) through|(?:coming|passing) through) (?:the )?lobby(?: last night| around midnight)?$/,
        reason: 'Coming downstairs does not establish passage through the lobby.' },
    { pattern: /^did you (?:actually )?see (?:anyone|anybody|someone) leave(?: the hotel)?(?: last night)?$/,
        reason: 'A question about anyone leaving is broader than the visitor’s subsequent movement.' },
    { pattern: /^did you (?:actually )?see (?:them|that person) leave(?: the hotel)?$/,
        reason: 'Arthur has no authored answer to a witnessed-departure question.' },
    { pattern: /^were (?:they|that person) staying in room 407$/,
        reason: 'Room occupancy is distinct from the visitor’s room of origin.' },
] as const;

export type IntentDiagnosticCode = 'authorized-route' | 'authorized-uncertainty' | 'false-premise-answer'
    | 'premise-correction' | 'false-premise-rejected' | 'unsafe-proposal' | 'unsupported-question' | 'missing-referent'
    | 'semantic-mismatch' | 'possible-false-rejection-review' | 'ambiguous-question'
    | 'classifier-intent-mismatch' | 'classifier-referent-mismatch'
    | 'context-metadata-reconciled' | 'engine-authorization-failed' | 'schema-rejected'
    | 'bounded-recovery';

export interface IntentAuthorization {
    readonly resolution: InvestigativeResolution | null;
    readonly diagnosticCode: IntentDiagnosticCode;
    readonly outcome: OutcomeDecision;
    readonly possibleFalseRejection: boolean;
    readonly compatibility: { readonly accepted: boolean; readonly reason: string };
    readonly authorization: { readonly accepted: boolean; readonly reason: string; readonly probe: string | null };
}

function hasAuthorizedVisitor(context: InvestigativePreviewContext | null): boolean {
    return !!context && context.coreContext.topicId === 'account' && context.coreContext.focus === 'sighting'
        && context.accountDisclosed && context.coreContext.replyReferents.length === 1
        && context.coreContext.replyReferents[0].id === 'bellweather-midnight-visitor';
}

async function contextForQuestion(move: LocalMove | null, text: string,
    context: InvestigativePreviewContext | null): Promise<InvestigativePreviewContext | null> {
    if (hasAuthorizedVisitor(context)) return context;
    // An explicit attribution to the previously described visitor can return
    // to that authored account. A bare "they" after a room topic cannot.
    if (move !== 'speaker-attribution' || !context?.accountDisclosed
        || !/\b(?:the|that) (?:person|visitor)\b/.test(text)) return context;
    const account = await resolveInvestigativeTurn('What did you see last night?', context);
    return account.packet?.routeId === 'account:default' ? account.nextContext : context;
}

async function independentlyAvailable(rule: (typeof compatible)[Exclude<ProposedIntent, 'unsupported'>],
    context: InvestigativePreviewContext | null, move: LocalMove | null, text: string): Promise<boolean> {
    const effective = await contextForQuestion(move, text, context);
    if (rule.context && !hasAuthorizedVisitor(effective)) return false;
    if (context?.questionedPersonId === 'daniel-mercer' && /\b(?:he|him|his)\b/.test(text)) return false;
    const selected = await resolveInvestigativeTurn(rule.probe, effective);
    return selected.packet?.routeId === rule.routeId
        && (move !== 'speaker-attribution' || !!context?.accountDisclosed
            && !!authorizedAttributionCorrection(selected.packet));
}

export async function authorizeIntentProposal(question: string, raw: unknown,
    context: InvestigativePreviewContext | null): Promise<IntentAuthorization> {
    const rejected = (diagnosticCode: IntentDiagnosticCode, reason: string,
        premiseStatus: PremiseStatus = 'none', possibleFalseRejection = false): IntentAuthorization => ({ resolution: null,
        diagnosticCode,
        outcome: { kind: 'clarify', premiseStatus, reason },
        possibleFalseRejection,
        compatibility: { accepted: false, reason },
        authorization: { accepted: false, reason: 'Compatibility failed before engine authorization.', probe: null } });
    const validated = validateIntentProposal(raw);
    if (!validated.proposal) return rejected('schema-rejected', validated.reason);
    const proposal = validated.proposal;
    const text = normalize(question);
    const unsupported = unsupportedQuestions.find(item => item.pattern.test(text));
    if (unsupported) return rejected('unsupported-question', unsupported.reason, 'unsupported');
    const move = conversationalMove(text);
    if (move === 'witnessed-departure-claim') return rejected('false-premise-rejected',
        'Arthur did not establish a witnessed hotel exit.', 'unknown');
    const recognizedIntent = move === 'identity-challenge' || move === 'identity-assertion' ? 'visitor-identity'
        : move === 'speaker-attribution' ? 'visitor-origin'
            : move === 'departure-conclusion' ? 'visitor-departure' : null;
    const localPattern = !move ? Object.entries(compatible).find(([, rule]) => rule.pattern.test(text)) : null;
    const expectedIntent = recognizedIntent ?? localPattern?.[0] ?? proposal.intent;
    const localRule = move === 'departure-conclusion' ? compatible['visitor-whereabouts']
        : recognizedIntent ? compatible[recognizedIntent] : localPattern?.[1] ?? null;
    const reviewable = async () => !!localRule && independentlyAvailable(localRule, context, move, text);
    if (proposal.ambiguous) return rejected('ambiguous-question', 'The proposal marks the question ambiguous.',
        'unknown', await reviewable());
    if (proposal.intent === 'unsupported') {
        const candidate = await reviewable();
        return rejected(candidate ? 'possible-false-rejection-review' : 'unsupported-question',
            candidate ? 'An independently available authored route may answer this locally recognized question.'
                : 'The proposal marks the question unsupported.', 'unsupported', candidate);
    }
    if (proposal.intent !== expectedIntent) return rejected('classifier-intent-mismatch',
        `Local grammar identifies ${expectedIntent}; the proposal identifies ${proposal.intent}.`,
        move ? 'unknown' : 'none', await reviewable());
    const assertionMatches = move === 'speaker-attribution' ? ['location', 'other'].includes(proposal.assertion)
        : move === 'identity-assertion' ? proposal.assertion === 'identity'
            : move === 'departure-conclusion' ? proposal.assertion === 'departure'
                : proposal.assertion === 'none';
    if (!assertionMatches) return rejected(move || proposal.assertion !== 'none' ? 'semantic-mismatch' : 'unsafe-proposal',
        'The proposal does not preserve the locally recognized assertion or premise.',
        move ? 'unknown' : 'none', await reviewable());
    const rule = move === 'departure-conclusion' ? compatible['visitor-whereabouts'] : compatible[proposal.intent];
    if (proposal.subject !== rule.subject) return rejected('classifier-referent-mismatch',
        `The proposed subject ${proposal.subject} does not match the independently recognized ${rule.subject}.`,
        move ? 'unknown' : 'none', await reviewable());
    if (!move && !rule.pattern.test(text)) {
        const plausible = proposal.intent === 'visitor-origin' && hasAuthorizedVisitor(context)
            && plausibleOriginParaphrase.test(text);
        return rejected(plausible ? 'possible-false-rejection-review' : 'unsupported-question',
            plausible
                ? 'A room-origin relation and authorized visitor are present, but the full question is not locally verified; review the paraphrase.'
                : 'The question has no independently verified investigative subject or relation.',
            'none', plausible);
    }
    const effectiveContext = await contextForQuestion(move, text, context);
    if (rule.context) {
        if (!hasAuthorizedVisitor(effectiveContext)) {
            return rejected('missing-referent', 'No single authorized midnight-visitor referent is active.');
        }
        if (effectiveContext?.questionedPersonId === 'daniel-mercer' && /\b(?:he|him|his)\b/.test(text)) {
            return rejected('ambiguous-question', 'A gendered pronoun could refer to Daniel or the unidentified visitor.');
        }
    }
    const metadataReconciled = proposal.usesContext !== rule.context;
    const selected = await resolveInvestigativeTurn(rule.probe, effectiveContext);
    if (!selected.packet || selected.packet.routeId !== rule.routeId) return {
        diagnosticCode: 'engine-authorization-failed',
        outcome: { kind: 'clarify', premiseStatus: move ? 'unknown' : 'none',
            reason: 'Disposable engine did not select the expected authored response.' },
        possibleFalseRejection: false,
        resolution: null, compatibility: { accepted: true, reason: 'Full question and referent checks passed.' },
        authorization: { accepted: false, reason: 'Disposable engine did not select the expected authored response.', probe: rule.probe },
    };
    const corrected = move === 'speaker-attribution' ? authorizedAttributionCorrection(selected.packet) : null;
    if (move === 'speaker-attribution' && (!context?.accountDisclosed || !corrected)) {
        return rejected('engine-authorization-failed',
            'No previously disclosed account and authored correction authorize this attribution.', 'unsupported');
    }
    const packet = { ...(corrected ?? selected.packet), playerQuestion: question };
    const nextContext = corrected && selected.nextContext ? { ...selected.nextContext,
        lastResponseId: packet.responseId, lastAuthorizedText: packet.authorizedText } : selected.nextContext;
    const resolution = { ...selected, contextBefore: context, packet, nextContext,
        deterministicResponse: corrected ? packet.authorizedText : selected.deterministicResponse,
        routingReason: selected.authorization === 'direct' ? 'direct-authored' as const : selected.routingReason };
    const kind = move === 'speaker-attribution' ? 'correct-premise'
        : move ? 'qualify' : authoredRouteOutcome(packet);
    const premiseStatus: PremiseStatus = move === 'speaker-attribution' ? 'contradicted'
        : move ? 'unknown' : 'none';
    return {
        diagnosticCode: metadataReconciled ? 'context-metadata-reconciled'
            : move === 'speaker-attribution' ? 'premise-correction'
            : move === 'identity-assertion' ? 'false-premise-answer'
            : ['visitor-identity', 'visitor-origin', 'visitor-departure', 'time-certainty', 'room-occupancy'].includes(proposal.intent)
                ? 'authorized-uncertainty' : 'authorized-route',
        outcome: { kind, premiseStatus, reason: corrected
            ? 'A previously disclosed account and the response policy authorize correcting Arthur’s alleged words.'
            : move === 'departure-conclusion'
                ? 'The authorized response limits the visitor’s identity and later movement without accepting Daniel’s presence.'
                : move ? 'An authorized uncertainty addresses the challenge without establishing its premise.'
                    : 'The authored response directly addresses the independently verified question.' },
        resolution,
        possibleFalseRejection: false,
        compatibility: { accepted: true, reason: metadataReconciled
            ? 'Local grammar and authorized referent independently verified the question; classifier context-use metadata was reconciled.'
            : move ? 'The bounded conversational relation and referent checks passed; the premise is not accepted as fact.'
                : 'Full question and referent checks passed.' },
        authorization: { accepted: true, reason: `Disposable engine selected ${rule.routeId} with exact authored text.`, probe: rule.probe },
    };
}

function independentAlternative(question: string, proposal: IntentProposal,
    context: InvestigativePreviewContext | null): SemanticAlternative | null {
    if (proposal.ambiguous || proposal.intent === 'unsupported') return null;
    const text = normalize(question);
    if (unsupportedQuestions.some(item => item.pattern.test(text))) return null;
    const move = conversationalMove(text);
    if (!move || move === 'witnessed-departure-claim') return null;
    const intent: Exclude<ProposedIntent, 'unsupported'> = move === 'identity-challenge'
        || move === 'identity-assertion' ? 'visitor-identity'
        : move === 'speaker-attribution' ? 'visitor-origin' : 'visitor-departure';
    const expectedAssertion = move === 'speaker-attribution' ? ['location', 'other']
        : move === 'identity-assertion' ? ['identity']
            : move === 'departure-conclusion' ? ['departure'] : ['none'];
    if (!expectedAssertion.includes(proposal.assertion)) return null;
    const overlapping = Object.values(compatible).filter(rule => rule.pattern.test(text));
    const rule = move === 'departure-conclusion' ? compatible['visitor-whereabouts'] : compatible[intent];
    return { proposal: { intent, subject: rule.subject, assertion: proposal.assertion,
        usesContext: rule.context, ambiguous: false },
    evidence: [ `Bounded question relation: ${move}.`,
        ...(hasAuthorizedVisitor(context) ? ['Current context has one engine-authorized unidentified visitor.'] : []),
        ...(move === 'speaker-attribution' && context?.accountDisclosed
            ? ['Arthur previously disclosed the account required for an authored attribution correction.'] : []) ],
    unique: overlapping.length === 0 };
}

export async function resolveArthurIntentProposal(question: string, raw: unknown,
    context: InvestigativePreviewContext | null) {
    const original = await authorizeIntentProposal(question, raw, context);
    const proposal = validateIntentProposal(raw).proposal;
    const alternative = proposal && original.diagnosticCode === 'classifier-intent-mismatch'
        ? independentAlternative(question, proposal, context) : null;
    return resolveSemanticMismatch(original, alternative,
        candidate => authorizeIntentProposal(question, candidate, context));
}
