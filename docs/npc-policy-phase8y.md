# Phase 8Y — Reference authorization and selected trust (NPC Lab only)

This is a narrow follow-up to [Phase 8W](npc-policy-phase8w.md). It changes the isolated hybrid NPC Lab, not playable dialogue, saves, canon, or the proposal contract. The Phase 8X export is preserved as a compact, unchanged proposal-and-decision fixture in `tests/fixtures/npcLabPhase8XOriginal.json` (revision `phase-8w-hybrid-3`, contract version 4). The new implementation revision is `phase-8y-hybrid-4`.

## Reference authorization

The two rejected Phase 8X drafts answered “I checked room 407, but he wasn't there. Do you know where he is?” with “I don’t know where Daniel is now.” Both selected `daniel-mercer` and `daniel-current-whereabouts-unknown` but omitted `room-407` as a secondary reference. The prior validator required every named entity in the entire player input. The room appears in a preceding player assertion; it is not needed to authorize the requested whereabouts answer. A trusted prior Daniel subject resolves “he.” The assertion does not establish a room visit or any other world fact.

The validator now distinguishes a preceding assertion from the active request. It still requires a secondary reference when the current request uses that entity, deictically points to it, or selected authored knowledge depends on its subject/focus. Hypothetical relationships, genuine ambiguity, protected actions, and the existing knowledge checks remain enforced. This is a conservative sentence-level rule, not general semantic understanding.

The exact 12 original Phase 8X B/C proposals replay offline: the ten previously authorized drafts remain authorized, and the two whereabouts drafts now authorize with the recorded Daniel context. Without that context, or with a different selected subject, those two drafts reject. The original export decisions remain historical and were not rewritten.

## Selected trust diagnostics

The Phase 8X first selected, human-reviewed Daniel response carried verified `daniel-name-on-register`, but diagnostics displayed `focusId: null` and `status: unresolved`. Other selected turns displayed ambiguous focus. This came from reconstructing selected trust solely from the question's lexical focus, even when authorized selected knowledge and the selected subject identified a single authored focus. The Lab now derives the focus from that authorized selection in authored profile order. It never derives verified knowledge from the generated response text. Prefix signatures, selected text, source, subject/knowledge compatibility, verified-ID subset rules, and the explicit human-override exclusion still apply. Human overrides remain untrusted.

## Generated prose remains a separate review

Authorization of structured knowledge does not prove every sentence in generated prose. In the Phase 8X drafts, “I don’t know him personally” goes beyond the selected register-name knowledge. The two drafts about seeing someone leave also say Arthur cannot tell where the person went afterward while omitting `visitor-after-hotel-unknown`. The existing simple metadata-gap detector did not identify these claims. They need human review or a separately approved prose check; this phase does not turn them into canon or silently edit the preserved drafts.

## Next unscripted evaluation

Start `npm run dev-nolog` and open `http://127.0.0.1:8080/?npcLab=1`. Select **Hybrid semantic authorization (Lab only)** and **Continuous conversation (select a response before the next question)**. Confirm the exported implementation revision is `phase-8y-hybrid-4` and proposal contract version is `4`. A later live evaluation requires explicit authorization and the existing server-side live-mode settings; no provider requests were made for this phase. Review generated wording separately from structural authorization.
