begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set constraints all deferred;

insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('00000000-0000-0000-0000-000000000000','53420000-0000-4000-8000-000000000001','authenticated','authenticated',
  'inspection-evidence-534@example.test','',now(),'{}','{}',now(),now());
insert into public.courses(id,owner_id,title,goal,revision)
values('53420000-0000-4000-8000-000000000101','53420000-0000-4000-8000-000000000001',
  'Inspeção com evidência corrente','Conferir o texto efetivamente apresentado.',1);
insert into private.course_entities(course_id,entity_type,entity_id,parent_type,parent_id,position,content)
values
('53420000-0000-4000-8000-000000000101','module','ev-module',null,null,0,'{"title":"Módulo"}'),
('53420000-0000-4000-8000-000000000101','lesson','ev-lesson','module','ev-module',1,'{"title":"Lição"}'),
('53420000-0000-4000-8000-000000000101','microsequence','ev-micro','lesson','ev-lesson',2,
 '{"title":"Explicação","dependsOn":[],"explanation":{"title":"Capítulo","content":[{"id":"exp","package":"aralearn.resource.paragraph","version":"1.0.0","data":{"text":"A Explicação própria desenvolve a relação pedida."}}]}}'),
('53420000-0000-4000-8000-000000000101','study_unit','ev-unit','microsequence','ev-micro',1,
 '{"title":"Unidade","role":"theory","topics":[],"content":[{"id":"body","package":"aralearn.resource.paragraph","version":"1.0.0","data":{"text":"O texto apresentado da Unidade."}}],"response":null,"feedback":[]}');

create function pg_temp.audit_checks(p_evidence text,p_configuration text default 'sufficient')
returns jsonb language sql immutable as $q$
  select jsonb_agg(jsonb_build_object('dimension',d.dimension,
    'result',case when d.dimension='configuration' then p_configuration else 'sufficient' end,
    'reason','Relação observada no parecer sintético.',
    'evidence',jsonb_build_array(p_evidence))
    order by d.position)
  from unnest(array['alignment','evidence','representation','feedback','sufficiency','configuration'])
    with ordinality d(dimension,position)
$q$;
create function pg_temp.current_report(p_evidence text,p_outcome text default 'consistent')
returns jsonb language sql immutable as $q$
  select jsonb_build_object('summary','Parecer sintético do contrato corrente.',
    'outcome',p_outcome,
    'findings',case when p_outcome='needs_attention'
      then '["A realização da configuração ainda precisa ser demonstrada."]'::jsonb else '[]'::jsonb end,
    'checks',pg_temp.audit_checks(p_evidence,case when p_outcome='needs_attention' then 'insufficient' else 'sufficient' end))
$q$;
create function pg_temp.legacy_report(p_evidence text)
returns jsonb language sql immutable as $q$
  select jsonb_build_object('summary','Parecer sintético de formato histórico.','outcome','consistent','findings','[]'::jsonb,
    'checks',(select jsonb_agg(jsonb_build_object('dimension',d.dimension,'result','sufficient',
      'reason','Relação observada no parecer histórico.','evidence',jsonb_build_array(p_evidence))
      order by d.position)
      from unnest(array['alignment','evidence','representation','feedback','sufficiency'])
        with ordinality d(dimension,position)))
$q$;

create temporary table inspection_hashes as
select private.course_ai_inspection_basis_hash_v1('53420000-0000-4000-8000-000000000101','microsequence_explanation','ev-micro') explanation_hash,
  private.course_ai_inspection_basis_hash_v1('53420000-0000-4000-8000-000000000101','study_unit','ev-unit') unit_hash;
create temporary table inspection_read as
select public.get_course_ai_inspection_for_actor_v1('53420000-0000-4000-8000-000000000001',
  '53420000-0000-4000-8000-000000000101','microsequence_explanation','ev-micro') value;

select is((select explanation_hash from inspection_hashes),
  (select value->>'basisHash' from inspection_read),'hash corrente coincide com a leitura do alvo');
select is(private.valid_course_ai_inspection_report_v1(pg_temp.current_report('A Explicação própria desenvolve a relação pedida.')),true,
  'parecer com seis dimensões é aceito como formato corrente');
select is(private.valid_course_ai_inspection_report_v1(pg_temp.legacy_report('O texto apresentado da Unidade.')),false,
  'formato de cinco dimensões deixa de ser aceito');
select is(private.valid_course_ai_inspection_report_v1(jsonb_build_object('summary','Sem dimensões.','outcome','consistent','findings','[]'::jsonb)),false,
  'parecer sem checks também é cortado');
