import { validateInvestigationCandidate } from './aiNpcInvestigation.ts';
import type { InvestigationDisclosurePacket, InvestigationRouteId } from './aiNpcInvestigation.ts';
import { INVESTIGATIVE_VARIANT_STYLES, variantStyleLabel } from './aiNpcVariantStyles.ts';
import type { InvestigativeVariantStyle } from './aiNpcVariantStyles.ts';

export type VariantReviewStatus = 'pending' | 'approved' | 'rejected';

export interface VariantReviewCandidate {
    readonly id: number;
    readonly style: InvestigativeVariantStyle;
    readonly originalText: string;
    readonly reviewedText: string;
    readonly automaticWarnings: readonly string[];
    readonly reviewedWarnings: readonly string[];
    readonly status: VariantReviewStatus;
    readonly notes: string;
    readonly reviewedAt: string | null;
}

export interface VariantReviewBatch {
    readonly id: number;
    readonly recordedAt: string;
    readonly packet: InvestigationDisclosurePacket;
    readonly disclosureFingerprint: string;
    readonly model: string;
    readonly generationSettings: { readonly count: number; readonly maxOutputTokens: number; readonly store: false };
    readonly latencyMs: number | null;
    readonly usage: unknown;
    readonly candidates: readonly VariantReviewCandidate[];
}

export interface ApprovedVariantEntry {
    readonly npcId: 'receptionist';
    readonly routeId: InvestigationRouteId;
    readonly responseId: string;
    readonly disclosureFingerprint: string;
    readonly authorizedText: string;
    readonly approvedText: string;
    readonly toneLabel?: string;
    readonly review: { readonly reviewedAt: string; readonly notes: string };
}

