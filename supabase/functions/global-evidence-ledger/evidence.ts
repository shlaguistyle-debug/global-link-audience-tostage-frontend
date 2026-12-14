export type EvidenceStatus = "documented_pending_review" | "verified_by_existing_flag" | "incomplete_provenance" | "external_unverified";

export interface EvidenceItem {
  evidence_ref: string;
  record_type: string;
  record_id: string | null;
  metric: string | null;
  value: number | string | null;
  platform: string | null;
  city: string | null;
  country: string | null;
  observed_at: string | null;
  source_label: string | null;
  source_url: string | null;
  status: EvidenceStatus;
  review_required: boolean;
}

export function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}

function scalar(value: unknown): number | string | null {
  return typeof value === "number" && Number.isFinite(value) ||
      typeof value === "string" ? value : null;
}

function item(input: Partial<EvidenceItem> & { evidence_ref: string }): EvidenceItem {
  return {
    evidence_ref: input.evidence_ref,
    record_type: input.record_type || "unknown",
    record_id: input.record_id || null,
    metric: input.metric || null,
    value: input.value ?? null,
    platform: input.platform || null,
    city: input.city || null,
    country: input.country || null,
    observed_at: input.observed_at || null,
    source_label: input.source_label || null,
    source_url: isHttpsUrl(input.source_url) ? input.source_url : null,
    status: input.status || "incomplete_provenance",
    review_required: input.review_required !== false,
  };
}

export function fromMarketRows(row: Record<string, unknown>): EvidenceItem[] {
  const complete = isHttpsUrl(row.source_url) &&
    typeof row.data_source === "string" && Boolean(row.data_source.trim()) &&
    typeof row.recorded_at === "string" && Boolean(row.recorded_at);
  const fields = [
    ["monthly_listeners", row.monthly_listeners],
    ["audience_count", row.audience_count],
    ["engagement_rate", row.engagement_rate],
    ["growth_rate", row.growth_rate],
  ] as const;
  const populated = fields.filter(([, value]) => scalar(value) !== null);
  const selected = populated.length ? populated : [["market_record", null] as const];
  return selected.map(([metric, value]) => item({
    evidence_ref: "market:" + String(row.id || "unknown") + ":" + metric,
    record_type: "artist_market_data",
    record_id: typeof row.id === "string" ? row.id : null,
    metric,
    value: scalar(value),
    platform: typeof row.platform === "string" ? row.platform : null,
    city: typeof row.city === "string" ? row.city : null,
    country: typeof row.country === "string" ? row.country : null,
    observed_at: typeof row.recorded_at === "string" ? row.recorded_at : null,
    source_label: typeof row.data_source === "string" ? row.data_source : null,
    source_url: typeof row.source_url === "string" ? row.source_url : null,
    status: complete ? "documented_pending_review" : "incomplete_provenance",
  }));
}

export function fromStatisticRow(row: Record<string, unknown>): EvidenceItem {
  const complete = isHttpsUrl(row.source) &&
    typeof row.recorded_at === "string" && Boolean(row.recorded_at);
  return item({
    evidence_ref: "stat:" + String(row.id || "unknown"),
    record_type: "artist_statistics",
    record_id: typeof row.id === "string" ? row.id : null,
    metric: typeof row.metric_name === "string" ? row.metric_name : null,
    value: scalar(row.metric_value),
    platform: typeof row.platform === "string" ? row.platform : null,
    city: typeof row.city === "string" ? row.city : null,
    country: typeof row.country === "string" ? row.country : null,
    observed_at: typeof row.recorded_at === "string" ? row.recorded_at : null,
    source_label: "artist_statistics.source",
    source_url: typeof row.source === "string" ? row.source : null,
    status: complete ? "documented_pending_review" : "incomplete_provenance",
  });
}

export function fromLiveRow(row: Record<string, unknown>): EvidenceItem {
  const hasProof = isHttpsUrl(row.evidence_url);
  const flagged = row.data_verified === true;
  return item({
    evidence_ref: "live:" + String(row.id || "unknown"),
    record_type: "artist_live_history",
    record_id: typeof row.id === "string" ? row.id : null,
    metric: "live_event",
    value: scalar(row.attendance) ?? scalar(row.tickets_sold),
    platform: "live",
    city: typeof row.city === "string" ? row.city : null,
    country: typeof row.country === "string" ? row.country : null,
    observed_at: typeof row.event_date === "string" ? row.event_date : null,
    source_label: "artist_live_history.evidence_url",
    source_url: typeof row.evidence_url === "string" ? row.evidence_url : null,
    status: flagged && hasProof ? "verified_by_existing_flag" :
      hasProof ? "documented_pending_review" : "incomplete_provenance",
  });
}

export function fromExternalResult(task: Record<string, unknown>): EvidenceItem[] {
  const result = task.result && typeof task.result === "object"
    ? task.result as Record<string, unknown> : {};
  const out: EvidenceItem[] = [];
  const taskId = typeof task.id === "string" ? task.id : "unknown";
  const collectedAt = typeof task.created_at === "string" ? task.created_at : null;
  const searches = Array.isArray(result.searches) ? result.searches : [];
  for (const [i, search] of searches.entries()) {
    if (!search || typeof search !== "object") continue;
    const results = Array.isArray((search as Record<string, unknown>).results)
      ? (search as Record<string, unknown>).results as unknown[] : [];
    for (const [j, candidate] of results.entries()) {
      if (!candidate || typeof candidate !== "object") continue;
      const r = candidate as Record<string, unknown>;
      out.push(item({
        evidence_ref: `external:${taskId}:search:${i}:${j}`,
        record_type: "external_web_result",
        observed_at: collectedAt,
        source_label: typeof r.title === "string" ? r.title : "Web search result",
        source_url: typeof r.url === "string" ? r.url : null,
        status: "external_unverified",
      }));
    }
  }
  const pages = Array.isArray(result.pages) ? result.pages : [];
  for (const [i, candidate] of pages.entries()) {
    if (!candidate || typeof candidate !== "object") continue;
    const r = candidate as Record<string, unknown>;
    out.push(item({
      evidence_ref: `external:${taskId}:page:${i}`,
      record_type: "external_scraped_page",
      observed_at: typeof r.fetchedAt === "string" ? r.fetchedAt : collectedAt,
      source_label: typeof r.title === "string" ? r.title : "Scraped page",
      source_url: typeof r.url === "string" ? r.url : null,
      status: "external_unverified",
    }));
  }
  return out;
}

export function summarizeEvidence(items: EvidenceItem[]) {
  return {
    total: items.length,
    documented_pending_review: items.filter(x => x.status === "documented_pending_review").length,
    verified_by_existing_flag: items.filter(x => x.status === "verified_by_existing_flag").length,
    external_unverified: items.filter(x => x.status === "external_unverified").length,
    incomplete_provenance: items.filter(x => x.status === "incomplete_provenance").length,
    city_level_items: items.filter(x => Boolean(x.city)).length,
  };
}
