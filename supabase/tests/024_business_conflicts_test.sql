begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select set_config('request.jwt.claim.role','service_role',true);

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('00000000-0000-0000-0000-000000000000','a3350000-0000-4000-8000-000000000001',
  'authenticated','authenticated','conflicts-owner@example.test','',now(),'{}','{}',now(),now());
insert into public.courses(id,owner_id,title,goal)
values('a3350000-0000-4000-8000-000000000101','a3350000-0000-4000-8000-000000000001',
  'Curso sintético de conflitos','Verificar conflitos sem repetir uma revisão antiga.');

select throws_ok($q$select public.get_owned_course_sources_for_actor_v1(
  'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',2,'catalog')$q$,
  'PT409','O Curso mudou durante a leitura de Fontes.','revisão antiga de Fontes é conflito de aplicação');
select is(public.get_owned_course_sources_for_actor_v1(
  'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',1,'catalog')->>'courseRevision',
  '1','revisão atual continua legível');
select is((select revision from public.courses where id='a3350000-0000-4000-8000-000000000101'),
  1::bigint,'leituras não alteram a revisão');
select is((select count(*) from private.course_change_receipts where course_id='a3350000-0000-4000-8000-000000000101'),
  0::bigint,'leituras não criam recibos de escrita');
select throws_ok($q$select public.get_owned_course_sources_for_actor_v1(
  null,'a3350000-0000-4000-8000-000000000101',1,'catalog')$q$,
  '42501','Autenticação obrigatória.','guarda de ator permanece antes da leitura');
select set_config('request.jwt.claim.role','anon',true);
select throws_ok($q$select public.get_owned_course_sources_for_actor_v1(
  'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',1,'catalog')$q$,
  '42501','Operação restrita ao serviço de autoria.','RPC de proprietário continua restrita ao serviço');
select set_config('request.jwt.claim.role','service_role',true);

select throws_ok($q$select public.get_owned_course_review_plan_for_actor_v2(
  'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',2,
  array[]::text[],null)$q$,
  'PT409','A revisão do curso mudou.','plano focal v2 trata revisão obsoleta como conflito de negócio');

create function pg_temp.capture_conflict(statement text) returns jsonb language plpgsql as $function$
declare error_detail text;
begin
  execute statement;
  return jsonb_build_object('sqlstate','00000');
exception when others then
  get stacked diagnostics error_detail=pg_exception_detail;
  return jsonb_build_object('sqlstate',sqlstate,
    'message',case when sqlstate='PGRST' then sqlerrm::jsonb else to_jsonb(sqlerrm) end,
    'detail',case when sqlstate='PGRST' then error_detail::jsonb else to_jsonb(error_detail) end);
end;
$function$;

