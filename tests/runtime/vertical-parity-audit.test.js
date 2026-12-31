import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  auditVerticalParity,
  buildExactDatabaseInventory
} from "../../scripts/auditVerticalParity.mjs";
import { COURSE_HUMAN_TASKS } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const registryPath = path.join(
  repositoryRoot,
  "docs/evidence/paridade-vertical.v1.json"
);
const databaseInventoryPath = path.join(
  repositoryRoot,
  "docs/evidence/paridade-vertical-banco.v1.json"
);

async function registry() {
  return JSON.parse(await readFile(registryPath, "utf8"));
}

async function registeredDatabaseObjects() {
  const inventory = JSON.parse(await readFile(databaseInventoryPath, "utf8"));
  return inventory.objects.map((entry) => entry.object);
}

test("o registro corrente cobre UI, ferramentas, Edge, manifesto e testes", async () => {
  assert.deepEqual(await auditVerticalParity({ repositoryRoot }), []);
});

test("o registro cobre as tarefas humanas correntes", async () => {
  const current = await registry();
  const registered = current.cases.flatMap((caseRecord) =>
    caseRecord.objects?.mcpTools || []
  ).toSorted();
  assert.deepEqual(
    registered,
    COURSE_HUMAN_TASKS.map(({ name }) => name).toSorted()
  );
  assert.equal(registered.length, 49);
  for (const retired of [
    "consultar_perfis", "salvar_perfil", "excluir_perfil",
    "prever_aplicacao_perfil", "aplicar_perfil",
    "consultar_preferencias_autoria", "salvar_preferencias_autoria"
  ]) assert.equal(registered.includes(retired), false, retired);
  assert.ok(current.cases.find(item => item.id === "course-authoring-experience").objects.mcpTools.includes("registrar_inspecao"));
  assert.ok(current.cases.find(item => item.id === "course-anchored-annotations").objects.mcpTools.includes("decidir_observacao"));
  assert.deepEqual(current.cases.find(item => item.id === "person-profile-and-course-access").objects.mcpTools,
    ["consultar_acesso", "definir_visibilidade", "alterar_acesso", "definir_acesso_arquivos", "definir_politica_revisao"]);
  assert.deepEqual(current.cases.find(item => item.id === "current-data-lifecycle").objects.mcpTools, ["excluir_curso"]);
  assert.equal(current.cases.some((caseRecord) =>
    Object.hasOwn(caseRecord.objects || {}, "applicationTools") ||
    Object.hasOwn(caseRecord.objects || {}, "applicationToolPatterns")
  ), false);
});

test("o audit rejeita o canal abolido de ferramentas exclusivas do aplicativo", async () => {
  const changedRegistry = await registry();
  changedRegistry.cases[0].objects.applicationTools = ["operacaoParalela"];
  const findings = await auditVerticalParity({
    repositoryRoot,
    registry: changedRegistry
  });
  assert.ok(findings.includes(
    "study-course-experience: applicationTools foi abolido; aplicativo e MCP usam as mesmas operações de Curso."
  ));
});

