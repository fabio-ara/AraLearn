import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { normalizeCourseContentInspection, normalizeCourseContentInspectionReport } from "../../src/domain/courseContentInspection.js";
import { normalizePedagogicalAudit, requirePedagogicalAuditConsistency } from "../../src/domain/coursePedagogicalAudit.js";
import { prepareLearnerReport } from "../../src/domain/courseLearnerPass.js";
import { normalizeCourseInspectionTriagePage } from "../../src/domain/courseInspectionTriage.js";
import { executeHumanCourseTask } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { createContentReviewReference } from "../../supabase/functions/_shared/aralearn-authoring/courseContentReviewReference.js";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const COURSE = "20000000-0000-4000-8000-000000000001";
const ATTRIBUTION = "30000000-0000-4000-8000-000000000001";
const migration = name => fs.readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const RECEIPT_MIGRATION = "20260928094500_compact_ai_inspection_receipts.sql";
function functionSql(source, name) {
  const start = source.search(new RegExp(`create(?: or replace)? function ${name.replaceAll(".", "\\.")}\\(`, "iu"));
  assert.ok(start >= 0);
  const body = source.slice(start);
  const end = /\$function\$\s*;/u.exec(body);
  assert.ok(end);
  return body.slice(0, end.index + end[0].length);
}
const legacyReport = { summary: "Inspeção do conteúdo e correspondência das fontes realizada.", outcome: "consistent", findings: [],
  checks: ["alignment", "evidence", "representation", "feedback", "sufficiency"].map(dimension => ({
    dimension, result: "sufficient", reason: "Relação exposta na base.", evidence: ["Base"] })) };
const report = { ...legacyReport, checks: [...legacyReport.checks, { ...legacyReport.checks[0], dimension: "configuration" }] };
const CONFIGURATION_MIGRATION = "20260928110000_configuration_realization_inspection.sql";
const GROUNDED_MIGRATION = "20261013120000_grounded_report_target_material.sql";
const GROUNDED_NORMALIZED_MIGRATION = "20261016071003_grounded_report_leaf_normalization.sql";
const CURRENT_EVIDENCE_MIGRATION = "20261219000100_current_inspection_evidence.sql";
const INSPECTION_CLAIMS_MIGRATION = "20261220120000_inspection_claims.sql";
const queryValue = async (db, sql, params = []) => (await db.query(sql, params)).rows[0].value;
const schemaRevision = db => queryValue(db, "select public.get_aralearn_runtime_manifest()->>'schemaRevision' value");
async function installCurrentEvidence(db) {
  if (!["20261219000100", "20261220120000"].includes(await schemaRevision(db))) {
    await db.exec(await migration(CURRENT_EVIDENCE_MIGRATION));
  }
}
async function applyInspectionClaims(db) {
  if (await schemaRevision(db) === "20261220120000") return;
  await installCurrentEvidence(db);
  await db.exec(await migration(INSPECTION_CLAIMS_MIGRATION));
}
const read = (db, id = "u1", actor = OWNER, kind = "study_unit") => queryValue(db,
  "select public.get_course_ai_inspection_for_actor_v1($1,$2,$3,$4) value", [actor, COURSE, kind, id]);
const record = async (db, request, { id = "u1", actor = OWNER, kind = "study_unit", hash, value = report } = {}) => queryValue(db,
  "select public.record_course_ai_inspection_for_actor_v1($1,$2,$3,$4,$5,$6,$7) value",
  [actor, COURSE, kind, id, hash || (await read(db, id, actor, kind)).basisHash, value, request]);
const receipt = (db, request, hash, value = legacyReport, actor = OWNER, course = COURSE, id = "u1") => queryValue(db,
  "select public.get_course_ai_inspection_receipt_for_actor_v1($1,$2,'study_unit',$3,$4,$5,$6) value",
  [actor, course, id, hash, value, request]);
const saveLearner = (db, snapshot, target, reading, value = null, request = null) => queryValue(db,
  "select public.record_course_learner_pass_for_actor_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) value",
  [OWNER, COURSE, snapshot.courseRevision, target.targetKind, target.targetId,
    target.basisHash, target.pathHash, reading, value, request]);
const swapPositions = async (db, first, second) => {
  const rows = (await db.query("select entity_id,position from private.course_entities where course_id=$1 and entity_id in($2,$3)",
    [COURSE, first, second])).rows;
  const byId = new Map(rows.map(row => [row.entity_id, row.position]));
  for (const [id, position] of [[first, byId.get(second)], [second, byId.get(first)]]) {
    await db.query("update private.course_entities set position=$3 where course_id=$1 and entity_id=$2", [COURSE, id, position]);
  }
};

// Real basis SQL and inspection migrations run in PGlite; authentication and digest
// are minimal fixture adapters, not proof of hosted access or a semantic review.
async function installLearnerPassSchema(db) {
  if (await queryValue(db, "select to_regclass('private.course_learner_passes') is not null value")) return;
  await db.exec(`
      alter table private.course_entities add column applied_explanation_basis jsonb;
      alter table private.course_design_target_plan_items add column plan_item_kind text;
      drop function private.course_content_media_hashes_v1(jsonb);
      create table private.course_authoring_parts(course_id uuid,id uuid,materialization_complete boolean);
      create table private.course_authoring_part_didactic_microsequences(course_id uuid,authoring_part_id uuid,didactic_microsequence_id text);
    `);
  await db.exec(functionSql(await migration("20260907222912_shared_explanations_human_content_review.sql"),
    "private.course_content_media_hashes_v1"));
  const applied = await migration("20260909030823_contextual_applied_explanation_basis.sql");
  await db.exec(applied.match(/do \$review_basis\$[\s\S]*?\$review_basis\$;/u)[0]);
  await db.exec(await migration("20260911232152_explanation_review_practice_scope.sql"));
  await db.exec(await migration("20261007234650_reuse_inspection_basis_within_read.sql"));
  await db.exec(await migration("20261216000100_course_learner_pass.sql"));
  await db.exec(await migration("20261217000100_learner_pass_basis_reuse.sql"));
}

