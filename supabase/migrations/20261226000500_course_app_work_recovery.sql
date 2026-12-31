begin;

-- Cada tentativa do app mantém uma identidade própria entre execuções. O
-- histórico é mínimo (identidade, revisão-base e estado), sem copiar pedido,
-- conversa ou conteúdo para a tabela de trabalho.
create table private.course_app_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  course_id uuid not null references public.courses(id) on delete cascade,
  operation_hash text not null,
  base_revision bigint,
  expected_operation text,
  receipt_request_id text,
  reuses_receipt boolean not null default false,
  run_id uuid not null,
  status text not null,
  confirmed_revision bigint,
  confirmed_at timestamptz,
  abandoned_at timestamptz,
  abandoned_by uuid,
  abandoned_run_id uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_run_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(actor_id, operation_id),
  constraint course_app_operations_hash_v1 check(operation_hash ~ '^[a-f0-9]{64}$'),
  constraint course_app_operations_base_v1 check(base_revision is null or base_revision >= 1),
  constraint course_app_operations_receipt_id_v1 check(
    receipt_request_id is null
    or receipt_request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
  ),
  constraint course_app_operations_reuse_v1 check(not reuses_receipt or receipt_request_id is not null),
  constraint course_app_operations_expected_v1 check(expected_operation is null or expected_operation in (
    'save_course_curricular_map_v1', 'apply_course_design_command_v3',
    'save_course_authoring_part_v1', 'materialize_course_authoring_part_v2',
    'execute_course_source_bundle', 'commit_course_composition',
    'commit_course_composition_obs', 'record_ai_inspection',
    'record_course_learner_pass'
  )),
  constraint course_app_operations_status_v1 check(
    status in ('started', 'confirmed', 'abandoned', 'cancelled')
    and (status = 'confirmed') = (confirmed_revision is not null)
    and (status = 'abandoned') = (abandoned_at is not null)
    and (status = 'abandoned') = (abandoned_by is not null)
    and (status = 'abandoned') = (abandoned_run_id is not null)
    and (status = 'cancelled') = (cancelled_at is not null)
    and (status = 'cancelled') = (cancelled_by is not null)
    and (status = 'cancelled') = (cancelled_run_id is not null)
  ),
  constraint course_app_operations_confirmed_v1 check(
    confirmed_revision is null
    or base_revision is null
    or confirmed_revision >= base_revision
  )
);
create index course_app_operations_course_idx
  on private.course_app_operations(course_id, created_at);
alter table private.course_app_operations enable row level security;
revoke all on private.course_app_operations from public, anon, authenticated;

-- A composição pode avançar a revisão somente por proveniência ou metadados,
-- com todas as contagens de entidades em zero. O recibo canônico registra o
-- avanço em coluna privada, fora do JSON lido pelos clientes existentes.
-- Recibos anteriores permanecem com NULL e seguem a validação anterior.
alter table private.course_change_receipts
  add column if not exists composition_revision_advanced boolean;

do $composition_receipt$
declare
  definition text;
  previous text;
  before_text text := E'  update private.course_change_receipts receipt\n  set request_hash = v_hash,result = v_result';
  after_text text := E'  update private.course_change_receipts receipt\n  set request_hash = v_hash,result = v_result,\n    composition_revision_advanced = (v_result->>''revision'')::bigint > p_expected_revision';
begin
  if to_regprocedure(
    'public.commit_course_composition_for_actor_v1(uuid,uuid,bigint,jsonb,jsonb,jsonb,text,jsonb)'
  ) is null then
    raise exception 'Composição canônica ausente para registrar o avanço da revisão.' using errcode = '55000';
  end if;
  select replace(pg_get_functiondef(
    'public.commit_course_composition_for_actor_v1(uuid,uuid,bigint,jsonb,jsonb,jsonb,text,jsonb)'::regprocedure
  ), E'\r\n', E'\n') into definition;
  previous := definition;
  definition := replace(definition, before_text, after_text);
  if definition = previous then
    raise exception 'Escrita canônica de composição não encontrada.' using errcode = '55000';
  end if;
  execute definition;
end $composition_receipt$;

