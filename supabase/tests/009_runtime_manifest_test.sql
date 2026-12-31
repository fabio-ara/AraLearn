begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;

select plan(39);

select has_function('public','get_aralearn_runtime_manifest',array[]::text[],
  'o banco expõe o manifesto final');
select is(public.get_aralearn_runtime_manifest()->>'schemaRevision',
  '20261226000500','o manifesto identifica as capacidades correntes em ordem canônica');
select is(has_function_privilege('anon','public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint)','EXECUTE'),
  false,'o visitante não tem acesso a operações pendentes');
select is(has_function_privilege('authenticated','public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint)','EXECUTE'),
  false,'a sessão não confirma gravações sem passar pela Edge');
select is(has_function_privilege('service_role','public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint)','EXECUTE'),
  true,'a Edge pode conciliar a operação');
select is(has_table_privilege('authenticated','private.course_app_operations','SELECT,INSERT,UPDATE,DELETE'),
  false,'os recibos da aplicação continuam privados');
select is(has_function_privilege('authenticated','public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)','EXECUTE'),
  false,'o perfil autenticado não grava leituras fora da validação Edge');
select is(has_function_privilege('anon','public.get_course_learner_pass_for_actor_v1(uuid,uuid,text,text)','EXECUTE'),
  false,'o perfil anônimo não consulta a cobertura privada');
select is((select count(*) from private.course_component_policy_assignments
  where private.valid_course_component_policy_v1(policy) is not true),0::bigint,
  'todas as políticas persistidas satisfazem o catálogo corrente');
select is(private.course_component_catalog_v1()->>'version','1-fca7730b',
  'a projeção SQL acompanha a descoberta corrente de componentes');
select is(private.course_component_catalog_v1()->>'schemaFingerprint',
  'sha256:c2ee83acef506e67e2c2c9fc7c5d35db75c81f03e88631b7933e7b066089a65d',
  'a projeção SQL acompanha a impressão regenerada do contrato de pacotes');
select is(public.get_aralearn_runtime_manifest()->>'contractVersion','1',
  'o contrato do manifesto permanece estável');
select is(jsonb_array_length(public.get_aralearn_runtime_manifest()->'features'),67,
  'o manifesto contém somente capacidades correntes');
select ok(public.get_aralearn_runtime_manifest()->'features' ?
  'course-export-annotation-version-fence-v1',
  'o manifesto anuncia o fence de versão das annotations');
select ok((public.get_aralearn_runtime_manifest()->'features') @> '[
  "shared-microsequence-explanation-v1",
  "human-content-review-v1",
  "configuration-realization-inspection-v1",
  "empty-practice-variation-dimensions-v1",
  "contextual-design-writer-edges-v1",
  "contextual-design-course-scope-applications-v1",
  "object-content-review-v1",
  "independent-review-access-v1",
  "course-anchored-annotations-atomic-create-v1",
  "course-business-conflicts-http-409-v1",
  "course-creation-generation-v1",
  "learner-study-history-v1",
  "course-analysis-repertoire-v1",
  "course-authoring-configuration-v3",
  "course-study-destinations-v1",
  "course-authoring-part-save-v1",
  "course-authoring-part-materialization-atomic-v2",
  "course-curricular-map-v1",
  "course-instructional-plan-v3",
  "course-source-roles-v1",
  "course-source-current-state-v1",
  "course-source-atomic-bundle-v1",
  "course-source-private-texts-v1",
  "course-authoring-part-materialization-receipt-v1",
  "course-authoring-part-materialization-receipt-discovery-v1",
  "contextual-design-command-atomic-batch-v1",
  "course-review-plan-projection-v1",
  "course-review-plan-conditional-snapshot-v1",
  "course-review-plan-focal-projection-v1",
  "durable-prepared-human-reads-v1",
  "course-study-unit-inspection-v2",
  "single-authoring-runtime-v1",
  "person-profile-v2",
  "public-course-study-v1",
  "course-file-access-policy-v1",
  "owned-course-copy-recovery-v1",
  "course-independent-copy-v1",
  "course-authoring-analytics-v4",
  "course-authoring-comparison-v1",
  "course-authoring-export-v1"
]'::jsonb,'o manifesto anuncia o runtime corrente');
select has_function('public','get_owned_course_review_plan_for_actor_v2',
  array['uuid','uuid','bigint','text[]','text'],'o plano condicional projetado fica disponível apenas pelo RPC vigente');
