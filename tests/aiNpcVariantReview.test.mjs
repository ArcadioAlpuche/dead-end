import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { investigationDisclosurePacket, normalizeCosmeticOuterQuotes,
    validateInvestigationCandidate } from '../src/dev/aiNpcInvestigation.ts';
import { approvedEntryMatchesPacket, approvedVariantRegistry, createReviewBatch, decideVariant,
    disclosureFingerprint, formatVariantReviewHistory, reviseVariant } from '../src/dev/aiNpcVariantReview.ts';
import { INVESTIGATIVE_VARIANT_STYLES } from '../src/dev/aiNpcVariantStyles.ts';
import { aiNpcDevPlugin, compareArthurInvestigation, compareArthurVariants,
    buildVariantGenerationRequest } from '../vite/aiNpcDevServer.mjs';
import { deterministicArthurResponse } from '../src/dev/aiNpcPrototype.ts';
import { appendComparison, formatComparisonHistory } from '../src/dev/comparisonHistory.ts';

const response = variants => ({ status: 'completed', output_text: JSON.stringify({ variants: variants.map((variant, index) =>
    typeof variant === 'string' ? { style: INVESTIGATIVE_VARIANT_STYLES[index]?.id ?? 'unknown', dialogue: variant } : variant) }), output: [],
    usage: { input_tokens: 50, output_tokens: 90, total_tokens: 140 } });

async function roomPacket() {
    const question = 'Who stayed in Room 407?';
    return investigationDisclosurePacket(question, (await deterministicArthurResponse(question)).response);
}

test('only matching cosmetic outer double quotes and whitespace are normalized', async () => {
    const packet = await roomPacket();
    const unquoted = packet.authorizedText.slice(1, -1);
    assert.equal(normalizeCosmeticOuterQuotes(`  “${unquoted}”  `), unquoted);
    assert.equal(normalizeCosmeticOuterQuotes(`  "${unquoted}"  `), unquoted);
    assert.equal(normalizeCosmeticOuterQuotes(`“${unquoted}"`), `“${unquoted}"`);
    const exact = validateInvestigationCandidate({ dialogue: packet.authorizedText }, packet);
    assert.equal(exact.dialogue, packet.authorizedText);
    assert.equal(exact.normalizationApplied, false);
    for (const candidate of [unquoted, `  ${unquoted}  `, `"${unquoted}"`]) {
        const checked = validateInvestigationCandidate({ dialogue: candidate }, packet);
        assert.equal(checked.dialogue, packet.authorizedText);
        assert.equal(checked.candidate, candidate, 'original draft remains available');
        assert.equal(checked.normalizationApplied, true);
    }
    const compared = await compareArthurInvestigation(packet.playerQuestion, { apiKey: 'mock',
        generateInvestigation: async () => ({ status: 'completed', output_text: JSON.stringify({ dialogue: unquoted }), output: [] }) });
    assert.equal(compared.validation.normalizationApplied, true);
    assert.equal(compared.candidate, unquoted);
    assert.equal(compared.finalResponse, packet.authorizedText);
    assert.match(formatComparisonHistory(appendComparison([], compared, 'now'), 'later'),
        /Cosmetic normalization accepted: yes/);
});

test('words, punctuation, negation, numbers, names and unmatched quotes stay meaningful', async () => {
    const packet = await roomPacket();
    const plain = packet.authorizedText.slice(1, -1);
    for (const changed of [plain.replace('register', 'rumor'), plain.replace('407', '408'),
        plain.replace('vacant', 'occupied'), plain.replace(/\.$/, '!'), `“${plain}"`,
        `${plain} Daniel Mercer was there.`]) {
        const checked = validateInvestigationCandidate({ dialogue: changed }, packet);
        assert.equal(checked.dialogue, null, changed);
        assert.equal(checked.normalizationApplied, false);
    }
});