select is(private.valid_course_ai_inspection_report_v1(pg_temp.current_report('O texto apresentado da Unidade.','needs_attention')),true,
  'dificuldade com seis dimensões continua aceita para registro');

select is(private.course_pedagogical_report_grounded_v1(
  pg_temp.current_report('O texto apresentado da Unidade.'),(select value->'pedagogicalBasis' from inspection_read)),false,
  'parecer positivo da Explicação recusa a premissa textual de uma Unidade');
select is(private.course_pedagogical_report_grounded_v1(
  pg_temp.current_report('A Explicação própria desenvolve a relação pedida.'),(select value->'pedagogicalBasis' from inspection_read)),true,
  'parecer positivo da Explicação aceita o texto próprio apresentado');
select is(private.course_pedagogical_report_grounded_v1(
  pg_temp.current_report('Capítulo'),(select value->'pedagogicalBasis' from inspection_read)),false,
  'título da Explicação não demonstra a apresentação');

select throws_ok(format($q$select public.record_course_ai_inspection_for_actor_v1(
  '53420000-0000-4000-8000-000000000001'::uuid,'53420000-0000-4000-8000-000000000101'::uuid,
  'microsequence_explanation','ev-micro',%L::text,%L::jsonb,'evidence-unit-01')$q$,
  (select explanation_hash from inspection_hashes),pg_temp.current_report('O texto apresentado da Unidade.')::text),
  '22023',null,'escrita comum recusa evidência de Unidade na Explicação');
select throws_ok(format($q$select public.record_course_ai_inspection_for_actor_v1(
  '53420000-0000-4000-8000-000000000001'::uuid,'53420000-0000-4000-8000-000000000101'::uuid,
  'microsequence_explanation','ev-micro',%L::text,%L::jsonb,'legacy-five-01')$q$,
  (select explanation_hash from inspection_hashes),pg_temp.legacy_report('A Explicação própria desenvolve a relação pedida.')::text),
  '22023',null,'escrita comum recusa o formato histórico de cinco dimensões');

select is(public.record_course_ai_inspection_for_actor_v1(
  '53420000-0000-4000-8000-000000000001','53420000-0000-4000-8000-000000000101',
  'microsequence_explanation','ev-micro',(select explanation_hash from inspection_hashes),
  pg_temp.current_report('A Explicação própria desenvolve a relação pedida.'),'own-evidence-01')->'inspection'->>'state',
  'current','escrita corrente grava o parecer positivo com evidência própria');
select is((select ai_inspection->>'evidenceContract' from private.course_entities
  where course_id='53420000-0000-4000-8000-000000000101' and entity_id='ev-micro'),
  'current-inspection-evidence-v1','novo parecer recebe o selo corrente sem conversão de histórico');

select set_config('aralearn.ai_inspection_write','semantic-inspection-command',true);
select throws_ok($q$update private.course_entities
  set ai_inspection=jsonb_build_object('basisHash',repeat('0',64),'evidenceContract','current-inspection-evidence-v1',
    'inspectedAt',now(),'report',pg_temp.current_report('A Explicação própria desenvolve a relação pedida.'))
  where course_id='53420000-0000-4000-8000-000000000101' and entity_id='ev-micro'$q$,
  '42501',null,'gatilho bloqueia escrita alternativa com base divergente');
select set_config('aralearn.ai_inspection_write','',true);

insert into private.course_change_receipts(actor_id,request_id,operation,course_id,request_hash,result)
values('53420000-0000-4000-8000-000000000001','legacy-receipt-96','record_ai_inspection',
  '53420000-0000-4000-8000-000000000101',
  private.course_source_json_hash_v1(jsonb_build_object('targetKind','microsequence_explanation','targetId','ev-micro',
    'basisHash',(select explanation_hash from inspection_hashes),
    'report',pg_temp.current_report('A Explicação própria desenvolve a relação pedida.'))),
  '{"contract":"aralearn.course-ai-inspection-change.v1","changed":true,"idempotent":false,"inspection":{"state":"current","basisHash":"5342000000004000800000000000000000000000000000000000000000000096"}}'::jsonb);
select throws_ok(format($q$select public.get_course_ai_inspection_receipt_for_actor_v1(
  '53420000-0000-4000-8000-000000000001'::uuid,'53420000-0000-4000-8000-000000000101'::uuid,
  'microsequence_explanation','ev-micro',%L::text,%L::jsonb,'legacy-receipt-96')$q$,
  (select explanation_hash from inspection_hashes),pg_temp.current_report('A Explicação própria desenvolve a relação pedida.')::text),
  '23514',null,'recibo anterior ao contrato não é reproduzido');