select hasnt_function('public','get_owned_course_review_plan_for_actor_v2',
  array['uuid','uuid','text'],'a assinatura sem revisão esperada não permanece exposta');
select ok(has_function_privilege('service_role',
  'public.get_owned_course_review_plan_for_actor_v2(uuid,uuid,bigint,text[],text)','execute'),
  'o RPC condicional é permitido ao serviço');
select ok(not has_function_privilege('authenticated',
  'public.get_owned_course_review_plan_for_actor_v2(uuid,uuid,bigint,text[],text)','execute') and
  not has_function_privilege('anon',
  'public.get_owned_course_review_plan_for_actor_v2(uuid,uuid,bigint,text[],text)','execute'),
  'o RPC condicional não fica exposto a clientes');
select ok(not (public.get_aralearn_runtime_manifest()->'features' ?| array[
  'authenticated-course-source-pdf-upload-v1',
  'course-audit-cycle-v1','course-authoring-corrections-v1',
  'course-authoring-part-materialization-v1',
  'course-authoring-part-materialization-history-v1',
  'course-design-parameters-v1','course-variant-comparisons-v1',
  'person-profile-v1','personal-course-copy-edit-v1'
]),'o manifesto não anuncia mecanismos substituídos');

select ok(
  pg_get_functiondef(
    'public.commit_course_composition_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,text,text,text,jsonb)'::regprocedure
  ) not like '%v_design_preservable_study_unit_ids%'
  and pg_get_functiondef(
    'public.commit_course_composition_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,text,text,text,jsonb)'::regprocedure
  ) not like '%to_jsonb(entity.updated_at)%'
  and pg_get_functiondef(
    'private.commit_course_composition_core_v1(uuid,uuid,bigint,jsonb,jsonb,text,jsonb)'::regprocedure
  ) like '%design_application = case when row(%'
  and pg_get_functiondef(
    'private.commit_course_composition_core_v1(uuid,uuid,bigint,jsonb,jsonb,text,jsonb)'::regprocedure
  ) like '%private.course_entities.content-''title''%',
  'a composição mantém a validade no core sem reescrever a data histórica por canal'
);

select ok(
  not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.proname like '%authoring_action_oauth%')
  and exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='aralearn_mcp_access_token_hook')
  and pg_get_functiondef('private.course_creation_generation_v1(uuid,uuid,uuid,boolean)'::regprocedure) like '%auth.sessions%'
  and pg_get_functiondef('private.course_creation_generation_v1(uuid,uuid,uuid,boolean)'::regprocedure) not like '%authoring_action_oauth%',
  'a autorização de criação mantém a barreira de sessão e não aceita concessões do canal removido');

select ok(
  strpos(pg_get_functiondef(
    'public.ingest_course_source_pdf_for_actor_v1(uuid,uuid,bigint,jsonb,jsonb,jsonb,text,text)'::regprocedure
  ),'course-row:') > 0
  and strpos(pg_get_functiondef(
    'public.ingest_course_source_pdf_for_actor_v1(uuid,uuid,bigint,jsonb,jsonb,jsonb,text,text)'::regprocedure
  ),'v_receipt.result') < strpos(pg_get_functiondef(
    'public.ingest_course_source_pdf_for_actor_v1(uuid,uuid,bigint,jsonb,jsonb,jsonb,text,text)'::regprocedure
  ),'course-row:')
  and (length(pg_get_functiondef(
    'private.guard_course_source_attachment_lifecycle_v1()'::regprocedure
  ))-length(replace(pg_get_functiondef(
    'private.guard_course_source_attachment_lifecycle_v1()'::regprocedure
  ),'course-source-pdf-object:','')))
    = 2*length('course-source-pdf-object:')
  and pg_get_functiondef(
    'public.claim_pending_course_source_pdf_delete_for_source_for_actor_v1(uuid,uuid,text)'::regprocedure
  ) like '%claim_course_source_pdf_delete_for_actor_v1%',
  'ingestão conserva CAS/replay e remoção física pode ser retomada com lock');

