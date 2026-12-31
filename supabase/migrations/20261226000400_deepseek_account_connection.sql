begin;

create extension if not exists supabase_vault with schema vault;
create table private.deepseek_account_connections (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  secret_id uuid unique not null,
  generation uuid not null default gen_random_uuid()
);
alter table private.deepseek_account_connections enable row level security;
revoke all on private.deepseek_account_connections from public, anon, authenticated;

create function private.clear_deepseek_account_secret_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
revoke all on function private.clear_deepseek_account_secret_v1() from public, anon, authenticated;
create trigger clear_deepseek_account_secret after delete on private.deepseek_account_connections
for each row execute function private.clear_deepseek_account_secret_v1();

-- The application server supplies the session owner. A generation protects
-- against overwriting a later change on another device or reusing consent.
create function public.deepseek_account_connection_for_actor_v1(
  p_actor_id uuid, p_action text, p_generation uuid default null, p_secret text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item private.deepseek_account_connections%rowtype;
  credential text;
begin
  if p_action is null or p_action not in ('read','save','forget') or p_actor_id is null then
    raise exception 'Invalid account operation' using errcode='22023';
  end if;
  if p_action <> 'read' then
    perform 1 from auth.users where id=p_actor_id for update;
    if not found then raise exception 'Missing account' using errcode='42501'; end if;
  end if;
  select * into item from private.deepseek_account_connections where owner_id = p_actor_id;
  if p_action = 'read' then
    if item.secret_id is null then return '{"configured":false}'::jsonb; end if;
    select decrypted_secret into strict credential from vault.decrypted_secrets where id = item.secret_id;
    return jsonb_build_object('configured',true,'connectionId',item.generation,'apiKey',credential);
  end if;
  if item.generation is distinct from p_generation then
    return '{"conflict":true}'::jsonb;
  end if;
  if p_action = 'forget' then
    delete from private.deepseek_account_connections where owner_id=p_actor_id;
    return '{"configured":false}'::jsonb;
  end if;
  if p_secret is null or octet_length(p_secret) not between 10 and 512 or p_secret ~ '[[:space:][:cntrl:]]' then
    raise exception 'Invalid credential' using errcode='22023';
  end if;
  if item.secret_id is null then
    insert into private.deepseek_account_connections (owner_id, secret_id)
      values (p_actor_id, vault.create_secret(p_secret)) returning * into item;
  else
    perform vault.update_secret(item.secret_id, p_secret);
    update private.deepseek_account_connections set generation=gen_random_uuid()
      where owner_id=p_actor_id returning * into item;
  end if;
  return jsonb_build_object('configured',true,'connectionId',item.generation);
end $$;
revoke all on function public.deepseek_account_connection_for_actor_v1(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function public.deepseek_account_connection_for_actor_v1(uuid,text,uuid,text) to service_role;

do $manifest$
declare
  manifest jsonb := public.get_aralearn_runtime_manifest() ||
    jsonb_build_object('schemaRevision', '20261226000400');
begin
  execute format(
    'create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select ' || quote_literal(manifest::text) || '::jsonb'
  );
end $manifest$;
notify pgrst,'reload schema';
commit;
