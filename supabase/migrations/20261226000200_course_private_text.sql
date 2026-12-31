-- Originais TXT privados vinculados a uma Fonte da bibliografia comum.
-- A persistência é mínima: conteúdo UTF-8 exato, hash SHA-256 e tamanho.
-- Nomes pessoais de arquivos não são recebidos nem armazenados.
begin;

set local lock_timeout = '5s';
set local statement_timeout = '1min';

do $course_private_text_preflight$
declare
  v_manifest jsonb;
begin
  if to_regclass('public.courses') is null
     or to_regclass('private.course_sources') is null
     or to_regclass('auth.users') is null
     or to_regprocedure('private.require_service_role()') is null
     or to_regprocedure('private.require_course_access_v1(uuid,uuid,boolean)') is null
     or to_regprocedure('public.get_aralearn_runtime_manifest()') is null then
    raise exception 'Dependências da persistência de textos privados de Fonte ausentes.'
      using errcode = '55000';
  end if;
  v_manifest := public.get_aralearn_runtime_manifest();
  if v_manifest->>'contractVersion' is distinct from '1'
     or coalesce(v_manifest->>'schemaRevision','') < '20261224000100' then
    raise exception 'Manifesto anterior à persistência de textos privados é incompatível.'
      using errcode = '55000';
  end if;
  if to_regclass('private.course_source_private_texts') is not null
     or to_regprocedure('private.course_source_private_text_utf8_v1(text)') is not null
     or to_regprocedure('private.course_source_private_texts_on_retire_v1()') is not null
     or to_regprocedure(
       'public.put_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,text)'
     ) is not null
     or to_regprocedure(
       'public.list_course_source_private_texts_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,integer)'
     ) is not null
     or to_regprocedure(
       'public.get_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text)'
     ) is not null then
    raise exception 'A persistência de textos privados de Fonte já existe parcialmente.'
      using errcode = '55000';
  end if;
end;
$course_private_text_preflight$;

create function private.course_source_private_text_utf8_v1(p_content text)
returns bytea
language sql
immutable
strict
parallel safe
set search_path = pg_catalog
as $function$
  select convert_to(p_content,'UTF8')
$function$;

revoke all on function private.course_source_private_text_utf8_v1(text)
from public,anon,authenticated,service_role;

create table private.course_source_private_texts (
  course_id uuid not null references public.courses(id) on delete cascade,
  source_id text not null,
  content_hash text not null,
  byte_size integer not null,
  content text not null,
  created_at timestamptz not null default now(),
  primary key(course_id,source_id,content_hash),
  constraint course_source_private_texts_source_fk_v1
    foreign key(course_id,source_id)
    references private.course_sources(course_id,source_id)
    on update cascade on delete cascade,
  constraint course_source_private_texts_value_v1 check(
    char_length(source_id) between 1 and 240
    and source_id = btrim(source_id)
    and source_id !~ '[[:cntrl:]]'
    and content_hash ~ '^[a-f0-9]{64}$'
    and byte_size between 1 and 262144
    and byte_size = octet_length(
      private.course_source_private_text_utf8_v1(content)
    )
    and content_hash = encode(
      sha256(private.course_source_private_text_utf8_v1(content)),'hex'
    )
  )
);

comment on table private.course_source_private_texts is
  'Originais TXT privados por Fonte; hash SHA-256 identifica o conteúdo UTF-8 original. Não armazena nomes de arquivos.';

revoke all on table private.course_source_private_texts
from public,anon,authenticated,service_role;

alter table private.course_source_private_texts enable row level security;
alter table private.course_source_private_texts force row level security;

create policy course_source_private_texts_owner_select_v1
on private.course_source_private_texts
for select to authenticated
using(exists(
  select 1
  from public.courses course
  where course.id = course_source_private_texts.course_id
    and course.owner_id = (select auth.uid())
));

create function private.course_source_private_texts_on_retire_v1()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog,private
as $function$
begin
  if new.status = 'retired' then
    delete from private.course_source_private_texts text_row
    where text_row.course_id = old.course_id
      and text_row.source_id = old.source_id;
  end if;
  return new;
end;
$function$;

revoke all on function private.course_source_private_texts_on_retire_v1()
from public,anon,authenticated,service_role;

create trigger course_source_private_texts_on_retire_v1
after update of status on private.course_sources
for each row
when (new.status = 'retired' and old.status is distinct from new.status)
execute function private.course_source_private_texts_on_retire_v1();

