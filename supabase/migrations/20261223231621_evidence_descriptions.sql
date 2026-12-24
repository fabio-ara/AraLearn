begin;
set local lock_timeout = '5s';
set local statement_timeout = '1min';

-- Os dois leitores autorais precisam transportar a mesma descrição já gravada.
-- Limitar a substituição à projeção de evidências preserva os outros tipos de item.
do $migration$
declare
  plan_reader regprocedure := 'private.build_course_instructional_plan_for_actor_v2(uuid,uuid,boolean,boolean)'::regprocedure;
  repertoire_reader regprocedure := 'public.get_owned_course_instructional_repertoire_for_actor_v1(uuid,uuid,bigint)'::regprocedure;
  reader regprocedure;
  definition text;
  fragment text;
begin
  foreach reader in array array[plan_reader, repertoire_reader] loop
    definition := replace(pg_get_functiondef(reader), chr(13) || chr(10), chr(10));
    fragment := case when reader = plan_reader then
      $plan$'version',item.version
  ) order by item.position,item.id),'[]'::jsonb)
  into v_evidence_requirements$plan$
    else
      $repertoire$'version',item.version
    ) order by item.position,item.id) filter(where item.item_kind='evidence_requirement')$repertoire$
    end;
    if cardinality(string_to_array(definition, fragment)) is distinct from 2 then
      raise exception 'Projeção de requisitos inesperada em %.', reader;
    end if;
    execute replace(definition, fragment, $field$'description',item.description,$field$ || fragment);
  end loop;
end $migration$;

do $manifest$
declare manifest jsonb := public.get_aralearn_runtime_manifest() ||
  jsonb_build_object('schemaRevision','20261223231621');
begin
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