test('offline generator uses selected packet and returns three unapproved drafts with warnings', async () => {
    let seen;
    const result = await compareArthurVariants('Who stayed in Room 407?', { apiKey: 'mock',
        generateVariants: async args => { seen = args; return response([
            'The register lists Daniel Mercer in Room 407. The room is vacant and open for inspection.',
            'Daniel stayed in Room 407.',
            'I cannot tell you who stayed in 407; the records were lost.',
        ]); } });
    assert.equal(result.status, 'generated');
    assert.equal(result.disclosurePacket.routeId, 'room:place-occupant');
    assert.equal(result.variants.length, 3);
    assert.deepEqual(result.variants.map(variant => variant.style),
        ['conversational', 'period-professional', 'brief-direct']);
    assert.equal(result.variants[0].originalText, 'The register lists Daniel Mercer in Room 407. The room is vacant and open for inspection.');
    assert.ok(result.variants[1].automaticWarnings.length);
    assert.ok(result.variants[2].automaticWarnings.length);
    assert.equal(result.usage.totalTokens, 140);
    const request = buildVariantGenerationRequest(seen);
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.equal(request.input.length, 1);
    assert.match(request.instructions, /Approachable and helpful/);
    assert.match(request.instructions, /courteous 1947 hotel receptionist/i);
    assert.match(request.instructions, /Concise, cooperative/i);
    assert.match(request.instructions, /repeat the safe wording rather than inventing differences/i);
    assert.deepEqual(request.text.format.schema.properties.variants.items.properties.style.enum,
        INVESTIGATIVE_VARIANT_STYLES.map(style => style.id));
    assert.doesNotMatch(request.instructions, /Someone came down|around midnight|carrying a coat/);
    const batch = createReviewBatch(1, '2026-11-20T00:00:00Z', result);
    assert.ok(batch.candidates.every(candidate => candidate.status === 'pending'));
    assert.deepEqual(batch.candidates.map(candidate => candidate.style),
        ['conversational', 'period-professional', 'brief-direct']);
    assert.deepEqual(approvedVariantRegistry([batch]).entries, []);
    assert.match(formatVariantReviewHistory([batch]), /Original: Daniel stayed in Room 407\./);
    assert.match(formatVariantReviewHistory([batch]), /Decision: pending/);
});

test('manual revision retains original draft; approval and rejection stay route specific', async () => {
    const result = await compareArthurVariants('Who stayed in Room 407?', { apiKey: 'mock',
        generateVariants: async () => response(['Draft one.', 'Draft two.', 'Draft three.']) });
    const initial = createReviewBatch(1, 'created', result);
    const revised = reviseVariant(initial, 1, 'The register lists Daniel Mercer in Room 407. The room is vacant and open for inspection.', 'Kept the authorized record answer.');
    assert.equal(revised.candidates[0].originalText, 'Draft one.');
    assert.equal(revised.candidates[0].reviewedText, 'The register lists Daniel Mercer in Room 407. The room is vacant and open for inspection.');
    assert.equal(revised.candidates[0].style, 'conversational');
    assert.deepEqual(revised.candidates[0].reviewedWarnings, []);
    assert.equal(initial.candidates[0].status, 'pending');
    const approved = decideVariant(revised, 1, 'approved', revised.packet, 'reviewed');
    const rejected = decideVariant(approved, 2, 'rejected', approved.packet, 'reviewed');
    assert.equal(rejected.candidates[0].status, 'approved');
    assert.equal(rejected.candidates[1].status, 'rejected');
    const registry = approvedVariantRegistry([rejected]);
    assert.equal(registry.version, 1);
    assert.equal(registry.entries.length, 1);
    assert.equal(registry.entries[0].approvedText, revised.candidates[0].reviewedText);
    assert.equal(registry.entries[0].toneLabel, 'conversational');
    assert.equal(registry.entries[0].review.notes, 'Kept the authorized record answer.');
    assert.equal(approvedEntryMatchesPacket(registry.entries[0], rejected.packet), true);
    const other = (await compareArthurVariants('Did Daniel check out?')).disclosurePacket;
    assert.equal(approvedEntryMatchesPacket(registry.entries[0], other), false);
    assert.notEqual(disclosureFingerprint(other), rejected.disclosureFingerprint);
    assert.throws(() => decideVariant(rejected, 3, 'approved', other, 'later'), /Disclosure context changed/);
    const changedSameRoute = { ...rejected.packet, authorizedText: rejected.packet.authorizedText + ' Changed.' };
    assert.throws(() => decideVariant(rejected, 3, 'approved', changedSameRoute, 'later'), /Disclosure context changed/);
    assert.equal(reviseVariant(rejected, 1, 'Edited again.', '').candidates[0].status, 'pending');
    const exported = formatVariantReviewHistory([rejected]);
    assert.match(exported, /Style: conversational — Conversational/);
    assert.match(exported, /Style: period-professional — Period-appropriate professional/);
    assert.match(exported, /Style: brief-direct — Brief and direct/);
});

test('the version-controlled registry starts empty and review never publishes into playable dialogue', async () => {
    const registry = JSON.parse(readFileSync(new URL('../src/dev/approvedInvestigativeVariants.json', import.meta.url), 'utf8'));
    assert.deepEqual(registry, { version: 1, entries: [] });
    const before = (await deterministicArthurResponse('Who stayed in Room 407?')).response;
    const result = await compareArthurVariants('Who stayed in Room 407?', { apiKey: 'mock',
        generateVariants: async () => response(['Draft one.', 'Draft two.', 'Draft three.']) });
    const batch = decideVariant(createReviewBatch(1, 'created', result), 1, 'approved', result.disclosurePacket, 'reviewed');
    assert.equal(approvedVariantRegistry([batch]).entries.length, 1);
    const after = (await deterministicArthurResponse('Who stayed in Room 407?')).response;
    assert.equal(after, before);
    assert.deepEqual(JSON.parse(readFileSync(new URL('../src/dev/approvedInvestigativeVariants.json', import.meta.url), 'utf8')), registry);
});

