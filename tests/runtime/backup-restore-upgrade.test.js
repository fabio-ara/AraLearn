import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import { pendingUpgradeMigrations, normalizeApplicationSchemaDump, contextualUpgradeStages, assertContextualPreservation,
  assertCurrentAuthoringRestoration, assertPreservedCourseState,
  orderCourseBackupRestoreList } from "../../scripts/verifyBackupRestoreUpgrade.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = fs.readFileSync(path.join(
  repositoryRoot, "scripts", "verifyBackupRestoreUpgrade.mjs"
), "utf8");
const fixture = fs.readFileSync(path.join(
  repositoryRoot,
  "tests",
  "fixtures",
  "restore",
  "course-source-current-state-before-cut.sql"
), "utf8");
const currentAuthoringFixture = fs.readFileSync(path.join(
  repositoryRoot,
  "tests",
  "fixtures",
  "restore",
  "current-authoring-retained-bases.sql"
), "utf8");

test("#274 restauração usa apenas contêineres e bancos descartáveis", () => {
  assert.match(script, /docker[\s\S]+commit[\s\S]+--no-pause/u);
  assert.match(script, /timeout: 10 \* 60_000/u);
  assert.match(script, /aralearn_restore_source_/u);
  assert.match(script, /aralearn_restore_target_/u);
  assert.match(script, /resetPostgresDatabase\(target\)/u);
  assert.match(script, /pg_dump/u);
  assert.match(script, /pg_restore/u);
  assert.match(script, /finally\s*\{[\s\S]+"rm", "-f", "-v"/u);
  assert.match(script, /"image", "rm", "-f"/u);
  assert.doesNotMatch(script, /--linked|db reset|supabase stop/u);
});

test("sondagem do Postgres não depende de docker inspect e classifica timeout do daemon", () => {
  const command = script.slice(script.indexOf("function command("), script.indexOf("function insideRepository("));
  const wait = script.slice(script.indexOf("async function waitForPostgres("), script.indexOf("async function startDisposableContainer("));
  assert.match(command, /allowFailure[\s\S]+timedOut: result\.error\.code === "ETIMEDOUT"/u);
  assert.match(wait, /"exec", container, "psql"/u);
  assert.ok(wait.includes("current_setting('listen_addresses') <> ''"),
    "uma sessão local no servidor transitório não basta para iniciar a restauração");
  assert.doesNotMatch(wait, /"inspect"/u);
  assert.match(wait, /maxConsecutiveTimeouts = 8/u);
  assert.match(script, /Docker Desktop expirou ao verificar o contêiner Supabase de origem/u);
});

test("#307 restauração preserva o checkpoint histórico e continua até o manifesto corrente", () => {
  const cut = script.indexOf("20260902044404_cut_legacy_authoring_runtime.sql");
  const actionOrigin = script.indexOf(
    "20260902123759_drop_legacy_chat_openai_action_origin.sql"
  );
  const focalCorrection = script.indexOf(
    "20260902160602_preserve_course_design_on_focal_mcp_corrections.sql"
  );
  const analyticsApplicability = script.indexOf(
    "20260902180219_count_expository_parameter_usage_in_analytics.sql"
  );
  const actionCallback = script.indexOf(
    "20260902234800_bind_real_chatgpt_action_callback.sql"
  );
  const pdfLifecycleHardening = script.indexOf(
    "20260903025658_harden_course_source_pdf_lifecycle.sql"
  );
  assert.ok(cut >= 0 && actionOrigin > cut && focalCorrection > actionOrigin &&
    analyticsApplicability > focalCorrection && actionCallback > analyticsApplicability &&
    pdfLifecycleHardening > actionCallback);
  assert.match(script, /values\.migrations\.push\(\.\.\.defaultMigrations\)/u);
  assert.match(script, /const preCutMigrations = migrationsBefore\(resolved\.migrations\[0\]\)/u);
  assert.match(script, /applyMigrationFiles\([\s\S]+pre-cut-migrations-/u);
  assert.match(script, /\(\?:001\|\\d\{14\}\)/u);
  assert.match(script, /cloneDatabase\(resolved\.sourceContainer, source\)/u);
  assert.match(script, /resetDisposableApplicationState\(source, resolved\.migrations\[0\]\)/u);
  assert.match(script, /drop schema if exists private cascade/u);
  assert.match(script, /drop schema if exists public cascade/u);
  assert.match(script, /create schema if not exists supabase_migrations[\s\S]+create table if not exists supabase_migrations\.schema_migrations/u);
  assert.match(script, /where schemaname='storage'/u);
  assert.match(script, /delete from supabase_migrations\.schema_migrations/u);
  assert.match(script, /applyMigrationFiles\(restored, stages\.beforeContextual/u);
  assert.match(script, /applyMigrationFiles\(restored, stages\.contextual/u);
  assert.match(script, /state\.migrationRevision, expectedManifestRevision/u);
  assert.match(script, /applyMigrationFiles\(restored, resolved\.migrations/u);
  assert.match(script, /assertAfterState\(after\.state, migrationNames\.at\(-1\)/u);
  assert.match(script, /aralearn\.backup-restore-upgrade-proof\.v3/u);
});

test("convergência exige políticas válidas nos dois escopos após atravessar as migrations", () => {
  const functionSource = script.slice(script.indexOf("export function verifyApplicationConvergence("),
    script.indexOf("export async function verifyBackupRestoreUpgrade(")).replace("export function", "function");
  const restoredPolicies = { total: 2, invalid: 0, scopes: ["course", "didactic_microsequence"] };
  const context = vm.createContext({ assert, Buffer,
    applicationSchemaDump: () => "synthetic-identical-schema",
    componentPolicyIntegritySql: "policy-integrity-query",
    queryJson: (container, sql) => sql === "policy-integrity-query"
      ? (container === "clean" ? { total: 0, invalid: 0, scopes: [] } : restoredPolicies)
      : sql.includes("publicTableSelect") ? vm.runInContext(`({
          publicTableSelect: false,
          privateTableSelect: false,
          authenticatedCourseRpc: true,
          serviceRetentionRpc: true,
          authenticatedRetentionRpc: false
        })`, context)
      : sql.includes("get_aralearn_runtime_manifest") ? {} : { parameters: [], components: {} },
    compareRuntimeManifest: () => {}, readAppliedRevisions: () => [],
    createHash: () => ({ update: () => ({ digest: () => "synthetic-hash" }) }) });
  vm.runInContext(functionSource, context);
  assert.doesNotThrow(() => context.verifyApplicationConvergence("clean", "restored", {}));
  restoredPolicies.invalid = 1;
  assert.throws(() => context.verifyApplicationConvergence("clean", "restored", {}), /políticas persistidas inválidas/u);
  restoredPolicies.invalid = 0;
  restoredPolicies.scopes = ["course"];
  assert.throws(() => context.verifyApplicationConvergence("clean", "restored", {}), /curso e microssequência preenchidas/u);
});

test("preparação histórica clona somente schema, mas a restauração do backup permanece integral", async () => {
  const calls = [];
  const context = vm.createContext({
    resetPostgresDatabase: async (target) => calls.push(["reset", target]),
    pipeProcesses: async (...args) => calls.push(structuredClone(args)),
    orderCourseBackupRestoreList,
    command: (...args) => { calls.push(structuredClone(args)); return { stdout: "; historical archive\n" }; }
  });
  const clone = script.slice(script.indexOf("async function cloneDatabase("),
    script.indexOf("function resetDisposableApplicationState("));
  const restore = script.slice(script.indexOf("async function restoreBackupFile("),
    script.indexOf("function copyAndApply("));
  vm.runInContext(`${clone}\n${restore}`, context);
  await context.cloneDatabase("local-current", "synthetic-history");
  assert.deepEqual(calls[0], ["reset", "synthetic-history"]);
  assert.ok(calls[1][1].includes("--schema-only"));
  assert.ok(calls[1][3].includes("--exit-on-error"));
  calls.length = 0;
  await context.restoreBackupFile("synthetic-history", "/tmp/proof.dump", "restored-proof");
  assert.deepEqual(calls[0], ["docker", ["exec", "synthetic-history", "pg_restore", "--list", "/tmp/proof.dump"]]);
  assert.deepEqual(calls[1], ["reset", "restored-proof"]);
  assert.deepEqual(calls[2], ["docker", ["exec", "-i", "restored-proof", "sh", "-c", "cat > /tmp/aralearn-restore-order.list"],
    { input: "; historical archive\n" }]);
  assert.deepEqual(calls[3], ["docker", ["exec", "synthetic-history", "cat", "/tmp/proof.dump"],
    "docker", ["exec", "-i", "restored-proof", "sh", "-c", "cat > /tmp/aralearn-restore.dump"]]);
  assert.deepEqual(calls[4], ["docker", ["exec", "restored-proof", "pg_restore", "-U", "supabase_admin", "-d", "postgres",
    "--no-owner", "--exit-on-error", "--use-list=/tmp/aralearn-restore-order.list", "/tmp/aralearn-restore.dump"]]);
  const proof = script.slice(script.indexOf("export async function verifyBackupRestoreUpgrade("));
  assert.match(proof, /"pg_dump"[\s\S]*?"-Fc", "--no-owner", "-f", backupPath/u);
  assert.doesNotMatch(proof, /--schema-only|--exclude-table-data|--disable-triggers/u);
});

test("restauração carrega catálogo antes dos três CHECKs consumidores sem omitir ou alterar itens do arquivo", () => {
  const lines = ["; archive header", "1; 2615 1 SCHEMA - private postgres", "2; 1259 2 TABLE private authoring_profiles postgres",
    "3; 0 3 TABLE DATA private authoring_process_preferences postgres", "4; 0 4 TABLE DATA private authoring_profiles postgres",
    "5; 0 5 TABLE DATA private course_design_parameter_assignments postgres",
    "6; 0 6 TABLE DATA private course_design_parameter_definitions postgres",
    "7; 2606 7 CONSTRAINT private authoring_profiles preferences_check postgres", ""];
  for (const newline of ["\n", "\r\n"]) {
    const archive = lines.join(newline);
    const ordered = orderCourseBackupRestoreList(archive);
    assert.deepEqual(ordered.split(newline), [...lines.slice(0, 3), lines[6], ...lines.slice(3, 6), ...lines.slice(7)]);
    assert.deepEqual(ordered.split(newline).sort(), archive.split(newline).sort());
    assert.equal(orderCourseBackupRestoreList(ordered), ordered);
    assert.throws(() => orderCourseBackupRestoreList(lines.filter((_, index) => index !== 6).join(newline)), /catálogo/u);
    assert.throws(() => orderCourseBackupRestoreList([...lines, lines[6]].join(newline)), /catálogo/u);
  }
  assert.equal(orderCourseBackupRestoreList("; old archive\n"), "; old archive\n");
});

test("história pré-corte é registrada pela cadeia reaplicada, incluindo migration 001", () => {
  const calls = [];
  const context = vm.createContext({ path, command: (...args) => calls.push(structuredClone(args)),
    migrationDirectory: "/repo/supabase/migrations" });
  const apply = script.slice(script.indexOf("function applyMigrationFiles("),
    script.indexOf("export function orderCourseBackupRestoreList("));
  const record = script.slice(script.indexOf("function migrationRecordSql("),
    script.indexOf("function queryJson("));
  vm.runInContext(`${apply}\n${record}`, context);
  const names = ["001_initial.sql", "20260901000000_checkpoint.sql"];
  context.applyMigrationFiles("synthetic-history", names, "/tmp/history");
  assert.equal(calls.length, 2);
  const driver = calls[1][2].input;
  assert.ok(calls[1][1].includes("ON_ERROR_STOP=1"));
  assert.ok(driver.indexOf("\\i /tmp/history/001_initial.sql") < driver.indexOf("values('001',null,'initial')"));
  assert.ok(driver.indexOf("values('001',null,'initial')") < driver.indexOf("\\i /tmp/history/20260901000000_checkpoint.sql"));
  assert.ok(driver.indexOf("\\i /tmp/history/20260901000000_checkpoint.sql") < driver.indexOf("values('20260901000000',null,'checkpoint')"));
  assert.throws(() => context.migrationRecordSql("001bad_invalid.sql"), /Migration final inválida/u);
});

test("#307 upgrade ordena todas as migrations pendentes e repetir a seleção não reaplica SQL", () => {
  const first = "20260903025658_checkpoint.sql";
  const middle = "20260905094108_preservation.sql";
  const last = "20260905162000_current.sql";
  const names = [last, first, middle];
  assert.deepEqual(pendingUpgradeMigrations(names, first, "20260905162000"), [middle, last]);
  assert.deepEqual(pendingUpgradeMigrations(names, first, "20260905162000", ["20260905162000"]), [middle]);
  assert.deepEqual(pendingUpgradeMigrations(names, first, "20260905162000", [
    "20260903025658", "20260905094108", "20260905162000"
  ]), []);
});

test("#307 upgrade recusa manifesto divergente, origem ausente e histórias malformadas", () => {
  const first = "20260903025658_checkpoint.sql";
  const last = "20260905162000_current.sql";
  for (const args of [
    [[first, last], first, "20260903025658"],
    [[first, last], first, "20260906162000"],
    [[last], first, "20260905162000"],
    [[first, last, last], first, "20260905162000"],
    [[first, last, "20260905162000_duplicate.sql"], first, "20260905162000"],
    [[first, "../../outside.sql"], first, "20260905162000"],
    [[first, last], first, "20260905162000", ["20260906162000"]],
    [[first, last], first, "20260905162000", [null]]
  ]) assert.throws(() => pendingUpgradeMigrations(...args), TypeError);
});

test("#274 fixture cobre estado útil e resíduos encerrados para o corte", () => {
  for (const object of [
    "course_instructional_plans",
    "course_instructional_plan_items",
    "course_authoring_parts",
    "course_design_parameter_changes",
    "course_authoring_part_materializations",
    "course_authoring_part_materialization_steps",
    "course_source_revisions",
    "course_source_anchor_revisions",
    "course_source_attributions",
    "course_source_attachments",
    "course_source_pdf_upload_intents",
    "course_source_pdf_delete_intents",
    "course_anchored_annotations",
    "course_change_receipts"
  ]) assert.match(fixture, new RegExp(`(?:into|update) private\\.${object}`, "u"), object);
  assert.match(fixture, /'instructional_analysis_unit'/u);
  assert.match(fixture, /'evidence_requirement'/u);
  assert.match(fixture, /'active',1/u);
  assert.match(fixture, /'removed',2/u);
  assert.match(fixture, /'open',null,1/u);
  assert.match(fixture, /'resolved',now\(\)-interval '1 hour',2/u);
  assert.match(fixture, /restore\.receipt\.live/u);
  assert.match(fixture, /restore\.receipt\.expired/u);
  assert.match(fixture, /restore\.upload\.live/u);
  assert.match(fixture, /restore\.upload\.expired/u);
  assert.match(fixture, /repeat\('legacy-ref-',26\)\|\|'end'/u);
  assert.match(fixture, /'unresolved_legacy'/u);
  assert.match(fixture, /'legacy_reference'/u);
  assert.match(script, /importedLegacySource/u);
  assert.match(script, /citationPreserved/u);
  assert.match(script, /needs_verification/u);
  assert.match(script, /legacySourceEnums/u);
  assert.doesNotMatch(fixture, /(?:insert\s+into|update|delete\s+from) storage\./iu);
});

test("fixture corrente registra parecer completo nas seis dimensões da auditoria", () => {
  assert.match(currentAuthoringFixture, /"outcome":"consistent","findings":\[\],"checks":\[/u);
  for (const dimension of ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"]) {
    assert.match(currentAuthoringFixture, new RegExp(`"dimension":"${dimension}"`, "u"));
  }
});

test("#274 mede redução técnica e registra a fronteira do backup de Storage", () => {
  for (const measure of [
    "buckets", "storageObjectPolicies", "pdfStoragePolicies", "sourceTables",
    "sourceColumns", "sourceIndexes", "sourceConstraints", "sourceTriggers",
    "sourceFunctions"
  ]) assert.match(script, new RegExp(`'${measure}'`, "u"), measure);
  assert.match(script, /databaseBackupContainsMetadataOnly/u);
  assert.match(script, /objectRecoveryRequiresStorageBackup:\s*true/u);
});

test("reconstrução limpa simula ausência de grants automáticos e confere acesso por RPC", () => {
  const reset = script.slice(
    script.indexOf("function resetDisposableApplicationState("),
    script.indexOf("function migrationsBefore(")
  );
  assert.match(reset, /alter default privileges for role postgres\s+revoke all on tables from anon, authenticated, service_role/iu);
  assert.match(reset, /alter default privileges for role supabase_admin\s+revoke all on tables from anon, authenticated, service_role/iu);
  assert.match(reset, /set role postgres;[\s\S]+postgres_created[\s\S]+set role supabase_admin;[\s\S]+supabase_admin_created/u);
  assert.match(reset, /has_table_privilege\(role_value\.name, table_value\.name, privilege_value\.name\)/u);
  assert.match(reset, /Os grants default de tabela para API roles permanecem ativos/u);
  assert.ok(reset.indexOf("$default_acl_probe$") < reset.indexOf("delete from supabase_migrations.schema_migrations"));
  assert.match(script, /'publicTableSelect', exists/u);
  assert.match(script, /'privateTableSelect', has_table_privilege/u);
  assert.match(script, /'authenticatedCourseRpc', has_function_privilege/u);
  assert.match(script, /'serviceRetentionRpc', has_function_privilege/u);
  assert.match(script, /'authenticatedRetentionRpc', has_function_privilege/u);
  assert.match(script, /publicTableSelect: false,[\s\S]*privateTableSelect: false,[\s\S]*authenticatedCourseRpc: true,[\s\S]*serviceRetentionRpc: true,[\s\S]*authenticatedRetentionRpc: false/u);
});


test("comparação de instalação só remove o guard aleatório do pg_dump", () => {
  const sql = "CREATE TABLE public.example(id integer);\nGRANT SELECT ON public.example TO authenticated;\n";
  assert.equal(normalizeApplicationSchemaDump(`\\restrict abc123\r\n${sql}\\unrestrict abc123\r\n`), sql);
  assert.notEqual(normalizeApplicationSchemaDump(sql),
    normalizeApplicationSchemaDump(sql.replace("GRANT SELECT", "GRANT ALL")));
  assert.notEqual(normalizeApplicationSchemaDump(sql),
    normalizeApplicationSchemaDump(sql.replace("id integer", "id text")));
});


test("CHECK usa forma nativa só na definição e conserva mudança de predicado", () => {
  const expanded = "CHECK (((x >= 1) AND (x <= 64)))";
  const canonical = "CHECK (x >= 1 AND x <= 64)";
  const tail = `COMMENT ON TABLE example IS '${expanded}';\n`;
  const old = `    CONSTRAINT example_range ${expanded},\n${tail}`;
  const current = `    CONSTRAINT example_range ${canonical},\n${tail}`;
  assert.equal(normalizeApplicationSchemaDump(old, [{ identifier: "example_range",
    definition: expanded, canonical }]), current);
  assert.notEqual(normalizeApplicationSchemaDump(old, [{ identifier: "example_range",
    definition: expanded, canonical: canonical.replace("<= 64", "<= 63") }]), current);
  assert.throws(() => normalizeApplicationSchemaDump(tail, [{ identifier: "example_range",
    definition: expanded, canonical }]));
});

test("upgrade contextual insere dados completos na base real de #353 e só depois aplica o delta", () => {
  const boundary = "20260908105357_copyable_course_source_reader.sql";
  const before = "20260907222912_shared_explanations_human_content_review.sql";
  const after = "20260909025232_contextual_content_review_access.sql";
  assert.deepEqual(contextualUpgradeStages([before, boundary, after]), { beforeContextual: [before, boundary], contextual: [after] });
  for (const tail of [[before, after], [before, boundary], [after, boundary], [boundary, boundary, after], ["../outside.sql", boundary, after]]) {
    assert.throws(() => contextualUpgradeStages(tail), TypeError);
  }
  const names = fs.readdirSync(path.join(repositoryRoot, "supabase/migrations"));
  const manifest = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "supabase/runtime-manifest.json"), "utf8"));
  const historical = "20260903025658_harden_course_source_pdf_lifecycle.sql";
  const tail = pendingUpgradeMigrations(names, historical, manifest.schemaRevision);
  const stages = contextualUpgradeStages(tail);
  assert.deepEqual([...stages.beforeContextual, ...stages.contextual], tail);
  assert.equal(stages.beforeContextual.at(-1), boundary);
  assert.equal(stages.contextual.at(-1).slice(0, 14), manifest.schemaRevision);
  const applyBase = script.indexOf("applyMigrationFiles(restored, stages.beforeContextual");
  const seed = script.indexOf("copyAndApply(restored, contextualFixture");
  const snapshot = script.indexOf("const contextualBefore = queryJson(restored, contextualStateSql)");
  const applyDelta = script.indexOf("applyMigrationFiles(restored, stages.contextual");
  assert.ok(applyBase >= 0 && applyBase < seed && seed < snapshot && snapshot < applyDelta);
});

test("placeholder histórico permanece privado e incompleto, com acesso autoral preservado", () => {
  assert.match(fixture, /"title":"StudyUnit restaurada","components":\[\]/u);
  assert.match(script, /assert\.equal\(legacyReview\.visibility, "private"/u);
  assert.match(script, /assert\.equal\(legacyReview\.complete, false/u);
  assert.match(script, /assert\.equal\(legacyReview\.ownerReadable, true/u);
  assert.match(script, /assert\.equal\(legacyReview\.studentReadable, false/u);
  assert.doesNotMatch(script, /Upgrade bloqueou acervo anterior legível/u);
});

test("fixture contextual usa writers anteriores para fontes, revisão e versões de observação", () => {
  const contextual = fs.readFileSync(path.join(repositoryRoot, "tests/fixtures/restore/contextual-state-before-354.sql"), "utf8");
  assert.match(contextual, /max\(version\)[^;]*20260908105357/u);
  assert.match(contextual, /public\.execute_course_source_command_for_actor_v1/u);
  assert.match(contextual, /public\.approve_course_microsequence_content_v1/u);
  assert.match(contextual, /insert into auth\.sessions/u);
  assert.match(contextual, /public\.execute_course_anchored_annotation_command_for_actor_v1/u);
  for (const operation of ["create_anchored_annotation", "revise_anchored_annotation", "consider_anchored_annotation"]) assert.ok(contextual.includes(operation));
  assert.match(contextual, /'study_unit','unit-context-a',2,'open'/u);
  assert.match(contextual, /'study_unit','unit-context-b',5,'considered'/u);
  assert.match(contextual, /'didactic_microsequence','micro-context',4,'open'/u);
  assert.doesNotMatch(contextual, /(?:insert\s+into|update)\s+private\.course_anchored_annotations/iu);
  assert.doesNotMatch(contextual, /(?:insert\s+into|update|delete\s+from)\s+storage\./iu);
  assert.match(script, /normalizeCourseAnchoredAnnotationPage\(read\.observations\)/u);
  assert.match(script, /public\.get_owned_course_anchored_annotations_for_actor_v1/u);
  assert.match(script, /public\.list_course_entities_v1/u);
});

test("fixture respeita o CAS por operação e usa a versão confirmada pelo recibo", () => {
  const contextual = fs.readFileSync(path.join(repositoryRoot, "tests/fixtures/restore/contextual-state-before-354.sql"), "utf8");
  const calls = [...contextual.matchAll(/change:=public\.execute_course_anchored_annotation_command_for_actor_v1\('[^']+',\s*'[^']+',([^,]+),jsonb_build_object\('type','([^']+)'/gu)]
    .map((match) => ({ expectedCourseRevision: match[1].trim(), operation: match[2] }));
  assert.deepEqual(calls, [
    { expectedCourseRevision: "revision", operation: "create_anchored_annotation" },
    { expectedCourseRevision: "null", operation: "revise_anchored_annotation" },
    { expectedCourseRevision: "null", operation: "consider_anchored_annotation" }
  ]);
  assert.equal([...contextual.matchAll(/'expectedAnnotationVersion',annotation_version/gu)].length, 2);
  assert.equal([...contextual.matchAll(/annotation_version:=\(change#>>'\{annotation,annotationVersion\}'\)::bigint/gu)].length, 3);
  assert.equal([...contextual.matchAll(/revision:=\(change->>'courseRevision'\)::bigint/gu)].length, 3);
  assert.doesNotMatch(contextual, /'expectedAnnotationVersion',(?:version_number-1|last_revision)/u);
});

test("probe curto reutiliza a fixture, verifica o contrato atual e sempre desfaz a preparação", () => {
  const contextual = fs.readFileSync(path.join(repositoryRoot, "tests/fixtures/restore/contextual-state-before-354.sql"), "utf8");
  const probe = fs.readFileSync(path.join(repositoryRoot, "tests/fixtures/restore/contextual-state-current-probe.sql"), "utf8");
  assert.match(probe, /\\set contextual_current_probe true/u);
  assert.match(probe, /\\ir contextual-state-before-354\.sql/u);
  assert.match(contextual, /\\if :\{\?contextual_current_probe\}\s*\\else\s*\\set contextual_current_probe false/u);
  const branch = contextual.slice(contextual.indexOf("do $current_probe$"), contextual.indexOf("-- Declaração exclusivamente sintética pelo RPC protegido anterior"));
  for (const name of ["course_content_complete_v1", "course_change_receipts", "execute_course_anchored_annotation", "aralearn.course-anchored-annotation-receipt.v1", "get_owned_course_anchored_annotations_for_actor_v1"]) assert.ok(branch.includes(name));
  assert.doesNotMatch(contextual + fs.readFileSync(path.join(repositoryRoot, "scripts/verifyBackupRestoreUpgrade.mjs"), "utf8"),
    /course_anchored_annotation_(?:events|receipts)|observationEvents/u, "O corte vigente eliminou eventos e unificou os recibos.");
  assert.match(branch, /'historicalReviewExercised',false/u);
  assert.match(branch, /rollback;\s*\\else/u);
  assert.doesNotMatch(branch, /commit;|approve_course_microsequence_content_v1/u);
  assert.ok(contextual.indexOf("begin;") < contextual.indexOf("insert into auth.users"));
  assert.equal([...contextual.matchAll(/\bcommit;/gu)].length, 1, "Só o ramo histórico do clone pode confirmar a fixture.");
});

function contextualState() {
  const owner = "74540000-0000-4000-8000-000000000001";
  const privateId = "74540000-0000-4000-8000-000000000101";
  const publicId = "74540000-0000-4000-8000-000000000102";
  const state = {
    courses: [{ id: privateId, visibility: "private", owner_id: owner, annotation_set_version: 11 }, { id: publicId, visibility: "public", owner_id: owner, annotation_set_version: 0 }],
    entities: Array.from({ length: 10 }, (_, index) => ({ entity_id: `entity-${index}`, version: 3, content: { title: "Conteúdo salvo", text: "Dado útil literal." } })),
    sources: [{ source_id: "source-private", citation_text: "Referência anterior." }, { source_id: "source-public" }],
    attributions: Array.from({ length: 4 }, (_, index) => ({ id: index })),
    sourceLinks: [{ source_id: "source-private", target: "micro-context" }],
    access: [{ course_id: privateId, user_id: "74540000-0000-4000-8000-000000000002" }],
    observations: [
      { id: "observation-a", target_kind: "study_unit", target_id: "unit-context-a", state: "open", version: 2, raw_text: "Pendente A" },
      { id: "observation-b", target_kind: "study_unit", target_id: "unit-context-b", state: "considered", version: 5, raw_text: "Pendente B" },
      { id: "observation-micro", target_kind: "didactic_microsequence", target_id: "micro-context", state: "open", version: 4, raw_text: "Observação anterior" }
    ],
    observationReceipts: [],
    reviews: [{ courseId: privateId, entityType: "microsequence", entityId: "micro-context", value: { approvedBasisHash: "a".repeat(64), approvedAt: "2026-09-08T23:00:00Z", approvedBy: owner } },
      { courseId: privateId, entityType: "study_unit", entityId: "unit-context-a", value: null }]
  };
  for (const observation of state.observations) {
    for (let version = 1; version <= observation.version; version += 1) {
      state.observationReceipts.push({ actor_id: owner, course_id: privateId, operation: "execute_course_anchored_annotation",
        result: { contract: "aralearn.course-anchored-annotation-receipt.v1", annotationId: observation.id,
          annotationVersion: version, annotationSetVersion: state.observationReceipts.length + 1, changed: true } });
    }
  }
  state.changeReceipts = [...structuredClone(state.observationReceipts),
    { actor_id: owner, course_id: privateId, operation: "execute_course_source_command", result: { changed: true } }];
  const after = structuredClone(state);
  for (const receipt of [...after.observationReceipts, ...after.changeReceipts]) {
    receipt.composition_revision_advanced = null;
  }
  after.observations.forEach(observation => { observation.target_set_version = 1; });
  after.reviews[0].value = { legacyMicrosequenceReview: structuredClone(state.reviews[0].value) };
  return { before: state, after };
}

test("comparação contextual aceita só as transformações explícitas da revisão e origem anteriores", () => {
  const { before, after } = contextualState();
  before.entities[0].created_origin = "gpt";
  before.entities[0].last_revision_origin = "human";
  after.entities[0].created_origin = "ai";
  after.entities[0].last_revision_origin = "human";
  assert.doesNotThrow(() => assertContextualPreservation(before, after));
  assert.ok(before.reviews[0].value.approvedBasisHash, "Comparação não altera o snapshot anterior.");
  for (const mutate of [
    (value) => { value.courses[0].visibility = "public"; },
    (value) => { value.entities[0].content.text = "Reescrito"; },
    (value) => { value.entities[0].created_origin = "gpt"; },
    (value) => { value.entities[0].last_revision_origin = "ai"; },
    (value) => { value.observations[0].state = "resolved"; },
    (value) => { value.observations[1].version += 1; },
    (value) => { value.observations[2].target_kind = "microsequence_explanation"; },
    (value) => { value.observations[0].raw_text = "Resumo sem o texto original"; },
    (value) => { value.reviews[0].value.legacyMicrosequenceReview.approvedAt = "2026-09-09T00:00:00Z"; },
    (value) => { value.reviews[1].value = { basisHash: "a".repeat(64) }; },
    (value) => { value.sources[0].citation_text = "Outra referência"; },
    (value) => { value.sourceLinks = []; },
    (value) => { value.access = []; },
    (value) => { value.courses[0].annotation_set_version = 10; },
    (value) => { value.observationReceipts.pop(); },
    (value) => { value.observationReceipts[0].composition_revision_advanced = true; },
    (value) => { value.changeReceipts.at(-1).composition_revision_advanced = false; },
    (value) => { delete value.changeReceipts[0].composition_revision_advanced; },
    (value) => { value.changeReceipts.at(-1).result.changed = false; }
  ]) {
    const changed = structuredClone(after);
    mutate(changed);
    assert.throws(() => assertContextualPreservation(before, changed), assert.AssertionError);
  }
  const empty = structuredClone(before);
  empty.observations = [];
  assert.throws(() => assertContextualPreservation(empty, empty), assert.AssertionError);
});

test("preservação histórica permite gpt para ai apenas nos dois campos de origem e mantém conteúdo e versões", () => {
  const before = { entities: [
    { entity_id: "old-ai", created_origin: "gpt", last_revision_origin: "gpt", version: 4, content: { title: "Texto literal", provider: "gpt" } },
    { entity_id: "human", created_origin: "human", last_revision_origin: null, version: 2, content: { title: "Decisão humana" } }
  ], sources: [{ origin: "author_provided", citation_text: "gpt é texto literal nesta referência." }] };
  const after = structuredClone(before);
  after.entities[0].created_origin = "ai";
  after.entities[0].last_revision_origin = "ai";
  assert.doesNotThrow(() => assertPreservedCourseState(before, after));
  assert.equal(before.entities[0].created_origin, "gpt", "A comparação não modifica a evidência anterior.");
  for (const mutate of [
    state => { state.entities[0].content.title = "Texto reescrito"; },
    state => { state.entities[0].content.provider = "ai"; },
    state => { state.entities[0].version++; },
    state => { state.entities[0].created_origin = "gpt"; },
    state => { state.entities[0].last_revision_origin = "provider"; },
    state => { state.entities[1].created_origin = "ai"; },
    state => { state.entities[1].last_revision_origin = "human"; },
    state => { state.sources[0].citation_text = "ai é texto literal nesta referência."; }
  ]) {
    const changed = structuredClone(after); mutate(changed);
    assert.throws(() => assertPreservedCourseState(before, changed), assert.AssertionError);
  }
});

test("backup atual detecta perda de bases compartilhadas, incidências, inspeção, intervenções e PDF retido", () => {
  const file = { bucket: "course-source-pdfs", path: "synthetic.pdf", hash: "e".repeat(64) };
  const before = {
    entities: [{ entity_id: "unit-context-a", editorial_interventions: { human: 1, ai: 1 },
      ai_inspection: { report: { outcome: "consistent", summary: "Parecer conservado.", findings: [] } } }],
    bases: ["study_unit", "microsequence_explanation"].map((kind, index) => ({ target_kind: kind,
      target_id: `target-${index}`, basis_hash: String(index).repeat(64), snapshot: { content: { title: "Base observada" }, files: [file] } })),
    targets: [{ target_kind: "study_unit", target_id: "target-0", basis_hash: "0".repeat(64), state: "pending" },
      { target_kind: "study_unit", target_id: "target-0", basis_hash: null, state: "cancelled", decision: { reason: "Decisão específica" } },
      ...Array.from({ length: 2 }, () => ({ target_kind: "microsequence_explanation", target_id: "target-1", basis_hash: "1".repeat(64), state: "pending" }))],
    files: [{ ...file, retained: true, current: false }], attachments: [{ status: "removed", storage_path: file.path }],
    observations: [{ raw_text: "Texto humano literal" }], receipts: [{ request_id: "current-inspection" }]
  };
  assert.doesNotThrow(() => assertCurrentAuthoringRestoration(before, structuredClone(before)));
  for (const mutate of [
    state => { state.bases[0].snapshot.content.title = "Base substituída"; },
    state => { state.targets[1].decision.reason = "Decisão substituída"; },
    state => { state.entities[0].ai_inspection = null; },
    state => { state.entities[0].editorial_interventions.human = 0; },
    state => { state.files[0].retained = false; },
    state => { state.attachments = []; },
    state => { state.observations[0].raw_text = null; },
    state => { state.receipts = []; }
  ]) {
    const after = structuredClone(before); mutate(after);
    assert.throws(() => assertCurrentAuthoringRestoration(before, after), assert.AssertionError);
  }
});