create temporary table business_conflict as select pg_temp.capture_conflict($q$
  select public.execute_course_source_command_for_actor_v1(
    'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',2,
    '{"type":"set_bibliography_style","style":"apa7"}','application','conflict-business-0001')
$q$) error;
select is((select error->>'sqlstate' from business_conflict),'PGRST','captura inclui PT409 de negócio');
select is((select error#>>'{message,code}' from business_conflict),'40001','envelope JSON de conflito continua compatível');
select is((select error#>>'{detail,status}' from business_conflict),'409','envelope mantém status HTTP409');

-- Force an engine-class error inside the real writer, after its CAS guard. The
-- fixture-only trigger is rolled back and never affects another course.
create function pg_temp.force_native_conflict() returns trigger language plpgsql as $function$
begin
  raise exception 'Synthetic native serialization failure.' using errcode='40001';
end;
$function$;
create trigger conflict_native_fixture before update on public.courses
for each row when(old.id='a3350000-0000-4000-8000-000000000101')
execute function pg_temp.force_native_conflict();
create temporary table native_conflict as select pg_temp.capture_conflict($q$
  select public.execute_course_source_command_for_actor_v1(
    'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',1,
    '{"type":"set_bibliography_style","style":"apa7"}','application','conflict-native-0001')
$q$) error;
select is((select error->>'sqlstate' from native_conflict),'PGRST','captura nativa serialization_failure permanece');
select is((select error#>>'{message,code}' from native_conflict),'40001','40001 nativo mantém envelope JSON');
select is((select error#>>'{detail,status}' from native_conflict),'409','40001 nativo mantém status HTTP409');
select is((select revision from public.courses where id='a3350000-0000-4000-8000-000000000101'),
  1::bigint,'conflitos de negócio e nativo fazem rollback da revisão');
select is((select bibliography_style from public.courses where id='a3350000-0000-4000-8000-000000000101'),
  'abnt-2025','erro interno não confirma configuração');
select is((select count(*) from private.course_change_receipts where course_id='a3350000-0000-4000-8000-000000000101'),
  0::bigint,'erros não persistem recibos de sucesso');
-- O pacote transacional de Fonte segue o mesmo conflito de negócio PT409 e o
-- mesmo envelope PGRST/40001/409, sem gravação parcial.
create temporary table bundle_stale as select pg_temp.capture_conflict($q$
  select public.execute_course_source_bundle_for_actor_v1(
    'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',2,
    '[{"type":"set_bibliography_style","style":"apa7"}]'::jsonb,'application','conflict-bundle-0001')
$q$) error;
select is((select error->>'sqlstate' from bundle_stale),'PGRST','pacote usa conflito de negócio');
select is((select error#>>'{message,code}' from bundle_stale),'40001','envelope do pacote mantém 40001');
select is((select error#>>'{detail,status}' from bundle_stale),'409','envelope do pacote mantém HTTP409');
create temporary table bundle_native as select pg_temp.capture_conflict($q$
  select public.execute_course_source_bundle_for_actor_v1(
    'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',1,
    '[{"type":"set_bibliography_style","style":"apa7"}]'::jsonb,'application','conflict-bundle-0002')
$q$) error;
select is((select error->>'sqlstate' from bundle_native),'PGRST','captura nativa do pacote permanece');
select is((select error#>>'{message,code}' from bundle_native),'40001','40001 nativo do pacote mantém envelope');
select is((select revision from public.courses where id='a3350000-0000-4000-8000-000000000101'),
  1::bigint,'conflitos do pacote fazem rollback da revisão');
select is((select count(*) from private.course_change_receipts where course_id='a3350000-0000-4000-8000-000000000101'),
  0::bigint,'conflitos do pacote não persistem recibos');

drop trigger conflict_native_fixture on public.courses;

select is(public.execute_course_source_command_for_actor_v1(
  'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',1,
  '{"type":"set_bibliography_style","style":"apa7"}','application','conflict-current-0001')->>'courseRevision',
  '2','CAS atual aplica a configuração uma vez');
select is(public.execute_course_source_command_for_actor_v1(
  'a3350000-0000-4000-8000-000000000001','a3350000-0000-4000-8000-000000000101',1,
  '{"type":"set_bibliography_style","style":"apa7"}','application','conflict-current-0001')->>'idempotent',
  'true','recibo preserva idempotência depois da alteração');

select ok(not has_function_privilege('anon',
  'public.get_owned_course_sources_for_actor_v1(uuid,uuid,bigint,text,text,text,text,text,integer)','execute'),
  'grant da RPC de proprietário não alcança anon');
select ok(not has_function_privilege('authenticated',
  'public.get_owned_course_sources_for_actor_v1(uuid,uuid,bigint,text,text,text,text,text,integer)','execute'),
  'grant da RPC de proprietário não alcança authenticated');
select ok(has_function_privilege('service_role',
  'public.get_owned_course_sources_for_actor_v1(uuid,uuid,bigint,text,text,text,text,text,integer)','execute'),
  'grant do serviço permanece');

-- Leitura das citações do apoio conserva o conflito de negócio HTTP 409.
select set_config('request.jwt.claim.sub','a3350000-0000-4000-8000-000000000001',true);
select throws_ok($q$select public.get_course_explanation_citations_v1(
 'a3350000-0000-4000-8000-000000000101',1,'synthetic-microsequence')$q$,
 'PT409','O Curso mudou durante a leitura de citações.','CAS antigo do apoio usa conflito de negócio antes de projetar citações');
select set_config('request.jwt.claim.sub','',true);

select is((select sum(regexp_count(p.prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'40001'$rx$,1,'i'))
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in('public','private') and p.prokind='f'
    and p.oid <> 'private.course_creation_generation_v1(uuid,uuid,uuid,boolean)'::regprocedure),
  0::bigint,'contratos atuais não levantam serialização para conflito de negócio');
select ok((select regexp_count(prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'40001'$rx$,1,'i')=1
    and prosrc like '%current_setting(''transaction_isolation'')%then%using errcode = ''40001'';%end if;%'
    and prosrc like '%fence.opened_at is null then%using errcode = ''PC409'';%end if;%'
  from pg_proc where oid='private.course_creation_generation_v1(uuid,uuid,uuid,boolean)'::regprocedure),
  'somente o isolamento que impede a nova leitura admite 40001 e a suspensão de criação usa PC409');
select is((select regexp_count(prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'PT409'$rx$,1,'i') from pg_proc
  where oid='public.maintain_course_for_actor_v1(uuid,uuid,text,boolean,text,bigint)'::regprocedure),
  3,'a manutenção protege a revisão, a leitura autorizada e a identificação do progresso com PT409');
select is((select sum(regexp_count(p.prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'PT409'$rx$,1,'i'))
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in('public','private') and p.prokind='f'
    and p.oid <> 'public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)'::regprocedure),114::bigint,'114 guardas de negócio usam PT409, incluindo manutenção de curso, plano e repertório focais, lote atômico de desenho, decisões multialvo, inspeção por IA, pacote de Fonte e retirada de áudio ainda usado pelo estudo e leituras preparadas em lotes e textos privados');
select is((select regexp_count(prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'PT409'$rx$,1,'i') from pg_proc
  where oid='public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)'::regprocedure),
  4,'O percurso protege a base, a revisão, a interpretação registrada e a ordem das etapas com PT409');
select is((select regexp_count(prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'PT409'$rx$,1,'i') from pg_proc
  where oid='public.get_course_observation_comparison_for_actor_v1(uuid,uuid,uuid,text,text,bigint,bigint)'::regprocedure),
  1,'comparação usa conflito de negócio para a versão apresentada');
select is((select regexp_count(prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'PT409'$rx$,1,'i') from pg_proc
  where oid='private.execute_course_anchored_annotation_command_core_v1(uuid,uuid,bigint,jsonb,text,text,text,boolean)'::regprocedure),
  9,'decisão usa conflito de negócio para versão, estado, curso, incidência, base, validade e inspeção');
select is((select regexp_count(prosrc,$rx$\merrcode[[:space:]]*=[[:space:]]*'PT409'$rx$,1,'i') from pg_proc
  where oid='public.execute_course_media_for_actor_v1(uuid,uuid,bigint,jsonb,text)'::regprocedure),
  3,'áudio usa conflito de negócio para revisão, remoção pendente e gravação ainda usada');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in('public','private') and p.prokind='f'
    and p.prosrc~$rx$exception when serialization_failure or sqlstate 'PT409' then$rx$),
  8::bigint,'oito capturas incluem conflito de negócio sem retirar o caso nativo');
select is((select sum(regexp_count(p.prosrc,$rx$'code'[[:space:]]*,[[:space:]]*'40001'$rx$,1,'i'))
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in('public','private') and p.prokind='f'),9::bigint,'nove códigos JSON nos envelopes PGRST permanecem');

select * from finish();
rollback;
