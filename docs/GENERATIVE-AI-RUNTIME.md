# GLOBAL LINK — Generative AI runtime

## Deployed component
- Supabase Edge Function: `global-ai-orchestrator`
- JWT verification: enabled
- Function version: 3
- Scope: isolated `gl_benchmark` profiles only
- Eligibility guard: `representation_status=not_represented`, `test_status` is `prepared` or `pending`, and `record_type` is allowlisted
- Production artist tables: never read or written by this function
- External actions: disabled; no booking outreach, email, contract, payment or social post
- Model calls: four independent specialist calls followed by one GLOBAL DIRECTOR synthesis call
- Persistence: five structured `ai_completed` outputs in `gl_benchmark.agent_runs`, inserted atomically in one database statement

## Provider adapter
The runtime uses a server-side OpenAI Chat Completions-compatible adapter. This is a transport contract, not an endorsement of any provider. A provider must not be enabled until its applicable terms, data retention, model training, subprocessors, DPA, EEA transfers and confidentiality protections have been reviewed and accepted.

## Required Supabase Edge Function secrets
Configure these only in Supabase Dashboard > Edge Functions > Secrets. Never place values in GitHub, browser code, chat, or SQL.

| Secret | Purpose |
|---|---|
| `GLOBAL_LINK_AI_ENABLED` | Must be exactly `true` to enable calls |
| `GLOBAL_LINK_AI_PROVIDER_ID` | Reviewed provider identifier |
| `GLOBAL_LINK_AI_CHAT_COMPLETIONS_URL` | Public HTTPS chat-completions endpoint |
| `GLOBAL_LINK_AI_MODEL` | Exact model identifier |
| `GLOBAL_LINK_AI_API_KEY` | Provider credential |
| `GLOBAL_LINK_AI_TERMS_REVIEWED_AT` | ISO timestamp of actual terms review |
| `GLOBAL_LINK_AI_DATA_PROCESSING_APPROVED` | Must be `true` only after review/approval |
| `GLOBAL_LINK_AI_NO_TRAINING_CONFIRMED` | Must be `true` only when applicable terms confirm no training on submitted data |

The function fails closed with HTTP 424 while any gate is missing. Do not set approval flags as a shortcut. No provider or API key is configured by this code deployment.

Supabase Edge Function secrets are available through `Deno.env.get()`; Supabase documents their management at https://supabase.com/docs/guides/functions/secrets.

## Request
Authenticated Director session only:

```json
{ "profile_slug": "zefor-emerging-test" }
```

The function sends only pseudonymized benchmark context, dated metric values, source labels and caveats. It does not send artist name, profile URL, contact details, biography, account IDs or source URLs.

## Output controls
- Strict JSON result shape and bounded output sizes.
- Every factual finding must cite a real evidence reference from the loaded profile.
- Unknown evidence references reject the result.
- Unknowns remain unknown; no automatic city potential score.
- Only explicitly isolated benchmark profiles pass the runtime eligibility guard.
- The five outputs are persisted atomically; partial five-agent runs are not accepted.
- Model outputs are recommendations, not authoritative facts.
- No production-table writes or external actions.
- The frontend includes a separate button for generative execution and keeps the deterministic benchmark button clearly distinct.

## Current status
Supabase Edge Function `global-ai-orchestrator` is ACTIVE, version 3, with JWT verification enabled. The frontend control and this documentation are merged into the GitHub `main` branch; publication of the static GitHub Pages site is a separate step and has not been verified here. CI runs the privacy/evidence contract tests and `deno check` against the actual orchestrator entrypoint. Actual generative execution is **not active** until a provider has passed privacy review and the required server-side secrets are configured. This is intentional and prevents accidental disclosure or unapproved spending.
