begin;

-- O recorte é o mesmo da leitura focal. Mantenha cada controle ao lado
-- de seus retornos, sem usar a configuração ou o gabarito como enunciado.
create or replace function private.course_pedagogical_report_grounded_v1(p_report jsonb,p_basis jsonb)
returns boolean language sql immutable set search_path=pg_catalog as $function$
with recursive units as materialized (
  select u->>'id' id,u->'content' body,u#>'{content,response}' response,
    jsonb_typeof(u#>'{content,response}')='object' practice
  from jsonb_array_elements(p_basis->'studyUnits') u
  where p_basis->>'targetKind'='microsequence_explanation'
    or (p_basis->>'targetKind'='study_unit' and u->>'id'=p_basis->>'targetId')
), blocks as (
  select null::text id,'chapter' phase,b block,null::jsonb response
    from jsonb_array_elements(p_basis#>'{microsequence,explanation,content}') b
    where p_basis->>'targetKind'='microsequence_explanation'
  union all
  select id,case when practice then 'task' else 'teaching' end,b,response
    from units cross join lateral jsonb_array_elements(body->'content') b
  union all
  select id,'return',b,null::jsonb from units cross join lateral jsonb_array_elements(body->'feedback') b
    where practice
), fields(id,phase,block_id,response,field,node) as (
  select id,phase,block->>'id',response,''::text,block->'data' from blocks
    where block->>'package' like 'aralearn.resource.%'
  union all
  select f.id,f.phase,f.block_id,f.response,child.field,child.node
    from fields f cross join lateral (
      select key,value from jsonb_each(case when jsonb_typeof(f.node)='object' then f.node else '{}' end)
      union all
      select f.field,value from jsonb_array_elements(case when jsonb_typeof(f.node)='array' then f.node else '[]' end)
    ) child(field,node)
), masked(id,phase,passage,blanks) as (
  select id,phase,node#>>'{}',coalesce((
    select jsonb_agg(blank->'answer') from jsonb_array_elements(f.response#>'{data,blanks}') blank
      where blank->>'targetInstanceId'=f.block_id and nullif(blank->>'answer','') is not null),'[]'::jsonb)
  from fields f
  where jsonb_typeof(node)='string' and field in (
    'text','prompt','code','accessibleText','columns','rows','legend','note','caption','label','description',
    'form','gloss','translation','meaning','name','unit','values','formula','condition','functionName',
    'continuation','value','event','action','guard','input','stdout','stderr','effect','initialContext',
    'relationMeaning','universeLabel','symbol','stateColumnLabel','responsibility','technology','elements')
  union all
  select id,phase,case when position((blanks->>0) in passage)>0 then overlay(passage placing '[…]'
    from position((blanks->>0) in passage) for char_length(blanks->>0)) else passage end,blanks-0 from masked where jsonb_array_length(blanks)>0
), visible(id,phase,passage) as (
  select id,phase,passage from masked where blanks='[]'::jsonb
  union all
  select id,'task',case response->>'package' when 'aralearn.response.choice' then response#>>'{data,question}'
    when 'aralearn.response.gap' then response#>>'{data,prompt}' end from units
  union all
  select id,'task',case when opt->>'kind'='code' then opt->>'code' else opt->>'text' end
    from units cross join lateral jsonb_array_elements(response#>'{data,options}') opt
    where response->>'package'='aralearn.response.choice'
  union all
  select id,'task',blank->>'label' from units cross join lateral jsonb_array_elements(response#>'{data,blanks}') blank
    where response->>'package'='aralearn.response.gap'
  union all
  select id,'return',item->>'feedback' from units cross join lateral jsonb_array_elements(
    case response->>'package' when 'aralearn.response.choice' then response#>'{data,options}'
      when 'aralearn.response.gap' then response#>'{data,blanks}'
      when 'aralearn.response.ordering' then response#>'{data,targets}' end) item
), presented as materialized (
  select distinct id,phase,lower(regexp_replace(btrim(normalize(passage)),'\s+',' ','g')) passage
    from visible where btrim(passage)<>''
), leaves as materialized (
  select distinct lower(regexp_replace(btrim(normalize(s#>>'{}')),'\s+',' ','g')) passage
    from jsonb_path_query(p_basis,'strict $.** ? (@.type() == "string")') s
), citations as (
  select c,link,case when c->>'targetKind'='study_unit' then u.body
    else p_basis#>'{microsequence,explanation}' end body
  from jsonb_array_elements(p_basis->'citations') c
    left join units u on c->>'targetKind'='study_unit' and c->>'targetId'=u.id
    cross join lateral jsonb_array_elements(c->'links') link
  where u.id is not null or (c->>'targetKind'='microsequence_explanation'
    and p_basis->>'targetKind'='microsequence_explanation' and c->>'targetId'=p_basis->>'targetId')
), support as materialized (
  select link,body from citations where link->>'relation' in ('supported_by','quoted_from','needs_verification')
), occurrences as (
  select o,(
    select b->'data' #>> string_to_array(replace(replace(o->>'path','[','.'),']',''),'.')
    from jsonb_array_elements(case when o->>'slot'='response' then jsonb_build_array(body->'response')
      else body->(o->>'slot') end) b where b->>'id'=o->>'resourceId'
  ) passage from support cross join lateral jsonb_array_elements(link->'occurrences') o
), checks as materialized (
  select c->>'dimension' dimension,c->>'result' result,c->'evidence' evidence
    from jsonb_array_elements(p_report->'checks') c
), quotes as materialized (
  select distinct dimension,lower(regexp_replace(btrim(normalize(q)),'\s+',' ','g')) quote
    from checks cross join lateral jsonb_array_elements_text(evidence) q
), matches as materialized (
  select distinct dimension,id,phase from quotes join presented on position(quote in passage)>0
), scope as (
  select exists(select from units where practice) practice,
    p_basis->>'targetKind'='microsequence_explanation' chapter
)
select p_basis is not null and jsonb_typeof(p_basis)='object'
  and coalesce(jsonb_typeof(p_report->'checks')='array',false)
  and not exists(select from quotes where not exists(select from leaves where position(quote in passage)>0))
  and (p_report->>'outcome' is distinct from 'consistent' or (
    not exists(select from support where link->>'relation'='needs_verification'
      or link#>>'{source,status}' is distinct from 'active'
      or coalesce(jsonb_array_length(link->'occurrences'),0)=0
      or coalesce(jsonb_array_length(link->'anchors'),0)=0
      or exists(select from jsonb_array_elements(link->'anchors') a
        where a->>'status' is distinct from 'active' or a->>'needsReverification'='true'))
    and not exists(select from occurrences where passage is null
      or position((coalesce(o->>'prefix','') || (o->>'quote') || coalesce(o->>'suffix','')) in passage)=0)))
  and not exists(select from checks c where
    (c.result='not_applicable' and (c.dimension in ('alignment','representation','sufficiency')
      or practice and c.dimension in ('evidence','feedback')))
    or (c.result='sufficient' and not exists(select from matches m where m.dimension=c.dimension and
      case when practice and c.dimension='feedback' then phase='return'
        when practice and c.dimension='evidence' then phase='task'
        when chapter and c.dimension in ('alignment','sufficiency') then phase='chapter'
        when c.dimension='sufficiency' then phase in ('task','teaching')
        else true end)))
  and (not practice or (select count(*) from checks where result='sufficient' and dimension in ('evidence','feedback'))<2
    or exists(select from matches a join matches b using(id)
      where a.dimension='evidence' and a.phase='task' and b.dimension='feedback' and b.phase='return'))
from scope
$function$;

-- Um parecer compacto antigo repetia o resumo como se fossem razões
-- independentes. A conclusão comum agora fica identificada no resumo.
create or replace function private.complete_course_ai_inspection_report_v1(p_report jsonb)
returns boolean language sql immutable set search_path=pg_catalog as $function$
  select case when private.valid_course_ai_inspection_report_v1(p_report)
    then p_report->>'outcome'<>'consistent' or exists(
      select from jsonb_array_elements(p_report->'checks') c
        where c->>'result'='sufficient' and c->>'reason' is distinct from p_report->>'summary')
    else false end
$function$;

create function private.course_declared_support_v1(p_course_id uuid,p_reading jsonb)
returns boolean language sql stable set search_path=pg_catalog as $function$
  select exists(select from private.course_instructional_plan_items item
    where item.course_id=p_course_id and item.item_kind='declared_prerequisite'
      and nullif(btrim(p_reading->>'apoio'),'') is not null
      and position(lower(regexp_replace(btrim(normalize(p_reading->>'apoio')),'\s+',' ','g')) in
        lower(regexp_replace(btrim(normalize(item.statement)),'\s+',' ','g')))>0)
$function$;

revoke all on function private.course_declared_support_v1(uuid,jsonb),
  private.complete_course_ai_inspection_report_v1(jsonb),
  private.course_pedagogical_report_grounded_v1(jsonb,jsonb) from public,anon,authenticated,service_role;

-- Conserve os hashes quando não há pré-requisitos. Quando há, use a
-- declaração inteira na ordem do mapa, inclusive para uma leitura paginada.
-- Reavalie o parecer na leitura e no percurso sem reescrever o histórico.
do $claims$
declare
  source text;
  before_text text;
  after_text text;
  target regprocedure;
begin
  for target,before_text,after_text in select * from (values
    ('private.course_pedagogical_basis_v1(uuid,text,text)'::regprocedure,
     $old$order by u.position,u.entity_id) from units u),'[]')) end$old$,
     $new$order by u.position,u.entity_id) from units u),'[]')) ||
       coalesce((select jsonb_build_object('declaredPrerequisites',jsonb_agg(statement order by position,id))
         from private.course_instructional_plan_items
         where course_id=p_course_id and item_kind='declared_prerequisite' having count(*)>0),'{}'::jsonb) end$new$),
    ('private.course_learner_pass_input_hash_v1(uuid)'::regprocedure,
     $old$'learner-bases-v1'$old$,$new$'learner-bases-v2'$new$),
    ('private.course_learner_pass_input_hash_v1(uuid)'::regprocedure,
     $old$jsonb_build_array(id,item_kind,statement,description)$old$,
     $new$jsonb_build_array(id,item_kind,statement,description,position)$new$),
    ('public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)'::regprocedure,
     $old$not exists(
      select 1 from private.course_instructional_plans plan where plan.course_id=p_course_id
        and position(lower(regexp_replace(btrim(normalize(p_reading->>'apoio')),'\s+',' ','g')) in
          lower(regexp_replace(btrim(normalize(coalesce(plan.audience,''))),'\s+',' ','g')))>0) then
      raise exception 'O apoio não pertence ao público do curso.'$old$,
     $new$not private.course_declared_support_v1(p_course_id,p_reading) then
      raise exception 'Cite um pré-requisito declarado no mapa do curso.'$new$),
    ('private.course_learner_pass_snapshot_v1(uuid,uuid,text,text,boolean)'::regprocedure,
     $old$where r.support_hash is not distinct from support.path_hash$old$,
     $new$where r.support_hash is not distinct from support.path_hash
        and (r.reading->>'origem'<>'pre_requisito' or private.course_declared_support_v1(p_course_id,r.reading))$new$),
    ('private.course_ai_inspection_state_of_hash_v1(uuid,text,text,text)'::regprocedure,
     $old$when private.current_course_ai_inspection_v1(e.ai_inspection,p_hash)$old$,
     $new$when case when private.current_course_ai_inspection_v1(e.ai_inspection,p_hash)
        then private.course_pedagogical_report_grounded_v1(e.ai_inspection->'report',
          private.course_pedagogical_basis_v1(p_course_id,p_target_kind,p_target_id)) else false end$new$),
    ('private.course_learner_pass_snapshot_v1(uuid,uuid,text,text,boolean)'::regprocedure,
     $old$then e.ai_inspection#>>'{report,outcome}' end$old$,
     $new$then case when private.course_pedagogical_report_grounded_v1(e.ai_inspection->'report',
            private.course_pedagogical_basis_v1(p_course_id,t.kind,t.tid))
            then e.ai_inspection#>>'{report,outcome}' end end$new$)
  ) edits loop
    source:=replace(pg_get_functiondef(target),chr(13)||chr(10),chr(10));
    if strpos(source,before_text)=0 then raise exception 'Definição inesperada de %',target; end if;
    execute replace(source,before_text,after_text);
  end loop;
end $claims$;

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261220120000');
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;

commit;