create function public.put_course_source_private_text_for_actor_v1(
  p_actor_id uuid,
  p_course_id uuid,
  p_expected_course_revision bigint,
  p_source_id text,
  p_expected_source_revision bigint,
  p_content text,
  p_content_hash text,
  p_channel text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog,public,private,auth
as $function$
declare
  v_course public.courses%rowtype;
  v_source private.course_sources%rowtype;
  v_existing private.course_source_private_texts%rowtype;
  v_content_bytes bytea;
  v_byte_size integer;
  v_hash text;
  v_course_bytes bigint;
  v_source_bytes bigint;
  v_course_count integer;
  v_source_count integer;
  v_created_at timestamptz;
  v_course_revision bigint;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if p_channel is distinct from 'application' then
    raise exception 'A persistência de textos privados exige a sessão application.'
      using errcode = '42501';
  end if;
  if p_expected_course_revision is null or p_expected_course_revision < 1
     or p_expected_source_revision is null or p_expected_source_revision < 1
     or p_source_id is null
     or char_length(p_source_id) not between 1 and 240
     or p_source_id <> btrim(p_source_id)
     or p_source_id ~ '[[:cntrl:]]'
     or p_content is null
     or p_content_hash is null
     or p_content_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Texto privado de Fonte inválido.' using errcode = '22023';
  end if;

  v_content_bytes := private.course_source_private_text_utf8_v1(p_content);
  v_byte_size := octet_length(v_content_bytes);
  if v_byte_size not between 1 and 262144 then
    raise exception 'O texto privado deve possuir entre 1 byte e 256 KiB.'
      using errcode = '22023';
  end if;
  v_hash := encode(sha256(v_content_bytes),'hex');
  if p_content_hash <> v_hash then
    raise exception 'O hash SHA-256 não corresponde ao conteúdo UTF-8 informado.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'course-row:' || p_course_id::text,0
  ));
  select * into v_course
  from public.courses course
  where course.id = p_course_id
  for update;
  if not found or v_course.owner_id <> p_actor_id then
    raise exception 'Curso inexistente ou inacessível.' using errcode = 'PT404';
  end if;

  select * into v_source
  from private.course_sources source
  where source.course_id = p_course_id
    and source.source_id = p_source_id;
  if not found then
    raise exception 'Fonte inexistente.' using errcode = 'PT404';
  end if;
  if v_source.status <> 'active' then
    raise exception 'A Fonte precisa estar ativa.' using errcode = '23514';
  end if;

  select * into v_existing
  from private.course_source_private_texts text_row
  where text_row.course_id = p_course_id
    and text_row.source_id = p_source_id
    and text_row.content_hash = p_content_hash;
  if found then
    if v_existing.content is distinct from p_content
       or v_existing.byte_size <> v_byte_size then
      raise exception 'O texto armazenado divergiu do hash informado.'
        using errcode = '55000';
    end if;
    return jsonb_build_object(
      'contract','aralearn.course-source-private-text.v1',
      'courseId',p_course_id,'courseRevision',v_course.revision,
      'sourceId',p_source_id,'sourceRevision',v_source.revision,
      'contentHash',v_existing.content_hash,
      'byteSize',v_existing.byte_size,
      'createdAt',v_existing.created_at,
      'changed',false,'idempotent',true
    );
  end if;

  if v_course.revision <> p_expected_course_revision then
    raise exception 'O Curso mudou; releia antes de salvar o texto privado.'
      using errcode = 'PT409';
  end if;
  if v_source.revision <> p_expected_source_revision then
    raise exception 'A Fonte mudou; releia antes de salvar o texto privado.'
      using errcode = 'PT409';
  end if;

  select
    coalesce(sum(text_row.byte_size),0)::bigint,
    count(*)::integer,
    coalesce(sum(text_row.byte_size) filter(
      where text_row.source_id = p_source_id
    ),0)::bigint,
    count(*) filter(where text_row.source_id = p_source_id)::integer
  into v_course_bytes,v_course_count,v_source_bytes,v_source_count
  from private.course_source_private_texts text_row
  where text_row.course_id = p_course_id;

  if v_source_count >= 128 then
    raise exception 'Uma Fonte aceita no máximo 128 textos privados.'
      using errcode = '23514';
  end if;
  if v_source_bytes + v_byte_size > 8388608 then
    raise exception 'A cota de 8 MiB de textos privados por Fonte seria excedida.'
      using errcode = '23514';
  end if;
  if v_course_count >= 1024 then
    raise exception 'Um Curso aceita no máximo 1024 textos privados.'
      using errcode = '23514';
  end if;
  if v_course_bytes + v_byte_size > 67108864 then
    raise exception 'A cota de 64 MiB de textos privados do Curso seria excedida.'
      using errcode = '23514';
  end if;

  insert into private.course_source_private_texts(
    course_id,source_id,content_hash,byte_size,content
  ) values(
    p_course_id,p_source_id,p_content_hash,v_byte_size,p_content
  ) returning created_at into v_created_at;

  update public.courses course
  set revision = course.revision + 1,updated_at = now()
  where course.id = p_course_id
  returning course.revision into v_course_revision;

  return jsonb_build_object(
    'contract','aralearn.course-source-private-text.v1',
    'courseId',p_course_id,'courseRevision',v_course_revision,
    'sourceId',p_source_id,'sourceRevision',v_source.revision,
    'contentHash',p_content_hash,'byteSize',v_byte_size,
    'createdAt',v_created_at,
    'changed',true,'idempotent',false
  );
