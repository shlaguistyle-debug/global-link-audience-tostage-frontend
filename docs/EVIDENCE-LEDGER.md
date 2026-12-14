# GLOBAL LINK — Read-only Evidence Ledger

## Deployment state
This is a proposed Supabase Edge Function in the `read-only-evidence-ledger` branch. It is not deployed to production and does not change existing agents.

## Scope
`global-evidence-ledger` is a director-only, authenticated, read-only view over existing artist evidence. It reads:
- `artist_market_data`
- `artist_statistics`
- `artist_live_history`
- selected GLOBAL SCOUT `agent_tasks` research results
- recent `artist_scout_reports`

It does not read document file contents, contact details, contracts, or credentials.

## Hard guarantees in the implementation
- Uses the caller's authenticated JWT and checks `is_global_link_director()`.
- Uses the publishable/anon key with the caller JWT, not a service-role key.
- Makes only SELECT requests to Supabase.
- Does not call Firecrawl, any external website, or an AI provider.
- Performs no INSERT, UPDATE, DELETE, RPC with write semantics, or storage operation.
- Returns `mode=read_only`, `writes_performed=false`, `external_requests_performed=false`, and `provider_calls_performed=false`.
- Sends `Cache-Control: no-store`.
- Does not calculate artist scores or infer city demand.

## Evidence classifications
- `documented_pending_review`: HTTPS source and collection date exist (and a source label for market data); not independently validated.
- `verified_by_existing_flag`: live-history row has both `data_verified=true` and an HTTPS evidence URL. This preserves the existing database flag; it is not represented as an independent audit.
- `external_unverified`: previously stored GLOBAL SCOUT research metrics, release references, live-event findings, Spotify identity findings, City Pulse checks, Shazam snapshots, and explicitly excluded identity candidates. These are inventory records only; none are promoted to verified facts or scores.
- `incomplete_provenance`: missing source URL and/or date or source label.

## Dashboard integration contract

The proposed endpoint accepts a POST body containing only `artist_id` and requires the authenticated director session. The response is designed for a review-first dossier panel:
- `summary`: counts by evidence status and number of city-tagged records.
- `evidence[]`: stable `evidence_ref`, record type, metric/value, platform, city/country, observation date, source label/URL, status and `review_required`.
- `existing_reports[]`: metadata about previous scout reports, never a new score.
- `data_gaps[]`: missing provenance, missing city evidence, or unverified web results.

The UI must visually separate verified-existing-flags, documented-pending-review, external-unverified and incomplete-provenance records. It must not turn a city name attached to a historical event into city audience demand. It must not convert social followers, video views, streams or playlist reach into ticket demand. No approval or write action belongs in this read-only panel.

## Known limitations
- The existing `global-evidence-collect` function is not itself read-only: it calls Firecrawl and writes a research task to `agent_tasks`. This ledger does not invoke it.
- Existing GLOBAL SCOUT writes a draft report and task. This ledger does not invoke it.
- The ledger is a read-only evidence inventory, not a source-verification engine. Human review remains mandatory.
- The existing dossier RPC includes artist biography and social URLs. The new ledger intentionally does not use that RPC; it selects only the limited fields needed for the director display.
- Existing source rows may contain incomplete or inaccurate provenance. They are labelled, not silently repaired.

## Verification before production
1. Run Deno tests in CI.
2. Review all SELECT queries and table RLS policies.
3. Deploy to a non-production environment first if available.
4. Test unauthenticated, artist-role and director-role access.
5. Confirm no writes using Supabase audit/log evidence.
6. Only then consider production deployment with an explicit founder decision.
