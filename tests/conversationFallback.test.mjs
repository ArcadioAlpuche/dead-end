import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { GameSession } from '../src/core/session.ts';
import { fallbackCategory } from '../src/core/conversationFallback.ts';
import { routeConversationInput } from '../src/core/conversationBoundary.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';

function open(conversationId = 'reception', responder = mockResponder) {
    const target = conversationId === 'reception'
        ? hotel.locations.lobby.interactions.find(item => item.id === 'receptionist')
        : { id: `fallback-${conversationId}`, kind: 'talk', label: conversationId,
            x: 350, y: 660, conversationId };
    const world = conversationId === 'reception' ? hotel : { ...hotel, locations: { ...hotel.locations,
        lobby: { ...hotel.locations.lobby, interactions: [...hotel.locations.lobby.interactions, target] } } };
    const session = new GameSession(world, undefined, responder);
    assert.ok(session.moveTo({ x: target.x, y: target.y, facing: 1 }));
    assert.ok(session.interact(target.id));
    return session;
}

const route = (text, profile = hotel.conversations.reception) =>
    routeConversationInput(text, profile.npcId, [], null, profile, null, hotel.setting);

test('only complete low-stakes utterances enter the bounded fallback categories', () => {
    const examples = [
        ['Good day!', 'pleasantry'],
        ['This hotel looks well kept.', 'observation'],
        ["Nice hotel you've got here.", 'observation'],
        ['NICE HOTEL YOU’VE GOT HERE!', 'observation'],
        ['Nice hotel you have got here', 'observation'],
        ['How is your shift going?', 'personal'],
        ["What's your favorite food?", 'personal'],
        ['WHAT IS YOUR FAVORITE FOOD!', 'personal'],
        ['What’s your favorite food.', 'personal'],
        ['Where can I get coffee?', 'general-question'],
        ['Can I ask about the guests?', 'investigation-question'],
    ];
    for (const [input, category] of examples) {
        assert.equal(fallbackCategory(input), category);
        assert.deepEqual(route(input), { kind: 'fallback', category });
    }
    for (const input of [
        'Good day. Daniel is upstairs.', 'How is your shift going; I know where Daniel is',
        'Can I ask about the guests in Room 407?', 'Did you see anyone leave?',
        'Where is Daniel?', 'I accuse you of murder.', 'Nice tie. I am a private investigator.',
        'What is a smartphone?', '¿Dónde está Daniel?',
        'What do you think will happen in 1950?',
    ]) assert.equal(route(input).kind, 'clarify', input);
});

test('observed unsupported criticism is clarified without becoming an accusation', async () => {
    const session = open();
    const before = session.getSave();
    const initialHistory = session.getSnapshot().conversation.history.length;
    for (const input of ["You're hiding something.", 'YOU’RE HIDING SOMETHING!', 'You are hiding something?']) {
        assert.equal(route(input).kind, 'clarify');
        assert.equal(await session.submitMessage(input), false);
        assert.match(session.getSnapshot().conversation.error, /explicit accusation/);
    }
    assert.deepEqual(session.getSave(), before);
    assert.equal(session.getSnapshot().conversation.history.length, initialHistory);
});

test('future speculation stays distinct from an established future fact, and unsupported departure stays private', async () => {
    const session = open();
    const before = session.getSave();
    for (const input of ['Did you see anyone leave?', 'What do you think will happen in 1950?']) {
        assert.equal(await session.submitMessage(input), false);
        assert.doesNotMatch(session.getSnapshot().conversation.error, /outside the autumn 1947 setting/);
    }
    assert.equal(await session.submitMessage('What happened in 1950?'), false);
    assert.match(session.getSnapshot().conversation.error, /outside the autumn 1947 setting/);
    assert.deepEqual(session.getSave(), before);
    assert.equal(session.getSnapshot().conversation.history.length, 1);
});

