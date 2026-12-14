import {
  fromLiveRow,
  fromMarketRows,
  fromExternalResult,
  fromStatisticRow,
  isHttpsUrl,
  summarizeEvidence,
} from "./evidence.ts";

Deno.test("rejects non-HTTPS and malformed evidence URLs", () => {
  if (isHttpsUrl("http://example.test")) throw new Error("HTTP URL accepted");
  if (isHttpsUrl("javascript:alert(1)")) throw new Error("javascript URL accepted");
  if (isHttpsUrl("not a url")) throw new Error("Malformed URL accepted");
  if (!isHttpsUrl("https://example.test/source")) throw new Error("HTTPS URL rejected");
});

Deno.test("market metrics need URL, source label and timestamp", () => {
  const incomplete = fromMarketRows({ id: "m1", monthly_listeners: 1000, source_url: "https://example.test" })[0];
  if (incomplete.status !== "incomplete_provenance") throw new Error("Incomplete market row was promoted");
  const complete = fromMarketRows({ id: "m2", monthly_listeners: 1000, engagement_rate: 0.05, source_url: "https://example.test", data_source: "Official source", recorded_at: "2026-12-01T10:00:00Z" });
  if (complete.length !== 2 || complete[0].status !== "documented_pending_review" || complete[1].metric !== "engagement_rate") throw new Error("Market metrics were not separately preserved");
});

Deno.test("reads the existing GLOBAL SCOUT research result shape without verifying it", () => {
  const rows = fromExternalResult({
    id: "task-1",
    created_at: "2026-12-14T10:00:00Z",
    result: {
      metrics: [
        { metric: "monthly_listeners", value: 58110, platform: "Spotify", source_url: "https://open.spotify.com/artist/example", observed_at: "2026-12-14" },
        { metric: "followers", value: 33067, platform: "Instagram", source_url: "https://instagram.com/example", observed_at: "2026-12-14" },
      ],
      source_urls: ["https://youtube.com/@example"],
      releases: [{ title: "Single", date: "2026-01-01", source_url: "https://open.spotify.com/artist/example" }],
      live_dates: [{
        event: "Festival test",
        venue: "Salle test",
        city: "Paris",
        date: "2025-05-10",
        source_urls: ["https://example.test/event", "https://example.test/artist-credit"],
      }],
      findings: [{
        type: "historical_live_performance",
        event: "Festival archived",
        venue: "Salle archived",
        city: "Lyon",
        date: "2024-06-02",
        source_urls: ["https://example.test/archive"],
      }],
      signals_checked: [{
        url: "https://example.test/city-signal",
        source: "Public catalog",
        finding: "No city audience data found",
        classification: "identity_catalog_only",
      }],
      shazam_chart_source: "https://example.test/shazam-chart",
      track_identity: "https://example.test/track",
      shazam_result: "No national chart signal in snapshot",
      city_evidence_status: "no_national_shazam_signal_in_snapshot",
      shazam_chart_date: "2026-12-13",
      observed_at: "2026-12-14",
      excluded_candidates: [{
        url: "https://example.test/mismatched-profile",
        reason: "Profile belongs to a different artist",
      }],
      review_required: true,
    },
  });
  if (rows.length !== 12) throw new Error("Existing research evidence was not fully inventoried");
  if (rows.some((row) => row.status !== "external_unverified")) {
    throw new Error("External research was incorrectly promoted to verified evidence");
  }
  if (rows[0].metric !== "monthly_listeners" || rows[0].value !== 58110) {
    throw new Error("Research metric fields were not preserved");
  }
  const live = rows.filter((row) => row.record_type === "external_live_reference");
  if (live.length !== 2 || live.some((row) => row.city !== "Paris" || row.observed_at !== "2025-05-10")) {
    throw new Error("Live-event city, date or source URLs were not preserved");
  }
  const findings = rows.filter((row) => row.record_type === "external_live_finding");
  if (findings.length !== 1 || findings[0].city !== "Lyon" || findings[0].observed_at !== "2024-06-02") {
    throw new Error("Nested live findings were not inventoried");
  }
  const citySignals = rows.filter((row) => row.record_type === "external_city_signal_check");
  if (citySignals.length !== 1 || citySignals[0].source_url !== "https://example.test/city-signal") {
    throw new Error("City Pulse source checks were not inventoried");
  }
  const shazam = rows.find((row) => row.record_type === "external_city_pulse_finding");
  if (!shazam || shazam.observed_at !== "2026-12-13" || shazam.status !== "external_unverified") {
    throw new Error("Shazam snapshot was not kept as dated, unverified evidence");
  }
  const excluded = rows.find((row) => row.record_type === "external_excluded_candidate");
  if (!excluded || excluded.status !== "external_unverified" || excluded.source_url !== "https://example.test/mismatched-profile") {
    throw new Error("Explicitly excluded candidates were not retained for audit");
  }
});

Deno.test("statistics need source URL and timestamp", () => {
  const incomplete = fromStatisticRow({ id: "s1", metric_name: "followers", metric_value: 500 });
  if (incomplete.status !== "incomplete_provenance") throw new Error("Unprovenanced statistic promoted");
});

Deno.test("live history requires both existing verified flag and HTTPS proof to carry verified status", () => {
  const noProof = fromLiveRow({ id: "l1", data_verified: true, event_date: "2026-06-01" });
  if (noProof.status !== "incomplete_provenance") throw new Error("Verified flag without proof promoted");
  const proofOnly = fromLiveRow({ id: "l2", data_verified: false, evidence_url: "https://example.test/proof" });
  if (proofOnly.status !== "documented_pending_review") throw new Error("Proof-only live record status incorrect");
  const verified = fromLiveRow({ id: "l3", data_verified: true, evidence_url: "https://example.test/proof" });
  if (verified.status !== "verified_by_existing_flag") throw new Error("Existing verified record not labelled");
});

Deno.test("summary keeps evidence statuses separate", () => {
  const rows = [
    ...fromMarketRows({ id: "m1", monthly_listeners: 1000, source_url: "https://example.test", data_source: "source", recorded_at: "2026-12-01" }),
    fromStatisticRow({ id: "s1", metric_name: "followers", metric_value: 500 }),
  ];
  const summary = summarizeEvidence(rows);
  if (summary.total !== 2 || summary.documented_pending_review !== 1 || summary.incomplete_provenance !== 1) {
    throw new Error("Evidence status counts are incorrect");
  }
});
