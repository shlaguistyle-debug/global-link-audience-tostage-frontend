import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="GET"&&req.method!=="POST") return out({error:"Method not allowed"},405);
 try{
  const authorization=req.headers.get("Authorization");
  if(!authorization) return out({error:"Authentication required"},401);
  const url=Deno.env.get("SUPABASE_URL");
  let keys:Record<string,string>={}; try{keys=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}");}catch{}
  const key=keys.default||Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if(!url||!key) return out({error:"Missing Supabase configuration"},500);
  const db=createClient(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:user,error:authError}=await db.auth.getUser();
  if(authError||!user.user) return out({error:"Invalid user session"},401);
  const {data:isDirector,error:roleError}=await db.rpc("is_global_link_director");
  if(roleError||isDirector!==true) return out({error:"Director access required"},403);
  const countTables=["artists","artist_market_data","artist_live_history","artist_statistics","artist_documents","artist_scout_reports","industry_opportunities","venues","artist_opportunity_matches","booking_proposals","tours","concerts","financial_transactions","agent_tasks","agent_approvals","communications","artist_monitoring_profiles","artist_public_mentions","artist_pressbook_items"];
  const counts=await Promise.all(countTables.map(async name=>{
   const {count,error}=await db.from(name).select("id",{count:"exact",head:true});
   return {table:name,count:count??0,error:error?.message??null};
  }));
  const failed=counts.filter(x=>x.error);
  if(failed.length) return out({error:"Dashboard data query failed",details:failed},500);
  const today=new Date().toISOString().slice(0,10);
  const [artists,tasks,pendingApprovals,recentApprovals,scout,opportunities,mentions]=await Promise.all([
   db.from("artists").select("id,artist_name,genre,country,city,created_at").order("created_at",{ascending:false}).limit(50),
   db.from("agent_tasks").select("id,agent_name,task_type,title,artist_id,status,priority,requires_founder_approval,proposed_action,result,created_at,updated_at").order("created_at",{ascending:false}).limit(30),
   db.from("agent_approvals").select("id,task_id,agent_name,action_type,title,status,created_at").eq("status","pending").order("created_at",{ascending:false}).limit(100),
   db.from("agent_approvals").select("id,task_id,agent_name,action_type,title,status,created_at").order("created_at",{ascending:false}).limit(30),
   db.from("artist_scout_reports").select("id,artist_id,report_title,total_score,confidence,status,missing_data,created_at").order("created_at",{ascending:false}).limit(20),
   db.from("industry_opportunities").select("id,title,opportunity_type,city,country,deadline,verification_status,source_url,application_url,status,notes").or("deadline.is.null,deadline.gte."+today).order("deadline",{ascending:true}).limit(100),
   db.from("artist_public_mentions").select("id,artist_id,title,source_name,canonical_url,published_at,discovered_at,relevance_status,sentiment,risk_level,verification_status").order("discovered_at",{ascending:false}).limit(20)
  ]);
  const errors=[artists,tasks,pendingApprovals,recentApprovals,scout,opportunities,mentions].filter(x=>x.error).map(x=>x.error?.message);
  if(errors.length) return out({error:"Dashboard detail query failed",details:errors},500);
  const countMap=Object.fromEntries(counts.map(x=>[x.table,x.count]));
  // Isolated benchmark: director-authenticated, read-only, never merged into production artists.
  let benchmark={profiles:[],runs:[],summary:{profiles:0,runs:0,completed_runs:0}};
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(serviceKey){
   const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
   const [bp,br]=await Promise.all([
    admin.schema("gl_benchmark").from("profiles").select("id,slug,display_name,country,record_type,representation_status,test_status,profile_urls,created_at").order("display_name"),
    admin.schema("gl_benchmark").from("agent_runs").select("id,profile_id,agent_name,run_status,output,created_at").order("created_at",{ascending:false}).limit(100)
   ]);
   if(!bp.error&&!br.error){
    const ps=bp.data||[], rs=br.data||[];
    const ec=await Promise.all(ps.map(async p=>{const q=await admin.schema("gl_benchmark").from("evidence").select("id",{count:"exact",head:true}).eq("profile_id",p.id);return [p.id,q.count||0] as const;}));
    const countsById=Object.fromEntries(ec);
    benchmark={profiles:ps.map(p=>({...p,evidence_count:countsById[p.id]||0,agent_runs:rs.filter(r=>r.profile_id===p.id)})),runs:rs,summary:{profiles:ps.length,runs:rs.length,completed_runs:rs.filter(r=>r.run_status==="ai_completed").length,ai_completed_runs:rs.filter(r=>r.run_status==="ai_completed").length,research_verified_runs:rs.filter(r=>r.run_status==="research_verified").length,rules_evaluated_runs:rs.filter(r=>r.run_status==="rules_evaluated").length,legacy_completed_runs:rs.filter(r=>r.run_status==="completed").length,failed_runs:rs.filter(r=>r.run_status==="failed").length}};
   }
  }
  // GLOBAL SCOUT: benchmark-only signal views, isolated from production artist records.
  let scoutSignals={profiles:[],social_momentum:[],status:"unavailable",notes:[] as string[]};
  if(serviceKey){
   const scoutAdmin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
   const [signalRows,momentumRows,sourceRows]=await Promise.all([
    scoutAdmin.schema("gl_benchmark").from("scout_profile_signal_summary").select("*").order("display_name"),
    scoutAdmin.schema("gl_benchmark").from("scout_social_momentum").select("*").order("display_name"),
    scoutAdmin.schema("gl_benchmark").from("public_chart_sources").select("source_key,provider_name,source_name,source_url,automation_status").order("source_name")
   ]);
   if(!signalRows.error&&!momentumRows.error&&!sourceRows.error){
    scoutSignals={profiles:signalRows.data||[],social_momentum:momentumRows.data||[],sources:sourceRows.data||[],status:"available",notes:["Données limitées au laboratoire benchmark.","Une seule date ne permet pas de calculer une progression.","Les observations manuelles restent review_required jusqu'à validation des droits.","Aucune audience par ville ni demande de billetterie n'est déduite."]};
   }else{
    scoutSignals={profiles:[],social_momentum:[],sources:[],status:"query_error",notes:[signalRows.error?.message||"",momentumRows.error?.message||"",sourceRows.error?.message||""].filter(Boolean)};
   }
  }else{
   scoutSignals={profiles:[],social_momentum:[],status:"service_role_unavailable",notes:["Accès aux vues benchmark non disponible côté serveur."]};
  }
  const agentNames=["GLOBAL DIRECTOR","GLOBAL SCOUT","GLOBAL BOOKING","GLOBAL MEDIA","GLOBAL OPERATIONS"];
  const agentStatus=agentNames.map(name=>({agent:name,last_task:(tasks.data||[]).find(t=>t.agent_name===name)||null}));
  const activeOpportunities=(opportunities.data||[]).filter(o=>!["closed","cancelled","expired","archived"].includes(String(o.status||"").toLowerCase()));
  const verifiedOpportunities=activeOpportunities.filter(o=>o.verification_status==="verified"&&(/^https?:\/\//i.test(o.source_url||"")||/^https?:\/\//i.test(o.application_url||"")));
  return out({success:true,dashboard:"GLOBAL LINK — DIRECTION",generated_at:new Date().toISOString(),data_integrity:{source:"live Supabase rows",synthetic_data:false,counts_complete:true},kpis:{artists:countMap.artists,market_records:countMap.artist_market_data,live_records:countMap.artist_live_history,statistics:countMap.artist_statistics,documents:countMap.artist_documents,scout_reports:countMap.artist_scout_reports,opportunities:countMap.industry_opportunities,active_opportunities:activeOpportunities.length,verified_active_opportunities:verifiedOpportunities.length,unverified_active_opportunities:activeOpportunities.length-verifiedOpportunities.length,venues:countMap.venues,opportunity_matches:countMap.artist_opportunity_matches,booking_proposals:countMap.booking_proposals,tours:countMap.tours,concerts:countMap.concerts,financial_transactions:countMap.financial_transactions,agent_tasks:countMap.agent_tasks,pending_approvals:(pendingApprovals.data||[]).length,approvals_total:countMap.agent_approvals,communications:countMap.communications},artists:artists.data||[],agents:agentStatus,recent_tasks:tasks.data||[],pending_approvals:pendingApprovals.data||[],recent_approvals:recentApprovals.data||[],scout_reports:scout.data||[],opportunities:activeOpportunities,recent_public_mentions:mentions.data||[],benchmark,scout_signals:scoutSignals,safeguards:["Lecture seule : aucune donnée métier n'est modifiée.","Les opportunités échues sont exclues de la liste active.","Une opportunité vérifiée doit avoir un statut vérifié et une URL source HTTP(S).","Aucun message externe n'est envoyé.","Les actions engageant un artiste restent soumises à validation de la direction."]});
 }catch(e){return out({error:"Unexpected error",details:e instanceof Error?e.message:"Unknown error"},500);}
});