end;
$function$;

create function public.list_course_source_private_texts_for_actor_v1(
  p_actor_id uuid,
  p_course_id uuid,
  p_expected_course_revision bigint,
  p_source_id text,
  p_expected_source_revision bigint,
  p_channel text,
  p_after_content_hash text default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog,public,private,auth
as $function$
declare
  v_course_revision bigint;
  v_course_owner uuid;
  v_source_revision bigint;
  v_source_status text;
  v_items jsonb;
  v_has_more boolean;
  v_last_hash text;
  v_course_bytes bigint;
  v_course_count integer;
  v_source_bytes bigint;
  v_source_count integer;
  v_result jsonb;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if p_channel is distinct from 'application' then
    raise exception 'A leitura de textos privados exige a sessão application.'
      using errcode = '42501';
  end if;
  if p_expected_course_revision is null or p_expected_course_revision < 1
     or p_expected_source_revision is null or p_expected_source_revision < 1
     or p_source_id is null
     or char_length(p_source_id) not between 1 and 240
     or p_source_id <> btrim(p_source_id)
     or p_source_id ~ '[[:cntrl:]]'
     or p_after_content_hash is not null
        and p_after_content_hash !~ '^[a-f0-9]{64}$'
     or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Consulta paginada de textos privados inválida.'
      using errcode = '22023';
  end if;

  select course.revision,course.owner_id
  into v_course_revision,v_course_owner
  from public.courses course
  where course.id = p_course_id;
  if not found or v_course_owner <> p_actor_id then
    raise exception 'Curso inexistente ou inacessível.' using errcode = 'PT404';
  end if;

  select source.revision,source.status
  into v_source_revision,v_source_status
  from private.course_sources source
  where source.course_id = p_course_id
    and source.source_id = p_source_id;
  if not found then
    raise exception 'Fonte inexistente.' using errcode = 'PT404';
  end if;
  if v_source_status <> 'active' then
    raise exception 'A Fonte precisa estar ativa.' using errcode = '23514';
  end if;
  if v_course_revision <> p_expected_course_revision then
    raise exception 'O Curso mudou; releia os textos privados.'
      using errcode = 'PT409';
  end if;
  if v_source_revision <> p_expected_source_revision then
    raise exception 'A Fonte mudou; releia os textos privados.'
      using errcode = 'PT409';
  end if;

  with page as (
    select text_row.content_hash,text_row.byte_size,text_row.created_at
    from private.course_source_private_texts text_row
    where text_row.course_id = p_course_id
      and text_row.source_id = p_source_id
      and (
        p_after_content_hash is null
        or text_row.content_hash > p_after_content_hash
      )
    order by text_row.content_hash
    limit p_limit + 1
  ), ranked as (
    select
      page.content_hash,page.byte_size,page.created_at,
      row_number() over(order by page.content_hash) as ordinal
    from page
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'contentHash',ranked.content_hash,
      'byteSize',ranked.byte_size,
      'createdAt',ranked.created_at
    ) order by ranked.content_hash) filter(
      where ranked.ordinal <= p_limit
    ),'[]'::jsonb),
    coalesce(bool_or(ranked.ordinal > p_limit),false),
    max(ranked.content_hash) filter(where ranked.ordinal <= p_limit)
  into v_items,v_has_more,v_last_hash
  from ranked;

  select
    coalesce(sum(text_row.byte_size),0)::bigint,
    count(*)::integer,
    coalesce(sum(text_row.byte_size) filter(
      where text_row.source_id = p_source_id
    ),0)::bigint,
    count(*) filter(where text_row.source_id = p_source_id)::integer
  into v_course_bytes,v_course_count,v_source_bytes,v_source_count
  from private.course_source_private_texts text_row
  where text_row.course_id = p_course_id;

  v_result := jsonb_build_object(
    'contract','aralearn.course-source-private-texts.v1',
    'courseId',p_course_id,'courseRevision',v_course_revision,
    'sourceId',p_source_id,'sourceRevision',v_source_revision,
    'items',v_items,
    'nextCursor',case when v_has_more then v_last_hash else null end,
    'quota',jsonb_build_object(
      'courseUsedBytes',v_course_bytes,
      'courseMaxBytes',67108864,
      'courseTextCount',v_course_count,
      'courseMaxTexts',1024,
      'sourceUsedBytes',v_source_bytes,
      'sourceMaxBytes',8388608,
      'sourceTextCount',v_source_count,
      'sourceMaxTexts',128,
      'maxTextBytes',262144
    )
  );
  if octet_length(v_result::text) > 262144 then
    raise exception 'Leitura de metadados de textos privados excede 256 KiB.'
      using errcode = '54000';
  end if;
  return v_result;
