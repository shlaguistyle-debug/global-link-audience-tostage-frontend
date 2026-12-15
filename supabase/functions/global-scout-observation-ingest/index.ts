import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const text = (v: unknown, max: number) =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null;
const optionalInt = (v: unknown, min: number) =>
  v === null || v === undefined || v === "" ? null :
  Number.isInteger(Number(v)) && Number(v) >= min ? Number(v) : Number.NaN;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ success: false, error: "METHOD_NOT_ALLOWED" }, 405);
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return reply({ success: false, error: "AUTHENTICATION_REQUIRED" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    let keys: Record<string, string> = {};
    try { keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}"); } catch {}
    const anonKey = keys.default || Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return reply({ success: false, error: "SERVER_CONFIGURATION_MISSING" }, 503);
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authError } = await userClient.auth.getUser();
    if (authError || !userData.user) return reply({ success: false, error: "INVALID_SESSION" }, 401);
    const { data: isDirector, error: roleError } = await userClient.rpc("is_global_link_director");
    if (roleError || isDirector !== true) return reply({ success: false, error: "DIRECTOR_ACCESS_REQUIRED" }, 403);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return reply({ success: false, error: "INVALID_JSON" }, 400); }
    const profileSlug = text(body.profile_slug, 120);
    const sourceKey = text(body.source_key, 120);
    const artistName = text(body.artist_name_as_published, 200);
    const trackTitle = text(body.track_title, 300);
    const platform = text(body.platform, 80);
    const chartName = text(body.chart_name, 160);
    const territory = text(body.territory, 120);
    const territoryLevel = text(body.territory_level, 20);
    const chartDate = text(body.chart_date, 10);
    const sourceUrl = text(body.source_url, 2048);
    const attribution = text(body.attribution_text, 500);
    const caveat = text(body.caveat, 1000);
    if (!profileSlug || !sourceKey || !artistName || !trackTitle || !platform || !chartName ||
        !territory || !territoryLevel || !chartDate || !sourceUrl || !attribution || !caveat) {
      return reply({ success: false, error: "REQUIRED_FIELDS_MISSING_OR_TOO_LONG" }, 400);
    }
    const dateValue = new Date(chartDate + "T00:00:00.000Z");
    if (chartDate.length !== 10 || chartDate[4] !== "-" || chartDate[7] !== "-" ||
        Number.isNaN(dateValue.getTime()) || dateValue.toISOString().slice(0, 10) !== chartDate) {
      return reply({ success: false, error: "INVALID_CHART_DATE" }, 400);
    }
    try {
      if (new URL(sourceUrl).protocol !== "https:") return reply({ success: false, error: "HTTPS_SOURCE_URL_REQUIRED" }, 400);
    } catch { return reply({ success: false, error: "INVALID_SOURCE_URL" }, 400); }

    const rank = optionalInt(body.rank, 1);
    const previousRank = optionalInt(body.previous_rank, 1);
    const peakRank = optionalInt(body.peak_rank, 1);
    const dailyViews = optionalInt(body.daily_views, 0);
    if ([rank, previousRank, peakRank, dailyViews].some(Number.isNaN)) {
      return reply({ success: false, error: "INVALID_NUMERIC_METRIC" }, 400);
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const [profile, source] = await Promise.all([
      admin.schema("gl_benchmark").from("profiles").select("id,slug").eq("slug", profileSlug).maybeSingle(),
      admin.schema("gl_benchmark").from("public_chart_sources").select("id,source_key,automation_status").eq("source_key", sourceKey).maybeSingle(),
    ]);
    if (profile.error || !profile.data) return reply({ success: false, error: "BENCHMARK_PROFILE_NOT_FOUND" }, 404);
    if (source.error || !source.data) return reply({ success: false, error: "CHART_SOURCE_NOT_FOUND" }, 404);
    if (!["manual_only", "permitted"].includes(source.data.automation_status)) {
      return reply({ success: false, error: "SOURCE_NOT_APPROVED_FOR_MANUAL_ENTRY" }, 403);
    }
    const { data, error } = await admin.schema("gl_benchmark").rpc("ingest_manual_chart_observation", {
      p_profile_id: profile.data.id, p_source_id: source.data.id,
      p_artist_name_as_published: artistName, p_track_title: trackTitle,
      p_platform: platform, p_chart_name: chartName, p_territory: territory,
      p_territory_level: territoryLevel, p_chart_date: chartDate,
      p_rank: rank, p_previous_rank: previousRank, p_peak_rank: peakRank,
      p_daily_views: dailyViews, p_source_url: sourceUrl,
      p_attribution_text: attribution, p_caveat: caveat,
    });
    if (error) {
      const duplicate = error.message?.includes("DUPLICATE_OBSERVATION") || error.code === "23505";
      const forbidden = error.message?.includes("SOURCE_NOT_APPROVED");
      return reply({
        success: false,
        error: duplicate ? "DUPLICATE_OBSERVATION" : forbidden ? "SOURCE_NOT_APPROVED_FOR_MANUAL_ENTRY" : "OBSERVATION_REJECTED",
        detail: error.message,
      }, duplicate ? 409 : forbidden ? 403 : 400);
    }
    return reply({ success: true, mode: "manual_entry", rights_status: "review_required", analytics_eligible: false, result: data });
  } catch (error) {
    return reply({ success: false, error: "UNEXPECTED_ERROR", detail: error instanceof Error ? error.message : "Unknown error" }, 500);
  }
});