select throws_ok($q$select public.get_course_change_receipt_for_actor_v1(actor_id,course_id,operation,request_id,request_hash)
  from private.course_change_receipts where actor_id='53420000-0000-4000-8000-000000000001'
    and request_id='legacy-receipt-96'$q$,'22023',null,
  'consulta genérica não expõe o resultado da inspeção nem com o hash exato do recibo');
select is((select count(*) from private.course_change_receipts where request_id='legacy-receipt-96'),1::bigint,
  'recibo antigo permanece armazenado sem ser reescrito ou removido');
select is(public.get_course_ai_inspection_receipt_for_actor_v1(
  '53420000-0000-4000-8000-000000000001','53420000-0000-4000-8000-000000000101',
  'microsequence_explanation','ev-micro',(select explanation_hash from inspection_hashes),
  pg_temp.current_report('A Explicação própria desenvolve a relação pedida.'),'own-evidence-01')->>'idempotent',
  'true','recibo do contrato corrente continua reproduzível');

set constraints all immediate;
alter table private.course_entities disable trigger course_ai_inspection_guard;
update private.course_entities set ai_inspection=jsonb_build_object('basisHash',(select unit_hash from inspection_hashes),
  'report',pg_temp.legacy_report('O texto apresentado da Unidade.'),'inspectedAt',now())
where course_id='53420000-0000-4000-8000-000000000101' and entity_id='ev-unit';
alter table private.course_entities enable trigger course_ai_inspection_guard;

create temporary view unit_inspection as
select c.id course_id,c.owner_id actor_id,c.revision,h.unit_hash,e.ai_inspection stored,
  jsonb_build_object('state','pending','basisHash',h.unit_hash) pending,
  private.course_ai_inspection_state_v1(c.id,'study_unit','ev-unit') internal_state,
  public.get_course_ai_inspection_for_actor_v1(c.owner_id,c.id,'study_unit','ev-unit')->'inspection' client_state,
  (select item from jsonb_array_elements(public.get_owned_course_inspection_triage_page_for_actor_v1(
    c.owner_id,c.id,c.revision)->'items') item where item->>'targetId'='ev-unit') triage,
  (select target from jsonb_array_elements(public.get_course_learner_pass_for_actor_v1(
    c.owner_id,c.id,'course',null)->'targets') target where target->>'targetId'='ev-unit') step
from public.courses c join private.course_entities e on e.course_id=c.id and e.entity_type='study_unit'
  and e.entity_id='ev-unit'
cross join inspection_hashes h
where c.id='53420000-0000-4000-8000-000000000101';

select is((select internal_state from unit_inspection),(select pending from unit_inspection),
  'hash idêntico não torna o relatório histórico corrente nem revela a data ou o parecer');
select is((select client_state from unit_inspection),(select pending from unit_inspection),
  'leitura pelo proprietário exige nova revisão e não expõe o relatório');
select ok((select triage->>'state'='pending' and triage->'report'='null'::jsonb
  and triage->'dimensionsCurrentComplete'='null'::jsonb from unit_inspection),
  'triagem omite o relatório histórico e a avaliação de suas dimensões');
select is((select stored->'report' from unit_inspection),
  pg_temp.legacy_report('O texto apresentado da Unidade.'),'relatório histórico permanece armazenado sem conversão');
select is(private.course_ai_inspection_pending_v1('53420000-0000-4000-8000-000000000101','study_unit','ev-unit'),true,
  'formato histórico não libera a decisão como parecer corrente');
select throws_ok(format($q$select public.get_course_ai_inspection_receipt_for_actor_v1(
  '53420000-0000-4000-8000-000000000001'::uuid,'53420000-0000-4000-8000-000000000101'::uuid,
  'study_unit','ev-unit',%L::text,%L::jsonb,'legacy-unit-receipt')$q$,
  (select unit_hash from inspection_hashes),pg_temp.legacy_report('O texto apresentado da Unidade.')::text),
  '22023',null,'recibo de formato histórico também é cortado na leitura');

alter table private.course_entities disable trigger course_ai_inspection_guard;
update private.course_entities set ai_inspection=jsonb_build_object('legacyBasisHash',(select unit_hash from inspection_hashes))
where course_id='53420000-0000-4000-8000-000000000101' and entity_id='ev-unit';
alter table private.course_entities enable trigger course_ai_inspection_guard;
select ok((select stored->>'legacyBasisHash'=unit_hash and internal_state=pending and client_state=pending
  and triage->>'state'='pending' and triage->'report'='null'::jsonb from unit_inspection),
  'legacyBasisHash coincidente continua pendente em todas as leituras');