-- Preserva o registro das tentativas abertas antes da atualização. Elas não
-- possuem revisão-base nem forma de efeito confiáveis; permanecem incertas e
-- podem ser abandonadas explicitamente, mas nunca reconciliadas por suposição.
insert into private.course_app_operations(
  actor_id, operation_id, course_id, operation_hash, run_id,
  status, confirmed_revision, confirmed_at
)
select course.owner_id, work.operation_id, work.course_id, work.operation_hash, work.run_id,
  case when work.confirmed_revision is not null then 'confirmed' else 'started' end,
  work.confirmed_revision,
  case when work.confirmed_revision is not null then now() end
from private.course_app_work work
join public.courses course on course.id = work.course_id
where work.operation_id is not null
  and work.operation_hash ~ '^[a-f0-9]{64}$'
  and course.owner_id is not null
on conflict(actor_id, operation_id) do nothing;

-- Confere o recibo já persistido pela própria escrita, sob a mesma identidade
-- de operação. A mera elevação da revisão do curso nunca confirma a tentativa.
create function private.course_app_operation_receipt_revision_v1(
  p_actor_id uuid,
  p_operation_id uuid,
  p_course_id uuid,
  p_base_revision bigint,
  p_expected_operation text,
  p_receipt_request_id text default null
) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare
  receipt private.course_change_receipts%rowtype;
  receipt_operation text;
  result jsonb;
  revision bigint;
  changed boolean;
  change_count integer;
  entity_changes bigint;
