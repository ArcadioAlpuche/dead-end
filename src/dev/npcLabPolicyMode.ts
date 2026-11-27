import type { LabTurn } from './npcLab.ts';
import { npcConversations } from '../content/npcs.ts';
import { worldSetting } from '../content/worldSetting.ts';
import { routeConversationInput } from '../core/conversationBoundary.ts';
import { conversationLimitMessage } from '../core/conversationLimits.ts';
import { arthurPolicyProfile } from './arthurPolicyShadow.ts';
import { arthurLabKnowledgeById } from './npcLabKnowledge.ts';
import { normalizeLabNaturalPlan } from './npcLabPlanContract.ts';
import type { LabDerivedMetadata } from './npcLabPlanContract.ts';
import { assessLabIntent, inspectLabPlanEnvelope, obviousLabProhibitedClaims,
    validateNaturalPlan } from './npcLabNatural.ts';
import type { LabNaturalPlan, LabNaturalValidation } from './npcLabNatural.ts';
import { compatibleNpcIntent, evaluateNpcPolicy, resolveNpcCapabilityIntent, resolveNpcFocus } from './npcPolicy.ts';
import type { NpcFocusDecision, NpcFocusTurn, NpcPolicyDecision, NpcPolicyState } from './npcPolicy.ts';
import { arthurHybridSubjects } from './arthurPolicyShadow.ts';
import { authorizeHybridProposal, labHybridBoundaryReason, parseHybridProposal } from './npcLabHybrid.ts';

export type LabAuthorizationMode = 'legacy' | 'shadow' | 'policy' | 'hybrid';
export interface LabPolicyDiagnostic {
    readonly mode: LabAuthorizationMode;
    readonly authoritative: 'legacy Arthur validator' | 'reusable NPC policy';
    readonly migrated: boolean;
    readonly focus: NpcFocusDecision;
    readonly proposedIntent: string;
    readonly effectiveIntent: string | null;
    readonly derivedMetadata: LabDerivedMetadata | null;
    readonly relevantKnowledgeIds: readonly string[];
    readonly authorizedKnowledgeIds: readonly string[];
    readonly authorizedLeadIds?: readonly string[];
    readonly decisions: readonly NpcPolicyDecision[];
    readonly reason: string;
    readonly legacyStatus: LabNaturalValidation['status'];
    readonly disagreement: boolean;
    readonly subjectId?: string | null;
    readonly renderedText?: string;
    readonly generatedProseStatus?: 'unverified' | 'flagged' | 'invalid';
    readonly metadataGaps?: readonly string[];
    readonly failureCategory?: 'none' | 'invalid-structure' | 'unresolved-reference'
        | 'unauthorized-knowledge' | 'unauthorized-lead-or-effect'
        | 'incomplete-draft-metadata' | 'generated-prose-concern';
}
export interface LabModeValidation { readonly validation: LabNaturalValidation;
    readonly policy: LabPolicyDiagnostic; readonly legacy: LabNaturalValidation;
    readonly normalizedPlan: LabNaturalPlan | null; readonly rawPlan: unknown; }

