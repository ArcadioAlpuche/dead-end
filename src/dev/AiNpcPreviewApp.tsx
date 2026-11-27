import { useState } from 'react';
import { AI_NPC_PROMPTS } from './aiNpcPrototype.ts';
import { INVESTIGATION_PROMPTS } from './aiNpcInvestigation.ts';
import { appendComparison, formatComparisonHistory, summarizeIntentComparisons } from './comparisonHistory.ts';
import type { Comparison, ComparisonHistoryEntry } from './comparisonHistory.ts';
import { approvedVariantRegistry, createReviewBatch, decideVariant, formatVariantReviewHistory,
    reviseVariant } from './aiNpcVariantReview.ts';
import type { VariantReviewBatch } from './aiNpcVariantReview.ts';
import { variantStyleLabel } from './aiNpcVariantStyles.ts';
import { INTENT_TEST_PROMPTS } from './aiNpcIntentRecognition.ts';

const panel = { border: '1px solid #9b8665', borderRadius: 6, background: '#182b2e', padding: 18 };

export function AiNpcPreviewApp() {
    const [text, setText] = useState<string>(AI_NPC_PROMPTS[0]);
    const [mode, setMode] = useState<'social' | 'social-eval-mock' | 'investigative' | 'investigative-context'
        | 'investigative-intent' | 'investigative-eval-deterministic' | 'investigative-eval-mock' | 'variant-review'>('social');
    const [history, setHistory] = useState<readonly ComparisonHistoryEntry[]>([]);
    const [reviewBatches, setReviewBatches] = useState<readonly VariantReviewBatch[]>([]);
    const [conversationNumber, setConversationNumber] = useState(1);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [clearPending, setClearPending] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const presets = mode === 'social' || mode === 'social-eval-mock' ? AI_NPC_PROMPTS
        : mode === 'investigative-intent' || mode.startsWith('investigative-eval-') ? INTENT_TEST_PROMPTS : INVESTIGATION_PROMPTS;
    const intentMetrics = summarizeIntentComparisons(history);
    async function compare() {
        if (busy) return;
        setBusy(true); setError(''); setClearPending(false);
        try {
            const response = await fetch('/__dev/ai-npc/compare', { method: 'POST',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, sessionId, mode }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? 'Comparison failed.');
            if (mode === 'variant-review') {
                if (data.status !== 'generated') throw new Error(`${data.status}: ${data.reason}`);
                setReviewBatches(previous => [...previous,
                    createReviewBatch((previous[previous.length - 1]?.id ?? 0) + 1, new Date().toISOString(), data)]);
                return;
            }
            setSessionId(data.sessionId);
            setHistory(previous => appendComparison(previous, data as Comparison, new Date().toISOString(), conversationNumber));
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Comparison failed.'); }
        finally { setBusy(false); }
    }
    function exportText() {
        if (!history.length && !reviewBatches.length) return;
        const content = formatComparisonHistory(history, new Date().toISOString()) + '\n'
            + formatVariantReviewHistory(reviewBatches);
        const url = URL.createObjectURL(new Blob([content],
            { type: 'text/plain;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url; link.download = 'dead-end-arthur-comparison-session.txt'; link.click();
        URL.revokeObjectURL(url);
    }
    function exportApprovedRegistry() {
        const content = JSON.stringify(approvedVariantRegistry(reviewBatches), null, 2) + '\n';
        const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url;
        link.download = 'dead-end-reviewed-investigative-variants.json'; link.click();
        URL.revokeObjectURL(url);
    }
    function updateBatch(batchId: number, change: (batch: VariantReviewBatch) => VariantReviewBatch) {
        try {
            const current = reviewBatches.find(batch => batch.id === batchId);
            if (!current) throw new Error('Review batch is unavailable.');
            const revised = change(current);
            setReviewBatches(previous => previous.map(batch => batch.id === batchId ? revised : batch));
            setError('');
        }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Review change failed.'); }
    }
    return <main style={{ minHeight: '100vh', boxSizing: 'border-box', background: '#101b1e', color: '#eee4d3',
        padding: 'clamp(16px, 3vw, 36px)', font: '16px/1.5 system-ui, sans-serif' }}>
        <div style={{ maxWidth: 1100, margin: 'auto' }}>
            <h1 style={{ marginTop: 0 }}>Arthur Finch · dialogue comparison</h1>
            <p>Development experiment. The deterministic baseline uses a fresh disposable game session each turn.
                Social AI receives bounded, eligible context. Investigative AI sees only one engine-selected response packet.
                Generated text is noncanonical; history lasts only until reload.</p>
            <label htmlFor="ai-npc-mode">Comparison mode</label>
            <select id="ai-npc-mode" value={mode} onChange={event => {
                const next = event.target.value as typeof mode;
                setMode(next); setText(next === 'social' || next === 'social-eval-mock' ? AI_NPC_PROMPTS[0]
                    : next === 'investigative-intent' || next.startsWith('investigative-eval-')
                        ? INTENT_TEST_PROMPTS[0] : INVESTIGATION_PROMPTS[0]);
            }} style={{ display: 'block', margin: '8px 0' }}>
                <option value="social">Social conversation</option>
                <option value="investigative">Engine-controlled investigative presentation</option>
                <option value="investigative-context">Connected investigative conversation</option>
                <option value="investigative-intent">AI-assisted investigative routing</option>
                <option value="investigative-eval-deterministic">Deterministic evaluation (offline)</option>
                <option value="investigative-eval-mock">Mock investigative evaluation (fixtures required)</option>
                <option value="social-eval-mock">Mock social evaluation (fixtures required)</option>
                <option value="variant-review">Offline investigative variant review</option>
            </select>
            <label htmlFor="ai-npc-prompt">Evaluation prompt</label>
            <select aria-label="Preset prompt" value={presets.some(prompt => prompt === text) ? text : ''}
                onChange={event => setText(event.target.value)} style={{ display: 'block', width: '100%', maxWidth: 500, margin: '8px 0' }}>
                <option value="">Custom prompt</option>
                {presets.map(prompt => <option key={prompt}>{prompt}</option>)}
            </select>
            <textarea id="ai-npc-prompt" value={text} maxLength={200} onChange={event => setText(event.target.value)}
                rows={3} style={{ boxSizing: 'border-box', width: '100%', padding: 10, font: 'inherit' }} />
            <div style={{ display: 'flex', gap: 12, margin: '12px 0 24px' }}>
                <button type="button" onClick={compare} disabled={busy || !text.trim()}>
                    {busy ? 'Working…' : mode === 'variant-review' ? 'Generate review drafts' : 'Compare responses'}</button>
                <button type="button" onClick={() => { setSessionId(null); setConversationNumber(number => number + 1); setText(''); }}
                    disabled={busy}>New conversation</button>
                <button type="button" onClick={exportText} disabled={!history.length && !reviewBatches.length}>Export plain text</button>
                <button type="button" onClick={exportApprovedRegistry}
                    disabled={!reviewBatches.some(batch => batch.candidates.some(candidate => candidate.status === 'approved'))}>
                    Export approved registry JSON</button>
                <button type="button" onClick={() => setClearPending(true)}
                    disabled={!history.length && !reviewBatches.length || busy || clearPending}>Clear history</button>
            </div>
            {error && <p role="alert">{error}</p>}
            {clearPending && <section role="group" aria-labelledby="clear-history-title" style={{ ...panel, marginBottom: 20 }}
                onKeyDown={event => { if (event.key === 'Escape') setClearPending(false); }}>
                <h2 id="clear-history-title">Clear this testing session?</h2>
                <p>All {history.length} comparisons and {reviewBatches.length} review batches will be removed from this page.</p>
                <div style={{ display: 'flex', gap: 12 }}>
                    <button type="button" autoFocus onClick={() => setClearPending(false)}>Cancel</button>
                    <button type="button" onClick={() => { setHistory([]); setReviewBatches([]); setSessionId(null);
                        setConversationNumber(1); setClearPending(false); }}>Clear all results</button>
                </div>
            </section>}
            <section aria-label="Current conversation" style={{ ...panel, marginBottom: 20 }}>
                <h2 style={{ marginTop: 0 }}>Conversation {conversationNumber}</h2>
                {(mode === 'investigative-context' || mode === 'investigative-intent'
                    || mode.startsWith('investigative-eval-')) && <details open>
                    <summary>Current investigative context</summary>
                    <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(
                        history.filter(entry => entry.conversationNumber === conversationNumber
                            && (entry.comparison.mode === 'investigative-context'
                                || entry.comparison.mode === 'investigative-intent'
                                || entry.comparison.mode?.startsWith('investigative-eval-'))).slice(-1)[0]?.comparison.investigativeContext ?? null,
                        null, 2)}</pre>
                </details>}
                {history.every(entry => entry.conversationNumber !== conversationNumber) && <p>No turns yet.</p>}
                {history.filter(entry => entry.conversationNumber === conversationNumber).map(entry =>
                    <div key={entry.id} style={{ marginBottom: 14 }}>
                        <p style={{ whiteSpace: 'pre-wrap', margin: '0 0 4px' }}><strong>Player:</strong> {entry.comparison.prompt}</p>
                        <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}><strong>Arthur:</strong> {entry.comparison.actualResponse === null
                            ? '[No reply; input was clarified without dispatch.]'
                            : entry.comparison.actualResponse ?? entry.comparison.ai.dialogue ?? entry.comparison.deterministic}</p>
                    </div>)}
            </section>
            <section aria-label="Comparison history">
                <h2>Comparison history · {history.length}</h2>
                {intentMetrics.turns > 0 && <p>Intent-routing metrics: {intentMetrics.baselineSuccess} baseline routes;
                    {' '}{intentMetrics.additionalAuthorized} additional authorized routes;
                    {' '}{intentMetrics.rejectedProposals} rejected proposals;
                    {' '}{intentMetrics.boundedRecoveries} bounded recoveries;
                    {' '}{intentMetrics.ambiguousClarified} ambiguous clarifications;
                    {' '}{intentMetrics.unsafeRejected} assertion proposals rejected;
                    {' '}{intentMetrics.requestFailures} request failures.<br />
                    Review: {intentMetrics.possibleFalseRejections} possible false rejections;
                    {' '}{intentMetrics.semanticMismatchRejected} semantic mismatches;
                    {' '}{intentMetrics.unsupportedQuestions} unsupported questions;
                    {' '}{intentMetrics.missingReferents} missing referents;
                    {' '}{intentMetrics.falsePremiseAnswers} qualified false-premise answers;
                    {' '}{intentMetrics.qualifiedAnswers} qualified answers;
                    {' '}{intentMetrics.premiseCorrections} premise corrections;
                    {' '}{intentMetrics.clarifications} clarifications;
                    {' '}{intentMetrics.authorizationFailures} authorization failures.
                    {' '}Semantic correctness and recovery require transcript review.</p>}
                {history.length === 0 && <p>No comparisons yet.</p>}
                {history.map(entry => {
                    const result = entry.comparison;
                    return <article key={entry.id} data-testid="comparison-history-entry" data-turn-id={entry.id}
                        style={{ ...panel, marginBottom: 18 }}>
                        <h3 style={{ marginTop: 0 }}>Conversation {entry.conversationNumber}, turn {entry.id}
                            <small> · {entry.recordedAt}</small></h3>
                        <p><strong>Player:</strong> <span style={{ whiteSpace: 'pre-wrap' }}>{result.prompt}</span></p>
                        <p><strong>Mode:</strong> {result.mode ?? 'social'}</p>
                        {(result.mode === 'investigative-intent' || result.mode?.startsWith('investigative-eval-')) ? <div style={{ display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
                            <section><h4>Deterministic baseline</h4><p>{result.baselineRouteId ?? '[Clarification; no Arthur reply]'}</p>
                                <p style={{ whiteSpace: 'pre-wrap' }}>{result.deterministic}</p>
                                <small>{result.baselineAuthorization} · {result.baselineRoutingReason}</small></section>
                            <section><h4>AI-assisted routing · {result.recognition?.status}</h4>
                                <p>{result.assistedRouteId ?? '[Clarification; no Arthur reply]'}</p>
                                <p style={{ whiteSpace: 'pre-wrap' }}>{result.actualResponse ?? result.finalResponse}</p>
                                <small>{result.assistedRoutingReason}</small></section>
                        </div> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
                            <section><h4>Deterministic</h4><p style={{ whiteSpace: 'pre-wrap' }}>{result.deterministic}</p>
                                <small>Route: {result.deterministicRoute}</small></section>
                            <section><h4>AI · {result.ai.status === 'blocked' ? result.eligibility.kind : result.ai.status}</h4><p style={{ whiteSpace: 'pre-wrap' }}>
                                {result.ai.dialogue ?? result.deterministic}</p>
                                {!result.ai.dialogue && <small>Deterministic baseline shown; AI was blocked, rejected, or unavailable.</small>}
                            </section>
                        </div>}
                        <p>Eligibility: {result.eligibility.kind} · Latency: {result.ai.latencyMs ?? 'n/a'} ms
                            · Model: {result.model} · Tokens: {result.ai.usage?.totalTokens ?? 'n/a'}
                            · Context: {result.contextUsed ? `used (${result.contextTurnCount} prior turns)` : 'none'}</p>
                        {result.ai.reason && <p>Reason: {result.ai.reason}</p>}
                        {(result.mode === 'investigative-intent' || result.mode?.startsWith('investigative-eval-')) && <section>
                            <p><strong>Classifier:</strong> {result.recognition?.attempted ? 'attempted' : 'not attempted'}
                                {' '}· Latency: {result.recognition?.latencyMs ?? 'n/a'} ms
                                {' '}· Tokens: {result.recognition?.usage?.totalTokens ?? 'n/a'}</p>
                            <p><strong>Diagnostic:</strong> {result.recognition?.diagnosticCode}
                                {result.recognition?.reviewRequired && ' · Human semantic review required'}</p>
                            {result.recognition?.possibleFalseRejection && <p><strong>Possible false rejection:</strong>
                                {' '}An independently available authored route may have answered this question.</p>}
                            <p><strong>Conversational outcome:</strong> {result.recognition?.outcome?.kind ?? 'unknown'}
                                {' '}· Premise: {result.recognition?.outcome?.premiseStatus ?? 'unknown'}
                                {' '}· {result.recognition?.outcome?.reason ?? 'No outcome decision recorded.'}</p>
                            <p><strong>Schema:</strong> {result.recognition?.schemaValidation.reason}</p>
                            <p><strong>Compatibility:</strong> {result.recognition?.compatibility.reason}</p>
                            <p><strong>Engine authorization:</strong> {result.recognition?.authorization.reason}</p>
                            {result.recognition?.recovery && <p><strong>Semantic recovery:</strong>
                                {' '}{result.recognition.recovery.status} · {result.recognition.recovery.reason}
                                {' '}Original compatibility: {result.recognition.recovery.originalCompatibility.reason}
                                {' '}Alternative: {result.recognition.recovery.alternative?.intent ?? 'none'}</p>}
                            <details><summary>Raw proposal, context, and packet</summary>
                                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify({
                                    proposal: result.recognition?.proposal, context: result.recognition?.contextSnapshot,
                                    authorizationProbe: result.recognition?.authorization.probe,
                                    disclosurePacket: result.disclosurePacket,
                                    before: result.investigativeContextBefore, after: result.investigativeContext,
                                }, null, 2)}</pre>
                            </details>
                        </section>}
                        {(result.mode === 'investigative' || result.mode === 'investigative-context') && <section>
                            {result.mode === 'investigative-context' && <p><strong>Authorization:</strong> {result.authorization}
                                {' '}· Routing reason: {result.routingReason} · Referent: {result.resolvedReferent ?? 'none'}</p>}
                            <p><strong>Candidate:</strong> {result.candidate ?? '[none]'}</p>
                            <p><strong>Validation:</strong> {result.validation?.status} · {result.validation?.reason}
                                {result.validation?.normalizationApplied && ' (cosmetic normalization applied)'}</p>
                            <p><strong>Final experimental response:</strong> {result.finalResponse}</p>
                            <details><summary>Response-specific disclosure packet</summary>
                                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                    {JSON.stringify(result.disclosurePacket, null, 2)}</pre>
                            </details>
                            {result.mode === 'investigative-context' && <details>
                                <summary>Investigative context before and after</summary>
                                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                    {JSON.stringify({ before: result.investigativeContextBefore,
                                        after: result.investigativeContext }, null, 2)}</pre>
                            </details>}
                        </section>}
                        <details><summary>Decision and permitted knowledge</summary>
                            <p>{result.eligibility.reason}</p>
                            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(result.knowledgePacket, null, 2)}</pre>
                        </details>
                    </article>;
                })}
            </section>
            <section aria-label="Offline variant reviews">
                <h2>Offline variant reviews · {reviewBatches.length}</h2>
                {reviewBatches.length === 0 && <p>No review drafts yet.</p>}
                {reviewBatches.map(batch => <article key={batch.id} style={{ ...panel, marginBottom: 18 }}>
                    <h3>Batch {batch.id} · {batch.packet.routeId}</h3>
                    <p><strong>Question:</strong> {batch.packet.playerQuestion}</p>
                    <p><strong>Authored response:</strong> {batch.packet.authoredFallback}</p>
                    <p>Fingerprint: {batch.disclosureFingerprint} · Model: {batch.model}
                        · Latency: {batch.latencyMs ?? 'n/a'} ms · Tokens: {(batch.usage as { totalTokens?: number } | null)?.totalTokens ?? 'n/a'}</p>
                    <details><summary>Authorized disclosure, qualifications and prohibited assertions</summary>
                        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                            {JSON.stringify(batch.packet, null, 2)}</pre>
                    </details>
                    {batch.candidates.map(candidate => <section key={candidate.id} style={{ ...panel, marginTop: 14 }}>
                        <h4>Candidate {candidate.id} · {variantStyleLabel(candidate.style)} · {candidate.status}</h4>
                        <p><strong>Original AI draft:</strong> <span style={{ whiteSpace: 'pre-wrap' }}>{candidate.originalText}</span></p>
                        <p><strong>Original draft warnings:</strong> {candidate.automaticWarnings.join(' | ') || 'None detected.'}</p>
                        <p><strong>Reviewed-text warnings:</strong> {candidate.reviewedWarnings.join(' | ') || 'None detected.'}
                            {' '}Human review is still required.</p>
                        <label>Reviewed text
                            <textarea value={candidate.reviewedText} maxLength={450} rows={3}
                                onChange={event => updateBatch(batch.id, current => reviseVariant(current,
                                    candidate.id, event.target.value, candidate.notes))}
                                style={{ display: 'block', width: '100%', boxSizing: 'border-box' }} />
                        </label>
                        <label>Reviewer notes
                            <textarea value={candidate.notes} maxLength={1000} rows={2}
                                onChange={event => updateBatch(batch.id, current => reviseVariant(current,
                                    candidate.id, candidate.reviewedText, event.target.value))}
                                style={{ display: 'block', width: '100%', boxSizing: 'border-box' }} />
                        </label>
                        <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
                            <button type="button" onClick={() => updateBatch(batch.id, current => decideVariant(current,
                                candidate.id, 'approved', current.packet, new Date().toISOString()))}>Approve reviewed text</button>
                            <button type="button" onClick={() => updateBatch(batch.id, current => decideVariant(current,
                                candidate.id, 'rejected', current.packet, new Date().toISOString()))}>Reject</button>
                        </div>
                    </section>)}
                </article>)}
            </section>
        </div>
    </main>;
}
