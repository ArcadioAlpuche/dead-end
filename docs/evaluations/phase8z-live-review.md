# Phase 8Z live NPC Lab review — experimental, noncanonical

The [original captured export](phase8z-live-original.json) is preserved byte-for-byte from `dead-end-arthur-npc-lab-evaluation (1).json` (SHA-256 `ad65666d61520fb43820cbf5f0850cb584e64918d3dca83b899584e13af84b46`). It records implementation `phase-8z-hybrid-5`, proposal contract `4`, six conversation turns, and 12 generated B/C proposals. This file is a developer evaluation record, **not story canon or a reviewed dialogue registry**. Player assertions, generated wording, human corrections, and overrides do not establish evidence, hotel policy, or Arthur's knowledge.

## Recorded outcomes

| Measure | Captured result |
| --- | ---: |
| Conversation turns / generated proposals | 6 / 12 |
| Structurally accepted / rejected proposals | 4 / 8 |
| Selected human overrides | 4 |
| Selected unchanged human approval | 1 |
| Selected human correction | 1 |

The four overrides remained untrusted selections with no selected knowledge IDs. The unchanged approval retained its original C arm. The human correction and overrides are preserved exactly as recorded, including their original and corrected validation decisions. Structural acceptance does not verify generated prose.

## Findings and authority limits

| Finding | Evidence in the captured session | Assessment |
| --- | --- | --- |
| Premature unidentified-visitor introduction | Both first-turn drafts refer to Arthur's sighting or the visitor before Arthur has introduced that account in this conversation. Both proposals were rejected for an unverified relationship. | **Confirmed model/context defect in these drafts.** The rejection prevented these drafts from becoming authorized factual replies; a human override continued experimentally without trusted knowledge. |
| Recorded checkout versus physical departure | The first-turn drafts discuss whether someone “came back.” The third turn's **human correction**, not the model's original draft, adds “No one else has checked into the room since he left.” | **Suspected narrative risk, not a confirmed engine defect.** A register entry, vacancy marking, and a witnessed departure are distinct. The correction must not be imported as canon or as an approved example. |
| Uncertainty responses rejected | The champagne-delivery, cleaning-schedule, and photograph questions received drafts that declined to assert an affirmative event or identification. All six proposals for those three turns were rejected with “No current selected conversational subject supports this reference.” | **Confirmed rejection behavior; suspected false-rejection limitation.** Some wording may still assert that Arthur lacks information, which requires its own authored boundary. Do not bypass subject or knowledge checks solely because a reply sounds cautious. |
| Professional and hotel operational knowledge | The session asks about champagne delivery and cleaning timing. The authored packet does not establish delivery records, a cleaning schedule, or Arthur's knowledge of either. A human override states a noon cleaning rule. | **Confirmed authored-knowledge gap; proposed content remains unresolved.** The noon rule is an untrusted human test addition, not hotel policy. |
| Evidence presentation | Kane's typed messages claim belongings, a champagne glass, an unmade bed, and photographs. No validated evidence-presentation event accompanies the questions. | **Confirmed mechanism gap.** Free text does not prove Kane found or showed an item; a later explicit game action would need to supply any trusted evidence context. |
| Context across separate encounters | The current Lab tests a connected session; playable conversation referents reset when dialogue closes. Durable NPC memory records selected events, but no reviewed semantic conversation summary is carried into a later encounter. | **Confirmed current architectural limit; design and persistence details remain open.** This export does not establish what Arthur should remember across visits. |

## Next review questions

Decide which ordinary hotel duties Arthur can truthfully discuss before authoring operational answers. Define a validated evidence-presentation action before interpreting a player's claim about objects as shown evidence. Specify what NPC context may persist across encounters without promoting unverified dialogue to facts. Keep the current hybrid authorization and human-review boundaries in place while these decisions are made.