async function fixture({ receiptFix = true, configuration = receiptFix, currentEvidence = configuration,
  inspectionClaims = currentEvidence } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;
    create function public.get_aralearn_runtime_manifest() returns jsonb language sql as $$select '{"features":[]}'::jsonb$$;
    create table public.courses(id uuid primary key, owner_id uuid, revision bigint default 1,
      bibliography_style text default 'abnt-2025',updated_at timestamptz);
    create table private.course_entities(course_id uuid,entity_type text,entity_id text,parent_id text,
      position integer,content_review jsonb,content jsonb,version bigint default 1,design_snapshot jsonb,design_application jsonb,
      primary key(course_id,entity_type,entity_id));
    create table private.course_source_attributions(course_id uuid,id uuid,target_kind text,target_id text);
    create table private.course_source_attribution_sources(course_id uuid,attribution_id uuid,source_id text,relation text,
      link_id text default 'link-a',source_ordinal integer default 0,roles text[] default '{technical_conceptual}',occurrences jsonb default '[]');
    create table private.course_source_attribution_anchors(course_id uuid,attribution_id uuid,anchor_id text,
      source_ordinal integer default 0,anchor_ordinal integer default 0);
    create table private.course_sources(course_id uuid,source_id text,title text,status text default 'active',revision bigint default 1,
      citation_text text,url text,verification_status text default 'author_verified');
    create table private.course_source_anchors(course_id uuid,anchor_id text,source_id text,content_hash text,selector jsonb,
      status text default 'active',human_locator text,verification_excerpt text);
    create table private.course_source_attachments(course_id uuid,source_id text,content_hash text,status text,public_file_access text);
    create table private.course_media(course_id uuid,content_hash text,status text,byte_size bigint,media_type text);
    create table private.course_design_target_plan_items(course_id uuid,didactic_microsequence_id text,plan_item_id uuid);
    create table private.course_instructional_plan_items(course_id uuid,id uuid,item_kind text,statement text,description text,
      position integer default 1);
    create table private.course_instructional_plans(course_id uuid,audience text);
    create table private.course_change_receipts(actor_id uuid,request_id text,operation text,course_id uuid,request_hash text,result jsonb,
      expires_at timestamptz default now()+interval '1 day',
      primary key(actor_id,request_id), constraint course_change_receipts_operation_fixture check(operation='set_content_review'));
    create function private.course_source_json_hash_v1(jsonb) returns text language sql immutable as $$select repeat(md5($1::text),2)$$;
    create function private.course_content_media_hashes_v1(jsonb) returns setof text language sql as $$select null::text where false$$;
    create function private.require_service_role() returns void language plpgsql as $$begin
      if current_setting('fixture.role',true) is distinct from 'service_role' then raise exception 'role' using errcode='42501'; end if; end$$;
    create function private.require_course_access_v1(course uuid,actor uuid,writing boolean) returns void language plpgsql as $$begin
      if not exists(select 1 from public.courses where id=course and owner_id=actor) then raise exception 'access' using errcode='42501'; end if; end$$;
    create function private.require_course_review_session_v1(uuid) returns uuid language sql as $$select '${OWNER}'::uuid$$;
    insert into public.courses(id,owner_id) values('${COURSE}','${OWNER}');
    insert into private.course_entities(course_id,entity_type,entity_id,parent_id,content) values
      ('${COURSE}','microsequence','ms','lesson','{"title":"Base","dependsOn":[],"explanation":{"title":"Base","content":[]}}'),
      ('${COURSE}','study_unit','u1','ms','{"title":"Primeira","role":"theory","topics":[],"content":[{"id":"p-u1","package":"aralearn.resource.paragraph","version":"1.0.0","data":{"text":"Base da unidade Primeira."}}],"response":null,"feedback":[]}'),
      ('${COURSE}','study_unit','u2','ms','{"title":"Segunda","role":"theory","topics":[],"content":[{"id":"p-u2","package":"aralearn.resource.paragraph","version":"1.0.0","data":{"text":"Base da unidade Segunda."}}],"response":null,"feedback":[]}');
    insert into private.course_source_attributions values('${COURSE}','${ATTRIBUTION}','study_unit','u1');
    insert into private.course_source_attribution_sources(course_id,attribution_id,source_id,relation)
      values('${COURSE}','${ATTRIBUTION}','source-a','informed_by');
    insert into private.course_sources(course_id,source_id,title) values('${COURSE}','source-a','Fonte A');
    insert into private.course_sources(course_id,source_id,title) values('${COURSE}','unused','Acervo não usado');
    select set_config('fixture.role','service_role',false);
  `);
  const receiptDefinition = await migration("20260817140000_course_identity_cutover.sql");
  const receiptConstraint = receiptDefinition.match(/constraint course_change_receipts_result_v1 check\([\s\S]*?\n {2}\)/u)?.[0];
  assert.ok(receiptConstraint, "a fixture deve executar a constraint literal de tamanho do recibo");
  await db.exec(`alter table private.course_change_receipts add ${receiptConstraint}`);
  await db.exec(functionSql(await migration("20260905101903_contextual_course_sources.sql"), "private.course_source_links_v1"));
  await db.exec(functionSql(await migration("20260909025232_contextual_content_review_access.sql"), "private.course_content_basis_hash_v1"));
  await db.exec(await migration("20260916025342_contextual_ai_inspection.sql"));
  await db.exec(await migration("20260924164623_revisao_v7_pedagogical_inspection.sql"));
  const focalMigration = await migration("20260924175938_revisao_v7_focal_audit_basis.sql");
  // Este fixture cobre inspeção; não contém o materializador. Seu bloco SQL
  // independente é executado em incremental-materialization-pglite.test.js e
  // no banco completo da integração, sem substituir a função por um stub.
  const materializationBlock = /do \$focal_curricular_dependencies\$[\s\S]*?end \$focal_curricular_dependencies\$;/u;
  assert.match(focalMigration, materializationBlock);
  await db.exec(focalMigration.replace(materializationBlock, ""));
  await db.exec(functionSql(await migration("20260909025232_contextual_content_review_access.sql"), "private.course_content_review_v1"));
  await db.exec(await migration("20260930010000_pedagogical_basis_study_order.sql"));
  if (receiptFix) await db.exec(await migration(RECEIPT_MIGRATION));
  if (configuration) await db.exec(await migration(CONFIGURATION_MIGRATION));
  await db.exec(await migration(GROUNDED_MIGRATION));
  await db.exec(await migration(GROUNDED_NORMALIZED_MIGRATION));
  if (currentEvidence) {
    await installLearnerPassSchema(db);
    await installCurrentEvidence(db);
    if (inspectionClaims) await applyInspectionClaims(db);
  }
  return db;
}

async function installLearnerPass(db, { currentEvidence = true, inspectionClaims = currentEvidence } = {}) {
  await installLearnerPassSchema(db);
  await db.exec(`
      insert into private.course_authoring_parts select '${COURSE}','${ATTRIBUTION}',false
        where not exists(select 1 from private.course_authoring_parts where course_id='${COURSE}' and id='${ATTRIBUTION}');
      insert into private.course_authoring_part_didactic_microsequences select '${COURSE}','${ATTRIBUTION}','ms'
        where not exists(select 1 from private.course_authoring_part_didactic_microsequences
          where course_id='${COURSE}' and authoring_part_id='${ATTRIBUTION}' and didactic_microsequence_id='ms');
      insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content)
        select '${COURSE}','module','chapter',null,1,'{}'
        where not exists(select 1 from private.course_entities where course_id='${COURSE}' and entity_type='module' and entity_id='chapter');
      insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content)
        select '${COURSE}','lesson','lesson','chapter',1,'{}'
        where not exists(select 1 from private.course_entities where course_id='${COURSE}' and entity_type='lesson' and entity_id='lesson');
      update private.course_entities set position=case entity_id when 'u2' then 2 else 1 end;
    `);
  if (currentEvidence) {
    await installCurrentEvidence(db);
    if (inspectionClaims) await applyInspectionClaims(db);
  }
}

test("percurso vincula leitura e parecer ao conteúdo, à ordem e ao proprietário, sem promover legado", async () => {
  const db = await fixture();
  try {
    await installLearnerPass(db);
    const scan = (actor = OWNER) => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [actor, COURSE]);
    await assert.rejects(scan(OTHER), { code: "42501" });
    await record(db, "legacy-registration");
    const initial = await scan();
    assert.equal(initial.structureComplete, false);
    assert.deepEqual(initial.targets.map(item => item.targetId), ["u1", "u2", "ms"]);
    assert.ok(initial.targets.every(item => !item.reviewed && !item.reading));
    const [target] = initial.targets;
    const reading = { trecho: "Base", interpretacao: "A primeira unidade abre o percurso.",
      premissa: "O título informa em qual unidade estamos.", origem: "tela" };
    const save = (revision, value, approval = null) => queryValue(db,
      "select public.record_course_learner_pass_for_actor_v1($1,$2,$3,'study_unit','u1',$4,$5,$6,$7,$8) value",
      [OWNER, COURSE, revision, target.basisHash, target.pathHash, value, approval, approval ? "new-inspection-pass" : null]);
    await assert.rejects(save(initial.courseRevision, null, report), { code: "PT409" });
    assert.equal((await save(initial.courseRevision, reading)).idempotent, false);
    assert.equal((await save(initial.courseRevision, reading)).idempotent, true);
    const pending = await scan();
    assert.deepEqual(pending.targets[0].reading, reading);
    assert.equal(pending.targets[0].reviewed, false);
    await assert.rejects(save(pending.courseRevision, { ...reading, trecho: "Outra" }), { code: "PT409" });
    await assert.rejects(save(initial.courseRevision, null, report), { code: "PT409" });
    await save(pending.courseRevision, null, { ...report, summary: "A versão relida apresenta a primeira unidade." });
    await db.exec("update private.course_authoring_parts set materialization_complete=true");
    const reviewed = await scan();
    assert.equal(reviewed.structureComplete, true);
    assert.equal(reviewed.targets[0].reviewed, true);
    const warm = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v2($1,$2,'course',null) value", [OWNER, COURSE]);
    assert.deepEqual(await scan(), reviewed, "a v1 fria ainda encontra a leitura e o parecer anteriores");
    assert.deepEqual(await warm(), reviewed);
    assert.deepEqual(await scan(), reviewed);
    const second = reviewed.targets[1];
    const saveSecond = (revision, value, approval) => queryValue(db,
      "select public.record_course_learner_pass_for_actor_v1($1,$2,$3,'study_unit','u2',$4,$5,$6,$7,$8) value",
      [OWNER, COURSE, revision, second.basisHash, second.pathHash, value, approval, approval ? "repeat-other-screen" : null]);
    await saveSecond(reviewed.courseRevision, { ...reading, interpretacao: "A segunda tela dá continuidade ao caso." }, null);
    const secondRead = await scan();
    await assert.rejects(saveSecond(secondRead.courseRevision, null, { ...report, summary: "Texto de confronto diferente." }),
      error => error.code === "22023" && /outro alvo/u.test(error.message));
    await assert.rejects(saveSecond(secondRead.courseRevision, null, { ...report, checks: report.checks.toReversed() }),
      error => error.code === "22023" && /outro alvo/u.test(error.message));
    assert.equal((await scan()).targets[1].reviewed, false);
    await saveSecond(secondRead.courseRevision, null, { ...report, checks: report.checks.map(check => ({
      ...check, evidence: ["Base da unidade Segunda."], reason: "A base da segunda unidade retoma a abertura da sequência."
    })) });
    const approved = await scan();
    assert.equal(approved.targets[1].reviewed, true);
    assert.deepEqual(await warm(), approved);
    // Cenário de extensão. A última tela usa uma premissa não contígua,
    // mesmo sem uma dependência curricular explícita entre os dois lotes.
    await db.exec(`
      insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content) values
        ('${COURSE}','microsequence','extra','lesson',2,'{"title":"Outro caso","dependsOn":[],"explanationPlan":{}}'),
        ('${COURSE}','study_unit','bridge','extra',1,'{"title":"Ligação","role":"theory","content":[]}'),
        ('${COURSE}','study_unit','transfer','extra',2,'{"title":"Variação","role":"theory","content":[]}');
      insert into private.course_authoring_part_didactic_microsequences values('${COURSE}','${ATTRIBUTION}','extra');
    `);
    const extension = await warm();
    assert.equal(extension.structureComplete, false, "a consulta planejada ainda não existe");
    const last = extension.targets.at(-1);
    const link = { ...reading, origem: "percurso", posicao: 1, apoio: "Base" };
    const reuse = (revision, value) => queryValue(db,
      "select public.record_course_learner_pass_for_actor_v1($1,$2,$3,'study_unit','transfer',$4,$5,$6,null,null) value",
      [OWNER, COURSE, revision, last.basisHash, last.pathHash, value]);
    await assert.rejects(reuse(extension.courseRevision, { ...link, posicao: 3 }), { code: "22023" });
    await reuse(extension.courseRevision, link);
    assert.deepEqual((await scan()).targets.at(-1).reading, link);
    await db.exec("update private.course_entities set content=jsonb_set(content,'{title}','\"Novo início\"') where entity_id='u1'");
    const stale = await scan();
    assert.deepEqual(await warm(), stale);
    assert.equal(stale.targets.at(-1).pathHash, last.pathHash);
    assert.equal(stale.targets.at(-1).reading, null, "o apoio mudou sem alterar o texto do alvo");
    await reuse(stale.courseRevision, { ...link, interpretacao: "O caso remete à abertura modificada." });
    assert.match((await scan()).targets.at(-1).reading.interpretacao, /modificada/u);
    await db.exec("update private.course_entities set content=jsonb_set(content,'{title}','\"Primeira\"') where entity_id='u1'");
    assert.deepEqual((await scan()).targets[0].reading, reading);
    await swapPositions(db, "u1", "u2");
    const moved = await scan();
    assert.equal(moved.targets[0].targetId, "u2");
    assert.equal(moved.targets[1].reading, null);
    await assert.rejects(save(moved.courseRevision, reading), { code: "PT409" });
    await db.exec("select set_config('fixture.role','anon',false)");
    await assert.rejects(scan(), { code: "42501" });
  } finally { await db.close(); }
});

test("Explicação exige evidência própria e a leitura de prática continua aceita", async () => {
  const db = await fixture();
  try {
    await installLearnerPass(db);
    await db.exec(`update private.course_entities
      set content=jsonb_set(content,'{explanation,content}',
        '[{"id":"exp-own","package":"aralearn.resource.paragraph","version":"1.0.0",
          "data":{"text":"A Explicação desenvolve a relação pedida."}}]'::jsonb)
      where course_id='${COURSE}' and entity_id='ms'`);
    const explanation = await read(db, "ms", OWNER, "microsequence_explanation");
    await assert.rejects(record(db, "explanation-unit-01", { id: "ms", kind: "microsequence_explanation",
      hash: explanation.basisHash }), { code: "22023" },
    "o parecer positivo da Explicação não aceita a premissa textual de uma Unidade");
    const ownReport = { ...report, checks: report.checks.map(check => ({ ...check,
      evidence: ["A Explicação desenvolve a relação pedida."] })) };
    const saved = normalizeCourseContentInspection(await record(db, "explanation-own-01", {
      id: "ms", kind: "microsequence_explanation", hash: explanation.basisHash, value: ownReport }));
    assert.deepEqual(saved.inspection.report, ownReport);
    await db.query("update private.course_entities set content=jsonb_set(content,'{response}',$3::jsonb) where course_id=$1 and entity_id=$2",
      [COURSE, "u2", JSON.stringify({ id: "r-u2", package: "aralearn.response.choice", version: "1.0.0",
        data: { question: "Qual alternativa retoma a base?", selectionMode: "single", selectionCriterion: "correct",
          options: [{ id: "a", kind: "text", text: "Base da unidade Segunda.", feedback: "Retoma a base apresentada." },
            { id: "b", kind: "text", text: "Outra afirmação.", feedback: "Não retoma a base." }], answerIds: ["a"] } })]);
    const scan = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [OWNER, COURSE]);
    let snapshot = await scan();
    const byId = () => snapshot.targets.find(item => item.targetId === "ms");
    await assert.rejects(saveLearner(db, snapshot, byId(), {
      trecho: "A Explicação desenvolve", interpretacao: "O capítulo desenvolve a relação pedida.",
      premissa: "A Explicação traz a premissa própria.", origem: "percurso", posicao: 1,
      apoio: "Base da unidade Primeira." }), { code: "22023" },
    "a Explicação não toma emprestada a premissa de uma Unidade na leitura");
    const practice = snapshot.targets.find(item => item.targetId === "u2");
    const practiceReading = { trecho: "Base", interpretacao: "A segunda tela pede reconhecer a base.",
      premissa: "O enunciado da prática parte da base apresentada.", origem: "tela",
      apoio: "Base da unidade Segunda." };
    assert.deepEqual(await saveLearner(db, snapshot, practice, practiceReading), { idempotent: false });
    snapshot = await scan();
    assert.deepEqual(snapshot.targets.find(item => item.targetId === "u2").reading, practiceReading,
      "a leitura de prática com apoio do ensino apresentado permanece válida");
    const practiceResponse = JSON.stringify({ id: "r-u1", package: "aralearn.response.choice", version: "1.0.0",
      data: { question: "Qual alternativa retoma a base?", selectionMode: "single", selectionCriterion: "correct",
        options: [{ id: "a", kind: "text", text: "Base da unidade Primeira.", feedback: "Retoma a base." },
          { id: "b", kind: "text", text: "Outra afirmação.", feedback: "Não retoma a base." }], answerIds: ["a"] } });
    const design = JSON.stringify({ parameters: [{ parameterId: "practice_position", value: "before_explanation" }] });
    await db.query(`update private.course_entities set
      content=jsonb_set(content,'{response}',$3::jsonb),design_snapshot=$4::jsonb,design_application='{"mode":"practice","practiceApplications":[]}'::jsonb
      where course_id=$1 and entity_id=$2`, [COURSE, "u1", practiceResponse, design]);
    snapshot = await scan();
    const first = snapshot.targets.find(item => item.targetId === "u1");
    const second = snapshot.targets.find(item => item.targetId === "u2");
    const probing = { trecho: "Base", interpretacao: "A tensão será estudada depois desta tentativa.",
      premissa: "A prática antecipa a explicação que virá.", origem: "sondagem", posicao: second.ordinal };
    await saveLearner(db, snapshot, first, probing);
    snapshot = await scan();
    await saveLearner(db, snapshot, snapshot.targets.find(item => item.targetId === "u1"),
      null, report, "sondagem-consistent-01");
    snapshot = await scan();
    assert.equal(snapshot.targets.find(item => item.targetId === "u1").reviewed, true,
      "a sondagem em prática anterior à Explicação admite parecer consistente");
  } finally { await db.close(); }
});

test("percurso exige nova leitura e novo parecer mesmo com base, seis dimensões e cache anteriores idênticos", async () => {
  const db = await fixture({ currentEvidence: false });
  try {
    await installLearnerPass(db, { currentEvidence: false });
    const scan = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [OWNER, COURSE]);
    const warm = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v2($1,$2,'course',null) value", [OWNER, COURSE]);
    const history = () => queryValue(db, `select jsonb_build_object(
      'inspection',(select ai_inspection from private.course_entities where course_id=$1 and entity_id='u1'),
      'ticket',(select to_jsonb(t) from private.course_learner_passes t where course_id=$1 order by id limit 1),
      'receipt',(select to_jsonb(r) from private.course_change_receipts r where request_id='old-pass-01'),
      'cache',(select to_jsonb(b) from private.course_learner_pass_basis_cache b where course_id=$1)
    ) value`, [COURSE]);
    const reading = { trecho: "Base", interpretacao: "A primeira unidade abre o percurso.",
      premissa: "A abertura identifica a unidade.", origem: "tela" };
    const first = await warm();
    const old = first.targets[0];
    await saveLearner(db, first, old, reading);
    await saveLearner(db, await scan(), old, null, report, "old-pass-01");
    const completed = await warm();
    assert.equal(completed.targets[0].reviewed, true);
    const stored = await history();
    assert.deepEqual(stored.inspection.report, report);
    assert.equal(stored.inspection.evidenceContract, undefined);
    assert.ok(stored.ticket.report_hash && stored.receipt.result && stored.cache.hashes);

    await db.exec(await migration(CURRENT_EVIDENCE_MIGRATION));
    await applyInspectionClaims(db);
    const pending = await scan();
    assert.deepEqual(await warm(), pending);
    assert.equal(pending.courseRevision, completed.courseRevision);
    const target = pending.targets[0];
    assert.notEqual(target.pathHash, old.pathHash);
    assert.deepEqual(target, { ...old, pathHash: target.pathHash });
    assert.deepEqual((await read(db)).inspection, { state: "pending", basisHash: old.basisHash });
    await assert.rejects(receipt(db, "old-pass-01", old.basisHash, report), { code: "23514" });
    await assert.rejects(saveLearner(db, completed, old, null, report, "reuse-pass-01"), { code: "PT409" });
    await assert.rejects(saveLearner(db, pending, target, null, report, "renew-pass-01"), { code: "PT409" });
    const migrated = await history();
    assert.deepEqual(migrated.inspection, stored.inspection);
    assert.deepEqual(migrated.ticket, stored.ticket);
    assert.deepEqual(migrated.receipt, stored.receipt);
    assert.deepEqual(migrated.cache.hashes, stored.cache.hashes,
      "a migração preserva os hashes e revalida o cache pela nova chave de entrada");
    assert.notEqual(migrated.cache.input_hash, stored.cache.input_hash);
    await saveLearner(db, pending, target, reading);
    await saveLearner(db, await scan(), target, null, report, "renew-pass-01");
    assert.equal((await warm()).targets[0].reviewed, true);
    assert.deepEqual((await history()).ticket, stored.ticket, "a leitura antiga permanece intacta");
    assert.equal(await queryValue(db, "select count(*)::int value from private.course_learner_passes"), 2);
  } finally { await db.close(); }
});

test("percurso preserva dificuldade corrente, oculta a histórica e recusa leitura lacunar consistente", async () => {
  const db = await fixture();
  try {
    await installLearnerPass(db);
    const scan = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [OWNER, COURSE]);
    let snapshot = await scan();
    const target = () => snapshot.targets.find(item => item.targetId === "u1");
    const reading = { trecho: "Base", interpretacao: "A primeira unidade abre o percurso.",
      premissa: "O título identifica a unidade.", origem: "tela" };
    await saveLearner(db, snapshot, target(), reading);
    snapshot = await scan();
    const difficulty = { ...report, outcome: "needs_attention", findings: ["A realização da configuração ainda falta."],
      checks: report.checks.map(check => check.dimension === "configuration"
        ? { ...check, result: "insufficient", reason: "A configuração ainda não se demonstra no alvo." } : check) };
    const failed = await saveLearner(db, snapshot, target(), null, difficulty, "difficulty-pass-01");
    assert.equal(failed.inspection.report.outcome, "needs_attention");
    snapshot = await scan();
    assert.equal(snapshot.targets.find(item => item.targetId === "u1").failed, true);
    assert.equal(snapshot.targets.find(item => item.targetId === "u1").reviewed, false);
    await db.exec("alter table private.course_entities disable trigger course_ai_inspection_guard");
    await db.exec(`update private.course_entities set ai_inspection=ai_inspection-'evidenceContract'
      where course_id='${COURSE}' and entity_id='u1'`);
    await db.exec("alter table private.course_entities enable trigger course_ai_inspection_guard");
    snapshot = await scan();
    assert.equal(target().failed, false);
    assert.equal(target().reviewed, false);
    assert.equal(target().reading, null);
    assert.deepEqual((await read(db)).inspection, { state: "pending", basisHash: target().basisHash });
    await assert.rejects(receipt(db, "difficulty-pass-01", target().basisHash, difficulty), { code: "PT409" });
    await assert.rejects(record(db, "difficulty-pass-01", { value: difficulty }), { code: "PT409" });
    await assert.rejects(saveLearner(db, snapshot, target(), null, report, "recover-pass-01"), { code: "PT409" });
    await saveLearner(db, snapshot, target(), reading);
    snapshot = await scan();
    await saveLearner(db, snapshot, target(), null, report, "recover-pass-01");
    snapshot = await scan();
    assert.equal(snapshot.targets.find(item => item.targetId === "u1").reviewed, true);
    await db.exec("alter table private.course_entities disable trigger course_ai_inspection_guard");
    await db.exec(`update private.course_entities set ai_inspection=ai_inspection#-'{report,checks,5}'
      where course_id='${COURSE}' and entity_id='u1'`);
    await db.exec("alter table private.course_entities enable trigger course_ai_inspection_guard");
    snapshot = await scan();
    assert.equal(snapshot.targets.find(item => item.targetId === "u1").reviewed, false,
      "o selo não basta para um parecer incompleto");
    assert.equal(target().failed, false);
    assert.equal(target().reading, null);
    assert.deepEqual((await read(db)).inspection, { state: "pending", basisHash: target().basisHash });
    await assert.rejects(receipt(db, "recover-pass-01", target().basisHash, report), { code: "PT409" });
    await saveLearner(db, snapshot, target(), reading);
    snapshot = await scan();
    await saveLearner(db, snapshot, target(), null, report, "renew-pass-01");
    snapshot = await scan();
    assert.equal(snapshot.targets.find(item => item.targetId === "u1").reviewed, true,
      "nova gravação válida sela o parecer sem converter o histórico em massa");
    const u2 = snapshot.targets.find(item => item.targetId === "u2");
    const lacuna = { trecho: "Base", interpretacao: "A segunda unidade deixa uma lacuna.",
      premissa: "O ensino prévio falta nesta tela.", origem: "lacuna" };
    await saveLearner(db, snapshot, u2, lacuna);
    snapshot = await scan();
    await assert.rejects(saveLearner(db, snapshot, snapshot.targets.find(item => item.targetId === "u2"),
      null, report, "lacuna-consistent-01"), { code: "22023" },
    "a leitura com lacuna não aceita parecer consistente pela escrita alternativa");
  } finally { await db.close(); }
});

test("percurso retoma lotes de 16, revalida o acesso e poupa as bases na leitura e na gravação", async () => {
  const db = await fixture();
  try {
    await installLearnerPass(db);
    await db.exec(`
      insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content)
        select '${COURSE}','microsequence','m'||n,'lesson',n,
          jsonb_build_object('title','Tema '||n,'dependsOn',jsonb_build_array('ms'))
        from generate_series(2,33) n;
      insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content)
        select '${COURSE}','study_unit','t'||n,'m'||n,1,jsonb_build_object('title','Tela '||n)
        from generate_series(2,33) n;
      create sequence private.basis_calls;
      alter function private.course_ai_inspection_basis_hash_v1(uuid,text,text) rename to actual_basis;
      create function private.course_ai_inspection_basis_hash_v1(uuid,text,text) returns text language plpgsql stable as $$
      begin
        perform nextval('private.basis_calls');
        return private.actual_basis($1,$2,$3);
      end $$;
    `);
    const calls = () => queryValue(db, "select last_value::int value from private.basis_calls");
    const scan = (actor = OWNER) => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [actor, COURSE]);
    const warm = (actor = OWNER, scope = "course", id = null) => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v2($1,$2,$3,$4) value", [actor, COURSE, scope, id]);
    const before = await scan();
    assert.equal(before.targets.length, 35);
    assert.deepEqual(await scan(), before);
    assert.equal(await calls(), 70, "a segunda leitura original repete todas as bases");
    const focused = await queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'authoring_part',$3) value", [OWNER, COURSE, ATTRIBUTION]);
    const start = await calls();
    assert.equal(await queryValue(db, "select public.get_aralearn_runtime_manifest()->>'schemaRevision' value"), "20261220120000");
    assert.equal(await queryValue(db, `select relrowsecurity value from pg_class
      where oid='private.course_learner_pass_basis_cache'::regclass`), true);
    for (const role of ["anon", "authenticated", "service_role"]) {
      const access = await queryValue(db, `select jsonb_build_array(
        has_function_privilege($1,'public.get_course_learner_pass_for_actor_v1(uuid,uuid,text,text)','EXECUTE'),
        has_function_privilege($1,'public.get_course_learner_pass_for_actor_v2(uuid,uuid,text,text)','EXECUTE'),
        has_function_privilege($1,'private.course_learner_pass_snapshot_v1(uuid,uuid,text,text,boolean)','EXECUTE'),
        has_function_privilege($1,'private.course_learner_pass_input_hash_v1(uuid)','EXECUTE'),
        has_table_privilege($1,'private.course_learner_pass_basis_cache','SELECT,INSERT,UPDATE,DELETE')
      ) value`, [role]);
      assert.deepEqual(access, [role === "service_role", role === "service_role", false, false, false], role);
    }
    await assert.rejects(warm(OTHER), { code: "42501" });
    assert.deepEqual(await warm(), { pendingBases: 19 });
    assert.equal(await calls(), start + 16);
    await assert.rejects(warm(OTHER), { code: "42501" });
    assert.deepEqual(await scan(), before);
    assert.equal(await calls(), start + 35, "a v1 calcula somente as lacunas e não grava");
    assert.deepEqual(await warm(), { pendingBases: 3 });
    assert.equal(await calls(), start + 51);
    assert.deepEqual(await warm(OWNER, "authoring_part", ATTRIBUTION), focused);
    assert.equal(await calls(), start + 54);
    assert.deepEqual(await warm(), before);
    assert.deepEqual(await scan(), before);
    await assert.rejects(warm(OTHER), { code: "42501" });
    await assert.rejects(scan(OTHER), { code: "42501" });
    const first = before.targets[0];
    const reading = { trecho: "Base", interpretacao: "A abertura situa a unidade.",
      premissa: "O título identifica o assunto.", origem: "tela" };
    const save = (actor = OWNER) => queryValue(db, `select public.record_course_learner_pass_for_actor_v1(
      $1,$2,$3,'study_unit','u1',$4,$5,$6,null,null) value`,
    [actor, COURSE, before.courseRevision, first.basisHash, first.pathHash, reading]);
    await assert.rejects(save(OTHER), { code: "42501" });
    assert.deepEqual(await save(), { idempotent: false });
    assert.deepEqual(await save(), { idempotent: true });
    const after = await warm();
    assert.equal(after.courseRevision, before.courseRevision + 1);
    assert.deepEqual(after.targets[0], { ...first, reading });
    await queryValue(db, `select public.record_course_learner_pass_for_actor_v1(
      $1,$2,$3,'study_unit','u1',$4,$5,null,$6,'warm-inspection') value`,
    [OWNER, COURSE, after.courseRevision, first.basisHash, first.pathHash, report]);
    assert.equal((await warm()).targets[0].reviewed, true);
    assert.equal((await scan()).targets[0].reviewed, true);
    assert.equal(await calls(), start + 54, "leituras e escrita quentes não refazem as bases");
    await db.exec("update private.course_entities set content=content||'{\"title\":\"Mudou\"}' where entity_id='u1'");
    assert.deepEqual(await warm(), { pendingBases: 19 });
    await db.exec("update private.course_entities set content=content||'{\"title\":\"Mudou de novo\"}' where entity_id='u1'");
    assert.deepEqual(await warm(), { pendingBases: 19 }, "uma edição entre lotes descarta os hashes da entrada anterior");
    assert.deepEqual(await warm(), { pendingBases: 3 });
    const edited = await warm();
    assert.equal(edited.targets[0].reading, null);
    assert.notEqual(edited.targets.at(-1).pathHash, before.targets.at(-1).pathHash);
    await assert.rejects(save(), { code: "PT409" });
    assert.equal(await calls(), start + 105);
    const cache = (await db.query("select hashes from private.course_learner_pass_basis_cache")).rows;
    assert.deepEqual(cache, [{ hashes: Object.fromEntries(edited.targets.map(t => [`${t.targetKind}:${t.targetId}`, t.basisHash])) }]);
    assert.equal(await queryValue(db, "select count(*)::int value from private.course_learner_passes"), 1);
    await db.exec("select set_config('fixture.role','authenticated',false)");
    await assert.rejects(warm(), { code: "42501" });
  } finally { await db.close(); }
});

test("percurso preserva as bases da v1 e separa caminhos por contrato mesmo sem avanço da revisão", async () => {
  const db = await fixture();
  try {
    await installLearnerPass(db);
    const original = functionSql(await migration("20261216000100_course_learner_pass.sql"),
      "public.get_course_learner_pass_for_actor_v1");
    await db.exec(original.replace("public.get_course_learner_pass_for_actor_v1", "private.original_pass"));
    await db.exec(`
      insert into private.course_instructional_plans values('${COURSE}','Iniciantes');
      insert into private.course_instructional_plan_items values
        ('${COURSE}','${ATTRIBUTION}','evidence_requirement','Descrever a relação','Caso de uso');
      insert into private.course_design_target_plan_items values ('${COURSE}','ms','${ATTRIBUTION}','evidence_requirement');
      insert into private.course_source_anchors(course_id,anchor_id,source_id,content_hash,selector)
        values('${COURSE}','a','source-a',repeat('f',64),'{"kind":"page_range"}');
      insert into private.course_source_attribution_anchors values ('${COURSE}','${ATTRIBUTION}','a',0,0);
      insert into private.course_source_attachments values ('${COURSE}','source-a',repeat('f',64),'active','private');
      insert into private.course_media values ('${COURSE}',repeat('b',64),'active',500,'audio/mpeg');
      update private.course_entities set content=jsonb_set(content,'{feedback}',
        '[{"package":"aralearn.resource.audio","data":{"tracks":[{"kind":"file","media":{"contentHash":"${"b".repeat(64)}"}}]}}]')
        where entity_id='u1';
    `);
    const reference = () => queryValue(db, "select private.original_pass($1,$2,'lesson','lesson') value", [OWNER, COURSE]);
    const scan = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'lesson','lesson') value", [OWNER, COURSE]);
    const warm = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v2($1,$2,'lesson','lesson') value", [OWNER, COURSE]);
    function comparePaths(current, original, change) {
      assert.equal(current.targets.length, original.targets.length, change);
      for (const [index, item] of current.targets.entries()) {
        assert.notEqual(item.pathHash, original.targets[index].pathHash, change);
        assert.match(item.pathHash, /^[a-f0-9]{64}$/u);
      }
      assert.deepEqual(current, { ...original, targets: original.targets.map((item, index) =>
        ({ ...item, pathHash: current.targets[index].pathHash })) }, change);
    }
    let previous = await reference();
    comparePaths(await warm(), previous);
    for (const change of [
      "update private.course_instructional_plans set audience='Especialistas'",
      "update private.course_instructional_plan_items set description='Outro caso'",
      "delete from private.course_design_target_plan_items",
      `update private.course_entities set design_snapshot='{"parameters":[{"value":"after"}]}' where entity_id='u2'`,
      `update private.course_entities set design_application='{"mode":"practice"}' where entity_id='u2'`,
      `update private.course_entities set applied_explanation_basis=jsonb_build_object(
        'contract','aralearn.applied-explanation-basis.v1','microsequenceId','ms','entityVersion',1,'basisHash',repeat('c',64))
        where entity_id='u1'`,
      "update private.course_entities set position=3 where entity_id='u1'",
      `update private.course_entities set content=content||'{"goal":"Distinguir os casos"}' where entity_id='ms'`,
      "update private.course_media set byte_size=600",
      "update public.courses set bibliography_style='apa7'",
      "update private.course_sources set title='Nova fonte' where source_id='source-a'",
      "update private.course_source_attribution_sources set roles='{recommended_reading}'",
      "update private.course_source_anchors set human_locator='p. 2'",
      "update private.course_source_attachments set public_file_access='public'",
      "delete from private.course_source_attribution_anchors",
      "update private.course_source_attributions set target_id='u2'"
    ]) {
      await db.exec(change);
      const expected = await reference();
      assert.equal(expected.courseRevision, previous.courseRevision);
      assert.notDeepEqual(expected.targets.map(t => t.basisHash), previous.targets.map(t => t.basisHash), change);
      const cold = await scan();
      comparePaths(cold, expected, change);
      assert.deepEqual(await warm(), cold, change);
      previous = expected;
    }
    await db.exec("delete from private.course_entities");
    assert.deepEqual(await warm(), await reference(), "percurso vazio");
    await db.exec("delete from public.courses");
    assert.equal(await queryValue(db, "select count(*)::int value from private.course_learner_pass_basis_cache"), 0);
  } finally { await db.close(); }
});

async function largeFocalBasis(db) {
  // Synthetic MS9-shaped scope: two theory units and eight practices, with the
  // full content/application/design kept in the canonical SQL basis.
  for (let index = 1; index <= 10; index++) {
    const content = { title: `Unidade ${index}`, role: index <= 2 ? "theory" : "practice", topics: [],
      content: [{ id: `body-${index}`, package: "aralearn.resource.paragraph", version: "1.0.0",
        data: { text: `Base ${index}. ` + "A responsabilidade e a mensagem determinam quem pode agir a seguir. ".repeat(140) } }],
      response: index <= 2 ? null : { id: `response-${index}`, package: "aralearn.response.choice", version: "1.0.0",
        data: { prompt: "Quem pode agir?", mode: "single", alternatives: [
          { id: "a", text: "Quem recebeu a mensagem.", correct: true, feedback: "A mensagem libera a próxima ação." },
          { id: "b", text: "Quem ainda aguarda.", correct: false, feedback: "Essa pessoa ainda depende da resposta." }
        ] } }, feedback: [] };
    await db.query(`insert into private.course_entities(course_id,entity_type,entity_id,parent_id,content,design_application,design_snapshot)
      values($1,'study_unit',$2,'ms',$3,$4,$5) on conflict(course_id,entity_type,entity_id) do update
      set content=excluded.content,design_application=excluded.design_application,design_snapshot=excluded.design_snapshot`,
    [COURSE, `u${index}`, content, { mode: index <= 2 ? "expository" : "practice", practiceApplications: [] },
      { parameters: [{ parameterId: "practicePlacement", value: "before_and_after", origin: "author", reason: null }] }]);
  }
}

test("inspeção mantém o histórico privado e exige nova revisão sem converter formato ou recibo", async () => {
  const db = await fixture({ configuration: false, currentEvidence: false });
  try {
    await installLearnerPassSchema(db);
    const before = await read(db);
    const principal = { actorId: OWNER, authenticationKind: "oauth", scopes: ["authoring:read", "authoring:write"] };
    const oldRequest = "50000000-0000-4000-8000-000000000001";
    const reference = await createContentReviewReference({ principal, read: before, requestId: oldRequest });
    await record(db, oldRequest, { value: legacyReport });
    await record(db, "legacy-five-01", { value: legacyReport });
    const legacyReceipt = await queryValue(db,
      "select result value from private.course_change_receipts where request_id='legacy-five-01'");
    const stored = () => queryValue(db,
      "select ai_inspection value from private.course_entities where course_id=$1 and entity_id='u1'", [COURSE]);
    const historical = await stored();
    assert.deepEqual(historical.report, legacyReport);
    assert.equal(historical.basisHash, before.basisHash);
    await db.exec(await migration(CONFIGURATION_MIGRATION));
    await db.exec(await migration(CURRENT_EVIDENCE_MIGRATION));
    await applyInspectionClaims(db);
    const expected = { state: "pending", basisHash: before.basisHash };
    const actorRead = await read(db);
    assert.deepEqual(actorRead.inspection, expected);
    assert.deepEqual(normalizeCourseContentInspection(actorRead).inspection, expected);
    const sessionRead = await queryValue(db, "select public.get_course_ai_inspection_v1($1,'study_unit','u1') value", [COURSE]);
    assert.deepEqual(sessionRead, actorRead);
    assert.deepEqual(await queryValue(db,
      "select private.course_ai_inspection_state_v1($1,'study_unit','u1') value", [COURSE]), expected);
    assert.deepEqual(await stored(), historical);
    assert.deepEqual(await queryValue(db,
      "select result value from private.course_change_receipts where request_id='legacy-five-01'"), legacyReceipt,
      "o recibo antigo permanece no histórico sem ser reescrito");
    const pending = () => queryValue(db, "select private.course_ai_inspection_pending_v1($1,'study_unit','u1') value", [COURSE]);
    assert.equal(await pending(), true, "formato histórico não libera a decisão como parecer corrente");
    for (const value of [legacyReport, { ...legacyReport, checks: undefined }]) {
      assert.equal(await queryValue(db, "select private.valid_course_ai_inspection_report_v1($1) value", [value]), false);
      await assert.rejects(record(db, "new-five-01", { value }), { code: "22023" });
      await assert.rejects(receipt(db, "legacy-five-01", before.basisHash, value), { code: "22023" });
    }
    assert.equal(await receipt(db, "not-saved-01", before.basisHash, report), null);
    const currentRequest = "50000000-0000-4000-8000-000000000011";
    const current = await record(db, currentRequest);
    const newReference = await createContentReviewReference({ principal, read: await read(db), requestId: currentRequest });
    assert.equal(await pending(), false);
    assert.equal(current.inspection.report.checks.length, 6);
    assert.equal(await queryValue(db,
      "select ai_inspection->>'evidenceContract' value from private.course_entities where course_id=$1 and entity_id='u1'", [COURSE]),
    "current-inspection-evidence-v1");
    assert.equal(await queryValue(db, "select private.valid_course_ai_inspection_report_v1($1) value", [report]), true);
    const adapter = Object.create(CourseSupabaseAdapter.prototype);
    adapter.publicAppUrl = "https://example.test";
    adapter.rpc = async (name, input) => {
      assert.equal(name, "get_course_ai_inspection_receipt_for_actor_v1", "o cliente consulta somente o recibo");
      return receipt(db, input.p_request_id, input.p_expected_basis_hash, input.p_report,
        input.p_actor_id, input.p_course_id, input.p_target_id);
    };
    await assert.rejects(executeHumanCourseTask({ adapter, principal, name: "registrar_inspecao",
      rawArguments: { referencia: reference, parecer: legacyReport } }), { code: "invalid_pedagogical_audit" });
    const recovered = await executeHumanCourseTask({ adapter, principal, name: "registrar_inspecao",
      rawArguments: { referencia: newReference, parecer: report } });
    assert.deepEqual(recovered.context.inspecaoIA.report, report);
    assert.deepEqual(await receipt(db, currentRequest, before.basisHash, report), { ...current, idempotent: true });
    assert.deepEqual(await record(db, currentRequest, { hash: before.basisHash, value: report }), { ...current, idempotent: true });
    const insufficient = { ...report, outcome: "needs_attention", findings: ["Realização ainda não demonstrada."],
      checks: report.checks.map(check => ({ ...check, result: check.dimension === "configuration" ? "insufficient" : "sufficient" })) };
    await record(db, "configuration-attention-01", { value: insufficient });
    assert.equal(await pending(), true, "a dificuldade registrada continua bloqueando a conclusão");
    await assert.rejects(executeHumanCourseTask({ adapter, principal, name: "registrar_inspecao",
      rawArguments: { referencia: newReference, parecer: report } }), { code: "PT409" });
    await assert.rejects(record(db, currentRequest, { hash: before.basisHash }), { code: "PT409" });
    const renewed = await record(db, "renewed-same-basis-01");
    assert.notEqual(renewed.inspection.inspectedAt, current.inspection.inspectedAt);
    await assert.rejects(receipt(db, currentRequest, before.basisHash, report), { code: "PT409" },
      "repetir o parecer em uma nova revisão não reativa o recibo antigo da mesma base");
    await db.exec("update private.course_entities set content=content||'{\"goal\":\"Base posterior\"}' where entity_id='ms'");
    assert.notEqual((await read(db)).basisHash, before.basisHash);
    await assert.rejects(receipt(db, "renewed-same-basis-01", before.basisHash, report), { code: "PT409" });
    const later = await record(db, "new-base-six-01");
    await assert.rejects(receipt(db, currentRequest, before.basisHash, report), { code: "PT409" });
    assert.deepEqual((await read(db)).inspection, later.inspection);
    await assert.rejects(receipt(db, currentRequest, before.basisHash, report, OWNER, COURSE, "u2"), { code: "23514" });
    await assert.rejects(receipt(db, currentRequest, "b".repeat(64), report), { code: "23514" });
    await assert.rejects(receipt(db, currentRequest, before.basisHash, report, OTHER), { code: "42501" });
    const otherCourse = "20000000-0000-4000-8000-000000000002";
    await db.query("insert into public.courses(id,owner_id) values($1,$2)", [otherCourse, OWNER]);
    await assert.rejects(receipt(db, currentRequest, before.basisHash, report, OWNER, otherCourse), { code: "23514" });
    await db.exec("select set_config('fixture.role','authenticated',false)");
    await assert.rejects(receipt(db, currentRequest, before.basisHash, report), { code: "42501" });
    assert.equal(await queryValue(db, "select has_function_privilege('authenticated','public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)','execute') value"), false);
    assert.equal(await queryValue(db, "select has_function_privilege('service_role','public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)','execute') value"), true);
  } finally { await db.close(); }
});

test("recibo compacto registra base focal acima de 76 KiB e corta o recibo anterior sem reescrevê-lo", async t => {
  const db = await fixture({ receiptFix: false });
  try {
    await installLearnerPassSchema(db);
    await largeFocalBasis(db);
    const before = await read(db);
    const bytes = await queryValue(db, "select pg_column_size(private.course_ai_inspection_payload_v1($1,'study_unit','u1')) value", [COURSE]);
    assert.ok(bytes > 76_502);
    assert.equal(before.pedagogicalBasis.studyUnits.length, 10);
    await assert.rejects(record(db, "large-original-01", { value: legacyReport }), { code: "23514", constraint: "course_change_receipts_result_v1" });
    assert.deepEqual(await read(db), before, "a recusa do recibo reverte a inspeção e a revisão na mesma transação");
    assert.equal(await queryValue(db, "select count(*)::int value from private.course_change_receipts"), 0);
    await db.exec(await migration(RECEIPT_MIGRATION));
    const oldSaved = await record(db, "large-original-01", { value: legacyReport });
    assert.equal(Object.hasOwn(oldSaved, "pedagogicalBasis"), false, "o comando retorna o parecer, a leitura retorna a base");
    assert.deepEqual((await read(db)).pedagogicalBasis, before.pedagogicalBasis);
    const oldReceipt = await queryValue(db, "select result value from private.course_change_receipts where request_id='large-original-01'");
    assert.equal(Object.hasOwn(oldReceipt, "pedagogicalBasis"), false);
    assert.equal(Object.hasOwn(oldReceipt.inspection, "report"), false);
    const receiptBytes = await queryValue(db, "select pg_column_size(result) value from private.course_change_receipts where request_id='large-original-01'");
    assert.ok(receiptBytes < 4096);
    await db.exec(await migration(CONFIGURATION_MIGRATION));
    await db.exec(await migration(CURRENT_EVIDENCE_MIGRATION));
    await applyInspectionClaims(db);
    await assert.rejects(receipt(db, "large-original-01", before.basisHash, legacyReport), { code: "22023" });
    assert.deepEqual(await queryValue(db, "select result value from private.course_change_receipts where request_id='large-original-01'"),
      oldReceipt, "o recibo anterior permanece íntegro no histórico, sem conversão");
    const saved = normalizeCourseContentInspection(await record(db, "large-current-01", { value: report }));
    assert.deepEqual(await record(db, "large-current-01", { hash: before.basisHash, value: report }), { ...saved, idempotent: true });
    const laterReport = { ...report, summary: "Inspeção posterior sobre a mesma base." };
    const later = await record(db, "large-later-01", { value: laterReport });
    assert.ok(later.courseRevision > saved.courseRevision);
    const newReceiptBytes = await queryValue(db, "select pg_column_size(result) value from private.course_change_receipts where request_id='large-current-01'");
    assert.ok(newReceiptBytes < 4096);
    await assert.rejects(record(db, "large-current-01", { hash: before.basisHash, value: report }), { code: "PT409" });
    assert.deepEqual((await read(db)).inspection, later.inspection, "recibo substituído não restaura o parecer anterior");
    await assert.rejects(record(db, "large-current-01", { hash: before.basisHash, value: laterReport }), { code: "23514" });
    await assert.rejects(record(db, "large-current-01", { id: "u2", hash: before.basisHash, value: report }), { code: "23514" });
    await assert.rejects(record(db, "large-current-01", { actor: OTHER, hash: before.basisHash, value: report }), { code: "42501" });
    await db.exec("update private.course_entities set content=content||'{\"title\":\"Base concorrente\"}' where entity_id='u2'");
    const current = await read(db);
    assert.notEqual(current.basisHash, before.basisHash);
    await assert.rejects(record(db, "stale-new-attempt", { hash: before.basisHash }), { code: "PT409" });
    await assert.rejects(record(db, "large-later-01", { hash: before.basisHash, value: laterReport }), { code: "PT409" });
    assert.deepEqual(await read(db), current, "replay não altera a revisão ou a base concorrente");
    t.diagnostic(`Base completa: ${bytes} bytes; recibo compacto: ${receiptBytes} bytes.`);
  } finally { await db.close(); }
});

test("parecer máximo Unicode permanece integral e cabe no replay sem duplicação no recibo", async t => {
  const db = await fixture();
  try {
    const quote = "😀".repeat(500);
    const maximum = { summary: "😀".repeat(2000), outcome: "needs_attention", findings: Array(20).fill("😀".repeat(1000)),
      checks: report.checks.map(check => ({ ...check, result: "insufficient", reason: "😀".repeat(1000), evidence: Array(6).fill(quote) })) };
    assert.deepEqual(normalizeCourseContentInspectionReport(maximum), maximum);
    assert.equal(await queryValue(db, "select private.valid_course_ai_inspection_report_v1($1::jsonb) value", [maximum]), true);
    const reportBytes = await queryValue(db, "select pg_column_size($1::jsonb) value", [maximum]);
    assert.ok(reportBytes > 65536, "retirar somente pedagogicalBasis não basta");
    await db.query("update private.course_entities set content=content||jsonb_build_object('goal',$1::text) where entity_id='ms'", [quote]);
    const before = await read(db);
    const saved = normalizeCourseContentInspection(await record(db, "unicode-maximum-01", { value: maximum }));
    assert.deepEqual(saved.inspection.report, maximum);
    assert.deepEqual((await read(db)).inspection.report, maximum);
    assert.deepEqual((await read(db)).pedagogicalBasis, before.pedagogicalBasis);
    const receiptBytes = await queryValue(db, "select pg_column_size(result) value from private.course_change_receipts where request_id='unicode-maximum-01'");
    assert.ok(receiptBytes < 4096);
    assert.deepEqual(await record(db, "unicode-maximum-01", { hash: before.basisHash, value: maximum }), { ...saved, idempotent: true });
    const later = await record(db, "unicode-later-01");
    await assert.rejects(receipt(db, "unicode-maximum-01", before.basisHash, maximum), { code: "PT409" });
    assert.deepEqual((await read(db)).inspection, later.inspection);
    await assert.rejects(db.query("insert into private.course_change_receipts(actor_id,request_id,operation,course_id,request_hash,result) values($1,'oversize-control','record_ai_inspection',$2,$3,$4)",
      [OWNER, COURSE, "a".repeat(64), { inspection: { report: maximum } }]), { code: "23514", constraint: "course_change_receipts_result_v1" });
    t.diagnostic(`Parecer máximo: ${reportBytes} bytes; recibo: ${receiptBytes} bytes.`);
  } finally { await db.close(); }
});

test("recibos anteriores são cortados sem reescrita; repetição simultânea atual não duplica inspeção", async () => {
  const db = await fixture({ receiptFix: false });
  try {
    await installLearnerPassSchema(db);
    await db.exec(functionSql(await migration("20260909025135_contextual_curricular_map_reference.sql"),
      "public.get_course_change_receipt_for_actor_v1"));
    const generic = (request, operation = "record_ai_inspection") => queryValue(db, `select
      public.get_course_change_receipt_for_actor_v1($1,$2,$3,$4,
        (select request_hash from private.course_change_receipts where actor_id=$1 and request_id=$4)) value`,
    [OWNER, COURSE, operation, request]);
    const before = await read(db);
    const legacy = await record(db, "legacy-receipt-01", { value: legacyReport });
    assert.ok(legacy.pedagogicalBasis);
    const legacyReceipt = await queryValue(db, "select result value from private.course_change_receipts where request_id='legacy-receipt-01'");
    assert.deepEqual((await generic("legacy-receipt-01")).result.inspection.report, legacyReport,
      "antes do corte o leitor genérico expunha o resultado integral");
    await db.exec(await migration(RECEIPT_MIGRATION));
    await db.exec(await migration(CONFIGURATION_MIGRATION));
    const preContract = await record(db, "precontract-six-01", { value: report });
    assert.equal(preContract.inspection.report.checks.length, 6);
    const preContractReceipt = await queryValue(db, "select result value from private.course_change_receipts where request_id='precontract-six-01'");
    await db.exec(await migration(CURRENT_EVIDENCE_MIGRATION));
    await applyInspectionClaims(db);
    assert.deepEqual(await queryValue(db, "select result value from private.course_change_receipts where request_id='legacy-receipt-01'"), legacyReceipt);
    assert.deepEqual(await queryValue(db, "select result value from private.course_change_receipts where request_id='precontract-six-01'"), preContractReceipt);
    await assert.rejects(generic("legacy-receipt-01"), { code: "22023" });
    await assert.rejects(generic("precontract-six-01"), { code: "22023" });
    await assert.rejects(generic("legacy-receipt-01", "set_content_review"), { code: "23514" });
    await assert.rejects(receipt(db, "legacy-receipt-01", before.basisHash, legacyReport), { code: "22023" });
    await assert.rejects(record(db, "legacy-receipt-01", { hash: before.basisHash, value: legacyReport }), { code: "22023" });
    await assert.rejects(receipt(db, "precontract-six-01", before.basisHash, report), { code: "23514" });
    await assert.rejects(record(db, "precontract-six-01", { hash: before.basisHash, value: report }), { code: "23514" });
    const laterReport = { ...report, summary: "Parecer posterior ao recibo legado." };
    const revision = (await read(db)).courseRevision;
    // PGlite serializes these submissions on one connection. The production
    // actor/request and course locks are retained in the real function body.
    const attempts = await Promise.all([record(db, "same-request-01", { value: laterReport }),
      record(db, "same-request-01", { value: laterReport })]);
    assert.deepEqual(attempts.map(value => value.idempotent).sort(), [false, true]);
    assert.equal((await read(db)).courseRevision, revision + 1);
    const saved = attempts.find(value => !value.idempotent);
    assert.deepEqual(await record(db, "same-request-01", { hash: before.basisHash, value: laterReport }), { ...saved, idempotent: true });
    await assert.rejects(generic("same-request-01"), { code: "22023" });
    const current = await read(db);
    assert.deepEqual(current.inspection.report, laterReport);
    const otherCourse = "20000000-0000-4000-8000-000000000002";
    await db.query("insert into public.courses(id,owner_id) values($1,$2)", [otherCourse, OWNER]);
    await assert.rejects(queryValue(db, "select public.record_course_ai_inspection_for_actor_v1($1,$2,'study_unit','u1',$3,$4,'same-request-01') value",
      [OWNER, otherCourse, before.basisHash, laterReport]), { code: "23514" });
    await assert.rejects(queryValue(db, "select public.record_course_ai_inspection_for_actor_v1($1,$2,'microsequence_explanation','u1',$3,$4,'same-request-01') value",
      [OWNER, COURSE, before.basisHash, laterReport]), { code: "23514" });
    await db.query(`insert into private.course_change_receipts(actor_id,request_id,operation,course_id,request_hash,result)
      values($1,'review-receipt-01','set_content_review',$2,repeat('b',64),'{"changed":true}')`, [OWNER, COURSE]);
    assert.deepEqual(await generic("review-receipt-01", "set_content_review"),
      { status: "confirmed", result: { changed: true, idempotent: true } });
    await db.query("update public.courses set owner_id=$1 where id=$2", [OTHER, COURSE]);
    await assert.rejects(record(db, "same-request-01", { hash: before.basisHash, value: laterReport }), { code: "42501" });
    assert.equal(await queryValue(db, "select count(*)::int value from private.course_change_receipts where operation='record_ai_inspection'"), 3);
  } finally { await db.close(); }
});

test("inspeção semântica é protegida, idempotente, vinculada à base e não altera conteúdo", async () => {
  const db = await fixture();
  try {
    const legacy = normalizeCourseContentInspection(await read(db));
    assert.equal(legacy.inspection.state, "pending");
    assert.equal(legacy.pedagogicalBasis.studyUnits.length, 2);
    await db.exec("update private.course_entities set content=jsonb_set(content,'{title}','\"Edição humana\"'),version=version+1 where entity_id='u1'");
    const pending = await read(db);
    assert.equal(pending.inspection.state, "pending");
    assert.equal((await read(db, "u2")).inspection.state, "pending");
    await assert.rejects(record(db, "old-basis-01", { hash: legacy.basisHash }), { code: "PT409" });
    await assert.rejects(record(db, "other-actor-01", { actor: OTHER, hash: pending.basisHash }), { code: "42501" });
    await assert.rejects(db.exec("update private.course_entities set ai_inspection='{}' where entity_id='u1'"), { code: "42501" });
    await assert.rejects(db.exec("update private.course_entities set content=content||'{\"aiInspection\":{}}' where entity_id='u1'"), { code: "42501" });
    await db.query("select set_config('aralearn.ai_inspection_write','semantic-inspection-command',false)");
    await assert.rejects(db.query("update private.course_entities set ai_inspection=jsonb_build_object('basisHash',$1::text,'evidenceContract','current-inspection-evidence-v1','inspectedAt',now(),'report',$2::jsonb) where course_id=$3::uuid and entity_id='u1'",
      [legacy.basisHash, JSON.stringify(report), COURSE]), { code: "42501" },
    "gatilho rejeita escrita alternativa com base divergente");
    const ungrounded = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Edição humana"] })) };
    await assert.rejects(db.query("update private.course_entities set ai_inspection=jsonb_build_object('basisHash',$1::text,'evidenceContract','current-inspection-evidence-v1','inspectedAt',now(),'report',$2::jsonb) where course_id=$3::uuid and entity_id='u1'",
      [pending.basisHash, JSON.stringify(ungrounded), COURSE]), { code: "42501" },
    "gatilho rejeita parecer sem evidência apresentada");
    await db.query("select set_config('aralearn.ai_inspection_write','',false)");
    const before = await queryValue(db, "select jsonb_build_object('content',content,'version',version) value from private.course_entities where entity_id='u1'");
    const saved = normalizeCourseContentInspection(await record(db, "inspection-01"));
    assert.equal(saved.inspection.state, "current");
    assert.equal(saved.changed, true);
    assert.deepEqual(await queryValue(db, "select jsonb_build_object('content',content,'version',version) value from private.course_entities where entity_id='u1'"), before);
    assert.deepEqual(await record(db, "inspection-01"), { ...saved, idempotent: true });
    const noOp = await record(db, "inspection-02");
    assert.equal(noOp.changed, false);
    assert.equal(noOp.courseRevision, saved.courseRevision);
    await assert.rejects(record(db, "inspection-01", { value: { ...report, summary: "Outro parecer" } }), { code: "23514" });
    const retained = await record(db, "inspection-03", { value: { ...report, summary: "Preferência humana mantida.",
      outcome: "human_preference_retained", findings: ["Foi mantida a forma bibliográfica escolhida pelo autor."] } });
    assert.equal(retained.inspection.report.outcome, "human_preference_retained");
    assert.deepEqual((await read(db)).inspection, retained.inspection);
  } finally { await db.close(); }
});

test("fontes, citações e estilo invalidam somente consumidores pertinentes, sem fila duplicada", async () => {
  const db = await fixture();
  try {
    await record(db, "sources-before-01");
    await record(db, "other-before-01", { id: "u2" });
    await db.exec("update private.course_sources set title='Não usada corrigida' where source_id='unused'");
    assert.equal((await read(db)).inspection.state, "current");
    await db.exec("update private.course_sources set title='Fonte A corrigida' where source_id='source-a'");
    assert.equal((await read(db)).inspection.state, "pending");
    assert.equal((await read(db, "u2")).inspection.state, "current");
    await record(db, "sources-after-01");
    await db.exec("update public.courses set bibliography_style='apa7'");
    assert.equal((await read(db)).inspection.state, "pending");
    assert.equal((await read(db, "u2")).inspection.state, "current");
    await record(db, "style-after-01");
    await db.exec("update private.course_source_attribution_sources set relation='adapted_from'");
    assert.equal((await read(db)).inspection.state, "pending");
    await db.exec("update private.course_sources set title='Outra alteração' where source_id='source-a'");
    assert.equal((await read(db)).inspection.state, "pending");
    assert.equal(await queryValue(db, "select count(*)::int value from private.course_entities where ai_inspection is not null"), 3);
    await db.exec("select set_config('fixture.role','authenticated',false)");
    await assert.rejects(read(db), { code: "42501" });
  } finally { await db.close(); }
});

test("parecer acompanha objetivo, requisito, Explicação e prática focal; trechos inventados são recusados no banco", async () => {
  const db = await fixture();
  try {
    const requirementId = "40000000-0000-4000-8000-000000000004";
    await db.query("insert into private.course_instructional_plan_items values($1,$2,'evidence_requirement','Relacionar perda e recuperação','Justificar o mecanismo')", [COURSE, requirementId]);
    await db.query("insert into private.course_design_target_plan_items values($1,'ms',$2)", [COURSE, requirementId]);
    const focused = await read(db);
    assert.equal(focused.pedagogicalBasis.planItems[0].statement, "Relacionar perda e recuperação");
    // Paridade com o domínio: citação do plano (descrição do requisito) existe na
    // base, mas não é texto apresentado; o material do próprio alvo é aceito.
    const planOnly = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Justificar o mecanismo"] })) };
    await assert.rejects(record(db, "focal-plan-only-01", { value: planOnly }), { code: "22023" });
    const grounded = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Base da unidade Primeira."] })) };
    await record(db, "focal-basis-01", { value: grounded });
    const invented = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Trecho inventado"] })) };
    await assert.rejects(record(db, "focal-invented-01", { value: invented }), { code: "22023" });
    for (const [index, sql] of [
      "update private.course_entities set content=content||'{\"goal\":\"Relacionar mecanismos\"}' where entity_id='ms'",
      "update private.course_instructional_plan_items set description='Justificar com um caso de perda'",
      "update private.course_entities set content=jsonb_set(content,'{explanation,title}','\"Outra base\"') where entity_id='ms'",
      "update private.course_entities set content=content||'{\"title\":\"Outra prática\"}' where entity_id='u2'"
    ].entries()) {
      const before = await read(db);
      await db.exec(sql);
      assert.notEqual((await read(db)).basisHash, before.basisHash);
      assert.equal((await read(db)).inspection.state, "pending");
      await assert.rejects(record(db, `focal-stale-${index}`, { hash: before.basisHash }), { code: "PT409" });
      const current = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Base da unidade Primeira."] })) };
      await record(db, `focal-refresh-${index}`, { value: current });
    }
  } finally { await db.close(); }
});

test("auditoria reúne ocorrência e âncora selecionada; divergência semântica permanece pendente e mudanças invalidam o parecer", async () => {
  const db = await fixture();
  try {
    const claim = "Interseção contém os elementos presentes nos dois conjuntos.";
    const wrong = "Uma tabela-verdade enumera valorações lógicas.";
    const supported = "Um elemento pertence à interseção quando está em ambos os conjuntos.";
    await db.query(`update private.course_entities set content=content||$1::jsonb,
      design_application='{"mode":"theory","practiceApplications":[]}'::jsonb where entity_id='u1'`,
    [JSON.stringify({ content: [{ id: "claim", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: claim } }] })]);
    const occurrence = [{
      occurrenceId: "occurrence-a", resourceId: "claim", slot: "content", path: "text", quote: claim, prefix: null, suffix: null
    }];
    await db.query("update private.course_source_attribution_sources set relation='supported_by',occurrences=$1::jsonb",
      [JSON.stringify(occurrence)]);
    await db.query("insert into private.course_source_anchors(course_id,anchor_id,source_id,selector,human_locator,verification_excerpt) values($1,'selected','source-a',$2,'seção lógica',$3),($1,'unselected','source-a',$4,'seção conjuntos',$5)",
      [COURSE, { kind: "text_quote", exact: wrong }, wrong, { kind: "text_quote", exact: supported }, supported]);
    await db.query("insert into private.course_source_attribution_anchors(course_id,attribution_id,anchor_id) values($1,$2,'selected')", [COURSE, ATTRIBUTION]);
    const before = await read(db);
    const [citation] = before.pedagogicalBasis.citations;
    assert.equal(citation.targetId, "u1");
    assert.equal(citation.targetTitle, "Primeira");
    assert.equal(citation.links[0].source.title, "Fonte A");
    assert.equal(citation.links[0].occurrences[0].quote, claim);
    assert.equal(citation.links[0].anchors[0].verificationExcerpt, wrong);
    assert.doesNotMatch(JSON.stringify(before.pedagogicalBasis), /Um elemento pertence/);
    assert.deepEqual((await read(db, "u2")).pedagogicalBasis.citations, []);
    const explanationBefore = await read(db, "ms", OWNER, "microsequence_explanation");
    assert.equal(explanationBefore.pedagogicalBasis.citations[0].links[0].anchors[0].verificationExcerpt, wrong);
    const critique = { ...report, outcome: "needs_attention", findings: ["A âncora descreve valorações, sem sustentar a afirmação de pertença simultânea."],
      checks: report.checks.map(check => check.dimension === "representation"
        ? { ...check, result: "insufficient", reason: "A obra existe, mas a passagem selecionada trata de outro conceito.", evidence: [claim, wrong] }
        : { ...check, evidence: [claim] }) };
    await record(db, "source-semantic-01", { value: critique });
    assert.equal(await queryValue(db, "select private.course_ai_inspection_pending_v1($1,'study_unit','u1') value", [COURSE]), true);
    const wrongSelectedEvidence = { ...critique, checks: critique.checks.map(check => ({ ...check, evidence: [supported] })) };
    await assert.rejects(record(db, "source-unselected-01", { value: wrongSelectedEvidence }), { code: "22023" });
    await db.exec("update private.course_source_attribution_anchors set anchor_id='unselected'");
    const after = await read(db);
    assert.notEqual(after.basisHash, before.basisHash);
    assert.equal(after.inspection.state, "pending");
    assert.notEqual((await read(db, "ms", OWNER, "microsequence_explanation")).basisHash, explanationBefore.basisHash);
    assert.equal(after.pedagogicalBasis.citations[0].links[0].anchors[0].verificationExcerpt, supported);
    await assert.rejects(record(db, "source-stale-01", { hash: before.basisHash }), { code: "PT409" });
    const corrected = { ...report, checks: report.checks.map(check => ({ ...check, evidence: [claim, supported] })) };
    await record(db, "source-corrected-01", { value: corrected });
    const current = await read(db);
    assert.equal(current.inspection.state, "current");
    assert.doesNotThrow(() => normalizePedagogicalAudit(corrected.checks, current.pedagogicalBasis));
    assert.doesNotThrow(() => requirePedagogicalAuditConsistency(corrected, current.pedagogicalBasis));
    const sourceBlocked = async (label, request) => {
      const readCurrent = await read(db);
      const candidate = { ...corrected, summary: `Parecer consistente bloqueado por ${label}.` };
      assert.equal(await queryValue(db,
        "select private.course_pedagogical_report_grounded_v1($1::jsonb,$2::jsonb) value",
        [JSON.stringify(candidate), JSON.stringify(readCurrent.pedagogicalBasis)]), false, label);
      assert.throws(() => requirePedagogicalAuditConsistency(candidate, readCurrent.pedagogicalBasis),
        { code: "invalid_pedagogical_audit" }, label);
      await assert.rejects(record(db, request, { hash: readCurrent.basisHash, value: candidate }), { code: "22023" }, label);
    };
    await db.exec("update private.course_source_attribution_sources set occurrences='[]'::jsonb");
    await sourceBlocked("vínculo sem ocorrência", "source-missing-occ-01");
    await db.query("update private.course_source_attribution_sources set occurrences=$1::jsonb", [JSON.stringify(occurrence)]);
    await db.exec("delete from private.course_source_attribution_anchors");
    await sourceBlocked("vínculo sem âncora", "source-missing-anchor-01");
    await db.query("insert into private.course_source_attribution_anchors(course_id,attribution_id,anchor_id) values($1,$2,'unselected')",
      [COURSE, ATTRIBUTION]);
    await db.query(`insert into private.course_source_attachments(course_id,source_id,content_hash,status,public_file_access)
      values($1,'source-a',$2,'active','private'),($1,'source-a',$3,'removed','private')`,
    [COURSE, "f".repeat(64), "e".repeat(64)]);
    await sourceBlocked("âncora vencida", "source-expired-anchor-01");
    await db.exec("delete from private.course_source_attachments");
    await db.exec("update private.course_sources set status='retired' where source_id='source-a'");
    await sourceBlocked("fonte indisponível", "source-retired-01");
    await db.exec("update private.course_sources set status='active' where source_id='source-a'");
    assert.equal((await read(db)).inspection.state, "current");
  } finally { await db.close(); }
});

// Detector da ordem curricular na base: o conteúdo persistido não guarda
// 'position' e os IDs ficam fora da ordem curricular. O corpo anterior caía em
// entity_id; a correção expõe e ordena por course_entities.position.
test("position das Unidades entra na base/hash de inspeção", async () => {
  const db = await fixture();
  try {
    const content = (id, role) => ({ title: id, role, topics: [],
      content: [{ id: `p-${id}`, package: "aralearn.resource.paragraph", version: "1.0.0",
        data: { text: `Corpo sintético de ${id}.` } }],
      response: role === "practice" ? { id: `r-${id}`, package: "aralearn.response.choice", version: "1.0.0",
        data: { question: "Escolha.", selectionMode: "single", selectionCriterion: "correct", options: [
          { id: "a", kind: "text", text: "Certa.", feedback: "Retoma o critério." },
          { id: "b", kind: "text", text: "Errada.", feedback: "Confunde o critério." }], answerIds: ["a"] } } : null,
      feedback: [] });
    const design = { mode: "practice", practiceApplications: [] };
    const snapshot = { appliedAt: "2026-09-30T00:00:00Z",
      parameters: [{ parameterId: "practicePlacement", value: "after_explanation" }] };
    // Ordem curricular u1,u2,aa,ab,ac difere da ordem textual aa,ab,ac,u1,u2.
    for (const [id, position, role] of [["u1", 1, "theory"], ["u2", 2, "theory"],
      ["aa", 3, "theory"], ["ab", 4, "practice"], ["ac", 5, "practice"]]) {
      await db.query(`insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content,design_application,design_snapshot)
        values($1,'study_unit',$2,'ms',$3,$4,$5,$6) on conflict(course_id,entity_type,entity_id) do update
        set position=excluded.position,content=excluded.content,design_application=excluded.design_application,design_snapshot=excluded.design_snapshot`,
        [COURSE, id, position, content(id, role), design, snapshot]);
    }
    await db.query(`insert into private.course_entities(course_id,entity_type,entity_id,parent_id,position,content) values
      ($1,'microsequence','ms-other','lesson',0,$2),($1,'study_unit','w1','ms-other',1,$3),($1,'study_unit','w2','ms-other',2,$4)`,
      [COURSE, { title: "Fora do foco", dependsOn: [], explanation: { title: "Fora do foco", content: [] } },
        { title: "w1", content: [] }, { title: "w2", content: [] }]);

    const hashOf = (kind, id) => queryValue(db,
      "select private.course_ai_inspection_basis_hash_v1($1,$2,$3) value", [COURSE, kind, id]);
    const orderOf = basis => basis.studyUnits.map(unit => [unit.id, unit.position]);
    const reviewState = () => queryValue(db,
      "select private.course_content_review_v1($1,'microsequence_explanation','ms')->>'state' value", [COURSE]);
    const recordExplanation = (hash, request, value = report) => queryValue(db,
      "select public.record_course_ai_inspection_for_actor_v1($1,$2,'microsequence_explanation','ms',$3,$4,$5) value",
      [OWNER, COURSE, hash, value, request]);

    // Controle de regressão: com o corpo anterior, trocar posições não mudava o hash.
    const legacyFunction = functionSql(await migration("20260924175938_revisao_v7_focal_audit_basis.sql"),
      "private.course_pedagogical_basis_v1").replace("create function", "create or replace function");
    await db.exec(legacyFunction);
    const legacyHash = await hashOf("study_unit", "u1");
    await swapPositions(db, "u1", "ac");
    assert.equal(await hashOf("study_unit", "u1"), legacyHash,
      "o corpo anterior precisa reproduzir a falha que o detector cobre");
    await swapPositions(db, "u1", "ac");

    await db.exec(`update private.course_entities
      set content=jsonb_set(content,'{explanation,content}',
        '[{"id":"exp-body","package":"aralearn.resource.paragraph","version":"1.0.0",
          "data":{"text":"Explicação própria da microssequência."}}]'::jsonb)
      where course_id='${COURSE}' and entity_id='ms'`);
    await db.exec(await migration("20260930010000_pedagogical_basis_study_order.sql"));
    const basisOid = "'private.course_pedagogical_basis_v1(uuid,text,text)'::regprocedure";
    assert.equal(await queryValue(db, `select prosecdef value from pg_proc where oid=${basisOid}`), true,
      "a base mantém security definer");
    assert.deepEqual(await queryValue(db, `select proconfig value from pg_proc where oid=${basisOid}`),
      ["search_path=pg_catalog"], "a base mantém o search_path fixo");
    assert.equal(await queryValue(db,
      "select has_function_privilege('authenticated','private.course_pedagogical_basis_v1(uuid,text,text)','execute') value"), false,
      "a base continua revogada de anon/authenticated/service_role");
    const before = await read(db, "u1");
    assert.deepEqual(orderOf(before.pedagogicalBasis),
      [["u1", 1], ["u2", 2], ["aa", 3], ["ab", 4], ["ac", 5]],
      "a base precisa seguir a coluna position, não a ordem textual dos IDs");
    assert.ok(before.pedagogicalBasis.studyUnits.every(unit => Number.isInteger(unit.position)));
    const preservedById = new Map(before.pedagogicalBasis.studyUnits.map(unit => [unit.id,
      { content: unit.content, application: unit.application, design: unit.design }]));
    const beforeUnitHash = await hashOf("study_unit", "u1");
    const beforeExplanationHash = await hashOf("microsequence_explanation", "ms");
    const beforeOutsideHash = await hashOf("microsequence_explanation", "ms-other");
    const beforeCitations = JSON.stringify(before.pedagogicalBasis.citations);
    await db.query("update private.course_entities set content_review=$3::jsonb where course_id=$1 and entity_id=$2",
      [COURSE, "ms", { basisHash: await queryValue(db,
        "select private.course_content_basis_hash_v1($1,'microsequence_explanation','ms') value", [COURSE]),
        reviewedAt: "2026-09-30T00:00:00Z", reviewedBy: OWNER }]);
    assert.equal(await reviewState(), "current");
    const synthetic = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Corpo sintético de u1."] })) };
    const chapterEvidence = { alignment: "Explicação própria da microssequência.",
      evidence: "Corpo sintético de ab.", representation: "Explicação própria da microssequência.",
      feedback: "Retoma o critério.", sufficiency: "Explicação própria da microssequência.",
      configuration: "Explicação própria da microssequência." };
    const syntheticExplanation = { ...report,
      checks: report.checks.map(check => ({ ...check, evidence: [chapterEvidence[check.dimension]] })) };
    await record(db, "order-unit-01", { value: synthetic });
    await recordExplanation(beforeExplanationHash, "order-explanation-01", syntheticExplanation);

    await swapPositions(db, "u1", "ac");
    const after = await read(db, "u1");
    assert.deepEqual(orderOf(after.pedagogicalBasis),
      [["ac", 1], ["u2", 2], ["aa", 3], ["ab", 4], ["u1", 5]]);
    assert.notEqual(after.basisHash, before.basisHash, "trocar position precisa mudar o hash da Unidade");
    assert.equal(after.inspection.state, "pending");
    assert.notEqual(await hashOf("microsequence_explanation", "ms"), beforeExplanationHash,
      "trocar position precisa invalidar também a Explicação da microssequência");
    assert.equal((await read(db, "ms", OWNER, "microsequence_explanation")).inspection.state, "pending");
    assert.equal(await hashOf("microsequence_explanation", "ms-other"), beforeOutsideHash,
      "outra microssequência não pode ser invalidada pela ordem deste foco");
    const stored = (await db.query("select ai_inspection from private.course_entities where course_id=$1 and entity_id='u1'",
      [COURSE])).rows[0].ai_inspection;
    assert.equal(stored.basisHash, beforeUnitHash, "o parecer gravado não é reescrito nem promovido a current");
    await assert.rejects(record(db, "order-stale-01", { hash: beforeUnitHash }), { code: "PT409" });
    for (const unit of after.pedagogicalBasis.studyUnits) assert.deepEqual(
      { content: unit.content, application: unit.application, design: unit.design }, preservedById.get(unit.id),
      "conteúdo, aplicação e design não mudam ao trocar a ordem");
    assert.equal(JSON.stringify(after.pedagogicalBasis.citations), beforeCitations);
    assert.equal(await reviewState(), "current", "a revisão humana do conteúdo não depende da ordem das Unidades");
    await record(db, "order-unit-02", { hash: await hashOf("study_unit", "u1"), value: synthetic });
    assert.equal((await read(db, "u1")).inspection.state, "current");
  } finally { await db.close(); }
});

test("capítulo e prática associada: escrita/leitura transacional, recusa de outro alvo e conclusão própria", async () => {
  const db = await fixture();
  try {
    await installLearnerPass(db);
    const chapterText = "O capítulo explica por que a mensagem libera a ação seguinte.";
    const task1 = "A mensagem chega e libera a próxima ação.";
    const feedback1 = "A mensagem libera a próxima ação porque retira a espera.";
    const task2 = "O relatório confirma a entrega registrada.";
    const feedback2 = "O relatório confirma a entrega e encerra a espera.";
    await db.query(`update private.course_entities set content=jsonb_set(content,'{explanation,content}',$1::jsonb)
      where course_id=$2 and entity_id='ms'`,
    [JSON.stringify([{ id: "exp-own", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: chapterText } }]), COURSE]);
    const choice = (id, question, text, correctFeedback, wrongFeedback) => ({ id, package: "aralearn.response.choice", version: "1.0.0",
      data: { question, selectionMode: "single", selectionCriterion: "correct",
        options: [{ id: `${id}-a`, kind: "text", text, feedback: correctFeedback },
          { id: `${id}-b`, kind: "text", text: "Outra resposta.", feedback: wrongFeedback }], answerIds: [`${id}-a`] } });
    const practice = (id, title, text, response) => ({ title, role: "practice", topics: [],
      content: [{ id: `p-${id}`, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } }],
      response, feedback: [] });
    await db.query("update private.course_entities set content=$3::jsonb,design_application=$4::jsonb where course_id=$1 and entity_id=$2",
      [COURSE, "u1", JSON.stringify(practice("u1", "Prática da mensagem", task1,
        choice("r-u1", "Qual ação a mensagem libera?", "A próxima ação.", feedback1, "A espera continua sem a mensagem."))),
      JSON.stringify({ mode: "practice", practiceApplications: [] })]);
    await db.query("update private.course_entities set content=$3::jsonb,design_application=$4::jsonb where course_id=$1 and entity_id=$2",
      [COURSE, "u2", JSON.stringify(practice("u2", "Prática do relatório", task2,
        choice("r-u2", "O que o relatório confirma?", "A entrega registrada.", feedback2, "O relatório não confirma a espera."))),
      JSON.stringify({ mode: "practice", practiceApplications: [] })]);

    const chapterRead = await read(db, "ms", OWNER, "microsequence_explanation");
    const chapterBasis = chapterRead.pedagogicalBasis;
    const chapterReport = { summary: "O capítulo fundamenta a explicação no próprio texto e na prática associada.",
      outcome: "consistent", findings: [], checks: [
        { dimension: "alignment", result: "sufficient", reason: "A passagem do capítulo responde à relação anunciada.", evidence: [chapterText] },
        { dimension: "evidence", result: "sufficient", reason: "A tarefa apresenta a mensagem antes de pedir a ação.", evidence: [task1] },
        { dimension: "representation", result: "sufficient", reason: "O capítulo nomeia a relação sem depender do retorno.", evidence: [chapterText] },
        { dimension: "feedback", result: "sufficient", reason: "O retorno explica por que a mensagem libera a ação.", evidence: [feedback1] },
        { dimension: "sufficiency", result: "sufficient", reason: "O ensino do capítulo justifica a relação pedida.", evidence: [chapterText] },
        { dimension: "configuration", result: "sufficient", reason: "A prática aparece como oportunidade declarada na configuração.", evidence: [chapterText] }
      ] };
    assert.doesNotThrow(() => normalizePedagogicalAudit(chapterReport.checks, chapterBasis));
    assert.doesNotThrow(() => requirePedagogicalAuditConsistency(chapterReport, chapterBasis));
    const saved = await record(db, "chapter-practice-01", { id: "ms", kind: "microsequence_explanation",
      hash: chapterRead.basisHash, value: chapterReport });
    assert.equal(saved.inspection.state, "current");
    assert.deepEqual(saved.inspection.report, chapterReport);
    const persisted = await read(db, "ms", OWNER, "microsequence_explanation");
    assert.equal(persisted.inspection.state, "current");
    assert.deepEqual(persisted.inspection.report, chapterReport);

    const reading = { trecho: "O capítulo explica", interpretacao: "O capítulo relaciona a mensagem e a ação liberada.",
      premissa: "A relação está no próprio capítulo.", origem: "tela" };
    const comparison = "O capítulo explica que a mensagem libera a ação seguinte e o retorno confirma a mesma relação.";
    assert.doesNotThrow(() => prepareLearnerReport(chapterReport, comparison, reading, chapterBasis));
    const coincident = { ...chapterReport, checks: chapterReport.checks.map(check => check.dimension === "alignment"
      ? { ...check, reason: chapterText } : check) };
    assert.throws(() => prepareLearnerReport(coincident, comparison, reading, chapterBasis),
      { code: "invalid_course_learner_pass" }, "a conclusão não pode repetir a própria evidência");

    const mismatched = { ...chapterReport, summary: "O capítulo usa tarefa e retorno de práticas distintas.",
      checks: chapterReport.checks.map(check => check.dimension === "feedback" ? { ...check, evidence: [feedback2] } : check) };
    assert.throws(() => normalizePedagogicalAudit(mismatched.checks, chapterBasis), { code: "invalid_pedagogical_audit" });
    await assert.rejects(record(db, "chapter-mismatch-01", { id: "ms", kind: "microsequence_explanation",
      hash: chapterRead.basisHash, value: mismatched }), { code: "22023" },
    "tarefa e retorno precisam pertencer à mesma prática do capítulo");
    const borrowed = { ...chapterReport, summary: "O capítulo tenta fundamentar a suficiência apenas na unidade.",
      checks: chapterReport.checks.map(check => check.dimension === "sufficiency" ? { ...check, evidence: [task1] } : check) };
    assert.throws(() => normalizePedagogicalAudit(borrowed.checks, chapterBasis), { code: "invalid_pedagogical_audit" });
    await assert.rejects(record(db, "chapter-borrowed-01", { id: "ms", kind: "microsequence_explanation",
      hash: chapterRead.basisHash, value: borrowed }), { code: "22023" },
    "a suficiência do capítulo precisa citar o próprio capítulo");

    const u1Read = await read(db, "u1");
    const u1Basis = u1Read.pedagogicalBasis;
    const unitReport = { summary: "A unidade demonstra a tarefa e o retorno da própria prática.", outcome: "consistent", findings: [],
      checks: chapterReport.checks.map(check => ({ ...check, evidence: [check.dimension === "feedback" ? feedback1 : task1] })) };
    assert.doesNotThrow(() => normalizePedagogicalAudit(unitReport.checks, u1Basis));
    await record(db, "unit-own-01", { id: "u1", hash: u1Read.basisHash, value: unitReport });
    assert.equal((await read(db, "u1")).inspection.state, "current");
    const otherTarget = { ...unitReport, summary: "A unidade tenta usar o retorno da prática vizinha.",
      checks: unitReport.checks.map(check => check.dimension === "feedback" ? { ...check, evidence: [feedback2] } : check) };
    assert.throws(() => normalizePedagogicalAudit(otherTarget.checks, u1Basis), { code: "invalid_pedagogical_audit" });
    await assert.rejects(record(db, "unit-other-01", { id: "u1", hash: u1Read.basisHash, value: otherTarget }), { code: "22023" },
      "a prática de outra unidade não fundamenta o retorno do alvo");
  } finally { await db.close(); }
});

test("migração reavalia parecer anterior seletivamente e exige conclusão própria no resumo", async () => {
  const db = await fixture({ inspectionClaims: false });
  try {
    await installLearnerPass(db, { currentEvidence: true, inspectionClaims: false });
    const practiceTask = "A prática pede reconhecer a mensagem.";
    const practiceReturn = "A mensagem libera a ação seguinte.";
    const practice = { title: "Prática antiga", role: "practice", topics: [],
      content: [{ id: "p-u2", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: practiceTask } }],
      response: { id: "r-u2", package: "aralearn.response.choice", version: "1.0.0", data: {
        question: "O que a mensagem libera?", selectionMode: "single", selectionCriterion: "correct",
        options: [{ id: "a", kind: "text", text: "A ação seguinte.", feedback: practiceReturn },
          { id: "b", kind: "text", text: "A espera.", feedback: "A espera permanece sem a mensagem." }],
        answerIds: ["a"] } }, feedback: [] };
    await db.query(`update private.course_entities set content=$3::jsonb,
      design_application='{"mode":"practice","practiceApplications":[]}'::jsonb where course_id=$1 and entity_id=$2`,
    [COURSE, "u2", JSON.stringify(practice)]);
    const oldBadReport = { summary: "Parecer anterior da prática.", outcome: "consistent", findings: [],
      checks: report.checks.map(check => ({ ...check, evidence: [practiceReturn], reason: "A prática foi examinada na base anterior." })) };
    assert.equal(await queryValue(db, `select private.course_pedagogical_report_grounded_v1($1::jsonb,
      private.course_pedagogical_basis_v1($2,'study_unit','u2')) value`, [JSON.stringify(oldBadReport), COURSE]), true,
    "a regra anterior aceitava o retorno como qualquer trecho apresentado");
    const scan = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [OWNER, COURSE]);
    let snapshot = await scan();
    const byId = id => snapshot.targets.find(item => item.targetId === id);
    const reading1 = { trecho: "Base", interpretacao: "A abertura situa a unidade.", premissa: "O título identifica o assunto.", origem: "tela" };
    const reading2 = { trecho: practiceTask, interpretacao: "A prática pede reconhecer o retorno.", premissa: "O enunciado apresenta a tarefa.", origem: "tela" };
    await saveLearner(db, snapshot, byId("u1"), reading1);
    snapshot = await scan();
    await saveLearner(db, snapshot, byId("u2"), reading2);
    snapshot = await scan();
    await saveLearner(db, snapshot, byId("u1"), null, report, "old-valid-01");
    snapshot = await scan();
    await saveLearner(db, snapshot, byId("u2"), null, oldBadReport, "old-practice-01");
    snapshot = await scan();
    assert.equal(byId("u1").reviewed, true);
    assert.equal(byId("u2").reviewed, true);
    assert.equal((await read(db, "u2")).inspection.state, "current");
    const history = () => queryValue(db, `select jsonb_build_object(
      'u1',(select ai_inspection from private.course_entities where course_id=$1 and entity_id='u1'),
      'u2',(select ai_inspection from private.course_entities where course_id=$1 and entity_id='u2'),
      'passes',(select jsonb_agg(to_jsonb(p) order by id) from private.course_learner_passes p where course_id=$1),
      'receipts',(select jsonb_agg(to_jsonb(r) order by request_id) from private.course_change_receipts r
        where course_id=$1 and request_id in('old-valid-01','old-practice-01'))
    ) value`, [COURSE]);
    const before = await history();
    await applyInspectionClaims(db);
    assert.deepEqual(await history(), before, "a migração e a reavaliação não reescrevem o histórico");
    const u1Read = await read(db, "u1");
    const u2Read = await read(db, "u2");
    assert.equal(u1Read.inspection.state, "current");
    assert.deepEqual(u1Read.inspection.report, report);
    assert.deepEqual(u2Read.inspection, { state: "pending", basisHash: u2Read.basisHash });
    assert.equal(await queryValue(db, "select private.course_ai_inspection_pending_v1($1,'study_unit','u2') value", [COURSE]), true);
    assert.equal(await queryValue(db, "select private.course_ai_inspection_pending_v1($1,'study_unit','u1') value", [COURSE]), false);
    snapshot = await scan();
    assert.equal(byId("u1").reviewed, true);
    assert.equal(byId("u2").reviewed, false);
    assert.equal(byId("u2").failed, false);
    assert.equal(byId("u2").reading, null);

    const repeated = { ...report, summary: "Conclusão única repetida.",
      checks: report.checks.map(check => ({ ...check, reason: "Conclusão única repetida.", evidence: ["Base"] })) };
    assert.throws(() => normalizeCourseContentInspectionReport(repeated), { code: "invalid_course_ai_inspection" });
    assert.equal(await queryValue(db, "select private.complete_course_ai_inspection_report_v1($1::jsonb) value", [repeated]), false);
    const u1Current = await read(db, "u1");
    await assert.rejects(record(db, "repeated-summary-01", { hash: u1Current.basisHash, value: repeated }), { code: "22023" });
    const distinct = { ...repeated, checks: repeated.checks.map((check, index) => index === 0
      ? { ...check, reason: "A primeira dimensão explica a própria evidência." } : check) };
    assert.doesNotThrow(() => normalizeCourseContentInspectionReport(distinct));
    assert.equal(await queryValue(db, "select private.complete_course_ai_inspection_report_v1($1::jsonb) value", [distinct]), true);
    await record(db, "distinct-summary-01", { hash: u1Current.basisHash, value: distinct });
    assert.equal((await read(db, "u1")).inspection.state, "current");
  } finally { await db.close(); }
});

test("pré-requisito declarado vem de course_instructional_plan_items e posição integra base e cache", async () => {
  const db = await fixture();
  try {
    const audience = "Iniciantes que já sabem identificar a ordem de chegada.";
    const prereqA = "40000000-0000-4000-8000-000000000011";
    const prereqB = "40000000-0000-4000-8000-000000000012";
    const requirement = "40000000-0000-4000-8000-000000000013";
    const statementA = "Identificar a ordem de chegada.";
    const statementB = "Ler o enunciado antes de responder.";
    await db.query("insert into private.course_instructional_plans values($1,$2)", [COURSE, audience]);
    await installLearnerPass(db);
    const scan = () => queryValue(db,
      "select public.get_course_learner_pass_for_actor_v1($1,$2,'course',null) value", [OWNER, COURSE]);
    let snapshot = await scan();
    const byId = id => snapshot.targets.find(item => item.targetId === id);
    const reading = { trecho: "Base da unidade Segunda.", interpretacao: "A tela pressupõe reconhecer a ordem.",
      premissa: "O mapa declara a ordem de chegada como conhecimento prévio.", origem: "pre_requisito",
      apoio: "identificar a ordem de chegada" };
    await assert.rejects(saveLearner(db, snapshot, byId("u2"), reading), { code: "22023" },
      "o público contém o apoio, mas não declara o pré-requisito");
    await db.query(`insert into private.course_instructional_plan_items
      (course_id,id,item_kind,statement,description,position)
      values($1,$2,'declared_prerequisite',$3,'Ordem do processo',2)`, [COURSE, prereqB, statementB]);
    await db.query(`insert into private.course_instructional_plan_items
      (course_id,id,item_kind,statement,description)
      values($1,$2,'declared_prerequisite',$3,'Pré-requisito do mapa')`, [COURSE, prereqA, statementA]);
    await db.query(`insert into private.course_instructional_plan_items
      (course_id,id,item_kind,statement,description)
      values($1,$2,'evidence_requirement','Relacionar mensagem e ação','Requisito auxiliar')`, [COURSE, requirement]);
    assert.deepEqual((await db.query(`select id,position from private.course_instructional_plan_items
      where course_id=$1 and item_kind='declared_prerequisite' order by id`, [COURSE])).rows,
    [{ id: prereqA, position: 1 }, { id: prereqB, position: 2 }]);
    snapshot = await scan();
    assert.deepEqual((await read(db, "u2")).pedagogicalBasis.declaredPrerequisites, [statementA, statementB]);
    await saveLearner(db, snapshot, byId("u2"), reading);
    snapshot = await scan();
    assert.deepEqual(byId("u2").reading, reading);
    const audienceOnly = { trecho: "Base", interpretacao: "A abertura usa o público como premissa.",
      premissa: "O público basta para a leitura.", origem: "pre_requisito", apoio: "Iniciantes que já sabem" };
    await assert.rejects(saveLearner(db, snapshot, byId("u1"), audienceOnly), { code: "22023" },
      "o público sozinho não substitui um item declarado");
    const beforeInput = await queryValue(db, "select private.course_learner_pass_input_hash_v1($1) value", [COURSE]);
    const beforeU1 = await read(db, "u1");
    await db.query("update private.course_instructional_plan_items set position=7 where course_id=$1 and id=$2", [COURSE, requirement]);
    assert.notEqual(await queryValue(db, "select private.course_learner_pass_input_hash_v1($1) value", [COURSE]), beforeInput,
      "a posição do item entra na entrada do cache");
    assert.equal((await read(db, "u1")).basisHash, beforeU1.basisHash, "item auxiliar sem vínculo não muda a base do alvo");
    const passes = () => queryValue(db,
      "select jsonb_agg(to_jsonb(p) order by id) value from private.course_learner_passes p where course_id=$1", [COURSE]);
    const beforePasses = await passes();
    const beforeU2Hash = (await read(db, "u2")).basisHash;
    await db.query("update private.course_instructional_plan_items set position=3 where course_id=$1 and id=$2", [COURSE, prereqA]);
    assert.deepEqual((await read(db, "u2")).pedagogicalBasis.declaredPrerequisites, [statementB, statementA]);
    assert.notEqual((await read(db, "u2")).basisHash, beforeU2Hash);
    snapshot = await scan();
    assert.equal(byId("u2").reading, null, "a leitura vinculada à ordem anterior deixa de valer");
    assert.deepEqual(await passes(), beforePasses, "a leitura histórica permanece intacta");
  } finally { await db.close(); }
});

test("paridade domínio/SQL: suficiente cita o texto apresentado; título, envelope, plano e Explicação não demonstram", async () => {
  const db = await fixture();
  try {
    const requirementId = "40000000-0000-4000-8000-000000000009";
    await db.query("insert into private.course_instructional_plan_items values($1,$2,'evidence_requirement','Relacionar perda e recuperação','Justificar o mecanismo')", [COURSE, requirementId]);
    await db.query("insert into private.course_design_target_plan_items values($1,'ms',$2)", [COURSE, requirementId]);
    await db.exec("update private.course_entities set content=jsonb_set(content,'{explanation,title}','\"Explicação compartilhada\"') where entity_id='ms'");
    await db.query("update private.course_entities set content=$1::jsonb where course_id=$2 and entity_id='u1'",
      [JSON.stringify({ title: "Título que a prosa não repete", role: "theory", topics: [],
        content: [{ id: "p-u1", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Base apresentada da unidade." } }],
        response: null, feedback: [] }), COURSE]);
    const reportWith = quote => ({ ...report, checks: report.checks.map(check => ({ ...check, evidence: [quote] })) });
    // A mesma base alimenta a barreira do banco e o domínio: os veredictos precisam
    // coincidir, e o domínio continua sendo a regra de referência.
    const agreed = async quote => {
      const basis = (await read(db)).pedagogicalBasis;
      const sqlGrounded = (await db.query("select private.course_pedagogical_report_grounded_v1($1::jsonb,$2::jsonb) v",
        [JSON.stringify(reportWith(quote)), JSON.stringify(basis)])).rows[0].v;
      const domainGrounded = (() => {
        try { normalizePedagogicalAudit(reportWith(quote).checks, basis); return true; }
        catch { return false; }
      })();
      return { sqlGrounded, domainGrounded };
    };
    for (const [index, quote] of ["Título que a prosa não repete", "aralearn.resource.paragraph",
      "Justificar o mecanismo", "Explicação compartilhada"].entries()) {
      assert.deepEqual(await agreed(quote), { sqlGrounded: false, domainGrounded: false }, quote);
      await assert.rejects(record(db, `parity-reject-0${index}`, { value: reportWith(quote) }), { code: "22023" });
    }
    assert.deepEqual(await agreed("Base apresentada da unidade."), { sqlGrounded: true, domainGrounded: true });
    await record(db, "parity-accept-01", { value: reportWith("Base apresentada da unidade.") });
    // Base sem material no alvo: título e citações não substituem a evidência
    // apresentada; domínio e SQL recusam o parecer positivo.
    await db.query("update private.course_entities set content='{}'::jsonb where course_id=$1 and entity_id='u1'", [COURSE]);
    assert.deepEqual(await agreed("Base"), { sqlGrounded: false, domainGrounded: false });
    await assert.rejects(record(db, "parity-empty-01", { value: reportWith("Base") }), { code: "22023" });
  } finally { await db.close(); }
});

test("paridade domínio/SQL: folhas de avaliação não fundamentam suficiência e o retorno por alternativa permanece", async () => {
  const db = await fixture();
  try {
    const dimensions = ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"];
    const neutral = "Os protocolos diferem na recuperação de perdas.";
    const reportFor = (dimension, quote) => ({ ...report, checks: report.checks.map(check =>
      check.dimension === dimension
        ? { ...check, result: "sufficient", reason: `Critério ${dimension} verificado.`, evidence: [quote] }
        : { ...check, result: "insufficient", reason: `Critério ${dimension} fora deste recorte.`, evidence: [neutral] }) });
    const agreed = async (basis, dimension, quote) => {
      const candidate = reportFor(dimension, quote);
      const sqlGrounded = (await db.query("select private.course_pedagogical_report_grounded_v1($1::jsonb,$2::jsonb) v",
        [JSON.stringify(candidate), JSON.stringify(basis)])).rows[0].v;
      const domainGrounded = (() => {
        try { normalizePedagogicalAudit(candidate.checks, basis); return true; }
        catch { return false; }
      })();
      return { sqlGrounded, domainGrounded };
    };
    const expectDimensions = async (basis, quote, expected, label = quote) => {
      for (const dimension of dimensions) {
        const want = typeof expected === "boolean" ? expected : expected[dimension];
        assert.deepEqual(await agreed(basis, dimension, quote),
          { sqlGrounded: want, domainGrounded: want }, `${dimension}: ${label}`);
      }
    };
    const taskOnly = { alignment: true, evidence: true, representation: true,
      feedback: false, sufficiency: true, configuration: true };
    const basisFor = (response, text = neutral) => ({ targetKind: "study_unit", targetId: "u1", audience: null,
      microsequence: { id: "ms", title: "Transporte", goal: "Recuperar perdas", explanation: { title: "Transporte", content: [] } },
      planItems: [], dependencies: [], citations: [],
      studyUnits: [{ id: "u1", position: 1, application: { mode: "practice", practiceApplications: [] },
        content: { title: "Título fora da prosa", role: "practice", topics: [],
          content: [{ id: "p-u1", package: "aralearn.resource.paragraph", version: "1.0.0",
            data: { text } }],
          response, feedback: [] } }] });
    const optionFeedback = "O TCP confirma o recebimento e retransmite o segmento perdido.";
    const choice = basisFor({ id: "r", package: "aralearn.response.choice", version: "1.0.0", data: {
      question: "Qual protocolo recupera as perdas?", selectionMode: "single", selectionCriterion: "correct",
      options: [{ id: "alt-tcp", kind: "text", text: "TCP", feedback: optionFeedback },
        { id: "alt-udp", kind: "text", text: "UDP", feedback: "O UDP não recupera as perdas." }], answerIds: ["alt-tcp"] } });
    await expectDimensions(choice, optionFeedback,
      { alignment: true, evidence: false, representation: true, feedback: true, sufficiency: false, configuration: true },
      "o retorno por alternativa só fundamenta feedback e as dimensões sem fase própria");
    await expectDimensions(choice, "Qual protocolo recupera as perdas?", taskOnly,
      "a pergunta é tarefa antes da resposta");
    for (const hidden of ["alt-tcp", "alt-udp", "single", "correct", "text", "selectionMode", "selectionCriterion"]) {
      await expectDimensions(choice, hidden, false, hidden);
    }
    const gap = basisFor({ id: "r", package: "aralearn.response.gap", version: "1.0.0", data: { prompt: "Complete o protocolo.",
      blanks: [{ id: "blank-interno", label: "protocolo", targetInstanceId: "p-u1", targetPath: "text:recuperação", responseMode: "text",
        answer: "Fast Retransmit", acceptedAnswers: ["Retransmissão rápida"], distractors: ["Token Ring"] }] } },
    "Os protocolos diferem na recuperação de perdas. Fast Retransmit completa o protocolo.");
    for (const hidden of ["Fast Retransmit", "Retransmissão rápida", "Token Ring", "blank-interno", "text", "responseMode"]) {
      await expectDimensions(gap, hidden, false, hidden);
    }
    await expectDimensions(gap, "Complete o protocolo.", taskOnly, "enunciado da lacuna");
    await expectDimensions(gap, "protocolo", taskOnly, "rótulo da lacuna");
    await expectDimensions(gap, neutral, taskOnly, "texto de ensino da lacuna");
    const ordering = basisFor({ id: "r", package: "aralearn.response.ordering", version: "3.0.0", data: { targets: [
      { id: "t1", targetInstanceId: "p-u1", targetPath: "text:primeiro" },
      { id: "t2", targetInstanceId: "p-u1", targetPath: "text:segundo" }] } });
    for (const hidden of ["t1", "t2", "text:"]) {
      await expectDimensions(ordering, hidden, false, hidden);
    }
  } finally { await db.close(); }
});

// A validação de fundamentação do parecer combina dois critérios: toda citação existe em
// alguma string da base, e cada check sufficient com escopo próprio cita ao menos
// um trecho desse escopo. As folhas da base normalizadas apenas evitam refazer a
// varredura a cada citação; os veredictos abaixo continuam sendo o contrato: material do
// alvo demonstra, e título, plano, envelope do componente, resposta oculta e enums
// de controle não demonstram, inclusive com normalização Unicode, caixa e espaços,
// duplicatas, lista vazia, nulo e check insufficient.
test("fundamentação do parecer: folhas da base normalizadas preservam os veredictos", async () => {
  const db = await fixture();
  try {
    const contrato = (await db.query("select provolatile,proconfig from pg_proc procedure_value join pg_namespace namespace_value on namespace_value.oid=procedure_value.pronamespace where namespace_value.nspname = $1 and procedure_value.proname = $2", ["private", "course_pedagogical_report_grounded_v1"])).rows[0];
    assert.equal(contrato.provolatile, "i", "a barreira permanece imutável");
    assert.deepEqual(contrato.proconfig, ["search_path=pg_catalog"], "a barreira mantém search_path fixo");
    assert.equal(await queryValue(db, "select has_function_privilege($1,$2,$3) value",
      ["authenticated", "private.course_pedagogical_report_grounded_v1(jsonb,jsonb)", "execute"]),
      false, "clientes não executam a barreira interna");
    const texto = "Os protocolos diferem na recuperação de perdas assinadas entre duas amostras consecutivas.";
    const perdas = "recuperação de perdas";
    const titulo = "Título fora da prosa";
    const explicacaoTitulo = "Explicação compartilhada";
    const explicacaoTexto = "A explicação compartilhada apresenta a comparação assinada.";
    const planoItem = "Justificar o mecanismo";
    const legadoTitulo = "Unidade legado";
    const outroTexto = "Corpo sintético da unidade dois.";
    const unidade = (opcoes = {}) => ({ id: opcoes.id || "u1", position: opcoes.position || 1,
      application: { mode: opcoes.mode || "practice", practiceApplications: [] },
      content: { title: opcoes.title === undefined ? titulo : opcoes.title, role: "practice", topics: [],
        content: opcoes.content === undefined
          ? [{ id: "p-" + (opcoes.id || "u1"), package: "aralearn.resource.paragraph", version: "1.0.0",
            data: { text: opcoes.text === undefined ? texto : opcoes.text } }]
          : opcoes.content,
        response: opcoes.response || null, feedback: opcoes.feedback || [] } });
    const base = (opcoes = {}) => ({ targetKind: opcoes.targetKind || "study_unit", targetId: opcoes.targetId || "u1", audience: null,
      microsequence: opcoes.microsequence === undefined
        ? { id: "ms", title: "Transporte", goal: "Recuperar perdas",
          explanation: { title: explicacaoTitulo, content: [], feedback: [] } }
        : opcoes.microsequence,
      planItems: opcoes.planItems || [], dependencies: [], citations: opcoes.citations || [],
      studyUnits: opcoes.studyUnits || [unidade({})] });
    const parecer = (evidence, extra = {}) => ({ summary: "S", outcome: "consistent", findings: [],
      checks: [{ dimension: "alignment", result: "sufficient", reason: "R", evidence, ...extra }] });
    const plano = [{ id: "i1", kind: "evidence_requirement", statement: planoItem, description: "Relacionar perda e recuperação" }];
    const escolha = { id: "r", package: "aralearn.response.choice", version: "1.0.0", data: {
      question: "Qual protocolo recupera as perdas?", selectionMode: "single", selectionCriterion: "correct",
      options: [{ id: "alt-tcp", kind: "text", text: "TCP", feedback: "O TCP confirma o recebimento e retransmite o segmento perdido." },
        { id: "alt-udp", kind: "text", text: "UDP", feedback: "O UDP não recupera as perdas." }], answerIds: ["alt-tcp"] } };
    const respostaOculta = { id: "r", package: "aralearn.response.gap", version: "1.0.0", data: { blanks: [
      { id: "b", targetInstanceId: "p-u1", targetPath: "text", responseMode: "text", answer: "Protocolo TCP confirma o recebimento" }] } };
    const microExplicacao = material => ({ id: "ms", title: "Transporte",
      explanation: { title: explicacaoTitulo,
        content: material
          ? [{ id: "exp", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: explicacaoTexto } }]
          : [], feedback: [] } });
    const semResultado = { summary: "S", outcome: "consistent", findings: [],
      checks: [{ dimension: "evidence", reason: "R", evidence: [titulo] }] };
    const legado = () => base({ studyUnits: [unidade({ id: "u1", title: legadoTitulo, content: [], mode: "theory" })] });
    const escolhaBase = () => base({ studyUnits: [unidade({ id: "u1", response: escolha })] });
    const casos = [
      { nome: "true_quote_presente", base: base(), parecer: parecer([perdas]), esperado: true },
      { nome: "false_evidencia_ausente", base: base(), parecer: parecer(["Trecho inventado que não existe na base"]), esperado: false },
      { nome: "false_apenas_plano_com_material_no_alvo", base: base({ planItems: plano }), parecer: parecer([planoItem]), esperado: false },
      { nome: "false_apenas_titulo_com_material_no_alvo", base: base(), parecer: parecer([titulo]), esperado: false },
      { nome: "false_legado_apenas_identidade", base: legado(), parecer: parecer([legadoTitulo]), esperado: false },
      { nome: "false_legado_inventado", base: legado(), parecer: parecer(["Trecho legado inventado"]), esperado: false },
      { nome: "false_legado_vazio_com_resposta_oculta",
        base: base({ microsequence: { id: "ms", goal: "Recuperar perdas", explanation: { content: [], feedback: [] } },
          studyUnits: [unidade({ id: "u1", title: null, content: [], response: respostaOculta })] }),
        parecer: parecer(["Protocolo TCP confirma o recebimento"]), esperado: false },
      { nome: "true_unicode_citacao_nfd_base_nfc",
        base: base({ studyUnits: [unidade({ id: "u1", text: "A variação assinada entre duas amostras consecutivas." })] }),
        parecer: parecer(["variação assinada".normalize("NFD")]), esperado: true },
      { nome: "true_unicode_base_nfd_citacao_nfc",
        base: base({ studyUnits: [unidade({ id: "u1", text: "A variação assinada entre duas amostras consecutivas.".normalize("NFD") })] }),
        parecer: parecer(["variação assinada"]), esperado: true },
      { nome: "true_caixa_e_espacos_colapsados", base: base(),
        parecer: parecer(["  " + texto.toUpperCase().split(" ").join("   ") + "  "]), esperado: true },
      { nome: "false_ligadura_nao_e_nfkd",
        base: base({ studyUnits: [unidade({ id: "u1", text: "A \ufb01bra óptica transporta o sinal." })] }),
        parecer: parecer(["A fibra óptica transporta o sinal."]), esperado: false },
      { nome: "false_unicode_quase_igual", base: base(),
        parecer: parecer([texto.replace("consecutivas", "semelhantes")]), esperado: false },
      { nome: "true_duplicatas_entre_checks", base: base(),
        parecer: { summary: "S", outcome: "consistent", findings: [], checks: [
          { dimension: "alignment", result: "sufficient", reason: "R", evidence: [texto, texto] },
          { dimension: "evidence", result: "sufficient", reason: "R", evidence: [texto, perdas] },
          { dimension: "representation", result: "sufficient", reason: "R", evidence: [perdas, perdas] }] }, esperado: true },
      { nome: "false_duplicatas_com_ausente", base: base(),
        parecer: { summary: "S", outcome: "consistent", findings: [], checks: [
          { dimension: "alignment", result: "sufficient", reason: "R", evidence: [texto, texto] },
          { dimension: "evidence", result: "sufficient", reason: "R", evidence: ["Trecho ausente entre duplicatas"] }] }, esperado: false },
      { nome: "false_check_insufficient_com_citacao_ausente", base: base(),
        parecer: parecer(["Trecho inexistente em qualquer lugar"], { dimension: "configuration", result: "insufficient" }), esperado: false },
      { nome: "false_configuration_sufficient_exige_apresentado", base: base(),
        parecer: parecer([titulo], { dimension: "configuration", result: "sufficient" }), esperado: false },
      { nome: "true_check_sem_resultado_tem_escopo_nulo", base: base(), parecer: semResultado, esperado: true },
      { nome: "false_evidence_sufficient_usa_apresentado", base: base(),
        parecer: parecer([titulo], { dimension: "evidence", result: "sufficient" }), esperado: false },
      { nome: "false_evidence_vazia_nao_demonstra_suficiencia", base: base(), parecer: parecer([]), esperado: false },
      { nome: "true_citacao_vazia", base: base(), parecer: parecer([""]), esperado: true },
      { nome: "true_citacao_so_espacos", base: base(), parecer: parecer(["   "]), esperado: true },
      { nome: "false_citacao_null_no_array", base: base(), parecer: parecer([null]), esperado: false },
      { nome: "false_base_sql_null", parecer: parecer([perdas]), esperado: false },
      { nome: "false_base_jsonb_null", base: null, parecer: parecer([perdas]), esperado: false },
      { nome: "false_base_vazia_sem_evidencia_apresentada", base: {}, parecer: parecer([]), esperado: false },
      { nome: "false_base_vazia_com_citacao", base: {}, parecer: parecer(["x"]), esperado: false },
      { nome: "true_retorno_por_alternativa", base: escolhaBase(),
        parecer: parecer(["O TCP confirma o recebimento e retransmite o segmento perdido."]), esperado: true },
      { nome: "false_identificador_de_alternativa", base: escolhaBase(), parecer: parecer(["alt-tcp"]), esperado: false },
      { nome: "false_enum_de_selecao", base: escolhaBase(), parecer: parecer(["single"]), esperado: false },
      { nome: "true_micro_explicacao_material", alvo: { kind: "microsequence_explanation", id: "ms" },
        base: base({ targetKind: "microsequence_explanation", targetId: "ms", microsequence: microExplicacao(true) }),
        parecer: parecer([explicacaoTexto]), esperado: true },
      { nome: "false_micro_material_de_unidade", alvo: { kind: "microsequence_explanation", id: "ms" },
        base: base({ targetKind: "microsequence_explanation", targetId: "ms", microsequence: microExplicacao(true) }),
        parecer: parecer([texto]), esperado: false },
      { nome: "false_micro_apenas_titulo_da_explicacao", alvo: { kind: "microsequence_explanation", id: "ms" },
        base: base({ targetKind: "microsequence_explanation", targetId: "ms", microsequence: microExplicacao(false) }),
        parecer: parecer([explicacaoTitulo]), esperado: false },
      { nome: "false_micro_apenas_plano", alvo: { kind: "microsequence_explanation", id: "ms" },
        base: base({ targetKind: "microsequence_explanation", targetId: "ms", planItems: plano }),
        parecer: parecer([planoItem]), esperado: false },
      { nome: "false_material_de_outra_unidade",
        base: base({ studyUnits: [unidade({ id: "u1" }), unidade({ id: "u2", position: 2, text: outroTexto })] }),
        parecer: parecer([outroTexto]), esperado: false },
      { nome: "true_check_insufficient_com_titulo", base: base(),
        parecer: parecer([titulo], { dimension: "configuration", result: "insufficient" }), esperado: true },
      { nome: "true_uma_citacao_propria_entre_duas", base: base(), parecer: parecer([titulo, perdas]), esperado: true }
    ];
    for (const caso of casos) {
      if (caso.alvo) {
        assert.equal(caso.base.targetKind, caso.alvo.kind, caso.nome + " exercita o alvo declarado");
        assert.equal(caso.base.targetId, caso.alvo.id, caso.nome + " exercita o alvo declarado");
      }
      const valor = await queryValue(db,
        "select private.course_pedagogical_report_grounded_v1($1::jsonb,$2::jsonb) value",
        [JSON.stringify(caso.parecer), caso.base === undefined ? null : JSON.stringify(caso.base)]);
      assert.equal(valor, caso.esperado, caso.nome);
    }
  } finally { await db.close(); }
});

test("fundamentação do parecer: caminho completo com correspondências tardias e duplicação", async () => {
  const db = await fixture();
  try {
    const comprimentos = [454, 424, 390, 369, 364, 314];
    const dimensoes = [["alignment", [454, 424]], ["evidence", [424, 364]], ["representation", [390, 369, 364]],
      ["feedback", [390, 369, 364]], ["sufficiency", [454, 424, 364, 314]],
      ["configuration", [424, 390, 369, 364, 314]]];
    const preencher = (n, indice) => {
      const frase = "No par " + indice + ", a comparação entre as duas amostras exige ler os dois atrasos na ordem temporal, subtrair o segundo do primeiro e registrar o sinal do resultado; a média das variações descreve outro conjunto e não substitui essa diferença assinada entre duas medidas consecutivas. ";
      let texto = "";
      while (texto.length < n) texto += frase;
      return texto.slice(0, n - 1) + ".";
    };
    const quotes = comprimentos.map((n, indice) => preencher(n, indice + 1));
    const paragrafo = (id, texto) => ({ id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: texto } });
    const celulas = Array.from({ length: 240 }, (_valor, indice) =>
      "Amostra " + (indice % 60) + ": texto sintético de referência para a comparação assinada.");
    const linhas = [];
    for (let i = 0; i < celulas.length; i += 4) linhas.push(celulas.slice(i, i + 4));
    const unidade = indice => {
      const conteudo = [];
      if (indice === 5) {
        conteudo.push({ id: "t-final", package: "aralearn.resource.table", version: "1.0.0",
          data: { title: "Campos finais", columns: ["Campo", "Bits", "Função", "Observação"], rows: linhas } });
        quotes.forEach((quote, posicao) => {
          conteudo.push(paragrafo("p-" + posicao + "-a", quote));
          conteudo.push(paragrafo("p-" + posicao + "-b", quote));
        });
      }
      return { id: "u" + (indice + 1), position: indice + 1,
        application: { mode: "practice", practiceApplications: [] },
        content: { title: "Unidade " + (indice + 1), role: "practice", topics: [], content: conteudo,
          response: null, feedback: [] } };
    };
    const base = { targetKind: "study_unit", targetId: "u6", audience: null,
      microsequence: { id: "ms", title: "Dois atrasos, uma variação", goal: "Determinar a variação assinada",
        explanation: { title: "Dois atrasos, uma variação", content: [paragrafo("exp", quotes[0])], feedback: [] } },
      planItems: [], dependencies: [], citations: [],
      studyUnits: [0, 1, 2, 3, 4, 5].map(unidade) };
    const relatorio = alterar => ({ summary: "Reprodução sintética integral", outcome: "consistent", findings: [],
      checks: dimensoes.map((dimensao, indice) => ({ dimension: dimensao[0], result: "sufficient",
        reason: "Relação exposta na base sintética.",
        evidence: dimensao[1].map(n => {
          const quote = quotes[comprimentos.indexOf(n)];
          return indice === 0 && alterar ? quote.slice(0, -1) + "z" : quote;
        }) })) });
    const veredicto = parecer => queryValue(db,
      "select private.course_pedagogical_report_grounded_v1($1::jsonb,$2::jsonb) value",
      [JSON.stringify(parecer), JSON.stringify(base)]);
    assert.equal(await veredicto(relatorio(false)), true,
      "dezenove citações em seis dimensões demonstram suficiência com o material do alvo, com folhas duplicadas e primeira correspondência tardia");
    assert.equal(await veredicto(relatorio(true)), false,
      "uma citação alterada deixa de pertencer à base");
  } finally { await db.close(); }
});

test("triagem SQL recalcula currentness, pagina alvos com identidade global, restringe owner e CAS", async () => {
  const db = await fixture();
  try {
    await db.exec(`
      alter table private.course_entities add column parent_type text;
      alter table public.courses add column title text;
      update public.courses set title='Curso de fixture';
      create table if not exists private.course_authoring_parts(course_id uuid,id uuid,materialization_complete boolean);
      alter table private.course_authoring_parts add column if not exists position integer,
        add column if not exists title text, add column if not exists state text;
      create table if not exists private.course_authoring_part_didactic_microsequences(
        course_id uuid,authoring_part_id uuid,didactic_microsequence_id text);
      alter table private.course_authoring_part_didactic_microsequences
        add column if not exists production_position integer;
      insert into private.course_entities(course_id,entity_type,entity_id,parent_type,parent_id,position,content) values
        ('${COURSE}','module','tri-mod',null,null,0,'{"title":"Módulo"}'),
        ('${COURSE}','lesson','tri-lesson','module','tri-mod',0,'{"title":"Lição"}'),
        ('${COURSE}','microsequence','tri-ms1','lesson','tri-lesson',0,'{"title":"Duplicado","explanation":{"title":"E1","content":[]}}'),
        ('${COURSE}','microsequence','tri-ms2','lesson','tri-lesson',1,'{"title":"Duplicado","explanation":{"title":"E2","content":[]}}'),
        ('${COURSE}','microsequence','tri-ms3','lesson','tri-lesson',2,'{"title":"Sem unidade null","explanation":null}'),
        ('${COURSE}','microsequence','tri-ms4','lesson','tri-lesson',3,'{"title":"Planejada sem explicação"}'),
        ('${COURSE}','microsequence','tri-ms5','lesson','tri-lesson',4,'{"title":"Sem unidade vazia","explanation":{}}'),
        ('${COURSE}','study_unit','tri-u1','microsequence','tri-ms1',0,'{"title":"U1","role":"theory","topics":[],"content":[{"id":"p1","package":"aralearn.resource.paragraph","version":"1.0.0","data":{"text":"Texto 1."}}],"response":null,"feedback":[]}'),
        ('${COURSE}','study_unit','tri-u2','microsequence','tri-ms2',0,'{"title":"U2","role":"theory","topics":[],"content":[{"id":"p2","package":"aralearn.resource.paragraph","version":"1.0.0","data":{"text":"Texto 2."}}],"response":null,"feedback":[]}');
      insert into private.course_source_attributions(course_id,id,target_kind,target_id)
        values('${COURSE}','30000000-0000-4000-8000-000000000002','study_unit','tri-u1');
      insert into private.course_source_attribution_sources(course_id,attribution_id,source_id,relation)
        values('${COURSE}','30000000-0000-4000-8000-000000000002','source-a','informed_by');
    `);
    await db.exec(await migration("20261018160627_course_inspection_triage.sql"));
    const manifest = await queryValue(db, "select public.get_aralearn_runtime_manifest()->>'schemaRevision' value");
    assert.equal(manifest, "20261018160627");
    assert.deepEqual(await queryValue(db, "select public.get_aralearn_runtime_manifest()->'features' value"),
      ["configuration-realization-inspection-v1"],
      "a triagem não inventa capacidade canônica de runtime");
    await db.query("insert into private.course_authoring_parts(course_id,id,position,title,state) values($1,'30000000-0000-4000-8000-000000000003',0,'Parte focal','draft')", [COURSE]);
    await db.query("insert into private.course_authoring_part_didactic_microsequences(course_id,authoring_part_id,didactic_microsequence_id,production_position) values($1,'30000000-0000-4000-8000-000000000003','tri-ms2',0)", [COURSE]);
    await db.exec("alter table private.course_entities disable trigger course_ai_inspection_guard");
    await db.query("update private.course_entities set ai_inspection=jsonb_build_object('legacyBasisHash',private.course_ai_inspection_basis_hash_v1($1,'study_unit','tri-u2')) where course_id=$1 and entity_id='tri-u2'",
      [COURSE]);
    await db.exec("alter table private.course_entities enable trigger course_ai_inspection_guard");
    const firstRead = await read(db, "tri-u1");
    const triageReport = { ...report, summary: "😀".repeat(1000), outcome: "needs_attention",
      findings: Array.from({ length: 20 }, () => "😀".repeat(300)),
      checks: report.checks.map(check => ({ ...check, reason: "😀".repeat(200), evidence: ["Texto 1."] })) };
    await record(db, "triage-current-001", { id: "tri-u1", hash: firstRead.basisHash, value: triageReport });
    const revision = await queryValue(db, "select revision value from public.courses where id=$1", [COURSE]);
    const page = async (actor = OWNER, expected = revision, cursor = 0, limit = 2) => queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,$3,'course',null,null,$4,$5) value",
      [actor, COURSE, expected, cursor, limit]);
    const one = await page();
    const normalizedOne = normalizeCourseInspectionTriagePage(one, { courseId: COURSE, expectedRevision: revision });
    const normalizedCurrent = normalizedOne.items.find(item => item.targetId === "tri-u1");
    assert.equal(normalizedCurrent.report.summary, triageReport.summary);
    assert.deepEqual(normalizedCurrent.report.findings, triageReport.findings);
    assert.deepEqual(normalizedCurrent.report.checks.map(check => check.reason),
      triageReport.checks.map(check => check.reason), "PostgreSQL e normalizador limitam por code point Unicode");
    assert.equal(one.totalCount, 6);
    assert.equal(one.items.length, 2);
    assert.deepEqual(one.items.map(item => item.targetKind), ["microsequence_explanation", "study_unit"]);
    assert.deepEqual(one.items[1].focusArguments, { unidades: [1] }, "unidade usa ordinal global do RPC formal");
    assert.equal(one.items[1].state, "current");
    assert.equal(one.items[1].report.findings.length, 20, "SQL preserva o máximo de ressalvas do contrato");
    const two = await page(OWNER, revision, Number(one.nextCursor));
    assert.deepEqual(two.items.map(item => item.targetKind), ["microsequence_explanation", "study_unit"]);
    assert.deepEqual(two.items[0].focusArguments, { modulo: 1, licao: 1, microssequencia: 2 },
      "microssequências homônimas usam caminho posicional inequívoco");
    assert.deepEqual(two.items[1].focusArguments, { unidades: [2] },
      "a segunda unidade conserva o ordinal global na leitura do curso inteiro");
    assert.equal(two.items[1].state, "pending");
    assert.equal(two.items[1].report, null);
    assert.equal(two.items[1].dimensionsCurrentComplete, null);
    const three = await page(OWNER, revision, Number(two.nextCursor));
    assert.deepEqual(three.items.map(item => item.targetId), ["tri-ms3", "tri-ms5"]);
    const all = [...one.items, ...two.items, ...three.items];
    assert.equal(new Set(all.map(item => `${item.targetKind}:${item.targetId}`)).size, 6);
    assert.equal(all.some(item => item.targetId === "tri-ms4"), false,
      "planejamento sem explicação materializada não entra como alvo de inspeção");
    const partScope = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,$3,'authoring_part','30000000-0000-4000-8000-000000000003',null,0,8) value",
      [OWNER, COURSE, revision]);
    assert.equal(partScope.totalCount, 2);
    assert.deepEqual(partScope.items.find(item => item.targetKind === "study_unit").focusArguments,
      { unidades: [2] }, "parte com somente a segunda microssequência preserva a posição global da unidade");
    const microScope = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,$3,'didactic_microsequence','tri-ms2',null,0,8) value",
      [OWNER, COURSE, revision]);
    assert.equal(microScope.totalCount, 2);
    assert.deepEqual(microScope.items.find(item => item.targetKind === "study_unit").focusArguments,
      { unidades: [2] }, "escopo de microssequência preserva a posição global da unidade");
    const selected = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,$3,'course',null,array['tri-u2'],0,8) value",
      [OWNER, COURSE, revision]);
    assert.deepEqual(selected.items.find(item => item.targetKind === "study_unit").focusArguments,
      { unidades: [2] }, "seleção explícita preserva a posição global da unidade");
    await assert.rejects(page(OTHER), { code: "42501" });
    await assert.rejects(page(OWNER, revision + 1), { code: "PT409" });
    await assert.rejects(page(OWNER, revision, 99), { code: "22023" });
    assert.equal(await queryValue(db, "select has_function_privilege('authenticated','public.get_owned_course_inspection_triage_page_for_actor_v1(uuid,uuid,bigint,text,text,text[],bigint,integer)','execute') value"), false);
    assert.equal(await queryValue(db, "select has_function_privilege('service_role','public.get_owned_course_inspection_triage_page_for_actor_v1(uuid,uuid,bigint,text,text,text[],bigint,integer)','execute') value"), true);
    const legacy = await read(db, "tri-u2");
    assert.deepEqual(legacy.inspection, { state: "pending", basisHash: legacy.basisHash });
    await db.exec("alter table private.course_entities disable trigger course_ai_inspection_guard");
    await db.query("update private.course_entities set ai_inspection=jsonb_build_object('basisHash',$2::text,'report',$3::jsonb,'inspectedAt',now()) where course_id=$1 and entity_id='tri-u2'",
      [COURSE, legacy.basisHash, JSON.stringify(legacyReport)]);
    await db.exec("alter table private.course_entities enable trigger course_ai_inspection_guard");
    const afterLegacy = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,(select revision from public.courses where id=$2),'course',null,null,0,8) value",
      [OWNER, COURSE]);
    const legacyTarget = afterLegacy.items.find(item => item.targetId === "tri-u2");
    assert.deepEqual(legacyTarget, two.items[1]);
    assert.deepEqual(normalizeCourseInspectionTriagePage(afterLegacy).items.find(item => item.targetId === "tri-u2"),
      legacyTarget);
    assert.deepEqual((await read(db, "tri-u2")).inspection, legacy.inspection);
    assert.deepEqual(await queryValue(db,
      "select ai_inspection->'report' value from private.course_entities where course_id=$1 and entity_id='tri-u2'", [COURSE]),
    legacyReport);
    await db.query("update private.course_entities set content=jsonb_set(content,'{content,0,data,text}','\"Texto alterado.\"') where entity_id='tri-u1'");
    const afterDelta = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,(select revision from public.courses where id=$2),'course',null,null,0,8) value",
      [OWNER, COURSE]);
    assert.equal(afterDelta.items.find(item => item.targetId === "tri-u1").state, "pending");
    const updatedReport = { ...report, checks: report.checks.map(check => ({ ...check, evidence: ["Texto alterado."] })) };
    let currentBasis = await read(db, "tri-u1");
    await record(db, "triage-current-002", { id: "tri-u1", hash: currentBasis.basisHash, value: updatedReport });
    const sourceBasis = await read(db, "tri-u1");
    await db.query("update private.course_sources set title='Fonte A revisada' where course_id=$1 and source_id='source-a'", [COURSE]);
    const changedSource = await read(db, "tri-u1");
    assert.notEqual(changedSource.basisHash, sourceBasis.basisHash, "alteração de fonte participa do hash corrente");
    const afterSourceDelta = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,(select revision from public.courses where id=$2),'course',null,null,0,8) value",
      [OWNER, COURSE]);
    assert.equal(afterSourceDelta.items.find(item => item.targetId === "tri-u1").state, "pending");
    await record(db, "triage-current-003", { id: "tri-u1", hash: changedSource.basisHash, value: updatedReport });
    const beforeConfiguration = await read(db, "tri-u1");
    await db.query("update private.course_entities set design_application='{}'::jsonb where course_id=$1 and entity_id='tri-u1'", [COURSE]);
    const changedConfiguration = await read(db, "tri-u1");
    assert.notEqual(changedConfiguration.basisHash, beforeConfiguration.basisHash,
      "mudança de configuração participa do hash corrente");
    const afterConfigurationDelta = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,(select revision from public.courses where id=$2),'course',null,null,0,8) value",
      [OWNER, COURSE]);
    assert.equal(afterConfigurationDelta.items.find(item => item.targetId === "tri-u1").state, "pending");
    await db.exec("alter function private.course_ai_inspection_state_v1(uuid,text,text) rename to course_ai_inspection_state_real_v1");
    await db.exec(`create function private.course_ai_inspection_state_v1(p_course_id uuid,p_target_kind text,p_target_id text)
      returns jsonb language plpgsql stable security definer set search_path=pg_catalog,private as $function$
      begin if p_target_id='tri-ms3' then raise exception 'fixture unavailable'; end if;
        return private.course_ai_inspection_state_real_v1(p_course_id,p_target_kind,p_target_id); end $function$`);
    const unavailable = await queryValue(db,
      "select public.get_owned_course_inspection_triage_page_for_actor_v1($1,$2,(select revision from public.courses where id=$2),'course',null,null,4,2) value",
      [OWNER, COURSE]);
    assert.equal(unavailable.items.find(item => item.targetId === "tri-ms3").state, "unavailable");
  } finally { await db.close(); }
});