test("o inventário exato cobre os onze casos correntes, incluindo áudio e cópia independente", async () => {
  const current = await registry();
  const inventory = JSON.parse(await readFile(databaseInventoryPath, "utf8"));
  const assignments = new Map(inventory.objects.map(({ object, caseId }) => [object, caseId]));
  const counts = Object.fromEntries(current.cases.map(({ id }) => [
    id,
    inventory.objects.filter(({ caseId }) => caseId === id).length
  ]));
  const learnerPass = inventory.objects.filter(({ object }) => object.includes("course_learner_pass"));
  assert.equal(learnerPass.length, 20);
  assert.equal(inventory.objects.length - learnerPass.length, 829);
  assert.equal(inventory.objects.length, 849);
  assert.equal(assignments.get("rls:private.course_app_work=enabled"), "course-authoring-experience");
  assert.equal(assignments.get("rls:private.course_app_operations=enabled"), "course-authoring-experience");
  assert.equal(assignments.get("rls:private.course_source_private_texts=forced"), "course-source-provenance");
  assert.equal(assignments.get("rls:private.deepseek_account_connections=enabled"), "person-profile-and-course-access");
  assert.equal(assignments.get("function:private.preserve_practice_requirements()"), "course-authoring-experience");
  assert.equal(assignments.get("trigger:private.course_entities/preserve_practice_requirements"), "course-authoring-experience");
  assert.equal(assignments.get("rls:private.course_learner_passes=enabled"), "course-authoring-experience");
  assert.equal(assignments.get("rls:private.course_learner_pass_basis_cache=enabled"), "course-authoring-experience");
  assert.deepEqual(counts, {
    "study-course-experience": 39,
    "course-authoring-experience": 336,
    "course-source-provenance": 153,
    "course-anchored-annotations": 89,
    "course-authoring-research": 2,
    "current-data-lifecycle": 20,
    "person-profile-and-course-access": 54,
    "didactic-component-runtime": 1,
    "course-shared-transports": 84,
    "course-audio-media": 60,
    "course-independent-copy": 11
  });
  const currentCaseIds = current.cases
    .filter(({ status }) => status === "current")
    .map(({ id }) => id);
  assert.equal(currentCaseIds.length, 11);
  assert.deepEqual(
    new Set(inventory.objects.map(({ caseId }) => caseId)),
    new Set(currentCaseIds)
  );
  assert.equal(assignments.get("table:public.courses"), "course-authoring-experience");
  assert.equal(assignments.get("function:public.create_course_for_actor_v1(p_actor_id uuid, p_title text, p_objective text, p_request_id text, p_session_id uuid, p_creation_generation uuid)"), "course-authoring-experience");
  for (const object of [
    "table:private.course_creation_fences",
    "rls:private.course_creation_fences=enabled",
    "constraint:private.course_creation_fences/course_creation_fences_actor_id_fkey[foreign_key]",
    "constraint:private.course_creation_fences/course_creation_fences_pkey[primary_key]",
    "index:private.course_creation_fences/course_creation_fences_pkey",
    "function:private.course_creation_generation_v1(p_actor_id uuid, p_session_id uuid, p_creation_generation uuid, p_preparing boolean)",
    "function:public.get_course_creation_generation_for_actor_v1(p_actor_id uuid, p_session_id uuid)"
  ]) assert.equal(assignments.get(object), "course-shared-transports", object);
  assert.equal(
    assignments.get(
      "function:public.discover_course_part_materialization_receipts_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_authoring_part_id uuid, p_limit integer, p_cursor text)"
    ),
    "course-authoring-experience"
  );
  assert.equal(assignments.get("function:public.set_course_content_review_v1(p_course_id uuid, p_target_kind text, p_target_id text, p_expected_basis_hash text, p_reviewed boolean, p_request_id text)"), "course-authoring-experience");
  for (const signature of [
    "private.apply_course_design_settings_core_v3(p_actor_id uuid, p_course_id uuid, p_expected_course_revision bigint, p_command jsonb, p_request_id text, p_request_hash text, p_channel text)",
    "private.course_structure_dependency_issues_v1(p_course_id uuid)",
    "private.remap_course_structure_content_v1(p_type text, p_content jsonb, p_id_map jsonb)",
    "public.mutate_course_structure_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_expected_revision bigint, p_expected_plan_version bigint, p_command jsonb, p_request_id text)",
    "public.reorder_course_study_units_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_expected_revision bigint, p_microsequence_id text, p_study_unit_ids jsonb, p_request_id text)",
    "private.course_review_plan_source_fingerprint_v1(p_course_id uuid)",
    "public.get_owned_course_review_plan_for_actor_v2(p_actor_id uuid, p_course_id uuid, p_expected_revision bigint, p_explanation_ids text[], p_if_none_match text)"
  ]) assert.equal(assignments.get(`function:${signature}`), "course-authoring-experience", signature);
  for (const object of [
    "table:private.course_observation_bases",
    "table:private.course_observation_targets",
    "rls:private.course_observation_targets=enabled",
    "function:private.course_observation_files_v1(p_course_id uuid, p_kind text, p_id text)",
    "function:private.course_observation_text_basis_hash_v1(p_course uuid, p_kind text, p_id text)",
    "function:public.get_course_observation_comparison_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_annotation_id uuid, p_target_kind text, p_target_id text, p_expected_annotation_version bigint, p_expected_target_set_version bigint)",
    "constraint:private.course_anchored_annotations/course_anchored_annotations_state_v3[check]"
  ]) assert.equal(assignments.get(object), "course-anchored-annotations", object);
  for (const object of [
    "function:public.record_course_ai_inspection_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_target_kind text, p_target_id text, p_expected_basis_hash text, p_report jsonb, p_request_id text)",
    "function:private.complete_course_ai_inspection_report_v1(p_report jsonb)",
    "function:public.get_course_ai_inspection_receipt_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_target_kind text, p_target_id text, p_expected_basis_hash text, p_report jsonb, p_request_id text)",
    "function:private.assert_course_practice_authoring_v1(p_course_id uuid, p_upserts jsonb)",
    "function:private.valid_explanation_reconciliation_v1(v jsonb)",
    "function:private.prepare_incremental_course_part_v1(p_course_id uuid, p_part_id uuid, p_units jsonb, p_placements jsonb, p_complete boolean, p_targets jsonb)",
    "trigger:private.course_entities/count_course_editorial_intervention_v1",
    "trigger:private.course_entities/course_ai_inspection_guard"
  ]) assert.equal(assignments.get(object), "course-authoring-experience", object);
  assert.equal(assignments.get("function:public.get_course_explanation_citations_v1(p_course_id uuid, p_expected_revision bigint, p_microsequence_id text)"), "course-source-provenance");
  assert.equal(assignments.get("table:private.course_media"), "course-audio-media");
  assert.equal(assignments.get("function:public.copy_course_for_actor_v1(p_actor_id uuid, p_source_course_id uuid, p_expected_source_revision bigint, p_title text, p_confirmed boolean, p_request_id text, p_requested_at timestamp with time zone, p_session_id uuid, p_creation_generation uuid)"), "course-independent-copy");
  assert.equal(
    assignments.get("table:private.course_sources"),
    "course-source-provenance"
  );
  assert.equal(
    assignments.get("table:private.course_source_pdf_upload_intents"),
    "course-source-provenance"
  );
  assert.equal(
    assignments.get(
      "function:private.apply_course_source_attribution_v2(p_course_id uuid, p_target_kind text, p_target_id text, p_expected_target_version bigint, p_links jsonb, p_explicit_target_hash text)"
    ),
    "course-source-provenance"
  );
  assert.equal(
    assignments.get("table:private.course_access_grant_rate_limits"),
    "current-data-lifecycle"
  );
  assert.equal(
    assignments.get("table:private.course_anchored_annotations"),
    "course-anchored-annotations"
  );
  assert.equal(
    assignments.get("table:public.course_personal_states"),
    "study-course-experience"
  );
  assert.equal(
    assignments.get("table:public.person_profiles"),
    "person-profile-and-course-access"
  );
  assert.equal(
    assignments.get("function:public.get_aralearn_runtime_manifest()"),
    "didactic-component-runtime"
  );
  assert.equal(
    assignments.get("function:public.aralearn_mcp_access_token_hook(event jsonb)"),
    "course-shared-transports"
  );
  assert.equal(inventory.objects.some(({ object }) => object.includes("authoring_action_oauth")), false);
  assert.equal(assignments.get("function:private.course_declared_support_v1(p_course_id uuid, p_reading jsonb)"),
    "course-authoring-experience");
});

