begin;
set local lock_timeout = '5s';

-- Uma única geração por curso. O mapa contém apenas tipo:id -> basisHash.
-- Escopo, permissões, atos e caminhos são sempre lidos das tabelas originais.
create table private.course_learner_pass_basis_cache (
  course_id uuid primary key references public.courses(id) on delete cascade,
  input_hash text not null check (input_hash ~ '^[a-f0-9]{64}$'),
  hashes jsonb not null check (jsonb_typeof(hashes)='object')
);
alter table private.course_learner_pass_basis_cache enable row level security;
revoke all on private.course_learner_pass_basis_cache from public,anon,authenticated,service_role;

-- Superconjunto das entradas de course_content_basis_hash_v1,
-- course_pedagogical_basis_v1 e course_ai_inspection_hash_of_bases_v1.
-- Cada conteúdo é digerido uma vez, sem expandir dependências por alvo.
-- Ao mudar essas funções, atualizar também a versão da chave.
create function private.course_learner_pass_input_hash_v1(p_course_id uuid)
returns text language sql stable security definer set search_path=pg_catalog as $function$
  select private.course_source_json_hash_v1(jsonb_build_array(
    'learner-bases-v1', c.bibliography_style,
    (select audience from private.course_instructional_plans where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(entity_type,entity_id,parent_id,position,
        private.course_source_json_hash_v1(content),design_snapshot-'appliedAt',
        design_application,applied_explanation_basis) order by entity_type,entity_id)
      from private.course_entities where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(id,item_kind,statement,description) order by id)
      from private.course_instructional_plan_items where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(didactic_microsequence_id,plan_item_id,plan_item_kind)
        order by didactic_microsequence_id,plan_item_id)
      from private.course_design_target_plan_items where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(a.id,target_kind,target_id) order by a.id)
      from private.course_source_attributions a where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(attribution_id,source_ordinal,link_id,source_id,relation,roles,occurrences)
        order by attribution_id,source_ordinal)
      from private.course_source_attribution_sources where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(attribution_id,source_ordinal,anchor_ordinal,anchor_id)
        order by attribution_id,source_ordinal,anchor_ordinal)
      from private.course_source_attribution_anchors where course_id=c.id),
    (select jsonb_agg(to_jsonb(s)-array['course_id','revision','created_at','updated_at'] order by source_id)
      from private.course_sources s where course_id=c.id),
    (select jsonb_agg(to_jsonb(a)-array['course_id','revision','source_revision','created_at','updated_at']
        order by anchor_id) from private.course_source_anchors a where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(source_id,content_hash,status,public_file_access)
        order by source_id,content_hash) from private.course_source_attachments where course_id=c.id),
    (select jsonb_agg(jsonb_build_array(content_hash,status,byte_size,media_type) order by content_hash)
      from private.course_media where course_id=c.id)
  )) from public.courses c where c.id=p_course_id
$function$;

