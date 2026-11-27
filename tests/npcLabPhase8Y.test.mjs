import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arthurLabPolicyState } from '../src/dev/arthurPolicyShadow.ts';
import { validateLabWithMode } from '../src/dev/npcLabPolicyMode.ts';
import { deriveLabConversationTrust, labPrefixSignature } from '../src/dev/npcLabTrust.ts';
import { formatLabEvaluation } from '../src/dev/npcLabContinuous.ts';

const phase8X = JSON.parse(readFileSync(new URL('./fixtures/npcLabPhase8XOriginal.json', import.meta.url)));

const proposal = (subjectId, knowledgeIds, extra = {}) => ({ contractVersion: 4,
    subjectId, referencedSubjectIds: [], contextReference: null, hypotheticalRelation: null,
    knowledgeIds, responseAct: 'answer', leadIds: [], response: 'A review draft.', ...extra });
const check = (question, raw, context = [], focusTurns = []) =>
    validateLabWithMode('hybrid', raw, question, context, focusTurns, arthurLabPolicyState(), context);
const danielContext = [{ player: 'Do you know Daniel Mercer?',
    arthur: 'I know his name from the register.' }];
const danielFocus = [{ npcId: 'receptionist', focusId: 'guest-register', authorized: true,
    subjectId: 'daniel-mercer' }];

test('all twelve original Phase 8X proposals replay with no lost authorizations', () => {
    assert.equal(phase8X.implementationRevision, 'phase-8w-hybrid-3');
    assert.equal(phase8X.proposalContractVersion, 4);
    assert.equal(phase8X.records.length, 6);
    const turns = [];
    let previouslyAuthorized = 0;
    let newlyAuthorized = 0;
    let flaggedWording = 0;
    for (const record of phase8X.records) {
        const trust = deriveLabConversationTrust(turns);
        for (const arm of ['B', 'C']) {
            const original = record.arms[arm];
            const result = validateLabWithMode('hybrid', original.rawPlan, record.question,
                record.authoredContext, trust.focusTurns,
                arthurLabPolicyState(trust.disclosedIds), record.experimentalContext);
            assert.equal(result.policy.decisions.every(item => item.allowed), true);
            if (original.validation.status === 'rejected') {
                if (result.policy.generatedProseStatus === 'flagged') {
                    assert.equal(result.validation.status, 'rejected');
                    flaggedWording++;
                } else assert.equal(result.validation.status, 'structured-valid-unverified-prose',
                    `${record.question} / ${arm}: ${result.validation.reason}`);
                newlyAuthorized++;
            } else {
                assert.equal(original.validation.status, 'structured-valid-unverified-prose');
                if (result.policy.generatedProseStatus === 'flagged') {
                    assert.equal(result.validation.status, 'rejected');
                    flaggedWording++;
                } else assert.equal(result.validation.status, 'structured-valid-unverified-prose',
                    `${record.question} / ${arm}: ${result.validation.reason}`);
                previouslyAuthorized++;
            }
        }
        turns.push({ id: record.turnId, question: record.question,
            selected: record.selection, trust: null });
    }
    assert.equal(previouslyAuthorized, 10);
    assert.equal(newlyAuthorized, 2);
    assert.equal(flaggedWording, 4, 'Known unsupported prose is rejected without revoking authored knowledge.');
});

test('incidental Room 407 assertion does not require a secondary reference for Daniel whereabouts', () => {
    const question = "I checked room 407, but he wasn't there. Do you know where he is?";
    const draft = proposal('daniel-mercer', ['daniel-current-whereabouts-unknown'],
        { response: 'I don’t know where Daniel is now.' });
    for (const contextReference of [null, 0]) {
        const result = check(question, { ...draft, contextReference }, danielContext, danielFocus);
        assert.equal(result.validation.status, 'structured-valid-unverified-prose', result.validation.reason);
        assert.deepEqual(result.policy.authorizedKnowledgeIds, ['daniel-current-whereabouts-unknown']);
        assert.deepEqual(result.policy.authorizedLeadIds, []);
        assert.match(result.policy.renderedText, /do not know where Daniel Mercer is now/);
    }
    assert.equal(check(question, draft).validation.status, 'rejected',
        'The player assertion and model subject cannot supply a missing person referent by themselves.');
    const roomFocus = [{ ...danielFocus[0], subjectId: 'room-407', focusId: 'room-407' }];
    assert.equal(check(question, draft, danielContext, roomFocus).validation.status, 'rejected');
    assert.equal(check('I checked Room 407. Was he there?', draft, danielContext, danielFocus)
        .validation.status, 'rejected', 'A deictic room reference remains necessary.');
});

