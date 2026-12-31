import { createEmptyCourseSourceBibliographicMetadata } from "../../src/domain/courseSources.js";
import { courseAuthoringBasisFixture } from "../helpers/courseAuthoringAnalyticsFixture.js";
import { normalizeCourseAuthoringAnalyticsPage } from "../../src/domain/courseAuthoringAnalytics.js";
import { buildCourseAuthoringComparison, assembleCourseAuthoringExport } from "../../src/domain/courseAuthoringComparison.js";
import test from "node:test";
import { COURSE_DESIGN_PARAMETER_DEFINITIONS } from "../../src/domain/courseDesignParameters.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { CourseApiClient } from "../../src/supabase/CourseApiClient.js";
import { createCourseApiHandler } from "../../supabase/functions/_shared/aralearn-authoring/courseApiServer.js";
import { bpmnInstance } from "../helpers/bpmnFixture.js";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000002";
const AVATAR_ID = "30000000-0000-4000-8000-000000000003";

test("revisão por objeto usa base inspecionada e identidade explícita sem repetir escrita incerta", async () => {
  const basisHash = "a".repeat(64);
  const command = { courseId: COURSE_ID, targetKind: "microsequence_explanation", targetId: "micro-a", reviewed: true, expectedBasisHash: basisHash,
    requestId: "review-fixture-0001" };
  const read = { contract: "aralearn.course-content-review.v1", courseId: COURSE_ID, targetKind: "microsequence_explanation",
    targetId: "micro-a", courseRevision: 7, entityVersion: 2, reviewPolicy: "saved", basisHash, contentReview: { state: "draft" } };
  const reviewed = { ...read, contract: "aralearn.course-content-review-change.v1", contentReview: { state: "current", reviewedAt: "2026-09-09T12:00:00Z" },
    courseRevision: 8, changed: true, idempotent: true };
  const calls = [];
  let uncertain = false;
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, body: parsedBody(init) });
    if (uncertain) throw new TypeError("Failed to fetch");
    return jsonResponse(url.endsWith("get_course_content_review_v1") ? read : reviewed);
  });
  assert.deepEqual(await client.getContentReview(COURSE_ID, "microsequence_explanation", "micro-a"), read);
  assert.deepEqual(await client.setContentReview(command), reviewed);
  assert.deepEqual(calls[1].body, { p_course_id: COURSE_ID, p_target_kind: "microsequence_explanation", p_target_id: "micro-a",
    p_expected_basis_hash: basisHash, p_reviewed: true, p_request_id: command.requestId });
  await assert.rejects(client.setContentReview({ ...command, requestId: undefined }), /Identidade/u);
  await assert.rejects(client.setContentReview({ ...command, contentReview: { state: "current" } }), /inválid/u);
  uncertain = true;
  const before = calls.length;
  await assert.rejects(client.setContentReview(command), /fetch/u);
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1).body.p_request_id, command.requestId);
  const wrong = clientWithFetch(async () => jsonResponse({ ...reviewed, basisHash: "b".repeat(64) })).client;
  await assert.rejects(wrong.setContentReview(command), { code: "invalid_course_content_review" });
});

test("retirada e política de acesso usam decisões explícitas e recibos próprios", async () => {
  const calls = [];
  const policy = { contract: "aralearn.course-content-review-policy.v1", courseId: COURSE_ID,
    courseRevision: 9, reviewPolicy: "reviewed_only", changed: true, idempotent: false };
  const { client } = clientWithFetch(async (url, init) => { calls.push({ url, body: parsedBody(init) }); return jsonResponse(policy); });
  const command = { courseId: COURSE_ID, expectedRevision: 8, policy: "reviewed_only", requestId: "review-policy-0001" };
  assert.deepEqual(await client.setContentReviewPolicy(command), policy);
  assert.match(calls[0].url, /set_course_content_review_policy_v1$/u);
  assert.deepEqual(calls[0].body, { p_course_id: COURSE_ID, p_expected_revision: 8, p_policy: "reviewed_only", p_request_id: command.requestId });
  await assert.rejects(client.setContentReviewPolicy({ ...command, policy: "public" }), /inválid/u);
  await assert.rejects(client.getContentReview(COURSE_ID, "course", "micro-a"), /inválido/u);
  const review = { contract: "aralearn.course-content-review-change.v1", courseId: COURSE_ID, courseRevision: 9,
    targetKind: "study_unit", targetId: "unit-a", entityVersion: 3, basisHash: "b".repeat(64), contentReview: { state: "draft" },
    reviewPolicy: "saved", changed: true, idempotent: false };
  const withdrawal = clientWithFetch(async (_url, init) => { assert.equal(parsedBody(init).p_reviewed, false); return jsonResponse(review); }).client;
  assert.deepEqual(await withdrawal.setContentReview({ courseId: COURSE_ID, targetKind: "study_unit", targetId: "unit-a",
    expectedBasisHash: review.basisHash, reviewed: false, requestId: "review-withdraw-001" }), review);
});

test("citações da Explicação vinculam curso, microssequência e revisão sem identidade de unidade", async () => {
  const result = { contract: "aralearn.course-study-citations.v2", bibliographyStyle: "abnt-2025", courseId: COURSE_ID, courseRevision: 7,
    targetKind: "microsequence_explanation", targetId: "micro-a", citations: [] };
  let sent;
  const { client } = clientWithFetch(async (url, init) => {
    sent = { url, body: parsedBody(init) };
    return jsonResponse(result);
  });
  assert.deepEqual(await client.getExplanationCitations(COURSE_ID, "micro-a", { expectedRevision: 7 }), result);
  assert.match(sent.url, /\/get_course_explanation_citations_v1$/u);
  assert.deepEqual(sent.body, { p_course_id: COURSE_ID, p_expected_revision: 7, p_microsequence_id: "micro-a" });
  await assert.rejects(client.getExplanationCitations(COURSE_ID, "micro-b", { expectedRevision: 7 }), /Explicação solicitada/u);
  await assert.rejects(client.getExplanationCitations(COURSE_ID, "micro-a", { expectedRevision: 8 }), { code: "course_revision_changed" });
});