end;
$function$;

create function public.get_course_source_private_text_for_actor_v1(
  p_actor_id uuid,
  p_course_id uuid,
  p_expected_course_revision bigint,
  p_source_id text,
  p_expected_source_revision bigint,
  p_content_hash text,
  p_channel text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog,public,private,auth
as $function$
declare
  v_course_revision bigint;
  v_course_owner uuid;
  v_source_revision bigint;
  v_source_status text;
  v_text private.course_source_private_texts%rowtype;
  v_result jsonb;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if p_channel is distinct from 'application' then
    raise exception 'A leitura de texto privado exige a sessão application.'
      using errcode = '42501';
  end if;
  if p_expected_course_revision is null or p_expected_course_revision < 1
     or p_expected_source_revision is null or p_expected_source_revision < 1
     or p_source_id is null
     or char_length(p_source_id) not between 1 and 240
     or p_source_id <> btrim(p_source_id)
     or p_source_id ~ '[[:cntrl:]]'
     or p_content_hash is null
     or p_content_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Leitura de texto privado inválida.' using errcode = '22023';
  end if;

  select course.revision,course.owner_id
  into v_course_revision,v_course_owner
  from public.courses course
  where course.id = p_course_id;
  if not found or v_course_owner <> p_actor_id then
    raise exception 'Curso inexistente ou inacessível.' using errcode = 'PT404';
  end if;

  select source.revision,source.status
  into v_source_revision,v_source_status
  from private.course_sources source
  where source.course_id = p_course_id
    and source.source_id = p_source_id;
  if not found then
    raise exception 'Fonte inexistente.' using errcode = 'PT404';
  end if;
  if v_source_status <> 'active' then
    raise exception 'A Fonte precisa estar ativa.' using errcode = '23514';
  end if;
  if v_course_revision <> p_expected_course_revision then
    raise exception 'O Curso mudou; releia o texto privado.'
      using errcode = 'PT409';
  end if;
  if v_source_revision <> p_expected_source_revision then
    raise exception 'A Fonte mudou; releia o texto privado.'
      using errcode = 'PT409';
  end if;

  select * into v_text
  from private.course_source_private_texts text_row
  where text_row.course_id = p_course_id
    and text_row.source_id = p_source_id
    and text_row.content_hash = p_content_hash;
  if not found then
    raise exception 'Texto privado inexistente.' using errcode = 'PT404';
  end if;
  if v_text.content_hash <> encode(sha256(
       private.course_source_private_text_utf8_v1(v_text.content)
     ),'hex')
     or v_text.byte_size <> octet_length(
       private.course_source_private_text_utf8_v1(v_text.content)
     ) then
    raise exception 'O texto privado armazenado perdeu integridade.'
      using errcode = '55000';
  end if;

  v_result := jsonb_build_object(
    'contract','aralearn.course-source-private-text-content.v1',
    'courseId',p_course_id,'courseRevision',v_course_revision,
    'sourceId',p_source_id,'sourceRevision',v_source_revision,
    'contentHash',v_text.content_hash,
    'byteSize',v_text.byte_size,
    'createdAt',v_text.created_at,
    'content',v_text.content
  );
  if octet_length(v_result::text) > 2097152 then
    raise exception 'Resposta de conteúdo privado excede 2 MiB.'
      using errcode = '54000';
  end if;
  return v_result;
end;
$function$;

comment on function public.put_course_source_private_text_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text,text
) is 'Persiste original TXT privado do proprietário na sessão application, com revisão de Curso e Fonte, integridade SHA-256 e idempotência por conteúdo.';

comment on function public.list_course_source_private_texts_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text,integer
) is 'Lista metadados paginados de textos privados da Fonte, sem conteúdo, com quota explícita.';