select ok(
  not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='private' and c.relname like 'authoring_action_oauth_%')
  and not ((public.get_aralearn_runtime_manifest()->'features') ? 'gpt-actions-openapi-v1')
  and (public.get_aralearn_runtime_manifest()->'features') ? 'oauth-only-authoring-mcp'
  and not (private.inventory_current_data_orphans_v1(1) ? 'legacyOAuth'),
  'o inventário e o manifesto mantêm apenas o canal de autoria MCP');

select is(array(
  select name from unnest(array[
    'public.courses','public.course_access','public.course_personal_states',
    'private.course_entities','private.course_instructional_plans',
    'private.course_instructional_plan_items','private.course_authoring_parts',
    'private.course_authoring_part_didactic_microsequences',
    'private.course_design_parameter_definitions',
    'private.course_design_parameter_assignments',
    'private.course_authoring_guidance_assignments',
    'private.course_component_policy_assignments',
    'private.course_design_target_plan_items','private.course_sources',
    'private.course_source_anchors','private.course_source_attributions',
    'private.course_source_attribution_sources',
    'private.course_source_attribution_anchors',
    'private.course_source_attachments','private.course_source_pdf_upload_intents',
    'private.course_source_pdf_delete_intents',
    'private.course_anchored_annotations',
    'private.course_anchored_annotation_viewer_versions',
    'private.course_change_receipts'
  ]) name where to_regclass(name) is null
),array[]::text[],'todas as autoridades correntes existem');

select is(array(
  select name from unnest(array[
    'private.course_events','private.course_authoring_part_materializations',
    'private.course_authoring_part_materialization_steps',
    'private.course_instructional_audit_runs','private.course_audit_findings',
    'private.course_audit_finding_annotations','private.course_authoring_corrections',
    'private.course_variant_plan_checkpoints','private.course_variant_comparison_sets',
    'private.course_variant_comparison_members',
    'private.course_design_parameter_changes',
    'private.course_authoring_guidance_revisions',
    'private.course_authoring_guidance_interpretations',
    'private.course_component_policy_changes',
    'private.course_anchored_annotation_events',
    'private.course_anchored_annotation_receipts','private.course_inspection_focuses',
    'private.course_source_revisions','private.course_source_anchor_revisions',
    'private.course_personal_copies'
  ]) name where to_regclass(name) is not null
),array[]::text[],'todas as tabelas substituídas foram removidas');

select is(array(
  select signature from unnest(array[
    'public.save_course_curricular_map_for_actor_v1(uuid,uuid,bigint,bigint,boolean,jsonb,text,text)',
    'public.save_course_authoring_part_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,text,text,boolean)',
    'public.materialize_course_authoring_part_for_actor_v2(uuid,uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,text,text,jsonb,boolean,jsonb,boolean)',
    'public.get_owned_course_instructional_plan_for_actor_v3(uuid,uuid)',
    'public.get_owned_course_design_for_actor_v3(uuid,uuid,text,text,integer,text)',
    'public.apply_course_design_command_for_actor_v3(uuid,uuid,bigint,jsonb,text,text,text)',
    'public.create_course_anchored_annotations_for_actor_v1(uuid,uuid,bigint,jsonb,text,text)',
    'public.get_owned_course_authoring_analytics_for_actor_v4(uuid,uuid,bigint,jsonb)',
    'public.get_course_source_pdf_download_for_actor_v1(uuid,uuid,bigint,text,bigint,text)',
    'public.claim_pending_course_source_pdf_delete_for_source_for_actor_v1(uuid,uuid,text)',
    'public.get_owned_course_curricular_map_for_actor_v1(uuid,uuid)',
    'public.get_owned_course_instructional_plan_for_actor_v4(uuid,uuid)',
    'public.get_course_change_receipt_for_actor_v1(uuid,uuid,text,text,text)',
    'public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)',
    'public.approve_course_curricular_map_for_actor_v1(uuid,uuid,bigint,bigint,text,text,text)',
    'public.get_course_content_review_for_actor_v1(uuid,uuid,text,text)',
    'public.set_course_content_review_for_actor_v1(uuid,uuid,text,text,text,boolean,text)',
    'public.set_course_content_review_policy_for_actor_v1(uuid,uuid,bigint,text,text)',
    'public.commit_course_observation_corrections_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,jsonb,text,text,text,jsonb)',
    'public.get_course_observation_correction_for_actor_v1(uuid,uuid,text)',
    'public.confirm_course_observation_correction_for_actor_v1(uuid,uuid,text,jsonb)'
  ]) signature where to_regprocedure(signature) is null
),array[]::text[],'todas as fronteiras finais existem');

