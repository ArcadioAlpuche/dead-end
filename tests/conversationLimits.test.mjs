import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { worldSetting } from '../src/content/worldSetting.ts';
import { conversationLimitMessage } from '../src/core/conversationLimits.ts';
import { routeConversationInput } from '../src/core/conversationBoundary.ts';
import { GameSession } from '../src/core/session.ts';
import { validateWorld } from '../src/core/validation.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';

function atNpc(conversationId = 'reception', responder = mockResponder) {
    const target = { id: `limits-${conversationId}`, kind: 'talk', label: conversationId,
        x: 400, y: 575, conversationId };
    const world = { ...hotel, locations: { ...hotel.locations,
        lobby: { ...hotel.locations.lobby, interactions: [...hotel.locations.lobby.interactions, target] } } };
    const session = new GameSession(world, undefined, responder);
    assert.ok(session.moveTo({ x: target.x, y: target.y, facing: 1 }));
    assert.ok(session.interact(target.id));
    return session;
}

test('one authored world setting establishes autumn 1947 without an invented date or place', () => {
    assert.equal(hotel.setting, worldSetting);
    assert.deepEqual(worldSetting, { year: 1947, season: 'autumn', exactDate: null,
        city: null, region: null, historicalContext: ['Postwar America', 'early Cold War'] });
    assert.doesNotThrow(() => validateWorld(hotel));
    assert.throws(() => validateWorld({ ...hotel, setting: { ...worldSetting, year: 1947.5 } }), /Invalid world setting/);
});

test('representative later terms and future years are blocked before NPC dispatch', async () => {
    const inputs = [
        'What is a smartphone?', 'What is the internet?', 'Do you use social media?',
        'Tell me about the moon landing?', 'What do you know about the moon landing?',
        'What happened in 1948?', 'Tell me about the year 1960?',
    ];
    for (const input of inputs) {
        assert.match(conversationLimitMessage(input, hotel.conversations.reception, worldSetting), /autumn 1947/);
        assert.equal(routeConversationInput(input, 'receptionist', [], null, hotel.conversations.reception, null,
            worldSetting).kind, 'clarify');
    }
    let calls = 0;
    const responder = { async respond() { calls++; return 'Should not be reached.'; } };
    const session = atNpc('reception', responder);
    const before = session.getSave();
    const historyLength = session.getSnapshot().conversation.history.length;
    for (const input of inputs) assert.equal(await session.submitMessage(input), false, input);
    assert.equal(calls, 0);
    assert.deepEqual(session.getSave(), before);
    assert.equal(session.getSnapshot().conversation.history.length, historyLength);
    assert.equal(session.getSave().version, 6);
});

test('an unresolved 1947 opening date and earlier history never become NPC knowledge automatically', async () => {
    const session = atNpc();
    const before = session.getSave();
    for (const input of ['What happened in 1947?', 'What happened in autumn 1947?', 'What happened in 1939?']) {
        assert.equal(conversationLimitMessage(input, hotel.conversations.reception, worldSetting), null);
        assert.equal(await session.submitMessage(input), false);
    }
    assert.deepEqual(session.getSave(), before);
    assert.equal(session.getSnapshot().conversation.history.length, 1);
});

test('English is explicit per NPC; known other-language forms are not translated into story questions', async () => {
    for (const profile of Object.values(hotel.conversations)) {
        assert.deepEqual(profile.understoodLanguages, ['en']);
        assert.match(conversationLimitMessage('¿Dónde está Daniel?', profile, worldSetting), /no authored dialogue in that language/);
        assert.match(conversationLimitMessage('Parlez-vous français?', profile, worldSetting), /no authored dialogue in that language/);
    }
    const session = atNpc();
    const before = session.getSave();
    for (const input of ['¿Dónde está Daniel?', '¿Habla español?', 'Parlez-vous français?', 'Wie geht es Ihnen?']) {
        assert.equal(await session.submitMessage(input), false);
    }
    assert.deepEqual(session.getSave(), before);
    assert.equal(session.getSnapshot().conversation.history.length, 1);
    assert.doesNotMatch(session.getSnapshot().conversation.error, /German|Deutsch/, 'unknown wording is not confidently identified');
    const bilingualFixture = { ...hotel.conversations.reception, understoodLanguages: ['en', 'es'] };
    assert.equal(conversationLimitMessage('¿Dónde está Daniel?', bilingualFixture, worldSetting), null);
    assert.equal(routeConversationInput('¿Dónde está Daniel?', 'receptionist', [], null, bilingualFixture, null,
        worldSetting).kind, 'clarify', 'declared comprehension does not implement translation');
    assert.throws(() => validateWorld({ ...hotel, conversations: { ...hotel.conversations,
        reception: { ...bilingualFixture, understoodLanguages: ['en', 'en'] } } }), /Invalid NPC profile/);
});

test('NPC-specific authored knowledge and protected action routes remain isolated', async () => {
    assert.match(hotel.conversations.reception.personality, /professional.*cooperative with reasonable questions/);
    assert.doesNotMatch(hotel.conversations.reception.topics.account.line.text, /hurr/i);
    const arthur = atNpc();
    assert.ok(await arthur.submitMessage('Have you seen Daniel Mercer?'));
    assert.match(arthur.getSnapshot().conversation.history.at(-1).text, /cannot say it was Daniel Mercer/);
    assert.deepEqual(arthur.getSnapshot().entries, []);
    const before = arthur.getSave();
    assert.equal(await arthur.submitMessage('What is a smartphone?'), false);
    assert.deepEqual(arthur.getSave(), before);
    assert.ok(await arthur.submitMessage('What was he wearing?'), 'rejected later references leave Phase 2B context intact');
    assert.match(arthur.getSnapshot().conversation.history.at(-1).text, /carrying a coat/);
    const evelyn = atNpc('client');
    assert.ok(await evelyn.submitMessage('Who is Daniel?'));
    assert.match(evelyn.getSnapshot().conversation.history.at(-1).text, /Daniel is my brother/);
    assert.deepEqual(evelyn.getSnapshot().entries, []);
    const porter = atNpc('porter');
    assert.equal(await porter.submitMessage('Who is Daniel?'), false);
    const protectedPhrase = { phrase: 'Share the test information', informationId: 'test-information', recipientId: 'receptionist' };
    assert.equal(routeConversationInput(protectedPhrase.phrase, 'receptionist', [protectedPhrase], null,
        hotel.conversations.reception, null, worldSetting).kind, 'action');
    assert.equal(routeConversationInput(`${protectedPhrase.phrase} about a smartphone`, 'receptionist', [protectedPhrase], null,
        hotel.conversations.reception, null, worldSetting).kind, 'clarify');
});
