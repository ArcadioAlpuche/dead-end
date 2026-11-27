import { useEffect, useRef, useState } from 'react';
import { arthurLabKnowledge, ARTHUR_LAB_KNOWLEDGE_VERSION } from './npcLabKnowledge.ts';
import { arthurLabReply, labDataset, NPC_LAB_MAX_QUESTION, NPC_LAB_STORAGE_KEY,
    mergeLabExamples, parseLabExamples, reviewLabTurn } from './npcLab.ts';
import type { LabExample, LabReply, LabReviewAxes, LabTurn } from './npcLab.ts';
import { diagnoseLabRetrieval } from './npcLabRetrieval.ts';
import type { LabRetrievalReport } from './npcLabRetrieval.ts';
import { LAB_PURPOSES, LAB_QUESTION_KINDS } from './npcLabNatural.ts';
import type { LabNaturalPlan, LabNaturalValidation } from './npcLabNatural.ts';
import { continuousHistories, formatLabEvaluation, selectLabResponse } from './npcLabContinuous.ts';
import type { LabEvaluationRecord, LabPreference, SelectedLabResponse, SelectionOrigin } from './npcLabContinuous.ts';
import { arthurAuthorizedFocusTurns, arthurHybridSubjects, arthurLabPolicyState, arthurPolicyProfile } from './arthurPolicyShadow.ts';
import { hybridConversationalSubject } from './npcLabHybrid.ts';
import { resolveNpcFocus } from './npcPolicy.ts';
import { eligiblePolicyStyleKnowledge, validateLabWithMode } from './npcLabPolicyMode.ts';
import type { LabAuthorizationMode, LabPolicyDiagnostic } from './npcLabPolicyMode.ts';
import { deriveLabConversationTrust, labPrefixSignature } from './npcLabTrust.ts';
import type { LabTrustedSelection } from './npcLabTrust.ts';
import { formatLabSession, NPC_LAB_SESSION_KEY, recoverLabSession, validateLabRewrite } from './npcLabSession.ts';
import type { LabDerivedMetadata } from './npcLabPlanContract.ts';
import { decideLabHumanReview, initialLabReview, labReviewMetrics, reEvaluateLabReview,
    selectLabHumanContinuation, suggestedLabIntent } from './npcLabHumanReview.ts';
import type { LabHumanReviewRecord } from './npcLabHumanReview.ts';
import { documentedGuestInquiry, incompatibleGuestInquiry } from './npcLabDocumentedCases.ts';

export interface ScreenTurn { readonly id: string; readonly question: string;
    readonly context: readonly LabTurn[]; readonly baselineContext: readonly LabTurn[];
    readonly authoredResponse: string; readonly reply: LabReply;
    readonly selected: SelectedLabResponse | null; readonly trust: LabTrustedSelection | null;
    readonly timestamp: string; }
export interface NaturalResult { readonly mode: 'without-examples' | 'with-examples';
    readonly origin: 'live-model' | 'mock-model'; readonly model: string;
    readonly plan: LabNaturalPlan; readonly validation: LabNaturalValidation;
    readonly retrievedExampleIds: readonly string[]; readonly requestCount: number;
    readonly requestLimit: number; readonly usage: unknown; readonly retrieval?: LabRetrievalReport;
    readonly policy?: LabPolicyDiagnostic; readonly serverValidation?: LabNaturalValidation;
    readonly rawPlan?: unknown; readonly normalizedMetadata?: LabDerivedMetadata | null; }
export interface NaturalPair { without?: NaturalResult; withExamples?: NaturalResult; error?: string;
    contextUsed?: readonly LabTurn[]; authoredContext?: readonly LabTurn[];
    retrieval?: LabRetrievalReport; timestamp?: string; }
export interface LabEdit { correction: string; reason: string; intendedMeaning: string;
    intendedPurpose: string; behaviorNotes: string; knowledgeIds: string; leadIds: string;
    reviewedContext: string; review: LabReviewAxes; }
const surface = { border: '1px solid #8f7c5b', background: '#1b2b2d', borderRadius: 6, padding: 16 };