test("o registro acompanha o editor direto, a observação no Estudo, os diálogos e o MCP restrito", async () => {
  const current = await registry();
  const byId = new Map(current.cases.map((caseRecord) => [caseRecord.id, caseRecord]));
  const paths = (caseId, field) => byId.get(caseId)[field].map(({ path: value }) => value);

  assert.ok(paths("course-authoring-experience", "ui").includes("src/study/CourseStudyScreen.js"));
  assert.ok(paths("course-authoring-experience", "ui").includes("src/study/CourseStudyApplication.js"));
  assert.ok(paths("course-authoring-experience", "visibleEffects").includes("src/study/CourseStudyApplication.js"));
  assert.equal(paths("course-authoring-experience", "ui").some((value) =>
    value.includes("CourseAuthoringSurface")), false);

  const annotationUi = paths("course-anchored-annotations", "ui");
  assert.ok(annotationUi.includes("src/study/CourseStudyApplication.js"));
  assert.ok(annotationUi.includes("src/ui/renderStudyUnitObservationSheet.js"));
  assert.equal(annotationUi.some((value) => /CourseObservationsPanel|courseAuthoringObservationQueue/u.test(value)), false);

  const research = byId.get("course-authoring-research");
  assert.equal(research.classification, "mcp");
  assert.deepEqual(research.ui, []);
  assert.deepEqual(research.visibleEffects, []);
  assert.deepEqual(research.objects.mcpTools, ["comparar_cursos", "exportar_autoria"]);

  assert.ok(paths("person-profile-and-course-access", "ui").includes("src/ui/CourseSharingDialog.js"));
  assert.ok(byId.get("person-profile-and-course-access").ui.some(({ path: value, token }) =>
    value === "public/main.js" && token === "A personalização dos cursos ainda não está disponível."));
  assert.ok(paths("course-audio-media", "ui").includes("src/ui/CourseFilesDialog.js"));
  assert.ok(paths("course-source-provenance", "ui").includes("src/ui/CourseFilesDialog.js"));

  const manifest = JSON.parse(await readFile(
    path.join(repositoryRoot, "supabase/runtime-manifest.json"),
    "utf8"
  ));
  const registeredFeatures = current.cases.flatMap((caseRecord) =>
    caseRecord.objects?.manifestFeatures || []
  ).toSorted();
  assert.deepEqual(registeredFeatures, manifest.requiredFeatures.toSorted());
  assert.ok(registeredFeatures.includes("course-study-destinations-v1"));
  assert.equal(registeredFeatures.includes("authoring-preference-profiles-v1"), false);
  assert.match(byId.get("course-shared-transports").justification, /49 tarefas/u);
});

