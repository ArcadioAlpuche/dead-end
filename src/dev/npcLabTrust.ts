import type { SelectedLabResponse } from './npcLabContinuous.ts';
import { arthurHybridSubjects, arthurPolicyProfile } from './arthurPolicyShadow.ts';
import { hybridConversationalSubject, hybridDraftMetadataGaps, hybridFocusFromSelectedKnowledge } from './npcLabHybrid.ts';
import { obviousLabProhibitedClaims } from './npcLabNatural.ts';
import { resolveNpcFocus } from './npcPolicy.ts';
import type { NpcFocusTurn } from './npcPolicy.ts';

export type LabResponseTrust = 'authored' | 'human-reviewed' | 'acknowledged-unverified';
export interface LabTrustedSelection {
    readonly prefixSignature: string;
    readonly selectedText: string;
    readonly focusId: string | null;
    readonly subjectId?: string | null;
    readonly authorizedKnowledgeIds: readonly string[];
    readonly verifiedKnowledgeIds: readonly string[];
    readonly source: LabResponseTrust;
    readonly continuity?: 'clarification' | 'social';
}
export interface LabTrustedTurn {
    readonly id: string; readonly question: string;
    readonly selected: SelectedLabResponse | null;
    readonly trust?: LabTrustedSelection | null;
}
export interface LabConversationTrust {
    readonly focusTurns: readonly NpcFocusTurn[];
    readonly disclosedIds: readonly string[];
    readonly unverifiedClaimedIds: readonly string[];
    readonly repeatedQuestions: readonly string[];
    readonly potentialContradictions: readonly string[];
    readonly turns: readonly { readonly id: string; readonly question: string;
        readonly focusId: string | null; readonly status: string;
        readonly source: LabResponseTrust | null; readonly verifiedIds: readonly string[];
        readonly claimedIds: readonly string[] }[];
}
export function labPrefixSignature(turns: readonly LabTrustedTurn[]): string {
    return JSON.stringify(turns.map(turn => [turn.id, turn.selected?.origin ?? null,
        turn.selected?.text ?? null]));
}
export function deriveLabConversationTrust(turns: readonly LabTrustedTurn[]): LabConversationTrust {
    const focusTurns: NpcFocusTurn[] = [];
    const disclosed = new Set<string>();
    const claimed = new Set<string>();
    const seenQuestions = new Set<string>();
    const repeatedQuestions: string[] = [];
    const unverifiedWording = new Map<string, string>();
    const contradictions = new Set<string>();
    const diagnostics: LabConversationTrust['turns'][number][] = [];
    turns.forEach((turn, index) => {
        const normalized = turn.question.toLowerCase().replace(/\s+/g, ' ').trim();
        if (seenQuestions.has(normalized)) repeatedQuestions.push(turn.question);
        seenQuestions.add(normalized);
        const focus = resolveNpcFocus(arthurPolicyProfile, turn.question, focusTurns);
        const clarification = turn.trust?.continuity === 'clarification';
        const social = turn.trust?.continuity === 'social';
        const priorSubject = focusTurns[focusTurns.length - 1]?.subjectId ?? null;
        const independentSubject = hybridConversationalSubject(turn.question, arthurHybridSubjects, priorSubject);
        const trustedSubject = turn.trust?.subjectId ?? independentSubject;
        const selectedSubject = turn.trust?.subjectId && turn.trust.authorizedKnowledgeIds.length
            && turn.trust.authorizedKnowledgeIds.some(id => turn.selected?.knowledgeIds.includes(id)
                && arthurPolicyProfile.knowledge.some(entry =>
                entry.id === id && arthurHybridSubjects.some(subject => subject.id === turn.trust?.subjectId
                    && entry.focusIds.some(focusId => subject.focusIds.includes(focusId)))));
        const selectedFocus = selectedSubject && turn.trust
            ? hybridFocusFromSelectedKnowledge(arthurPolicyProfile, arthurHybridSubjects,
                turn.trust.subjectId ?? null, turn.trust.authorizedKnowledgeIds) : null;
        const focusMatches = turn.trust?.focusId === focus.focusId
            || !!selectedFocus && (turn.trust?.focusId === selectedFocus || turn.trust?.focusId === null);
        const effectiveFocus = selectedFocus && (!focus.focusId || turn.trust?.focusId === selectedFocus)
            ? selectedFocus : focus.focusId;
        const valid = !!turn.selected && turn.selected.origin !== 'human-override'
            && !!turn.trust && (clarification || social || !!focus.focusId || !!trustedSubject)
            && turn.trust.prefixSignature === labPrefixSignature(turns.slice(0, index))
            && turn.trust.selectedText === turn.selected.text
            && (social
                ? turn.trust.focusId === null && !turn.trust.subjectId
                    && turn.selected.knowledgeIds.length === 0 && turn.selected.leadIds.length === 0
                    && turn.trust.authorizedKnowledgeIds.length === 0
                    && turn.trust.verifiedKnowledgeIds.length === 0
                    && hybridDraftMetadataGaps(turn.selected.text, []).length === 0
                    && obviousLabProhibitedClaims(turn.selected.text).length === 0
                : clarification
                ? turn.trust.focusId === null && turn.trust.source === 'authored'
                    && turn.selected.origin === 'A' && turn.selected.validation === 'authorized-template'
                    && turn.selected.knowledgeIds.length === 0
                    && turn.trust.authorizedKnowledgeIds.length === 0
                    && turn.trust.verifiedKnowledgeIds.length === 0
                : focusMatches && (focus.focusId !== null || !!selectedSubject)
                    && (!turn.trust.subjectId || turn.trust.subjectId === independentSubject || !!selectedSubject))
            && turn.trust.authorizedKnowledgeIds.every(id => turn.selected!.knowledgeIds.includes(id))
            && turn.trust.authorizedKnowledgeIds.every(id =>
                arthurPolicyProfile.knowledge.some(item => item.id === id))
            && turn.trust.verifiedKnowledgeIds.every(id => turn.trust!.authorizedKnowledgeIds.includes(id))
            && (turn.trust.source !== 'acknowledged-unverified' || !turn.trust.verifiedKnowledgeIds.length);
        // The player's question can establish a subject even when an experimental
        // response is untrusted. It grants no disclosure, lead, or story authority.
        const subjectFocusId = turn.selected && (focus.status === 'recognized'
            || focus.status === 'context-supported' || focus.status === 'subject-supported')
            ? focus.focusId : null;
        const subjectSelected = !!turn.selected && (valid || !turn.trust);
        const subjectId = subjectSelected ? valid ? trustedSubject : independentSubject : null;
        focusTurns.push({ npcId: arthurPolicyProfile.id, focusId: valid && !clarification && !social ? effectiveFocus : null,
            authorized: valid && !clarification && !social,
            subjectFocusId, subjectId,
            ...(valid && clarification ? { continuity: 'clarification' as const } : {}) });
        if (valid) {
            for (const id of turn.trust!.verifiedKnowledgeIds) disclosed.add(id);
            if (turn.trust!.source === 'acknowledged-unverified') {
                for (const id of turn.trust!.authorizedKnowledgeIds) {
                    claimed.add(id);
                    const prior = unverifiedWording.get(id);
                    if (prior && prior !== turn.selected!.text) contradictions.add(id);
                    else unverifiedWording.set(id, turn.selected!.text);
                }
            }
        }
        diagnostics.push({ id: turn.id, question: turn.question, focusId: valid && !clarification && !social ? effectiveFocus : null,
            status: valid ? social ? 'selected-social-no-facts'
                : clarification ? 'selected-clarification-preserves-prior-focus'
                : selectedFocus && !focus.focusId ? 'selected-knowledge-supported' : focus.status
                : turn.selected ? 'untrusted-or-stale-selection' : 'unselected',
            source: valid ? turn.trust!.source : null, verifiedIds: valid ? turn.trust!.verifiedKnowledgeIds : [],
            claimedIds: valid && turn.trust!.source === 'acknowledged-unverified'
                ? turn.trust!.authorizedKnowledgeIds : [] });
    });
    return { focusTurns, disclosedIds: [...disclosed], unverifiedClaimedIds: [...claimed],
        repeatedQuestions, potentialContradictions: [...contradictions], turns: diagnostics };
}
