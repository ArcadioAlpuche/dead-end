# Phase 8U — Hybrid conversation continuity (NPC Lab only)

This revision changes only **Hybrid semantic authorization (Lab only)**. The playable dialogue path, save schema, and other Lab modes remain unchanged. New evaluation exports identify `phase-8u-hybrid-2`; Phase 8T exports retain `phase-8s-hybrid-1`.

## Phase 8T evidence and root causes

The requested `dead-end-arthur-npc-lab-evaluation (2)(1).json` was unavailable. The available `(2).json` file has the expected revision and six-turn conversation. Its 12 raw proposals and recorded decisions were copied into `tests/fixtures/npcLabPhase8TOriginal.json` without rewriting them. The five disagreement records were inspected separately. The archived session is Phase 8Q history, not Phase 8T.

All 12 B/C drafts were originally rejected. The first two proposed `visitor-identity` for the guest-register subject although their selected knowledge concerned Daniel's name. The old hybrid path still demanded an exact capability focus/question-kind pairing. It treated Daniel and Room 407 as competing primary subjects, required a newly introduced subject to exist in selected history, and rejected social thanks with empty subject/focus fields.

The selected authored first reply contained two register knowledge IDs. The deterministic focus resolver did not recognize its question, so the UI wrote no trusted selection: the intended verified disclosure was lost. The player's explicit mention still established a non-factual Daniel subject, but the next turn mentioned Room 407 and `he`; the old single-subject resolver switched to the room. This contributed to later pronoun failures. Human overrides remain untrusted for facts and leads.

## Contract and authority

Version-3 hybrid proposals now separately represent `subjectId`, `referencedSubjectIds`, `requestedInformation`, `proposedRelations`, `playerAssertions`, `knowledgeIds`, `responseAct`, and context indexes. New model requests require the added fields; older raw version-3 records remain parseable for replay. A person and location can occur in one question. A relationship may be proposed as a question or hypothesis but cannot be asserted as a verified fact. Player assertions and generated wording never prove that an inspection occurred or establish visitor identity.

Selected authored and reviewed replies can carry a conversational subject even when the deterministic phrase resolver has no focus. Lab session recovery revalidates and rebuilds that subject and any verified authored IDs instead of trusting a stored authority flag. The UI passes selected subjects to the Lab server only as non-factual context. Relevant, permitted knowledge may introduce a new subject, such as Arthur's unidentified visitor. Bare unsupported pronouns, stale context indexes, unknown named entities, and fabricated subject IDs still fail. Bounded social greeting, acknowledgment, and farewell acts require no subject, knowledge, lead, or effect and use short authored responses; their generated prose remains unverified. Historical social `answer` proposals remain parseable.

For a factual answer, the engine checks authored knowledge possession, the subject-to-knowledge focus relationship, disclosure conditions, willingness, leads, effects, and current state. The model's question-kind label is diagnostic; the engine selects a valid authored capability for each selected knowledge entry. The old exact focus/kind path remains intact for comparison. Protected pre-dispatch actions, authored entity relationships, knowledge possession, disclosure prerequisites, and lead/effect validation remain deterministic because they control story authority.

Arthur's existing authored `person-whereabouts` reply now supplies a Lab knowledge ID for his lack of knowledge about Daniel's present location. It is distinct from Daniel's historical Room 407 assignment. The safe renderer joins authorized authored statements. It can repeat information and is provisional. Generated prose remains separate; basic diagnostics flag obvious factual clauses missing their corresponding selected ID. An unflagged draft is not proven accurate.

## Offline results and reviewed examples

The original 12 raw Phase 8T proposals retain their recorded rejection statuses. Under this revision, 2 social thanks proposals structurally pass with zero knowledge; 10 still reject. Three original proposals reach knowledge authorization but have draft metadata gaps. No original investigative draft is silently approved. Separately corrected proposals form a selected six-turn conversation covering Daniel's introduction, room assignment versus current whereabouts, checkout, visitor introduction, a hypothetical identity comparison, and thanks. Held-out questions cover varied wording and ambiguity. Existing cooperative, reluctant, and dishonest fixtures enforce authored conditions independently of the model's question-kind wording. Browser tests exercise the actual authored-A selection, next-turn context, and a human-reviewed B continuation; all provider replies are mocked.

The available reviewed package contains four `arthur-authored-2` records: three have passing factual reviews and one does not. All remain excluded from `arthur-authored-3` retrieval. A future reapproval tool could compare old and current authored sources, verify each ID's meaning and disclosure conditions, run current policy and prose checks, then ask a human to approve a *new* current-version example. Changed Room 407 canon and uncertain reviews require fresh review. No stale example is auto-upgraded here.

## Limits

Subject grounding can miss natural paraphrases and subtle false premises. A selected subject is Lab conversation context, not game authority. Relationship fields do not prove that the model understood a hypothetical. Metadata checks cover only recognizable clauses and cannot prove semantic completeness or factual correctness. Live-model reliability and conversational quality still require a controlled evaluation.