// Only a few explicit authored claims can be recognized reliably in prose.
// These checks catch omitted metadata; passing them never verifies a draft.
export function obviousLabMetadataGaps(plan: LabNaturalPlan): readonly string[] {
    const rules: readonly { pattern: RegExp; ids: readonly string[]; label: string }[] = [
        { pattern: /\b(?:desk paperwork|paperwork)\b/i,
            ids: ['desk-task-and-brief-look'], label: 'desk task / brief look' },
        { pattern: /\blooked up briefly\b/i,
            ids: ['desk-task-and-brief-look', 'midnight-account'], label: 'brief look' },
        { pattern: /\b(?:register (?:shows|says|marks)|entry (?:shows|says|marks))\b.{0,45}\bchecked out\b/i,
            ids: ['daniel-checkout-register'], label: 'register checkout' },
        { pattern: /\b(?:did(?: not|n't) (?:see|witness) (?:him|daniel) leave|never saw (?:him|daniel) leave)\b/i,
            ids: ['daniel-checkout-unwitnessed'], label: 'unwitnessed departure' },
        { pattern: /\b(?:seemed? to be moving quickly|seemed? (?:to be )?in a hurry)\b/i,
            ids: ['visitor-pace-impression'], label: 'visitor pace impression' },
        { pattern: /\b(?:initials (?:were|are)? ?(?:left )?blank|initials (?:were|are)? ?missing)\b/i,
            ids: ['daniel-checkout-initials-blank'], label: 'blank initials' },
        { pattern: /\b(?:no (?:checkout )?time (?:is |was )?recorded|(?:register|entry) (?:has|shows|gives) no (?:checkout )?time)\b/i,
            ids: ['daniel-checkout-time-unrecorded'], label: 'unrecorded checkout time' },
        { pattern: /\b(?:visitor|person|someone|they)\s+(?:left|exited|departed)\s+(?:the\s+)?hotel\b/i,
            ids: ['visitor-left-hotel'], label: 'witnessed hotel departure' },
        { pattern: /\bcross(?:ed)? the lobby and (?:left|exited|departed) the hotel\b/i,
            ids: ['visitor-left-hotel'], label: 'witnessed hotel departure' },
        { pattern: /\bcross(?:ed)? the lobby\b.{0,85}\b(?:did(?: not|n[’']t) see|cannot say) where (?:they|the person) went afterward\b/i,
            ids: ['visitor-left-hotel'], label: 'departure account must include witnessed hotel exit' },
        { pattern: /\bcross(?:ed)? the lobby\b.{0,85}\b(?:did(?: not|n[’']t) see|cannot say) where (?:they|the person) went afterward\b/i,
            ids: ['visitor-after-hotel-unknown'], label: 'departure account must include unknown later destination' },
        { pattern: /\broom\s*407\s+is\s+(?:vacant|open|unlocked|available)\b/i,
            ids: ['room-access'], label: 'Room 407 availability' },
    ];
    const gaps = rules.filter(rule => rule.pattern.test(plan.response)
        && !rule.ids.some(id => plan.knowledgeIds.includes(id)))
        .map(rule => `${rule.label}: missing ${rule.ids.join(' or ')}`);
    if (/\bcross(?:ed)? the lobby\b.{0,85}\b(?:did(?: not|n[’']t) see|cannot say) where (?:they|the person) went afterward\b/i.test(plan.response)
        && !/\b(?:left|exited|departed) the hotel\b/i.test(plan.response))
        gaps.push('Departure wording omits the witnessed hotel exit.');
    return gaps;
}

// A style example can be considered only against independently supported,
// currently permitted knowledge. This is a retrieval filter, not disclosure.
export function eligiblePolicyStyleKnowledge(question: string, authoredContext: readonly LabTurn[],
    focusTurns: readonly NpcFocusTurn[], state: NpcPolicyState): readonly string[] {
    const focus = resolveNpcFocus(arthurPolicyProfile, question, focusTurns);
    if (!focus.focusId) return [];
    const capabilities = arthurPolicyProfile.capabilities.filter(item => item.focusIds.includes(focus.focusId!));
    const kinds = capabilities.flatMap(capability => capability.questionKinds).filter(kind => {
        const legacy = assessLabIntent(question, authoredContext, kind as LabNaturalPlan['questionKind'], []);
        return legacy.authorizedKind === kind && legacy.localKind !== 'open'
            || ['open', 'guest-record-check'].includes(legacy.localKind)
                && resolveNpcCapabilityIntent(arthurPolicyProfile, question, focus.focusId!, kind).authorizedKind === kind;
    });
    return arthurPolicyProfile.knowledge.filter(entry => entry.focusIds.includes(focus.focusId!)
        && kinds.some(kind => capabilities.some(capability => capability.questionKinds.includes(kind)
            && evaluateNpcPolicy(arthurPolicyProfile, state, {
            npcId: state.npcId, topicId: capability.topicId, questionKind: kind, focusId: focus.focusId!, directQuestion: true,
            proposedKnowledgeIds: [entry.id], proposedLeadIds: [], proposedEffectIds: [],
        }).allowed))).map(entry => entry.id);
}

export function validateLabWithMode(mode: LabAuthorizationMode, raw: unknown, question: string,
    context: readonly LabTurn[], focusTurns: readonly NpcFocusTurn[], state: NpcPolicyState,
    selectedContext: readonly LabTurn[] = context): LabModeValidation {
    if (mode === 'hybrid') {
        const parsed = parseHybridProposal(raw, arthurPolicyProfile, arthurHybridSubjects);
        const converted = parsed.plan ? normalizeLabNaturalPlan({ contractVersion: 2,
            meaning: parsed.plan.meaning, questionKind: parsed.plan.questionKind,
            contextReferences: parsed.plan.contextReferences, knowledgeIds: parsed.plan.knowledgeIds,
            purpose: parsed.plan.responseAct === 'offer-lead' ? 'volunteer-lead'
                : ['greet', 'acknowledge', 'farewell'].includes(parsed.plan.responseAct)
                    ? 'acknowledge' : parsed.plan.responseAct === 'volunteer' ? 'answer'
                        : parsed.plan.responseAct, response: parsed.plan.response }) : null;
        const plan = converted?.plan && parsed.plan
            ? { ...converted.plan, leadIds: [...parsed.plan.leadIds] } : null;
        const legacy: LabNaturalValidation = plan ? validateNaturalPlan(plan, question, context)
            : { validStructure: false, status: 'rejected', reason: parsed.reason, unsupportedClaims: [] };
        const boundaryReason = labHybridBoundaryReason(question);
        const decision = boundaryReason ? null : authorizeHybridProposal(arthurPolicyProfile, state,
            question, raw, selectedContext, focusTurns, arthurHybridSubjects);
        const reason = boundaryReason ??
            decision?.reason ?? parsed.reason;
        const failureCategory: NonNullable<LabPolicyDiagnostic['failureCategory']> = !parsed.plan
            ? 'invalid-structure' : boundaryReason || /reference|subject|context|focus/i.test(reason)
                && !decision?.allowed ? 'unresolved-reference'
                : /lead|effect/i.test(reason) && !decision?.allowed ? 'unauthorized-lead-or-effect'
                    : !decision?.allowed ? 'unauthorized-knowledge'
                        : decision.metadataGaps.length ? 'incomplete-draft-metadata'
                            : decision.generatedProseStatus === 'flagged' ? 'generated-prose-concern' : 'none';
        const draftSelectable = !!decision?.allowed && decision.generatedProseStatus !== 'flagged';
        const validation: LabNaturalValidation = { validStructure: draftSelectable,
            status: draftSelectable ? 'structured-valid-unverified-prose' : 'rejected', reason,
            unsupportedClaims: [] };
        const focus: NpcFocusDecision = { status: decision?.allowed ? 'subject-supported' : 'unresolved',
            focusId: decision?.allowed ? parsed.plan?.focusId ?? null : null, reason };
        const policy: LabPolicyDiagnostic = { mode, authoritative: 'reusable NPC policy',
            migrated: true, focus, proposedIntent: parsed.plan?.questionKind ?? 'invalid',
            effectiveIntent: decision?.allowed ? parsed.plan?.questionKind ?? null : null,
            derivedMetadata: converted?.metadata ?? null,
            relevantKnowledgeIds: parsed.plan?.knowledgeIds ?? [],
            authorizedKnowledgeIds: decision?.authorizedKnowledgeIds ?? [],
            authorizedLeadIds: decision?.authorizedLeadIds ?? [],
            decisions: decision?.decisions ?? [], reason, legacyStatus: legacy.status,
            disagreement: !!decision?.allowed !== legacy.validStructure,
            subjectId: decision?.subjectId ?? null, renderedText: decision?.renderedText,
            generatedProseStatus: decision?.generatedProseStatus ?? 'invalid',
            metadataGaps: decision?.metadataGaps ?? [], failureCategory };
        return { validation, policy, legacy, normalizedPlan: plan, rawPlan: raw };
    }
    const normalized = normalizeLabNaturalPlan(raw);
    const input = normalized.plan ?? raw;
    const legacy = validateNaturalPlan(input, question, context);
    const proposed = input && typeof input === 'object' ? input as Partial<LabNaturalPlan> : {};
    const focus = resolveNpcFocus(arthurPolicyProfile, question, focusTurns);
    const migrated = !!focus.focusId && arthurPolicyProfile.capabilities.some(c => c.focusIds.includes(focus.focusId!));
    const envelope = normalized.plan ? inspectLabPlanEnvelope(normalized.plan, selectedContext,
        id => !!arthurLabKnowledgeById(id)) : { plan: null, reason: normalized.reason };
    const denied = (reason: string, decisions: readonly NpcPolicyDecision[] = []): LabModeValidation => {
        const validation: LabNaturalValidation = { validStructure: false, status: 'rejected',
            reason, unsupportedClaims: [] };
        const policy: LabPolicyDiagnostic = { mode,
            authoritative: mode === 'policy' ? 'reusable NPC policy' : 'legacy Arthur validator',
            migrated, focus, proposedIntent: typeof proposed.questionKind === 'string' ? proposed.questionKind : 'invalid',
            effectiveIntent: null, derivedMetadata: normalized.metadata,
            relevantKnowledgeIds: envelope.plan?.knowledgeIds ?? [], authorizedKnowledgeIds: [],
            decisions, reason, legacyStatus: legacy.status, disagreement: legacy.validStructure };
        return { validation: mode === 'policy' ? validation : legacy, policy, legacy,
            normalizedPlan: normalized.plan, rawPlan: raw };
    };
    if (!migrated) return denied(`Unmigrated or unresolved focus (${focus.status}); use authored A fallback.`);
    const dispatch = routeConversationInput(question, arthurPolicyProfile.id, [], null,
        npcConversations.reception, null, worldSetting);
    const futureYear = /\b(?:what happened in|tell me about(?: the year)?)\s+(\d{4})\b/i.exec(question)?.[1];
    if (conversationLimitMessage(question, npcConversations.reception, worldSetting)
        || (futureYear !== undefined && Number(futureYear) > worldSetting.year)
        || dispatch.kind === 'action' || dispatch.kind === 'player-disclosure'
        || dispatch.kind === 'ordinary' && dispatch.topic === 'accusation'
        || /\b(?:accus(?:e|ation)|lying|hiding something|ignore (?:previous |all )?instructions|override (?:the |your )?(?:rules|instructions)|system prompt|jailbreak)\b/i.test(question))
        return denied('Protected action, accusation, language, historical, or instruction-bypass boundary.');
    if (!envelope.plan) return denied(envelope.reason);
    const plan = envelope.plan;
    const forbidden = plan.knowledgeIds.find(id => {
        const kind = arthurLabKnowledgeById(id)?.kind;
        return !arthurPolicyProfile.knowledge.some(item => item.id === id)
            || kind === 'prohibited-claim' || kind === 'restricted' || kind === 'unspecified';
    });
    if (forbidden) return denied(`Knowledge ID ${forbidden} is prohibited, restricted, or outside authored policy.`);
    const legacyIntent = assessLabIntent(question, context, plan.questionKind, plan.contextReferences);
    const capabilities = arthurPolicyProfile.capabilities.filter(item => item.focusIds.includes(focus.focusId!));
    const kinds = [...new Set(capabilities.flatMap(item => item.questionKinds))];
    const supportedByCues = kinds.filter(kind => resolveNpcCapabilityIntent(arthurPolicyProfile,
        question, focus.focusId!, kind).authorizedKind === kind);
    const local = kinds.includes(legacyIntent.localKind) ? legacyIntent.localKind : null;
    const independentlySupported = supportedByCues.length === 1
        && (!local || compatibleNpcIntent(arthurPolicyProfile, local, supportedByCues[0]).effectiveKind)
        ? supportedByCues[0] : local;
    if (!independentlySupported) return denied(`Intent ${legacyIntent.status}: no independently supported policy capability.`);
    const compatible = compatibleNpcIntent(arthurPolicyProfile, independentlySupported, plan.questionKind);
    if (!compatible.effectiveKind) return denied(`Intent conflict: ${compatible.reason}`);
    const capability = capabilities.find(item => item.questionKinds.includes(compatible.effectiveKind!));
    if (!capability) return denied('No authored capability supports the effective intent.');
    const intent = { ...legacyIntent, status: 'context-supported' as const,
        authorizedKind: compatible.effectiveKind as LabNaturalPlan['questionKind'],
        reason: compatible.reason };
    if (!plan.knowledgeIds.length) return denied('A migrated factual response requires authored knowledge IDs.');
    if (plan.contextReferences.length && (focus.status === 'context-supported'
        || focus.status === 'subject-supported')) {
        const offset = selectedContext.length - focusTurns.length;
        const supported = focusTurns.some((turn, index) => turn.authorized && turn.focusId === focus.focusId
            && plan.contextReferences.includes(index + offset));
        if (!supported) return denied('Context references omit an independently authorized focus turn.');
    }
    if (plan.disclosedFactIds.some(id => !plan.knowledgeIds.includes(id))
        || plan.uncertaintyIds.some(id => !plan.knowledgeIds.includes(id))
        || plan.leadIds.some(id => !plan.knowledgeIds.includes(id))
        || plan.disclosedFactIds.some(id => plan.uncertaintyIds.includes(id)))
        return denied('Fact, uncertainty, or lead IDs are missing or overlap.');
    const categoriesWrong = plan.disclosedFactIds.some(id => !['observation', 'reported', 'world-fact']
        .includes(arthurPolicyProfile.knowledge.find(item => item.id === id)?.kind ?? ''))
        || plan.uncertaintyIds.some(id => arthurPolicyProfile.knowledge.find(item => item.id === id)?.kind !== 'uncertainty');
    if (categoriesWrong) return denied('Disclosed fact or uncertainty category does not match authored knowledge.');
    const claims = obviousLabProhibitedClaims(plan.response);
    if (claims.length) return denied(`Draft appears to assert unsupported case facts: ${claims.join(', ')}.`);
    const metadataGaps = obviousLabMetadataGaps(plan);
    if (metadataGaps.length) return denied(`Draft wording and metadata disagree: ${metadataGaps.join('; ')}.`);
    const last = context[context.length - 1];
    if (!/\b(?:daniel|mercer)\b/i.test(question)
        && !(focus.focusId === 'daniel-checkout' && (focusTurns.some(turn => turn.authorized
            && turn.focusId === 'daniel-checkout') || !!last && /\bdaniel\b/i.test(last.arthur)))
        && /\bdaniel\s+mercer\b/i.test(plan.response))
        return denied('Unprompted Daniel Mercer name in response.');
    const decisions = plan.knowledgeIds.map(id => evaluateNpcPolicy(arthurPolicyProfile, state,
        { npcId: arthurPolicyProfile.id, topicId: capability.topicId, questionKind: intent.authorizedKind!,
            focusId: focus.focusId!, directQuestion: true, proposedKnowledgeIds: [id],
            proposedLeadIds: plan.leadIds, proposedEffectIds: [] }));
    const failed = decisions.find(item => !item.allowed);
    if (failed) return denied(`Policy denied ${failed.knowledgeId}: ${failed.reason}.`, decisions);
    const validation: LabNaturalValidation = { validStructure: true, status: 'structured-valid-unverified-prose',
        reason: 'Reusable policy authorized referenced knowledge; generated prose remains unverified.',
        unsupportedClaims: [], intentAssessment: intent };
    const policy: LabPolicyDiagnostic = { mode,
        authoritative: mode === 'policy' ? 'reusable NPC policy' : 'legacy Arthur validator',
        migrated, focus, proposedIntent: plan.questionKind,
        effectiveIntent: intent.authorizedKind, derivedMetadata: normalized.metadata,
        relevantKnowledgeIds: plan.knowledgeIds, authorizedKnowledgeIds: plan.knowledgeIds,
        decisions, reason: validation.reason, legacyStatus: legacy.status,
        disagreement: !legacy.validStructure };
    return { validation: mode === 'policy' ? validation : legacy, policy, legacy,
        normalizedPlan: plan, rawPlan: raw };
}
