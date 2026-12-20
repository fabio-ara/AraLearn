begin;

-- Uma linha apenas para uma conta com corte explícito. Nenhum conteúdo de curso.
-- O operador toma o mesmo lock, exclusivo, antes de suspender ou reabrir.
create table private.course_creation_fences (
  actor_id uuid primary key references auth.users(id) on delete cascade,
  generation uuid not null default gen_random_uuid(),
  opened_at timestamptz
);
revoke all on private.course_creation_fences from public, anon, authenticated, service_role;
alter table private.course_creation_fences enable row level security;

-- Uma renovação Actions não inicia uma autorização nova. Preservar o instante
-- original mesmo depois de vencidos e removidos os primeiros tokens do grant.
alter table private.authoring_action_oauth_tokens add column authorized_at timestamptz;
do $actions$
declare
  target regprocedure;
  original text;
  updated text;
  binding text;
begin
  foreach target in array array[
    'public.exchange_authoring_action_oauth_code_v4(uuid,text,text,text,text,text,uuid)'::regprocedure,
    'public.exchange_authoring_action_oauth_refresh_v4(uuid,text,text,text,text)'::regprocedure
  ] loop
    original := pg_get_functiondef(target);
    binding := case when strpos(original, 'v_refresh.scope,') > 0
      then 'v_refresh.authorized_at' else 'v_authorization.created_at' end;
    updated := replace(original, 'user_id, scope, expires_at', 'user_id, scope, authorized_at, expires_at');
    updated := replace(updated, '.scope,' || chr(10) || '      statement_timestamp()',
      '.scope, ' || binding || ',' || chr(10) || '      statement_timestamp()');
    if strpos(updated, 'scope, authorized_at, expires_at') = 0
       or array_length(string_to_array(updated, binding), 1) <> 3 then
      raise exception 'Definição Actions inesperada para %', target;
    end if;
    execute updated;
  end loop;
  original := pg_get_functiondef('public.resolve_authoring_action_oauth_principal_v4(text)'::regprocedure);
  updated := replace(original, '''actorId'', v_access.user_id,',
    '''actorId'', v_access.user_id, ''grantId'', v_access.grant_id,');
  if updated = original then raise exception 'Principal Actions inesperado'; end if;
  execute updated;
end $actions$;

create function private.course_creation_generation_v1(
  p_actor_id uuid, p_session_id uuid, p_creation_generation uuid, p_preparing boolean
) returns uuid language plpgsql volatile
set search_path = pg_catalog, private
as $$
declare
  fence private.course_creation_fences%rowtype;
begin
  -- A consulta VOLATILE após o lock precisa enxergar o commit que liberou a fila.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'O pedido requer uma leitura atual do estado da conta.' using errcode = '40001';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('course-creation:' || p_actor_id::text, 0));
  select * into fence from private.course_creation_fences where actor_id = p_actor_id;
  if found and fence.opened_at is null then
    raise exception 'Criação de cursos suspensa.' using errcode = 'PC409';
  end if;
  if not p_preparing and fence.generation is distinct from p_creation_generation then
    raise exception 'Pedido anterior ao corte.' using errcode = 'PC410';
  end if;
  if fence.opened_at is not null and not (
    exists (select 1 from auth.sessions s where s.id = p_session_id
      and s.user_id = p_actor_id and s.created_at > fence.opened_at
      and (s.not_after is null or s.not_after > clock_timestamp()))
    or exists (select 1 from private.authoring_action_oauth_tokens t
      where t.grant_id = p_session_id and t.user_id = p_actor_id
        and t.authorized_at > fence.opened_at and t.token_kind = 'access'
        and t.revoked_at is null and t.expires_at > clock_timestamp())
  ) then
    raise exception 'Inicie uma nova sessão para criar cursos.' using errcode = 'PC403';
  end if;
  return fence.generation;
end;
$$;
revoke all on function private.course_creation_generation_v1(uuid,uuid,uuid,boolean)
  from public, anon, authenticated, service_role;

create function public.get_course_creation_generation_for_actor_v1(p_actor_id uuid, p_session_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, private
as $$
begin
  perform private.require_service_role();
  if p_actor_id is null then raise exception 'Conta inválida.' using errcode = '22023'; end if;
  return jsonb_build_object('generation',
    private.course_creation_generation_v1(p_actor_id, p_session_id, null, true));
end;
$$;
revoke all on function public.get_course_creation_generation_for_actor_v1(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.get_course_creation_generation_for_actor_v1(uuid,uuid) to service_role;

-- Substituir as duas assinaturas, sem manter um escritor sem proteção. Sem
-- corte, a ausência de geração ainda representa uma intenção válida.
do $writers$
declare
  target regprocedure;
  original text;
  updated text;
  guard constant text := 'perform private.require_service_role();';
begin
  foreach target in array array[
    'public.create_course_for_actor_v1(uuid,text,text,text)'::regprocedure,
    'public.copy_course_for_actor_v1(uuid,uuid,bigint,text,boolean,text,timestamptz)'::regprocedure
  ] loop
    original := pg_get_functiondef(target);
    updated := replace(original, ')' || chr(10) || ' RETURNS jsonb',
      ', p_session_id uuid default null, p_creation_generation uuid default null)' || chr(10) || ' RETURNS jsonb');
    if updated = original or strpos(original, guard) = 0
       or strpos(lower(original), 'insert into public.courses') < strpos(original, guard) then
      raise exception 'Definição do escritor inesperada para %', target;
    end if;
    updated := replace(updated, guard, guard || chr(10) ||
      '  perform private.course_creation_generation_v1(p_actor_id, p_session_id, p_creation_generation, false);');
    execute format('drop function %s', target);
    execute updated;
  end loop;
end $writers$;
revoke all on function public.create_course_for_actor_v1(uuid,text,text,text,uuid,uuid),
  public.copy_course_for_actor_v1(uuid,uuid,bigint,text,boolean,text,timestamptz,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.create_course_for_actor_v1(uuid,text,text,text,uuid,uuid),
  public.copy_course_for_actor_v1(uuid,uuid,bigint,text,boolean,text,timestamptz,uuid,uuid)
  to service_role;

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261219000300',
    'features', (select jsonb_agg(value order by value collate "C")
      from jsonb_array_elements_text((manifest->'features') || '["course-creation-generation-v1"]'::jsonb) item(value)));
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