comment on function public.get_course_source_private_text_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text
) is 'Lê o original TXT privado pelo hash SHA-256, limitado a 256 KiB para caber em resposta de 2 MiB.';

revoke all on function public.put_course_source_private_text_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text,text
), public.list_course_source_private_texts_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text,integer
), public.get_course_source_private_text_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text
) from public,anon,authenticated,service_role;

grant execute on function public.put_course_source_private_text_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text,text
), public.list_course_source_private_texts_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text,integer
), public.get_course_source_private_text_for_actor_v1(
  uuid,uuid,bigint,text,bigint,text,text
) to service_role;

do $course_private_text_manifest$
declare
  v_manifest jsonb := public.get_aralearn_runtime_manifest();
  v_features jsonb;
begin
  select coalesce(jsonb_agg(value order by value collate "C"),'[]'::jsonb)
  into v_features
  from jsonb_array_elements_text(
    coalesce(v_manifest->'features','[]'::jsonb)
      || '["course-source-private-texts-v1"]'::jsonb
  ) item(value)
  where value <> 'course-source-private-texts-v1'
     or not exists(
       select 1
       from jsonb_array_elements_text(
         coalesce(v_manifest->'features','[]'::jsonb)
       ) prior(value)
       where prior.value = 'course-source-private-texts-v1'
     );
  v_manifest := v_manifest || jsonb_build_object(
    'schemaRevision','20261226000200',
    'features',v_features
  );
  execute format(
    'create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select ' || quote_literal(v_manifest::text) || '::jsonb'
  );
end;
$course_private_text_manifest$;

-- pg_policies omits a visible schema in its SQL rendering. Require the
-- qualified auth.uid() regardless of the restoring role's search path.
set local search_path = pg_catalog;

do $course_private_text_postflight$
declare
  v_relation record;
  v_manifest jsonb := public.get_aralearn_runtime_manifest();
begin
  select relation.relrowsecurity,relation.relforcerowsecurity
  into v_relation
  from pg_class relation
  where relation.oid = 'private.course_source_private_texts'::regclass;
  if not coalesce(v_relation.relrowsecurity,false)
     or not coalesce(v_relation.relforcerowsecurity,false)
     or v_manifest->>'schemaRevision' <> '20261226000200'
     or not (coalesce(v_manifest->'features','[]'::jsonb)
       ? 'course-source-private-texts-v1')
     or not exists(
       select 1 from pg_trigger trigger_value
       where trigger_value.tgrelid = 'private.course_sources'::regclass
         and trigger_value.tgname = 'course_source_private_texts_on_retire_v1'
         and not trigger_value.tgisinternal
     )
     or exists(
       select 1 from pg_policies policy_value
       where policy_value.schemaname = 'private'
         and policy_value.tablename = 'course_source_private_texts'
         and not (
           policy_value.policyname = 'course_source_private_texts_owner_select_v1'
           and policy_value.cmd = 'SELECT'
           and policy_value.roles = array['authenticated']::name[]
           and strpos(policy_value.qual,'owner_id') > 0
           and strpos(policy_value.qual,'auth.uid()') > 0
         )
     )
     or not exists(
       select 1 from pg_policies policy_value
       where policy_value.schemaname = 'private'
         and policy_value.tablename = 'course_source_private_texts'
         and policy_value.policyname = 'course_source_private_texts_owner_select_v1'
         and policy_value.cmd = 'SELECT'
         and policy_value.roles = array['authenticated']::name[]
     )
     or has_table_privilege(
       'authenticated','private.course_source_private_texts','SELECT'
     )
     or has_table_privilege(
       'anon','private.course_source_private_texts','SELECT'
     )
     or has_table_privilege(
       'service_role','private.course_source_private_texts','SELECT'
     )
     or not has_function_privilege(
       'service_role',
       'public.put_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,text)',
       'EXECUTE'
     )
     or not has_function_privilege(
       'service_role',
       'public.list_course_source_private_texts_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,integer)',
       'EXECUTE'
     )
     or not has_function_privilege(
       'service_role',
       'public.get_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'public.put_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'anon',
       'public.list_course_source_private_texts_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,integer)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'public.get_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'service_role',
       'private.course_source_private_text_utf8_v1(text)','EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'private.course_source_private_texts_on_retire_v1()','EXECUTE'
     ) then
    raise exception 'A persistência de textos privados de Fonte ficou incompleta.'
      using errcode = '55000';
  end if;
end;
$course_private_text_postflight$;

notify pgrst,'reload schema';
commit;