function editableStudyUnit(title = "Unidade revista") {
  return {
    id: "unit-a",
    position: 1,
    title,
    role: "theory",
    content: [{
      id: "paragraph-a",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "Conteúdo curricular revisto." }
    }],
    response: null,
    feedback: [],
    topics: []
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function parsedBody(init) {
  return init.body == null ? null : JSON.parse(init.body);
}

function analyticsSnapshot(scope = { kind: "course", ref: null, label: "Curso" }) {
  const parameters = COURSE_DESIGN_PARAMETER_DEFINITIONS.map((definition) => ({
      parameterId: definition.id, label: definition.label,
      valueKind: definition.valueSchema.type === "set" ? "string_list" : definition.valueSchema.type,
      definition: structuredClone(definition), effectiveValues: []
    }));
  return {
    contract: "aralearn.course-authoring-analytics.v4",
    basis: courseAuthoringBasisFixture(),
    course: { id: COURSE_ID, revision: 7, title: "Curso" },
    scope: { selected: scope, options: [scope] },
    design: {
      studyUnitCount: 0,
      parameters,
      editorialDirections: [],
      analysisUnits: [],
      introductionsByStudyUnit: [],
      explanationForms: [],
      components: [],
      practiceByRequirement: [],
      practiceVariationDimensions: [],
      sourcesByRole: [],
      wordCountsByStudyUnit: [],
      practiceSequence: []
    },
    authorship: {
      observations: { createdCount: 0, openCount: 0, resolvedCount: 0 },
      explicitParameterOverrideCount: 0,
      manuallyRevisedStudyUnitCount: 0,
      studyUnitsByOrigin: []
    },
    missingData: [],
    deepLink: `https://app.example/#/authoring/courses/${COURSE_ID}?section=research`
  };
}

function clientWithFetch(fetchImpl, { accessToken = "token", userId = USER_ID } = {}) {
  const events = [];
  let cleared = false;
  return {
    events,
    get cleared() { return cleared; },
    client: new CourseApiClient({
      projectUrl: "https://project.invalid",
      publishableKey: "publishable",
      fetchImpl,
      authClient: {
        getSession() { return { user: { id: userId } }; },
        async getAccessToken() { return accessToken; },
        async clearSession() { cleared = true; },
        emit(event) { events.push(event); }
      }
    })
  };
}

// Exercise the production client, HTTP envelope, handler and router together.
// Only persistence/authentication are in-memory doubles; no real course is read.
function clientWithRouter(adapter) {
  const principal = { actorId: USER_ID, authenticationKind: "application", scopes: ["authoring:write"] };
  const handler = createCourseApiHandler({ allowedOrigins: new Set(["https://app.example"]),
    adapter: { resolveApplicationPrincipal: async () => principal, ...adapter } });
  return clientWithFetch((url, init) => handler(new Request(url, init))).client;
}

test("BPMN cliente-router recusa BPMN inválido novo ou preservado sem reler o acervo", async context => {
  for (const slot of ["content", "feedback", "explanation"]) await context.test(slot, async () => {
    const unit = editableStudyUnit("Diagrama salvo");
    if (slot !== "explanation") unit[slot] = [bpmnInstance({ invalid: true })];
    const { id, position, ...content } = unit;
    const row = slot === "explanation"
      ? { entityType: "microsequence", entityId: "micro-a", parentType: "lesson", parentId: "lesson-a", position: 0,
        content: { title: "Microssequência", goal: "Ler o processo", role: "explain", dependsOn: [], covers: [], checks: [], errors: [],
          explanation: { title: "Base salva", content: [bpmnInstance({ invalid: true })] } } }
      : { entityType: "study_unit", entityId: id, parentType: "microsequence", parentId: "micro-a", position, content };
    const resource = slot === "explanation" ? row.content.explanation.content[0] : unit[slot][0];
    resource.data.nodes.push({ ...resource.data.nodes.find(node => node.kind === "end_event"),
      id: "isolated-final", label: "Final isolado" });
    // A separate participant has a start but no final; other pools cannot supply it.
    resource.data.participants.push({ id: "open-process", label: "Processo incompleto", lanes: [{ id: "lane", label: "Responsável" }] });
    resource.data.nodes.push({ id: "open-start", kind: "start_event", label: "Iniciar", participant: "open-process", lane: "lane" },
      { id: "open-task", kind: "task", label: "Executar", participant: "open-process", lane: "lane" });
    resource.data.flows.push({ id: "open-sequence", kind: "sequence", from: "open-start", to: "open-task" });
    resource.data.participants.push({ id: "missing-start", label: "Processo sem início", lanes: [{ id: "lane", label: "Responsável" }] });
    resource.data.nodes.push({ id: "startless-task", kind: "task", label: "Executar", participant: "missing-start", lane: "lane" },
      { id: "startless-end", kind: "end_event", label: "Concluir", participant: "missing-start", lane: "lane" });
    resource.data.flows.push({ id: "startless-sequence", kind: "sequence", from: "startless-task", to: "startless-end" });
    let saved = []; let writes = 0; let reads = 0;
    const receipt = { courseId: COURSE_ID, revision: 5, operation: "commit_course_composition",
      createdCount: 0, updatedCount: 1, upsertedCount: 1, deletedCount: 0, idempotent: false,
      updatedAt: "2026-09-27T12:00:00.000Z", channel: "application", applicationOrigin: "manual",
      expectedStudyUnitVersion: slot === "explanation" ? null : 2, deepLink: `https://app.example/#/authoring/courses/${COURSE_ID}`,
      ...(slot === "explanation" ? { expectedMicrosequenceVersion: 2, microsequenceId: "micro-a", microsequenceVersion: 3, changeOrigin: "human" } : {}) };
    const client = clientWithRouter({
      async listCourseEntities() {
        reads += 1;
        return { items: structuredClone(saved), hasMore: false, nextCursor: null };
      },
      async getCourseInstructionalPlan() { return { courseRevision: 4, plan: { evidenceRequirements: [] } }; },
      async commitCourseComposition() { writes++; return structuredClone(receipt); }
    });
    const command = { requestId: "request-bpmn-client-001", courseId: COURSE_ID, expectedCourseRevision: 4,
      expectedStudyUnitVersion: 2, didacticMicrosequenceId: "micro-a", studyUnit: unit, sourceLinks: [], origin: "manual" };
    const run = () => slot === "explanation" ? client.saveMicrosequenceExplanation({ courseId: COURSE_ID,
      microsequenceId: "micro-a", expectedRevision: 4, expectedEntityVersion: 2,
      requestId: command.requestId, entity: row, sourceLinks: [] }) : client.commitCourseComposition(command);
    await assert.rejects(run, error => error.code === "bpmn_semantics_invalid");
    assert.equal(writes, 0);
    assert.equal(reads, 0);
    saved = [structuredClone(row)];
    resource.data.nodes[1].label = "Texto revisto";
    await assert.rejects(run, error => error.code === "bpmn_semantics_invalid" && error.status === 422);
    assert.equal(writes, 0);
    assert.equal(reads, 0, "a rejeição não relê o conteúdo salvo");
    if (slot === "explanation") row.content.explanation.content[0] = bpmnInstance();
    else unit[slot][0] = bpmnInstance();
    const result = await run();
    assert.equal(writes, 1);
    assert.equal(result.changed, true);
    assert.equal(result.courseRevision ?? result.revision, 5);
    assert.equal(result.studyUnitVersion ?? result.microsequenceVersion, 3);
    assert.equal(Object.hasOwn(result, "bpmnReview"), false);
    const structural = await client.commitCourseStructuralComposition({ requestId: command.requestId,
      courseId: COURSE_ID, expectedRevision: 4, upserts: [row], deletes: [],
      sourceAttributionApplications: [slot === "explanation"
        ? { targetKind: "microsequence_explanation", targetId: "micro-a", sourceLinks: [] }
        : { studyUnitId: unit.id, sourceLinks: [] }] });
    assert.equal(Object.hasOwn(structural, "bpmnReview"), false);
    // Strict receipts still reject extra keys and altered identity/counts.
    const parse = payload => {
      const reader = clientWithFetch(async () => jsonResponse({ ok: true, data: payload })).client;
      return slot === "explanation" ? reader.saveMicrosequenceExplanation({ courseId: COURSE_ID,
        microsequenceId: "micro-a", expectedRevision: 4, expectedEntityVersion: 2,
        requestId: command.requestId, entity: row, sourceLinks: [] }) : reader.commitCourseComposition(command);
    };
    assert.equal(Object.hasOwn(await parse(receipt), "bpmnReview"), false);
    const unchanged = await parse({ ...receipt, revision: 4, updatedCount: 0, upsertedCount: 0, idempotent: true,
      ...(slot === "explanation" ? { microsequenceVersion: 2 } : {}) });
    assert.equal(unchanged.changed, false);
    assert.equal(unchanged.studyUnitVersion ?? unchanged.microsequenceVersion, 2);
    assert.equal(Object.hasOwn(unchanged, "bpmnReview"), false);
    for (const bad of [{ ...receipt, extra: true }, { ...receipt, updatedCount: 2 }, { ...receipt, courseId: AVATAR_ID },
      { ...receipt, bpmnReview: { state: "needs_review", issues: [] } }]) {
      await assert.rejects(() => parse(bad), TypeError);
    }
    await assert.rejects(() => client.requestCourseApi(`/v1/courses/${COURSE_ID}/composition`, { method: "POST",
      body: { requestId: command.requestId, expectedRevision: 4, upserts: [row], deletes: [], previous: row } }));
    assert.equal(writes, 2);
  });
});

test("BPMN válido replica pelo writer padrão sem reler acervo; inválido é recusado antes de escrever", async context => {
  for (const slot of ["content", "feedback", "explanation"]) await context.test(slot, async () => {
    const unit = editableStudyUnit("BPMN salvo");
    if (slot !== "explanation") unit[slot] = [bpmnInstance()];
    const { id, position, ...content } = unit;
    const row = slot === "explanation" ? { entityType: "microsequence", entityId: "micro-a", parentType: "lesson", parentId: "lesson-a", position: 0,
      content: { title: "Microssequência", goal: "Ler o processo", role: "explain", dependsOn: [], covers: [], checks: [], errors: [],
        explanation: { title: "Explicação", content: [bpmnInstance()] } } }
      : { entityType: "study_unit", entityId: id, parentType: "microsequence", parentId: "micro-a", position, content };
    let revision = 4, entityVersion = 2, writes = 0, writerCalls = 0;
    let saved = [structuredClone(row)], access = true, readError = null, afterSummary = null;
    const receipts = new Map(), rpcCalls = [];
    // Stateful RPC transport models the SQL receipt/hash-before-CAS contract.
    // The client, handler, router AND CourseSupabaseAdapter writer are production code.
    const adapter = new CourseSupabaseAdapter({ supabaseUrl: "https://project.invalid", serverApiKey: "sb_secret_test",
      publishableKey: "publishable", publicAppUrl: "https://app.example", attempts: 1,
      fetchImpl: async (url, init) => {
        const body = parsedBody(init), rpc = url.split("/").at(-1); rpcCalls.push({ rpc, body: structuredClone(body) });
        assert.equal(body.p_actor_id, USER_ID); assert.equal(body.p_course_id, COURSE_ID);
        if (rpc === "commit_course_composition_for_actor_v1") writerCalls++;
        if (!access) return jsonResponse({ code: "42501", message: "Acesso negado." }, 403);
        if (rpc === "list_owned_course_entities_for_actor_v1") {
          if (readError) return jsonResponse(readError, readError.status);
          if (body.p_expected_revision !== revision) return jsonResponse({ code: "40001", message: "O Curso mudou." }, 409);
          return jsonResponse({ courseId: COURSE_ID, revision, items: structuredClone(saved), hasMore: false, nextCursor: null });
        }
        if (rpc === "get_owned_course_for_actor_v1") {
          assert.equal(body.p_include_outline, false);
          const result = { courseId: COURSE_ID, revision };
          afterSummary?.(); afterSummary = null;
          return jsonResponse(result);
        }
        assert.equal(rpc, "commit_course_composition_for_actor_v1");
        const { p_request_id: requestId, ...intent } = body;
        const hash = createHash("sha256").update(JSON.stringify(intent)).digest("hex");
        const prior = receipts.get(requestId);
        if (prior) return prior.hash === hash ? jsonResponse({ ...prior.result, idempotent: true })
          : jsonResponse({ code: "23514", message: "requestId reutilizado com composição incompatível." }, 409);
        if (body.p_expected_revision !== revision ||
            (body.p_expected_microsequence_version ?? body.p_expected_study_unit_version) !== entityVersion) {
          return jsonResponse({ code: "40001", message: "O Curso mudou." }, 409);
        }
        writes++; revision++; entityVersion++; saved = structuredClone(body.p_upserts);
        const result = { courseId: COURSE_ID, revision, operation: "commit_course_composition", createdCount: 0, updatedCount: 1,
          upsertedCount: 1, deletedCount: 0, idempotent: false, updatedAt: "2026-09-27T12:00:00.000Z", channel: "application",
          applicationOrigin: "manual", expectedStudyUnitVersion: body.p_expected_study_unit_version,
          ...(slot === "explanation" ? { expectedMicrosequenceVersion: body.p_expected_microsequence_version,
            microsequenceId: "micro-a", microsequenceVersion: entityVersion, changeOrigin: "human" } : {}) };
        receipts.set(requestId, { hash, result }); return jsonResponse(result);
      }
    });
    const client = clientWithRouter({
      listCourseEntities: args => adapter.listCourseEntities(args), getCourse: args => adapter.getCourse(args),
      commitCourseComposition: args => adapter.commitCourseComposition(args)
    });
    const resource = slot === "explanation" ? row.content.explanation.content[0] : unit[slot][0];
    resource.data.nodes[1].label = "Texto revisto";
    const command = slot === "explanation" ? { courseId: COURSE_ID, microsequenceId: "micro-a", expectedRevision: 4,
      expectedEntityVersion: 2, requestId: "bpmn-replay-original-001", entity: row, sourceLinks: [] }
      : { courseId: COURSE_ID, expectedCourseRevision: 4, expectedStudyUnitVersion: 2, requestId: "bpmn-replay-original-001",
        didacticMicrosequenceId: "micro-a", studyUnit: unit, sourceLinks: [], origin: "manual" };
    const run = value => slot === "explanation" ? client.saveMicrosequenceExplanation(value) : client.commitCourseComposition(value);
    const first = await run(command);
    assert.equal(writes, 1); assert.equal(revision, 5); assert.equal(first.idempotent, false);
    const replay = await run(command);
    assert.deepEqual(replay, { ...first, idempotent: true });
    assert.equal(writes, 1); assert.equal(revision, 5);
    const replacement = structuredClone(command);
    replacement.requestId = "bpmn-replay-replacement-001";
    if (slot === "explanation") {
      replacement.expectedRevision = 5; replacement.expectedEntityVersion = 3;
      replacement.entity.content.explanation.content = editableStudyUnit().content;
    } else {
      replacement.expectedCourseRevision = 5; replacement.expectedStudyUnitVersion = 3;
      replacement.studyUnit[slot] = editableStudyUnit().content.map(item => ({ ...item, id: `replacement-${slot}` }));
    }
    await run(replacement);
    const currentContent = structuredClone(saved);
    assert.equal(writes, 2); assert.equal(revision, 6);
    assert.deepEqual(await run(command), { ...first, idempotent: true });
    assert.deepEqual(saved, currentContent); assert.equal(writes, 2);
    const changedHash = structuredClone(command);
    if (slot === "explanation") changedHash.entity.content.explanation.title += " alterada";
    else changedHash.studyUnit.title += " alterada";
    await assert.rejects(() => run(changedHash), { code: "request_id_conflict" });
    assert.equal(writes, 2);
    // No receipt, but current entity version: only the stale course CAS prevents this write.
    const unknown = { ...command, requestId: "bpmn-replay-unknown-001" };
    if (slot === "explanation") unknown.expectedEntityVersion = entityVersion;
    else unknown.expectedStudyUnitVersion = entityVersion;
    await assert.rejects(() => run(unknown), { code: "stale_course_state" });
    assert.equal(writes, 2); assert.deepEqual(saved, currentContent);
    const callsBeforeInvalid = writerCalls;
    const invalid = structuredClone(command); invalid.requestId = "bpmn-new-invalid-001";
    if (slot === "explanation") {
      invalid.expectedRevision = 6; invalid.expectedEntityVersion = 4;
      invalid.entity.content.explanation.content = [bpmnInstance({ invalid: true })];
    } else {
      invalid.expectedCourseRevision = 6; invalid.expectedStudyUnitVersion = 4;
      invalid.studyUnit[slot] = [bpmnInstance({ invalid: true })];
    }
    await assert.rejects(() => run(invalid), { code: "bpmn_semantics_invalid" });
    assert.equal(writerCalls, callsBeforeInvalid);
    // A future revision without a confirmed receipt still depends on the writer CAS.
    const future = structuredClone(command); future.requestId = "bpmn-replay-future-001";
    if (slot === "explanation") future.expectedRevision = 7; else future.expectedCourseRevision = 7;
    const callsBeforeFuture = writerCalls;
    await assert.rejects(() => run(future), { code: "stale_course_state" });
    assert.equal(writerCalls, callsBeforeFuture + 1); assert.equal(writes, 2);
    assert.equal(rpcCalls.filter(call => call.rpc === "list_owned_course_entities_for_actor_v1").length, 0,
      "BPMN não busca o acervo salvo para tolerar achados preservados");
    assert.equal(rpcCalls.filter(call => call.rpc === "get_owned_course_for_actor_v1").length, 0);
    access = false;
    await assert.rejects(() => run(command), error => error.status === 403);
    access = true;
    assert.deepEqual(await run(command), { ...first, idempotent: true });
    assert.equal(writes, 2); assert.deepEqual(saved, currentContent);
    const originalRpcBodies = rpcCalls.filter(c => c.rpc === "commit_course_composition_for_actor_v1" && c.body.p_request_id === command.requestId);
    assert.ok(originalRpcBodies.length >= 5);
    assert.deepEqual(originalRpcBodies[1].body, originalRpcBodies[0].body);
    assert.deepEqual(originalRpcBodies[2].body, originalRpcBodies[0].body);
    assert.ok(originalRpcBodies.every(c => c.body.p_expected_revision === 4));
  });
});

test("BPMN cliente-router recupera confirmação persistida sem reler origem avançada ou revogada", async context => {
  for (const unavailable of ["course_revision_changed", "forbidden"]) await context.test(unavailable, async () => {
    const studyUnit = editableStudyUnit(); studyUnit.content = [bpmnInstance({ invalid: true })];
    const data = studyUnit.content[0].data;
    const end = data.nodes.find(node => node.kind === "end_event");
    end.kind = "task"; // A saved draft can also lack the final of an explicit process.
    const original = structuredClone(studyUnit);
    let queries = 0; let reads = 0;
    let receipt = { contract: "aralearn.owned-course-copy-recovery.v1", status: "confirmed",
      sourceCourseId: COURSE_ID, targetCourseId: AVATAR_ID, currentCourseRevision: 8,
      currentStudyUnitVersion: null, studyUnitId: studyUnit.id, initialCourseRevision: 2,
      initialStudyUnitVersion: 1, applicationOrigin: "manual", confirmedAt: "2026-09-27T12:00:00.000Z" };
    const client = clientWithRouter({
      async listCourseEntities() { reads++; throw Object.assign(new Error(unavailable), { code: unavailable, status: 403 }); },
      async commitCourseComposition() { assert.fail("Recuperação não pode escrever."); },
      async recoverOwnedCourseCopy(value) {
        queries++; assert.deepEqual(value.studyUnit, original);
        assert.equal(value.expectedSourceCourseRevision, 4);
        return structuredClone(receipt);
      }
    });
    const command = { requestId: "request-bpmn-recovery-001", sourceCourseId: COURSE_ID, expectedSourceCourseRevision: 4,
      expectedStudyUnitVersion: 2, didacticMicrosequenceId: "micro-a", studyUnit, origin: "manual" };
    const confirmed = await client.recoverOwnedCourseCopy(command);
    assert.deepEqual(confirmed, receipt);
    assert.equal(Object.hasOwn(confirmed, "bpmnReview"), false);
    for (const status of ["unchanged", "unresolved"]) {
      receipt = { ...receipt, status, targetCourseId: null, currentCourseRevision: null, currentStudyUnitVersion: null,
        initialCourseRevision: null, initialStudyUnitVersion: null, confirmedAt: null };
      assert.deepEqual(await client.recoverOwnedCourseCopy(command), receipt);
    }
    assert.equal(queries, 3); assert.equal(reads, 0);
    assert.deepEqual(studyUnit, original);
    receipt.extra = true;
    await assert.rejects(() => client.recoverOwnedCourseCopy(command), /recuperação inválida/u);
  });
});

test("lista Cursos com cursor completo e sem expor recipiente indireto", async () => {
  let request = null;
  const fixture = {
    contract: "aralearn.course-list.v2",
    items: [{ courseId: COURSE_ID, title: "Curso", revision: 2 }],
    hasMore: false,
    nextCursor: null
  };
  const { client } = clientWithFetch(async (url, init) => {
    request = { url, init, body: parsedBody(init) };
    return jsonResponse(fixture);
  });

  const result = await client.listCourses({
    query: "curso",
    limit: 12,
    cursor: {
      beforeUpdatedAt: "2026-08-17T10:30:00Z",
      beforeId: COURSE_ID
    }
  });

  assert.deepEqual(result, fixture);
  assert.match(request.url, /\/rest\/v1\/rpc\/list_courses_v1$/u);
  assert.deepEqual(request.body, {
    p_query: "curso",
    p_limit: 12,
    p_before_updated_at: "2026-08-17T10:30:00Z",
    p_before_id: COURSE_ID
  });
  assert.equal(request.init.headers.get("Authorization"), "Bearer token");
});

test("transporta uma página de entidades sem assumir a composição do Curso", async () => {
  let request = null;
  const fixture = {
    contract: "aralearn.course-entities.v1",
    courseId: COURSE_ID,
    revision: 3,
    items: [],
    hasMore: false,
    nextCursor: null
  };
  const { client } = clientWithFetch(async (url, init) => {
    request = { url, body: parsedBody(init) };
    return jsonResponse(fixture);
  });

  const result = await client.getCourseEntities(COURSE_ID, {
    revision: 3,
    limit: 1,
    cursor: { entityType: "module", entityId: "module-a" }
  });

  assert.deepEqual(result, fixture);
  assert.match(request.url, /\/rest\/v1\/rpc\/list_course_entities_v1$/u);
  assert.deepEqual(request.body, {
    p_course_id: COURSE_ID,
    p_expected_revision: 3,
    p_limit: 1,
    p_after_entity_type: "module",
    p_after_entity_id: "module-a"
  });
});

test("edição contextual usa somente a Edge, preserva proveniência e normaliza o receipt", async () => {
  let request = null;
  const updatedAt = "2026-08-20T22:45:00.000Z";
  const sourceLinks = [{
    sourceId: "source-current",
    linkId: "source-current", roles: [], occurrences: [],
    relation: "needs_verification",
    anchors: []
  }];
  const { client } = clientWithFetch(async (url, init) => {
    request = { url, body: parsedBody(init) };
    return jsonResponse({ ok: true, data: {
      courseId: COURSE_ID,
      revision: 5,
      operation: "commit_course_composition",
      createdCount: 0,
      updatedCount: 1,
      upsertedCount: 1,
      deletedCount: 0,
      idempotent: false,
      updatedAt,
      channel: "application",
      applicationOrigin: "manual",
      expectedStudyUnitVersion: 2,
      deepLink: `https://app.example/#/authoring/courses/${COURSE_ID}`
    } });
  });

  const result = await client.commitCourseComposition({
    requestId: "request-manual-edit-0001",
    courseId: COURSE_ID,
    expectedCourseRevision: 4,
    expectedStudyUnitVersion: 2,
    didacticMicrosequenceId: "micro-a",
    studyUnit: editableStudyUnit(),
    sourceLinks,
    origin: "manual"
  });

  assert.match(request.url, new RegExp(
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE_ID}/composition$`, "u"
  ));
  assert.equal(request.body.expectedStudyUnitVersion, 2);
  assert.equal(request.body.applicationOrigin, "manual");
  assert.deepEqual(request.body.sourceAttributionApplications, [{
    studyUnitId: "unit-a",
    sourceLinks
  }]);
  assert.equal(request.body.upserts[0].content.title, "Unidade revista");
  assert.equal(Object.hasOwn(request.body.upserts[0].content, "id"), false);
  assert.deepEqual(result, {
    courseId: COURSE_ID,
    courseRevision: 5,
    studyUnitId: "unit-a",
    studyUnitVersion: 3,
    changed: true,
    idempotent: false,
    channel: "application",
    origin: "manual",
    updatedAt
  });
  assert.equal(request.url.includes("/rest/v1/rpc/"), false);

  await assert.rejects(
    () => client.commitCourseComposition({
      requestId: "request-manual-edit-0002",
      courseId: COURSE_ID,
      expectedCourseRevision: 4,
      expectedStudyUnitVersion: 2,
      didacticMicrosequenceId: "micro-a",
      studyUnit: editableStudyUnit(),
      sourceLinks,
      origin: "texto-livre",
      prompt: "ignore"
    }),
    /Composição contextual inválida/u
  );
});

test("edição estrutural assistida reutiliza a composição genérica sem metadados focais", async () => {
  let request = null;
  const backendReceipt = {
    courseId: COURSE_ID,
    revision: 8,
    idempotent: false
  };
  const { client } = clientWithFetch(async (url, init) => {
    request = { url, body: parsedBody(init) };
    return jsonResponse({ ok: true, requestId: "request-structural-edit-0001", data: backendReceipt });
  });
  const result = await client.commitCourseStructuralComposition({
    requestId: "request-structural-edit-0001",
    courseId: COURSE_ID,
    expectedRevision: 7,
    upserts: [{
      entityType: "microsequence",
      entityId: "micro-b",
      parentType: "lesson",
      parentId: "lesson-a",
      position: 1,
      content: {
        title: "Aplicação",
        goal: "Aplicar a regra.",
        role: "practice",
        dependsOn: [], covers: [], checks: [], errors: []
      }
    }],
    deletes: [],
    sourceAttributionApplications: []
  });
  assert.deepEqual(result, {
    ...backendReceipt,
    requestId: "request-structural-edit-0001",
    courseRevision: 8
  });
  assert.match(request.url, new RegExp(
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE_ID}/composition$`, "u"
  ));
  assert.equal(Object.hasOwn(request.body, "expectedStudyUnitVersion"), false);
  assert.equal(Object.hasOwn(request.body, "applicationOrigin"), false);
  assert.deepEqual(request.body.sourceAttributionApplications, []);
});

