import { createClient } from "npm:@supabase/supabase-js@2";
import {
  fromExternalResult,
  fromLiveRow,
  fromMarketRows,
  fromStatisticRow,
  summarizeEvidence,
} from "./evidence.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const isUuid = (v: unknown) => typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return reply({ error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    let keys: Record<string, string> = {};
    try { keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}"); } catch {}
    const apiKey = keys.default || Deno.env.get("SUPABASE_ANON_KEY") ||
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    if (!supabaseUrl || !apiKey) return reply({ error: "Missing Supabase configuration" }, 500);

    const db = createClient(supabaseUrl, apiKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authError } = await db.auth.getUser();
    if (authError || !userData.user) return reply({ error: "Invalid user session" }, 401);
    const { data: isDirector, error: roleError } = await db.rpc("is_global_link_director");
    if (roleError || isDirector !== true) return reply({ error: "Director access required" }, 403);

    const body = await req.json().catch(() => ({}));
    if (!isUuid(body.artist_id)) return reply({ error: "Valid artist_id required" }, 400);

    const [artistQ, marketQ, statsQ, liveQ, taskQ, reportQ] = await Promise.all([
      db.from("artists").select("id,artist_name,genre,country,city").eq("id", body.artist_id).maybeSingle(),
      db.from("artist_market_data").select("id,platform,country,city,audience_count,monthly_listeners,engagement_rate,growth_rate,source_url,data_source,confidence,recorded_at").eq("artist_id", body.artist_id).order("recorded_at", { ascending: false }).limit(200),
      db.from("artist_statistics").select("id,platform,metric_name,metric_value,city,country,recorded_at,source").eq("artist_id", body.artist_id).order("recorded_at", { ascending: false }).limit(200),
      db.from("artist_live_history").select("id,event_name,venue_name,event_type,city,country,event_date,venue_capacity,tickets_sold,attendance,evidence_url,data_verified").eq("artist_id", body.artist_id).order("event_date", { ascending: false }).limit(200),
      db.from("agent_tasks").select("id,task_type,result,created_at").eq("artist_id", body.artist_id).eq("agent_name", "GLOBAL SCOUT").in("task_type", ["firecrawl_agent_research","firecrawl_live_evidence_review","firecrawl_spotify_identity_review","city_pulse_pilot","city_pulse_chart_validation","city_pulse_shazam_france","audience_and_market_analysis"]).order("created_at", { ascending: false }).limit(10),
      db.from("artist_scout_reports").select("id,created_at,status,confidence,total_score,source_references,missing_data").eq("artist_id", body.artist_id).order("created_at", { ascending: false }).limit(5),
    ]);

    for (const [name, q] of [["artist",artistQ],["market",marketQ],["statistics",statsQ],["live_history",liveQ],["external_tasks",taskQ],["reports",reportQ]] as const) {
      if (q.error) return reply({ error: "Read failed", source: name, details: q.error.message }, 500);
    }
    if (!artistQ.data) return reply({ error: "Artist not found" }, 404);

    const evidence = [
      ...(marketQ.data || []).flatMap((r: Record<string, unknown>) => fromMarketRows(r)),
      ...(statsQ.data || []).map((r: Record<string, unknown>) => fromStatisticRow(r)),
      ...(liveQ.data || []).map((r: Record<string, unknown>) => fromLiveRow(r)),
      ...(taskQ.data || []).flatMap((r: Record<string, unknown>) => fromExternalResult(r)),
    ];
    const reports = (reportQ.data || []).map((r: Record<string, unknown>) => ({
      report_id: r.id,
      created_at: r.created_at,
      status: r.status,
      confidence: r.confidence,
      total_score: r.total_score,
      missing_data: Array.isArray(r.missing_data) ? r.missing_data : [],
      source_reference_count: Array.isArray(r.source_references) ? r.source_references.length : 0,
      review_required: r.status !== "approved",
    }));

    return reply({
      success: true,
      mode: "read_only",
      writes_performed: false,
      external_requests_performed: false,
      provider_calls_performed: false,
      artist: artistQ.data,
      summary: summarizeEvidence(evidence),
      evidence,
      existing_reports: reports,
      data_gaps: [
        ...(evidence.some(x => x.city) ? [] : ["Aucune preuve de métrique avec ville renseignée n'a été trouvée dans les tables consultées."]),
        ...(evidence.some(x => x.status === "incomplete_provenance") ? ["Certaines lignes n'ont pas de source HTTPS et/ou de date de collecte suffisante."] : []),
        ...(evidence.some(x => x.status === "external_unverified") ? ["Les résultats web collectés restent non vérifiés et ne sont pas assimilés à des faits."] : []),
      ],
      rules: [
        "Cette fonction ne fait que lire les tables existantes.",
        "Aucune insertion, mise à jour ou suppression n'est effectuée.",
        "Aucune recherche web, extraction externe ou appel à un fournisseur IA n'est effectué.",
        "Les données documentées restent à examiner; le drapeau de vérification historique n'est pas une validation indépendante.",
        "Les résultats web externes sont non vérifiés et ne contribuent à aucun score.",
        "Aucun score ni indicateur de demande par ville n'est calculé ici.",
      ],
      generated_at: new Date().toISOString(),
    });
  } catch (error) {
    return reply({ error: "Evidence ledger failed", details: error instanceof Error ? error.message : "Unknown error" }, 500);
  }
});