select is(array(
  select signature from unnest(array[
    'public.approve_course_microsequence_content_v1(uuid,text,text,text)',
    'public.get_course_microsequence_review_v1(uuid,text)',
    'private.course_microsequence_basis_hash_v1(uuid,text)',
    'private.valid_course_audit_study_unit_content_v1(jsonb)',
    'public.save_course_authoring_part_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,text,text)',
    'public.materialize_course_authoring_part_for_actor_v2(uuid,uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,text,text,jsonb,boolean,jsonb)',
    'public.get_owned_course_instructional_plan_for_actor_v2(uuid,uuid)',
    'public.materialize_course_authoring_part_for_actor_v1(uuid,uuid,uuid,bigint,bigint,jsonb,text,text)',
    'public.get_owned_course_instructional_plan_for_actor_v1(uuid,uuid,integer)',
    'public.get_owned_course_authoring_part_materialization_for_actor_v1(uuid,uuid,uuid,uuid)',
    'public.advance_course_authoring_part_materialization_for_actor_v1(uuid,uuid,uuid,uuid,bigint,bigint,text,jsonb,text,text)',
    'public.advance_course_authoring_part_materialization_for_actor_v2(uuid,uuid,uuid,uuid,bigint,bigint,text,jsonb,text,text)',
    'public.get_owned_course_design_for_actor_v1(uuid,uuid,text,text,integer,text)',
    'public.apply_course_design_command_for_actor_v1(uuid,uuid,bigint,jsonb,text,text)',
    'public.create_course_inspection_focus_for_actor_v1(uuid,uuid,bigint,text,jsonb,text)',
    'public.get_course_inspection_focus_for_actor_v1(uuid,uuid,uuid)',
    'public.list_owned_course_inspection_focus_units_for_actor_v1(uuid,uuid,bigint,uuid,text,text,integer,integer)',
    'public.list_owned_course_study_units_for_actor_v1(uuid,uuid,bigint,text,text,text,text,text,integer,integer)',
    'public.get_course_source_attachment_access_for_actor_v1(uuid,uuid,bigint,text,text,bigint,text,bigint,text)',
    'public.attach_course_source_pdf_for_actor_v1(uuid,uuid,bigint,jsonb,text,text)',
    'public.get_owned_course_audit_cycle_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,text,integer)',
    'public.execute_course_audit_cycle_command_for_actor_v1(uuid,uuid,bigint,jsonb,text,text)',
    'public.create_course_variants_for_actor_v1(uuid,uuid,bigint,jsonb,text)',
    'public.get_owned_course_variant_comparison_for_actor_v1(uuid,uuid,bigint,uuid)'
  ]) signature where to_regprocedure(signature) is not null
),array[]::text[],'fronteiras antigas não existem');