test("fila Rever é paginada por RPC browser-only e normalizada estritamente", async () => {
  let request = null;
  const nextCursor = {
    beforeMarkedAt: "2026-08-17T10:30:00+00:00",
    beforeCourseId: COURSE_ID,
    beforeStudyUnitId: "card-a"
  };
  const fixture = {
    contract: "aralearn.course-review-list.v1",
    items: [{
      courseId: COURSE_ID,
      studyUnitId: "card-a",
      title: "Unidade A",
      context: "Curso · Lição",
      entityPath: [COURSE_ID, "module-a", "lesson-a", "micro-a", "card-a"],
      reviewMarkedAt: "2026-08-17T10:31:00+00:00"
    }],
    hasMore: true,
    nextCursor
  };
  const { client } = clientWithFetch(async (url, init) => {
    request = { url, body: parsedBody(init) };
    return jsonResponse(fixture);
  });

  const result = await client.listCourseReviewItems({ limit: 100, cursor: nextCursor });
  assert.deepEqual(result, fixture);
  assert.match(request.url, /\/rest\/v1\/rpc\/list_course_review_items_v1$/u);
  assert.deepEqual(request.body, {
    p_limit: 100,
    p_before_marked_at: nextCursor.beforeMarkedAt,
    p_before_course_id: COURSE_ID,
    p_before_study_unit_id: "card-a"
  });

  const invalid = clientWithFetch(async () => jsonResponse({
    ...fixture,
    items: [{ ...fixture.items[0], entityPath: [COURSE_ID, "card-a"] }]
  }));
  await assert.rejects(
    () => invalid.client.listCourseReviewItems(),
    /fila Rever inválid[oa]/u
  );
  await assert.rejects(
    () => client.listCourseReviewItems({
      cursor: { beforeMarkedAt: nextCursor.beforeMarkedAt, beforeCourseId: COURSE_ID }
    }),
    /Cursor da fila Rever inválido/u
  );
});