test("o inventário de 20261219 retira parâmetros pessoais e exige as três verificações de parecer", async () => {
  const inventory = JSON.parse(await readFile(databaseInventoryPath, "utf8"));
  const objects = new Set(inventory.objects.map(({ object }) => object));
  const removed = [
    "constraint:private.authoring_process_preferences/authoring_process_preferences_owner_id_fkey[foreign_key]",
    "constraint:private.authoring_process_preferences/authoring_process_preferences_pkey[primary_key]",
    "constraint:private.authoring_process_preferences/authoring_process_preferences_preferences_check[check]",
    "constraint:private.authoring_process_preferences/authoring_process_preferences_revision_check[check]",
    "constraint:private.authoring_profiles/authoring_profiles_name_check[check]",
    "constraint:private.authoring_profiles/authoring_profiles_owner_id_fkey[foreign_key]",
    "constraint:private.authoring_profiles/authoring_profiles_pkey[primary_key]",
    "constraint:private.authoring_profiles/authoring_profiles_preferences_check[check]",
    "constraint:private.authoring_profiles/authoring_profiles_revision_check[check]",
    "function:private.authoring_profile_payload_v1(p_profile private.authoring_profiles)",
    "function:private.default_authoring_process_preferences_v1()",
    "function:private.mutate_authoring_profile_v1(p_actor_id uuid, p_profile_id uuid, p_expected_revision bigint, p_name text, p_preferences jsonb, p_request_id text, p_request_hash text, p_delete boolean)",
    "function:private.normalize_authoring_process_preferences_v1(p_preferences jsonb)",
    "function:private.normalize_authoring_profile_preferences_v1(p_preferences jsonb)",
    "function:public.apply_course_authoring_profile_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_expected_course_revision bigint, p_profile_id uuid, p_profile_revision bigint, p_exception_policy jsonb, p_request_id text, p_request_hash text, p_channel text)",
    "function:public.delete_authoring_profile_for_actor_v1(p_actor_id uuid, p_profile_id uuid, p_expected_revision bigint, p_request_id text, p_request_hash text)",
    "function:public.get_authoring_process_preferences_for_actor_v1(p_actor_id uuid)",
    "function:public.list_authoring_profiles_for_actor_v1(p_actor_id uuid)",
    "function:public.preview_course_authoring_profile_for_actor_v1(p_actor_id uuid, p_course_id uuid, p_expected_course_revision bigint, p_profile_id uuid, p_profile_revision bigint)",
    "function:public.save_authoring_process_preferences_for_actor_v1(p_actor_id uuid, p_expected_revision bigint, p_preferences jsonb, p_request_id text)",
    "function:public.save_authoring_profile_for_actor_v1(p_actor_id uuid, p_profile_id uuid, p_expected_revision bigint, p_name text, p_preferences jsonb, p_request_id text, p_request_hash text)",
    "index:private.authoring_process_preferences/authoring_process_preferences_pkey",
    "index:private.authoring_profiles/authoring_profiles_owner_name_v1",
    "index:private.authoring_profiles/authoring_profiles_pkey",
    "rls:private.authoring_process_preferences=forced",
    "rls:private.authoring_profiles=forced",
    "table:private.authoring_process_preferences",
    "table:private.authoring_profiles"
  ];
  const added = [
    "function:private.course_ai_inspection_request_v1(p_actor_id uuid, p_course_id uuid, p_target_kind text, p_target_id text, p_expected_basis_hash text, p_report jsonb, p_request_id text, OUT request_digest text, OUT replay jsonb)",
    "function:private.current_course_ai_inspection_v1(p_inspection jsonb, p_hash text)",
    "function:private.require_course_ai_inspection_match_v1(p_state jsonb, p_expected_basis_hash text, p_report jsonb, p_receipt_state jsonb)"
  ];
  for (const object of added) assert.equal(objects.has(object), true, object);
  assert.equal(removed.length, 28);
  for (const object of removed) assert.equal(objects.has(object), false, object);
  assert.equal(inventory.objects.length, 849);
});

