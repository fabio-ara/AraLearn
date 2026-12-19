begin;
-- O corte não concede autorização para descartar dados de outras contas.
-- Antes de remover o esquema, exija que as duas tabelas estejam vazias.
lock table private.authoring_profiles, private.authoring_process_preferences in access exclusive mode;
do $guard$
begin
  if exists(select 1 from private.authoring_profiles)
     or exists(select 1 from private.authoring_process_preferences) then
    raise exception 'Há preferências de autoria de contas existentes. Resolva sua destinação antes da implantação.';
  end if;
end $guard$;

drop function public.apply_course_authoring_profile_for_actor_v1(uuid,uuid,bigint,uuid,bigint,jsonb,text,text,text);
drop function public.preview_course_authoring_profile_for_actor_v1(uuid,uuid,bigint,uuid,bigint);
drop function public.delete_authoring_profile_for_actor_v1(uuid,uuid,bigint,text,text);
drop function public.list_authoring_profiles_for_actor_v1(uuid);
drop function public.save_authoring_profile_for_actor_v1(uuid,uuid,bigint,text,jsonb,text,text);
drop function public.get_authoring_process_preferences_for_actor_v1(uuid);
drop function public.save_authoring_process_preferences_for_actor_v1(uuid,bigint,jsonb,text);
drop function private.mutate_authoring_profile_v1(uuid,uuid,bigint,text,jsonb,text,text,boolean);
drop function private.authoring_profile_payload_v1(private.authoring_profiles);
drop table private.authoring_process_preferences;
drop table private.authoring_profiles;
drop function private.default_authoring_process_preferences_v1();
drop function private.normalize_authoring_process_preferences_v1(jsonb);
drop function private.normalize_authoring_profile_preferences_v1(jsonb);

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261219000200',
    'features', (select jsonb_agg(value order by value collate "C")
      from jsonb_array_elements_text(((manifest->'features') - 'authoring-preference-profiles-v1'
        - 'course-study-destinations-v1') || '["course-study-destinations-v1"]'::jsonb) item(value)));
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