select is(array(
  select signature from unnest(array[
    'public.save_course_curricular_map_for_actor_v1(uuid,uuid,bigint,bigint,boolean,jsonb,text,text)',
    'public.save_course_authoring_part_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,text,text,boolean)',
    'public.materialize_course_authoring_part_for_actor_v2(uuid,uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,text,text,jsonb,boolean,jsonb,boolean)',
    'public.get_owned_course_instructional_plan_for_actor_v3(uuid,uuid)',
    'public.get_owned_course_design_for_actor_v3(uuid,uuid,text,text,integer,text)',
    'public.apply_course_design_command_for_actor_v3(uuid,uuid,bigint,jsonb,text,text,text)',
    'public.create_course_anchored_annotations_for_actor_v1(uuid,uuid,bigint,jsonb,text,text)',
    'public.get_course_source_pdf_download_for_actor_v1(uuid,uuid,bigint,text,bigint,text)',
    'public.claim_pending_course_source_pdf_delete_for_source_for_actor_v1(uuid,uuid,text)',
    'public.get_owned_course_curricular_map_for_actor_v1(uuid,uuid)',
    'public.get_owned_course_instructional_plan_for_actor_v4(uuid,uuid)',
    'public.get_course_change_receipt_for_actor_v1(uuid,uuid,text,text,text)',
    'public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)',
    'public.approve_course_curricular_map_for_actor_v1(uuid,uuid,bigint,bigint,text,text,text)',
    'public.get_course_content_review_for_actor_v1(uuid,uuid,text,text)',
    'public.set_course_content_review_for_actor_v1(uuid,uuid,text,text,text,boolean,text)',
    'public.set_course_content_review_policy_for_actor_v1(uuid,uuid,bigint,text,text)',
    'public.commit_course_observation_corrections_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,jsonb,text,text,text,jsonb)',
    'public.get_course_observation_correction_for_actor_v1(uuid,uuid,text)',
    'public.confirm_course_observation_correction_for_actor_v1(uuid,uuid,text,jsonb)'
  ]) signature where not has_function_privilege('service_role',signature,'execute')
),array[]::text[],'service_role executa as fronteiras internas');

select is(array(
  select signature from unnest(array[
    'public.save_course_curricular_map_for_actor_v1(uuid,uuid,bigint,bigint,boolean,jsonb,text,text)',
    'public.save_course_authoring_part_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,text,text,boolean)',
    'public.materialize_course_authoring_part_for_actor_v2(uuid,uuid,uuid,bigint,bigint,jsonb,jsonb,jsonb,text,text,jsonb,boolean,jsonb,boolean)',
    'public.get_owned_course_instructional_plan_for_actor_v3(uuid,uuid)',
    'public.get_owned_course_design_for_actor_v3(uuid,uuid,text,text,integer,text)',
    'public.apply_course_design_command_for_actor_v3(uuid,uuid,bigint,jsonb,text,text,text)',
    'public.create_course_anchored_annotations_for_actor_v1(uuid,uuid,bigint,jsonb,text,text)',
    'public.get_course_source_pdf_download_for_actor_v1(uuid,uuid,bigint,text,bigint,text)',
    'public.claim_pending_course_source_pdf_delete_for_source_for_actor_v1(uuid,uuid,text)',
    'public.get_owned_course_curricular_map_for_actor_v1(uuid,uuid)',
    'public.get_owned_course_instructional_plan_for_actor_v4(uuid,uuid)',
    'public.get_course_change_receipt_for_actor_v1(uuid,uuid,text,text,text)',
    'public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)',
    'public.approve_course_curricular_map_for_actor_v1(uuid,uuid,bigint,bigint,text,text,text)',
    'public.get_course_content_review_for_actor_v1(uuid,uuid,text,text)',
    'public.set_course_content_review_for_actor_v1(uuid,uuid,text,text,text,boolean,text)',
    'public.set_course_content_review_policy_for_actor_v1(uuid,uuid,bigint,text,text)',
    'public.commit_course_observation_corrections_for_actor_v1(uuid,uuid,bigint,bigint,jsonb,jsonb,text,text,text,jsonb)',
    'public.get_course_observation_correction_for_actor_v1(uuid,uuid,text)',
    'public.confirm_course_observation_correction_for_actor_v1(uuid,uuid,text,jsonb)'
  ]) signature where has_function_privilege('authenticated',signature,'execute')
    or has_function_privilege('anon',signature,'execute')
),array[]::text[],'clientes não chamam fronteiras internas');

select is((select count(*) from pg_policy policy_value
  join pg_class relation on relation.oid=policy_value.polrelid
  join pg_namespace namespace_value on namespace_value.oid=relation.relnamespace
  where namespace_value.nspname='storage' and relation.relname='objects'
    and (coalesce(pg_get_expr(policy_value.polqual,policy_value.polrelid),'')
      ||coalesce(pg_get_expr(policy_value.polwithcheck,policy_value.polrelid),''))
      like '%course-source-pdfs%'),0::bigint,
  'bucket PDF não possui acesso direto por policy');

