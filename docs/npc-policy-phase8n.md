# Phase 8N: Arthur policy and response contract

**Historical contract:** Phase 8P retires the `visitor-next-unknown` and `daniel-checkout-time-unknown` IDs shown below rather than reusing their meanings. Phase 8S also supersedes the `room-occupant-unknown` entry with [Daniel's authored Room 407 assignment](npc-policy-phase8s.md). See the [Phase 8P policy and replay](npc-policy-phase8p.md). Older evaluation decisions remain historical evidence, not current authorization.

The later [Phase 8O.1 human review workflow](npc-lab-human-review.md) is development-only and preserves this contract's automated decisions as separate evidence.

This is an experimental NPC Lab record. It changes neither playable dialogue, saves, nor Chapter 1 canon. [Phase 8M](npc-policy-foundation.md) is a historical baseline.

## Contract audit

The previous model response repeated knowledge selection in `knowledgeIds`, `disclosedFactIds`, `uncertaintyIds`, and `leadIds`. Version 2 asks for `contractVersion`, `meaning`, `questionKind`, `contextReferences`, `knowledgeIds`, `purpose`, and `response`. The model proposes an interpretation and selects candidate IDs; independent focus, intent, relevance, possession, conditions, and safety checks remain authoritative. Prior-turn references are bounded and cannot turn player assertions into facts. The prose is experimental and unverified.

| Old field | Version 2 | Responsibility retained |
| --- | --- | --- |
| `meaning`, `questionKind`, `purpose` | Retained | Interpretation for review; independently checked. |
| `contextReferences` | Retained | Valid prior selected context only. |
| `knowledgeIds` | Retained | Candidate selection, not proof of expression or truth. |
| `disclosedFactIds`, `uncertaintyIds` | Removed from model schema | Engine derives **selected category** diagnostics from authored ID types. |
| `leadIds` | Removed from model schema | Empty in normalized v2; authored leads/effects remain separate policy decisions. |
| State effects | Not accepted | Extra fields fail validation; no state mutation. |
| Prohibited claims | Never selectable | Narrative constraints and bounded prose screening; prohibited IDs fail closed. |

Raw model output and normalized metadata are separately retained in the Lab UI/export. The derived `selectedFactCategoryIds`, `selectedUncertaintyCategoryIds`, `selectedImpressionIds`, and `selectedLeadCandidateIds` describe authored **types** of selected IDs. `actuallyExpressedIds` and `verifiedIds` remain empty. A selected ID cannot prove what the prose said. Existing v1 fixtures and reviewed records remain readable unchanged; no save migration or additional model request is needed.

## Arthur migration inventory

All positive entries read authored text from `src/content/npcs.ts` through `src/dev/npcLabKnowledge.ts`; policy focus/intent/conditions live in `src/dev/arthurPolicyShadow.ts`. Every entry requires a direct question plus a matching capability, relevance, possession, and safety check. No lead or effect is automatically granted. Types: O observation, R hotel record/reported, I subjective impression, U authored uncertainty, P procedure/lead candidate.

| ID | Source under `reception.topics` | Type | Focus / question |
| --- | --- | --- | --- |
| `arthur-role` | `introduction.line` | R | introduction / self-introduction |
| `midnight-account` | `account.contextualReplies.person-about-context` | O | sighting / observation |
| `desk-task-and-brief-look` | `account.contextualReplies.observation-gap` | O | sighting / observation or gap |
| `visitor-pace-impression` | `account.contextualReplies.visitor-pace` | I | sighting / impression |
| `visitor-face-unknown` | `account.contextualReplies.person-face` | U | sighting / observation, gap, identity |
| `visitor-identity-unknown` | `account.contextualReplies.person-identity` | U | sighting / identity |
| `visitor-clothing-unknown` | `account.contextualReplies.person-clothing` | U | sighting / observation, identity |
| `visitor-time-estimate` | `account.contextualReplies.sighting-when` | O | sighting / observation |
| `visitor-crossed-lobby` | `account.contextualReplies.event-next` | O | sighting / departure follow-up |
| `visitor-next-unknown` | `account.contextualReplies.event-next` | U | sighting / departure follow-up |
| `room-origin-unknown` | `account.contextualReplies.sighting-where` | U | sighting / room origin |
| `daniel-checkout-register` | `checkout.line` | R | checkout / record, irregularity, witness |
| `daniel-checkout-unwitnessed` | `checkout.contextualReplies.checkout-witness` | O | checkout / record or witness |
| `daniel-checkout-not-handled-by-arthur` | `checkout.line` | O | checkout / record, witness, irregularity, handler |
| `daniel-checkout-initials-blank` | `checkout-detail.line` | R | checkout / irregularity |
| `daniel-checkout-handler-unknown` | `checkout.contextualReplies.checkout-handler` | U | checkout / irregularity or handler |
| `daniel-checkout-initials-reason-unknown` | `checkout-detail.line` | U | checkout / irregularity |
| `daniel-checkout-time-unknown` | `account.contextualReplies.checkout-when` | U | checkout / record or witness |
| `daniel-name-on-register` | `account.contextualReplies.person-acquaintance` | R | guest register / Daniel or record inquiry |
| `register-location` | `register.line` | P | guest register / record inquiry |
| `room-occupant-unknown` | `room.contextualReplies.place-occupant` | U | Room 407 / occupancy |
| `room-access` | `room.line` | P | Room 407 / access, no automatic effect |
| `room-407-location` | `room.line` | P | Room 407 / location |

`visitor-identity-not-established`, `visitor-room-not-established`, `visitor-departure-not-established`, and `daniel-departure-not-established` remain prohibited-claim constraints, never selectable knowledge. `register-access-unresolved` and `disclosure-policy-unresolved` are unauthored gaps, not Arthur's opinions. Whether Kane may inspect the register and any general guest-disclosure policy require an author decision. The authored `visitor-identity-unknown` line hypothetically mentions Daniel; it conveys uncertainty, not identification, and needs human wording review before playable use.

## Intent, focus, and historical replay

The reusable profile relates broad `observation` to narrower `observation-gap`. An independent gap cue can validate a broad model label only through the narrower capability and its knowledge restrictions. Observation and departure remain incompatible. Checkout, guest/register, Room 407, and midnight sighting have separate focus and capability definitions. A guest-status cue was narrowed so asking whether Daniel still stays resolves to checkout. Phase 8M selected-turn trust, stale/unselected boundaries, and the two-clarification carry-forward limit remain unchanged.

`tests/fixtures/npcLabPhase8M.json` preserves all 14 original plans. “Accept” means **structural authorization**, never factual approval. Each B/C pair below gives original live → 8M → 8N **unchanged input**:

| Turn / question | B and C result | Remaining reason / separate correction |
| --- | --- | --- |
| 1 / unusual midnight activity | accept → accept → accept | None. |
| 2 / desk task | reject → accept → accept | Selected sighting supports relative time. |
| 3 / good look | reject → reject → accept | Broad observation is compatible with independently supported observation-gap. |
| 4 / hurry | reject → accept → accept | Authored impression and selected sighting. |
| 5 / possible Daniel identity | reject → reject → reject | Both cite prohibited `visitor-identity-not-established`. A **separate** v2 draft selects face/identity uncertainty with corrected prose. |
| 6 / room origin | reject → reject → reject | Both cite prohibited `visitor-room-not-established`. A **separate** v2 draft uses `room-origin-unknown` without claiming unselected observations. |
| 7 / later destination | reject → reject → reject | Both label it `observation`, conflicting with independently supported `departure`. A **separate** corrected intent can use authored crossed-lobby/destination-unknown IDs. |

Phase 8N structurally accepts 8/14 **original** drafts versus 6/14 in 8M. Corrected drafts are tested separately and never inflate that count. Historical 8G/8I and checkout/reviewed-rewrite fixtures remain offline regression gates. A distinct original 8L.2 live export was not found in the repository or the supplied Downloads files; the available 8M midnight fixture is replayed as supplied, without inventing an earlier export. Wording is still unverified.

## Review, realization, and scale

Reviewed v1 examples and exports remain readable without alteration. Factual approval, preference, selected continuation, and verified testimony remain distinct. New uncertainty IDs can be reviewed explicitly; prohibited, restricted, or unspecified IDs cannot be positive style examples. Retrieval uses independently established relevance; rewrites are rechecked under the current policy. Raw and normalized plans remain separate in diagnostics.

The user-provided reviewed export `(3)` remains available locally and parses as four records (three rewritten, one approved); it was inspected without rewriting the file. The user-provided evaluation export `(4)` also remains available, while the repository fixture preserves the 14 midnight drafts for reproducible offline replay.

**A, authored realization:** strongest accuracy and authored withholding/deception, low inference cost, but repeated text and high authoring load. **B, constrained model prose:** more variation, with per-turn cost/latency and unresolved subtle factual or emotional implications; schema and prompt cannot prove accuracy. **C, hybrid:** engine selects authorized facts and response purpose, then uses reviewed variants or bounded style with deterministic fallback. It balances variation and authority, but needs review metadata and editorial work. Use A for playable Chapter 1 now; study C in the Lab. V2 removes redundant model decisions without allowing free investigative prose into gameplay.

`tests/npcPolicy.test.mjs` has test-only cooperative, reluctant, and dishonest profiles. They exercise truthful answers/uncertainty, authored evasion until conditions are satisfied, and authored false statements that change after contradictory evidence. No model can invent a lie or effect. Arthur-specific **content** lives in his profile/index and prompt; Arthur-specific **engine dependencies** remain in Lab intent assessment, prose screening, lookup, and server request construction. The reusable policy itself does not hardcode Arthur. Another offline test profile is viable; a second production NPC or live investigative integration still requires authored knowledge, focus/intent cues, reviewed realization, and a fresh safety audit.

Open decisions: review Arthur's hypothetical Daniel wording, register-access and guest-disclosure policy, and eventual realization strategy. Short direct checkout/witness/pace wording remains a proposal, not a playable dialogue change. Live evaluation requires separate authorization; offline structural success cannot establish conversational quality.
