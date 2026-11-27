# Arthur Finch AI dialogue comparison — Prototype A

**Status:** Historical Prototype A design and findings. The current multi-turn experiment is documented in [Prototype B](ai-npc-prototype-b.md). Generated text remains noncanonical and never enters a playable game session, save, evidence, NPC memory, or case state.

## Run

1. Run `npm install` if dependencies are not installed.
2. Run `npm run dev-nolog` and open `http://127.0.0.1:8080/?aiNpcPreview=1`. Port 8080 is strict: if another server owns it, Vite exits instead of silently choosing a different port. Stop the old server before restarting.
3. Pick a preset or type a short prompt, then select **Compare responses**. No provider request occurs until this control is used. Without a key, the deterministic response and an “unavailable” reason still appear. Each completed comparison is appended to the chronological **Session history** below the input. Expanding an earlier entry reads the stored result; it never repeats its API request.
4. To run a paid comparison, copy `.env.example` to `.env.local`, set a **nonempty** `OPENAI_API_KEY` there, optionally set `OPENAI_MODEL`, save the file, restart Vite, and select **Compare responses**. An empty `.env.local` leaves AI unavailable. Do not use a `VITE_` prefix for the key. Do not commit `.env.local`.

The documented default is [`gpt-6-luna`](https://developers.openai.com/api/docs/models/gpt-6-luna), a currently listed economical model with Responses API and structured-output support. Account-specific availability is not checked without credentials. The SDK uses the Responses API with a strict one-field JSON schema, `store: false`, no tools, 120 maximum output tokens, 15-second timeout, and zero automatic retries. The model can be changed through server-side `OPENAI_MODEL`; an incompatible model may return a sanitized provider failure.

## Request flow

The `?aiNpcPreview=1` route replaces the game only in a Vite development build. A local Vite middleware handles `POST /__dev/ai-npc/compare`, checks localhost and same origin, and accepts one short JSON message. The production Vite config has no endpoint, and the preview route is gated by `import.meta.env.DEV`. The server never returns credentials or raw provider errors.

For each prompt, a new `GameSession` using the authored hotel world and mock responder produces the deterministic baseline. It has no storage adapter and is discarded immediately. AI eligibility applies the authored conversation route, Phase 2C limits, an explicit sensitive-subject veto, and positive low-risk social-language patterns. A prompt is never approved merely because it lacks an investigation keyword. Case questions, accusations, identity disclosures, protected-location statements, historical/language boundary violations, mixed intent, and uncertain wording remain engine-controlled or privately clarified. Custom text must pass exactly the same rule as presets. No AI classification request is made.

## Permitted knowledge

`arthurKnowledgePacket()` draws Arthur's ID, name, witnessed account, and authored uncertainty replies from `src/content/npcs.ts`, and autumn 1947 metadata from `src/content/worldSetting.ts`. The approved Round 2 character direction is a separate experimental field. It deliberately reads no active save, other NPC profile, record catalog, or case definition. Two explicit restrictions—coming downstairs does not establish leaving the hotel, and Arthur must not be portrayed as a criminal conspirator—come from the approved conversation design and this experiment's instructions. Known player facts are empty for this fresh-session comparison because Arthur has no authored prior Kane knowledge; the packet does not infer any player disclosure.

The packet is visible in each preview history entry for audit. It does not contain the complete Story Bible, secret locations, other NPC knowledge, or unrevealed evidence. The model receives only that packet and the current prompt. No provider-side conversation ID or earlier response is supplied.

### Round 2 characterization and baseline diagnosis

The approved experimental Arthur direction is friendly, helpful, and professional in ordinary conversation, with caution reserved for sensitive guest or investigation topics. The comparison packet carries this approved direction separately from the still-unmodified playable NPC profile. The request no longer introduces the visitor as Thomas Kane; the packet's `knownPlayerFacts` is empty for Arthur's fresh encounter. The generated reply is rejected if it uses “Thomas” or “Kane” without explicit name knowledge. This is a narrow output check, not proof that the model understood the boundary.

The deterministic column remains the actual authored baseline. For “What's your favorite food?”, the existing conversation boundary routes the phrase to the `personal` fallback category, and Arthur's first category reply is “Busy enough, thank you.” The preview now shows that route rather than silently replacing the baseline with a special-case answer. Round 2 does not alter live dialogue content or the AI eligibility allowlist. Additional presets include ordinary conversation, unusual harmless questions, and protected investigation questions; the latter remain blocked from AI generation.

### Round 3 eligibility strategy

The experimental gate now allows complete greetings, everyday personal questions, casual observations, opinions about a short list of harmless topics, and a few humorous questions. It uses sentence-wide patterns with modest variation, so “Do you happen to enjoy jazz?” and “Do you believe in ghosts?” can qualify even though the authored parser has no answer. A separate sensitive-subject veto rejects names, guests, rooms, records, crime and evidence terms, case timelines, whereabouts, and questions about Arthur's observations or involvement. Authored investigation routes, identity disclosures, accusations, and consequential actions also block AI. Multiple clauses or a prompt without a positive safe pattern remain ambiguous and blocked. Phase 2C historical and language clarifications take precedence.

The preview and export label each decision as `allowed-harmless`, `blocked-investigative`, `blocked-ambiguous`, or `blocked-boundary`, with a reason. Provider failures and rejected generated output retain their separate AI status. These rules are transparent and conservative, but **cannot reliably distinguish every harmless question from every disguised investigation question**. False positives and false negatives remain possible, especially with unusual paraphrases. No generated text has authority over evidence, testimony, case state, or saves; human review remains necessary before any broader use.

## Validation and limits

The endpoint requires a completed structured response with a single nonempty `dialogue` field, at most 350 characters, plain formatting, and no obvious case names, room number, later terms, or future years. A refusal, malformed output, obvious prohibited disclosure, timeout, rate limit, or provider failure retains the deterministic baseline. These checks cannot prove factual accuracy. A plausible invented biography or subtle implication could still pass; this is why generated text stays outside gameplay and requires human review. **Export plain text** downloads the entire current testing session in chronological order, with each prompt, response, model, eligibility, latency, token usage when present, and permitted packet. It contains no API key. **Clear history** requires an in-page confirmation. History exists only in React memory; clearing or reloading the page removes it. Neither the game's save system nor NPC memory is touched.

This prototype supports only Arthur, one-turn comparisons, English authored dialogue, and bounded low-risk social patterns. Extending it to live gameplay, other NPCs, persistent AI memory, or consequential topics requires a separate design and authorization.
