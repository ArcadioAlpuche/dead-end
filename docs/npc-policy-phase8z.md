# Phase 8Z — Generated prose grounding and review integrity (NPC Lab only)

This phase builds on [Phase 8Y](npc-policy-phase8y.md). The hybrid model proposal contract remains version 4. The Lab implementation revision is `phase-8z-hybrid-5`. Playable Chapter 1, Arthur's authored knowledge, saves, and story effects are unchanged. No live provider calls were made.

## Findings

The latest captured Phase 8Y session is preserved in compact form at `tests/fixtures/npcLabPhase8ZLiveOriginal.json`; the developer's full export remains outside the repository. All five captured human reviews selected the original wording but labeled it `human-corrected`. The final “Thank you” / “You're welcome” selection had no factual IDs and was reported as untrusted. A retrieved style example from the previous session claimed Arthur did not know Daniel personally despite selecting only register-name knowledge.

Structured authorization and factual prose review are different decisions. Selecting `daniel-name-on-register` permits the authored register claim; it does not establish personal acquaintance or whether Arthur has ever seen Daniel. Likewise, the checkout record does not establish a witnessed departure, and knowledge of the visitor leaving the hotel does not by itself support a statement about their later destination.

## Changes

- A bounded prose check flags a few high-signal unsupported claim families: personal acquaintance, ever having seen Daniel, directly seeing Daniel enter or leave, Daniel physically leaving the hotel, and uncertainty about the visitor's later destination without its own authored ID. It retains natural register and Room 407 paraphrases. A flagged draft cannot be selected as an accepted model answer, but its authored knowledge decision and safe authored rendering remain inspectable. The original Phase 8X and live proposals are not edited.
- Human review now records whether the reviewer changed wording, proposal metadata, both, or neither. An unchanged accepted response is `human-approved-original`, retaining its B/C origin; an actual change remains `human-corrected-system-accepted`. Original plans, decisions, and corrections stay in the export. Archived exports are not rewritten. Recoverable older Lab sessions are revalidated; a previously selected draft with a newly detected unsupported claim may require correction before continuing. Where an old unchanged review remains valid, its historical `human-corrected` label is retained on recovery.
- An explicitly approved social response can carry a valid `selected-social-no-facts` diagnostic. It grants no knowledge, leads, focus authority, or game effect. Prefix and selected-text checks still reject stale selections; obvious factual claims cannot use this social path.
- Retrieval excludes generated examples with detected unsupported claims or missing explicit review of factual knowledge IDs. The diagnostic explains why such examples remain visible but ineligible. Other human-reviewed examples remain eligible if their knowledge version, selected IDs, policy, and relevance match. The Lab describes these as human-reviewed style cues, never independently verified prose. Adding a new example requires a separate confirmation.

## Verification boundary and compatibility

The offline prose checks detect representative problems; they **do not independently verify semantic grounding**. Unflagged model prose is still `unverified`, and human factual review is a separate judgment. The check can miss novel unsupported claims or flag harmless wording; it is not a substitute for a comprehensive semantic verifier. A second model-based verifier might catch more paraphrases, but it would add provider cost, latency, its own errors, and no guarantee of correctness. This phase adds no such call.

The original Phase 8X proposals remain in their preserved fixture. The two Room 407 incidental-reference proposals still pass under the Phase 8Y rule; four formerly accepted drafts now fail draft selection because their prose contains known unsupported additions, while their authored knowledge remains authorized. The captured five-turn progression still supports Daniel's name, room, checkout record, access, and a natural closing when the first unsupported clause is removed in a separately labeled test correction. This does not turn the player's assertions into facts or require exact keywords.

## Next unscripted evaluation

Run `npm run dev-nolog`, open `http://127.0.0.1:8080/?npcLab=1`, choose **Hybrid semantic authorization (Lab only)** and **Continuous conversation (select a response before the next question)**, then confirm exported revision `phase-8z-hybrid-5`, contract version `4`, and Arthur knowledge version `arthur-authored-3`. Keep live mode off until a separately authorized evaluation. When comparing drafts, review `generatedProseStatus`, metadata gaps, the original and corrected review outcomes, selected trust, and retrieval exclusion reasons. Human-review any generated wording before treating it as a style example; structural authorization alone is insufficient.