test("o workflow compara o inventário completo logo após reconstruir o banco", async () => {
  const workflow = await readFile(
    path.join(repositoryRoot, ".github/workflows/validacao.yml"),
    "utf8"
  );
  const resetIndex = workflow.indexOf("npx --yes supabase@2.115.0 db reset");
  const parityIndex = workflow.indexOf("- name: Conferir paridade vertical no banco real");
  const lintIndex = workflow.indexOf("- name: Conferir o lint do banco");
  assert.ok(resetIndex >= 0 && parityIndex > resetIndex && lintIndex > parityIndex);
  for (const token of [
    "c.relkind in ('r', 'p', 'v', 'm')",
    "pg_get_function_identity_arguments(p.oid)",
    "from pg_index x",
    "from pg_constraint k",
    "from pg_trigger t",
    "from pg_policy p",
    "c.relforcerowsecurity",
    "from storage.buckets",
    "--database-inventory -"
  ]) {
    assert.ok(workflow.includes(token), `consulta ausente no workflow: ${token}`);
  }
});

test("o audit rejeita um objeto de backend órfão", async () => {
  const databaseInventory = await registeredDatabaseObjects();
  databaseInventory.push("function:public.backend_orfao_v1()");
  const findings = await auditVerticalParity({
    repositoryRoot,
    databaseInventory
  });
  assert.ok(findings.some((finding) => finding.includes(
    "objeto de banco real novo sem registro exato: function:public.backend_orfao_v1()"
  )));
});