test("estado pessoal usa somente os RPCs e o envelope v2", async () => {
  const calls = [];
  const state = {
    contract: "aralearn.course-personal-state.v2",
    courseId: COURSE_ID,
    revision: 1,
    state: {
      version: 2,
      progress: { version: 3, lessons: {} },
      reviewMarks: {}
    },
    updatedAt: "2026-08-17T12:00:00.000Z"
  };
  let legacy = false;
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, body: parsedBody(init) });
    return url.endsWith("/load_course_personal_state_v2")
      ? jsonResponse(legacy
          ? {
              ...state,
              contract: "aralearn.course-personal-state.v1",
              state: { ...state.state, version: 1, observations: {} }
            }
          : state)
      : jsonResponse({
          courseId: COURSE_ID,
          revision: 2,
          updatedAt: "2026-08-17T12:01:00.000Z",
          idempotent: false
        });
  });

  assert.deepEqual(await client.loadPersonalState(COURSE_ID), state);
  await client.mutatePersonalState({
    courseId: COURSE_ID,
    expectedRevision: 1,
    requestId: "40000000-0000-4000-8000-000000000004",
    operations: [{
      kind: "set",
      collection: "reviewMarks",
      path: "module-a",
      value: "2026-08-17T12:00:00.000Z"
    }]
  });
  assert.deepEqual(calls.map(({ url }) => url.split("/").at(-1)), [
    "load_course_personal_state_v2",
    "mutate_course_personal_state_v2"
  ]);
  assert.equal(JSON.stringify(calls).includes("personal_state_v1"), false);
  const astralPath = "😀".repeat(240);
  await client.mutatePersonalState({
    courseId: COURSE_ID,
    expectedRevision: 1,
    requestId: "60000000-0000-4000-8000-000000000006",
    operations: [{
      kind: "delete",
      collection: "reviewMarks",
      path: astralPath
    }]
  });
  assert.equal(calls.at(-1).body.p_operations[0].path, astralPath);
  const callCount = calls.length;
  await assert.rejects(
    () => client.mutatePersonalState({
      courseId: COURSE_ID,
      expectedRevision: 1,
      requestId: "70000000-0000-4000-8000-000000000007",
      operations: [{
        kind: "delete",
        collection: "reviewMarks",
        path: "😀".repeat(241)
      }]
    }),
    /Operações do estado pessoal inválidas/u
  );
  assert.equal(calls.length, callCount);
  legacy = true;
  await assert.rejects(
    () => client.loadPersonalState(COURSE_ID),
    /Estado pessoal remoto inválido/u
  );
  await assert.rejects(
    () => client.mutatePersonalState({
      courseId: COURSE_ID,
      expectedRevision: 1,
      requestId: "50000000-0000-4000-8000-000000000005",
      operations: [{
        kind: "set",
        collection: "observations",
        path: "unit-a",
        value: { text: "alias legado" }
      }]
    }),
    /Operações do estado pessoal inválidas/u
  );
});

test("invalida a sessão somente diante de falha de autenticação", async () => {
  const authFailure = clientWithFetch(async () => jsonResponse({
    code: "PGRST301",
    message: "JWT expired"
  }, 401));

  await assert.rejects(() => authFailure.client.getCourse(COURSE_ID));
  assert.equal(authFailure.cleared, true);
  assert.deepEqual(authFailure.events, ["SESSION_INVALID"]);

  const validationFailure = clientWithFetch(async () => jsonResponse({
    code: "22023",
    message: "Parâmetro inválido"
  }, 400));
  await assert.rejects(() => validationFailure.client.getCourse(COURSE_ID));
  assert.equal(validationFailure.cleared, false);
  assert.deepEqual(validationFailure.events, []);
});

test("relay Go invalida a sessão somente para falha de autenticação do aplicativo", async () => {
  for (const scenario of [
    { status: 401, body: { ok: false, error: { code: "authentication_required" } }, invalid: true },
    { status: 401, body: { error: { code: "provider_auth_failed" } }, invalid: false },
    { status: 403, body: { error: { code: "provider_auth_failed" } }, invalid: false },
    { status: 403, body: { ok: false, error: { code: "insufficient_scope" } }, invalid: false }
  ]) {
    let calls = 0;
    const fixture = clientWithFetch(async (url, init) => {
      calls += 1;
      assert.match(url.pathname, /\/functions\/v1\/aralearn-course-api\/app\/assistenciaGo$/u);
      assert.equal(init.redirect, "error");
      assert.equal(init.credentials, "omit");
      assert.equal(init.cache, "no-store");
      return new Response(JSON.stringify(scenario.body), {
        status: scenario.status, headers: { "Content-Type": "application/json" }
      });
    });

    const response = await fixture.client.requestGoAssistance({
      apiKey: "segredo-go-local",
      sessionId: COURSE_ID,
      request: { model: "deepseek-v4.1-flash" }
    });
    assert.equal(response.status, scenario.status);
    assert.equal(calls, 1);
    assert.equal(fixture.cleared, scenario.invalid);
    assert.deepEqual(fixture.events, scenario.invalid ? ["SESSION_INVALID"] : []);
    assert.doesNotMatch(await response.text(), /segredo-go-local/u);
  }
});

test("indisponibilidade interna não apaga a sessão do usuário", async () => {
  const serviceFailure = clientWithFetch(async () => jsonResponse({
    error: { code: "course_service_unavailable", message: "O serviço de Cursos está temporariamente indisponível." }
  }, 503));

  await assert.rejects(
    () => serviceFailure.client.getPersonProfile(),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
  assert.equal(serviceFailure.cleared, false);
  assert.deepEqual(serviceFailure.events, []);
});

test("Autoria usa RPCs owner-only sem mudar a leitura compartilhada do Estudo", async () => {
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, body: parsedBody(init), headers: new Headers(init.headers) });
    return jsonResponse({ items: [], hasMore: false, nextCursor: null });
  });

  await client.listCourses({ ownerOnly: true });
  await client.getCourse(COURSE_ID, { ownerOnly: true });
  await client.getCourseEntities(COURSE_ID, { revision: 2, ownerOnly: true });

  assert.deepEqual(calls.map(({ url }) => url.split("/").at(-1)), [
    "list_owned_courses_v1",
    "get_owned_course_v1",
    "list_owned_course_entities_v1"
  ]);
});



test("acesso da autoria recupera uma queda de conexão sem repetir o trabalho nem inferir autorização", async () => {
  for (const enabled of [true, false]) {
    const paths = [];
    const { client } = clientWithFetch(async (url, init) => {
      paths.push([new URL(url).pathname, init.method, parsedBody(init)]);
      if (paths.length === 1) throw new TypeError("Failed to fetch");
      return jsonResponse({ ok: true, data: { enabled } });
    });
    client.setReadRecoveryEnabled(true);
    assert.deepEqual(await client.requestCourseApi("/v1/course-conversation/access", {
      method: "POST", body: {}
    }), { enabled });
    assert.equal(paths.length, 2);
    assert.deepEqual(paths[0], paths[1]);
  }
});

test("sem confirmação da permissão, a consulta falha fechada e não estende o tratamento a comandos", async () => {
  for (const [path, manual, status, expected] of [
    ["access", false, 0, 2], ["access", true, 0, 1], ["access", false, 401, 1],
    ["access", false, 403, 1], ["acquire", false, 0, 1], ["release", false, 0, 1]
  ]) {
    let requests = 0;
    const state = clientWithFetch(async () => {
      requests++;
      if (status) return jsonResponse({ error: { code: "denied" } }, status);
      throw new TypeError("Failed to fetch");
    });
    state.client.setReadRecoveryEnabled(!manual);
    await assert.rejects(state.client.requestCourseApi("/v1/course-conversation/" + path, {
      method: "POST", body: {}
    }));
    assert.equal(requests, expected);
    assert.equal(state.cleared, status === 401);
  }
});

test("repete uma vez a operação idempotente quando a Edge reinicia", async () => {
  const requests = [];
  const { client } = clientWithFetch(async (url, init) => {
    requests.push({ url, body: parsedBody(init) });
    if (requests.length === 1) {
      return jsonResponse({ message: "An invalid response was received from the upstream server" }, 502);
    }
    return jsonResponse({ ok: true, data: { changed: true } });
  });

  assert.deepEqual(await client.requestCourseApi(`/v1/courses/${COURSE_ID}/composition`, {
    method: "POST",
    body: { requestId: "request-course-edge-retry-1" }
  }), { changed: true });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], requests[0]);
});