-- STABLE mantém a autorização, a chave, o lote e o percurso na mesma visão.
-- A v1 completa todas as lacunas sem gravar. A v2 publica somente o mapa
-- calculado aqui e entrega o percurso já na chamada que fecha o último lote.
create function private.course_learner_pass_snapshot_v1(
  p_actor_id uuid,p_course_id uuid,p_scope_kind text,p_scope_id text,p_warm boolean,
  out result jsonb,out input_hash text,out updated_hashes jsonb
) returns record language plpgsql stable security definer set search_path=pg_catalog as $function$
declare cached jsonb;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  input_hash:=private.course_learner_pass_input_hash_v1(p_course_id);
  select b.hashes into cached from private.course_learner_pass_basis_cache b
    where b.course_id=p_course_id and b.input_hash=course_learner_pass_snapshot_v1.input_hash;
  cached:=coalesce(cached,'{}');

  with recursive micros as materialized (
    select q.entity_id mid, q.content, q.position qp,l.position lp,m.position mp,
      l.entity_id lid,m.entity_id modid,
      case p_scope_kind when 'course' then true when 'module' then m.entity_id=p_scope_id
        when 'lesson' then l.entity_id=p_scope_id when 'didactic_microsequence' then q.entity_id=p_scope_id
        when 'authoring_part' then exists(select 1 from private.course_authoring_part_didactic_microsequences a
          where a.course_id=p_course_id and a.didactic_microsequence_id=q.entity_id and a.authoring_part_id::text=p_scope_id)
        else false end focused
    from private.course_entities q
    join private.course_entities l on l.course_id=q.course_id and l.entity_type='lesson' and l.entity_id=q.parent_id
    join private.course_entities m on m.course_id=l.course_id and m.entity_type='module' and m.entity_id=l.parent_id
    where q.course_id=p_course_id and q.entity_type='microsequence'
  ), dependencies(mid,dep) as (
    select mid,mid from micros
    union select d.mid,link.id from dependencies d join micros q on q.mid=d.dep
      cross join lateral jsonb_array_elements_text(coalesce(q.content->'dependsOn','[]')) link(id)
  ), targets as materialized (
    select q.*,u.entity_id tid,u.position up,'study_unit' kind from micros q join private.course_entities u
      on u.course_id=p_course_id and u.entity_type='study_unit' and u.parent_id=q.mid
    union all select q.*,mid,null::integer,'microsequence_explanation' from micros q
      where jsonb_typeof(q.content->'explanation')='object'
  ), ordered as materialized (
    select t.*,row_number() over(order by mp,modid,lp,lid,qp,mid,up nulls last,tid) ordinal,
      kind||':'||tid cache_key
    from targets t
  ), missing as materialized (
    select cache_key,kind,tid,ordinal from ordered where not (cached ? cache_key)
  ), batch as materialized (
    select * from missing order by ordinal limit case when p_warm then 16 end
  ), fresh as materialized (
    select cache_key,private.course_ai_inspection_basis_hash_v1(p_course_id,kind,tid) basis from batch
  ), progress as materialized (
    select (select count(*) from missing)-count(*) remaining,
      cached || jsonb_object_agg(cache_key,basis) hashes
    from fresh
  ), bases as materialized (
    select t.*,coalesce(cached->>t.cache_key,f.basis) basis
    from ordered t left join fresh f using(cache_key)
  ), groups as materialized (
    select mid,private.course_source_json_hash_v1(jsonb_agg(
      jsonb_build_array(modid,mp,lid,lp,qp,tid,basis,up) order by ordinal)) stamp
    from bases group by mid
  ), supports as materialized (
    select d.mid,private.course_source_json_hash_v1(jsonb_agg(jsonb_build_array(d.dep,g.stamp)
      order by d.dep)) stamp, bool_and(g.stamp is not null) available
    from dependencies d left join groups g on g.mid=d.dep group by d.mid
  ), steps as materialized (
    select b.*,s.available,private.course_source_json_hash_v1(jsonb_build_array('learner-v1',p_course_id,
      b.kind,b.tid,b.basis,b.modid,b.mp,b.lid,b.lp,b.mid,b.qp,b.up,s.stamp,
      lag(jsonb_build_array(b.tid,b.basis)) over(order by b.ordinal))) path_hash
    from bases b join supports s using(mid)
  ), tickets as materialized (
    select distinct on (path_hash) * from private.course_learner_passes
      where course_id=p_course_id and actor_id=p_actor_id order by path_hash,id desc
  ), current_tickets as (
    select r.* from tickets r left join steps support on support.ordinal=(r.reading->>'posicao')::bigint
      where r.support_hash is not distinct from support.path_hash
  ), inspected as (
    select t.*,r.reading,e.ai_inspection->'report' report,
      r.report_hash is not null and e.ai_inspection->>'basisHash'=t.basis and
      r.report_hash=private.course_source_json_hash_v1(e.ai_inspection->'report') and
      r.inspected_at=(e.ai_inspection->>'inspectedAt')::timestamptz linked
    from steps t join private.course_entities e on e.course_id=p_course_id and e.entity_id=t.tid
      and e.entity_type=case when t.kind='study_unit' then 'study_unit' else 'microsequence' end
    left join current_tickets r on r.path_hash=t.path_hash
  )
  select case when progress.remaining>0 then jsonb_build_object('pendingBases',progress.remaining)
    else jsonb_build_object('courseId',p_course_id,'courseRevision',c.revision,
    'structureComplete',exists(select 1 from micros where focused)
      and not exists(select 1 from micros q where q.focused and (
        not exists(select 1 from steps s where s.mid=q.mid and s.kind='study_unit' and s.available)
        or (jsonb_typeof(q.content->'explanationPlan')='object' and jsonb_typeof(q.content->'explanation') is distinct from 'object')
        or not exists(select 1 from private.course_authoring_part_didactic_microsequences a
          join private.course_authoring_parts p on p.course_id=a.course_id and p.id=a.authoring_part_id
          where a.course_id=p_course_id and a.didactic_microsequence_id=q.mid and p.materialization_complete)))
      and not exists(select 1 from private.course_authoring_parts p where p.course_id=p_course_id
        and (p_scope_kind='course' or p_scope_kind='authoring_part' and p.id::text=p_scope_id)
        and not p.materialization_complete)
      and not exists(select 1 from private.course_entities branch where branch.course_id=p_course_id
        and branch.entity_type in ('module','lesson') and (p_scope_kind='course' or p_scope_kind=branch.entity_type
          and branch.entity_id=p_scope_id or p_scope_kind='module' and branch.entity_type='lesson' and branch.parent_id=p_scope_id)
        and not exists(select 1 from micros q where case branch.entity_type when 'module' then q.modid else q.lid end=branch.entity_id)),
    'targets',coalesce((select jsonb_agg(jsonb_build_object(
      'targetKind',kind,'targetId',tid,'ordinal',ordinal,'basisHash',basis,'pathHash',path_hash,
      'inScope',focused,'reading',reading,
      'reviewed',coalesce(linked and report->>'outcome'='consistent' and jsonb_array_length(report->'checks')=6
        and private.valid_course_ai_inspection_report_v1(report)
        and not exists(select 1 from jsonb_array_elements(report->'checks') f where f->>'result'='insufficient'),false),
      'failed',coalesce(linked and report->>'outcome'<>'consistent',false)
    ) order by ordinal) from inspected),'[]'::jsonb))
    end, progress.hashes
    into result,updated_hashes from public.courses c cross join progress where c.id=p_course_id;
