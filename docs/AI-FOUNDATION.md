# GLOBAL LINK — AI Foundation

## Status
This is an implementation foundation only. It is not deployed to Supabase and does not send data to any AI provider.

## Product rule
An agent may report a custom instruction as applied only when its output has been checked against that instruction. Running a predefined workflow is not equivalent to following the user's custom instruction.

## Current verified baseline (14 December 2026)
- `global-agent-mission` v2 is active and requires JWT verification.
- Its response now explicitly reports `instruction_applied: false` while confirming only the predefined deterministic workflow.
- The five existing agents do not yet call a generative model.
- Specialist code currently does not consume `mission_instruction`.
- A source audit found SCOUT writes an `artist_scout_reports` record; BOOKING upserts `artist_opportunity_matches`; MEDIA reads artist statistics / market data and records its task. The inspected versions did not write to `artist_statistics` or `artist_market_data` (an earlier broad pattern match was too imprecise).
- These existing write paths still need evidence-provenance and RLS review before any AI-generated output can be allowed to influence them.
- DIRECTOR creates a pending founder approval. No external booking outreach is permitted without explicit founder approval.

## Target architecture
1. **GLOBAL DIRECTOR — planner**: interpret a free-text request into a typed, bounded plan. It does not invent evidence and cannot execute external actions.
2. **Specialists — evidence workers**: SCOUT, BOOKING, MEDIA and OPERATIONS each receive only the fields needed for their task and return structured findings with evidence references.
3. **Evidence validator**: verifies that every factual finding maps to an existing source, collection timestamp, identity confidence and data confidence. Missing evidence remains unknown.
4. **Decision gate**: founder approval is required for profile/statistic writes, public communications, booking outreach, contracts, payments or any irreversible action.
5. **Provider adapter**: provider-specific code is isolated behind an interface. The provider can be replaced without changing agent workflows or the database contract.

## Privacy and intellectual-property rules
- No provider receives artist names, personal contact details, private biographies, raw account identifiers, credentials, contracts or full database records by default.
- Context is minimized and pseudonymized before model processing.
- A provider is not enabled until its applicable terms, retention, training use, subprocessors, DPA and EEA transfer conditions have been checked and the founder has approved it.
- No provider key is stored in GitHub or browser code. Production keys belong only in Supabase Edge Function secrets.
- No API subscription, paid usage or billing activation without explicit approval.
- Model outputs are proposals, never authoritative source data.
- No model training on Global Link data is authorized.

## Rollout gates
- **Gate 0 — honesty**: distinguish workflow execution from instruction interpretation. Implemented for `global-agent-mission` v2.
- **Gate 1 — contract**: define typed plans, minimized context and structured provider interface. This branch contains the initial contract.
- **Gate 2 — provider review**: select a provider only after privacy / rights review and explicit approval.
- **Gate 3 — isolated pilot**: run a synthetic, non-confidential test. No production artist data and no database writes.
- **Gate 4 — artist pilot**: only after provider approval, run on one artist with minimized context; read-only; founder reviews output.
- **Gate 5 — controlled writes**: separate permissioned tools with explicit founder approval and audit trail.

## Acceptance tests before production
- A prompt asking for an unsupported action is refused or marked as requiring approval.
- A custom instruction is never marked applied solely because a deterministic workflow completed.
- The model cannot write to Supabase directly.
- Each factual claim has an evidence reference; otherwise it is marked unknown.
- Missing city-level audience data cannot become a city-level audience claim or potential score.
- No outbound booking, email, social post, contract or payment occurs without approval.
- Provider timeout, malformed JSON, refusal or unavailable secret produces a safe failure, not a fabricated success.

## Immediate next work
Audit the write paths in SCOUT, BOOKING and MEDIA, then add a read-only evidence aggregation layer. Do not connect a provider until the privacy gate is passed.