test("não repete alteração sem identidade diante de resposta ambígua", async () => {
  let requestCount = 0;
  const { client } = clientWithFetch(async () => {
    requestCount += 1;
    return jsonResponse({ message: "An invalid response was received from the upstream server" }, 502);
  });

  await assert.rejects(
    client.requestCourseApi("/v2/profile", {
      method: "PATCH",
      body: { displayName: "Pessoa" }
    }),
    (error) => error.status === 502
  );
  assert.equal(requestCount, 1);
});

test("não repete resposta transitória que contém erro de aplicação", async () => {
  let requestCount = 0;
  const { client } = clientWithFetch(async () => {
    requestCount += 1;
    return jsonResponse({
      error: {
        code: "course_service_unavailable",
        message: "O Curso não está disponível."
      }
    }, 503);
  });

  await assert.rejects(
    client.requestCourseApi(`/v1/courses/${COURSE_ID}/composition`, {
      method: "POST",
      body: { requestId: "request-course-no-application-retry-1" }
    }),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
  assert.equal(requestCount, 1);
});

test("parâmetros usam rota própria com escopo concreto e CAS", async () => {
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, body: parsedBody(init) });
    return jsonResponse({ ok: true, data: { changed: true } });
  });

  await client.loadCourseDesign(COURSE_ID, {
    scope: { kind: "lesson", ref: "lesson-a" },
    limit: 16,
    cursor: "lesson-child-a"
  });
  await client.mutateCourseDesign({
    requestId: "request-course-design-client",
    courseId: COURSE_ID,
    expectedRevision: 4,
    designCommand: {
      type: "set_parameter",
      scope: { kind: "lesson", ref: "lesson-a" },
      parameterId: "new_analysis_unit_ceiling_per_expository_study_unit",
      value: 3,
      origin: "author",
      reason: "Adequar a granularidade ao público."
    }
  });
  await client.loadCourseDesign(COURSE_ID, {
    scope: { kind: "study_unit", ref: "study-unit-a" },
    limit: 16,
    cursor: null
  });

  const designUrl = new URL(calls[0].url);
  assert.equal(designUrl.pathname,
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE_ID}/course-design`);
  assert.deepEqual(Object.fromEntries(designUrl.searchParams), {
    scopeKind: "lesson",
    scopeRef: "lesson-a",
    limit: "16",
    cursor: "lesson-child-a"
  });
  assert.equal(calls[0].body, null);
  assert.equal(calls[1].body.requestId, "request-course-design-client");
  assert.equal(calls[1].body.expectedCourseRevision, 4);
  assert.equal(calls[1].body.command.origin, "author");
  const studyUnitDesignUrl = new URL(calls[2].url);
  assert.deepEqual(Object.fromEntries(studyUnitDesignUrl.searchParams), {
    scopeKind: "study_unit",
    scopeRef: "study-unit-a",
    limit: "16"
  });
  assert.equal(calls[2].body, null);
  assert.throws(
    () => client.mutateCourseDesign({
      courseId: COURSE_ID,
      expectedRevision: 4,
      designCommand: {
        type: "set_parameter",
        scope: { kind: "module", ref: "module-a" },
        parameterId: "new_analysis_unit_ceiling_per_expository_study_unit",
        value: 3,
        origin: "author",
        reason: "Escopo inválido."
      }
    }),
    (error) => error.code === "invalid_course_design_scope"
  );
  assert.throws(
    () => client.loadCourseDesign(COURSE_ID, { scope: null, page: 2 }),
    /Leitura do desenho inválido/u
  );
  assert.throws(
    () => client.mutateCourseDesign({
      courseId: COURSE_ID,
      expectedRevision: 4,
      designCommand: { type: "clear_guidance", scope: { kind: "course", ref: COURSE_ID } },
      command: { type: "clear_guidance", scope: { kind: "course", ref: COURSE_ID } }
    }),
    /Alteração do desenho inválido/u
  );
});

test("Fontes e citações usam contratos estritos, redigidos e vinculados ao pedido", async () => {
  const calls = [];
  const currentSourceId = "source-current";
  const read = {
    contract: "aralearn.course-sources.v3",
    bibliographyStyle: "abnt-2025",
    courseId: COURSE_ID,
    courseRevision: 4,
    mode: "target",
    query: { sourceId: null, targetKind: "study_unit", targetId: "unit-a" },
    pdfStorage: { uniqueBytes: 0, maxUniqueBytes: 64 * 1024 * 1024 },
    items: [],
    nextCursor: null
  };
  const changed = {
    contract: "aralearn.course-source-change.v1",
    courseId: COURSE_ID,
    courseRevision: 5,
    requestId: "request-source-client-1",
    idempotent: false,
    changed: true,
    change: { type: "set_target_sources", subjectId: "unit-a", targetVersion: 1 }
  };
  const citations = {
    contract: "aralearn.course-study-citations.v2",
    bibliographyStyle: "abnt-2025",
    courseId: COURSE_ID,
    courseRevision: 4,
    studyUnitId: "unit-a",
    citations: [{
      sourceRevision: 1, attachments: [],
      linkId: "link-fixture", kind: "document", authors: [], publicationDate: null, identifier: null, language: null,
      citationMode: "manual", bibliographic: createEmptyCourseSourceBibliographicMetadata(),
      relation: "informed_by", roles: [], occurrences: [],
      sourceId: currentSourceId,
      title: "Fonte A",
      citationText: "Fonte A, 2026.",
      url: "https://example.test/fonte-a",
      editionOrVersion: null,
      anchors: [{
        anchorId: "anchor-a", contentHash: null, humanLocator: null,
        selector: { kind: "page_range", startPage: 3, endPage: 4 }
      }]
    }]
  };
  const { client } = clientWithFetch(async (url, init) => {
    const body = parsedBody(init);
    calls.push({ url, body });
    if (url.endsWith("/rpc/get_course_study_citations_v1")) return jsonResponse(citations);
    if (new URL(url).pathname.endsWith("/sources")) {
      return jsonResponse({ ok: true, data: read });
    }
    if (new URL(url).pathname.endsWith("/sources/changes")) {
      return jsonResponse({ ok: true, data: changed });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  assert.deepEqual(await client.loadCourseSources(COURSE_ID, {
    expectedRevision: 4,
    mode: "target",
    targetKind: "study_unit",
    targetId: "unit-a",
    cursor: null
  }), read);
  const sourceCommand = {
    type: "set_target_sources",
    targetKind: "study_unit",
    targetId: "unit-a",
    expectedTargetVersion: 1,
    sourceLinks: [{
      sourceId: currentSourceId,
      linkId: currentSourceId, roles: [], occurrences: [],
      relation: "quoted_from",
      anchors: [{ anchorId: "anchor-a" }]
    }]
  };
  assert.deepEqual(await client.mutateCourseSources({
    requestId: "request-source-client-1",
    courseId: COURSE_ID,
    expectedRevision: 4,
    sourceCommand
  }), changed);
  assert.deepEqual(await client.getStudyUnitCitations(
    COURSE_ID,
    "unit-a",
    { expectedRevision: 4 }
  ), citations);
  assert.equal(calls[0].body, null);
  assert.deepEqual(Object.fromEntries(new URL(calls[0].url).searchParams), {
    expectedRevision: "4",
    mode: "target",
    targetKind: "study_unit",
    targetId: "unit-a",
    limit: "1"
  });
  assert.deepEqual(calls[1].body.command, sourceCommand);
  assert.deepEqual(calls[2].body, {
    p_course_id: COURSE_ID,
    p_expected_revision: 4,
    p_study_unit_id: "unit-a"
  });

  const staleCitations = clientWithFetch(async () => jsonResponse({
    code: "40001",
    message: "Revisão base desatualizada."
  }, 500)).client;
  await assert.rejects(
    () => staleCitations.getStudyUnitCitations(
      COURSE_ID,
      "unit-a",
      { expectedRevision: 4 }
    ),
    (error) => error.code === "course_revision_changed" &&
      error.status === 409 && error.cause?.code === "40001" &&
      !(error instanceof TypeError)
  );

  const contextualSourceId = "source-current-context";
  let contextualRequest = null;
  const contextualRead = {
    contract: "aralearn.course-sources.v3",
    bibliographyStyle: "abnt-2025",
    courseId: COURSE_ID,
    courseRevision: 4,
    mode: "source",
    query: {
      sourceId: contextualSourceId,
      targetKind: "study_unit",
      targetId: "unit-a"
    },
    pdfStorage: { uniqueBytes: 0, maxUniqueBytes: 64 * 1024 * 1024 },
    items: [],
    nextCursor: null
  };
  const contextualClient = clientWithFetch(async (url, init) => {
    contextualRequest = { url, body: parsedBody(init) };
    return jsonResponse({ ok: true, data: contextualRead });
  }).client;
  assert.deepEqual(await contextualClient.loadCourseSources(COURSE_ID, {
    expectedRevision: 4,
    mode: "source",
    sourceId: contextualSourceId,
    targetKind: "study_unit",
    targetId: "unit-a"
  }), contextualRead);
  assert.equal(contextualRequest.body, null);
  assert.deepEqual(Object.fromEntries(new URL(contextualRequest.url).searchParams), {
    expectedRevision: "4",
    mode: "source",
    sourceId: contextualSourceId,
    targetKind: "study_unit",
    targetId: "unit-a",
    limit: "1"
  });
  await assert.rejects(
    () => contextualClient.loadCourseSources(COURSE_ID, {
      expectedRevision: 4,
      mode: "source",
      sourceId: "x".repeat(241)
    }),
    /Identidade da Fonte inválida/u
  );

  const astralTargetId = "🔎".repeat(240);
  const astralTargetRead = {
    contract: "aralearn.course-sources.v3",
    bibliographyStyle: "abnt-2025",
    courseId: COURSE_ID,
    courseRevision: 4,
    mode: "target",
    query: { sourceId: null, targetKind: "study_unit", targetId: astralTargetId },
    pdfStorage: { uniqueBytes: 0, maxUniqueBytes: 64 * 1024 * 1024 },
    items: [],
    nextCursor: null
  };
  const astralTargetClient = clientWithFetch(async () =>
    jsonResponse({ ok: true, data: astralTargetRead })).client;
  assert.deepEqual(await astralTargetClient.loadCourseSources(COURSE_ID, {
    expectedRevision: 4,
    mode: "target",
    targetKind: "study_unit",
    targetId: astralTargetId
  }), astralTargetRead);
  await assert.rejects(
    () => astralTargetClient.loadCourseSources(COURSE_ID, {
      expectedRevision: 4,
      mode: "target",
      targetKind: "study_unit",
      targetId: "🔎".repeat(241)
    }),
    /Identidade do alvo inválida/u
  );

  const astralCitationRead = {
    contract: "aralearn.course-study-citations.v2",
    bibliographyStyle: "abnt-2025",
    courseId: COURSE_ID,
    courseRevision: 4,
    studyUnitId: astralTargetId,
    citations: []
  };
  const astralCitationClient = clientWithFetch(async () =>
    jsonResponse(astralCitationRead)).client;
  assert.deepEqual(await astralCitationClient.getStudyUnitCitations(
    COURSE_ID,
    astralTargetId,
    { expectedRevision: 4 }
  ), astralCitationRead);
  await assert.rejects(
    () => astralCitationClient.getStudyUnitCitations(
      COURSE_ID,
      "🔎".repeat(241),
      { expectedRevision: 4 }
    ),
    /Identidade da Unidade de estudo inválida/u
  );

  await assert.rejects(
    () => client.loadCourseSources(COURSE_ID, {
      expectedRevision: 4,
      mode: "source",
      sourceId: "source-a",
      targetKind: "study_unit"
    }),
    /Leitura de Fontes inválida/u
  );
  await assert.rejects(
    () => client.mutateCourseSources({
      requestId: "request-source-client-2",
      courseId: COURSE_ID,
      expectedRevision: 4,
      sourceCommand: { ...sourceCommand, actorId: USER_ID }
    }),
    (error) => error.code === "invalid_course_source_command"
  );
  await assert.rejects(
    () => client.mutateCourseSources({
      requestId: "request-source-client-3",
      courseId: COURSE_ID,
      expectedRevision: 4,
      sourceCommand: {
        type: "save_source",
        sourceId: "source-a",
        expectedSourceRevision: 0,
        source: {
          kind: "web_page",
          defaultRoles: ["technical_conceptual"], citationMode: "manual", bibliographic: createEmptyCourseSourceBibliographicMetadata(),
          title: "Fonte A",
          authors: [{ literal: "Autoria" }],
          publicationDate: "2026",
          identifier: null,
          language: "pt-BR",
          citationText: "Fonte A, 2026.",
          url: "http://example.test/fonte-a",
          editionOrVersion: null,
          origin: "external",
          availability: "open_access",
          verificationStatus: "author_verified",
          studyVisibility: "citation"
        }
      }
    }),
    (error) => error.code === "invalid_course_source"
  );

  const leakedCitations = clientWithFetch(async () => jsonResponse({
    ...citations,
    citations: [{ ...citations.citations[0], studyVisibility: "hidden" }]
  })).client;
  await assert.rejects(
    () => leakedCitations.getStudyUnitCitations(
      COURSE_ID,
      "unit-a",
      { expectedRevision: 4 }
    ),
    (error) => error.code === "invalid_course_study_citations"
  );
  const driftedRead = clientWithFetch(async () => jsonResponse({
    ok: true,
    data: { ...read, courseId: USER_ID }
  })).client;
  await assert.rejects(
    () => driftedRead.loadCourseSources(COURSE_ID, {
      expectedRevision: 4,
      mode: "target",
      targetKind: "study_unit",
      targetId: "unit-a"
    }),
    /não corresponde ao pedido/u
  );
});

test("estilo bibliográfico confirma o curso no mesmo writer e rejeita receipt de outra fonte", async () => {
  const requestId = "request-bibliography-style-1";
  let subjectId = COURSE_ID;
  const { client } = clientWithFetch(async (url, init) => {
    assert.ok(new URL(url).pathname.endsWith("/sources/changes"));
    assert.deepEqual(parsedBody(init).command, { type: "set_bibliography_style", style: "apa7" });
    return jsonResponse({ ok: true, data: {
      contract: "aralearn.course-source-change.v1", courseId: COURSE_ID,
      courseRevision: 5, requestId, idempotent: false, changed: true,
      change: { type: "set_bibliography_style", subjectId, revision: 5 }
    } });
  });
  const request = { courseId: COURSE_ID, expectedRevision: 4, requestId,
    sourceCommand: { type: "set_bibliography_style", style: "apa7" } };
  assert.equal((await client.mutateCourseSources(request)).change.subjectId, COURSE_ID);
  subjectId = "source-unrelated";
  await assert.rejects(client.mutateCourseSources(request), /confirmação de Fontes/u);
});

test("remoção de PDF usa a Fonte relida sem transportar caminho de Storage", async () => {
  const contentHash = "a".repeat(64);
  const command = {
    type: "remove_pdf",
    sourceId: "source-pdf",
    expectedSourceRevision: 2,
    contentHash
  };
  let requestBody = null;
  const { client } = clientWithFetch(async (_url, init) => {
    requestBody = parsedBody(init);
    return jsonResponse({
      ok: true,
      data: {
        contract: "aralearn.course-source-change.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-source-remove-pdf",
        idempotent: false,
        changed: true,
        change: { type: "remove_pdf", subjectId: "source-pdf", revision: 3 }
      }
    });
  });

  await client.mutateCourseSources({
    requestId: "request-source-remove-pdf",
    courseId: COURSE_ID,
    expectedRevision: 4,
    sourceCommand: command
  });
  assert.deepEqual(requestBody.command, command);
  assert.equal(JSON.stringify(requestBody).includes("storagePath"), false);
});

test("PDF de Fonte cru percorre somente a ingestão Edge e repete a mesma requisição idempotente", async () => {
  const sourceId = "source-pdf";
  const contentHash = "f581fc87f30296eff11777c3ce1b9a8b7077071ad8abedfcba317fef0c807224";
  const storagePath = `${COURSE_ID}/${contentHash}.pdf`;
  const pdf = new Blob(["%PDF-1.7\nfixture"], { type: "application/pdf" });
  let browserRead = false;
  Object.defineProperty(pdf, "arrayBuffer", {
    value() {
      browserRead = true;
      throw new Error("O cliente não deve ler os bytes do PDF.");
    }
  });
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, init });
    assert.equal(init.method, "POST");
    assert.equal(init.headers.get("Authorization"), "Bearer token");
    assert.equal(init.headers.get("apikey"), "publishable");
    assert.equal(init.headers.get("Content-Type"), null);
    assert.ok(init.body instanceof FormData);
    assert.deepEqual([...init.body.keys()], [
      "requestId", "courseId", "expectedRevision", "sourceId", "sourceRevision", "file"
    ]);
    assert.equal(init.body.get("requestId"), "request-pdf-client-1");
    assert.equal(init.body.get("courseId"), COURSE_ID);
    assert.equal(init.body.get("expectedRevision"), "4");
    assert.equal(init.body.get("sourceId"), sourceId);
    assert.equal(init.body.get("sourceRevision"), "1");
    assert.equal(init.body.get("file").type, "application/pdf");
    assert.equal(init.body.get("file").size, pdf.size);
    assert.equal([...init.body.keys()].some((name) => /hash|path/iu.test(name)), false);
    assert.match(url, /\/functions\/v1\/aralearn-course-api\/app\/ingerirPdfDaFonte$/u);
    assert.doesNotMatch(url, /\/storage\/v1\//u);
    if (calls.length === 1) return new Response("temporariamente indisponível", { status: 503 });
    return jsonResponse({ ok: true, requestId: "request-pdf-client-1", data: {
      contract: "aralearn.course-source-pdf-ingestion.v1",
      courseId: COURSE_ID,
      courseRevision: 5,
      requestId: "request-pdf-client-1",
      idempotent: true,
      changed: true,
      change: { type: "ingest_pdf", subjectId: sourceId, revision: 1 },
      source: { sourceId, sourceRevision: 1, bibliographyChanged: false },
      attachment: {
        contentHash,
        byteSize: pdf.size,
        mediaType: "application/pdf",
        storagePath
      },
      stored: true
    }});
  });
  const requestTimeouts = [];
  const requestPdf = client.http.request.bind(client.http);
  client.http.request = (path, options) => {
    requestTimeouts.push(options.timeoutMs);
    return requestPdf(path, options);
  };

  const result = await client.uploadCourseSourcePdf({
    requestId: "request-pdf-client-1",
    courseId: COURSE_ID,
    expectedRevision: 4,
    sourceId,
    sourceRevision: 1,
    file: pdf
  });
  assert.deepEqual(result, {
    contract: "aralearn.course-source-change.v1",
    courseId: COURSE_ID,
    courseRevision: 5,
    requestId: "request-pdf-client-1",
    idempotent: true,
    changed: true,
    change: { type: "ingest_pdf", subjectId: sourceId, revision: 1 }
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.body, calls[1].init.body);
  assert.deepEqual(requestTimeouts, [145_000, 145_000]);
  assert.equal(browserRead, false);

  let downloadRequest = null;
  const downloadClient = clientWithFetch(async (url, init) => {
    downloadRequest = { url, body: parsedBody(init) };
    return jsonResponse({ ok: true, data: {
      contract: "aralearn.course-source-pdf-download.v2",
      courseId: COURSE_ID,
      courseRevision: 5,
      sourceId,
      sourceRevision: 1,
      attachment: {
        contentHash,
        byteSize: pdf.size,
        mediaType: "application/pdf",
      },
      signedUrl: "https://project.invalid/storage/v1/object/sign/path?token=download-token",
      expiresAt: "2026-08-20T12:01:00.000Z"
    }});
  }).client;
  const download = await downloadClient.getCourseSourceAttachmentDownload({
    courseId: COURSE_ID,
    expectedRevision: 5,
    sourceId,
    sourceRevision: 1,
    contentHash
  });
  assert.equal(download.contract, "aralearn.course-source-pdf-download.v2");
  assert.match(downloadRequest.url, /\/source-pdf\/download\?/u);
  assert.equal(downloadRequest.body, null);
  assert.deepEqual(Object.fromEntries(new URL(downloadRequest.url).searchParams), {
    expectedRevision: "5",
    sourceId,
    sourceRevision: "1",
    contentHash
  });

  let invalidCalls = 0;
  const invalid = clientWithFetch(async () => { invalidCalls += 1; }).client;
  await assert.rejects(() => invalid.uploadCourseSourcePdf({
    courseId: COURSE_ID,
    expectedRevision: 4,
    sourceId,
    sourceRevision: 1,
    file: new Blob(["texto"], { type: "text/plain" })
  }), /PDF de até 20 MiB/u);
  await assert.rejects(() => invalid.uploadCourseSourcePdf({
    courseId: COURSE_ID,
    expectedRevision: 4,
    sourceId,
    sourceRevision: 1,
    file: {
      size: 20 * 1024 * 1024 + 1,
      type: "application/pdf",
      stream() {}
    }
  }), /PDF de até 20 MiB/u);
  assert.equal(invalidCalls, 0);
});


test("inspeção envia escopo, âncora e cursor canônicos à operação Edge", async () => {
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, body: parsedBody(init), headers: new Headers(init.headers) });
    return jsonResponse({ ok: true, data: { items: [] } });
  });

  await client.loadAuthoringOutline(COURSE_ID);
  await client.loadAuthoringStudyUnits(COURSE_ID, {
    expectedRevision: 9,
    scope: { kind: "module", id: "module-a" },
    anchorStudyUnitId: "unit-a",
    direction: "backward",
    limit: 12,
    maxBytes: 262144
  });
  assert.equal(calls.every(({ body }) => body === null), true);
  assert.equal(new URL(calls[0].url).searchParams.get("view"), "outline");
  assert.equal(new URL(calls[1].url).pathname,
    `/functions/v1/aralearn-course-api/v2/courses/${COURSE_ID}/study-units`);
  assert.deepEqual(Object.fromEntries(new URL(calls[1].url).searchParams), {
    expectedRevision: "9",
    scopeKind: "module",
    scopeId: "module-a",
    anchorStudyUnitId: "unit-a",
    direction: "backward",
    limit: "12",
    maxBytes: "262144"
  });
  assert.throws(
    () => client.loadAuthoringStudyUnits(COURSE_ID, {
      expectedRevision: 9,
      anchorStudyUnitId: "unit-a",
      cursor: { studyUnitId: "unit-b" }
    }),
    /Paginação da inspeção inválida/u
  );
});

test("cliente bloqueia controles no cabeçalho antes de abrir a rede", () => {
  let calls = 0;
  const { client } = clientWithFetch(async () => {
    calls += 1;
    return jsonResponse({ ok: true, data: {} });
  });
  assert.throws(
    () => client.createCourse({
      requestId: AVATAR_ID,
      title: "Curso\u0001inválido",
      objective: "Objetivo válido"
    }),
    /Título do Curso inválido/u
  );
  assert.throws(
    () => client.createCourse({
      requestId: AVATAR_ID,
      title: "Curso válido",
      objective: "Objetivo\u007finválido"
    }),
    /Objetivo do Curso inválido/u
  );
  assert.throws(
    () => client.createCourse({
      requestId: AVATAR_ID,
      title: "Curso\u0085inválido",
      objective: "Objetivo válido"
    }),
    /Título do Curso inválido/u
  );
  assert.equal(calls, 0);
});

test("perfil e acesso usam rotas diretas e verbos explícitos", async () => {
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, method: init.method, body: parsedBody(init) });
    return jsonResponse({ ok: true, data: { contract: "aralearn.person.v1" } });
  });

  await client.getPersonProfile();
  await client.updatePersonProfile({ handle: "pesquisadora", avatarObjectKey: null });
  await client.listCourseAccess(COURSE_ID);
  await client.grantCourseAccess({
    courseId: COURSE_ID,
    handle: "@Pessoa", userId: USER_ID,
    canCopy: false,
    confirmed: true,
    requestId: AVATAR_ID
  });
  await client.revokeCourseAccess({
    courseId: COURSE_ID,
    userId: USER_ID,
    confirmed: true,
    requestId: AVATAR_ID
  });

  assert.deepEqual(calls.map(({ url }) => new URL(url).pathname), [
    "/functions/v1/aralearn-course-api/v2/profile",
    "/functions/v1/aralearn-course-api/v2/profile",
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE_ID}/access`,
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE_ID}/access`,
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE_ID}/access/${USER_ID}`
  ]);
  assert.deepEqual(calls.map(({ method }) => method), ["GET", "PATCH", "GET", "POST", "DELETE"]);
  assert.equal(calls[3].body.handle, "pessoa");
  assert.equal(calls[3].body.canCopy, false);
  assert.equal(calls[3].body.confirmed, true);
  assert.equal(calls[4].body.confirmed, true);
  assert.throws(
    () => client.grantCourseAccess({
      courseId: COURSE_ID,
      handle: "pessoa",
      confirmed: false
    }),
    /inválida/u
  );
});

