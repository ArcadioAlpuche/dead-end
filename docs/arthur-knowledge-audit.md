# Arthur Finch knowledge audit — Phase 8D

**Status:** Historical Phase 8D/8E audit. The table and layout discussion below document the earlier account and are superseded where noted by the [approved Phase 8P update](npc-policy-phase8p.md) and [Phase 8S Room 407 assignment](npc-policy-phase8s.md). `src/content/npcs.ts` is the current public, attributed conversation source.

**Current Phase 8P correction:** Arthur saw the unidentified visitor leave the hotel after crossing the lobby; he does not know where they went afterward. The register has no recorded checkout time. He may mention vacant, inspectable Room 407 without connecting the visitor to that room. Current testimony uses `receptionist-midnight-account-v3`; the v2 record below stays unchanged for old saves.

| Category | Current authored material | Provenance and limit |
| --- | --- | --- |
| Direct observation | Arthur says he looked up briefly from desk paperwork around midnight, saw an unidentified person emerge from the stairway carrying a coat, and saw them pass through the lobby. He did not get a clear look at their face or see where they went afterward. | `reception.topics.account` and its contextual replies in `src/content/npcs.ts`; the new `receptionist-midnight-account-v2` is **testimony**, not a verified world event. The older `receptionist-account` record remains for existing saves. |
| Subjective impression | The person *seemed* to be moving quickly to Arthur. | `account.contextualReplies.visitor-pace`. This is not proof of flight, fear, or wrongdoing. |
| Hotel record and duty | Arthur keeps the desk; the register records Daniel checked out; the processing-clerk initials box is blank. He did not process the entry. He can point to Room 407 and the register. | `checkout`, `checkout-detail`, `introduction`, `register`, and `room`. A marked entry is distinct from a witnessed departure; a blank field is not fraud. |
| Explicit uncertainty | Arthur cannot identify the midnight person, their room of origin, or destination. He did not see Daniel leave, cannot identify who processed the checkout from the incomplete entry, and does not know why the initials are blank. | Authored contextual replies. His limits do not prove the hidden truth. |
| Inference or suspicion | Arthur can recognize that the blank initials field is an irregularity worth explaining, but does not infer wrongdoing. | `checkout-detail.line`. No positive theory about cause or culprit is authorized. |
| Concealed information | **None established for Arthur.** He is not deliberately misleading Kane or covering for anyone. | Approved Phase 8E direction replaces the earlier deception proposal. |
| Unspecified | Guest-register access policy, who actually processed Daniel's entry, why the initials field is blank, other hotel records, and the exact route Daniel took after leaving his belongings. | Absence of authoring is not a claim that Arthur is deliberately unable to know. |

The Chapter 1 brief establishes that Daniel stayed at the hotel and left belongings behind. Phase 8E establishes that he left hurriedly and the register marks him checked out. It does **not** establish that Arthur personally witnessed Daniel leave or linked the midnight visitor to him or Room 407. Proposed future timeline details in the Chapter 1 plan remain excluded from Lab knowledge.

## Approved midnight account and layout check

Arthur was occupied with routine front-desk paperwork. He looked up briefly and saw an unidentified person emerge from the stairway carrying a coat. They seemed to move quickly to him. He saw them pass through the lobby but not where they went afterward. He did not see them leave a particular room or get a clear view of their face. He cannot establish their identity, guest status, or hotel departure.

This is spatially plausible with the illustrated lobby's desk at `x=440–1020`, Arthur at `x=730`, the stair opening to the east, and the continuous lower route. The static art and movement geometry do not specify an exact historical path or eye line. Passing through the lobby does not mean exiting by the street door.

The approved checkout discrepancy is the **blank processing-clerk initials box** on Daniel's marked checkout entry. Arthur knows the field is blank; he does not know why or who processed the entry. This is available through normal questioning and is not a fraud finding. A physical register inspection and other documents remain future work.

## Knowledge modeling rule for later authoring

Keep direct observations, hotel records, subjective impressions, inferences, explicit uncertainty, and unspecified gaps distinct, each with an authored source. “They seemed hurried” remains Arthur's report and cannot become the world-state assertion “the visitor was fleeing.” Reviewed examples are style cues only and cannot grant new knowledge. The Lab knowledge package advances to version 2; older reviewed examples remain stored but are not silently reused under changed facts.
