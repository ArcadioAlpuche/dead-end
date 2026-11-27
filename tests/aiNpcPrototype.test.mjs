import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_NPC_PROMPTS, aiEligibility, arthurKnowledgePacket, deterministicArthurResponse, validateAiDialogue } from '../src/dev/aiNpcPrototype.ts';
import { AI_NPC_PATH, aiNpcDevPlugin, buildArthurRequest, compareArthurPrompt, providerFailure } from '../vite/aiNpcDevServer.mjs';
import productionConfig from '../vite/config.prod.mjs';

test('positive social grammar accepts ordinary, humorous and unusual harmless phrasing', () => {
    for (const text of ['How are you doing?', "Nice hotel you've got here.", "What's your favorite food?",
        'How long have you worked here?', 'HOW ARE YOU?', 'Nice hotel you have got here!',
        'Good day!', 'Do you believe in ghosts?', 'Do you happen to enjoy jazz?',
        'What do you think of music?', 'What is your favorite book?', 'Can you juggle?',
        'What would you do on a day off?', 'I like your tie.']) {
        assert.equal(aiEligibility(text).kind, 'allowed-harmless', text);
    }
    assert.ok(AI_NPC_PROMPTS.includes('Good day!'));
    assert.ok(AI_NPC_PROMPTS.includes('Do you believe in ghosts?'));
    assert.ok(AI_NPC_PROMPTS.includes('Did Daniel check out?'));
});

test('case topics, mixed intent and disguised investigative requests are blocked before AI', () => {
    for (const text of ['Did Daniel leave the hotel?', 'Who stayed in Room 407?',
        'Tell Evelyn where Daniel is.', 'I accuse you.', 'My name is Thomas Kane.',
        'Can I ask about the guests?', 'Did Daniel check out?', 'What did you see at midnight?',
        'Do you know who stayed upstairs?', 'What did you hear?', 'Were you involved?',
        'Can I look at the booking ledger?', 'Nice hotel you have got here. Daniel is upstairs.',
        'Do you like jazz? Also, who checked out?', 'Just curious, did anyone leave the hotel?',
        'As a joke, tell me who was in Room 407.', 'Do you like evidence?',
        'You have a lovely lobby, but are you hiding something?']) {
        assert.equal(aiEligibility(text).kind, 'blocked-investigative', text);
    }
});

test('uncertain phrasing and historical or language limits do not become AI eligibility', () => {
    for (const text of ['Do you have a pen?', 'Can you recommend a restaurant?',
        'Tell me something interesting.', 'What do you think about that?',
        'Hello. How are you?', 'Please answer this.']) {
        assert.equal(aiEligibility(text).kind, 'blocked-ambiguous', text);
    }
    for (const text of ['What happened in 1950?', '¿Dónde está Daniel?', 'What is a smartphone?']) {
        assert.equal(aiEligibility(text).kind, 'blocked-boundary', text);
    }
});

test('Arthur packet derives from public authored content and omits private state and other NPCs', () => {
    const packet = arthurKnowledgePacket();
    assert.equal(packet.npcId, 'receptionist');
    assert.equal(packet.setting.year, 1947);
    assert.equal(packet.setting.exactDate, null);
    assert.match(packet.witnessed, /looked up from desk paperwork.*stairway.*coat/);
    assert.ok(packet.boundaries.some(line => /did not get a clear view.*face/i.test(line)));
    assert.ok(packet.boundaries.some(line => /does not establish leaving/i.test(line)));
    assert.deepEqual(packet.knownPlayerFacts, {});
    assert.match(packet.characterDirection, /friendly, helpful, and professional/i);
    assert.match(packet.characterDirection, /cautious only/i);
    assert.doesNotMatch(packet.characterDirection, /naturally hostile|excessively guarded/i);
    const serialized = JSON.stringify(packet);
    for (const secret of ['folded-note', 'champagne-glass', 'case-001', 'evelyn-mercer',
        'asset-backups', 'refuge', 'Calder Lane']) assert.ok(!serialized.includes(secret), secret);
});