-- A leitura e o parecer são vinculados pelo comando real antes de simular
-- a perda do contrato. O recibo ainda identifica exatamente a tentativa.
select is((select public.record_course_learner_pass_for_actor_v1(actor_id,course_id,revision,'study_unit','ev-unit',
  unit_hash,step->>'pathHash',
  '{"trecho":"O texto apresentado","interpretacao":"A unidade explicita o conteúdo.","premissa":"O início situa a leitura.","origem":"tela"}',
  null,null)->>'idempotent' from unit_inspection),'false','nova leitura começa após o corte do legado');
select is((select public.record_course_learner_pass_for_actor_v1(actor_id,course_id,revision,'study_unit','ev-unit',
  unit_hash,step->>'pathHash',null,pg_temp.current_report('O texto apresentado da Unidade.','needs_attention'),
  'current-difficulty-01')#>>'{inspection,state}' from unit_inspection),'current',
  'dificuldade do contrato corrente fica disponível ao proprietário');
select is((select step->>'failed' from unit_inspection),'true','dificuldade corrente exige correção no percurso');

alter table private.course_entities disable trigger course_ai_inspection_guard;
update private.course_entities set ai_inspection=ai_inspection-'evidenceContract'
where course_id='53420000-0000-4000-8000-000000000101' and entity_id='ev-unit';
alter table private.course_entities enable trigger course_ai_inspection_guard;
select ok((select stored->>'basisHash'=unit_hash and stored->'report'=pg_temp.current_report(
    'O texto apresentado da Unidade.','needs_attention') and internal_state=pending and client_state=pending
    and triage->>'state'='pending' and triage->'report'='null'::jsonb from unit_inspection),
  'mesmo com seis dimensões e hash coincidente, parecer sem selo só existe no armazenamento');
select ok((select step->>'reviewed'='false' and step->>'failed'='false' and step->'reading'='null'::jsonb
  from unit_inspection),'percurso exige nova leitura e não atribui falha histórica');
select is((select target from unit_inspection u cross join lateral jsonb_array_elements(
  public.get_course_learner_pass_for_actor_v2(u.actor_id,u.course_id,'course',null)->'targets') target
  where target->>'targetId'='ev-unit'),(select step from unit_inspection),
  'percurso com cache também ignora o vínculo histórico');
select throws_ok($q$select public.get_course_ai_inspection_receipt_for_actor_v1(actor_id,course_id,'study_unit','ev-unit',
  unit_hash,stored->'report','current-difficulty-01') from unit_inspection$q$,
  'PT409',null,'recibo não reconstrói relatório sem contrato a partir do pedido');
select throws_ok($q$select public.record_course_ai_inspection_for_actor_v1(actor_id,course_id,'study_unit','ev-unit',
  unit_hash,stored->'report','current-difficulty-01') from unit_inspection$q$,
  'PT409',null,'repetição da escrita não recupera o relatório histórico');
select throws_ok($q$select public.record_course_learner_pass_for_actor_v1(actor_id,course_id,revision,'study_unit','ev-unit',
  unit_hash,step->>'pathHash',null,pg_temp.current_report('O texto apresentado da Unidade.'),'new-review-01')
  from unit_inspection$q$,'PT409',null,'parecer novo exige leitura nova no percurso');

alter table private.course_entities disable trigger course_ai_inspection_guard;
update private.course_entities set ai_inspection=jsonb_build_object('basisHash',(select unit_hash from inspection_hashes),
  'evidenceContract','current-inspection-evidence-v1','inspectedAt',now(),
  'report',pg_temp.legacy_report('O texto apresentado da Unidade.'))
where course_id='53420000-0000-4000-8000-000000000101' and entity_id='ev-unit';
alter table private.course_entities enable trigger course_ai_inspection_guard;
select ok((select internal_state=pending and client_state=pending and triage->>'state'='pending'
  and triage->'report'='null'::jsonb from unit_inspection),'selo isolado não promove parecer incompleto');
select ok(not has_function_privilege('service_role','private.course_ai_inspection_state_of_hash_v1(uuid,text,text,text)','EXECUTE')
  and not has_function_privilege('authenticated','private.course_ai_inspection_request_v1(uuid,uuid,text,text,text,jsonb,text)','EXECUTE'),
  'auxiliares de estado e repetição seguem privados');

select ok(not has_function_privilege('authenticated','public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)','EXECUTE')
  and has_function_privilege('service_role','public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)','EXECUTE'),
  'fronteira do recibo continua restrita ao serviço');

select * from finish();
rollback;