end $function$;

revoke all on function private.course_learner_pass_input_hash_v1(uuid),
  private.course_learner_pass_snapshot_v1(uuid,uuid,text,text,boolean)
  from public,anon,authenticated,service_role;

-- O record v1 já chama este leitor depois de obter os locks de escrita.
create or replace function public.get_course_learner_pass_for_actor_v1(
  p_actor_id uuid,p_course_id uuid,p_scope_kind text,p_scope_id text
) returns jsonb language sql stable security definer set search_path=pg_catalog as $function$
  select result from private.course_learner_pass_snapshot_v1(p_actor_id,p_course_id,p_scope_kind,p_scope_id,false)
$function$;

create function public.get_course_learner_pass_for_actor_v2(
  p_actor_id uuid,p_course_id uuid,p_scope_kind text,p_scope_id text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare snapshot record;
begin
  -- Serializa apenas aquecimentos do mesmo curso. A consulta STABLE começa
  -- depois da espera, com acesso revalidado e o último lote já visível.
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  perform pg_advisory_xact_lock(hashtextextended('learner-pass-bases:'||p_course_id::text,0));
  select * into snapshot from private.course_learner_pass_snapshot_v1(
    p_actor_id,p_course_id,p_scope_kind,p_scope_id,true);
  if snapshot.updated_hashes is not null then
    insert into private.course_learner_pass_basis_cache(course_id,input_hash,hashes)
      values(p_course_id,snapshot.input_hash,snapshot.updated_hashes)
      on conflict(course_id) do update set input_hash=excluded.input_hash,hashes=excluded.hashes;
  end if;
  return snapshot.result;
end $function$;

revoke all on function public.get_course_learner_pass_for_actor_v2(uuid,uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.get_course_learner_pass_for_actor_v2(uuid,uuid,text,text) to service_role;

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261217000100');
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