begin
  if p_actor_id is null or p_operation_id is null or p_course_id is null
     or p_base_revision is null or p_base_revision < 1
     or p_expected_operation is null then
    return null;
  end if;
  receipt_operation := case p_expected_operation
    when 'commit_course_composition_obs' then 'commit_course_composition'
    else p_expected_operation
  end;
  if receipt_operation not in (
    'save_course_curricular_map_v1', 'apply_course_design_command_v3',
    'save_course_authoring_part_v1', 'materialize_course_authoring_part_v2',
    'execute_course_source_bundle', 'commit_course_composition',
    'record_ai_inspection', 'record_course_learner_pass'
  ) then
    return null;
  end if;
  select * into receipt
  from private.course_change_receipts stored
  where stored.actor_id = p_actor_id
    and stored.request_id = coalesce(nullif(p_receipt_request_id, ''), p_operation_id::text)
    and stored.course_id = p_course_id
    and stored.operation = receipt_operation;
  if not found or receipt.expires_at <= statement_timestamp()
     or receipt.request_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  result := receipt.result;
  if jsonb_typeof(result) is distinct from 'object'
     or result->>'courseId' is distinct from p_course_id::text then
    return null;
  end if;
  if result ? 'requestId' and result->>'requestId' is distinct from p_operation_id::text then
    return null;
  end if;
  if coalesce(result->>'courseRevision', '') ~ '^[1-9][0-9]{0,15}$' then
    revision := (result->>'courseRevision')::bigint;
  elsif p_expected_operation in ('commit_course_composition', 'commit_course_composition_obs')
        and coalesce(result->>'revision', '') ~ '^[1-9][0-9]{0,15}$' then
    revision := (result->>'revision')::bigint;
  else
    return null;
  end if;

  if p_expected_operation = 'execute_course_source_bundle' then
    if jsonb_typeof(result->'changed') is distinct from 'boolean'
       or jsonb_typeof(result->'changes') is distinct from 'array' then
      return null;
    end if;
    changed := (result->>'changed')::boolean;
    change_count := jsonb_array_length(result->'changes');
    if changed is distinct from (change_count > 0)
       or revision is distinct from p_base_revision + change_count then
      return null;
    end if;
  elsif p_expected_operation in ('commit_course_composition', 'commit_course_composition_obs') then
    if coalesce(result->>'createdCount', '') !~ '^(0|[1-9][0-9]{0,15})$'
       or coalesce(result->>'updatedCount', '') !~ '^(0|[1-9][0-9]{0,15})$'
       or coalesce(result->>'deletedCount', '') !~ '^(0|[1-9][0-9]{0,15})$' then
      return null;
    end if;
    entity_changes := (result->>'createdCount')::bigint
      + (result->>'updatedCount')::bigint
      + (result->>'deletedCount')::bigint;
    changed := entity_changes > 0;
    if receipt.composition_revision_advanced is not null then
      if receipt.composition_revision_advanced and not changed then
        changed := true;
      elsif not receipt.composition_revision_advanced and changed then
        return null;
      end if;
    end if;
    if revision is distinct from p_base_revision + (case when changed then 1 else 0 end) then
      return null;
    end if;
  else
    if jsonb_typeof(result->'changed') is distinct from 'boolean' then
      return null;
    end if;
    changed := (result->>'changed')::boolean;
    if revision is distinct from p_base_revision + (case when changed then 1 else 0 end) then
      return null;
    end if;
  end if;

  if p_expected_operation = 'commit_course_composition_obs' then
    if jsonb_typeof(result#>'{observationCorrection,observations}') is distinct from 'array'
       or jsonb_array_length(result#>'{observationCorrection,observations}') = 0
       or exists(
         select 1
         from jsonb_array_elements(result#>'{observationCorrection,observations}') item
         where jsonb_typeof(item->'changed') is distinct from 'boolean'
            or jsonb_typeof(item->'confirmed') is distinct from 'boolean'
            or (item->>'changed')::boolean and not (item->>'confirmed')::boolean
       ) then
      return null;
    end if;
  elsif p_expected_operation in ('commit_course_composition', 'commit_course_composition_obs')
        and result ? 'observationCorrection' then
    return null;
  end if;
  return revision;
end $$;

-- Uma nova identidade do app pode reconhecer o recibo já persistido pela
-- chave natural derivada da referência (por exemplo, a inspeção de percurso).
-- Nesse caso o recibo prova o mesmo efeito na revisão corrente, sem avanço.
create function private.course_app_operation_observed_receipt_revision_v1(
  p_actor_id uuid,
  p_operation_id uuid,
  p_course_id uuid,
  p_base_revision bigint,
  p_expected_operation text,
  p_receipt_request_id text
) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare
  receipt private.course_change_receipts%rowtype;
  result jsonb;
  revision bigint;
begin
  if p_actor_id is null or p_operation_id is null or p_course_id is null
     or p_base_revision is null or p_base_revision < 1
     or p_expected_operation is distinct from 'record_ai_inspection'
     or p_receipt_request_id is null
     or p_receipt_request_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' then
    return null;
  end if;
  select * into receipt
  from private.course_change_receipts stored
  where stored.actor_id = p_actor_id
    and stored.request_id = p_receipt_request_id
    and stored.course_id = p_course_id
    and stored.operation = 'record_ai_inspection';
  if not found or receipt.expires_at <= statement_timestamp()
     or receipt.request_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  result := receipt.result;
  if jsonb_typeof(result) is distinct from 'object'
     or result->>'contract' is distinct from 'aralearn.course-ai-inspection-change.v1'
     or result->>'courseId' is distinct from p_course_id::text
     or jsonb_typeof(result->'changed') is distinct from 'boolean'
     or coalesce(result->>'courseRevision', '') !~ '^[1-9][0-9]{0,15}$' then
    return null;
  end if;
  if result ? 'requestId' and result->>'requestId' is distinct from p_receipt_request_id then
    return null;
  end if;
  revision := (result->>'courseRevision')::bigint;
  if revision is distinct from p_base_revision then
    return null;
  end if;
  return revision;
end $$;

revoke all on function
  private.course_app_operation_receipt_revision_v1(uuid,uuid,uuid,bigint,text,text),
  private.course_app_operation_observed_receipt_revision_v1(uuid,uuid,uuid,bigint,text,text)
  from public, anon, authenticated;

create or replace function public.course_app_work_for_actor_v1(
  p_actor_id uuid, p_course_id uuid, p_run_id uuid, p_action text,
  p_operation_id uuid default null, p_operation_hash text default null, p_revision bigint default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  work private.course_app_work%rowtype;
  operation private.course_app_operations%rowtype;
  expires timestamptz := clock_timestamp() + interval '150 seconds';
  expected text;
  base_revision bigint;
  receipt_revision bigint;
  prior_status text;
  course_revision bigint;
  bound_receipt_id text;
  bound_observed boolean := false;
begin
  perform private.require_course_access_v1(p_course_id, p_actor_id, true);
  if p_action = 'release' then
    update private.course_app_work set until_at = now()
      where course_id = p_course_id and run_id = p_run_id;
    return '{"status":"released"}'::jsonb;
  end if;
  if p_action = 'acquire' then
    insert into private.course_app_work as w (course_id,run_id,until_at)
      values (p_course_id,p_run_id,expires)
      on conflict (course_id) do update set run_id = excluded.run_id, until_at = expires
      where w.run_id = p_run_id or w.until_at <= clock_timestamp();
    return jsonb_build_object('status',case when found then 'held' else 'busy' end);
  end if;

  if p_run_id is null or p_operation_id is null then
    return '{"status":"busy"}'::jsonb;
  end if;
  select * into work from private.course_app_work where course_id = p_course_id for update;
  if not found or work.run_id is distinct from p_run_id or work.until_at <= clock_timestamp() then
    return '{"status":"busy"}'::jsonb;
  end if;

  if p_action = 'abandon:confirmed' then
    select * into operation from private.course_app_operations
      where actor_id = p_actor_id and operation_id = p_operation_id for update;
    if not found or operation.course_id is distinct from p_course_id
       or work.operation_id is distinct from p_operation_id then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.status = 'confirmed' then
      update private.course_app_work set operation_id = operation.operation_id,
        operation_hash = operation.operation_hash, confirmed_revision = operation.confirmed_revision
        where course_id = p_course_id;
      return jsonb_build_object('status','confirmed','revision',operation.confirmed_revision,'abandoned',false);
    end if;
    if operation.status = 'abandoned' then
      update private.course_app_work set operation_id = null, operation_hash = null, confirmed_revision = null
        where course_id = p_course_id;
      return jsonb_build_object('status','abandoned','operationId',operation.operation_id,
        'baseRevision',operation.base_revision);
    end if;
    if operation.reuses_receipt then
      receipt_revision := private.course_app_operation_observed_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, operation.receipt_request_id);
    else
      receipt_revision := private.course_app_operation_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, operation.receipt_request_id);
    end if;
    if receipt_revision is not null then
      update private.course_app_operations
        set status = 'confirmed', confirmed_revision = receipt_revision,
            confirmed_at = statement_timestamp(), updated_at = statement_timestamp()
        where actor_id = operation.actor_id and operation_id = operation.operation_id;
      update private.course_app_work set confirmed_revision = receipt_revision
        where course_id = p_course_id;
      return jsonb_build_object('status','confirmed','revision',receipt_revision,'abandoned',false);
    end if;
    update private.course_app_operations
      set status = 'abandoned', abandoned_at = statement_timestamp(), abandoned_by = p_actor_id,
          abandoned_run_id = p_run_id, updated_at = statement_timestamp()
      where actor_id = operation.actor_id and operation_id = operation.operation_id;
    update private.course_app_work
      set operation_id = null, operation_hash = null, confirmed_revision = null
      where course_id = p_course_id;
    return jsonb_build_object('status','abandoned','operationId',p_operation_id,
      'baseRevision',operation.base_revision);
  end if;

  if p_action is null
     or (p_action <> 'confirm' and p_action <> 'cancel:validation'
         and p_action <> 'begin' and p_action not like 'begin:%'
         and p_action not like 'bind-receipt:%' and p_action not like 'bind-observed:%') then
    return '{"status":"conflict"}'::jsonb;
  end if;

  if p_operation_hash is null or p_operation_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid operation identity';
  end if;

  if p_action like 'bind-receipt:%' or p_action like 'bind-observed:%' then
    bound_observed := p_action like 'bind-observed:%';
    bound_receipt_id := substr(p_action, case when bound_observed
      then length('bind-observed:') + 1 else length('bind-receipt:') + 1 end);
    if bound_receipt_id is null
       or bound_receipt_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' then
      raise exception 'Invalid operation identity';
    end if;
    select * into operation from private.course_app_operations
      where actor_id = p_actor_id and operation_id = p_operation_id for update;
    if not found or operation.course_id is distinct from p_course_id
       or operation.operation_hash is distinct from p_operation_hash
       or work.operation_id is distinct from p_operation_id then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.status = 'confirmed' then
      return jsonb_build_object('status','confirmed','revision',operation.confirmed_revision);
    end if;
    if operation.status <> 'started'
       or operation.expected_operation is distinct from 'record_ai_inspection' then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.receipt_request_id is not null
       and operation.receipt_request_id is distinct from bound_receipt_id then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.reuses_receipt and not bound_observed then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if bound_observed then
      if operation.receipt_request_id is not null and not operation.reuses_receipt then
        return '{"status":"conflict"}'::jsonb;
      end if;
      receipt_revision := private.course_app_operation_observed_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, bound_receipt_id);
      if receipt_revision is null then
        return '{"status":"conflict"}'::jsonb;
      end if;
      update private.course_app_operations
        set receipt_request_id = bound_receipt_id, reuses_receipt = true,
            updated_at = statement_timestamp()
        where actor_id = operation.actor_id and operation_id = operation.operation_id;
      update private.course_app_work set until_at = expires where course_id = p_course_id;
      return jsonb_build_object('status','observed','revision',receipt_revision);
    end if;
    update private.course_app_operations
      set receipt_request_id = bound_receipt_id, updated_at = statement_timestamp()
      where actor_id = operation.actor_id and operation_id = operation.operation_id;
    update private.course_app_work set until_at = expires where course_id = p_course_id;
    return '{"status":"bound"}'::jsonb;
  end if;

  if p_action = 'cancel:validation' then
    select * into operation from private.course_app_operations
      where actor_id = p_actor_id and operation_id = p_operation_id for update;
    if not found or operation.course_id is distinct from p_course_id
       or operation.operation_hash is distinct from p_operation_hash
       or work.operation_id is distinct from p_operation_id then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.status = 'confirmed' then
      update private.course_app_work set confirmed_revision = operation.confirmed_revision
        where course_id = p_course_id;
      return jsonb_build_object('status','confirmed','revision',operation.confirmed_revision);
    end if;
    if operation.status = 'cancelled' then
      return jsonb_build_object('status','cancelled','operationId',operation.operation_id);
    end if;
    if operation.status <> 'started' then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.reuses_receipt then
      receipt_revision := private.course_app_operation_observed_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, operation.receipt_request_id);
    else
      receipt_revision := private.course_app_operation_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, operation.receipt_request_id);
    end if;
    if receipt_revision is not null then
      update private.course_app_operations
        set status = 'confirmed', confirmed_revision = receipt_revision,
            confirmed_at = statement_timestamp(), updated_at = statement_timestamp()
        where actor_id = operation.actor_id and operation_id = operation.operation_id;
      update private.course_app_work set confirmed_revision = receipt_revision
        where course_id = p_course_id;
      return jsonb_build_object('status','confirmed','revision',receipt_revision);
    end if;
    update private.course_app_operations
      set status = 'cancelled', cancelled_at = statement_timestamp(), cancelled_by = p_actor_id,
          cancelled_run_id = p_run_id, updated_at = statement_timestamp()
      where actor_id = operation.actor_id and operation_id = operation.operation_id;
    update private.course_app_work
      set operation_id = null, operation_hash = null, confirmed_revision = null
      where course_id = p_course_id;
    return jsonb_build_object('status','cancelled','operationId',p_operation_id);
  end if;

  if p_action = 'begin' or p_action like 'begin:%' then
    expected := case when p_action = 'begin' then null else nullif(substr(p_action,7),'') end;
    if expected is not null and expected not in (
      'save_course_curricular_map_v1', 'apply_course_design_command_v3',
      'save_course_authoring_part_v1', 'materialize_course_authoring_part_v2',
      'execute_course_source_bundle', 'commit_course_composition',
      'commit_course_composition_obs', 'record_ai_inspection',
      'record_course_learner_pass'
    ) then
      raise exception 'Invalid operation identity';
    end if;
    base_revision := p_revision;
    if base_revision is not null and base_revision < 1 then
      raise exception 'Invalid operation identity';
    end if;
    select * into operation from private.course_app_operations
      where actor_id = p_actor_id and operation_id = p_operation_id for update;
    if found then
      if operation.course_id is distinct from p_course_id
         or operation.operation_hash is distinct from p_operation_hash
         or (operation.base_revision is not null and base_revision is not null
             and operation.base_revision is distinct from base_revision)
         or (operation.expected_operation is not null and expected is not null
             and operation.expected_operation is distinct from expected) then
        return '{"status":"conflict"}'::jsonb;
      end if;
      if operation.status = 'abandoned' then
        return jsonb_build_object('status','abandoned','operationId',operation.operation_id,
          'baseRevision',operation.base_revision);
      end if;
      if operation.status = 'cancelled' then
        return '{"status":"cancelled"}'::jsonb;
      end if;
      if work.operation_id is not null and work.operation_id is distinct from p_operation_id then
        return '{"status":"conflict"}'::jsonb;
      end if;
      if operation.status = 'confirmed' then
        update private.course_app_work set operation_id = operation.operation_id,
          operation_hash = operation.operation_hash, confirmed_revision = operation.confirmed_revision
          where course_id = p_course_id;
        return jsonb_build_object('status','confirmed','revision',operation.confirmed_revision);
      end if;
      if operation.reuses_receipt then
        receipt_revision := private.course_app_operation_observed_receipt_revision_v1(
          operation.actor_id, operation.operation_id, operation.course_id,
          operation.base_revision, operation.expected_operation, operation.receipt_request_id);
      else
        receipt_revision := private.course_app_operation_receipt_revision_v1(
          operation.actor_id, operation.operation_id, operation.course_id,
          operation.base_revision, operation.expected_operation, operation.receipt_request_id);
      end if;
      if receipt_revision is not null then
        update private.course_app_operations
          set status = 'confirmed', confirmed_revision = receipt_revision,
              confirmed_at = statement_timestamp(), updated_at = statement_timestamp()
          where actor_id = operation.actor_id and operation_id = operation.operation_id;
        update private.course_app_work set operation_id = operation.operation_id,
          operation_hash = operation.operation_hash, confirmed_revision = receipt_revision
          where course_id = p_course_id;
        return jsonb_build_object('status','confirmed','revision',receipt_revision);
      end if;
      return '{"status":"uncertain"}'::jsonb;
    end if;

    if work.operation_id is not null then
      select prior.status into prior_status from private.course_app_operations prior
        where prior.actor_id = p_actor_id and prior.operation_id = work.operation_id;
      if prior_status is distinct from 'confirmed' and prior_status is distinct from 'abandoned'
         and prior_status is distinct from 'cancelled' then
        return '{"status":"uncertain"}'::jsonb;
      end if;
    end if;
    select course.revision into course_revision from public.courses course where course.id = p_course_id;
    if base_revision is not null and course_revision is distinct from base_revision then
      return '{"status":"stale"}'::jsonb;
    end if;
    insert into private.course_app_operations(
      actor_id, operation_id, course_id, operation_hash, base_revision,
      expected_operation, run_id, status
    ) values (
      p_actor_id, p_operation_id, p_course_id, p_operation_hash, base_revision,
      expected, p_run_id, 'started'
    );
    update private.course_app_work set operation_id = p_operation_id,
      operation_hash = p_operation_hash, confirmed_revision = null, until_at = expires
      where course_id = p_course_id;
    return '{"status":"started"}'::jsonb;
  end if;

  if p_action = 'confirm' then
    select * into operation from private.course_app_operations
      where actor_id = p_actor_id and operation_id = p_operation_id for update;
    if not found or operation.course_id is distinct from p_course_id
       or operation.operation_hash is distinct from p_operation_hash
       or work.operation_id is distinct from p_operation_id then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if operation.status = 'abandoned' then
      return jsonb_build_object('status','abandoned','operationId',operation.operation_id,
        'baseRevision',operation.base_revision);
    end if;
    if operation.status = 'confirmed' then
      update private.course_app_work set confirmed_revision = operation.confirmed_revision
        where course_id = p_course_id;
      return jsonb_build_object('status','confirmed','revision',operation.confirmed_revision);
    end if;
    if operation.reuses_receipt then
      receipt_revision := private.course_app_operation_observed_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, operation.receipt_request_id);
    else
      receipt_revision := private.course_app_operation_receipt_revision_v1(
        operation.actor_id, operation.operation_id, operation.course_id,
        operation.base_revision, operation.expected_operation, operation.receipt_request_id);
    end if;
    if receipt_revision is null then
      return '{"status":"uncertain"}'::jsonb;
    end if;
    update private.course_app_operations
      set status = 'confirmed', confirmed_revision = receipt_revision,
          confirmed_at = statement_timestamp(), updated_at = statement_timestamp()
      where actor_id = operation.actor_id and operation_id = operation.operation_id;
    update private.course_app_work set operation_id = operation.operation_id,
      operation_hash = operation.operation_hash, confirmed_revision = receipt_revision
      where course_id = p_course_id;
    return jsonb_build_object('status','confirmed','revision',receipt_revision);
  end if;

  return '{"status":"conflict"}'::jsonb;
