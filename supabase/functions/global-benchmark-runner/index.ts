import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const eligibleRights=["citation_only","permitted_internal","licensed"];
const n=(v:unknown)=>{const x=Number(v);return Number.isFinite(x)?x:null;};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({success:false,error:"POST_REQUIRED"},405);
 try{
  const authorization=req.headers.get("Authorization");
  if(!authorization)return reply({success:false,error:"AUTHENTICATION_REQUIRED"},401);
  const url=Deno.env.get("SUPABASE_URL");
  let keys:Record<string,string>={};try{keys=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}");}catch{}
  const anon=keys.default||Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)return reply({success:false,error:"SERVER_CONFIGURATION_INCOMPLETE"},503);
  const userDb=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:user,error:authError}=await userDb.auth.getUser();
  if(authError||!user.user)return reply({success:false,error:"INVALID_SESSION"},401);
  const {data:isDirector,error:roleError}=await userDb.rpc("is_global_link_director");
  if(roleError||isDirector!==true)return reply({success:false,error:"DIRECTOR_ACCESS_REQUIRED"},403);
  const body=await req.json().catch(()=>({}));
  const slug=typeof body.profile_slug==="string"?body.profile_slug.trim():"";
  if(!/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug))return reply({success:false,error:"VALID_PROFILE_SLUG_REQUIRED"},400);
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:profileError}=await db.schema("gl_benchmark").from("profiles")
   .select("id,slug,display_name,country,record_type,representation_status,test_status,profile_urls")
   .eq("slug",slug).maybeSingle();
  if(profileError||!profile)return reply({success:false,error:"BENCHMARK_PROFILE_NOT_FOUND"},404);
  if(profile.representation_status!=="not_represented"||!["prepared","pending"].includes(String(profile.test_status))||
     !["public_data_benchmark","emerging_artist_public_data_test"].includes(String(profile.record_type)))
    return reply({success:false,error:"PROFILE_NOT_ELIGIBLE_FOR_ISOLATED_BENCHMARK"},403);
  const [ev,charts]=await Promise.all([
   db.schema("gl_benchmark").from("evidence").select("id,metric_key,metric_value,source_name,source_url,observed_at,caveat").eq("profile_id",profile.id).order("observed_at",{ascending:false}).limit(100),
   db.schema("gl_benchmark").from("public_chart_observations").select("id,artist_name_as_published,track_title,platform,chart_name,territory,territory_level,chart_date,rank,previous_rank,peak_rank,daily_views,source_url,rights_status,attribution_text,caveat").eq("profile_id",profile.id).in("rights_status",eligibleRights).order("chart_date",{ascending:true}).limit(500)
  ]);
  if(ev.error)return reply({success:false,error:"EVIDENCE_QUERY_FAILED",details:ev.error.message},500);
  if(charts.error)return reply({success:false,error:"CHART_QUERY_FAILED",details:charts.error.message},500);
  const evidence=ev.data||[],chartRows=charts.data||[];
  if(!evidence.length&&!chartRows.length)return reply({success:false,error:"NO_ELIGIBLE_EVIDENCE"},422);
  const source=(url:string|null)=>url?url:null;
  const findings=(items:any[])=>items.map(x=>({claim:x.claim,source:x.source||null,sources:x.sources||[],confidence:x.confidence||"medium"}));
  const trackGroups=new Map<string,any[]>();
  for(const row of chartRows){const key=[row.track_title,row.platform,row.chart_name,row.territory].join("|");trackGroups.set(key,[...(trackGroups.get(key)||[]),row]);}
  const chartFacts:any[]=[];
  for(const [key,rows] of trackGroups){
   const sorted=[...rows].sort((a,b)=>String(a.chart_date).localeCompare(String(b.chart_date)));
   const first=sorted[0],best=sorted.filter(x=>n(x.rank)!==null).reduce((a,b)=>n(b.rank)!<n(a.rank)!?b:a,sorted.find(x=>n(x.rank)!==null)||first);
   const last=sorted[sorted.length-1];
   const startRank=n(first.rank),bestRank=n(best.rank),endRank=n(last.rank);
   const improvement=startRank!==null&&bestRank!==null?startRank-bestRank:null;
   const sourceUrl=source(first.source_url);
   chartFacts.push({track:first.track_title,platform:first.platform,chart:first.chart_name,territory:first.territory,territory_level:first.territory_level,observations:sorted.length,first_date:first.chart_date,last_date:last.chart_date,first_rank:startRank,best_rank:bestRank,best_date:best.chart_date,last_rank:endRank,rank_improvement:improvement,source:sourceUrl,rights_status:first.rights_status,caveat:first.caveat});
  }
  const metric=(key:string)=>evidence.filter(x=>x.metric_key===key).map(x=>({value:x.metric_value,date:x.observed_at,source:x.source_name,url:x.source_url,caveat:x.caveat}));
  const allSources=[...new Set([...evidence.map(x=>x.source_url),...chartRows.map(x=>x.source_url)].filter(Boolean))];
  const noCity=!chartRows.some(x=>x.territory_level==="city")&&!evidence.some(x=>/city|ville|listeners_by_city/i.test(x.metric_key));
  const scoutFindings:any[]=[];
  if(chartRows.length)scoutFindings.push({claim:chartRows.length+" observations de charts admissibles couvrent "+chartFacts.length+" combinaison(s) titre/plateforme/territoire; présence historique documentée, pas une mesure actuelle.",sources:allSources,confidence:"high"});
  for(const fact of chartFacts){scoutFindings.push({claim:fact.track+" : rang initial "+(fact.first_rank??"inconnu")+" ("+fact.first_date+"), meilleur rang observé "+(fact.best_rank??"inconnu")+" ("+fact.best_date+"), dernier rang observé "+(fact.last_rank??"inconnu")+" ("+fact.last_date+"). "+fact.observations+" relevés.",source:fact.source,confidence:"high"});}
  for(const key of ["spotify_monthly_listeners","spotify_followers","instagram_followers","tiktok_followers","tiktok_top_video_views","shazams"]){const vals=metric(key);if(vals.length){const latest=vals[0];scoutFindings.push({claim:key+" : "+String(latest.value)+" (relevé "+latest.date+"); instantané, pas une tendance.",source:latest.url,confidence:latest.url?"medium":"low"});}}
  const scoutUnknowns=[...(noCity?["Aucune donnée d'audience par ville admissible : potentiel local non calculé."]:[]),"Pas de série récente comparable permettant d'affirmer une croissance actuelle.","Les écoutes, vues et portée de playlists ne sont pas des acheteurs de billets."];
  const mediaFindings=[{claim:"Liens de profil enregistrés : "+(Array.isArray(profile.profile_urls)?profile.profile_urls.length:Object.keys(profile.profile_urls||{}).length)+". La présence d'un lien ne valide pas son contrôle par l'artiste.",sources:allSources,confidence:"medium"}];
  const mediaUnknowns=["EPK actuel et validé non établi par le registre benchmark.","Photos avec droits d'utilisation non vérifiés.","Revue de presse récente et assets de communication non audités."];
  const bookingFindings=chartRows.length?[{claim:"Les charts nationaux attestent une visibilité historique, mais ne démontrent ni demande locale, ni ventes de billets, ni disponibilité de salles.",sources:allSources,confidence:"high"}]:[{claim:"Aucune preuve chart admissible enregistrée dans ce profil.",confidence:"high"}];
  const bookingUnknowns=["Audience par ville et conversion billetterie absentes.","Historique de concerts payants et jauges non confirmés par ce registre.","Cachet, calendrier, territoires et autorisation de booking inconnus."];
  const operationsFindings=[{claim:"Le registre contient "+evidence.length+" preuve(s) métrique(s) et "+chartRows.length+" observation(s) de chart admissible(s).",sources:allSources,confidence:"high"}];
  const operationsUnknowns=["Rider, équipe, budget, cachet et calendrier non vérifiés ici.","Documents de mobilité et mandat non présents dans le laboratoire."];
  const directorUnknowns=[...scoutUnknowns,...mediaUnknowns,...bookingUnknowns,...operationsUnknowns];
  const agentOutputs=[
   {agent_name:"GLOBAL SCOUT",output:{engine:"evidence_rules_engine_v3",version:"3.0-chart-aware",summary:"Analyse des indicateurs publics et des charts admissibles; aucune extrapolation de la popularité nationale vers les villes.",findings:findings(scoutFindings),unknowns:scoutUnknowns,next_steps:["Ajouter des relevés datés comparables sur plusieurs périodes.","Obtenir des données géographiques publiquement documentées ou autorisées."],decision:noCity?"NO_CITY_SCORE_INSUFFICIENT_GEO_EVIDENCE":"REVIEW_MARKET_EVIDENCE",evidence_count:evidence.length+chartRows.length,chart_observations:chartRows.length,chart_tracks:chartFacts}},
   {agent_name:"GLOBAL MEDIA",output:{engine:"evidence_rules_engine_v3",version:"3.0-chart-aware",summary:"Audit de traçabilité du dossier numérique à partir des éléments enregistrés.",findings:findings(mediaFindings),unknowns:mediaUnknowns,next_steps:["Vérifier les liens officiels avec l'artiste ou son représentant.","Constituer un EPK, un dossier presse et des visuels aux droits établis."],decision:"MEDIA_ASSETS_REVIEW_REQUIRED",evidence_count:evidence.length+chartRows.length}},
   {agent_name:"GLOBAL BOOKING",output:{engine:"evidence_rules_engine_v3",version:"3.0-chart-aware",summary:"Les indicateurs de streaming ne suffisent pas à établir une demande live locale.",findings:findings(bookingFindings),unknowns:bookingUnknowns,next_steps:["Obtenir des preuves de concerts payants et jauges réelles.","Documenter l'audience par ville avant toute recommandation de salle."],decision:"BOOKING_HOLD_NO_OUTREACH",evidence_count:evidence.length+chartRows.length,venue_shortlist:[],external_actions_taken:false}},
   {agent_name:"GLOBAL OPERATIONS",output:{engine:"evidence_rules_engine_v3",version:"3.0-chart-aware",summary:"Contrôle des éléments nécessaires à l'exécution d'une tournée.",findings:findings(operationsFindings),unknowns:operationsUnknowns,next_steps:["Collecter rider, équipe, budget et disponibilités après accord de l'artiste.","Vérifier mandat et mobilité avant tout engagement."],decision:"NOT_OPERATIONALLY_READY",evidence_count:evidence.length+chartRows.length}},
   {agent_name:"GLOBAL DIRECTOR",output:{engine:"evidence_rules_engine_v3",version:"3.0-chart-aware",summary:"Synthèse des quatre expertises : les preuves publiques alimentent le scouting, mais les inconnues territoriales et opérationnelles empêchent une recommandation de tournée.",findings:findings([...scoutFindings.slice(0,4),...bookingFindings]),unknowns:[...new Set(directorUnknowns)].slice(0,20),next_steps:["Prioriser les données de demande par ville et les preuves live.","Soumettre les éléments et les sources à validation humaine.","Ne déclencher aucune prise de contact sans validation expresse."],decision:"FOUNDER_REVIEW_REQUIRED_NO_BOOKING_ACTIVATION",evidence_count:evidence.length+chartRows.length,city_potential_score:null,external_actions_taken:false,production_artist_records_touched:false}}
  ];
  const createdAt=new Date().toISOString();
  const records=agentOutputs.map(a=>({profile_id:profile.id,agent_name:a.agent_name,run_status:"rules_evaluated",output:{...a.output,generated_at:createdAt,profile_slug:profile.slug,profile_name:profile.display_name,source_urls:allSources,external_actions_taken:false,production_artist_records_touched:false,ai_provider_called:false}}));
  const {data:saved,error:saveError}=await db.schema("gl_benchmark").from("agent_runs").insert(records).select("id,agent_name,run_status,created_at");
  if(saveError||!saved||saved.length!==5)return reply({success:false,error:"AGENT_RESULTS_NOT_SAVED",details:saveError?.message||"Expected five records"},500);
  return reply({success:true,engine:"evidence_rules_engine_v3_not_generative_ai",profile_slug:profile.slug,profile_name:profile.display_name,evidence_count:evidence.length,chart_observations:chartRows.length,agents_completed:saved,decision:agentOutputs[4].output.decision,external_actions_taken:false,production_artist_records_touched:false});
 }catch(error){return reply({success:false,error:error instanceof Error?error.message:"UNEXPECTED_ERROR",external_actions_taken:false},500);}
});