test("um objeto novo falha mesmo quando combina com um prefixo já classificado", async () => {
  const databaseInventory = await registeredDatabaseObjects();
  const matchingExistingPrefix = "table:private.course_revision_nova_sombra";
  databaseInventory.push(matchingExistingPrefix);
  const findings = await auditVerticalParity({ repositoryRoot, databaseInventory });
  assert.ok(findings.includes(
    `objeto de banco real novo sem registro exato: ${matchingExistingPrefix}.`
  ));
});

test("uma função privada nova não é aceita pelo seletor auxiliar genérico", async () => {
  const databaseInventory = await registeredDatabaseObjects();
  const matchingInternalPattern = "function:private.authoring_auxiliar_fantasma_v1()";
  databaseInventory.push(matchingInternalPattern);
  const findings = await auditVerticalParity({ repositoryRoot, databaseInventory });
  assert.ok(findings.includes(
    `objeto de banco real novo sem registro exato: ${matchingInternalPattern}.`
  ));
});

test("índice, restrição, trigger, policy e estado RLS novos exigem revisão explícita", async () => {
  const registered = await registeredDatabaseObjects();
  const currentRls = registered.find((object) => object.startsWith("rls:public.courses="));
  const alternateRls = ["disabled", "enabled", "forced"]
    .map((state) => `rls:public.courses=${state}`)
    .find((object) => object !== currentRls);
  const additions = [
    "index:public.courses/courses_indice_fantasma",
    "constraint:public.courses/courses_check_fantasma[check]",
    "trigger:public.courses/courses_trigger_fantasma",
    "policy:public.courses/courses_policy_fantasma",
    alternateRls
  ];
  for (const object of additions) {
    const databaseInventory = [...registered];
    databaseInventory.push(object);
    const findings = await auditVerticalParity({ repositoryRoot, databaseInventory });
    assert.ok(findings.includes(
      `objeto de banco real novo sem registro exato: ${object}.`
    ));
  }
});

test("o catch-all interno não toma estruturas filhas de um caso primário", () => {
  const syntheticRegistry = {
    cases: [
      {
        id: "course-use",
        objects: { databasePatterns: ["^table:public\\.courses$"] }
      },
      {
        id: "legacy-removal",
        objects: {
          databaseInternalPatterns: [
            "^(?:table|view|materialized_view|function|bucket|index|constraint|trigger|policy|rls):.+$"
          ]
        }
      }
    ]
  };
  const databaseObjects = [
    "table:public.courses",
    "index:public.courses/courses_pkey",
    "constraint:public.courses/courses_pkey[primary_key]",
    "trigger:public.courses/courses_touch",
    "policy:public.courses/courses_select",
    "rls:public.courses=enabled"
  ];
  const { findings, inventory } = buildExactDatabaseInventory(
    syntheticRegistry,
    databaseObjects
  );
  assert.deepEqual(findings, []);
  assert.deepEqual(
    inventory.objects.map((entry) => entry.caseId),
    databaseObjects.toSorted().map(() => "course-use")
  );
});

test("a regeneração recusa tabela sem estado RLS explícito", () => {
  const { findings } = buildExactDatabaseInventory({
    cases: [{
      id: "course-use",
      objects: { databasePatterns: ["^table:public\\.courses$"] }
    }]
  }, ["table:public.courses"]);
  assert.ok(findings.includes(
    "Inventário regenerado do banco: table:public.courses deve possuir exatamente um estado RLS; encontrados 0."
  ));
});

test("o audit rejeita um consumidor de interface inexistente", async () => {
  const changedRegistry = await registry();
  changedRegistry.cases[0].ui[0] = {
    path: "src/ui/ConsumidorInexistente.js",
    token: "data-action=\"open-course\""
  };
  const findings = await auditVerticalParity({
    repositoryRoot,
    registry: changedRegistry
  });
  assert.ok(findings.some((finding) => finding.includes(
    "arquivo inexistente (src/ui/ConsumidorInexistente.js)"
  )));
});