test("avatar privado é enviado diretamente, imutável e limitado a 512 KiB", async () => {
  const calls = [];
  const avatar = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });
  const downloaded = new Blob([new Uint8Array([4, 5])], { type: "image/webp" });
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, init });
    if (url.includes("/authenticated/")) return new Response(downloaded);
    return jsonResponse({});
  });

  const uploaded = await client.uploadAvatar(avatar, { objectId: AVATAR_ID });
  assert.equal(uploaded.objectKey, `${USER_ID}/${AVATAR_ID}.webp`);
  assert.match(calls[0].url, new RegExp(
    `/storage/v1/object/person-avatars/${USER_ID}/${AVATAR_ID}\\.webp$`, "u"
  ));
  assert.equal(calls[0].init.body, avatar);
  assert.equal(calls[0].init.headers.get("Content-Type"), "image/webp");
  assert.equal(calls[0].init.headers.get("x-upsert"), "false");

  const loaded = await client.loadAvatar(uploaded.objectKey);
  assert.equal(loaded.type, "image/webp");
  assert.equal(loaded.size, 2);
  await client.deleteOwnAvatar(uploaded.objectKey);
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    prefixes: [`${USER_ID}/${AVATAR_ID}.webp`]
  });

  await assert.rejects(
    () => client.uploadAvatar(new Blob([
      new Uint8Array(512 * 1024 + 1)
    ], { type: "image/png" })),
    /512 KiB/u
  );
  await assert.rejects(
    () => client.deleteOwnAvatar(`${COURSE_ID}/${AVATAR_ID}.webp`),
    /próprio avatar/u
  );
});

