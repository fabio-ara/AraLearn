begin;

-- O conteúdo mudou e a aplicação perdeu a validade. Ainda se sabe quais
-- requisitos a prática atendia. Eles só orientam a preservação até a reaplicação.
alter table private.course_entities add column pending_practice_requirement_ids text[];

create function private.preserve_practice_requirements() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.design_application is not null then
    new.pending_practice_requirement_ids := null;
  elsif old.design_application is not null then
    select array_agg(distinct practice->>'evidenceRequirementId')
      into new.pending_practice_requirement_ids
      from jsonb_array_elements(old.design_application->'practiceApplications') practice
      where practice->>'evidenceRequirementId' is not null;
  end if;
  return new;
end;
$$;

revoke all on function private.preserve_practice_requirements() from public, anon, authenticated;

create trigger preserve_practice_requirements
before update of design_application on private.course_entities
for each row when (old.entity_type = 'study_unit' and old.design_application is distinct from new.design_application)
execute function private.preserve_practice_requirements();

-- A inspeção já devolve a aplicação e a unidade na mesma revisão.
do $migration$
declare
  reader regprocedure := 'private.list_course_study_units_for_actor_v1(uuid,uuid,bigint,text,text,text,text,text,integer,integer,text)'::regprocedure;
  definition text := pg_get_functiondef(reader);
  fragment text := $old$'designApplication', inspected.design_application,$old$;
begin
  if cardinality(string_to_array(definition, fragment)) is distinct from 2 then
    raise exception 'Leitura de aplicações incompatível';
  end if;
  execute replace(definition, fragment, fragment || $add$
        'pendingPracticeRequirementIds', inspected.pending_practice_requirement_ids,$add$);
end;
$migration$;

-- A rotina de cópia já criou um mapa de IDs para o plano de destino.
-- Reutilize-o também para vínculos pendentes, sem restaurar a aplicação.
do $copy$
declare
  writer regprocedure := 'public.copy_course_for_actor_v1(uuid,uuid,bigint,text,boolean,text,timestamptz,uuid,uuid)'::regprocedure;
  definition text := pg_get_functiondef(writer);
  columns_fragment text := 'design_snapshot,design_application,created_origin,last_revision_origin)';
  values_fragment text := 'private.remap_copied_design_v1(design_application,v_items,true),';
begin
  if cardinality(string_to_array(definition, columns_fragment)) is distinct from 2
     or cardinality(string_to_array(definition, values_fragment)) is distinct from 2 then
    raise exception 'Projeção da cópia de curso incompatível';
  end if;
  definition := replace(definition, columns_fragment,
    'design_snapshot,design_application,pending_practice_requirement_ids,created_origin,last_revision_origin)');
  execute replace(definition, values_fragment, values_fragment || $pending$
      (select array_agg(v_items->>ref order by ord)
       from unnest(pending_practice_requirement_ids) with ordinality as pending(ref,ord)
       where v_items ? ref),$pending$);
end;
$copy$;

do $manifest$
declare manifest jsonb := public.get_aralearn_runtime_manifest() ||
  jsonb_build_object('schemaRevision','20261224000100');
begin
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