function downloadDataset(examples: readonly LabExample[]) {
    const url = URL.createObjectURL(new Blob([labDataset(examples)], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'dead-end-arthur-npc-lab-reviewed.json'; link.click();
    URL.revokeObjectURL(url);
}

export function NpcLabApp() {
    useEffect(() => {
        document.body.classList.add('npc-lab-body');
        return () => document.body.classList.remove('npc-lab-body');
    }, []);
    const [reviewed, setReviewed] = useState<readonly LabExample[]>(() => {
        try { return parseLabExamples(localStorage.getItem(NPC_LAB_STORAGE_KEY)); } catch { return []; }
    });
    const [recovery] = useState(() => {
        try { return recoverLabSession(localStorage.getItem(NPC_LAB_SESSION_KEY), reviewed); }
        catch { return recoverLabSession('{invalid', reviewed); }
    });
    const [archivedSession] = useState(() => recovery.status === 'invalid'
        ? localStorage.getItem(NPC_LAB_SESSION_KEY) : null);
    const [sessionWritable, setSessionWritable] = useState(recovery.status !== 'invalid');
    const [conversation, setConversation] = useState<readonly ScreenTurn[]>(recovery.snapshot?.conversation ?? []);
    const [question, setQuestion] = useState(recovery.snapshot?.question ?? '');
    const [live, setLive] = useState(false);
    const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
    const [reviewTarget, setReviewTarget] = useState<{ turnId: string; arm: 'A' | 'B' | 'C' } | null>(null);
    const [knowledgeSearch, setKnowledgeSearch] = useState('');
    const [continuous, setContinuous] = useState(recovery.snapshot?.continuous ?? false);
    const [authorizationMode, setAuthorizationMode] = useState<LabAuthorizationMode>(
        recovery.snapshot?.authorizationMode ?? 'legacy');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const generation = useRef(0);
    const pendingAbort = useRef<AbortController | null>(null);
    const [comparisons, setComparisons] = useState<Record<string, NaturalPair>>(
        recovery.snapshot?.comparisons ?? {});
    const [humanReviews, setHumanReviews] = useState<Record<string, LabHumanReviewRecord>>(
        recovery.snapshot?.humanReviews ?? {});
    const [acknowledged, setAcknowledged] = useState<Record<string, boolean>>(
        recovery.snapshot?.acknowledged ?? {});
    const [preferences, setPreferences] = useState<Record<string, { choice: LabPreference; explanation: string }>>(
        recovery.snapshot?.preferences ?? {});
    const [message, setMessage] = useState(recovery.reason || 'Offline mode. No provider requests.');
    const [edits, setEdits] = useState<Record<string, { correction: string; reason: string;
        intendedMeaning: string; intendedPurpose: string; behaviorNotes: string;
        knowledgeIds: string; leadIds: string; reviewedContext: string; review: LabReviewAxes }>>(
            recovery.snapshot?.edits ?? {});
    useEffect(() => {
        if (!sessionWritable) return;
        try { localStorage.setItem(NPC_LAB_SESSION_KEY, formatLabSession({ conversation, comparisons,
            acknowledged, preferences, edits, humanReviews, authorizationMode, continuous, question })); }
        catch { setMessage('Lab session could not be saved in browser storage; export your evaluation for safety.'); }
    }, [sessionWritable, conversation, comparisons, acknowledged, preferences, edits, humanReviews,
        authorizationMode, continuous, question]);
    function loadDocumentedGuestInquiry(incompatible = false) {
        if (conversation.length) return;
        const fixture = incompatible ? incompatibleGuestInquiry : documentedGuestInquiry;
        const id = crypto.randomUUID();
        const reply = arthurLabReply(fixture.question, []);
        const checked = validateLabWithMode('policy', fixture.plan, fixture.question, [], [],
            arthurLabPolicyState(), []);
        const result: NaturalResult = { mode: 'with-examples', origin: 'mock-model',
            model: 'documented-offline-case', plan: fixture.plan,
            rawPlan: fixture.plan, validation: checked.validation, policy: checked.policy,
            normalizedMetadata: checked.policy.derivedMetadata, serverValidation: checked.legacy,
            retrievedExampleIds: [], requestCount: 0, requestLimit: 0, usage: null };
        const timestamp = new Date().toISOString();
        setAuthorizationMode('policy'); setContinuous(true); setLive(false);
        setConversation([{ id, question: fixture.question, context: [], baselineContext: [],
            authoredResponse: reply.response, reply, selected: null, trust: null, timestamp }]);
        setComparisons({ [id]: { contextUsed: [], authoredContext: [], withExamples: result,
            timestamp } });
        setHumanReviews({}); setAcknowledged({}); setPreferences({}); setEdits({});
        setActiveTurnId(id); setReviewTarget(null);
        setMessage(incompatible
            ? `${fixture.source}. No provider request was made. The incompatible intent is deliberate test data.`
            : `${fixture.source}. No provider request was made. Only C's reported wording was supplied; other plan fields are reconstruction.`);
    }

    async function ask() {
        if (busyRef.current || !question.trim() || question.length > NPC_LAB_MAX_QUESTION) return;
        if (continuous && conversation.some(turn => !turn.selected)) {
            setMessage('Select a response for each earlier turn before continuing the experimental conversation.');
            return;
        }
        busyRef.current = true;
        setBusy(true);
        const run = generation.current;
        const abort = new AbortController(); pendingAbort.current = abort;
        const original = question;
        const histories = continuousHistories(conversation);
        const baselineContext = histories.authored;
        const context = continuous ? histories.experimental : baselineContext;
        let reply = arthurLabReply(original, baselineContext);
        let status = 'Offline authored template; no model request.';
        if (live && !continuous) {
            try {
                const response = await fetch('/__dev/npc-lab/respond', { method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ npcId: 'receptionist', text: original, context: baselineContext }),
                    signal: abort.signal });
                const data = await response.json();
                if (run !== generation.current) return;
                if (!response.ok || typeof data.response !== 'string' || !data.plan) {
                    throw new Error(typeof data.error === 'string' ? data.error : 'Invalid live response.');
                }
                reply = data as LabReply;
                status = `Live request ${data.requestCount}/${data.requestLimit}. ${reply.validation}: ${reply.reason}`;
            } catch (error) {
                if (run !== generation.current) return;
                reply = { ...reply, validation: 'provider-unavailable', mode: 'live',
                    reason: 'Live response unavailable; local template used.' };
                status = error instanceof Error ? `${error.message} Local template used.` : 'Live response unavailable; local template used.';
            }
        }
        if (run !== generation.current) return;
        const id = crypto.randomUUID();
        setConversation(previous => [...previous, { id, question: original,
            context, baselineContext, authoredResponse: reply.response, reply, selected: null, trust: null,
            timestamp: new Date().toISOString() }]);
        setActiveTurnId(id); setReviewTarget(null);
        setQuestion(''); setMessage(status); setBusy(false);
        busyRef.current = false; pendingAbort.current = null;
    }

    async function compareNatural(turn: ScreenTurn) {
        if (!live || busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        const run = generation.current;
        const abort = new AbortController(); pendingAbort.current = abort;
        const prefix = conversation.slice(0, conversation.findIndex(item => item.id === turn.id));
        if (continuous && prefix.some(item => !item.selected)) {
            busyRef.current = false; setBusy(false); pendingAbort.current = null;
            setMessage('Select the earlier experimental responses before comparing this later turn.');
            return;
        }
        const histories = continuousHistories(prefix);
        const context = continuous ? histories.experimental : histories.authored;
        const trusted = continuous ? deriveLabConversationTrust(prefix) : null;
        const focusTurns = trusted ? trusted.focusTurns.slice(-6) : arthurAuthorizedFocusTurns(histories.authored);
        const policyState = arthurLabPolicyState(trusted?.disclosedIds ?? []);
        const priorReviews = reviewed.filter(item => item.id !== turn.id
            && !item.id.startsWith(`${turn.id}:`));
        const styleKnowledgeIds = authorizationMode === 'policy'
            ? eligiblePolicyStyleKnowledge(turn.question, histories.authored, focusTurns, policyState)
            : turn.reply.plan.knowledgeIds;
        const diagnosed = diagnoseLabRetrieval(turn.question, context, 'answer',
            styleKnowledgeIds, priorReviews, 2, authorizationMode === 'policy' ? 'policy' : 'legacy');
        const diagnostics: LabRetrievalReport = { ...diagnosed,
            sourceCounts: { loaded: reviewed.length, excludedCurrentTurn: reviewed.length - priorReviews.length },
            summary: priorReviews.length > 0 ? diagnosed.summary : reviewed.length === 0
                ? 'No reviewed examples are loaded in this Lab session.'
                : 'Reviewed examples exist, but only for this turn; no prior example is eligible.' };
        const exampleIds = new Set(diagnostics.selected.map(item => item.id));
        const candidates = reviewed.filter(item => exampleIds.has(item.id));
        const untrustedContextIndexes = continuous ? prefix.slice(-6).flatMap((item, index) =>
            item.selected?.origin === 'human-override' ? [index] : []) : [];
        const selectedSubjects = continuous ? focusTurns.map(turn => turn.subjectId ?? null) : [];
        const pair: NaturalPair = { contextUsed: context, authoredContext: histories.authored,
            retrieval: diagnostics, timestamp: new Date().toISOString() };
        for (const mode of ['without-examples', 'with-examples'] as const) {
            try {
                const response = await fetch('/__dev/npc-lab/natural', { method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ npcId: 'receptionist', text: turn.question,
                        context, topicQuestions: histories.topicQuestions, untrustedContextIndexes,
                        selectedSubjects,
                        experimentMode: mode,
                        authorizationMode,
                        examples: mode === 'with-examples' ? candidates : [] }), signal: abort.signal });
                const data = await response.json();
                if (run !== generation.current) return;
                if (!response.ok || !data.plan || !data.validation) {
                    throw new Error(typeof data.error === 'string' ? data.error : 'Invalid model proposal.');
                }
                const checked = validateLabWithMode(authorizationMode, data.rawPlan ?? data.plan, turn.question,
                    histories.authored, focusTurns, policyState, context);
                const result = { ...data, serverValidation: data.validation,
                    plan: checked.normalizedPlan ?? data.plan,
                    normalizedMetadata: checked.policy.derivedMetadata,
                    validation: authorizationMode === 'policy' || authorizationMode === 'hybrid'
                        ? checked.validation : data.validation,
                    policy: checked.policy } as NaturalResult;
                if (mode === 'without-examples') pair.without = result;
                else pair.withExamples = result;
            } catch (error) {
                if (run !== generation.current) return;
                pair.error = `${pair.error ? pair.error + ' ' : ''}${mode}: ${error instanceof Error ? error.message : 'Model unavailable.'}`;
            }
        }
        if (run !== generation.current) return;
        setComparisons(previous => ({ ...previous, [turn.id]: pair }));
        setHumanReviews(previous => Object.fromEntries(Object.entries(previous)
            .filter(([key]) => !key.startsWith(`${turn.id}:`))));
        setMessage(pair.error ? `${pair.error} Authored baseline remains available.`
            : 'Both AI proposals are unverified drafts. Review them before using them as examples.');
        setBusy(false);
        busyRef.current = false; pendingAbort.current = null;
    }

    async function importDataset(file: File | undefined) {
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = parseLabExamples(text);
            if (!parsed.length) throw new TypeError('No compatible reviewed examples found.');
            const merged = mergeLabExamples(reviewed, parsed);
            localStorage.setItem(NPC_LAB_STORAGE_KEY, JSON.stringify(merged));
            setReviewed(merged);
            setMessage(`Imported ${parsed.length} compatible reviewed examples; ${merged.length} stored locally.`);
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Import failed.'); }
    }

    function checkRewrite(turn: ScreenTurn, result: NaturalResult | undefined, review: LabExample | null) {
        const index = conversation.findIndex(item => item.id === turn.id);
        const prefix = conversation.slice(0, index);
        const histories = continuousHistories(prefix);
        const focusTurns = continuous ? deriveLabConversationTrust(prefix).focusTurns
            : arthurAuthorizedFocusTurns(histories.authored);
        return validateLabRewrite(authorizationMode, turn.question, result, review,
            histories.authored,
            continuous ? histories.experimental : histories.authored,
            focusTurns, arthurLabPolicyState(deriveLabConversationTrust(prefix).disclosedIds));
    }

    function humanReviewContext(turn: ScreenTurn) {
        const prefix = conversation.slice(0, conversation.findIndex(item => item.id === turn.id));
        const histories = continuousHistories(prefix);
        const focusTurns = continuous ? deriveLabConversationTrust(prefix).focusTurns
            : arthurAuthorizedFocusTurns(histories.authored);
        return { prefix, authored: histories.authored,
            experimental: continuous ? histories.experimental : histories.authored,
            focusTurns, state: arthurLabPolicyState(deriveLabConversationTrust(prefix).disclosedIds) };
    }

    function startHumanReview(turn: ScreenTurn, arm: 'B' | 'C', result: NaturalResult) {
        const key = `${turn.id}:${arm}`;
        if (humanReviews[key]) return;
        const context = humanReviewContext(turn);
        setHumanReviews(previous => ({ ...previous, [key]: initialLabReview(turn.id, arm,
            turn.question, context.experimental, authorizationMode, result,
            context.focusTurns, new Date().toISOString()) }));
    }

    function editHumanReview(key: string, change: Partial<LabHumanReviewRecord>, invalidate = false) {
        const turnId = key.slice(0, key.lastIndexOf(':'));
        const index = conversation.findIndex(item => item.id === turnId);
        if (index >= 0 && conversation[index].selected?.humanReviewKey === key) {
            setConversation(previous => previous.map((item, itemIndex) => itemIndex >= index
                ? { ...item, selected: null, trust: null } : item));
            setComparisons(previous => Object.fromEntries(Object.entries(previous).filter(([id]) =>
                !conversation.slice(index + 1).some(item => item.id === id))));
        }
        setHumanReviews(previous => {
            const current = previous[key]; if (!current) return previous;
            return { ...previous, [key]: invalidate ? { ...current, ...change, correctedValidation: null,
                correctedPolicy: null, remainingObjections: current.originalObjections,
                resolvedObjections: [], overrideUsed: false, overrideAcknowledged: false,
                knowledgeConfirmed: false, selectedContinuation: false,
                outcome: 'review-incomplete', reviewedExampleEligible: false }
                : { ...current, ...change, outcome: current.outcome === 'human-rejected'
                    ? 'review-incomplete' : current.outcome } };
        });
    }

    function decideHumanReview(key: string, action: 'reject' | 'override') {
        const record = humanReviews[key]; if (!record) return;
        try {
            if (action === 'override' && !window.confirm(
                'Continue experimentally despite the remaining validator objections? This will not authorize facts, leads, effects, or reviewed examples.')) return;
            const decided = decideLabHumanReview(record, action, new Date().toISOString());
            setHumanReviews(previous => ({ ...previous, [key]: decided }));
            setMessage(action === 'override' ? 'Developer disagreement recorded. Select its continuation separately.'
                : 'Human rejection recorded.');
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Review is incomplete.'); }
    }

    function chooseHumanReview(turn: ScreenTurn, key: string, reviewedRecord?: LabHumanReviewRecord) {
        if (busyRef.current) return;
        const index = conversation.findIndex(item => item.id === turn.id);
        const record = reviewedRecord ?? humanReviews[key]; const pair = comparisons[turn.id];
        if (index < 0 || !record || !pair?.contextUsed
            || JSON.stringify(pair.contextUsed) !== JSON.stringify(continuousHistories(conversation.slice(0, index)).experimental)) {
            setMessage('The comparison context changed. Recompare before selecting this human review.'); return;
        }
        try {
            const selected = selectLabHumanContinuation(record);
            const prefix = conversation.slice(0, index);
            const focus = resolveNpcFocus(arthurPolicyProfile, turn.question,
                deriveLabConversationTrust(prefix).focusTurns);
            const ids = record.correctedPolicy?.authorizedKnowledgeIds ?? [];
            const social = !ids.length && !selected.knowledgeIds.length
                && !record.correctedPolicy?.subjectId && record.correctedPolicy?.generatedProseStatus !== 'flagged';
            const trust: LabTrustedSelection | null = selected.origin !== 'human-override'
                && (ids.length || social) ? {
                    prefixSignature: labPrefixSignature(prefix), selectedText: selected.text,
                    focusId: social ? null : record.correctedPolicy?.focus.focusId ?? focus.focusId,
                    subjectId: record.correctedPolicy?.subjectId ?? null,
                    authorizedKnowledgeIds: ids, verifiedKnowledgeIds: ids,
                    source: 'human-reviewed', ...(social ? { continuity: 'social' as const } : {}) } : null;
            setConversation(previous => previous.map((item, itemIndex) => itemIndex === index
                ? { ...item, selected, trust }
                : itemIndex > index ? { ...item, selected: null, trust: null } : item));
            setComparisons(previous => Object.fromEntries(Object.entries(previous).filter(([id]) =>
                !conversation.slice(index + 1).some(item => item.id === id))));
            setHumanReviews(previous => ({ ...previous, [key]: { ...record, selectedContinuation: true } }));
            setMessage(selected.origin === 'human-override'
                ? 'Human override selected. Text continues experimentally; focus, facts, leads, and effects stay untrusted.'
                : selected.reviewStatus === 'human-approved'
                    ? 'Original AI response approved unchanged. This does not independently verify its prose or approve retrieval.'
                    : `Human ${record.changeKind ?? 'wording'} correction selected after policy re-evaluation. It is not an approved retrieval example.`);
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Review cannot continue.'); }
    }

    function choose(turn: ScreenTurn, origin: SelectionOrigin, reviewId?: string) {
        if (busyRef.current) return;
        const index = conversation.findIndex(item => item.id === turn.id);
        if (index < 0) return;
        const prefix = conversation.slice(0, index);
        const pair = comparisons[turn.id];
        if (origin !== 'A' && (!pair?.contextUsed
            || JSON.stringify(pair.contextUsed) !== JSON.stringify(continuousHistories(prefix).experimental))) {
            setMessage('Earlier continuation changed. Recompare B/C before selecting this response.');
            return;
        }
        const result = origin === 'B' ? pair?.without : origin === 'C' ? pair?.withExamples : null;
        const candidate = result ? { plan: result.plan, validation: result.validation } : null;
        const exampleId = reviewId ?? (origin === 'B' ? `${turn.id}:ai-without-examples`
            : `${turn.id}:ai-with-examples`);
        const review = reviewed.find(item => item.id === exampleId) ?? null;
        const rewriteValidation = origin === 'rewrite'
            ? checkRewrite(turn, pair?.without && exampleId.endsWith('without-examples') ? pair.without
                : pair?.withExamples, review) : null;
        if (origin === 'rewrite' && rewriteValidation?.validation.status !== 'structured-valid-unverified-prose') {
            setMessage(`Reviewed rewrite cannot continue: ${rewriteValidation?.validation.reason ?? 'No current comparison.'}`);
            return;
        }
        const outcome = selectLabResponse(origin, turn.reply.response, candidate, review,
            acknowledged[`${turn.id}:${origin}`] === true, turn.reply.plan.knowledgeIds,
            turn.reply.plan.leadIds, rewriteValidation?.validation);
        if (!outcome.selection) { setMessage(outcome.reason); return; }
        const selected = outcome.selection;
        const trustedPrefix = deriveLabConversationTrust(prefix);
        const focus = resolveNpcFocus(arthurPolicyProfile, turn.question, trustedPrefix.focusTurns);
        const hybridSubject = origin === 'A'
            ? hybridConversationalSubject(turn.question, arthurHybridSubjects,
                trustedPrefix.focusTurns[trustedPrefix.focusTurns.length - 1]?.subjectId ?? null)
            : result?.policy?.subjectId ?? null;
        const approvedReview = review && ['approved', 'rewritten'].includes(review.status)
            && review.review.factual === 'pass' && review.finalResponse === selected.text
            && (review.reviewedKnowledgeIds ?? review.knowledgeIds).every(id => selected.knowledgeIds.includes(id));
        const source = origin === 'A' ? 'authored'
            : approvedReview ? 'human-reviewed' : 'acknowledged-unverified';
        const authorizedKnowledgeIds = origin === 'A' ? selected.knowledgeIds.filter(id =>
            arthurPolicyProfile.knowledge.some(entry => entry.id === id))
            : origin === 'rewrite' ? review?.reviewedKnowledgeIds ?? []
                : result?.policy?.authorizedKnowledgeIds ?? selected.knowledgeIds;
        const selectedClarification = origin === 'A' && turn.reply.plan.responseId === 'clarification'
            && turn.reply.validation === 'authorized-template' && selected.knowledgeIds.length === 0;
        const selectedSocial = authorizationMode === 'hybrid' && (origin === 'B' || origin === 'C')
            && result?.validation.status === 'structured-valid-unverified-prose'
            && result.policy?.subjectId === null && result.policy?.generatedProseStatus !== 'flagged'
            && selected.knowledgeIds.length === 0 && selected.leadIds.length === 0;
        const trust: LabTrustedSelection | null = selectedClarification
            ? { prefixSignature: labPrefixSignature(prefix), selectedText: selected.text,
                focusId: null, authorizedKnowledgeIds: [], verifiedKnowledgeIds: [],
                source: 'authored', continuity: 'clarification' }
            : selectedSocial ? { prefixSignature: labPrefixSignature(prefix), selectedText: selected.text,
                focusId: null, subjectId: null, authorizedKnowledgeIds: [], verifiedKnowledgeIds: [],
                source, continuity: 'social' }
            : (focus.focusId || hybridSubject)
            && (origin === 'A' && turn.reply.validation === 'authorized-template'
                || origin === 'rewrite' && approvedReview
                || (origin === 'B' || origin === 'C') && selected.knowledgeIds.length
                    && result?.validation.status === 'structured-valid-unverified-prose')
            ? { prefixSignature: labPrefixSignature(prefix), selectedText: selected.text,
                focusId: authorizationMode === 'hybrid' && result?.policy?.focus.focusId
                    ? result.policy.focus.focusId : focus.focusId,
                subjectId: hybridSubject, authorizedKnowledgeIds,
                verifiedKnowledgeIds: source === 'acknowledged-unverified' ? []
                    : source === 'authored' ? authorizedKnowledgeIds
                        : review?.reviewedKnowledgeIds ?? review?.knowledgeIds ?? [], source }
            : null;
        setConversation(previous => previous.map((item, itemIndex) => itemIndex === index
            ? { ...item, selected, trust }
            : itemIndex > index ? { ...item, selected: null, trust: null } : item));
        setComparisons(previous => Object.fromEntries(Object.entries(previous).filter(([id]) =>
            !conversation.slice(index + 1).some(item => item.id === id))));
        setMessage(`${outcome.reason} Future questions will use the selected experimental replies.`);
    }

    function resetConversation() {
        generation.current += 1;
        pendingAbort.current?.abort(); pendingAbort.current = null;
        busyRef.current = false; setBusy(false);
        setConversation([]); setComparisons({}); setHumanReviews({}); setAcknowledged({}); setPreferences({});
        setActiveTurnId(null); setReviewTarget(null);
        setQuestion(''); setMessage('New conversation. Reviewed examples retained. Pending requests discarded.');
        setEdits({});
        try { localStorage.removeItem(NPC_LAB_SESSION_KEY); setSessionWritable(true); }
        catch { setMessage('New conversation started, but browser storage could not be cleared.'); }
    }

    function exportEvaluations() {
        const records: LabEvaluationRecord[] = conversation.map((turn, index) => {
            const pair = comparisons[turn.id];
            const currentExperimentalContext = continuousHistories(conversation.slice(0, index)).experimental;
            const selectedReviewId = turn.selected?.origin === 'B' ? `${turn.id}:ai-without-examples`
                : turn.selected?.origin === 'C' ? `${turn.id}:ai-with-examples`
                    : turn.selected?.reviewedExampleId ?? (turn.selected?.origin === 'A' ? turn.id : null);
            const forArm = (result: NaturalResult | undefined, id: string): LabEvaluationRecord['B'] => {
                const review = reviewed.find(item => item.id === id);
                return { response: result?.plan.response ?? null, model: result?.model ?? null,
                    origin: result?.origin ?? null, plan: result?.plan ?? null,
                    validation: result?.validation ?? null, review: review?.review ?? null,
                    reviewStatus: review?.status ?? null,
                    requestCount: result?.requestCount ?? null, requestLimit: result?.requestLimit ?? null,
                    retrievedExampleIds: result?.retrievedExampleIds ?? [], usage: result?.usage ?? null,
                    policy: result?.policy ?? null, serverValidation: result?.serverValidation ?? null,
                    rawPlan: result?.rawPlan ?? null,
                    normalizedMetadata: result?.normalizedMetadata ?? null };
            };
            return { turnId: turn.id, question: turn.question, authoredContext: pair?.authoredContext ?? turn.baselineContext,
                experimentalContext: pair?.contextUsed ?? turn.context,
                authoredResponse: turn.reply.response,
                B: forArm(pair?.without, `${turn.id}:ai-without-examples`),
                C: forArm(pair?.withExamples, `${turn.id}:ai-with-examples`),
                retrieval: pair?.retrieval ?? null,
                responsesDiffer: pair?.without && pair.withExamples
                    ? pair.without.plan.response.trim() !== pair.withExamples.plan.response.trim() : null,
                preference: preferences[turn.id]?.choice ?? null,
                explanation: preferences[turn.id]?.explanation ?? '',
                selection: turn.selected, timestamp: pair?.timestamp ?? turn.timestamp,
                contextMode: continuous ? 'continuous' : 'authored-baseline',
                effectiveContinuation: turn.selected?.origin ?? (continuous ? 'awaiting-selection' : 'A-fallback'),
                selectedHumanReviewStatus: reviewed.find(item => item.id === selectedReviewId)?.status ?? null,
                authorizationMode, selectedTrust: deriveLabConversationTrust(conversation.slice(0, index + 1)).turns[index],
                contextStale: continuous && !!pair?.contextUsed
                    && JSON.stringify(pair.contextUsed) !== JSON.stringify(currentExperimentalContext),
                currentExperimentalContext,
                humanReviews: (['B', 'C'] as const).map(arm => humanReviews[`${turn.id}:${arm}`]).filter(Boolean) };
        });
        const url = URL.createObjectURL(new Blob([formatLabEvaluation(records,
            labReviewMetrics(Object.values(humanReviews), reviewed.filter(item =>
                ['approved', 'rewritten'].includes(item.status) && item.review.factual === 'pass').length,
            records.flatMap(record => (['B', 'C'] as const).flatMap(arm => {
                const validation = humanReviews[`${record.turnId}:${arm}`]?.originalValidation
                    ?? record[arm].validation;
                return validation ? [validation] : [];
            }))))],
            { type: 'application/json;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url;
        link.download = 'dead-end-arthur-npc-lab-evaluation.json'; link.click(); URL.revokeObjectURL(url);
    }

    function exportDisagreements() {
        const records = Object.values(humanReviews).filter(record =>
            record.validatorAssessment === 'false-rejection' || record.validatorAssessment === 'false-acceptance'
            || record.overrideUsed);
        const url = URL.createObjectURL(new Blob([JSON.stringify({
            format: 'dead-end-npc-lab-validator-disagreements-v1', records }, null, 2) + '\n'],
        { type: 'application/json;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url;
        link.download = 'dead-end-arthur-validator-disagreements.json'; link.click(); URL.revokeObjectURL(url);
    }

    function selectReview(turn: ScreenTurn, arm: 'A' | 'B' | 'C') {
        setActiveTurnId(turn.id);
        setReviewTarget({ turnId: turn.id, arm });
        if (arm === 'A') setPreferences(previous => ({ ...previous, [turn.id]: {
            choice: null, explanation: previous[turn.id]?.explanation ?? '' } }));
        if (arm !== 'A') {
            setPreferences(previous => ({ ...previous, [turn.id]: {
                choice: arm, explanation: previous[turn.id]?.explanation ?? '' } }));
            const result = arm === 'B' ? comparisons[turn.id]?.without : comparisons[turn.id]?.withExamples;
            if (result) startHumanReview(turn, arm, result);
        }
    }

    function acceptReview(turn: ScreenTurn, arm: 'B' | 'C', interpretation?: 'suggested' | 'retained') {
        const key = `${turn.id}:${arm}`;
        const current = humanReviews[key];
        if (!current) return;
        const context = humanReviewContext(turn);
        const suggested = suggestedLabIntent(turn.question, context.focusTurns);
        const record: LabHumanReviewRecord = { ...current,
            correction: interpretation === 'suggested' && suggested
                ? { ...current.correction, questionKind: suggested as typeof current.correction.questionKind }
                : current.correction,
            factual: 'acceptable', conversational: 'acceptable', knowledgeConfirmed: true,
            validatorAssessment: current.originalValidation.status === 'rejected'
                ? 'false-rejection' : current.validatorAssessment };
        const checked = reEvaluateLabReview(record, context.authored, context.focusTurns,
            context.state, context.experimental, new Date().toISOString());
        setHumanReviews(previous => ({ ...previous, [key]: checked }));
        if (checked.outcome === 'human-corrected-system-accepted' || checked.outcome === 'human-approved-original') {
            chooseHumanReview(turn, key, checked);
        } else {
            setMessage(`The system still rejects this response: ${checked.correctedValidation?.reason ?? 'Unknown reason'}. You can reject it, revise the interpretation, or explicitly override for this Lab conversation.`);
        }
    }

    function rejectReview(key: string, feedback: string) {
        const current = humanReviews[key];
        if (!current) return;
        const decided = decideLabHumanReview({ ...current, explanation: feedback,
            factual: 'unacceptable', conversational: 'unacceptable',
            validatorAssessment: current.originalValidation.status === 'rejected' ? 'agree' : 'false-acceptance' },
        'reject', new Date().toISOString());
        setHumanReviews(previous => ({ ...previous, [key]: decided }));
        setPreferences(previous => {
            const prior = previous[current.turnId];
            return prior?.choice === current.arm ? { ...previous,
                [current.turnId]: { ...prior, choice: null } } : previous;
        });
        setMessage('Response rejected. Choose another candidate or edit this one.');
    }

    function approveHumanExample(turn: ScreenTurn, arm: 'B' | 'C') {
        const key = `${turn.id}:${arm}`;
        const record = humanReviews[key];
        const result = arm === 'B' ? comparisons[turn.id]?.without : comparisons[turn.id]?.withExamples;
        if (!record || !result || !['human-corrected-system-accepted', 'human-approved-original'].includes(record.outcome)
            || record.correctedValidation?.status !== 'structured-valid-unverified-prose'
            || record.correctedPolicy?.generatedProseStatus === 'flagged'
            || !record.knowledgeConfirmed || record.overrideUsed) return;
        if (!window.confirm('Add this human-reviewed wording as a style example? Automated checks cannot independently verify every factual claim.')) return;
        const reviewId = `${turn.id}:${arm === 'B' ? 'ai-without-examples' : 'ai-with-examples'}`;
        const corrected = record.correction.response !== result.plan.response;
        const reply: LabReply = { response: result.plan.response, mode: 'live',
            validation: 'unverified-model-draft', reason: result.validation.reason,
            plan: { responseId: 'clarification', knowledgeIds: result.plan.knowledgeIds,
                leadIds: result.plan.leadIds }, unverifiedDraft: result.plan.response };
        try {
            const example = reviewLabTurn(reviewId, turn.question, comparisons[turn.id]?.contextUsed ?? turn.context,
                reply, corrected ? 'rewritten' : 'approved', corrected ? record.correction.response : '',
                record.explanation, new Date().toISOString(),
                { factual: 'pass', conversational: 'pass', useful: 'pass' },
                { intendedMeaning: record.correction.meaning, intendedPurpose: record.correction.purpose,
                    behaviorNotes: '', reviewedKnowledgeIds: record.correction.knowledgeIds,
                    reviewedLeadIds: [], reviewedContext: null,
                    experimentArm: arm === 'B' ? 'ai-without-examples' : 'ai-with-examples',
                    generationOrigin: result.origin });
            const next = [...reviewed.filter(item => item.id !== reviewId), example];
            localStorage.setItem(NPC_LAB_STORAGE_KEY, JSON.stringify(next));
            setReviewed(next);
            setMessage('Human-reviewed style example saved. Its prose is not independently verified; future C requests may retrieve it.');
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not approve example.'); }
    }

    function reviewArea(turn: ScreenTurn, arm: 'A' | 'B' | 'C') {
        if (arm === 'A') return <section style={{ ...surface, marginTop: 14 }} aria-label="Response review">
            <h3>Review A · Authored baseline</h3>
            <p style={{ whiteSpace: 'pre-wrap', fontSize: '1.15rem' }}>{turn.reply.response}</p>
            <p>Authored response. Selecting it continues the experimental transcript; it does not approve a retrieval example.</p>
            <button type="button" onClick={() => choose(turn, 'A')}>Accept and continue with A</button>
            <details><summary>Authored response diagnostics</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {JSON.stringify({ reply: turn.reply, context: turn.baselineContext }, null, 2)}</pre></details>
        </section>;
        const result = arm === 'B' ? comparisons[turn.id]?.without : comparisons[turn.id]?.withExamples;
        if (!result) return null;
        const key = `${turn.id}:${arm}`;
        const record = humanReviews[key];
        if (!record) return <section style={{ ...surface, marginTop: 14 }} aria-label="Response review">
            <h3>Review {arm}</h3><p>Opening review…</p></section>;
        const context = humanReviewContext(turn);
        const suggested = suggestedLabIntent(turn.question, context.focusTurns);
        const suggestedDiffers = suggested && suggested !== record.correction.questionKind;
        const remaining = record.correctedValidation?.status === 'rejected';
        const priorExampleId = `${turn.id}:${arm === 'B' ? 'ai-without-examples' : 'ai-with-examples'}`;
        const approvedExample = reviewed.find(item => item.id === priorExampleId);
        const availableKnowledge = arthurLabKnowledge.filter(entry => !['prohibited-claim', 'restricted', 'unspecified'].includes(entry.kind));
        const selectedKnowledge = availableKnowledge.filter(entry => record.correction.knowledgeIds.includes(entry.id));
        const search = knowledgeSearch.trim().toLowerCase();
        const otherKnowledge = availableKnowledge.filter(entry => !record.correction.knowledgeIds.includes(entry.id)
            && (entry.id.toLowerCase().includes(search) || entry.statement.toLowerCase().includes(search)));
        const updateCorrection = (patch: Partial<typeof record.correction>) => editHumanReview(key,
            { correction: { ...record.correction, ...patch } }, true);
        const diagnostic = record.remainingObjections[0] ?? record.originalObjections[0];
        return <section style={{ ...surface, marginTop: 14, borderColor: '#c4a779' }} aria-label="Response review">
            <h3>Review {arm} · {arm === 'B' ? 'AI without examples' : 'AI with examples'}</h3>
            <p role="status"><strong>{record.outcome === 'human-accepted-validator-disagreement'
                ? 'Human accepted — validator disagreement' : record.outcome === 'human-approved-original'
                    ? 'Original response approved — wording unchanged' : record.outcome === 'human-corrected-system-accepted'
                    ? `Human ${record.changeKind ?? 'historical'} correction — system accepted` : record.outcome === 'human-rejected'
                        ? 'Human rejected' : record.originalValidation.status === 'rejected'
                            ? `System rejected — ${record.originalObjections[0]?.kind.replace(/-/g, ' ') ?? 'validation'}`
                            : 'System accepted — generated wording unverified'}</strong></p>
            {record.originalValidation.status === 'rejected' && <p style={{ background: '#372b25', padding: 10 }}>
                <strong>Why the draft was rejected:</strong>{' '}
                {record.originalObjections[0]?.kind === 'intent-classification'
                    ? 'The model interpreted the question differently from the independent story rules.'
                    : record.originalObjections[0]?.category === 'narrative-permission'
                        ? 'The proposed response uses information Arthur is not authorized to disclose here.'
                        : record.originalObjections[0]?.kind === 'unresolved-focus'
                            ? 'The question does not establish a clear subject for this reply.'
                            : 'The proposed response did not pass the current local checks.'}
                {suggestedDiffers && <> The engine suggests <strong>{suggested}</strong> for this question;
                    the model proposed <strong>{record.originalPlan.questionKind}</strong>.</>}</p>}
            <label style={{ display: 'block' }}>Arthur's response
                <textarea aria-label="Arthur's response" value={record.correction.response} rows={3}
                    onChange={event => updateCorrection({ response: event.target.value })}
                    style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 5,
                        background: '#efe4cf', color: '#18252a', font: '1.05rem/1.5 system-ui', padding: 10 }} /></label>
            <p style={{ fontSize: '.9rem' }}>Accepting confirms that this wording preserves the selected meaning and facts
                ({record.correction.knowledgeIds.length ? `${record.correction.knowledgeIds.length} selected` : 'none selected'}).
                Local policy re-evaluation runs before continuation. This does not approve a reviewed example.</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" onClick={() => acceptReview(turn, arm)}>
                    {record.originalValidation.status === 'rejected' && !record.correctedValidation
                        ? 'Keep proposed interpretation and challenge rejection'
                        : 'Accept wording and selected facts; continue'}</button>
                {suggestedDiffers && <button type="button" onClick={() => acceptReview(turn, arm, 'suggested')}>
                    Apply suggested interpretation and re-evaluate</button>}
                <button type="button" onClick={() => rejectReview(key, record.explanation)}>Reject response</button>
            </div>
            {record.outcome === 'human-rejected' && <p>Choose another candidate above, or revise this wording.</p>}
            {record.correctedValidation && <p><strong>Local re-evaluation:</strong> {record.correctedValidation.status}.
                {' '}{record.correctedValidation.reason}</p>}
            {remaining && <div style={{ borderLeft: '3px solid #dfae72', paddingLeft: 12 }}>
                <h4>Validator disagreement · development-only override</h4>
                <p>{diagnostic?.reason}. Overriding continues with dialogue text only: no trusted focus, facts,
                    leads, effects, or retrieval approval.</p>
                <label style={{ display: 'block' }}>Suggested diagnostic explanation (editable)
                    <textarea value={record.explanation} rows={2} onChange={event => editHumanReview(key,
                        { explanation: event.target.value })} style={{ display: 'block', width: '100%' }} /></label>
                <label style={{ display: 'block' }}>Suspected validator defect
                    <textarea value={record.suspectedDefect} rows={2} onChange={event => editHumanReview(key,
                        { suspectedDefect: event.target.value })} style={{ display: 'block', width: '100%' }} /></label>
                <button type="button" onClick={() => editHumanReview(key, {
                    explanation: record.explanation || `For this Lab test, I consider the response acceptable despite: ${diagnostic?.reason ?? record.correctedValidation?.reason}`,
                    suspectedDefect: record.suspectedDefect || `${diagnostic?.kind ?? 'Validator'} disagreement between the proposed interpretation and independent policy check.`
                })}>Use diagnostic summary as draft</button><br />
                <label><input type="checkbox" checked={record.overrideAcknowledged}
                    onChange={event => editHumanReview(key, { overrideAcknowledged: event.target.checked })} />
                    I acknowledge the remaining objection and untrusted continuation.</label><br />
                <button type="button" onClick={() => decideHumanReview(key, 'override')}>
                    Confirm development-only override</button>
            </div>}
            {record.outcome === 'human-accepted-validator-disagreement' && <button type="button"
                onClick={() => chooseHumanReview(turn, key)}>Continue with human override</button>}
            {['human-corrected-system-accepted', 'human-approved-original'].includes(record.outcome) && !turn.selected?.humanReviewKey &&
                <button type="button" onClick={() => chooseHumanReview(turn, key)}>Continue with reviewed response</button>}
            {['human-corrected-system-accepted', 'human-approved-original'].includes(record.outcome) && <div style={{ marginTop: 12 }}>
                <button type="button" disabled={!!approvedExample} onClick={() => approveHumanExample(turn, arm)}>
                    {approvedExample ? 'Approved as reviewed example' : 'Approve separately as reviewed example'}</button>
                <small> Optional. Preference and continuation never grant retrieval eligibility.</small></div>}
            <label style={{ display: 'block', marginTop: 12 }}>Optional feedback
                <textarea value={record.explanation} rows={2}
                    onChange={event => editHumanReview(key, { explanation: event.target.value })}
                    style={{ display: 'block', width: '100%' }} /></label>
            <details style={{ marginTop: 12 }}><summary>Advanced diagnostics and interpretation</summary>
                <p>Original automated decision remains {record.originalValidation.status}: {record.originalValidation.reason}.
                    Human assessment: factual {record.factual}, conversational {record.conversational};
                    validator {record.validatorAssessment}. Original and corrected decisions are exported separately.</p>
                <label>Intended meaning<textarea value={record.correction.meaning} rows={2}
                    onChange={event => updateCorrection({ meaning: event.target.value })}
                    style={{ display: 'block', width: '100%' }} /></label>
                <label>Question kind <select value={record.correction.questionKind} onChange={event => updateCorrection({
                    questionKind: event.target.value as typeof record.correction.questionKind })}>
                    {LAB_QUESTION_KINDS.map(kind => <option key={kind}>{kind}</option>)}</select></label>{' '}
                <label>Purpose <select value={record.correction.purpose} onChange={event => updateCorrection({
                    purpose: event.target.value as typeof record.correction.purpose })}>
                    {LAB_PURPOSES.map(purpose => <option key={purpose}>{purpose}</option>)}</select></label>
                <p>Independent focus: {resolveNpcFocus(arthurPolicyProfile, turn.question, context.focusTurns).focusId ?? 'unresolved'}.</p>
                <fieldset><legend>Selected authored knowledge</legend>
                    {selectedKnowledge.length ? selectedKnowledge.map(entry => <label key={entry.id} style={{ display: 'block' }}>
                        <input type="checkbox" checked onChange={() => updateCorrection({ knowledgeIds:
                            record.correction.knowledgeIds.filter(id => id !== entry.id) })} />
                        {entry.statement} <small>({entry.id})</small></label>) : <p>No knowledge selected.</p>}
                    <label>Find more knowledge <input value={knowledgeSearch}
                        onChange={event => setKnowledgeSearch(event.target.value)} /></label>
                    {search && <div style={{ maxHeight: 180, overflowY: 'auto' }}>{otherKnowledge.map(entry =>
                        <label key={entry.id} style={{ display: 'block' }}><input type="checkbox"
                            onChange={() => updateCorrection({ knowledgeIds: [...record.correction.knowledgeIds, entry.id] })} />
                            {entry.statement} <small>({entry.id})</small></label>)}</div>}
                </fieldset>
                <fieldset><legend>Prior-turn references</legend>{record.context.map((item, index) =>
                    <label key={index} style={{ display: 'block' }}><input type="checkbox"
                        checked={record.correction.contextReferences.includes(index)}
                        onChange={event => updateCorrection({ contextReferences: event.target.checked
                            ? [...record.correction.contextReferences, index].sort((a, b) => a - b)
                            : record.correction.contextReferences.filter(value => value !== index) })} />
                        Turn {index + 1}: {item.player}</label>)}</fieldset>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify({
                    originalRawPlan: record.originalRawPlan, normalizedPlan: record.originalPlan,
                    originalPolicy: record.originalPolicy, originalObjections: record.originalObjections,
                    correctedPolicy: record.correctedPolicy, remainingObjections: record.remainingObjections,
                    resolvedObjections: record.resolvedObjections, retrieval: comparisons[turn.id]?.retrieval,
                    usage: result.usage, requestCount: result.requestCount }, null, 2)}</pre>
            </details>
        </section>;
    }

    const trustedConversation = deriveLabConversationTrust(conversation);
    const humanMetrics = labReviewMetrics(Object.values(humanReviews), reviewed.filter(item =>
        ['approved', 'rewritten'].includes(item.status) && item.review.factual === 'pass').length,
    Object.entries(comparisons).flatMap(([turnId, pair]) => (['B', 'C'] as const).flatMap(arm => {
        const result = arm === 'B' ? pair.without : pair.withExamples;
        return result ? [humanReviews[`${turnId}:${arm}`]?.originalValidation ?? result.validation] : [];
    })));
    const activeTurn = conversation.find(turn => turn.id === activeTurnId) ?? conversation[conversation.length - 1];
    const activePair = activeTurn ? comparisons[activeTurn.id] : undefined;
    const activeArm = activeTurn && reviewTarget && reviewTarget.turnId === activeTurn.id ? reviewTarget.arm : null;
    function candidateStatus(turn: ScreenTurn, arm: 'B' | 'C', result: NaturalResult | undefined) {
        const review = humanReviews[`${turn.id}:${arm}`];
        if (review?.outcome === 'human-accepted-validator-disagreement')
            return 'Human accepted — validator disagreement';
        if (review?.outcome === 'human-approved-original')
            return 'Original response approved — wording unchanged';
        if (review?.outcome === 'human-corrected-system-accepted')
            return `Human ${review.changeKind ?? 'historical'} correction — system accepted`;
        if (review?.outcome === 'human-rejected') return 'Human rejected';
        if (result?.validation.status === 'rejected')
            return `System rejected — ${review?.originalObjections[0]?.kind.replace(/-/g, ' ') ?? 'review needed'}`;
        return result ? 'System accepted — generated wording unverified' : 'Not generated';
    }
    function candidate(turn: ScreenTurn, arm: 'A' | 'B' | 'C', response: string | undefined,
        status: string) {
        return <section style={{ ...surface, minWidth: 0, borderColor: activeArm === arm ? '#d9ba7d' : '#6d7670' }}
            aria-label={arm === 'A' ? 'Authored baseline' : arm === 'B' ? 'AI without reviewed examples' : 'AI with reviewed examples'}>
            <h3 style={{ margin: '0 0 8px' }}>{arm} · {arm === 'A' ? 'Authored baseline'
                : arm === 'B' ? 'AI without examples' : 'AI with examples'}</h3>
            <p style={{ whiteSpace: 'pre-wrap', fontSize: '1.08rem', minHeight: 80, margin: '8px 0 14px' }}>
                {response ?? 'No draft yet. Enable live requests to compare.'}</p>
            <p style={{ fontSize: '.86rem', color: '#d4c8b1' }}>{status}</p>
            <button type="button" disabled={!response || busy} onClick={() => selectReview(turn, arm)}>
                Review {arm}</button>
        </section>;
    }
    return <main style={{ minHeight: '100vh', boxSizing: 'border-box', background: '#101b1e', color: '#eee4d3',
        font: '16px/1.5 system-ui, sans-serif', padding: 'clamp(12px, 2vw, 26px)' }}>
        <div style={{ maxWidth: 1180, margin: 'auto' }}>
            <h1 style={{ margin: '0 0 6px' }}>NPC Lab · Arthur Finch</h1>
            <p style={{ marginTop: 0 }}>Development-only dialogue comparison. Model drafts are not playable testimony.</p>
            <section style={surface} aria-label="Session controls">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px', alignItems: 'center' }}>
                    <span><strong>NPC:</strong> Arthur Finch</span>
                    <span><strong>Authorization:</strong> {authorizationMode}</span>
                    <span><strong>Conversation:</strong> {continuous ? 'continuous' : 'baseline only'}</span>
                    <span><strong>Model:</strong> {live ? 'LIVE requests enabled' : 'OFFLINE · no provider requests'}</span>
                    <span><strong>Remaining request budget:</strong> {!live ? 'inactive while offline' : activePair?.withExamples
                        ? Math.max(0, activePair.withExamples.requestLimit - activePair.withExamples.requestCount)
                        : activePair?.without
                            ? Math.max(0, activePair.without.requestLimit - activePair.without.requestCount)
                            : 'shown after first request'}</span>
                    <span><strong>Reviewed examples:</strong> {reviewed.length}</span>
                </div>
                <label style={{ display: 'block', marginTop: 10 }}><input type="checkbox" checked={live}
                    onChange={event => setLive(event.target.checked)} /> Enable live model requests for this page</label>
                <details style={{ marginTop: 8 }}><summary>Session settings, management, and exports</summary>
                    <label style={{ display: 'block', marginTop: 10 }}>Experimental authorization mode{' '}
                        <select aria-label="Experimental authorization mode" value={authorizationMode}
                            disabled={conversation.length > 0}
                            onChange={event => setAuthorizationMode(event.target.value as LabAuthorizationMode)}>
                            <option value="legacy">Legacy Arthur authorization</option>
                            <option value="shadow">Legacy authority with policy diagnostics</option>
                            <option value="policy">Reusable policy for migrated topics</option>
                            <option value="hybrid">Hybrid semantic authorization (Lab only)</option>
                        </select></label>
                    <label style={{ display: 'block', margin: '10px 0' }}><input type="checkbox" checked={continuous}
                        disabled={conversation.length > 0} onChange={event => setContinuous(event.target.checked)} />
                        Continuous conversation (select a response before the next question)</label>
                    <p>Mode is fixed during a conversation. Live requests are always off after refresh.</p>
                    <button type="button" onClick={resetConversation}>New conversation</button>{' '}
                    <button type="button" onClick={() => {
                        if (window.confirm('Clear the saved Lab conversation and evaluation history? Reviewed examples will stay.'))
                            resetConversation();
                    }}>Clear saved Lab session</button>{' '}
                    <button type="button" disabled={!reviewed.length} onClick={() => downloadDataset(reviewed)}>
                        Export {reviewed.length} reviewed examples</button>{' '}
                    <button type="button" disabled={!conversation.length} onClick={exportEvaluations}>
                        Export evaluation JSON</button>{' '}
                    {archivedSession && <button type="button" onClick={() => {
                        const url = URL.createObjectURL(new Blob([archivedSession],
                            { type: 'application/json;charset=utf-8' }));
                        const link = document.createElement('a'); link.href = url;
                        link.download = 'dead-end-archived-npc-lab-session.json'; link.click();
                        URL.revokeObjectURL(url);
                    }}>Export preserved Lab session</button>}{' '}
                    <button type="button" disabled={!Object.values(humanReviews).some(record =>
                        record.overrideUsed || record.validatorAssessment === 'false-rejection'
                        || record.validatorAssessment === 'false-acceptance')}
                        onClick={exportDisagreements}>Export validator disagreements</button>{' '}
                    <label>Import reviewed JSON <input type="file" accept=".json,application/json"
                        onChange={event => { void importDataset(event.target.files?.[0]); event.target.value = ''; }} /></label>
                    <details><summary>Human review and validator metrics</summary>
                        <p>Original accepted {humanMetrics.originalAccepted}; original rejected {humanMetrics.originalRejected};
                            human acceptable {humanMetrics.humanAcceptable}; re-evaluated accepted {humanMetrics.reEvaluatedAccepted};
                            overrides {humanMetrics.overrides}; possible false rejections {humanMetrics.humanFalseRejections};
                            assessed decisions {humanMetrics.assessedValidatorDecisions}; approved examples {humanMetrics.approvedExamples}.
                            Corrected candidates and overrides never increase original acceptance.</p>
                    </details>
                    <p>Knowledge profile: {ARTHUR_LAB_KNOWLEDGE_VERSION}.</p>
                </details>
            </section>
            {!conversation.length && <>
                <button type="button" style={{ marginTop: 12 }} onClick={() => loadDocumentedGuestInquiry()}>
                    Load documented guest inquiry for offline review</button>{' '}
                <button type="button" onClick={() => loadDocumentedGuestInquiry(true)}>
                    Load incompatible review fixture</button>
            </>}
            <form onSubmit={event => { event.preventDefault(); void ask(); }} style={{ ...surface, marginTop: 14 }}>
                <label htmlFor="npc-lab-question"><strong>Ask Arthur</strong></label>
                <textarea id="npc-lab-question" value={question} maxLength={NPC_LAB_MAX_QUESTION} rows={2}
                    onChange={event => setQuestion(event.target.value)}
                    onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault(); void ask(); } }}
                    style={{ display: 'block', width: '100%', boxSizing: 'border-box', margin: '6px 0',
                        background: '#efe4cf', color: '#18252a', font: '1rem/1.5 system-ui', padding: 8 }} />
                <button type="submit" disabled={busy || !question.trim() || continuous && conversation.some(turn => !turn.selected)}>
                    {busy ? 'Waiting…' : 'Ask'}</button>
                {continuous && conversation.some(turn => !turn.selected)
                    && <small> Select a response for the current turn before asking again.</small>}
                <p role="status" style={{ margin: '8px 0 0' }}>{message}</p>
            </form>
            <section style={{ ...surface, marginTop: 14 }} aria-label="Conversation history">
                <h2 style={{ marginTop: 0 }}>Conversation history <small>({conversation.length} turns)</small></h2>
                {!conversation.length && <p>No turns yet.</p>}
                <div style={{ maxHeight: 340, overflowY: 'auto' }}>
                    {conversation.map((turn, index) => <article key={turn.id}
                        style={{ borderTop: '1px solid #526063', padding: '7px 0' }}>
                        <p style={{ margin: '2px 0', whiteSpace: 'pre-wrap' }}><strong>{index + 1}. Kane:</strong> {turn.question}</p>
                        <p style={{ margin: '2px 0', whiteSpace: 'pre-wrap' }}><strong>Arthur
                            {turn.selected ? ` (${turn.selected.origin})` : continuous ? ' (not selected)' : ' (A fallback)'}:</strong>{' '}
                            {turn.selected?.text ?? (continuous ? 'Awaiting response selection' : turn.reply.response)}</p>
                        <details><summary>Previous comparison and review details</summary>
                            <button type="button" onClick={() => { setActiveTurnId(turn.id); setReviewTarget(null); }}>
                                Open this turn</button>
                            <p>Authored: {turn.reply.response}</p>
                            <p>B: {comparisons[turn.id]?.without?.plan.response ?? 'none'}</p>
                            <p>C: {comparisons[turn.id]?.withExamples?.plan.response ?? 'none'}</p>
                            {authorizationMode === 'hybrid' && <p>Hybrid safe rendering (B):{' '}
                                {comparisons[turn.id]?.without?.policy?.renderedText ?? 'No authorized rendering'}<br />
                                Generated draft remains unverified and available above for review.</p>}
                            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify({
                                selected: turn.selected, trust: trustedConversation.turns[index],
                                B: humanReviews[`${turn.id}:B`], C: humanReviews[`${turn.id}:C`]
                            }, null, 2)}</pre>
                        </details>
                    </article>)}
                </div>
            </section>
            {activeTurn && <section style={{ marginTop: 14 }} aria-label="Active response comparison">
                <h2 style={{ margin: '0 0 8px' }}>Current comparison · Kane: {activeTurn.question}</h2>
                {continuous && <p style={{ margin: '0 0 8px' }}>Selected continuation: {activeTurn.selected
                    ? `${activeTurn.selected.origin} · ${activeTurn.selected.reviewStatus}` : 'none yet'}.</p>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 10 }}>
                    {candidate(activeTurn, 'A', activeTurn.reply.response, 'Authored response')}
                    {candidate(activeTurn, 'B', activePair?.without?.plan.response,
                        candidateStatus(activeTurn, 'B', activePair?.without))}
                    {candidate(activeTurn, 'C', activePair?.withExamples?.plan.response,
                        candidateStatus(activeTurn, 'C', activePair?.withExamples))}
                </div>
                {authorizationMode === 'hybrid' && (activePair?.without || activePair?.withExamples) &&
                    <div><p>Authored safe rendering — B: {activePair?.without?.policy?.renderedText ?? 'none authorized'};
                        C: {activePair?.withExamples?.policy?.renderedText ?? 'none authorized'}.
                        The B/C prose above remains a separate unverified draft.</p>
                        <p>Draft metadata gaps — B: {activePair?.without?.policy?.metadataGaps?.join(' ') || 'none detected'};
                            C: {activePair?.withExamples?.policy?.metadataGaps?.join(' ') || 'none detected'}.</p></div>}
                <button type="button" disabled={!live || busy} style={{ marginTop: 10 }}
                    onClick={() => { void compareNatural(activeTurn); }}>Compare B and C model drafts</button>
                {activePair?.error && <p role="alert">{activePair.error}</p>}
                {activeArm && reviewArea(activeTurn, activeArm)}
            </section>}
            <details style={{ ...surface, marginTop: 14 }}><summary>Authored knowledge and unresolved boundaries</summary>
                <ul>{arthurLabKnowledge.map(item => <li key={item.id}><strong>{item.id}</strong> · {item.kind}: {item.statement}
                    <br /><small>{item.source}</small></li>)}</ul>
            </details>
        </div>
    </main>;
}
