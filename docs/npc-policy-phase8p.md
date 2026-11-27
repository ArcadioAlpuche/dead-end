# Phase 8P — narrative utility and conversational authorization

**Status:** Implemented for Arthur's authored dialogue and the development-only NPC Lab. This does not enable generated investigative prose in playable gameplay. The original evaluation, disagreement, and review exports in Downloads were read without modification; `tests/fixtures/npcLabPhase8POriginal.json` is a compact regression copy of their relevant fields.

## Investigation-oriented dialogue

Dead End is an investigation game. An NPC may give a direct answer, relevant supporting information, or an appropriate investigative suggestion in one coherent response. Players should be challenged by evidence, contradictions, testimony, and decisions, rather than by asking separately for every ordinary detail. Unrelated material and restricted information remain outside the reply. An investigative suggestion does not prove a connection between its subject and an observed event.

Arthur is honest, cooperative, and professionally careful about speculation. The present profile needs no numeric cooperativeness or trust score. If later NPCs differ in their willingness to volunteer, conceal, or speculate, authored profiles can express those traits only when a concrete dialogue need appears.

## Approved Arthur knowledge

- The register has **no recorded checkout time** for Daniel Mercer. No explanation for the missing time is authored.
- Arthur saw an unidentified person come down the stairway around midnight carrying a coat, cross the lobby, and **leave the hotel**. They seemed to move quickly, which is his impression. He did not see their face clearly, their room of origin, or their destination after leaving. The person is not established as Daniel.
- Room 407 is vacant and available to inspect. Arthur may suggest it during the stairway account or room-origin discussion, but cannot connect the visitor to it. Existing room-access conditions remain authoritative.

The new account creates `receptionist-midnight-account-v3` as attributed testimony. Saved `receptionist-midnight-account-v2` and older `receptionist-account` records retain their original text; loading them does not rewrite history. There is no save-schema change.

## Original export and revised replay

The supplied evaluation has 11 questions and 22 B/C drafts. Before edits, the recorded 22 decisions were reproduced exactly under the original conditions: **10 accepted, 12 rejected**. The fixture retains each original decision and reason. Under the revised policy and approved canon, the same raw drafts produce **17 accepted, 5 rejected**. “Accepted” here means structurally authorized for human review; it does not verify generated prose.

| Turn | Subject | Original B/C | Revised B/C | Interpretation |
| --- | --- | --- | --- | --- |
| 1 | Daniel staying | R/R | R/A | Guest-record wording may answer from the register; occupancy remains unproven. |
| 2 | Personally saw Daniel leave | R/R | A/A | Explicit Daniel subject now resolves; Arthur did not witness Daniel's departure. |
| 3–4 | Irregularity and handler | A/A each | A/A each | Existing authored knowledge unchanged. |
| 5 | Checkout time | R/R | R/R | Old `daniel-checkout-time-unknown` ID is retired; a revised plan must cite the newly authored no-time record. |
| 6–8 | Sighting, desk task, pace | A/A each | A/A each | Existing observation and impression boundaries remain. |
| 9 | Visitor identity | R/R | A/A | The named Daniel comparison is a question, not identification evidence. |
| 10 | Visitor room origin | R/R | A/A | Conversational subject survives an untrusted continuation; room origin remains unknown. |
| 11 | Later destination | R/R | R/R | Old drafts omit the now-established hotel exit and cannot serve as complete revised accounts. |

The six recorded developer disagreements concern turns **1 C, 2 C, 5 C, 9 C, 10 C, 11 C**. Turn 1 was an overly strict intent-label conflict; turn 2 had an unresolved focus despite explicit Daniel naming; turn 5 lacked an authored positive answer under the old canon and is now a **narrative change**, not a historical false rejection; turn 9 lacked a supported visitor-identity cue; turns 10–11 lost focus after untrusted experimental continuations. Turn 10 also had a broad `room-location` label compatible with the narrower room-origin question. Turn 11's old wording and metadata remain insufficient after the approved departure change. Human acceptance of a validator disagreement did not itself grant policy authority or revise canon.

The four reviewed examples remain in their original records and use retained knowledge IDs (two register-status examples, a desk-task example, and a pace example). Their visible wording does not contradict the newly approved facts. The old checkout-time and destination IDs are retired rather than reassigned; historical plans using them fail revalidation. The existing review retrieval still requires current authorization and reviewed-example approval. A human override remains untrusted and cannot disclose knowledge or grant leads.

## Focus and authorization boundary

A player question can establish a *conversational subject* even when the selected experimental response is untrusted. `subjectFocusId` is derived from the player's wording and bounded prior focus, never from model prose. It is separate from selected-turn authorization, verified disclosures, testimony, evidence, prerequisites, leads, and effects. Explicit topic changes replace it; a bare ambiguous pronoun with no viable recent subject remains unresolved. Context references claiming an authorized prior disclosure must still point to an authorized turn.

Compatible broad and narrow intent families are authored in Arthur's profile; mismatched subjects and unrelated intent families still fail. Every knowledge ID is checked for current focus, effective question kind, possession, disclosure conditions, and requested lead/effect IDs. Obvious prose checks catch named visitor identity, unsupported Room 407 origin, invented post-hotel destinations, and metadata omissions. These checks are intentionally limited: structural validation **cannot prove** every natural-language implication true. Generated B/C prose remains pending human review in the Lab and cannot change the playable session.

## Remaining limits

- Contextual subject recognition is bounded and may still clarify plausible paraphrases. Ambiguous pronouns after multiple plausible subjects need explicit wording.
- Old Lab sessions are recovered and revalidated against current policy. A stale draft may become rejected, but its original review and export remain separate and readable.
- The single shared `room-access` lead ID expresses an available inspection suggestion, not an automatic room entry, clue, or connection to the visitor.
- The policy does not infer why the checkout time is absent, identify the visitor, establish Daniel's physical departure, or specify the visitor's destination after the hotel.
