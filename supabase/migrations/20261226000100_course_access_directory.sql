-- Diretório paginado de contas elegíveis para o proprietário de um Curso privado.
-- Exige credencial administrativa do servidor e proprietário autenticado; estudantes,
-- visitantes e Cursos públicos não alcançam a listagem. Cada página reutiliza a cota
-- de buscas de pessoas e devolve somente UUID e identificador público efetivo.
begin;

set local lock_timeout = '5s';

create function public.list_course_access_people_for_actor_v1(
  p_actor_id uuid,
  p_course_id uuid,
  p_query text default '',
  p_cursor text default null,
  p_limit integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $function$
declare
  v_owner_id uuid;
  v_visibility text;
  v_query text := '';
  v_like text;
  v_cursor jsonb;
  v_after_username text;
  v_after_user_id uuid;
  v_people jsonb;
  v_has_more boolean;
  v_last_username text;
  v_last_user_id uuid;
  v_next_cursor text;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id, p_actor_id, true);
  select course.owner_id, course.visibility
    into strict v_owner_id, v_visibility
    from public.courses course
    where course.id = p_course_id;
  if v_visibility <> 'private' then
    raise exception 'Diretório de pessoas disponível somente em Curso privado.'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 10 then
    raise exception 'Limite de pessoas inválido.' using errcode = '22023';
  end if;
  if p_query is not null and btrim(p_query) <> '' then
    v_query := private.normalize_person_handle_v1(p_query, 2);
  end if;

  if p_cursor is not null then
    if char_length(p_cursor) not between 8 and 1024
       or p_cursor !~ '^[A-Za-z0-9_-]+={0,2}$' then
      raise exception 'Cursor de pessoas inválido.' using errcode = '22023';
    end if;
    begin
      v_cursor := convert_from(
        decode(translate(p_cursor, '-_', '+/'), 'base64'), 'UTF8'
      )::jsonb;
    exception when others then
      raise exception 'Cursor de pessoas inválido.' using errcode = '22023';
    end;
    if jsonb_typeof(v_cursor) <> 'object'
       or (v_cursor - 'version' - 'courseId' - 'query' - 'username' - 'userId')
          <> '{}'::jsonb
       or not (v_cursor ?& array['version', 'courseId', 'query', 'username', 'userId'])
       or v_cursor->'version' is distinct from '1'::jsonb
       or jsonb_typeof(v_cursor->'courseId') <> 'string'
       or jsonb_typeof(v_cursor->'query') <> 'string'
       or jsonb_typeof(v_cursor->'username') <> 'string'
       or jsonb_typeof(v_cursor->'userId') <> 'string'
       or (v_cursor->>'username') collate "C" !~
          '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'
       or (v_cursor->>'userId') !~
          '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'Cursor de pessoas inválido.' using errcode = '22023';
    end if;
    if v_cursor->>'courseId' <> p_course_id::text
       or v_cursor->>'query' <> v_query then
      raise exception 'Cursor de pessoas pertence a outro Curso ou filtro.'
        using errcode = '22023';
    end if;
    v_after_username := v_cursor->>'username';
    v_after_user_id := (v_cursor->>'userId')::uuid;
  end if;

  if not private.consume_course_people_rate_v1(p_actor_id, true) then
    return jsonb_build_object(
      'contract', 'aralearn.course-access-directory.v1',
      'courseId', p_course_id,
      'people', '[]'::jsonb,
      'nextCursor', null,
      'rateLimited', true
    );
  end if;

  v_like := replace(replace(v_query, '_', '\_'), '%', '\%') || '%';
  with eligible as materialized (
    select profile.user_id, profile.handle
    from public.person_profiles profile
    join auth.users account_value on account_value.id = profile.user_id
    where profile.user_id <> v_owner_id
      and profile.handle is not null
      and profile.handle collate "C" ~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'
      and account_value.deleted_at is null
      and not coalesce(account_value.is_anonymous, false)
      and (account_value.banned_until is null
        or account_value.banned_until <= statement_timestamp())
      and (
        v_query = ''
        or profile.handle collate "C" like v_like escape '\'
      )
  ), page as materialized (
    select profile.user_id, profile.handle,
      row_number() over (
        order by profile.handle collate "C", profile.user_id
      ) as ordinal
    from eligible profile
    where v_after_user_id is null
       or (profile.handle collate "C") > (v_after_username collate "C")
       or (
         (profile.handle collate "C") = (v_after_username collate "C")
         and profile.user_id > v_after_user_id
       )
    order by profile.handle collate "C", profile.user_id
    limit p_limit + 1
  )
  select
    (
      select coalesce(
        jsonb_agg(
          jsonb_build_object('userId', shown.user_id, 'username', shown.handle)
          order by shown.ordinal
        ) filter (where shown.ordinal <= p_limit),
        '[]'::jsonb
      )
      from page shown
    ),
    (select count(*) > p_limit from page),
    (select shown.handle from page shown where shown.ordinal = p_limit),
    (select shown.user_id from page shown where shown.ordinal = p_limit)
  into v_people, v_has_more, v_last_username, v_last_user_id;

  if v_has_more then
    v_next_cursor := translate(
      replace(replace(
        encode(convert_to(jsonb_build_object(
          'version', 1,
          'courseId', p_course_id,
          'query', v_query,
          'username', v_last_username,
          'userId', v_last_user_id
        )::text, 'UTF8'), 'base64'),
        E'\n', ''),
        E'\r', ''),
      '+/', '-_'
    );
  end if;

  return jsonb_build_object(
    'contract', 'aralearn.course-access-directory.v1',
    'courseId', p_course_id,
    'people', v_people,
    'nextCursor', v_next_cursor
  );
end;
$function$;

revoke all on function public.list_course_access_people_for_actor_v1(uuid, uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.list_course_access_people_for_actor_v1(uuid, uuid, text, text, integer)
  to service_role;

do $manifest$
declare
  manifest jsonb := public.get_aralearn_runtime_manifest() ||
    jsonb_build_object('schemaRevision', '20261226000100');
begin
  execute format(
    'create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select ' || quote_literal(manifest::text) || '::jsonb'
  );
end $manifest$;

commit;