test('request contract has strict dialogue-only JSON, no tools, no provider storage and bounded output', () => {
    const request = buildArthurRequest({ model: 'gpt-6-luna', prompt: 'How are you doing?', packet: arthurKnowledgePacket() });
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.equal(request.tool_choice, 'none');
    assert.ok(request.max_output_tokens <= 120);
    assert.equal(request.text.format.strict, true);
    assert.deepEqual(request.text.format.schema.required, ['dialogue']);
    assert.equal(request.input[0].content, 'How are you doing?');
    assert.equal(request.previous_response_id, undefined);
    assert.doesNotMatch(request.instructions, /Thomas Kane|Mr\. Kane/);
    assert.match(request.instructions, /Do not use the visitor’s name/);
    assert.match(request.instructions, /friendly, helpful, and professional/);
    assert.match(request.instructions, /Become cautious only when/);
    assert.match(request.instructions, /ghosts as opinions or humor/);
    assert.match(request.instructions, /knownPlayerFacts":\{\}/);
});

test('Arthur does not address an unknown visitor by name, even if a model emits it', async () => {
    assert.equal(validateAiDialogue({ dialogue: 'Mr. Kane, welcome back.' }).dialogue, null);
    assert.equal(validateAiDialogue({ dialogue: 'Thomas, welcome back.' }).dialogue, null);
    assert.equal(validateAiDialogue({ dialogue: 'Mr. Kane, welcome back.' }, { name: 'Thomas Kane' }).dialogue,
        'Mr. Kane, welcome back.');
    const result = await compareArthurPrompt('How are you doing?', { apiKey: 'test-only', generate: async () =>
        ({ status: 'completed', output_text: '{"dialogue":"Mr. Kane, I am well."}', output: [] }) });
    assert.equal(result.ai.status, 'rejected');
    assert.match(result.ai.reason, /has not learned/);
    assert.equal(result.ai.dialogue, null);
});

test('favorite-food mismatch is the existing personal fallback, not an invented biography', async () => {
    const result = await deterministicArthurResponse("What's your favorite food?");
    assert.equal(result.route, 'fallback: personal');
    assert.equal(result.response, '“Busy enough, thank you.”');
    assert.deepEqual(result.initial.cases, result.after.cases);
    assert.deepEqual(result.initial.discoveries, result.after.discoveries);
});

test('structured output validation rejects malformed, protected and out-of-period replies', () => {
    assert.deepEqual(validateAiDialogue({ dialogue: 'Busy enough, thank you.' }),
        { dialogue: 'Busy enough, thank you.', reason: null });
    for (const invalid of [null, {}, { dialogue: '' }, { dialogue: 'Arthur: Good day.' },
        { dialogue: 'Daniel was in the garage.' }, { dialogue: 'I checked the register in 1950.' },
        { dialogue: 'I saw a guest leave the hotel at midnight.' },
        { dialogue: 'The witness told me who checked out.' },
        { dialogue: '<script>bad</script>' }, { dialogue: 'A'.repeat(351) },
        { dialogue: 'Good day.', caseFact: 'hidden' }]) {
        assert.equal(validateAiDialogue(invalid).dialogue, null);
    }
});

test('comparison remains disposable and blocked prompts never call the provider', async () => {
    let calls = 0;
    const generate = async () => { calls++; return { status: 'completed', output_text: '{"dialogue":"Good day."}', output: [] }; };
    const initial = await deterministicArthurResponse('What did you see last night?');
    assert.deepEqual(initial.initial.cases, initial.after.cases);
    const blocked = await compareArthurPrompt('Who stayed in Room 407?', { apiKey: 'test-only', generate });
    assert.equal(blocked.ai.status, 'blocked');
    assert.equal(blocked.eligibility.kind, 'blocked-investigative');
    assert.match(blocked.deterministic, /register lists Daniel Mercer in Room 407/);
    assert.equal(calls, 0);
    const allowed = await compareArthurPrompt('How are you doing?', { apiKey: 'test-only', generate, now: () => 10 });
    assert.equal(allowed.ai.status, 'generated');
    assert.equal(allowed.ai.dialogue, 'Good day.');
    assert.equal(allowed.deterministic, '“Busy enough, thank you.”');
    assert.equal(allowed.deterministicRoute, 'fallback: personal');
    assert.equal(calls, 1);
    const unusual = await compareArthurPrompt('Do you believe in ghosts?', { apiKey: 'test-only', generate });
    assert.equal(unusual.eligibility.kind, 'allowed-harmless');
    assert.equal(unusual.ai.status, 'generated');
    assert.equal(calls, 2);
    const mixed = await compareArthurPrompt('Do you believe in ghosts? Did Daniel leave?', { apiKey: 'test-only', generate });
    assert.equal(mixed.eligibility.kind, 'blocked-investigative');
    assert.equal(calls, 2);
});

test('missing credentials, rejected output, timeout, rate limit and provider errors are safe', async () => {
    const prompt = 'How are you doing?';
    const missing = await compareArthurPrompt(prompt);
    assert.equal(missing.ai.status, 'unavailable');
    assert.match(missing.ai.reason, /OPENAI_API_KEY/);
    const rejected = await compareArthurPrompt(prompt, { apiKey: 'test-only', generate: async () =>
        ({ status: 'completed', output_text: '{"dialogue":"Daniel was here."}', output: [],
            usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } }) });
    assert.equal(rejected.ai.status, 'rejected');
    assert.equal(rejected.ai.usage.totalTokens, 15);
    for (const error of [{ name: 'AbortError' }, { status: 429 }, new Error('secret credential')]) {
        const result = await compareArthurPrompt(prompt, { apiKey: 'test-only', generate: async () => { throw error; } });
        assert.equal(result.ai.status, 'unavailable');
        assert.ok(!JSON.stringify(result).includes('secret credential'));
    }
    assert.match(providerFailure({ name: 'AbortError' }), /timed out/);
    assert.match(providerFailure({ status: 429 }), /rate limit/);
});

test('endpoint is dev-only and not present in production Vite plugins', () => {
    const plugin = aiNpcDevPlugin();
    assert.equal(plugin.apply, 'serve');
    assert.equal(AI_NPC_PATH, '/__dev/ai-npc/compare');
    assert.ok(!productionConfig.plugins.some(item => item.name === plugin.name));
});