test('unsupported routes, missing credentials, provider failures and malformed arrays produce no review batch', async () => {
    const unsupported = await compareArthurVariants('Did anyone leave the hotel?', { apiKey: 'mock',
        generateVariants: async () => { assert.fail('Unsupported route reached provider'); } });
    assert.equal(unsupported.status, 'blocked');
    const missing = await compareArthurVariants('Who stayed in Room 407?');
    assert.equal(missing.status, 'unavailable');
    for (const generateVariants of [
        async () => ({ status: 'completed', output_text: '{bad', output: [] }),
        async () => response(['Only one.']),
        async () => response(['One.', 'Two.', '']),
        async () => response([
            { style: 'conversational', dialogue: 'One.' },
            { style: 'conversational', dialogue: 'Two.' },
            { style: 'brief-direct', dialogue: 'Three.' },
        ]),
        async () => { throw new Error('secret provider detail'); },
    ]) {
        const result = await compareArthurVariants('Who stayed in Room 407?', { apiKey: 'mock', generateVariants });
        assert.ok(['rejected', 'unavailable'].includes(result.status));
        assert.deepEqual(result.variants, []);
        assert.ok(!JSON.stringify(result).includes('secret provider detail'));
    }
});

test('style labels remain attached when provider returns candidates in a different order', async () => {
    const result = await compareArthurVariants('Who stayed in Room 407?', { apiKey: 'mock',
        generateVariants: async () => response([
            { style: 'brief-direct', dialogue: 'Direct draft.' },
            { style: 'conversational', dialogue: 'Conversational draft.' },
            { style: 'period-professional', dialogue: 'Professional draft.' },
        ]) });
    assert.deepEqual(result.variants.map(item => [item.style, item.originalText]), [
        ['conversational', 'Conversational draft.'],
        ['period-professional', 'Professional draft.'],
        ['brief-direct', 'Direct draft.'],
    ]);
    const batch = createReviewBatch(1, 'now', result);
    assert.equal(reviseVariant(batch, 3, 'Edited direct draft.', '').candidates[2].style, 'brief-direct');
});

test('short responses may reuse safe wording without forced variation, with an advisory warning', async () => {
    const same = 'The register lists Daniel Mercer in Room 407. The room is vacant and open for inspection.';
    const result = await compareArthurVariants('Who stayed in Room 407?', { apiKey: 'mock',
        generateVariants: async () => response([same, same, same]) });
    assert.equal(result.status, 'generated');
    assert.equal(result.variants.length, 3);
    assert.ok(result.variants.every(variant => variant.automaticWarnings.some(warning =>
        /Same wording appears in another style/.test(warning))));
    assert.ok(createReviewBatch(1, 'now', result).candidates.every(candidate => candidate.status === 'pending'));
});

test('development-only variant endpoint does not consume or alter a social conversation session', async () => {
    const plugin = aiNpcDevPlugin({ apiKey: 'mock',
        generate: async () => ({ status: 'completed', output_text: '{"dialogue":"I enjoy jazz now and then."}', output: [] }),
        generateVariants: async () => response(['Draft one.', 'Draft two.', 'Draft three.']) });
    let middleware;
    plugin.configureServer({ middlewares: { use(handler) { middleware = handler; } } });
    async function post(text, mode, sessionId = null) {
        const request = Readable.from([JSON.stringify({ text, mode, sessionId })]);
        request.url = '/__dev/ai-npc/compare'; request.method = 'POST';
        request.headers = { host: 'localhost:8080', origin: 'http://localhost:8080',
            'content-type': 'application/json' };
        let body;
        const reply = { statusCode: 200, setHeader() {}, end(value) { body = JSON.parse(value); } };
        await middleware(request, reply, () => assert.fail('Request escaped dev endpoint'));
        assert.equal(reply.statusCode, 200);
        return body;
    }
    const social = await post('Do you enjoy jazz?', 'social');
    const drafts = await post('Who stayed in Room 407?', 'variant-review', social.sessionId);
    assert.equal(drafts.status, 'generated');
    assert.equal(drafts.variants.length, 3);
    const followup = await post('What about classical music?', 'social', social.sessionId);
    assert.equal(followup.contextTurnCount, 1);
});
