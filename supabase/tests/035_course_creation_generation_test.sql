begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select set_config('request.jwt.claim.role','service_role',true);

-- Contas sintéticas exclusivas da transação, sem conteúdo anterior.
insert into auth.users(id,aud,role,email,created_at,updated_at) values
  ('03500000-0000-4000-8000-000000000001','authenticated','authenticated','generation-a@example.test',now(),now()),
  ('03500000-0000-4000-8000-000000000002','authenticated','authenticated','generation-b@example.test',now(),now());
insert into auth.sessions(id,user_id,created_at) values
  ('03500000-0000-4000-8000-000000000010','03500000-0000-4000-8000-000000000001',now()-interval '2 days'),
  ('03500000-0000-4000-8000-000000000011','03500000-0000-4000-8000-000000000001',now()),
  ('03500000-0000-4000-8000-000000000012','03500000-0000-4000-8000-000000000002',now());
insert into private.course_creation_fences(actor_id,generation)
values ('03500000-0000-4000-8000-000000000001','03500000-0000-4000-8000-000000000021');

select ok(not has_function_privilege('authenticated',
  'public.get_course_creation_generation_for_actor_v1(uuid,uuid)','EXECUTE'),
  'o aplicativo não escolhe a identidade de preparação');
select ok(not has_table_privilege('service_role','private.course_creation_fences','UPDATE'),
  'a API não reabre uma conta nem muda a geração');
select is(to_regprocedure('public.create_course_for_actor_v1(uuid,text,text,text)'),null::regprocedure,
  'nenhuma assinatura anterior permite criar sem conferir o pedido');
select throws_ok($$select public.create_course_for_actor_v1(
  '03500000-0000-4000-8000-000000000001','A','Objetivo','request-fila')$$,
  'PC409',null,'a suspensão barra uma criação na fila');
select lives_ok($$select public.create_course_for_actor_v1(
  '03500000-0000-4000-8000-000000000002','B','Objetivo','request-for-b')$$,
  'o corte não se aplica a outra conta');

update private.course_creation_fences set opened_at=now()-interval '1 day'
where actor_id='03500000-0000-4000-8000-000000000001';
select throws_ok($$select public.get_course_creation_generation_for_actor_v1(
  '03500000-0000-4000-8000-000000000001','03500000-0000-4000-8000-000000000010')$$,
  'PC403',null,'a sessão original não prepara intenção nova');
select throws_ok($$select public.create_course_for_actor_v1(
  '03500000-0000-4000-8000-000000000001','A','Objetivo','request-outro',
  '03500000-0000-4000-8000-000000000012','03500000-0000-4000-8000-000000000021')$$,
  'PC403',null,'a sessão de outra conta não pode gravar');
select throws_ok($$select public.copy_course_for_actor_v1(
  '03500000-0000-4000-8000-000000000001',gen_random_uuid(),1,'A',true,'outro-pedido',now())$$,
  'PC410',null,'uma cópia anterior é rejeitada antes de consultar a origem');
select throws_ok($$select public.create_course_for_actor_v1(
  '03500000-0000-4000-8000-000000000001','A','Objetivo','request-novo-id',
  '03500000-0000-4000-8000-000000000011')$$,
  'PC410',null,'o novo identificador e o novo login não promovem um pedido antigo');

create function pg_temp.new_course() returns jsonb language sql as $$
  select public.create_course_for_actor_v1(
    '03500000-0000-4000-8000-000000000001','A','Objetivo','request-novo',
    '03500000-0000-4000-8000-000000000011',
    (public.get_course_creation_generation_for_actor_v1(
      '03500000-0000-4000-8000-000000000001','03500000-0000-4000-8000-000000000011')->>'generation')::uuid)
$$;
select is(pg_temp.new_course()->>'idempotent','false','uma intenção contemporânea cria o curso');
select is(pg_temp.new_course()->>'idempotent','true','a retomada recupera o mesmo recibo');
select throws_ok($$select public.create_course_for_actor_v1(
  '03500000-0000-4000-8000-000000000001','A','Objetivo','request-novo')$$,
  'PC410',null,'o recibo corrente também exige uma intenção compatível');
select is((select count(*) from public.courses where owner_id='03500000-0000-4000-8000-000000000001'),
  1::bigint,'uma única criação para o primeiro titular');
select * from finish();
rollback;
