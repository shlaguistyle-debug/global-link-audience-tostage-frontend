import {
  fromLiveRow,
  fromMarketRows,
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
