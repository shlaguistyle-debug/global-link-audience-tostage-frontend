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
  const push = (suffix: string, type: string, candidate: Record<string, unknown>, defaults: Record<string, unknown> = {}) => {
    out.push(item({
      evidence_ref: `external:${taskId}:${suffix}`,
      record_type: type,
      metric: typeof candidate.metric === "string" ? candidate.metric : null,
      value: scalar(candidate.value),
      platform: typeof candidate.platform === "string" ? candidate.platform : null,
      city: typeof candidate.city === "string" ? candidate.city : null,
      country: typeof candidate.country === "string" ? candidate.country : null,
      observed_at: typeof candidate.observed_at === "string" ? candidate.observed_at :
        typeof candidate.observation_date === "string" ? candidate.observation_date :
        typeof candidate.date === "string" ? candidate.date :
        typeof candidate.event_date === "string" ? candidate.event_date :
        typeof candidate.fetchedAt === "string" ? candidate.fetchedAt : collectedAt,
      source_label: typeof candidate.source_type === "string" ? candidate.source_type :
        typeof candidate.title === "string" ? candidate.title :
        typeof candidate.profile_name === "string" ? candidate.profile_name :
        typeof defaults.source_label === "string" ? defaults.source_label : type,
      source_url: typeof candidate.source_url === "string" ? candidate.source_url :
        typeof candidate.profile_url === "string" ? candidate.profile_url :
        typeof candidate.url === "string" ? candidate.url : null,
      status: "external_unverified",
    }));
  };

  const metrics = Array.isArray(result.metrics) ? result.metrics : [];
  for (const [i, candidate] of metrics.entries()) {
    if (candidate && typeof candidate === "object") push(`metric:${i}`, "external_research_metric", candidate as Record<string, unknown>);
  }
  const findings = Array.isArray(result.findings) ? result.findings : [];
  for (const [i, candidate] of findings.entries()) {
    if (candidate && typeof candidate === "object") {
      const finding = candidate as Record<string, unknown>;
      if (scalar(finding.public_monthly_listeners) !== null) {
        push(`finding:${i}`, "external_identity_finding", {
          ...finding, metric: "public_monthly_listeners", value: finding.public_monthly_listeners,
          source_url: finding.profile_url, observed_at: finding.observation_date,
        });
      } else if (Array.isArray(finding.source_urls) && finding.source_urls.length) {
        for (const [j, url] of finding.source_urls.entries()) {
          if (typeof url === "string") push(`finding:${i}:source:${j}`, "external_live_finding", {
            ...finding, metric: typeof finding.type === "string" ? finding.type : "live_event",
            value: typeof finding.event === "string" ? finding.event : null,
            source_url: url, observed_at: finding.date,
            source_type: typeof finding.venue === "string" ? finding.venue : "Live evidence finding",
          });
        }
      } else {
        push(`finding:${i}`, "external_identity_finding", finding);
      }
    }
  }
  const excludedCandidates = Array.isArray(result.excluded_candidates) ? result.excluded_candidates : [];
  for (const [i, candidate] of excludedCandidates.entries()) {
    if (candidate && typeof candidate === "object") {
      const excluded = candidate as Record<string, unknown>;
      push(`excluded_candidate:${i}`, "external_excluded_candidate", {
        metric: "excluded_from_artist_evidence",
        value: typeof excluded.reason === "string" ? excluded.reason : "Candidate excluded during identity review",
        source_type: "Candidate explicitly excluded by GLOBAL SCOUT",
        url: excluded.url,
        observed_at: result.observed_at,
      });
    }
  }

  const checkedSignals = Array.isArray(result.signals_checked) ? result.signals_checked : [];
  for (const [i, candidate] of checkedSignals.entries()) {
    if (candidate && typeof candidate === "object") {
      const signal = candidate as Record<string, unknown>;
      push(`checked_signal:${i}`, "external_city_signal_check", {
        metric: typeof signal.classification === "string" ? signal.classification : "city_signal_check",
        value: typeof signal.finding === "string" ? signal.finding : null,
        source_type: signal.source,
        url: signal.url,
        observed_at: result.observed_at,
      });
    }
  }

  for (const [key, label] of [
    ["shazam_chart_source", "Shazam chart snapshot source"],
    ["track_identity", "Shazam track identity source"],
    ["catalogue_source", "Artist catalogue source"],
  ] as const) {
    if (typeof result[key] === "string") {
      push(`context_source:${key}`, "external_city_pulse_source", {
        metric: key,
        value: typeof result.city_evidence_status === "string" ? result.city_evidence_status : null,
        source_type: label,
        url: result[key],
        observed_at: typeof result.shazam_chart_date === "string" ? result.shazam_chart_date : result.observed_at,
      });
    }
  }

  if (typeof result.shazam_result === "string") {
    push("city_pulse_result", "external_city_pulse_finding", {
      metric: typeof result.city_evidence_status === "string" ? result.city_evidence_status : "shazam_result",
      value: result.shazam_result,
      source_type: "GLOBAL LINK CITY PULSE result",
      url: result.shazam_chart_source,
      observed_at: typeof result.shazam_chart_date === "string" ? result.shazam_chart_date : result.observed_at,
    });
  }

  const sourceUrls = Array.isArray(result.source_urls) ? result.source_urls : [];
  for (const [i, url] of sourceUrls.entries()) {
    if (typeof url === "string") push(`source:${i}`, "external_source_reference", { url });
  }
  for (const key of ["releases", "live_dates"] as const) {
    const rows = Array.isArray(result[key]) ? result[key] : [];
    for (const [i, candidate] of rows.entries()) {
      if (candidate && typeof candidate === "object") {
        const row = candidate as Record<string, unknown>;
        const nestedSources = Array.isArray(row.source_urls) ? row.source_urls : [];
        const common = {
          ...row,
          metric: key === "releases" ? "release" : "live_event",
          value: typeof row.title === "string" ? row.title : typeof row.event === "string" ? row.event :
            typeof row.event_name === "string" ? row.event_name : null,
          observed_at: typeof row.date === "string" ? row.date : row.event_date,
          source_type: typeof row.venue === "string" ? row.venue : key,
        };
        if (nestedSources.length) {
          for (const [j, url] of nestedSources.entries()) {
            if (typeof url === "string") push(`${key}:${i}:source:${j}`, key === "releases" ? "external_release_reference" : "external_live_reference", { ...common, source_url: url });
          }
        } else {
          push(`${key}:${i}`, key === "releases" ? "external_release_reference" : "external_live_reference", common);
        }
      }
    }
  }

  const searches = Array.isArray(result.searches) ? result.searches : [];
  for (const [i, search] of searches.entries()) {
    if (!search || typeof search !== "object") continue;
    const results = Array.isArray((search as Record<string, unknown>).results)
      ? (search as Record<string, unknown>).results as unknown[] : [];
    for (const [j, candidate] of results.entries()) {
      if (candidate && typeof candidate === "object") push(`search:${i}:${j}`, "external_web_result", candidate as Record<string, unknown>);
    }
  }
  const pages = Array.isArray(result.pages) ? result.pages : [];
  for (const [i, candidate] of pages.entries()) {
    if (candidate && typeof candidate === "object") push(`page:${i}`, "external_scraped_page", candidate as Record<string, unknown>);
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
