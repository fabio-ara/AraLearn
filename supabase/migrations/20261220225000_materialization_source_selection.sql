begin;
set local lock_timeout = '5s';

-- Encaminha a seleção completa pelo mesmo escritor transacional das correções.
-- Um lote sem o sinal conserva os vínculos omitidos, inclusive durante o upgrade.
do $migration$
declare
  definition text := pg_get_functiondef(
    'private.materialize_course_authoring_part_core_v1(uuid,uuid,uuid,bigint,bigint,jsonb,text,text)'::regprocedure);
  shape text := $old$- 'designApplication' - 'sourceLinks' <> '{}'::jsonb$old$;
  application text := $old$'sourceLinks',v_unit.value->'sourceLinks'$old$;
begin
  if position(shape in definition) = 0 or position(application in definition) = 0 then
    raise exception 'A materialização de unidades divergiu do contrato de fontes.';
  end if;
  definition := replace(definition, shape,
    $new$- 'designApplication' - 'sourceLinks' - 'replaceExisting' <> '{}'::jsonb
       or (v_unit.value ? 'replaceExisting' and jsonb_typeof(v_unit.value->'replaceExisting') <> 'boolean')$new$);
  execute replace(definition, application, application ||
    $new$,
        'replaceExisting',coalesce(v_unit.value->'replaceExisting','false'::jsonb)$new$);
end $migration$;

do $manifest$
declare manifest jsonb := public.get_aralearn_runtime_manifest() ||
  jsonb_build_object('schemaRevision','20261220225000');
begin
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