test('necessary entities and relationships still require secondary references', () => {
    const assigned = proposal('daniel-mercer', ['daniel-room-407-register'],
        { response: 'The register lists Daniel Mercer in Room 407.' });
    assert.equal(check('Was Daniel Mercer assigned Room 407?', assigned).validation.status, 'rejected');
    assert.equal(check('Was Daniel Mercer assigned Room 407?', { ...assigned,
        referencedSubjectIds: ['room-407'] }).validation.status, 'structured-valid-unverified-prose');
    const hypothetical = proposal('midnight-visitor', ['visitor-identity-unknown'],
        { response: 'It could have been Daniel Mercer, but I could not identify the person.' });
    assert.equal(check('Was the midnight visitor Daniel Mercer?', hypothetical).validation.status, 'rejected');
    assert.equal(check('Was the midnight visitor Daniel Mercer?', { ...hypothetical,
        referencedSubjectIds: ['daniel-mercer'], hypotheticalRelation: {
            subjectId: 'midnight-visitor', objectId: 'daniel-mercer' } }).validation.status,
    'structured-valid-unverified-prose');
    assert.equal(check('Who was he?', proposal('daniel-mercer', ['daniel-name-on-register']))
        .validation.status, 'rejected');
    assert.equal(check('Tell Evelyn where Daniel is.', proposal('daniel-mercer',
        ['daniel-current-whereabouts-unknown'])).validation.status, 'rejected');
});

test('selected human-reviewed knowledge supplies focus diagnostics without trusting prose or override', () => {
    assert.equal(JSON.parse(formatLabEvaluation([])).implementationRevision, 'phase-8z-hybrid-5');
    const selected = { origin: 'human-corrected', text: 'I know the name from the register.',
        knowledgeIds: ['daniel-name-on-register'], leadIds: [],
        validation: 'structured-valid-unverified-prose', reviewStatus: 'human-corrected' };
    const first = { id: 'first', question: 'Do you know who Daniel Mercer is?', selected,
        trust: { prefixSignature: labPrefixSignature([]), selectedText: selected.text,
            focusId: null, subjectId: 'daniel-mercer',
            authorizedKnowledgeIds: ['daniel-name-on-register'],
            verifiedKnowledgeIds: ['daniel-name-on-register'], source: 'human-reviewed' } };
    const trust = deriveLabConversationTrust([first]);
    assert.equal(trust.turns[0].status, 'selected-knowledge-supported');
    assert.equal(trust.turns[0].focusId, 'guest-register');
    assert.deepEqual(trust.turns[0].verifiedIds, ['daniel-name-on-register']);
    assert.equal(trust.focusTurns[0].subjectId, 'daniel-mercer');
    assert.deepEqual(trust.disclosedIds, ['daniel-name-on-register']);
    assert.equal(deriveLabConversationTrust([{ ...first,
        trust: { ...first.trust, prefixSignature: 'stale' } }]).turns[0].status,
    'untrusted-or-stale-selection');
    assert.deepEqual(deriveLabConversationTrust([{ ...first,
        selected: { ...selected, origin: 'human-override' } }]).disclosedIds, []);
    const next = check("Do you know where he is?", proposal('daniel-mercer',
        ['daniel-current-whereabouts-unknown'], { response: 'I do not know where Daniel is now.' }),
    [{ player: first.question, arthur: first.selected.text }], trust.focusTurns);
    assert.equal(next.validation.status, 'structured-valid-unverified-prose', next.validation.reason);
});