test("exclusão da conta delega toda a limpeza à rota autenticada do aplicativo", async () => {
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    const body = parsedBody(init);
    calls.push({ url, body, headers: init.headers });
    return jsonResponse({
      ok: true,
      requestId: null,
      data: { contract: "aralearn.account-deletion.v1", status: "deleted" }
    });
  });

  await assert.rejects(
    () => client.deleteMyAccount({ confirmation: "excluir" }),
    /confirmação/u
  );
  const result = await client.deleteMyAccount({ confirmation: "EXCLUIR MINHA CONTA" });
  assert.deepEqual(result, {
    contract: "aralearn.account-deletion.v1",
    status: "deleted"
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/functions\/v1\/aralearn-course-api\/app\/excluirMinhaConta$/u);
  assert.deepEqual(calls[0].body, { confirmation: "EXCLUIR MINHA CONTA" });
  assert.equal(calls[0].headers.get("Authorization"), "Bearer token");
});

test("exclusão classifica perda de transporte como retomável sem apagar dados locais", async () => {
  for (const transportFailure of [
    () => { throw new TypeError("fetch failed"); },
    () => jsonResponse({ message: "upstream indisponível" }, 502)
  ]) {
    let calls = 0;
    const { client } = clientWithFetch(async () => {
      calls += 1;
      return transportFailure();
    });
    await assert.rejects(
      () => client.deleteMyAccount({ confirmation: "EXCLUIR MINHA CONTA" }),
      (error) => error.status === 503 &&
        error.code === "account_deletion_in_progress" &&
        /confirmar ou concluir/u.test(error.message)
    );
    assert.equal(calls, 1, "o navegador não repete automaticamente uma exclusão ambígua");
  }
});

test("exclusão com resposta 2xx inválida preserva o replay explícito", async () => {
  const { client } = clientWithFetch(async () => jsonResponse({ ok: true, data: null }));
  await assert.rejects(
    () => client.deleteMyAccount({ confirmation: "EXCLUIR MINHA CONTA" }),
    (error) => error.code === "account_deletion_in_progress" && error.cause instanceof TypeError
  );
});

function anchoredAnnotationFixture({
  annotationId = "60000000-0000-4000-8000-000000000006",
  origin = "author",
  channel = "authoring_interface",
  contributorKind = "self",
  contributorLabel = "Você",
  rawText = "Possível erro na Unidade",
  targetId = "unit-a"
} = {}) {
  return {
    contract: "aralearn.course-anchored-annotation.v1",
    annotationId,
    annotationVersion: 1,
    courseId: COURSE_ID,
    provenance: { origin, channel },
    contributor: {
      kind: contributorKind,
      role: origin,
      ref: contributorKind === "self" ? "self" : null,
      label: contributorLabel
    },
    target: {
      kind: "study_unit",
      id: targetId,
      observedPath: [
        { kind: "course", id: COURSE_ID, label: "Curso", version: 7 },
        { kind: "study_unit", id: targetId, label: "Unidade", version: 2 }
      ],
      currentAvailable: true,
      currentPath: [
        { kind: "course", id: COURSE_ID, label: "Curso", version: 7 },
        { kind: "study_unit", id: targetId, label: "Unidade", version: 2 }
      ],
      deepLink: "https://app.invalid/#/literal-target"
    },
    observedRevision: { certainty: "known", courseRevision: 7, targetVersion: 2 },
    rawText,
    category: "possible_error",
    briefSummary: null,
    subjectClassification: {
      status: "unclassified",
      automatic: {
        method: "target_scope_unclassified",
        methodVersion: 1,
        taxonomyRevision: 7,
        subjects: []
      },
      effective: {
        method: "target_scope_unclassified",
        methodVersion: 1,
        taxonomyRevision: 7,
        subjects: []
      },
      correctedAt: null
    },
    state: "open",
    ownerResponse: null,
    timestamps: {
      capturedAt: "2026-08-17T12:00:00.000Z",
      createdAt: "2026-08-17T12:00:00.000Z",
      updatedAt: "2026-08-17T12:00:00.000Z",
      firstConsideredAt: null,
      respondedAt: null,
      resolvedAt: null,
      withdrawnAt: null
    },
    capabilities: {
      canRevise: true,
      canWithdraw: true,
      canConsider: origin === "author",
      canRespond: origin === "learner",
      canResolve: true,
      canReopen: false,
      canCorrectSubjects: true
    },
    deepLink: "https://app.invalid/#/literal-annotation"
  };
}

function anchoredAnnotationPage(query, item) {
  return {
    contract: "aralearn.course-anchored-annotation-page.v1",
    courseId: COURSE_ID,
    courseRevision: 7,
    annotationSetVersion: 4,
    query,
    summary: {
      matchingTotal: 1,
      byOrigin: { [item.provenance.origin]: 1 },
      byChannel: { [item.provenance.channel]: 1 },
      byState: { open: 1 },
      unclassifiedTotal: 1
    },
    items: [item],
    hasMore: false,
    nextCursor: null
  };
}

