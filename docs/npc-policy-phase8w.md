# Phase 8W — Simplified hybrid proposal (NPC Lab only)

This changes **Hybrid semantic authorization (Lab only)**. It does not alter playable dialogue, saves, story canon, or other Lab modes. Historical Phase 8T proposals remain in `tests/fixtures/npcLabPhase8TOriginal.json` with their original outcomes. Evaluation exports identify implementation `phase-8w-hybrid-3` and proposal contract version `4`.

## Model contract

Version 3 required 14 top-level fields: `contractVersion`, `meaning`, `subjectId`, `focusId`, `questionKind`, `referencedSubjectIds`, `requestedInformation`, `proposedRelations`, `playerAssertions`, `contextReferences`, `knowledgeIds`, `responseAct`, `leadIds`, and `response`. Version 4 requires nine:

| Field | Meaning |
| --- | --- |
| `contractVersion` | Exactly `4` for new requests; raw version 3 remains readable. |
| `subjectId` | Primary authored subject, or empty for social dialogue. |
| `referencedSubjectIds` | Necessary secondary authored entities; empty when none. |
| `contextReference` | Prior turn index needed for a referent, or `null`. |
| `hypotheticalRelation` | `{subjectId, objectId}` for an explicitly possible, unverified relationship, or `null`. |
| `knowledgeIds` | Authored IDs covering factual claims; empty for social dialogue or clarification. |
| `responseAct` | `answer`, `volunteer`, `offer-lead`, `clarify`, `refuse`, `greet`, `acknowledge`, or `farewell`. |
| `leadIds` | Authored actionable lead IDs only for `offer-lead`; otherwise empty. |
| `response` | Unverified generated draft shown for review. |

The engine derives focus, compatible capability and question kind, and epistemic category from authored entries. It never derives missing knowledge IDs from generated prose. `volunteer` permits helpful factual dialogue with no game-state lead. `offer-lead` requires an independently authorized lead ID. No effect field is accepted. Extra fields fail closed.

## Knowledge packet and authority

`hybridKnowledgePacket` is profile-driven. Each model-facing entry has stable `id`, `kind`, narrow `claim`, `source`, and `focusIds`. Arthur's profile attaches narrow claims to its existing 25 knowledge IDs; original authored statements and provenance remain intact. The safe Lab renderer uses source-backed short text for authorized IDs, never generated prose. A few entries retain inseparable qualification inside one claim, such as an uncertain impression. They must be selected as a whole. The packet is filtered through current authored policy and possession state.

The model may interpret the question and select IDs. The engine checks subject, explicit and contextual references, authored possession and disclosure conditions, relevance, leads, and protected-action boundaries. Player assertions and prior experimental replies remain untrusted. Generated text is review material even when structural checks pass. A valid set of IDs can still produce an incomplete or concerning draft: the Lab retains safe authored rendering and records `failureCategory` as `invalid-structure`, `unresolved-reference`, `unauthorized-knowledge`, `unauthorized-lead-or-effect`, `incomplete-draft-metadata`, or `generated-prose-concern`. These bounded diagnostics are not a factuality proof.

## Offline evidence and limits

The preserved original Phase 8T fixture contains six turns and 12 B/C proposals, all originally recorded as rejected. Under Phase 8U, two social proposals pass; ten investigative proposals still reject. Phase 8W tests historical proposals separately from hand-corrected version-4 proposals. A selected six-turn version-4 conversation, mock endpoint normalization, human review, and browser comparison are exercised without paid requests. Corrected fixtures demonstrate the contract and policy path; they do **not** establish live-model reliability. Prose checks recognize only a few obvious claim patterns and may miss unsupported claims. Human review remains necessary before any generated investigative wording could be considered for production.

## Next live evaluation — preparation only

After explicit approval for a live run, place `OPENAI_API_KEY` in the server-side `.env.local`, set `NPC_LAB_LIVE_ENABLED=1` and `NPC_LAB_MAX_REQUESTS=12`, then restart the server with `npm run dev-nolog`. Open `http://127.0.0.1:8080/?npcLab=1`. Under **Session settings, management, and exports**, choose **Hybrid semantic authorization (Lab only)** and enable **Continuous conversation (select a response before the next question)**. Enable **Enable live model requests for this page**. The Lab compares authored A with model B and C; each **Compare B and C model drafts** action can spend two requests. Use the original six Phase 8T questions and selected context in order, allow at most one comparison per turn, make no implementation changes during the run, and verify that provider retries remain disabled. Stop if a request fails or the budget is exhausted. Do not run it as part of Phase 8W.

Record structure validity, subject resolution, knowledge authorization, knowledge-selection completeness, generated-prose factual accuracy, conversational quality, and developer intervention separately. Record both arms and actual selected continuation. Structural success alone is not evidence of conversational quality or narrative safety.
