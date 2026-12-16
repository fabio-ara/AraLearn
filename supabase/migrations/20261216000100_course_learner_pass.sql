begin;
set local lock_timeout = '5s';

-- An inspection or human review predating the reading is never a pass.
-- Keep the original evidence when an edit changes the path.
create table private.course_learner_passes (
  id bigint generated always as identity primary key,
  course_id uuid not null references public.courses(id) on delete cascade,
  actor_id uuid not null,
  path_hash text not null check (path_hash ~ '^[a-f0-9]{64}$'),
  reading jsonb not null check (jsonb_typeof(reading)='object' and octet_length(reading::text)<=8192
    and reading ?& array['trecho','interpretacao','premissa','origem']),
  read_at timestamptz not null default statement_timestamp(),
  support_hash text,
  report_hash text,
  inspected_at timestamptz
);
create index course_learner_pass_lookup on private.course_learner_passes(course_id,actor_id,path_hash,id desc);
alter table private.course_learner_passes enable row level security;
revoke all on private.course_learner_passes from public,anon,authenticated,service_role;

-- The authorization and all hashes belong to the same snapshot. The
-- dependency closure and the previous teaching screen cross batch boundaries.
create function public.get_course_learner_pass_for_actor_v1(
  p_actor_id uuid,p_course_id uuid,p_scope_kind text,p_scope_id text
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $function$
declare result jsonb;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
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
  ), bases as materialized (
    select t.*,row_number() over(order by mp,modid,lp,lid,qp,mid,up nulls last,tid) ordinal,
      private.course_ai_inspection_basis_hash_v1(p_course_id,kind,tid) basis
    from targets t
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
  select jsonb_build_object('courseId',p_course_id,'courseRevision',c.revision,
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
    into result from public.courses c where c.id=p_course_id;
  return result;
end $function$;

create function public.record_course_learner_pass_for_actor_v1(
  p_actor_id uuid,p_course_id uuid,p_expected_revision bigint,p_target_kind text,p_target_id text,
  p_basis_hash text,p_path_hash text,p_reading jsonb,p_report jsonb,p_request_id text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare
  ticket private.course_learner_passes%rowtype;
  snapshot jsonb;
  saved jsonb;
  target jsonb;
  support jsonb;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if (p_reading is null)=(p_report is null) then raise exception 'Etapa inválida.' using errcode='22023'; end if;
  if p_report is not null then
    perform pg_advisory_xact_lock(hashtextextended('course-change-request:'||p_actor_id::text||':'||p_request_id,0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course-row:'||p_course_id::text,0));
  perform 1 from public.courses where id=p_course_id for update;
  snapshot:=public.get_course_learner_pass_for_actor_v1(p_actor_id,p_course_id,'course',null);
  select t into target from jsonb_array_elements(snapshot->'targets') t where t->>'pathHash'=p_path_hash
    and t->>'basisHash'=p_basis_hash and t->>'targetId'=p_target_id and t->>'targetKind'=p_target_kind;
  if target is null then raise exception 'Percurso alterado.' using errcode='PT409'; end if;
  if jsonb_typeof(target->'reading')='object' then
    select * into ticket from private.course_learner_passes where course_id=p_course_id
      and actor_id=p_actor_id and path_hash=p_path_hash order by id desc limit 1 for update;
  end if;
  if p_reading is not null and ticket.reading=p_reading then return jsonb_build_object('idempotent',true); end if;
  if (snapshot->>'courseRevision')::bigint is distinct from p_expected_revision then
    raise exception 'O curso mudou.' using errcode='PT409';
  end if;
  if p_reading is not null then
    if ticket.reading is not null then raise exception 'Leitura conflitante.' using errcode='PT409'; end if;
    if p_reading->>'origem' in ('percurso','sondagem') then
      support:=snapshot->'targets'->((p_reading->>'posicao')::integer-1);
      if support->>'targetKind' is distinct from 'study_unit' or (p_reading->>'posicao')::integer<1
        or (case p_reading->>'origem' when 'percurso' then (support->>'ordinal')::integer >= (target->>'ordinal')::integer
          else (support->>'ordinal')::integer <= (target->>'ordinal')::integer end)
      then raise exception 'Apoio fora do percurso.' using errcode='22023'; end if;
    elsif p_reading ? 'posicao' then raise exception 'Posição inesperada.' using errcode='22023'; end if;
    insert into private.course_learner_passes(course_id,actor_id,path_hash,reading,support_hash)
      values(p_course_id,p_actor_id,p_path_hash,p_reading,support->>'pathHash');
    update public.courses set revision=revision+1,updated_at=clock_timestamp() where id=p_course_id;
    return jsonb_build_object('idempotent',false);
  end if;
  if ticket.reading is null then raise exception 'Falta a leitura inicial.' using errcode='PT409'; end if;
  -- Reordering the same six judgments or changing only the summary does
  -- not establish how the material on a different screen was interpreted.
  if p_report->>'outcome'='consistent' and exists(
    select 1 from jsonb_array_elements(snapshot->'targets') other
    join private.course_entities e on e.course_id=p_course_id and e.entity_id=other->>'targetId'
      and e.entity_type=case when other->>'targetKind'='study_unit' then 'study_unit' else 'microsequence' end
    where other->>'pathHash'<>p_path_hash and (other->>'reviewed')::boolean
      and e.ai_inspection#>'{report,checks}' @> (p_report->'checks')
      and e.ai_inspection#>'{report,checks}' <@ (p_report->'checks')
  ) then
    raise exception 'O parecer repete as seis verificações de outro alvo.' using errcode='22023';
  end if;
  saved:=private.record_course_ai_inspection_v1(p_actor_id,p_course_id,p_target_kind,p_target_id,p_basis_hash,p_report,p_request_id);
  if not (saved->>'idempotent')::boolean then
    update private.course_learner_passes set report_hash=private.course_source_json_hash_v1(p_report),
      inspected_at=(saved#>>'{inspection,inspectedAt}')::timestamptz
      where id=ticket.id;
  end if;
  return saved;
end $function$;

revoke all on function public.get_course_learner_pass_for_actor_v1(uuid,uuid,text,text),
  public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.get_course_learner_pass_for_actor_v1(uuid,uuid,text,text),
  public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)
  to service_role;
do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261216000100');
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