export function disclosureFingerprint(packet: InvestigationDisclosurePacket): string {
    const source = JSON.stringify([packet.npcId, packet.routeId, packet.responseId, packet.authorizedText,
        packet.requiredQualifications, packet.prohibitedAssertions]);
    let hash = 2166136261;
    for (let index = 0; index < source.length; index++) {
        hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
    }
    return `v1-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function createReviewBatch(id: number, recordedAt: string, result: {
    readonly disclosurePacket: InvestigationDisclosurePacket;
    readonly model: string;
    readonly generationSettings: VariantReviewBatch['generationSettings'];
    readonly latencyMs: number | null;
    readonly usage: unknown;
    readonly variants: readonly { readonly style: InvestigativeVariantStyle;
        readonly originalText: string; readonly automaticWarnings: readonly string[] }[];
}): VariantReviewBatch {
    if (result.variants.length !== INVESTIGATIVE_VARIANT_STYLES.length
        || new Set(result.variants.map(variant => variant.style)).size !== INVESTIGATIVE_VARIANT_STYLES.length
        || result.variants.some(variant => !INVESTIGATIVE_VARIANT_STYLES.some(style => style.id === variant.style))) {
        throw new TypeError('Review batch needs exactly one candidate per approved style.');
    }
    return { id, recordedAt, packet: result.disclosurePacket,
        disclosureFingerprint: disclosureFingerprint(result.disclosurePacket), model: result.model,
        generationSettings: result.generationSettings, latencyMs: result.latencyMs, usage: result.usage,
        candidates: result.variants.map((variant, index) => ({ id: index + 1, style: variant.style,
            originalText: variant.originalText,
            reviewedText: variant.originalText, automaticWarnings: variant.automaticWarnings,
            reviewedWarnings: variant.automaticWarnings,
            status: 'pending', notes: '', reviewedAt: null })) };
}

export function reviseVariant(batch: VariantReviewBatch, candidateId: number, reviewedText: string,
    notes: string): VariantReviewBatch {
    if (reviewedText.length > 450 || notes.length > 1000) throw new TypeError('Review text is too long.');
    if (!batch.candidates.some(candidate => candidate.id === candidateId)) throw new TypeError('Unknown candidate.');
    const checked = validateInvestigationCandidate({ dialogue: reviewedText }, batch.packet);
    return { ...batch, candidates: batch.candidates.map(candidate => candidate.id === candidateId
        ? { ...candidate, reviewedText, notes, reviewedWarnings: checked.dialogue ? [] : [checked.reason],
            status: 'pending', reviewedAt: null } : candidate) };
}

export function decideVariant(batch: VariantReviewBatch, candidateId: number,
    status: Exclude<VariantReviewStatus, 'pending'>, packet: InvestigationDisclosurePacket,
    reviewedAt: string): VariantReviewBatch {
    if (disclosureFingerprint(packet) !== batch.disclosureFingerprint || packet.npcId !== batch.packet.npcId
        || packet.routeId !== batch.packet.routeId || packet.responseId !== batch.packet.responseId
        || packet.authorizedText !== batch.packet.authorizedText) {
        throw new TypeError('Disclosure context changed; review this route again.');
    }
    const selected = batch.candidates.find(candidate => candidate.id === candidateId);
    if (!selected) throw new TypeError('Unknown candidate.');
    if (status === 'approved' && !selected.reviewedText.trim()) throw new TypeError('Approved text cannot be empty.');
    return { ...batch, candidates: batch.candidates.map(candidate => candidate.id === candidateId
        ? { ...candidate, status, reviewedAt } : candidate) };
}

export function approvedVariantRegistry(batches: readonly VariantReviewBatch[]):
    { readonly version: 1; readonly entries: readonly ApprovedVariantEntry[] } {
    return { version: 1, entries: batches.flatMap(batch => batch.candidates
        .filter(candidate => candidate.status === 'approved' && candidate.reviewedAt)
        .map(candidate => ({ npcId: batch.packet.npcId, routeId: batch.packet.routeId,
            responseId: batch.packet.responseId, disclosureFingerprint: batch.disclosureFingerprint,
            authorizedText: batch.packet.authorizedText, approvedText: candidate.reviewedText.trim(),
            toneLabel: candidate.style,
            review: { reviewedAt: candidate.reviewedAt!, notes: candidate.notes } }))) };
}

export function approvedEntryMatchesPacket(entry: ApprovedVariantEntry, packet: InvestigationDisclosurePacket): boolean {
    return entry.npcId === packet.npcId && entry.routeId === packet.routeId
        && entry.responseId === packet.responseId && entry.authorizedText === packet.authorizedText
        && entry.disclosureFingerprint === disclosureFingerprint(packet);
}

export function formatVariantReviewHistory(batches: readonly VariantReviewBatch[]): string {
    const lines = ['Dead End — offline investigative variant reviews', `Batches: ${batches.length}`];
    for (const batch of batches) {
        lines.push('', `Batch ${batch.id} — ${batch.recordedAt}`, `NPC: ${batch.packet.npcId}`,
            `Route: ${batch.packet.routeId}`, `Response ID: ${batch.packet.responseId}`,
            `Disclosure fingerprint: ${batch.disclosureFingerprint}`,
            `Question: ${batch.packet.playerQuestion}`, `Authored response: ${batch.packet.authoredFallback}`,
            `Disclosure packet: ${JSON.stringify(batch.packet, null, 2)}`,
            `Model: ${batch.model}`, `Generation settings: ${JSON.stringify(batch.generationSettings)}`,
            `Latency: ${batch.latencyMs ?? 'n/a'} ms`, `Token usage: ${JSON.stringify(batch.usage)}`);
        for (const candidate of batch.candidates) lines.push('', `Candidate ${candidate.id}`,
            `Style: ${candidate.style} — ${variantStyleLabel(candidate.style)}`,
            `Original: ${candidate.originalText}`, `Reviewed: ${candidate.reviewedText}`,
            `Original automatic warnings: ${candidate.automaticWarnings.join(' | ') || 'none'}`,
            `Reviewed-text automatic warnings: ${candidate.reviewedWarnings.join(' | ') || 'none'}`,
            `Decision: ${candidate.status}`, `Reviewed at: ${candidate.reviewedAt ?? 'n/a'}`,
            `Notes: ${candidate.notes || 'none'}`);
    }
    return lines.join('\n') + '\n';
}
