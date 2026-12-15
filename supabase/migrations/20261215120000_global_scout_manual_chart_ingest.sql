-- GLOBAL SCOUT: secure manual chart observation intake.
-- Observations remain review_required and are excluded from analytical views until rights are reviewed.

create unique index if not exists public_chart_observations_manual_identity_uq
on gl_benchmark.public_chart_observations (
  profile_id, source_id,
  lower(btrim(artist_name_as_published)),
  lower(btrim(track_title)),
  lower(btrim(platform)),
  lower(btrim(chart_name)),
  lower(btrim(territory)),
  chart_date
);

create or replace function gl_benchmark.ingest_manual_chart_observation(
  p_profile_id uuid,
  p_source_id uuid,
  p_artist_name_as_published text,
  p_track_title text,
  p_platform text,
  p_chart_name text,
  p_territory text,
  p_territory_level text,
  p_chart_date date,
  p_rank integer,
  p_previous_rank integer,
  p_peak_rank integer,
  p_daily_views bigint,
  p_source_url text,
  p_attribution_text text,
  p_caveat text
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, gl_benchmark
as $$
declare
  v_source gl_benchmark.public_chart_sources%rowtype;
  v_observation_id uuid;
begin
  if p_profile_id is null or p_source_id is null then
    raise exception using errcode='22023', message='PROFILE_AND_SOURCE_REQUIRED';
  end if;
  if coalesce(length(btrim(p_artist_name_as_published)),0) not between 1 and 200
     or coalesce(length(btrim(p_track_title)),0) not between 1 and 300
     or coalesce(length(btrim(p_platform)),0) not between 1 and 80
     or coalesce(length(btrim(p_chart_name)),0) not between 1 and 160
     or coalesce(length(btrim(p_territory)),0) not between 1 and 120 then
    raise exception using errcode='22023', message='REQUIRED_TEXT_FIELD_INVALID';
  end if;
  if p_territory_level not in ('country','region','city','unknown') then
    raise exception using errcode='22023', message='INVALID_TERRITORY_LEVEL';
  end if;
  if p_territory_level='unknown' and lower(btrim(p_territory)) not in ('unknown','inconnu','non précisé','non precise') then
    raise exception using errcode='22023', message='UNKNOWN_LEVEL_REQUIRES_UNKNOWN_LABEL';
  end if;
  if (p_rank is not null and p_rank <= 0) or (p_previous_rank is not null and p_previous_rank <= 0)
     or (p_peak_rank is not null and p_peak_rank <= 0) or (p_daily_views is not null and p_daily_views < 0) then
    raise exception using errcode='22023', message='INVALID_NUMERIC_METRIC';
  end if;
  if p_source_url is null or length(p_source_url)>2048 or p_source_url !~* '^https://[^[:space:]]+$' then
    raise exception using errcode='22023', message='HTTPS_SOURCE_URL_REQUIRED';
  end if;
  if coalesce(length(btrim(p_attribution_text)),0) not between 1 and 500 then
    raise exception using errcode='22023', message='ATTRIBUTION_REQUIRED';
  end if;
  if coalesce(length(btrim(p_caveat)),0) not between 1 and 1000 then
    raise exception using errcode='22023', message='CAVEAT_REQUIRED';
  end if;
  if not exists (select 1 from gl_benchmark.profiles p where p.id=p_profile_id) then
    raise exception using errcode='22023', message='BENCHMARK_PROFILE_NOT_FOUND';
  end if;
  select * into v_source from gl_benchmark.public_chart_sources where id=p_source_id;
  if not found then
    raise exception using errcode='22023', message='CHART_SOURCE_NOT_FOUND';
  end if;
  if v_source.automation_status not in ('manual_only','permitted') then
    raise exception using errcode='42501', message='SOURCE_NOT_APPROVED_FOR_MANUAL_ENTRY';
  end if;
  insert into gl_benchmark.public_chart_observations (
    profile_id,source_id,artist_name_as_published,track_title,platform,chart_name,
    territory,territory_level,chart_date,rank,previous_rank,peak_rank,daily_views,
    source_url,retrieval_method,rights_status,attribution_text,caveat
  ) values (
    p_profile_id,p_source_id,btrim(p_artist_name_as_published),btrim(p_track_title),
    btrim(p_platform),btrim(p_chart_name),btrim(p_territory),p_territory_level,
    p_chart_date,p_rank,p_previous_rank,p_peak_rank,p_daily_views,p_source_url,
    'manual_public_page','review_required',btrim(p_attribution_text),btrim(p_caveat)
  ) returning id into v_observation_id;
  insert into gl_benchmark.public_chart_sync_log (
    source_id,run_type,status,observations_added,observations_skipped,source_reference,notes
  ) values (
    p_source_id,'manual_review','logged',1,0,p_source_url,
    'Observation saisie par Direction. Droits conservés en review_required; exclue des vues analytiques.'
  );
  return jsonb_build_object('success',true,'observation_id',v_observation_id,'rights_status','review_required');
exception
  when unique_violation then
    raise exception using errcode='23505', message='DUPLICATE_OBSERVATION';
end;
$$;

revoke all on function gl_benchmark.ingest_manual_chart_observation(
  uuid,uuid,text,text,text,text,text,text,date,integer,integer,integer,bigint,text,text,text
) from public, anon, authenticated;
grant execute on function gl_benchmark.ingest_manual_chart_observation(
  uuid,uuid,text,text,text,text,text,text,date,integer,integer,integer,bigint,text,text,text
) to service_role;