end $$;
revoke all on function public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint) to service_role;

-- A leitura de percurso do app recebe a identidade externa como requestId. O
-- escritor existente continua sem recibos para chamadas MCP (p_request_id nulo),
-- mas registra o efeito exato quando chamado pelo endpoint do aplicativo.
do $learner_receipt$
declare
  definition text;
  before_text text;
  before_pattern text;
  after_text text;
begin
  if to_regprocedure('public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)') is null then
    return;
  end if;
  select pg_get_functiondef(
    'public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)'::regprocedure
  ) into definition;
  definition := replace(definition, E'\r\n', E'\n');
  before_text := '  normalized_premissa text;';
  after_text := '  normalized_premissa text; v_revision bigint;';
  if strpos(definition, before_text) = 0 then
    raise exception 'Declaração esperada de record_course_learner_pass não encontrada.';
  end if;
  definition := replace(definition, before_text, after_text);
  before_pattern := $pattern$update public\.courses set revision=revision\+1,updated_at=clock_timestamp\(\)[[:space:]]+where id=p_course_id;[[:space:]]+return jsonb_build_object\('idempotent',false\);$pattern$;
  after_text := $new$
    update public.courses set revision=revision+1,updated_at=clock_timestamp()
      where id=p_course_id returning revision into v_revision;
    if p_request_id is not null then
      insert into private.course_change_receipts(
        actor_id,request_id,operation,course_id,request_hash,result
      ) values(
        p_actor_id,p_request_id,'record_course_learner_pass',p_course_id,
        private.course_source_json_hash_v1(jsonb_build_object(
          'kind','course-learner-reading-v1','courseId',p_course_id,
          'expectedRevision',p_expected_revision,'targetKind',p_target_kind,'targetId',p_target_id,
          'basisHash',p_basis_hash,'pathHash',p_path_hash,'reading',p_reading
        )),
        jsonb_build_object(
          'contract','aralearn.course-learner-pass-change.v1','courseId',p_course_id,
          'courseRevision',v_revision,'requestId',p_request_id,'changed',true,'idempotent',false
        )
      );
    end if;
    return jsonb_build_object('idempotent',false);$new$;
  if regexp_count(definition, before_pattern) <> 1 then
    raise exception 'Escrita esperada de record_course_learner_pass não encontrada.';
  end if;
  definition := regexp_replace(definition, before_pattern, after_text);
  execute definition;
end $learner_receipt$;

do $receipt_operation$
declare item record;
begin
  for item in
    select conname, pg_get_expr(conbin,conrelid) expression
    from pg_constraint
    where conrelid = 'private.course_change_receipts'::regclass
      and contype = 'c'
      and conname like 'course_change_receipts_operation_%'
  loop
    execute format('alter table private.course_change_receipts drop constraint %I',item.conname);
    execute format(
      'alter table private.course_change_receipts add constraint %I check((%s) or operation=''record_course_learner_pass'')',
      item.conname,item.expression
    );
  end loop;
  if not exists(
    select 1 from pg_constraint
    where conrelid = 'private.course_change_receipts'::regclass
      and contype = 'c'
      and conname like 'course_change_receipts_operation_%'
  ) then
    raise exception 'A restrição de operações de recibo não foi localizada.' using errcode='55000';
  end if;
end $receipt_operation$;

do $manifest$
declare
  manifest jsonb := public.get_aralearn_runtime_manifest() ||
    jsonb_build_object('schemaRevision', '20261226000500');
begin
  execute format(
    'create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select ' || quote_literal(manifest::text) || '::jsonb'
  );
end $manifest$;
notify pgrst,'reload schema';
commit;
