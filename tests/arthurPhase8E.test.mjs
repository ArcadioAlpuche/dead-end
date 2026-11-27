import test from 'node:test';
import assert from 'node:assert/strict';
import { hotel } from '../src/content/hotel.ts';
import { GameSession } from '../src/core/session.ts';
import { parseSave } from '../src/core/validation.ts';
import { mockResponder } from '../src/conversation/mockResponder.ts';
import { arthurInvestigativePolicy } from '../src/conversation/arthurInvestigativeRoutes.ts';
import { arthurLabKnowledgeById } from '../src/dev/npcLabKnowledge.ts';

function atDesk(saved) {
    const session = new GameSession(hotel, saved, mockResponder, arthurInvestigativePolicy);
    assert.ok(session.moveTo({ x: 730, y: 660, facing: 1 }));
    assert.ok(session.interact('receptionist'));
    return session;
}

const reply = session => session.getSnapshot().conversation.history.at(-1).text;

test('checkout entry, eyewitness limit, and blank clerk initials remain distinct testimony', async () => {
    const session = atDesk();
    assert.ok(await session.submitMessage('Did Daniel check out?'));
    assert.match(reply(session), /register marks Daniel Mercer checked out.*did not process.*see him leave/i);
    assert.ok(await session.submitMessage('Did you see him leave?'));
    assert.match(reply(session), /did not see Daniel Mercer leave/i);
    assert.ok(await session.submitMessage('Did Daniel leave the hotel?'));
    assert.match(reply(session), /register marks Daniel Mercer checked out.*did not process.*see him leave/i);
    assert.ok(await session.submitMessage('Was there anything unusual about his checkout?'));
    assert.match(reply(session), /processing clerk’s initials box.*blank.*do not know why.*does not.*prove/i);
    assert.deepEqual(session.getSave().discoveries.map(item => item.id),
        ['receptionist-checkout-account', 'receptionist-checkout-irregularity']);
    assert.ok(await session.submitMessage('What was missing from the record?'));
    assert.ok(await session.submitMessage('Who handled the checkout?'));
    assert.match(reply(session), /did not handle it and cannot tell who did/i);
    assert.equal(session.getSave().discoveries.length, 2);
    assert.ok(!/fraud|conspir|cover.up/i.test(reply(session)));
    const restored = atDesk(parseSave(session.getSave(), hotel));
    assert.deepEqual(restored.getSave().discoveries, session.getSave().discoveries);
});

test('midnight sighting preserves subjective pace and unknown identity, room, and destination', async () => {
    const session = atDesk();
    assert.ok(await session.submitMessage('What did you see around midnight?'));
    assert.match(reply(session), /desk paperwork.*stairway.*coat.*seemed.*quickly/i);
    assert.ok(await session.submitMessage("Why didn't you get a better look?"));
    assert.match(reply(session), /desk paperwork.*looked up briefly/i);
    assert.ok(await session.submitMessage('Which room did the person come from?'));
    assert.match(reply(session), /stairway.*did not see.*room/i);
    assert.ok(await session.submitMessage('Did they seem nervous?'));
    assert.match(reply(session), /impression.*cannot say they were nervous/i);
    assert.ok(await session.submitMessage('Could that have been Daniel?'));
    assert.match(reply(session), /could have been Daniel.*did not.*identify/i);
    assert.deepEqual(session.getSave().discoveries.map(item => item.id), ['receptionist-midnight-account-v3']);
    assert.ok(!JSON.stringify(session.getSave()).includes('bellweather-midnight-visitor'));
});

test('Lab knowledge matches authored record and separates pace from observation', () => {
    assert.equal(arthurLabKnowledgeById('daniel-checkout-register').kind, 'hotel-record');
    assert.match(arthurLabKnowledgeById('daniel-checkout-initials-blank').statement, /initials box.*blank/i);
    assert.equal(arthurLabKnowledgeById('visitor-pace-impression').kind, 'subjective-impression');
    assert.equal(arthurLabKnowledgeById('visitor-room-not-established').kind, 'prohibited-claim');
});