select is((select count(*) from pg_class relation
  join pg_namespace namespace_value on namespace_value.oid=relation.relnamespace
  where namespace_value.nspname='private' and relation.relkind='r'
    and relation.relname in(
      'course_design_parameter_assignments','course_authoring_guidance_assignments',
      'course_component_policy_assignments','course_sources','course_source_anchors'
    ) and relation.relrowsecurity and relation.relforcerowsecurity),5::bigint,
  'autoridades correntes privadas mantêm FORCE RLS');

select is((with candidate as materialized(
    select procedure_value.oid from pg_proc procedure_value
    join pg_namespace namespace_value on namespace_value.oid=procedure_value.pronamespace
    where namespace_value.nspname in('public','private') and procedure_value.prokind='f'
  ) select count(*) from candidate where pg_get_functiondef(candidate.oid) ~
    '(course_events|course_authoring_part_materializations|course_instructional_audit_runs|course_variant_comparison_sets|course_design_parameter_changes|course_source_revisions|course_anchored_annotation_receipts|attach_course_source_pdf_for_actor_v1|unresolved_legacy|imported_legacy|legacy_reference|before_pdf_lifecycle|valid_course_source_links_shape_v1)'
),0::bigint,'nenhuma função final referencia o runtime removido');

select ok((select count(*) from pg_constraint constraint_value
  join pg_class relation on relation.oid=constraint_value.conrelid
  join pg_namespace namespace_value on namespace_value.oid=relation.relnamespace
  where namespace_value.nspname='private'
    and relation.relname in('course_sources','course_source_anchors',
      'course_source_attributions')
    and constraint_value.contype='u')=4
  and not exists(select 1 from information_schema.columns column_value
    where column_value.table_schema='private' and (
      column_value.table_name='course_authoring_parts'
        and column_value.column_name='retired_at'
      or column_value.table_name in(
        'course_source_attributions','course_source_attribution_sources',
        'course_source_attribution_anchors'
      ) and column_value.column_name in(
        'revision','attribution_hash','source_revision','anchor_revision'
      )
    )),
  'estado corrente não conserva tombstones nem revisões de atribuição');

select ok(exists(select 1 from pg_constraint constraint_value
  join pg_class relation on relation.oid=constraint_value.conrelid
  join pg_namespace namespace_value on namespace_value.oid=relation.relnamespace
  where namespace_value.nspname='private'
    and relation.relname='course_change_receipts'
    and pg_get_constraintdef(constraint_value.oid) like
      '%execute_course_anchored_annotation%'),
  'Observações usam o receipt TTL comum');

select ok(not exists(select 1 from pg_proc procedure_value
  join pg_namespace namespace_value on namespace_value.oid=procedure_value.pronamespace
  where namespace_value.nspname='private'
    and procedure_value.proname in(
      'can_upload_course_source_pdf_v1','can_read_course_source_pdf_v1'
    )),'helpers de acesso direto ao PDF foram removidos');

select is((select public.get_aralearn_runtime_manifest()->'features'),
  (select jsonb_agg(to_jsonb(value) order by value collate "C")
    from jsonb_array_elements_text(
      public.get_aralearn_runtime_manifest()->'features'
    ) feature(value)),
  'features do manifesto estão em ordem canônica');

select is((select count(*) from pg_trigger trigger_value
  join pg_class relation on relation.oid=trigger_value.tgrelid
  join pg_namespace namespace_value on namespace_value.oid=relation.relnamespace
  where namespace_value.nspname='private' and not trigger_value.tgisinternal
    and trigger_value.tgname not in ('course_prepared_read_invalidation','course_prepared_read_truncate')
    and not (relation.relname = 'course_sources'
      and trigger_value.tgname = 'course_source_private_texts_on_retire_v1'
      and trigger_value.tgfoid = 'private.course_source_private_texts_on_retire_v1()'::regprocedure)
    and relation.relname in(
      'course_sources','course_source_anchors','course_source_attributions',
      'course_source_attribution_sources','course_source_attribution_anchors'
    )),0::bigint,'Fontes não conservam histórico e só invalidam leituras efêmeras ou retiram textos privados');

select is((select count(*) from private.course_design_parameter_definitions),
  12::bigint,'catálogo de parâmetros de conteúdo, prática, conversa e cadência');

select * from finish();
rollback;
