-- A autoria externa usa exclusivamente a sessão OAuth do MCP.
-- Não altere o histórico do curso nem a geração que bloqueia reenvios.
begin;

-- Mantenha os donos, as ACLs e as demais condições das rotinas atuais.
do $cut$
declare
  target regprocedure;
  definition text;
  before_text text;
  after_text text;
begin
  for target,before_text,after_text in select * from (values
    ('private.course_creation_generation_v1(uuid,uuid,uuid,boolean)'::regprocedure,
     $old$    or exists (select 1 from private.authoring_action_oauth_tokens t
      where t.grant_id = p_session_id and t.user_id = p_actor_id
        and t.authorized_at > fence.opened_at and t.token_kind = 'access'
        and t.revoked_at is null and t.expires_at > clock_timestamp())
$old$,''),
    ('private.inventory_current_data_orphans_v1(integer)'::regprocedure,
     $old$,'legacyOAuth',jsonb_build_object(
      'expiredAuthorizations',(select count(*) from private.authoring_action_oauth_authorizations where expires_at<=statement_timestamp()),
      'expiredOrRevokedTokens',(select count(*) from private.authoring_action_oauth_tokens where expires_at<=statement_timestamp() or revoked_at is not null))$old$,''),
    ('private.apply_course_design_settings_core_v3(uuid,uuid,bigint,jsonb,text,text,text)'::regprocedure,
      $old$('application','mcp','actions')$old$,$new$('application','mcp')$new$),
    ('public.apply_course_design_command_for_actor_v3(uuid,uuid,bigint,jsonb,text,text,text)'::regprocedure,
      $old$('application','mcp','actions')$old$,$new$('application','mcp')$new$),
    ('public.apply_course_design_command_batch_for_actor_v3(uuid,uuid,bigint,jsonb,text,text,text)'::regprocedure,
      $old$('application','mcp','actions')$old$,$new$('application','mcp')$new$)
  ) replacements loop
    definition:=replace(pg_get_functiondef(target),chr(13)||chr(10),chr(10));
    if strpos(definition,before_text)=0 then
      raise exception 'Definição inesperada de %',target;
    end if;
    execute replace(definition,before_text,after_text);
  end loop;
end $cut$;

drop function public.approve_authoring_action_oauth_authorization_v4(uuid,uuid,text);
drop function public.deny_authoring_action_oauth_authorization_v4(uuid,uuid);
drop function public.exchange_authoring_action_oauth_code_v4(uuid,text,text,text,text,text,uuid);
drop function public.exchange_authoring_action_oauth_refresh_v4(uuid,text,text,text,text);
drop function public.resolve_authoring_action_oauth_principal_v4(text);
drop function public.get_authoring_action_oauth_authorization_v4(uuid,uuid);
drop function public.create_authoring_action_oauth_authorization_v4(uuid,text,text,text);
drop function public.link_authoring_action_oauth_client_v4(uuid,uuid,text);
drop function public.create_authoring_action_oauth_client_setup_v4(uuid,text,text);

-- Somente credenciais, cadastros e concessões exclusivos do canal retirado.
-- Sem CASCADE, para que uma dependência inesperada interrompa toda a migração.
drop table private.authoring_action_oauth_tokens;
drop table private.authoring_action_oauth_authorizations;
drop table private.authoring_action_oauth_clients;

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object(
    'schemaRevision','20261220120100','features',(manifest->'features')-'gpt-actions-openapi-v1');
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;

commit;
