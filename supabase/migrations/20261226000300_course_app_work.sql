begin;

-- One short lease per owner course, independent of MCP. Keep only the identity
-- of the last write, never a conversation, model response or credential.
create table private.course_app_work (
  course_id uuid primary key references public.courses(id) on delete cascade,
  run_id uuid not null,
  until_at timestamptz not null,
  operation_id uuid,
  operation_hash text,
  confirmed_revision bigint
);
alter table private.course_app_work enable row level security;
revoke all on private.course_app_work from public, anon, authenticated;

create function public.course_app_work_for_actor_v1(
  p_actor_id uuid, p_course_id uuid, p_run_id uuid, p_action text,
  p_operation_id uuid default null, p_operation_hash text default null, p_revision bigint default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  work private.course_app_work%rowtype;
  expires timestamptz := clock_timestamp() + interval '150 seconds';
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
  select * into work from private.course_app_work where course_id = p_course_id for update;
  if not found or work.run_id is distinct from p_run_id or work.until_at <= clock_timestamp() then
    return '{"status":"busy"}'::jsonb;
  end if;
  if p_operation_id is null or p_operation_hash is null or length(p_operation_hash) <> 64 then
    raise exception 'Invalid operation identity';
  end if;
  if work.operation_id = p_operation_id then
    if work.operation_hash is distinct from p_operation_hash then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if work.confirmed_revision is not null then
      return jsonb_build_object('status','confirmed','revision',work.confirmed_revision);
    end if;
    if p_action = 'confirm' and p_revision > 0 then
      update private.course_app_work set confirmed_revision=p_revision where course_id=p_course_id;
      return jsonb_build_object('status','confirmed','revision',p_revision);
    end if;
    return '{"status":"uncertain"}'::jsonb;
  end if;
  if p_action <> 'begin' or p_action is null then return '{"status":"conflict"}'::jsonb; end if;
  update private.course_app_work set operation_id=p_operation_id, operation_hash=p_operation_hash,
    confirmed_revision=null, until_at=expires where course_id=p_course_id;
  return '{"status":"started"}'::jsonb;
end $$;
revoke all on function public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint) to service_role;
do $manifest$
declare
  manifest jsonb := public.get_aralearn_runtime_manifest() ||
    jsonb_build_object('schemaRevision', '20261226000300');
begin
  execute format(
    'create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select ' || quote_literal(manifest::text) || '::jsonb'
  );
end $manifest$;
notify pgrst,'reload schema';
commit;