test("observações owner e Study usam contratos ligados e não aceitam spoof de canal", async () => {
  const ownerQuery = {
    mode: "inbox",
    origins: ["author"],
    channels: ["authoring_interface"],
    states: ["open"],
    categories: [],
    includeUncategorized: true,
    subjectIds: [],
    hierarchy: null,
    annotationId: null
  };
  const studyQuery = {
    mode: "target",
    origins: [],
    channels: [],
    states: [],
    categories: [],
    includeUncategorized: true,
    subjectIds: [],
    hierarchy: {
      target: { kind: "study_unit", id: "unit-a" },
      includeDescendants: false
    },
    annotationId: null
  };
  const ownerItem = anchoredAnnotationFixture();
  const studyItem = anchoredAnnotationFixture({
    origin: "learner",
    channel: "study_interface"
  });
  const calls = [];
  const { client } = clientWithFetch(async (url, init) => {
    const body = parsedBody(init);
    calls.push({ url, body });
    if (new URL(url).pathname.endsWith("/anchored-annotations")) {
      return jsonResponse({ ok: true, data: anchoredAnnotationPage(
        Object.fromEntries(Object.entries(ownerQuery).reverse()),
        ownerItem
      ) });
    }
    if (new URL(url).pathname.endsWith("/anchored-annotations/changes")) {
      return jsonResponse({ ok: true, data: {
        contract: "aralearn.course-anchored-annotation-change.v1",
        courseId: COURSE_ID,
        courseRevision: 8,
        annotationSetVersion: 5,
        requestId: "request-annotation-owner-1",
        idempotent: false,
        changed: true,
        annotation: { ...ownerItem, annotationVersion: 2, rawText: "Texto revisto" }
      } });
    }
    if (url.endsWith("/rpc/get_my_course_anchored_annotations_v1")) {
      return jsonResponse(anchoredAnnotationPage(studyQuery, studyItem));
    }
    if (url.endsWith("/rpc/execute_my_course_anchored_annotation_command_v1")) {
      return jsonResponse({
        contract: "aralearn.course-anchored-annotation-change.v1",
        courseId: COURSE_ID,
        courseRevision: 7,
        annotationSetVersion: 5,
        requestId: "request-annotation-study-1",
        idempotent: false,
        changed: true,
        annotation: studyItem
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  assert.deepEqual(await client.loadCourseAnchoredAnnotations(COURSE_ID, {
    expectedCourseRevision: 7,
    annotationSetVersion: null,
    query: ownerQuery,
    cursor: null,
    limit: 12
  }), anchoredAnnotationPage(ownerQuery, ownerItem));
  assert.equal(calls[0].body, null);
  const observationQuery = new URL(calls[0].url).searchParams;
  assert.equal(observationQuery.has("annotationSetVersion"), false);
  assert.equal(observationQuery.get("mode"), "inbox");

  const revised = await client.mutateCourseAnchoredAnnotations({
    requestId: "request-annotation-owner-1",
    courseId: COURSE_ID,
    expectedCourseRevision: null,
    command: {
      type: "revise_anchored_annotation",
      annotationId: ownerItem.annotationId,
      expectedAnnotationVersion: 1,
      rawText: "Texto revisto",
      category: "possible_error",
      briefSummary: null
    }
  });
  assert.equal(revised.courseRevision, 8);
  assert.equal(calls[1].body.expectedCourseRevision, null);
  assert.equal(calls[1].body.command.rawText, "Texto revisto");

  assert.deepEqual(await client.getMyCourseAnchoredAnnotations(COURSE_ID, {
    expectedCourseRevision: 7,
    annotationSetVersion: null,
    query: studyQuery,
    cursor: null,
    limit: 12
  }), anchoredAnnotationPage(studyQuery, studyItem));
  assert.deepEqual(calls[2].body, {
    p_course_id: COURSE_ID,
    p_expected_course_revision: 7,
    p_annotation_set_version: null,
    p_target_kind: "study_unit",
    p_target_id: "unit-a",
    p_cursor: null,
    p_limit: 12
  });

  await client.executeMyCourseAnchoredAnnotationCommand({
    requestId: "request-annotation-study-1",
    courseId: COURSE_ID,
    expectedCourseRevision: 7,
    command: {
      type: "create_anchored_annotation",
      annotationId: studyItem.annotationId,
      target: { kind: "study_unit", id: "unit-a" },
      rawText: "Possível erro na Unidade",
      category: "possible_error",
      capturedAt: null,
      briefSummary: null
    }
  });
  assert.equal(Object.hasOwn(calls[3].body, "origin"), false);
  assert.equal(Object.hasOwn(calls[3].body, "channel"), false);
  assert.equal(calls[3].body.p_expected_course_revision, 7);
  await assert.rejects(
    () => client.executeMyCourseAnchoredAnnotationCommand({
      requestId: "request-annotation-study-2",
      courseId: COURSE_ID,
      expectedCourseRevision: 7,
      command: {
        type: "create_anchored_annotation",
        annotationId: studyItem.annotationId,
        target: { kind: "study_unit", id: "unit-a" },
        rawText: "Texto",
        category: null,
        capturedAt: null,
        briefSummary: null
      },
      channel: "authoring_chat"
    }),
    /Alteração de observação inválid/u
  );
});


test("cliente owner lê Analytics pela rota quantitativa", async () => {
  const calls = [];
  const query = {
    scope: { kind: "didactic_microsequence", ref: "micro-dns" }
  };
  const page = analyticsSnapshot({
    kind: "didactic_microsequence",
    ref: "micro-dns",
    label: "DNS"
  });
  const { client } = clientWithFetch(async (url, init) => {
    calls.push({ url, body: parsedBody(init) });
    return jsonResponse({ ok: true, data: page });
  });

  const result = await client.loadCourseAuthoringAnalytics(COURSE_ID, {
    expectedCourseRevision: 7,
    query
  });
  const { practiceDistribution } = result.design;
  assert.deepEqual(result, normalizeCourseAuthoringAnalyticsPage(page));
  assert.equal(practiceDistribution.studyUnitCount, 0);
  assert.deepEqual(practiceDistribution.practicePositions, []);
  assert.match(calls[0].url, new RegExp(
    `/v1/courses/${COURSE_ID}/research\\?`, "u"
  ));
  assert.equal(calls[0].body, null);
  assert.deepEqual(Object.fromEntries(new URL(calls[0].url).searchParams), {
    expectedRevision: "7",
    scopeKind: "didactic_microsequence",
    scopeRef: "micro-dns"
  });
});

test("cliente comparação liga JSON normalizado a dois cursos, revisões e escopos sem identidade de ator", async () => {
  const calls = []; const left = analyticsSnapshot(); const right = analyticsSnapshot(); right.course.id = USER_ID;
  const request = { left: { courseId: COURSE_ID, expectedRevision: 7, scope: { kind: "course", ref: null } }, right: { courseId: USER_ID, expectedRevision: 7, scope: { kind: "course", ref: null } } };
  const response = buildCourseAuthoringComparison({ left, right });
  const { client } = clientWithFetch(async (url, init) => { calls.push({ url, method: init.method, body: parsedBody(init), headers: init.headers }); return jsonResponse({ ok: true, data: response }); });
  assert.deepEqual(await client.loadCourseAuthoringComparison(request), response);
  assert.match(calls[0].url, /\/v1\/authoring-comparison$/u); assert.equal(calls[0].method, "POST"); assert.deepEqual(calls[0].body, request);
  assert.equal(new Headers(calls[0].headers).has("Idempotency-Key"), false);
  await assert.rejects(client.loadCourseAuthoringComparison({ ...request, actorId: USER_ID }));
  assert.equal(calls.length, 1);
  response.right.scope = { kind: "study_unit", ref: "unit-a", label: "Unidade" };
  await assert.rejects(client.loadCourseAuthoringComparison(request), /outro curso, edição ou escopo/u);
});

test("cliente exportação envia seleção CAS na query e recusa artefato de outra revisão", async () => {
  const calls = []; const analytics = analyticsSnapshot();
  const data = assembleCourseAuthoringExport({ analytics, document: { contract: "aralearn.course.v1", courses: [{ id: COURSE_ID, title: "Curso", goal: "Objetivo integral", modules: [] }] } });
  const { client } = clientWithFetch(async (url, init) => { calls.push({ url, method: init.method, body: parsedBody(init) }); return jsonResponse({ ok: true, data }); });
  const selection = { courseId: COURSE_ID, expectedRevision: 7, scope: { kind: "course", ref: null } };
  assert.deepEqual(await client.exportCourseAuthoring(selection), data);
  assert.match(calls[0].url, new RegExp(`/v1/courses/${COURSE_ID}/authoring-export\\?`, "u"));
  assert.equal(calls[0].method, "GET"); assert.equal(calls[0].body, null);
  assert.deepEqual(Object.fromEntries(new URL(calls[0].url).searchParams), { expectedRevision: "7", scopeKind: "course" });
  data.course.revision = 8;
  await assert.rejects(client.exportCourseAuthoring(selection), /outro curso, edição ou escopo/u);
});

test("cliente comparação e exportação preservam negação de acesso, sem baixar resultado", async () => {
  const { client } = clientWithFetch(async () => jsonResponse({ ok: false, error: { code: "course_not_found", message: "Curso indisponível." } }, 404));
  const selection = { courseId: COURSE_ID, expectedRevision: 7, scope: { kind: "course", ref: null } };
  await assert.rejects(client.exportCourseAuthoring(selection), (error) => error.status === 404);
  await assert.rejects(client.loadCourseAuthoringComparison({ left: selection, right: { ...selection, courseId: USER_ID } }), (error) => error.status === 404);
});

test("retry após resposta perdida aceita receipt idempotente na revisão corrente", async () => {
  const calls = [];
  let attempt = 0;
  let targetId = "unit-a";
  let courseRevision = 9;
  const { client } = clientWithFetch(async (_url, init) => {
    const body = parsedBody(init);
    calls.push(body);
    attempt += 1;
    if (attempt === 1) throw new TypeError("Failed to fetch");
    return jsonResponse({ ok: true, data: {
      contract: "aralearn.course-anchored-annotation-change.v1",
      courseId: COURSE_ID,
      courseRevision,
      annotationSetVersion: 6,
      requestId: body.requestId,
      idempotent: true,
      changed: false,
      annotation: anchoredAnnotationFixture({
        rawText: "Possível erro na Unidade",
        targetId
      })
    } });
  });
  const mutation = {
    requestId: "request-annotation-replay-1",
    courseId: COURSE_ID,
    expectedCourseRevision: 7,
    command: {
      type: "create_anchored_annotation",
      annotationId: "60000000-0000-4000-8000-000000000006",
      target: { kind: "study_unit", id: "unit-a" },
      rawText: "Possível erro na Unidade",
      category: "possible_error",
      capturedAt: null,
      briefSummary: null
    }
  };

  await assert.rejects(
    () => client.mutateCourseAnchoredAnnotations(mutation),
    /Failed to fetch/u
  );
  const replay = await client.mutateCourseAnchoredAnnotations(mutation);
  assert.equal(replay.idempotent, true);
  assert.equal(replay.courseRevision, 9);
  assert.deepEqual(calls[0], calls[1]);

  targetId = "unit-b";
  await assert.rejects(
    () => client.mutateCourseAnchoredAnnotations({
      ...mutation,
      requestId: "request-annotation-replay-2"
    }),
    /não corresponde ao comando/u
  );

  targetId = "unit-a";
  courseRevision = 6;
  await assert.rejects(
    () => client.mutateCourseAnchoredAnnotations({
      ...mutation,
      requestId: "request-annotation-replay-3"
    }),
    /não corresponde ao comando/u
  );
});