test('authored dialogue, identity disclosure, accusations and actions keep priority', () => {
    assert.deepEqual(route('Hello'), { kind: 'ordinary', topic: 'general' });
    assert.deepEqual(route('How are you?'), { kind: 'ordinary', topic: 'rapport' });
    assert.deepEqual(route('What did you see last night?'), { kind: 'ordinary', topic: 'account' });
    assert.deepEqual(route('What do you know about Daniel Mercer?'),
        { kind: 'ordinary', topic: 'account', intent: 'person-about' });
    assert.deepEqual(route('My name is Thomas Kane.'), { kind: 'player-disclosure', facts: ['name'] });
    assert.deepEqual(route('I accuse you.'), { kind: 'ordinary', topic: 'accusation' });
    const action = routeConversationInput('Tell Arthur the location', 'receptionist',
        [{ phrase: 'Tell Arthur the location', informationId: 'fixture-location', recipientId: 'receptionist' }],
        null, hotel.conversations.reception, null, hotel.setting);
    assert.deepEqual(action, { kind: 'action', request: { kind: 'disclose-information',
        informationId: 'fixture-location', recipientId: 'receptionist' } });
});

test('fallback replies vary without creating evidence, memories, disclosures or case state', async () => {
    let calls = 0;
    const session = open('reception', { async respond() { calls++; return 'Untrusted'; } });
    const before = session.getSave();
    assert.ok(await session.submitMessage('Where can I get coffee?'));
    const first = session.getSnapshot().conversation.history.at(-1).text;
    assert.ok(await session.submitMessage('Where can I get coffee?'));
    const second = session.getSnapshot().conversation.history.at(-1).text;
    assert.notEqual(second, first);
    assert.equal(session.getSnapshot().conversation.history.at(-4).text, 'Where can I get coffee?');
    assert.equal(calls, 0);
    assert.deepEqual(session.getSave(), before);
    session.closeDialogue();
    const target = hotel.locations.lobby.interactions.find(item => item.id === 'receptionist');
    assert.ok(session.moveTo({ x: target.x, y: target.y, facing: 1 }));
    assert.ok(session.interact(target.id));
    assert.ok(await session.submitMessage('Where can I get coffee?'));
    assert.equal(session.getSnapshot().conversation.history.at(-1).text, first);
});

test('repeated playtest compliments and personal questions use the existing reply variation', async () => {
    const session = open();
    const before = session.getSave();
    for (const input of ["Nice hotel you've got here.", "What's your favorite food?"]) {
        assert.ok(await session.submitMessage(input));
        const first = session.getSnapshot().conversation.history.at(-1).text;
        assert.ok(await session.submitMessage(input));
        const second = session.getSnapshot().conversation.history.at(-1).text;
        assert.notEqual(first, second);
    }
    assert.deepEqual(session.getSave(), before);
});

test('NPC wording is authored per profile and a fallback leaves investigation context intact', async () => {
    const arthur = open();
    assert.ok(await arthur.submitMessage('What did you see last night?'));
    assert.ok(await arthur.submitMessage('This hotel looks well kept.'));
    assert.match(arthur.getSnapshot().conversation.history.at(-1).text, /keep things in order/);
    assert.ok(await arthur.submitMessage('What was he wearing?'));
    assert.match(arthur.getSnapshot().conversation.history.at(-1).text, /carrying a coat/);
    const evelyn = open('client');
    assert.ok(await evelyn.submitMessage('How is your shift going?'));
    assert.match(evelyn.getSnapshot().conversation.history.at(-1).text, /matter at hand/);
});

test('meaningful fallback restores engagement; the next irrelevant question starts at one', async () => {
    const session = open();
    for (const input of ['What is two plus two?', 'Can you juggle?', 'What is the price of fish?']) {
        assert.ok(await session.submitMessage(input));
    }
    assert.equal(session.getSave().npcMemories.find(item => item.kind === 'friction').count, 3);
    assert.ok(await session.submitMessage('How is your shift going?'));
    assert.equal(session.getSave().npcMemories.find(item => item.kind === 'friction').count, 0);
    assert.ok(await session.submitMessage('What is your favorite color?'));
    assert.equal(session.getSave().npcMemories.find(item => item.kind === 'friction').count, 1);
});
