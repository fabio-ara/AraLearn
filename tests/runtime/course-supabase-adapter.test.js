import { createEmptyCourseSourceBibliographicMetadata } from "../../src/domain/courseSources.js";
import { courseAuthoringBasisFixture } from "../helpers/courseAuthoringAnalyticsFixture.js";
import { COURSE_COMPONENT_CATALOG } from "../../src/domain/courseDesignParameters.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { COURSE_DESIGN_PARAMETER_DEFINITIONS, COURSE_DESIGN_PARAMETER_CATALOG_VERSION } from
  "../../src/domain/courseDesignParameters.js";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const COURSE_ID = "20000000-0000-4000-8000-000000000002";
const OTHER_COURSE_ID = "20000000-0000-4000-8000-000000000009";
const PLAN_ID = "30000000-0000-4000-8000-000000000003";
const CURRICULUM_SCOPE_ID = "30000000-0000-4000-8000-000000000033";
const PART_ID = "40000000-0000-4000-8000-000000000004";
const STEP_ID = "60000000-0000-4000-8000-000000000006";
const AUDIT_RUN_ID = "11111111-1111-5111-8111-111111111111";
const MCP_RESOURCE =
  "https://project.example/functions/v1/aralearn-authoring-mcp";
const MCP_CLIENT_ID = "90000000-0000-4000-8000-000000000009";

test("repertório focal usa a revisão corrente, preserva o payload e rejeita identidade ou estrutura divergente", async () => {
  const payload = { contract: "aralearn.course-instructional-repertoire.v1", courseId: COURSE_ID,
    courseRevision: 7, plan: { id: PLAN_ID, version: 3, title: "Redes", parts: [],
      curriculum: { modules: [] }, instructionalAnalysisUnits: [], evidenceRequirements: [], curriculumScopeItems: [] } };
  const calls = [];
  let response = structuredClone(payload);
  const value = adapter(async (url, init) => {
    assert.ok(url.endsWith("/get_owned_course_instructional_repertoire_for_actor_v1"));
    calls.push(JSON.parse(init.body));
    return json(response);
  });
  const args = { principal: { actorId: USER_ID }, courseId: COURSE_ID, expectedRevision: 7 };
  const result = await value.getCourseInstructionalRepertoire(args);
  assert.deepEqual(result.plan, payload.plan);
  assert.deepEqual(calls[0], { p_actor_id: USER_ID, p_course_id: COURSE_ID, p_expected_revision: 7 });
  assert.equal(Object.hasOwn(result, "mapApprovalReference"), false);
  for (const patch of [{ courseId: OTHER_COURSE_ID }, { contract: "wrong" }, { plan: { ...payload.plan, evidenceRequirements: null } }]) {
    response = { ...payload, ...patch };
    await assert.rejects(value.getCourseInstructionalRepertoire(args), error => error.code === "course_service_unavailable");
  }
  response = { ...payload, courseRevision: 8 };
  await assert.rejects(value.getCourseInstructionalRepertoire(args), error => error.code === "course_revision_conflict");
  const before = calls.length;
  await assert.rejects(value.getCourseInstructionalRepertoire({ ...args, expectedRevision: null }),
    error => error.code === "course_service_unavailable");
  assert.equal(calls.length, before);
});

test("comparação lê apenas o alvo autorizado e valida as identidades da resposta", async () => {
  const calls = [];
  const comparison = { contract: "aralearn.course-observation-comparison.v1", courseId: COURSE_ID, courseRevision: 7,
    annotationId: PART_ID, annotationVersion: 3, targetSetVersion: 2, target: { kind: "study_unit", id: "unit-a" },
    basis: null, current: { hash: "a".repeat(64), content: { id: "unit-a", title: "Vigente" }, sourceLinks: [], sources: [] } };
  const value = adapter(async (url, init) => {
    assert.ok(url.endsWith("/get_course_observation_comparison_for_actor_v1"));
    calls.push(JSON.parse(init.body)); return json(comparison);
  });
  const args = { principal: { actorId: USER_ID }, courseId: COURSE_ID, annotationId: PART_ID,
    targetKind: "study_unit", targetId: "unit-a", expectedAnnotationVersion: 3, expectedTargetSetVersion: 2 };
  assert.deepEqual(await value.getCourseObservationComparison(args), comparison);
  assert.deepEqual(calls[0], { p_actor_id: USER_ID, p_course_id: COURSE_ID, p_annotation_id: PART_ID,
    p_target_kind: "study_unit", p_target_id: "unit-a", p_expected_annotation_version: 3, p_expected_target_set_version: 2 });
  comparison.target.id = "other";
  await assert.rejects(value.getCourseObservationComparison(args), error => error.code === "course_service_unavailable");
});

test("plano condicional reutiliza somente no mesmo adapter/escopo e sempre consulta ACL e fingerprint atuais", async () => {
  const courseId = "51000000-0000-4000-8000-000000000001";
  const otherActor = "10000000-0000-4000-8000-000000000002";
  const firstFingerprint = "b".repeat(64);
  const calls = [];
  let revision = 7;
  let fingerprint = firstFingerprint;
  let revoked = false;
  const fetchImpl = async (url, init) => {
    const args = JSON.parse(init.body);
    calls.push({ args, requestBytes: new TextEncoder().encode(init.body).byteLength });
    if (revoked) return json({ code: "42501", message: "revoked" }, 403);
    if (args.p_if_none_match === fingerprint) {
      const payload = { contract: "aralearn.course-review-plan.snapshot.v1", courseId,
        courseRevision: revision, planVersion: 1, fingerprint, notModified: true };
      calls.at(-1).responseBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
      return json(payload);
    }
    const representation = reviewPlanRepresentation(courseId, { revision,
      title: revision === 7 ? "Plano focado" : "Plano novo",
      padding: revision === 7 ? "x".repeat(50_000) : "" });
    const payload = reviewSnapshot(courseId, representation, fingerprint);
    calls.at(-1).responseBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    return json(payload);
  };
  const value = adapter(fetchImpl);
  const request = { principal: { actorId: USER_ID }, courseId, expectedRevision: 7, explanationIds: [] };
  const first = await value.getCourseReviewPlan(request);
  assert.equal(first.plan.title, "Plano focado");
  assert.equal(calls.length, 1, "cold consulta a RPC uma vez");
  assert.equal(calls[0].args.p_if_none_match, null, "sem representação em memória, cold pede o plano completo");
  first.plan.title = "mutação local não pode contaminar o cache";
  const second = await value.getCourseReviewPlan(request);
  assert.equal(second.plan.title, "Plano focado", "cache guarda representação isolada de mutações do consumidor");
  assert.equal(calls.length, 2, "warm ainda consulta a RPC para ACL e fingerprint atuais");
  assert.equal(calls[1].args.p_if_none_match, firstFingerprint,
    "o mesmo adapter envia fingerprint em memória após a primeira resposta");
  assert.ok(calls[0].requestBytes > 0 && calls[1].requestBytes > calls[0].requestBytes,
    "warm acrescenta fingerprint ao pedido, sem evitar a chamada RPC");
  assert.ok(calls[0].responseBytes > 0 && calls[1].responseBytes > 0,
    "cold e warm medem bytes das respostas RPC observadas no teste");
  assert.ok(calls[1].responseBytes < calls[0].responseBytes / 10,
    "a resposta warm contém o envelope compacto, sem transferir o plano novamente");

  revision = 8;
  fingerprint = "c".repeat(64);
  const changed = await value.getCourseReviewPlan({ ...request, expectedRevision: 8 });
  assert.equal(calls[2].args.p_if_none_match, firstFingerprint, "a RPC valida o fingerprint antigo em toda continuação");
  assert.equal(changed.plan.title, "Plano novo");
  assert.equal(changed.courseRevision, 8);

  revoked = true;
  await assert.rejects(() => adapter(fetchImpl).getCourseReviewPlan({
    ...request
  }), error => error.status === 403 && error.code === "not_authorized");
  assert.equal(calls.length, 4, "revogação não é ocultada por resposta condicional/cache local");
  revoked = false;
  const isolated = await value.getCourseReviewPlan({ ...request, expectedRevision: 8, principal: { actorId: otherActor } });
  assert.equal(isolated.plan.title, "Plano novo");
  assert.equal(calls.at(-1).args.p_if_none_match, null, "ator diferente não recebe representação do cache alheio");
  await adapter(fetchImpl).getCourseReviewPlan({ ...request, expectedRevision: 8 });
  assert.equal(calls.at(-1).args.p_if_none_match, null, "adapter recém-criado começa cold");
  await value.getCourseReviewPlan({ ...request, expectedRevision: 8, explanationIds: ["ms-b", "ms-a"] });
  assert.equal(calls.at(-1).args.p_if_none_match, null, "escopo diferente começa cold");
  await value.getCourseReviewPlan({ ...request, expectedRevision: 8, explanationIds: ["ms-a", "ms-b", "ms-a"] });
  assert.notEqual(calls.at(-1).args.p_if_none_match, null, "IDs ordenados/deduplicados compartilham a mesma chave");
});

test("expiração do cache provoca leitura completa e não substitui o fingerprint fresco", async t => {
  const courseId = "52500000-0000-4000-8000-000000000001";
  const fingerprint = "e".repeat(64);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const requests = [];
  const value = adapter(async (_url, init) => {
    const args = JSON.parse(init.body);
    requests.push(args.p_if_none_match);
    return json(reviewSnapshot(courseId,
      reviewPlanRepresentation(courseId), fingerprint));
  });
  const input = { principal: { actorId: USER_ID }, courseId, expectedRevision: 7, explanationIds: [] };
  await value.getCourseReviewPlan(input);
  now += 15 * 60_000 + 1;
  await value.getCourseReviewPlan(input);
  assert.deepEqual(requests, [null, null], "cache expirado é apenas uma perda de desempenho; caminho cold continua correto");
});

test("cache condicional falha fechado sem representação e respeita o orçamento por bytes", async () => {
  const missingCacheCourse = "52000000-0000-4000-8000-000000000001";
  const missing = adapter(async () => json({ contract: "aralearn.course-review-plan.snapshot.v1",
    courseId: missingCacheCourse, courseRevision: 7, planVersion: 1,
    fingerprint: "d".repeat(64), notModified: true }));
  await assert.rejects(() => missing.getCourseReviewPlan({
    principal: { actorId: USER_ID }, courseId: missingCacheCourse, expectedRevision: 7, explanationIds: []
  }), error => error.status === 503 && error.code === "course_service_unavailable");

  const fingerprints = new Map();
  const requests = [];
  const large = adapter(async (_url, init) => {
    const args = JSON.parse(init.body);
    const currentCourse = args.p_course_id;
    const currentFingerprint = fingerprints.get(currentCourse) ||
      createHash("sha256").update(currentCourse).digest("hex");
    requests.push({ courseId: currentCourse, ifNoneMatch: args.p_if_none_match });
    if (args.p_if_none_match === currentFingerprint) {
      return json({ contract: "aralearn.course-review-plan.snapshot.v1", courseId: currentCourse,
        courseRevision: 7, planVersion: 1, fingerprint: currentFingerprint, notModified: true });
    }
    fingerprints.set(currentCourse, currentFingerprint);
    const representation = reviewPlanRepresentation(currentCourse, { padding: "x".repeat(1_000_000) });
    return json(reviewSnapshot(currentCourse, representation, currentFingerprint));
  });
  const ids = Array.from({ length: 9 }, (_unused, index) =>
    `53000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
  for (const courseId of ids) {
    await large.getCourseReviewPlan({ principal: { actorId: USER_ID }, courseId, expectedRevision: 7, explanationIds: [] });
  }
  await large.getCourseReviewPlan({ principal: { actorId: USER_ID }, courseId: ids[0], expectedRevision: 7, explanationIds: [] });
  assert.equal(requests.at(-1).ifNoneMatch, null,
    "o slot por adapter conserva apenas a identidade mais recente e não permite warm sem cache compatível");
});

function analyticsSnapshot() {
  const scope = { kind: "course", ref: null, label: "Curso" };
  return {
    contract: "aralearn.course-authoring-analytics.v4",
    basis: courseAuthoringBasisFixture(),
    course: { id: COURSE_ID, revision: 7, title: "Curso" },
    scope: { selected: scope, options: [scope] },
    design: {
      studyUnitCount: 0,
      parameters: COURSE_DESIGN_PARAMETER_DEFINITIONS.map((definition) => ({
      parameterId: definition.id, label: definition.label,
      valueKind: definition.valueSchema.type === "set" ? "string_list" : definition.valueSchema.type,
      definition: structuredClone(definition), effectiveValues: []
    })),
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
    deepLink: null
  };
}
const MCP_PAIRWISE_SUBJECT = "91000000-0000-5000-8000-000000000009";
const MCP_PAIRWISE_SESSION_ID = "92000000-0000-5000-8000-000000000009";
const MCP_SOURCE_SESSION_ID = "93000000-0000-4000-8000-000000000009";

function jwt(payload) {
  return [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify(payload)).toString("base64url"),
    "assinatura-de-teste"
  ].join(".");
}

const APPLICATION_TOKEN = jwt({
  session_id: MCP_SOURCE_SESSION_ID,
  aud: "authenticated",
  exp: 2_000_000_000,
  iat: 1_700_000_000,
  iss: "https://project.example/auth/v1",
  role: "authenticated",
  sub: USER_ID
});
const MCP_TOKEN = jwt({
  aud: MCP_RESOURCE,
  client_id: MCP_CLIENT_ID,
  exp: 2_000_000_000,
  iat: 1_700_000_000,
  iss: "https://project.example/auth/v1",
  role: "authenticated",
  sub: USER_ID
});

function protectedMcpClaims(overrides = {}) {
  const now = Math.floor(Date.now() / 1_000);
  return {
    aal: "aal1",
    aralearn_session_id: MCP_SOURCE_SESSION_ID,
    aud: MCP_RESOURCE,
    client_id: MCP_CLIENT_ID,
    email: "",
    exp: now + 3_600,
    iat: now - 30,
    is_anonymous: false,
    iss: "https://project.example/auth/v1",
    phone: "",
    role: "authenticated",
    scope: "offline_access",
    session_id: MCP_PAIRWISE_SESSION_ID,
    sub: MCP_PAIRWISE_SUBJECT,
    ...overrides
  };
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function syntheticPdf(label = "fixture") {
  return new TextEncoder().encode(
    `%PDF-1.7\n% ${label}\n1 0 obj\n<< /Type /Catalog >>\nendobj\n` +
      "startxref\n42\n%%EOF\n"
  );
}

function pdfSourceDocument(overrides = {}) {
  return {
    kind: "document",
    defaultRoles: ["technical_conceptual"], citationMode: "manual", bibliographic: createEmptyCourseSourceBibliographicMetadata(),
    title: "Documento autorizado",
    authors: [],
    publicationDate: null,
    identifier: null,
    language: null,
    citationText: null,
    url: null,
    editionOrVersion: null,
    origin: "author_provided",
    availability: "private",
    verificationStatus: "author_verified",
    studyVisibility: "hidden",
    ...overrides
  };
}

const ANNOTATION_ID = "80000000-0000-4000-8000-000000000008";

function anchoredAnnotation({
  channel = "authoring_interface",
  targetKind = "study_unit",
  targetId = "unit-a",
  contributorKind = "protected_person"
} = {}) {
  const path = [
    { kind: "course", id: COURSE_ID, label: "Curso", version: 7 },
    { kind: targetKind, id: targetId,
      label: targetKind === "source" ? "Fonte" : "Unidade", version: 2 }
  ];
  return {
    contract: "aralearn.course-anchored-annotation.v1",
    annotationId: ANNOTATION_ID,
    annotationVersion: 1,
    courseId: COURSE_ID,
    provenance: { origin: "author", channel },
    contributor: {
      kind: contributorKind,
      role: "author",
      ref: contributorKind === "self" ? "self" : "person-0123456789abcdef",
      label: contributorKind === "self" ? "Você" : "Pessoa autora"
    },
    target: {
      kind: targetKind,
      id: targetId,
      observedPath: path,
      currentAvailable: true,
      currentPath: path,
      deepLink: "https://sql.example/alvo-literal"
    },
    observedRevision: { certainty: "known", courseRevision: 7, targetVersion: 2 },
    rawText: "Possível erro nesta Unidade.",
    category: "possible_error",
    briefSummary: "Possível erro na Unidade",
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
      capturedAt: null,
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
      canConsider: true,
      canRespond: false,
      canResolve: true,
      canReopen: false,
      canCorrectSubjects: true
    },
    deepLink: "https://sql.example/observacao-literal"
  };
}

function anchoredQuery({ mode = "inbox", targetKind = "study_unit", targetId = null,
  includeDescendants = false } = {}) {
  return {
    mode,
    origins: [],
    channels: [],
    states: ["open"],
    categories: [],
    includeUncategorized: true,
    subjectIds: [],
    hierarchy: targetId === null ? null : {
      target: { kind: targetKind, id: targetId },
      includeDescendants
    },
    annotationId: null
  };
}

function anchoredPage(query, item = anchoredAnnotation()) {
  return {
    contract: "aralearn.course-anchored-annotation-page.v1",
    courseId: COURSE_ID,
    courseRevision: 7,
    annotationSetVersion: 4,
    query,
    summary: {
      matchingTotal: 1,
      byOrigin: { author: 1 },
      byChannel: { [item.provenance.channel]: 1 },
      byState: { open: 1 },
      unclassifiedTotal: 1
    },
    items: [item],
    hasMore: false,
    nextCursor: null
  };
}

function anchoredChange(item, {
  requestId = "request-annotation-adapter-1",
  courseRevision = 7,
  idempotent = false
} = {}) {
  return {
    contract: "aralearn.course-anchored-annotation-change.v1",
    courseId: COURSE_ID,
    courseRevision,
    annotationSetVersion: 5,
    requestId,
    idempotent,
    changed: !idempotent,
    annotation: item
  };
}

function adapter(fetchImpl, options = {}) {
  return new CourseSupabaseAdapter({
    supabaseUrl: "https://project.example",
    serverApiKey: "sb_secret_test",
    publishableKey: "sb_publishable_test",
    publicAppUrl: "https://app.example/AraLearn/",
    fetchImpl,
    attempts: 1,
    ...options
  });
}

function reviewPlanRepresentation(courseId, { revision = 7, planVersion = 1, title = "Plano focado", padding = "" } = {}) {
  return {
    contract: "aralearn.course-review-plan.v1",
    courseId,
    courseRevision: revision,
    payloadEncoding: "curriculum-backed-review-lean-v1",
    padding,
    plan: { id: PLAN_ID, version: planVersion, title, objective: "Objetivo",
      audience: "Turma", curriculumMapStatus: "absent", declaredPrerequisites: [],
      curriculum: { modules: [] }, curriculumScopeItems: [], parts: [], updatedAt: "2026-10-19T00:00:00Z" }
  };
}

function reviewSnapshot(courseId, representation, fingerprint) {
  return { contract: "aralearn.course-review-plan.snapshot.v1", courseId,
    courseRevision: representation.courseRevision, planVersion: representation.plan.version,
    fingerprint, notModified: false, representation };
}

test("RPCs de Curso preservam falha de domínio e indisponibilidade", async () => {
  const value = adapter(async () => json({
    code: "22023",
    message: "O comando não corresponde ao contrato corrente."
  }, 422));
  await assert.rejects(
    () => value.rpc("course_command_fixture", {}),
    (error) => error.status === 422 && error.code === "invalid_course_command"
  );

  const unavailable = adapter(async () => json({
    code: "XX000",
    message: "Falha interna."
  }, 500));
  await assert.rejects(
    () => unavailable.rpc("course_command_fixture", {}),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );

  const unreachable = adapter(async () => {
    throw new TypeError("network down");
  });
  await assert.rejects(
    () => unreachable.rpc("course_command_fixture", {}),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
});


test("configuração de serviço recusa schemes executáveis nos deep links", () => {
  assert.throws(() => adapter(async () => json({}), {
    publicAppUrl: "javascript:alert(1)"
  }), /URL pública do AraLearn inválida/u);
  assert.throws(() => adapter(async () => json({}), {
    supabaseUrl: "data:text/plain,segredo"
  }), /SUPABASE_URL inválida/u);
  assert.doesNotThrow(() => adapter(async () => json({}), {
    supabaseUrl: "http://127.0.0.1:54321",
    publicAppUrl: "http://127.0.0.1:4173/AraLearn/"
  }));
});

test("Analytics usa o RPC v4 com inventário e acrescenta distribuições e deep link", async () => {
  const calls = [];
  const query = {
    scope: { kind: "course", ref: null }
  };
  const value = adapter(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return json(analyticsSnapshot());
  });
  const page = await value.getCourseAuthoringAnalytics({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    expectedCourseRevision: 7,
    query
  });

  assert.match(calls[0].url, /get_owned_course_authoring_analytics_for_actor_v4$/u);
  assert.deepEqual(calls[0].body, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_expected_course_revision: 7,
    p_query: query
  });
  assert.equal(page.contract, "aralearn.course-authoring-analytics.v4");
  assert.equal(page.design.studyUnitCount, 0);
  assert.equal(Object.hasOwn(page, "facts"), false);
  assert.equal(page.deepLink,
    `https://app.example/AraLearn/#/estudo/${COURSE_ID}` +
      "?revisao=7");
});








test("observações owner preservam projeção protegida, links literais e parâmetros ligados", async () => {
  const query = anchoredQuery({ mode: "target", targetId: "unit-a" });
  const item = anchoredAnnotation();
  let request = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /get_owned_course_anchored_annotations_for_actor_v1$/u);
    request = JSON.parse(init.body);
    return json(anchoredPage(
      Object.fromEntries(Object.entries(query).reverse()),
      item
    ));
  });

  const result = await value.getCourseAnchoredAnnotations({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 7,
    annotationSetVersion: null,
    query,
    cursor: null,
    limit: 12
  });

  assert.deepEqual(request, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_expected_course_revision: 7,
    p_annotation_set_version: null,
    p_mode: "target",
    p_origins: [],
    p_channels: [],
    p_states: ["open"],
    p_categories: [],
    p_include_uncategorized: true,
    p_subject_ids: [],
    p_target_kind: "study_unit",
    p_target_id: "unit-a",
    p_include_descendants: false,
    p_annotation_id: null,
    p_cursor: null,
    p_limit: 12
  });
  assert.equal(result.items[0].contributor.kind, "protected_person");
  assert.equal(result.items[0].contributor.ref, "person-0123456789abcdef");
  assert.equal(result.items[0].target.deepLink, "https://sql.example/alvo-literal");
  assert.equal(result.items[0].deepLink, "https://sql.example/observacao-literal");
});

test("Adapter consulta Fonte e envia a proveniência declarada da reformulação", async () => {
  const calls = [];
  const query = anchoredQuery({
    mode: "target",
    targetKind: "source",
    targetId: "source-a",
    includeDescendants: true
  });
  const consideredSourceLinks = [{
    sourceId: "source-a",
    linkId: "source-a", roles: [], occurrences: [],
    relation: "supported_by",
    anchors: [{ anchorId: "anchor-a" }]
  }];
  const responseItem = anchoredAnnotation({
    targetKind: "source",
    targetId: "source-a",
    contributorKind: "self"
  });
  responseItem.annotationVersion = 2;
  responseItem.ownerResponse = {
    text: "Interpretação reformulada.",
    kind: "reformulation",
    consideredSourceLinks,
    updatedAt: "2026-08-20T12:00:00.000Z"
  };
  responseItem.timestamps.respondedAt = "2026-08-20T12:00:00.000Z";
  const value = adapter(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (/get_owned_course_anchored_annotations_for_actor_v1$/u.test(url)) {
      return json(anchoredPage(query, anchoredAnnotation({
        targetKind: "source",
        targetId: "source-a"
      })));
    }
    return json(anchoredChange(responseItem, {
      requestId: "request-source-reformulation-1"
    }));
  });

  await value.getCourseAnchoredAnnotations({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 7,
    annotationSetVersion: null,
    query,
    cursor: null,
    limit: 24
  });
  assert.equal(calls[0].body.p_target_kind, "source");
  assert.equal(calls[0].body.p_target_id, "source-a");
  assert.equal(calls[0].body.p_include_descendants, true);

  const command = {
    type: "respond_to_anchored_annotation",
    annotationId: ANNOTATION_ID,
    expectedAnnotationVersion: 1,
    ownerResponse: "Interpretação reformulada.",
    responseKind: "reformulation",
    consideredSourceLinks
  };
  const result = await value.executeCourseAnchoredAnnotationCommand({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-source-reformulation-1",
    expectedCourseRevision: null,
    command
  });
  assert.deepEqual(calls[1].body.p_command, command);
  assert.deepEqual(result.annotation.ownerResponse.consideredSourceLinks,
    consideredSourceLinks);
});

test("observações owner limitam cada resposta a 262144 bytes", async () => {
  const value = adapter(async () => new Response("{}", {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Length": "262145"
    }
  }));
  await assert.rejects(
    () => value.getCourseAnchoredAnnotations({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      expectedCourseRevision: 7,
      annotationSetVersion: null,
      query: anchoredQuery(),
      cursor: null,
      limit: 12
    }),
    (error) => error.status === 413 &&
      error.code === "course_anchored_annotations_response_too_large"
  );
  await assert.rejects(
    () => value.executeCourseAnchoredAnnotationCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId: "request-annotation-large-1",
      expectedCourseRevision: 7,
      command: {
        type: "create_anchored_annotation",
        annotationId: ANNOTATION_ID,
        target: { kind: "study_unit", id: "unit-a" },
        rawText: "Texto",
        category: null,
        capturedAt: null,
        briefSummary: null
      }
    }),
    (error) => error.status === 413 &&
      error.code === "course_anchored_annotations_response_too_large"
  );
});

test("observação ou alvo ausente não apagam o sinal distinto de acesso revogado", async () => {
  for (const code of [
    "course_anchored_annotation_not_found",
    "course_anchored_annotation_target_not_found",
    "PT404"
  ]) {
    const value = adapter(async () => json({ code, message: "ausente" }, 400));
    await assert.rejects(
      () => value.getCourseAnchoredAnnotations({
        principal: { actorId: USER_ID, authenticationKind: "application" },
        courseId: COURSE_ID,
        expectedCourseRevision: 7,
        annotationSetVersion: null,
        query: anchoredQuery(),
        cursor: null,
        limit: 12
      }),
      (error) => error.status === 404 && error.code === code
    );
  }
});

test("canal autoral deriva somente da principal e criação liga alvo confirmado", async () => {
  for (const [authenticationKind, expectedChannel, suffix] of [
    ["application", "authoring_interface", "app"],
    ["oauth", "authoring_chat", "chat"]
  ]) {
    let request = null;
    const requestId = `request-annotation-${suffix}-1`;
    const value = adapter(async (url, init) => {
      assert.match(url, /execute_course_anchored_annotation_command_for_actor_v1$/u);
      request = JSON.parse(init.body);
      return json(anchoredChange(anchoredAnnotation({
        channel: expectedChannel,
        contributorKind: "self"
      }), { requestId }));
    });
    const command = {
      type: "create_anchored_annotation",
      annotationId: ANNOTATION_ID,
      target: { kind: "study_unit", id: "unit-a" },
      rawText: "Possível erro nesta Unidade.",
      category: "possible_error",
      capturedAt: null,
      briefSummary: "Possível erro na Unidade"
    };

    const result = await value.executeCourseAnchoredAnnotationCommand({
      principal: { actorId: USER_ID, authenticationKind },
      courseId: COURSE_ID,
      requestId,
      expectedCourseRevision: 7,
      command
    });
    assert.equal(result.annotation.provenance.channel, expectedChannel);
    assert.equal(request.p_channel, expectedChannel);
    assert.deepEqual(request.p_command, command);
    assert.equal(Object.hasOwn(request.p_command, "channel"), false);
    assert.equal(Object.hasOwn(request.p_command, "origin"), false);
  }

  let legacyRequests = 0;
  const legacy = adapter(async () => { legacyRequests += 1; return json({}); });
  await assert.rejects(
    () => legacy.executeCourseAnchoredAnnotationCommand({
      principal: { actorId: USER_ID, authenticationKind: "action" },
      courseId: COURSE_ID,
      requestId: "request-annotation-action-1",
      expectedCourseRevision: 7,
      command: {
        type: "create_anchored_annotation",
        annotationId: ANNOTATION_ID,
        target: { kind: "study_unit", id: "unit-a" },
        rawText: "Possível erro.",
        category: "possible_error",
        capturedAt: null,
        briefSummary: null
      }
    }),
    (error) => error.status === 401 && error.code === "authentication_required"
  );
  assert.equal(legacyRequests, 0, "origem Action retirada não alcança o serviço");

  const mismatched = adapter(async () => json(anchoredChange(
    anchoredAnnotation({ targetId: "unit-b", contributorKind: "self" }),
    { requestId: "request-annotation-target-1" }
  )));
  await assert.rejects(
    () => mismatched.executeCourseAnchoredAnnotationCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId: "request-annotation-target-1",
      expectedCourseRevision: 7,
      command: {
        type: "create_anchored_annotation",
        annotationId: ANNOTATION_ID,
        target: { kind: "study_unit", id: "unit-a" },
        rawText: "Possível erro nesta Unidade.",
        category: "possible_error",
        capturedAt: null,
        briefSummary: null
      }
    }),
    (error) => error.code === "course_service_unavailable"
  );
});

test("batch de Observações usa uma transação e aceita replay do mesmo conjunto", async () => {
  const requestId = "request-annotation-batch-1";
  const commands = [ANNOTATION_ID,
    "80000000-0000-4000-8000-000000000009"].map((annotationId, index) => ({
      type: "create_anchored_annotation",
      annotationId,
      target: { kind: "study_unit", id: `unit-${index + 1}` },
      rawText: "A transição precisa ser revista.",
      category: "suggestion",
      capturedAt: "2026-09-02T10:00:00.000Z",
      briefSummary: null
    }));
  const calls = [];
  const value = adapter(async (url, init) => {
    assert.match(url, /create_course_anchored_annotations_for_actor_v1$/u);
    calls.push(JSON.parse(init.body));
    return json({
      contract: "aralearn.course-anchored-annotations-change.v1",
      courseId: COURSE_ID,
      courseRevision: 7,
      annotationSetVersion: 12,
      requestId,
      idempotent: calls.length > 1,
      changed: true,
      createdCount: 2
    });
  });
  const input = {
    principal: { actorId: USER_ID, authenticationKind: "oauth" },
    courseId: COURSE_ID,
    requestId,
    expectedCourseRevision: 7,
    commands
  };
  const first = await value.createCourseAnchoredAnnotations(input);
  const replay = await value.createCourseAnchoredAnnotations(input);

  assert.equal(first.idempotent, false);
  assert.equal(replay.idempotent, true);
  assert.equal(first.createdCount, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0].p_commands, commands);
  assert.equal(calls[0].p_channel, "authoring_chat");

  await assert.rejects(() => value.createCourseAnchoredAnnotations({
    ...input,
    commands: [commands[0], { ...commands[1], target: commands[0].target }]
  }), (error) => error.code === "invalid_course_anchored_annotation_batch");
  assert.equal(calls.length, 2);
});

test("replay idempotente aceita revisão corrente sem relaxar identidade e alvo", async () => {
  const requestId = "request-annotation-replay-1";
  const value = adapter(async () => json(anchoredChange(
    anchoredAnnotation({ contributorKind: "self" }),
    { requestId, courseRevision: 8, idempotent: true }
  )));
  const result = await value.executeCourseAnchoredAnnotationCommand({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId,
    expectedCourseRevision: 7,
    command: {
      type: "create_anchored_annotation",
      annotationId: ANNOTATION_ID,
      target: { kind: "study_unit", id: "unit-a" },
      rawText: "Possível erro nesta Unidade.",
      category: "possible_error",
      capturedAt: null,
      briefSummary: null
    }
  });
  assert.equal(result.idempotent, true);
  assert.equal(result.courseRevision, 8);
  assert.equal(result.annotation.annotationId, ANNOTATION_ID);

  const regressed = adapter(async () => json(anchoredChange(
    anchoredAnnotation({ contributorKind: "self" }),
    { requestId, courseRevision: 6, idempotent: true }
  )));
  await assert.rejects(
    () => regressed.executeCourseAnchoredAnnotationCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId,
      expectedCourseRevision: 7,
      command: {
        type: "create_anchored_annotation",
        annotationId: ANNOTATION_ID,
        target: { kind: "study_unit", id: "unit-a" },
        rawText: "Possível erro nesta Unidade.",
        category: "possible_error",
        capturedAt: null,
        briefSummary: null
      }
    }),
    (error) => error.code === "course_service_unavailable"
  );
});

function componentCatalog() {
  return structuredClone(COURSE_COMPONENT_CATALOG);
}

function defaultComponentPolicy(excludedRefs = []) {
  return {
    catalogVersion: COURSE_COMPONENT_CATALOG.version,
    availability: "all",
    allowedRefs: [],
    excludedRefs,
    preferredRefs: []
  };
}




function courseDesignRead() {
  return {
    contract: "aralearn.course-design.v3",
    courseId: COURSE_ID,
    courseRevision: 5,
    parameterCatalogVersion: COURSE_DESIGN_PARAMETER_CATALOG_VERSION,
    scopeContext: {
      current: { kind: "course", ref: COURSE_ID, label: "Curso" },
      ancestors: [],
      children: [],
      childCount: 0,
      hasMoreChildren: false,
      nextChildCursor: null
    },
    targetPlanItems: null,
    definitions: structuredClone(COURSE_DESIGN_PARAMETER_DEFINITIONS),
    parameters: COURSE_DESIGN_PARAMETER_DEFINITIONS.map((definition) => ({
      parameterId: definition.id,
      localAssignment: null,
      conflicts: [],
      effectiveAssignment: {
        mode: "automatic",
        value: null,
        origin: "system_default",
        reason: "Hipótese padrão de produto.",
        sourceScope: null,
        inherited: false
      }
    })),
    guidance: { localAssignment: null, effectiveAssignments: [] },
    componentCatalog: componentCatalog(),
    componentPolicy: {
      localAssignment: null,
      effectiveAssignment: {
        policy: defaultComponentPolicy(),
        origin: "system_default",
        reason: "Todos os componentes instalados estão disponíveis por padrão.",
        sourceScope: null,
        inherited: false
      }
    }
  };
}

function studyUnitCourseDesignRead() {
  const read = courseDesignRead();
  read.scopeContext = {
    current: { kind: "study_unit", ref: "unit-a", label: "Unidade A" },
    ancestors: [
      { kind: "course", ref: COURSE_ID, label: "Curso" },
      { kind: "module", ref: "module-a", label: "Módulo A" },
      { kind: "lesson", ref: "lesson-a", label: "Lição A" },
      {
        kind: "didactic_microsequence",
        ref: "micro-a",
        label: "Microssequência A"
      }
    ],
    children: [],
    childCount: 0,
    hasMoreChildren: false,
    nextChildCursor: null
  };
  read.targetPlanItems = {
    instructionalAnalysisUnitIds: [PLAN_ID],
    evidenceRequirementIds: [STEP_ID]
  };
  return read;
}

test("interrompe a leitura quando a resposta do banco excede o teto em bytes", async () => {
  let cancelled = false;
  const encoder = new TextEncoder();
  const value = adapter(async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"items":["'));
      controller.enqueue(encoder.encode("x".repeat(80)));
      controller.enqueue(encoder.encode('"]}'));
    },
    cancel() {
      cancelled = true;
    }
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  }), { responseLimitBytes: 64 });

  await assert.rejects(
    () => value.listCourses({ principal: { actorId: USER_ID } }),
    (error) => error.status === 413 && error.code === "course_response_too_large"
  );
  assert.equal(cancelled, true);
});

test("indisponibilidade do serviço não expõe o provedor na mensagem humana", async () => {
  const value = adapter(async () => {
    throw new Error("falha de rede sintética");
  });

  await assert.rejects(
    () => value.listCourses({ principal: { actorId: USER_ID } }),
    (error) => error.status === 503 && error.code === "course_service_unavailable" &&
      error.message === "Não foi possível alcançar o serviço." &&
      !/supabase/iu.test(error.message)
  );
});

test("autentica sessão do aplicativo sem resolver governança paralela", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, init });
    return json({ id: USER_ID });
  });
  const principal = await value.resolveApplicationPrincipal(APPLICATION_TOKEN);

  assert.deepEqual(principal, {
    actorId: USER_ID,
    sessionId: MCP_SOURCE_SESSION_ID,
    authenticationKind: "application",
    courseAuthoring: false,
    scopes: ["authoring:read", "authoring:write"]
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/auth\/v1\/user$/u);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${APPLICATION_TOKEN}`);
});

test("a autorização muda na mesma sessão e ignora preferências e declarações antigas", async () => {
  let flag = true;
  const value = adapter(async () => json({ id: USER_ID, user_metadata: { course_authoring: true },
    app_metadata: { course_authoring: flag } }));
  const token = jwt({ sub: USER_ID, aud: "authenticated", app_metadata: { course_authoring: true } });
  assert.equal((await value.resolveApplicationPrincipal(token)).courseAuthoring, true);
  for (flag of [false, "true", null, undefined]) {
    assert.equal((await value.resolveApplicationPrincipal(token)).courseAuthoring, false);
  }
});

test("recusa token OAuth do MCP antes de consultar a identidade do aplicativo", async () => {
  let calls = 0;
  const value = adapter(async () => {
    calls += 1;
    return json({ id: USER_ID });
  });

  await assert.rejects(
    () => value.resolveApplicationPrincipal(MCP_TOKEN),
    (error) => error.status === 401 && error.code === "invalid_application_token"
  );
  assert.equal(calls, 0);
});

test("rejeição da credencial administrativa interna vira indisponibilidade, sem exigir nova sessão", async () => {
  for (const body of [
    { code: "PGRST303", message: "JWT issued at future" },
    { code: "28000", message: "invalid_authorization_specification" }
  ]) {
    const calls = [];
    const value = adapter(async (url, init) => {
      calls.push({ url, init });
      return json(body, 401);
    });

    await assert.rejects(
      () => value.getPersonProfile({ principal: { actorId: USER_ID } }),
      (error) => error.status === 503 && error.code === "course_service_unavailable" &&
        !/PGRST|JWT|28000|secret/iu.test(String(error.message))
    );
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/rest\/v1\/rpc\/get_person_profile_for_actor_v2$/u);
    assert.equal(calls[0].init.headers.apikey, "sb_secret_test");
  }
});

test("rejeição real do JWT do usuário no Auth continua exigindo autenticação", async () => {
  const value = adapter(async (url) => {
    assert.match(url, /\/auth\/v1\/user$/u);
    return json({ code: "PGRST301", message: "JWT expired" }, 401);
  });

  await assert.rejects(
    () => value.resolveApplicationPrincipal(APPLICATION_TOKEN),
    (error) => error.status === 401 && error.code === "authentication_required"
  );
});

test("recusa de permissão da chamada administrativa permanece 403", async () => {
  const value = adapter(async () => json({ code: "42501", message: "Curso não autorizado." }, 403));

  await assert.rejects(
    () => value.getPersonProfile({ principal: { actorId: USER_ID } }),
    (error) => error.status === 403 && error.code === "not_authorized"
  );
});

test("autentica o MCP pela assinatura e pela autorização viva sem reutilizar o bearer no Auth", async () => {
  const calls = [];
  const verifierCalls = [];
  const value = adapter(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    return json({
      contract: "aralearn.mcp-oauth-principal.v1",
      actorId: USER_ID,
      oauthClientId: MCP_CLIENT_ID
    });
  }, {
    oauthJwtVerifier: {
      async verify(token, options) {
        verifierCalls.push({ token, options });
        return protectedMcpClaims();
      }
    }
  });

  const principal = await value.resolvePrincipal({
    kind: "oauth",
    credential: "token-assinado",
    resource: MCP_RESOURCE
  }, { deadlineAt: 2_000_000_000_000 });

  assert.deepEqual(principal, {
    actorId: USER_ID,
    sessionId: MCP_SOURCE_SESSION_ID,
    authenticationKind: "oauth",
    scopes: ["authoring:read", "authoring:write"],
    oauthClientId: MCP_CLIENT_ID
  });
  assert.deepEqual(verifierCalls, [{
    token: "token-assinado",
    options: { deadlineAt: 2_000_000_000_000 }
  }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/rpc\/resolve_mcp_oauth_principal_v1$/u);
  assert.equal(calls[0].init.headers.apikey, "sb_secret_test");
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.deepEqual(calls[0].body, {
    p_pairwise_sub: MCP_PAIRWISE_SUBJECT,
    p_pairwise_session_id: MCP_PAIRWISE_SESSION_ID,
    p_client_id: MCP_CLIENT_ID,
    p_source_session_id: MCP_SOURCE_SESSION_ID
  });
  assert.equal(calls.some(({ url }) => url.endsWith("/auth/v1/user")), false);
});

test("recusa scope de identidade antes do RPC e converte revogação em token inválido", async () => {
  let calls = 0;
  const scopeValue = adapter(async () => {
    calls += 1;
    return json(null);
  }, {
    oauthJwtVerifier: { async verify() { return protectedMcpClaims({ scope: "openid" }); } }
  });
  await assert.rejects(
    () => scopeValue.resolvePrincipal({
      kind: "oauth", credential: "token", resource: MCP_RESOURCE
    }),
    (error) => error.status === 401 && error.code === "invalid_oauth_token"
  );
  assert.equal(calls, 0);

  const revoked = adapter(async () => json({ code: "42501", message: "revogado" }, 403), {
    oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } }
  });
  await assert.rejects(
    () => revoked.resolvePrincipal({
      kind: "oauth", credential: "token", resource: MCP_RESOURCE
    }),
    (error) => error.status === 401 && error.code === "invalid_oauth_token"
  );
});

test("exclusão da conta usa o JWT pessoal no RPC e tolera repetição após resposta perdida", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, init, body });
    if (url.endsWith("/auth/v1/user")) return json({ id: USER_ID });
    const rpcCalls = calls.filter((call) => call.url.endsWith("/delete_my_account_v1"));
    if (rpcCalls.length === 1) {
      return json({ code: "PGRST000", message: "Resposta perdida" }, 503);
    }
    return json({ contract: "aralearn.account-deletion.v1", status: "deleted" });
  }, { attempts: 2 });

  const result = await value.deleteMyAccount({
    accessToken: APPLICATION_TOKEN,
    confirmation: "EXCLUIR MINHA CONTA"
  });
  assert.deepEqual(result, {
    contract: "aralearn.account-deletion.v1",
    status: "deleted"
  });
  assert.equal(calls.length, 2);
  const rpcCalls = calls.filter((call) => call.url.endsWith("/delete_my_account_v1"));
  assert.equal(rpcCalls.length, 2);
  for (const call of rpcCalls) {
    assert.match(call.url, /\/rest\/v1\/rpc\/delete_my_account_v1$/u);
    assert.equal(call.init.headers.apikey, "sb_publishable_test");
    assert.equal(call.init.headers.Authorization, `Bearer ${APPLICATION_TOKEN}`);
    assert.deepEqual(call.body, { p_confirmation: "EXCLUIR MINHA CONTA" });
  }
});

test("exclusão bloqueada conclui cursos por intents e remove somente o avatar próprio", async () => {
  const calls = [];
  let deletionCalls = 0;
  const avatarName = `${AUDIT_RUN_ID}.webp`;
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, init, body });
    if (url.endsWith("/rest/v1/rpc/delete_my_account_v1")) {
      deletionCalls += 1;
      return deletionCalls === 1
        ? json({ code: "AR001", message: "Remova os PDFs privados dos Cursos." }, 500)
        : json({ contract: "aralearn.account-deletion.v1", status: "deleted" });
    }
    if (url.endsWith("/auth/v1/user")) return json({ id: USER_ID });
    if (url.endsWith("/rest/v1/rpc/list_owned_courses_for_actor_v1")) {
      return body.p_before_id == null
        ? json({
            contract: "aralearn.course-list.v1",
            items: [{ courseId: COURSE_ID }],
            hasMore: true,
            nextCursor: {
              beforeUpdatedAt: "2026-08-20T12:00:00Z",
              beforeId: COURSE_ID
            }
          })
        : json({
            contract: "aralearn.course-list.v1",
            items: [{ courseId: OTHER_COURSE_ID }],
            hasMore: false,
            nextCursor: null
          });
    }
    if (url.endsWith("/maintain_course_for_actor_v1")) return json({
      contract: "aralearn.course-lifecycle.v1", courseId: body.p_course_id, operation: body.p_operation,
      requestId: body.p_request_id, status: "completed", changed: true });
    if (url.endsWith("/storage/v1/object/list/person-avatars")) {
      return json([{ name: avatarName }]);
    }
    if (url.endsWith("/storage/v1/object/course-source-pdfs") ||
        url.endsWith("/storage/v1/object/person-avatars")) {
      return json({});
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  const result = await value.deleteMyAccount({
    accessToken: APPLICATION_TOKEN,
    confirmation: "EXCLUIR MINHA CONTA"
  });
  assert.equal(result.status, "deleted");
  assert.equal(deletionCalls, 2);

  const userCalls = calls.filter(({ url }) =>
    url.endsWith("/delete_my_account_v1") || url.endsWith("/auth/v1/user"));
  for (const call of userCalls) {
    assert.equal(call.init.headers.apikey, "sb_publishable_test");
    assert.equal(call.init.headers.Authorization, `Bearer ${APPLICATION_TOKEN}`);
  }
  const privilegedCalls = calls.filter(({ url }) =>
    url.includes("list_owned_courses_for_actor_v1") || url.includes("/storage/v1/object/"));
  assert.ok(privilegedCalls.length >= 1);
  for (const call of privilegedCalls) {
    assert.equal(call.init.headers.apikey, "sb_secret_test");
    assert.equal(call.init.headers.Authorization, undefined);
  }
  const coursePages = calls.filter(({ url }) => url.endsWith("list_owned_courses_for_actor_v1"));
  assert.deepEqual(coursePages.map(({ body }) => [body.p_actor_id, body.p_before_id]), [
    [USER_ID, null],
    [USER_ID, COURSE_ID]
  ]);
  const deletes = calls.filter(({ init, url }) =>
    init.method === "DELETE" && url.includes("/storage/v1/object/"));
  assert.deepEqual(deletes.map(({ body }) => body), [
    { prefixes: [`${USER_ID}/${avatarName}`] }
  ]);
});

test("exclusão sem resposta terminal conserva replay explícito antes de limpar o dispositivo", async () => {
  let deletionCalls = 0;
  const value = adapter(async (url) => {
    assert.match(url, /\/rest\/v1\/rpc\/delete_my_account_v1$/u);
    deletionCalls += 1;
    if (deletionCalls <= 2) {
      return json({ code: "PGRST000", message: "Resposta indisponível." }, 503);
    }
    return json({ contract: "aralearn.account-deletion.v1", status: "deleted" });
  }, { attempts: 2 });

  await assert.rejects(
    () => value.deleteMyAccount({
      accessToken: APPLICATION_TOKEN,
      confirmation: "EXCLUIR MINHA CONTA"
    }),
    (error) => error.status === 503 && error.code === "account_deletion_in_progress"
  );
  assert.equal(deletionCalls, 2);

  assert.deepEqual(await value.deleteMyAccount({
    accessToken: APPLICATION_TOKEN,
    confirmation: "EXCLUIR MINHA CONTA"
  }), {
    contract: "aralearn.account-deletion.v1",
    status: "deleted"
  });
  assert.equal(deletionCalls, 3);
});

test("exclusão iniciada informa ambiguidade retomável se a resposta do commit se perder", async () => {
  const calls = [];
  let deletionCalls = 0;
  let deletionRetried = false;
  let accountDeleted = false;
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, init, body });
    if (url.endsWith("/rest/v1/rpc/delete_my_account_v1")) {
      deletionCalls += 1;
      if (deletionCalls === 1) {
        return json({ code: "AR001", message: "Remova os PDFs privados." }, 500);
      }
      if (!deletionRetried) {
        deletionRetried = true;
        accountDeleted = true;
        return json({ code: "PGRST000", message: "Resposta indisponível." }, 503);
      }
      assert.equal(accountDeleted, true, "o replay deve confirmar um commit já realizado");
      return json({ contract: "aralearn.account-deletion.v1", status: "deleted" });
    }
    if (url.endsWith("/auth/v1/user")) return json({ id: USER_ID });
    if (url.endsWith("/rest/v1/rpc/list_owned_courses_for_actor_v1")) {
      return json({
        contract: "aralearn.course-list.v1",
        items: [{ courseId: COURSE_ID }],
        hasMore: false,
        nextCursor: null
      });
    }
    if (url.endsWith("/maintain_course_for_actor_v1")) return json({
      contract: "aralearn.course-lifecycle.v1", courseId: body.p_course_id, operation: body.p_operation,
      requestId: body.p_request_id, status: "completed", changed: true });
    if (url.endsWith("/storage/v1/object/list/person-avatars")) return json([]);
    if (url.endsWith("/storage/v1/object/course-source-pdfs")) return json({});
    assert.fail(`Requisição inesperada: ${url}`);
  });

  await assert.rejects(
    () => value.deleteMyAccount({
      accessToken: APPLICATION_TOKEN,
      confirmation: "EXCLUIR MINHA CONTA"
    }),
    (error) => error.status === 503 &&
      error.code === "account_deletion_in_progress" &&
      /pode já ter sido excluída ou ainda aguardar a etapa final/u.test(error.message)
  );
  const deletesAfterFailure = calls.filter(({ init, url }) =>
    init.method === "DELETE" && url.includes("/storage/v1/object/"));
  assert.equal(deletesAfterFailure.length, 0);

  const result = await value.deleteMyAccount({
    accessToken: APPLICATION_TOKEN,
    confirmation: "EXCLUIR MINHA CONTA"
  });
  assert.deepEqual(result, {
    contract: "aralearn.account-deletion.v1",
    status: "deleted"
  });
  assert.equal(deletionCalls, 3);
  assert.equal(calls.filter(({ init, url }) =>
    init.method === "DELETE" && url.includes("/storage/v1/object/")).length, 0);
});

test("recibo de inspeção com identidade divergente não vira entrada inválida", async () => {
  const report = { summary: "Base examinada.", outcome: "consistent", findings: [],
    checks: ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension => ({
      dimension, result: "sufficient", reason: "A base expõe a relação.", evidence: ["Base"] })) };
  const args = () => ({ principal: { actorId: USER_ID }, courseId: COURSE_ID, targetKind: "study_unit",
    targetId: "unit-a", expectedBasisHash: "a".repeat(64), report, requestId: "inspection-identity-1" });
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return json({ code: "23514", message: "Identidade de inspeção incompatível." }, 400);
  });
  await assert.rejects(() => value.getCourseContentInspectionReceipt(args()), error =>
    error.status === 409 && error.code === "course_ai_inspection_identity_conflict" &&
    /mesma referência e o mesmo parecer/u.test(error.message));
  assert.equal(calls.length, 1, "conflito de identidade não é retentado como falha transitória");
  assert.match(calls[0].url, /get_course_ai_inspection_receipt_for_actor_v1$/u);
  assert.equal(calls[0].body.p_request_id, "inspection-identity-1");

  // Outra violação de verificação continua sendo entrada inválida: o conflito de
  // identidade é reconhecido pela mensagem do banco, não pelo SQLSTATE sozinho.
  const other = adapter(async () => json({ code: "23514", message: "Constraint relacional não satisfeita." }, 400));
  await assert.rejects(() => other.getCourseContentInspectionReceipt(args()), error =>
    error.status === 422 && error.code === "invalid_course_command");
});

test("exclusão não apaga Storage diante de violação relacional alheia", async () => {
  const calls = [];
  const value = adapter(async (url) => {
    calls.push(url);
    if (url.endsWith("/auth/v1/user")) return json({ id: USER_ID });
    return json({ code: "23514", message: "Constraint relacional não satisfeita." }, 400);
  });

  await assert.rejects(
    () => value.deleteMyAccount({
      accessToken: APPLICATION_TOKEN,
      confirmation: "EXCLUIR MINHA CONTA"
    }),
    (error) => error.status === 422 && error.code === "invalid_course_command"
  );
  assert.deepEqual(calls, [
    "https://project.example/rest/v1/rpc/delete_my_account_v1"
  ]);
});

test("plano explicativo exigido retorna diagnóstico de autoria, sem erro temporário nem nova tentativa", async () => {
  const calls = [];
  const value = adapter(async url => {
    calls.push(url);
    return json({ code: "23514", message: "curricular_explanation_plan_required: Informe o plano da explicação." }, 400);
  });
  await assert.rejects(value.saveCourseCurricularMap({ principal: { actorId: USER_ID }, courseId: COURSE_ID,
    requestId: "missing-explanation-plan", expectedCourseRevision: 1, expectedPlanVersion: 1,
    approved: false, curricularMap: { audience: "", prerequisites: [], scopeItems: [], modules: [] } }),
  error => error.status === 422 && error.code === "curricular_explanation_plan_required" && /propósito/u.test(error.message));
  assert.equal(calls.length, 1);
});

test("lista por RPC de Curso e acrescenta deep link fora do banco", async () => {
  let payload = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/list_owned_courses_for_actor_v1$/u);
    payload = JSON.parse(init.body);
    return json({
      contract: "aralearn.course-list.v1",
      items: [{ courseId: COURSE_ID, title: "Curso" }],
      hasMore: false,
      nextCursor: null
    });
  });
  const result = await value.listCourses({
    principal: { actorId: USER_ID },
    query: "curso",
    limit: 12
  });

  assert.equal(payload.p_actor_id, USER_ID);
  assert.equal(payload.p_limit, 12);
  assert.equal(
    result.items[0].deepLink,
    `https://app.example/AraLearn/#/estudo/${COURSE_ID}`
  );
});

test("não transforma id genérico em identidade ou deep link de Curso", async () => {
  const value = adapter(async () => json({
    contract: "aralearn.course-list.v1",
    items: [{ id: COURSE_ID, title: "Contrato inválido" }],
    hasMore: false,
    nextCursor: null
  }));
  const result = await value.listCourses({
    principal: { actorId: USER_ID },
    limit: 12
  });

  assert.equal(result.items[0].id, COURSE_ID);
  assert.equal(Object.hasOwn(result.items[0], "deepLink"), false);
});

test("lê entidades para o MCP com ator e cerca de versão", async () => {
  let payload = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/list_owned_course_entities_for_actor_v1$/u);
    payload = JSON.parse(init.body);
    return json({ courseId: COURSE_ID, revision: 7, items: [], hasMore: false });
  });
  const result = await value.listCourseEntities({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    expectedRevision: 7,
    limit: 40,
    afterEntityType: "lesson",
    afterEntityId: "lesson-a"
  });
  assert.equal(result.revision, 7);
  assert.equal(payload.p_actor_id, USER_ID);
  assert.equal(payload.p_expected_revision, 7);
  assert.equal(payload.p_after_entity_id, "lesson-a");
});

test("plano v3 liga escopo ao currículo e deriva o repertório das unidades correntes", async () => {
  const introducedAt = {
    studyUnitId: "unit-introduction",
    didacticMicrosequenceId: "micro-a",
    title: "Apresentação da relação"
  };
  const usedBy = [{
    studyUnitId: "unit-application",
    didacticMicrosequenceId: "micro-b",
    title: "Aplicação imediata"
  }];
  const revisitedBy = [{
    studyUnitId: "unit-recall",
    didacticMicrosequenceId: "micro-c",
    title: "Retomada em outro contexto"
  }];
  const curriculumTargets = [{
    moduleId: "module-a",
    lessonId: "lesson-a",
    didacticMicrosequenceIds: ["micro-a", "micro-b", "micro-c"]
  }];
  const developedIn = [introducedAt, ...usedBy, ...revisitedBy];
  const read = {
    contract: "aralearn.course-instructional-plan.v3",
    courseId: COURSE_ID,
    courseRevision: 7,
    plan: {
      id: PLAN_ID,
      version: 4,
      title: "Curso",
      objective: "Compreender uma relação e aplicá-la.",
      audience: "Pessoas iniciantes.",
      scope: "Relação, mecanismo e aplicação.",
      curriculum: {
        modules: [{
          id: "module-a",
          position: 0,
          title: "Relações fundamentais",
          lessons: [{
            id: "lesson-a",
            position: 0,
            title: "Da ideia à aplicação",
            microsequences: [{
              id: "micro-a", position: 0, title: "Primeiro contato",
              objective: "Reconhecer a relação",
              explanationPlan: { purpose: "Plano do primeiro contato" },
              explanation: { title: "Explicação inicial", content: [] },
              contentReview: { state: "current", microsequenceId: "micro-a" },
              role: "explain"
            }, {
              id: "micro-b", position: 1, title: "Uso imediato",
              objective: "Aplicar a relação",
              explanationPlan: { purpose: "Plano do uso imediato" },
              explanation: { title: "Explicação aplicada", content: [] },
              contentReview: { state: "current", microsequenceId: "micro-b" },
              role: "explain"
            }, {
              id: "micro-c", position: 2, title: "Retomada",
              objective: "Retomar a relação",
              explanationPlan: { purpose: "Plano da retomada" },
              explanation: { title: "Explicação de retomada", content: [] },
              contentReview: { state: "current", microsequenceId: "micro-c" },
              role: "explain"
            }]
          }]
        }]
      },
      curriculumScopeItems: [{
        id: CURRICULUM_SCOPE_ID,
        position: 0,
        statement: "Compreender a relação e usá-la em outro contexto.",
        state: "developed",
        curriculumTargets,
        developedIn
      }],
      preferredPartCount: { minimum: 1, maximum: 3, origin: "automatic" },
      intendedLearningOutcomes: [],
      instructionalAnalysisUnits: [{
        id: PLAN_ID,
        position: 0,
        statement: "relação focal",
        description: "Relação entre duas propriedades que precisa ser distinguida de mera coocorrência.",
        version: 2,
        introducedAt,
        usedBy,
        revisitedBy
      }],
      evidenceRequirements: [],
      parts: [],
      counts: {
        intendedLearningOutcomeCount: 0,
        instructionalAnalysisUnitCount: 1,
        evidenceRequirementCount: 0,
        authoringPartCount: 0,
        linkedDidacticMicrosequenceCount: 0,
        studyUnitCount: 3
      },
      updatedAt: "2026-09-03T12:00:00Z"
    }
  };
  let payload = null;
  let requests = 0;
  const partEntry = {
    id: "30000000-0000-4000-8000-000000000001",
    position: 0,
    title: "Parte 1",
    intent: "",
    progression: [],
    version: 1,
    progress: { state: "planned" },
    microsequences: [{
      id: "micro-a",
      productionPosition: 0,
      curriculumPath: { moduleId: "module-a", moduleTitle: "Relações fundamentais", lessonId: "lesson-a", lessonTitle: "Da ideia à aplicação" },
      studyUnitCount: 1
    }]
  };
  const planningTransport = { payloadEncoding: "curriculum-backed-microsequence-v1", ...read,
    plan: { ...read.plan, parts: [partEntry] },
    approvalBasis: { courseRevision: read.courseRevision, planVersion: read.plan.version, basisHash: "a".repeat(64) } };
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/get_owned_course_instructional_plan_for_actor_v5$/u);
    requests += 1;
    payload = JSON.parse(init.body);
    return json(planningTransport);
  });

  const result = await value.getCourseInstructionalPlan({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    deadlineAt: Date.now() + 30_000
  });
  assert.equal(result.contract, "aralearn.course-instructional-plan.v3");
  assert.deepEqual(result.plan.curriculumScopeItems[0], {
    id: CURRICULUM_SCOPE_ID,
    position: 0,
    statement: "Compreender a relação e usá-la em outro contexto.",
    state: "developed",
    curriculumTargets,
    developedIn
  });
  assert.deepEqual(result.plan.instructionalAnalysisUnits[0], {
    id: PLAN_ID,
    position: 0,
    statement: "relação focal",
    description: "Relação entre duas propriedades que precisa ser distinguida de mera coocorrência.",
    version: 2,
    introducedAt,
    usedBy,
    revisitedBy
  });
  assert.equal(
    Object.hasOwn(result.plan.instructionalAnalysisUnits[0], "introducedPartPosition"),
    false,
    "Parte não pode ser usada como posição curricular da introdução."
  );
  assert.equal(
    result.deepLink,
    `https://app.example/AraLearn/#/estudo/${COURSE_ID}?revisao=7`
  );

  assert.equal(requests, 1);
  assert.deepEqual(payload, { p_actor_id: USER_ID, p_course_id: COURSE_ID });
  assert.equal(result.payloadEncoding, undefined);
  const expandedMicrosequence = result.plan.parts[0].microsequences[0];
  assert.equal(expandedMicrosequence.goal, "Reconhecer a relação");
  assert.equal(expandedMicrosequence.title, "Primeiro contato");
  assert.deepEqual(expandedMicrosequence.curriculumPath, partEntry.microsequences[0].curriculumPath);
  assert.deepEqual(result.approvalBasis, planningTransport.approvalBasis);
  assert.equal(typeof result.mapApprovalReference, "string");
  assert.ok(result.mapApprovalReference.length > 0);

  const reviewTransport = structuredClone(planningTransport);
  reviewTransport.contract = "aralearn.course-review-plan.v1";
  reviewTransport.payloadEncoding = "curriculum-backed-review-lean-v1";
  delete reviewTransport.approvalBasis;
  delete reviewTransport.plan.instructionalAnalysisUnits;
  delete reviewTransport.plan.evidenceRequirements;
  for (const moduleValue of reviewTransport.plan.curriculum.modules) {
    for (const lesson of moduleValue.lessons) {
      for (const microsequence of lesson.microsequences) delete microsequence.contentReview;
    }
  }
  for (const part of reviewTransport.plan.parts) {
    for (const microsequence of part.microsequences) delete microsequence.studyUnitCount;
  }
  const reviewExplanationIds = reviewTransport.plan.curriculum.modules.flatMap(moduleValue =>
    moduleValue.lessons.flatMap(lesson => lesson.microsequences.map(microsequence => microsequence.id))).sort();
  let reviewRequests = 0;
  const reviewAdapter = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/get_owned_course_review_plan_for_actor_v2$/u);
    reviewRequests += 1;
    assert.deepEqual(JSON.parse(init.body), { p_actor_id: USER_ID, p_course_id: COURSE_ID,
      p_expected_revision: 7, p_explanation_ids: reviewExplanationIds, p_if_none_match: null });
    return json({ contract: "aralearn.course-review-plan.snapshot.v1", courseId: COURSE_ID,
      courseRevision: 7, planVersion: reviewTransport.plan.version, fingerprint: "a".repeat(64), notModified: false,
      representation: reviewTransport });
  });
  const review = await reviewAdapter.getCourseReviewPlan({
    principal: { actorId: USER_ID }, courseId: COURSE_ID, expectedRevision: 7, explanationIds: reviewExplanationIds,
    deadlineAt: Date.now() + 30_000
  });
  assert.equal(reviewRequests, 1);
  assert.equal(review.contract, "aralearn.course-review-plan.v1");
  assert.equal(review.plan.parts[0].microsequences[0].goal, "Reconhecer a relação");
  assert.equal(Object.hasOwn(review.plan.parts[0].microsequences[0], "contentReview"), false);
  assert.equal(Object.hasOwn(review.plan.parts[0].microsequences[0], "studyUnitCount"), false);
  assert.equal(Object.hasOwn(review, "approvalBasis"), false);
  assert.equal(Object.hasOwn(review, "mapApprovalReference"), false);

  const legacy = adapter(async () => json({ ...read,
    contract: "aralearn.course-instructional-plan.v2"
  }));
  await assert.rejects(
    () => legacy.getCourseInstructionalPlan({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID
    }),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );

  const withoutMarker = adapter(async () => json({ ...read, approvalBasis: planningTransport.approvalBasis }));
  await assert.rejects(
    () => withoutMarker.getCourseInstructionalPlan({ principal: { actorId: USER_ID }, courseId: COURSE_ID }),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
});

test("grava mapa curricular e lote por contratos atômicos distintos", async () => {
  const calls = [];
  const map = {
    audience: "Pessoas iniciantes.",
    prerequisites: [],
    scopeItems: [{
      id: CURRICULUM_SCOPE_ID,
      position: 0,
      statement: "Compreender a relação fundamental."
    }],
    modules: [{
      moduleId: "module-a",
      position: 0,
      title: "Fundamentos",
      objective: "Construir a relação.",
      lessons: [{
        lessonId: "lesson-a",
        position: 0,
        title: "Primeiro percurso",
        objective: "Explicar e aplicar.",
        microsequences: [{
          microsequenceId: "micro-a",
          position: 0,
          title: "Da situação ao conceito",
          objective: "Introduzir a relação em contexto.",
          dependencyMicrosequenceIds: [],
          scopeItemIds: [CURRICULUM_SCOPE_ID]
        }]
      }]
    }]
  };
  const part = {
    partId: PART_ID,
    position: 0,
    title: "Primeiro lote",
    intent: "Produzir o início do percurso.",
    progression: ["situação concreta", "relação", "aplicação"],
    microsequences: [{ microsequenceId: "micro-a", position: 0 }]
  };
  const value = adapter(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/rpc/save_course_curricular_map_for_actor_v1")) {
      return json({
        contract: "aralearn.course-curricular-map-change.v1",
        courseId: COURSE_ID,
        courseRevision: 8,
        planVersion: 5,
        approval: "draft",
        changed: true,
        idempotent: false
      });
    }
    assert.match(url, /\/rpc\/save_course_authoring_part_for_actor_v1$/u);
    return json({
      contract: "aralearn.course-authoring-part-change.v1",
      courseId: COURSE_ID,
      courseRevision: 9,
      planVersion: 6,
      authoringPartId: PART_ID,
      changed: true,
      idempotent: false
    });
  });

  await value.saveCourseCurricularMap({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    requestId: "request-curricular-map-1",
    expectedCourseRevision: 7,
    expectedPlanVersion: 4,
    approved: false,
    curricularMap: map
  });
  await value.saveCourseAuthoringPart({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    requestId: "request-production-part-1",
    expectedCourseRevision: 8,
    expectedPlanVersion: 5,
    part
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.p_approved, false);
  assert.deepEqual(calls[0].body.p_curricular_map, map);
  assert.equal(typeof calls[0].body.p_request_hash, "string");
  assert.equal(calls[0].body.p_request_hash.length, 64);
  assert.deepEqual(calls[1].body.p_part, part);
  assert.equal(Object.hasOwn(calls[1].body.p_part, "modules"), false);
  assert.equal(Object.hasOwn(calls[1].body.p_part, "analysisUnits"), false);
});

test("materialização envia repertório e alvos no mesmo commit das unidades", async () => {
  const explanations = [{ microsequenceId: "micro-a", content: { title: "Apoio", content: [{ id: "support",
    package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "A relação explica a aplicação." } }] }, sourceLinks: [] }];
  const planItemUpserts = [{
    id: PLAN_ID,
    kind: "instructional_analysis_unit",
    position: 0,
    statement: "relação focal",
    description: "Relação necessária para executar a aplicação."
  }];
  const targetPlanItems = [{
    didacticMicrosequenceId: "micro-a",
    instructionalAnalysisUnitIds: [PLAN_ID],
    evidenceRequirementIds: []
  }];
  const units = [{
    studyUnitId: "unit-a",
    position: 1,
    didacticMicrosequenceId: "micro-a",
    content: {},
    designSnapshot: {},
    designApplication: {},
    sourceLinks: []
  }];
  let payload = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/materialize_course_authoring_part_for_actor_v2$/u);
    payload = JSON.parse(init.body);
    return json({
      contract: "aralearn.course-part-materialization.v1",
      courseId: COURSE_ID,
      courseRevision: 8,
      authoringPartId: PART_ID,
      changed: true,
      studyUnitCount: 1,
      idempotent: false
    });
  });

  await value.materializeCourseAuthoringPart({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    authoringPartId: PART_ID,
    requestId: "request-materialization-plan-1",
    expectedCourseRevision: 7,
    expectedAuthoringPartVersion: 2,
    planItemUpserts,
    targetPlanItems,
    units,
    explanations,
    placements: [{ studyUnitId: "unit-a", didacticMicrosequenceId: "micro-a", position: 1 }],
    complete: false
  });

  assert.deepEqual(payload.p_plan_item_upserts, planItemUpserts);
  assert.deepEqual(payload.p_target_plan_items, targetPlanItems);
  assert.deepEqual(payload.p_units, units);
  assert.deepEqual(payload.p_explanations, explanations);
  assert.deepEqual(payload.p_placements, [{ studyUnitId: "unit-a", didacticMicrosequenceId: "micro-a", position: 1 }]);
  assert.equal(payload.p_complete, false);
  assert.equal(typeof payload.p_request_hash, "string");
  assert.equal(payload.p_request_hash.length, 64);
});

test("materialização conclusiva aceita somente unidades vazias e mantém a ordem acumulada", async () => {
  let payload = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/materialize_course_authoring_part_for_actor_v2$/u);
    payload = JSON.parse(init.body);
    return json({ contract: "aralearn.course-part-materialization.v1", courseId: COURSE_ID,
      courseRevision: 8, authoringPartId: PART_ID, changed: true, studyUnitCount: 0, idempotent: false });
  });
  const request = {
    principal: { actorId: USER_ID }, courseId: COURSE_ID, authoringPartId: PART_ID,
    requestId: "request-materialization-empty-1", expectedCourseRevision: 7,
    expectedAuthoringPartVersion: 2, planItemUpserts: [],
    targetPlanItems: [{ didacticMicrosequenceId: "micro-a", instructionalAnalysisUnitIds: [PLAN_ID],
      evidenceRequirementIds: [] }],
    units: [], explanations: [],
    placements: [{ studyUnitId: "unit-a", didacticMicrosequenceId: "micro-a", position: 1 }],
    complete: true
  };
  await value.materializeCourseAuthoringPart(request);
  assert.deepEqual(payload.p_units, []);
  assert.deepEqual(payload.p_placements, request.placements);
  assert.equal(payload.p_complete, true);
  await assert.rejects(() => value.materializeCourseAuthoringPart({ ...request,
    requestId: "request-materialization-empty-2", complete: false }),
  error => error.code === "invalid_course_part_materialization");
  await assert.rejects(() => value.materializeCourseAuthoringPart({ ...request,
    requestId: "request-materialization-empty-3", placements: [] }),
  error => error.code === "invalid_course_part_materialization");
});

test("parecer IA usa base/identidade do alvo e recusa resposta de outro objeto", async () => {
  const calls = [];
  const report = { summary: "Explicação inspecionada.", outcome: "consistent", findings: [],
    checks: ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension => ({
      dimension, result: "sufficient", reason: "Conferi a passagem exibida.", evidence: ["O resultado da medição."] })) };
  const basisHash = "a".repeat(64);
  const read = { contract: "aralearn.course-ai-inspection.v1", courseId: COURSE_ID, courseRevision: 7,
    targetKind: "microsequence_explanation", targetId: "micro-a", basisHash,
    inspection: { state: "pending", basisHash } };
  const value = adapter(async (url, init) => {
    const payload = JSON.parse(init.body); calls.push({ url, payload });
    if (url.endsWith("/rpc/get_course_ai_inspection_for_actor_v1")) return json(read);
    assert.match(url, /\/rpc\/record_course_ai_inspection_for_actor_v1$/u);
    return json({ ...read, contract: "aralearn.course-ai-inspection-change.v1", courseRevision: 8, changed: true, idempotent: false,
      inspection: { state: "current", basisHash, inspectedAt: "2026-09-16T00:00:00Z", report } });
  });
  const request = { principal: { actorId: USER_ID }, courseId: COURSE_ID, targetKind: "microsequence_explanation", targetId: "micro-a" };
  assert.equal((await value.getCourseContentInspection(request)).inspection.state, "pending");
  const result = await value.recordCourseContentInspection({ ...request, expectedBasisHash: basisHash, report, requestId: "request-inspection-1" });
  assert.equal(result.inspection.state, "current");
  assert.deepEqual(calls[1].payload.p_report, report);
  assert.equal(calls[1].payload.p_expected_basis_hash, basisHash);
  assert.equal(Object.hasOwn(calls[1].payload, "p_reviewed"), false);
  const wrong = adapter(async () => json({ ...read, targetId: "other-object" }));
  await assert.rejects(wrong.getCourseContentInspection(request), error => error.code === "course_service_unavailable");
});

test("consulta recibo exato de inspeção atual sem ler alvo mutável e valida a resposta", async () => {
  const report = { summary: "Inspeção concluída.", outcome: "consistent", findings: [], checks:
    ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension => ({
      dimension, result: "sufficient", reason: "Base lida.", evidence: ["Base"] })) };
  const request = { principal: { actorId: USER_ID }, courseId: COURSE_ID, targetKind: "study_unit", targetId: "unit-a",
    expectedBasisHash: "a".repeat(64), requestId: "request-inspection-old", report };
  const receipt = { contract: "aralearn.course-ai-inspection-change.v1", courseId: COURSE_ID, courseRevision: 5,
    targetKind: "study_unit", targetId: "unit-a", basisHash: request.expectedBasisHash, changed: true, idempotent: true,
    inspection: { state: "current", basisHash: request.expectedBasisHash, inspectedAt: "2026-09-16T00:00:00Z", report } };
  let response = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/get_course_ai_inspection_receipt_for_actor_v1$/u);
    const payload = JSON.parse(init.body);
    assert.deepEqual(payload, { p_actor_id: USER_ID, p_course_id: COURSE_ID, p_target_kind: "study_unit", p_target_id: "unit-a",
      p_expected_basis_hash: request.expectedBasisHash, p_report: report, p_request_id: request.requestId });
    return json(response);
  });
  assert.equal(await value.getCourseContentInspectionReceipt(request), null);
  response = structuredClone(receipt);
  response.inspection.report.checks = report.checks.map(({ dimension, result, reason, evidence }) => ({ evidence, reason, result, dimension }));
  assert.deepEqual(await value.getCourseContentInspectionReceipt(request), response);
  for (const wrong of [{ ...receipt, targetId: "other" }, { ...receipt, idempotent: false },
    { ...receipt, inspection: { ...receipt.inspection, report: { ...report, summary: "Outro parecer" } } }]) {
    response = wrong;
    await assert.rejects(value.getCourseContentInspectionReceipt(request), error => error.code === "course_service_unavailable");
  }
});

test("lê inspeção curricular com revisão, fila, evidência da prática e link exato da Unidade", async () => {
  let payload = null;
  let pending = {};
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/list_owned_course_study_units_for_actor_v2$/u);
    payload = JSON.parse(init.body);
    return json({
      contract: "aralearn.course-study-unit-inspection-page.v2",
      courseId: COURSE_ID,
      courseRevision: 7,
      scope: { kind: "authoring_part", id: PART_ID },
      totalCount: 1,
      scopeOptions: {
        authoringParts: [{
          id: PART_ID,
          position: 0,
          title: "Parte A",
          state: "materialized"
        }],
        unassignedStudyUnitCount: 0
      },
      items: [{
        studyUnit: {
          id: "unit-a",
          position: 1,
          title: "Unidade A",
          role: "theory",
          content: [{
            id: "paragraph-a",
            package: "aralearn.resource.paragraph",
            version: "1.0.0",
            data: { text: "Conteúdo da Unidade A." }
          }],
          response: null,
          feedback: [],
          topics: []
        },
        version: 2,
        contentReview: { state: "draft" },
        designApplication: { contract: "aralearn.study-unit-design-application.v1", mode: "expository",
          introducedInstructionalAnalysisUnitIds: [PLAN_ID], usedInstructionalAnalysisUnitIds: [], curriculumScopeItemIds: [],
          explanationApplications: [{ instructionalAnalysisUnitId: PLAN_ID, developedForms: ["plain_definition"], notApplicable: [] }],
          practiceApplications: [], componentRefs: ["aralearn.resource.paragraph@1.0.0"] },
        designSnapshot: { contract: "aralearn.study-unit-design-snapshot.v2", instructionalAnalysisUnitIds: [PLAN_ID], evidenceRequirementIds: [] },
        ...pending,
        pendingAuthoringObservationCount: 2,
        updatedAt: "2026-08-17T10:00:00Z",
        ordinal: 1,
        curriculumPath: {
          module: { id: "module-a", position: 0, title: "Módulo A" },
          lesson: { id: "lesson-a", position: 0, title: "Lição A" },
          didacticMicrosequence: { id: "micro-a", position: 0, title: "Micro A" }
        },
        authoringPart: {
          id: PART_ID,
          position: 0,
          title: "Parte A",
          state: "materialized"
        },
        authorship: {
          createdOrigin: "gpt",
          lastRevisionOrigin: "human",
          design: {
            application: {
              mode: "expository",
              componentRefs: ["aralearn.resource.paragraph@1.0.0"],
              practiceEvidence: [{ name: "Justificar a porta escolhida", description: "Relacionar a tabela MAC à porta de saída." }],
              analysisIdeas: {
                introduced: [{
                  name: "tabela MAC",
                  description: "Memória que associa endereços MAC às portas conhecidas."
                }],
                used: [{
                  name: "endereço MAC",
                  description: "Identificador já estabelecido usado na consulta."
                }],
                revisited: [{
                  name: "porta do switch",
                  description: "Conexão retomada para contrastar entrada e saída."
                }]
              }
            }
          }
        }
      }],
      hasPrevious: false,
      hasMore: false,
      previousCursor: null,
      nextCursor: null,
      pageBytes: 640
    });
  });

  const inspect = () => value.listCourseStudyUnits({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    expectedRevision: 7,
    scopeKind: "authoring_part",
    scopeId: PART_ID,
    anchorStudyUnitId: "unit-a",
    direction: "backward",
    limit: 12,
    maxBytes: 262144
  });

  const result = await inspect();
  assert.equal(payload.p_actor_id, USER_ID);
  assert.equal(payload.p_scope_kind, "authoring_part");
  assert.equal(payload.p_anchor_study_unit_id, "unit-a");
  assert.equal(payload.p_max_bytes, 262144);
  assert.deepEqual(result.items[0].contentReview, { state: "draft" });
  assert.equal(result.items[0].authorship.createdOrigin, "ai");
  assert.deepEqual(result.items[0].designApplication.introducedInstructionalAnalysisUnitIds, [PLAN_ID]);
  assert.equal(result.items[0].designSnapshot.contract, "aralearn.study-unit-design-snapshot.v2");
  assert.equal(result.items[0].pendingAuthoringObservationCount, 2);
  assert.deepEqual(result.items[0].authorship.design.application.practiceEvidence,
    [{ name: "Justificar a porta escolhida", description: "Relacionar a tabela MAC à porta de saída." }]);
  assert.deepEqual(result.items[0].authorship.design.application.analysisIdeas, {
    introduced: [{
      name: "tabela MAC",
      description: "Memória que associa endereços MAC às portas conhecidas."
    }],
    used: [{
      name: "endereço MAC",
      description: "Identificador já estabelecido usado na consulta."
    }],
    revisited: [{
      name: "porta do switch",
      description: "Conexão retomada para contrastar entrada e saída."
    }]
  });
  assert.equal(Object.hasOwn(result.items[0].authorship.design, "snapshot"), false);
  assert.equal(Object.hasOwn(
    result.items[0].authorship.design.application,
    "usedInstructionalAnalysisUnitIds"
  ), false);
  assert.equal(
    result.items[0].deepLink,
    `https://app.example/AraLearn/#/estudo/${COURSE_ID}` +
      "?alvo=study_unit&id=unit-a&revisao=7"
  );
  // O mesmo adaptador deve ler a projeção anterior e a da migração.
  pending = { pendingPracticeRequirementIds: null };
  assert.deepEqual(await inspect(), result);
  pending = { designApplication: null, pendingPracticeRequirementIds: [PLAN_ID] };
  const [unit] = (await inspect()).items;
  assert.equal(unit.designApplication, null);
  assert.deepEqual(unit.pendingPracticeRequirementIds, [PLAN_ID]);
});


test("lê e altera parâmetros por RPC owner-only com catálogo validado", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push({ name: url.split("/").at(-1), payload });
    if (url.endsWith("/rpc/get_owned_course_design_for_actor_v3")) {
      return json(courseDesignRead());
    }
    if (url.endsWith("/rpc/apply_course_design_command_for_actor_v3")) {
      return json({
        contract: "aralearn.course-design-change.v3",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-design-0001",
        idempotent: false,
        changed: true,
        change: {
          type: "clear_guidance",
          scope: { kind: "course", ref: COURSE_ID },
          parameterId: null
        }
      });
    }
    assert.fail(`RPC inesperado: ${url}`);
  });

  const read = await value.getCourseDesign({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    scopeKind: "course",
    scopeRef: COURSE_ID,
    childLimit: 16,
    childCursor: null
  });
  assert.deepEqual(read.componentCatalog.options, COURSE_COMPONENT_CATALOG.options);
  assert.equal(Object.hasOwn(read, "deepLink"), false);

  const fixedRead = courseDesignRead();
  const fixedRefs = fixedRead.componentCatalog.options.map(({ ref }) => ref);
  fixedRead.componentPolicy.effectiveAssignment = {
    policy: {
      catalogVersion: fixedRead.componentCatalog.version,
      availability: "allow_only",
      allowedRefs: fixedRefs,
      excludedRefs: [],
      preferredRefs: [fixedRefs[0]]
    },
    origin: "research_condition",
    reason: "Condição comparável.",
    sourceScope: { kind: "course", ref: COURSE_ID },
    inherited: false
  };
  const fixed = await adapter(async () => json(fixedRead)).getCourseDesign({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    scopeKind: "course",
    scopeRef: COURSE_ID
  });
  assert.deepEqual(fixed.componentPolicy.effectiveAssignment.policy.allowedRefs, fixedRefs);
  assert.equal(fixed.componentPolicy.effectiveAssignment.origin, "research_condition");

  const changed = await value.applyCourseDesignCommand({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-design-0001",
    expectedCourseRevision: 5,
    command: {
      type: "clear_guidance",
      scope: { kind: "course", ref: COURSE_ID }
    }
  });
  assert.equal(changed.changed, true);
  assert.equal(Object.hasOwn(changed, "deepLink"), false);
  assert.deepEqual(calls.map(({ name }) => name), [
    "get_owned_course_design_for_actor_v3",
    "apply_course_design_command_for_actor_v3"
  ]);
  assert.deepEqual(calls[0].payload, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_scope_kind: "course",
    p_scope_ref: COURSE_ID,
    p_child_limit: 16,
    p_child_cursor: null
  });
  assert.equal(calls[1].payload.p_channel, "application");
  assert.equal(calls[1].payload.p_expected_course_revision, 5);

  const drifted = courseDesignRead();
  drifted.componentCatalog.options[0].purpose = "Contrato divergente";
  const invalid = adapter(async () => json(drifted));
  await assert.rejects(
    () => invalid.getCourseDesign({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      scopeKind: "course",
      scopeRef: COURSE_ID
    }),
    (error) => error.code === "component_catalog_drift"
  );

  for (const fingerprint of [undefined, "sha256:" + "0".repeat(64)]) {
    const wrongFingerprint = courseDesignRead();
    if (fingerprint === undefined) delete wrongFingerprint.componentCatalog.schemaFingerprint;
    else wrongFingerprint.componentCatalog.schemaFingerprint = fingerprint;
    await assert.rejects(adapter(async () => json(wrongFingerprint)).getCourseDesign({
      principal: { actorId: USER_ID }, courseId: COURSE_ID, scopeKind: "course", scopeRef: COURSE_ID
    }), (error) => error.code === "component_catalog_drift");
  }

  const oversized = adapter(async () => json({
    code: "54000",
    message: "Leitura de desenho excede 256 KiB."
  }, 400));
  await assert.rejects(
    () => oversized.getCourseDesign({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      scopeKind: "course",
      scopeRef: COURSE_ID
    }),
    (error) => error.status === 413 && error.code === "course_design_response_too_large"
  );

  const reordered = courseDesignRead();
  [reordered.componentCatalog.options[0], reordered.componentCatalog.options[1]] =
    [reordered.componentCatalog.options[1], reordered.componentCatalog.options[0]];
  const wrongOrder = adapter(async () => json(reordered));
  await assert.rejects(
    () => wrongOrder.getCourseDesign({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      scopeKind: "course",
      scopeRef: COURSE_ID
    }),
    (error) => error.code === "component_catalog_drift"
  );

  const wrongScope = courseDesignRead();
  wrongScope.scopeContext.current = { kind: "lesson", ref: "lesson-a", label: "Lição A" };
  const mismatchedRead = adapter(async () => json(wrongScope));
  await assert.rejects(
    () => mismatchedRead.getCourseDesign({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      scopeKind: "course",
      scopeRef: COURSE_ID
    }),
    (error) => error.code === "course_service_unavailable"
  );

  const mismatchedChange = adapter(async () => json({
    contract: "aralearn.course-design-change.v1",
    courseId: "10000000-0000-4000-8000-000000000099",
    courseRevision: 6,
    requestId: "request-design-other",
    idempotent: false,
    changed: true,
    change: {
      changeId: "1",
      type: "clear_guidance",
      scope: { kind: "course", ref: "10000000-0000-4000-8000-000000000099" }
    }
  }));
  await assert.rejects(
    () => mismatchedChange.applyCourseDesignCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId: "request-design-0001",
      expectedCourseRevision: 5,
      command: { type: "clear_guidance", scope: { kind: "course", ref: COURSE_ID } }
    }),
    (error) => error.code === "course_service_unavailable"
  );
});

test("Fontes usam RPC owner-only, DTO exato, bind de consulta e teto de 256 KiB", async () => {
  const calls = [];
  const currentSourceId = "source-current";
  const readResult = {
    contract: "aralearn.course-sources.v3",
    bibliographyStyle: "abnt-2025",
    courseId: COURSE_ID,
    courseRevision: 5,
    mode: "catalog",
    query: { sourceId: null, targetId: null, targetKind: null },
    pdfStorage: { uniqueBytes: 0, maxUniqueBytes: 64 * 1024 * 1024 },
    items: [{
      sourceId: "source-a",
      revision: 1,
      status: "active",
      kind: "web_page",
      defaultRoles: ["technical_conceptual"], citationMode: "manual", bibliographic: createEmptyCourseSourceBibliographicMetadata(),
      title: "Fonte A",
      authors: [{ literal: "Autoria" }],
      publicationDate: "2026",
      identifier: null,
      language: "pt-BR",
      citationText: "Fonte A, 2026.",
      url: "https://example.test/fonte-a",
      editionOrVersion: null,
      origin: "external",
      availability: "open_access",
      verificationStatus: "author_verified",
      studyVisibility: "citation_and_link",
      publicFileAccess: "inherit",
      anchorCount: 0,
      createdAt: "2026-08-17T10:00:00Z"
    }],
    nextCursor: null
  };
  const changeResult = {
    contract: "aralearn.course-source-change.v1",
    courseId: COURSE_ID,
    courseRevision: 6,
    requestId: "request-source-0001",
    idempotent: false,
    changed: true,
    change: { type: "retire_source", subjectId: currentSourceId, revision: 2 }
  };
  const value = adapter(async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push({ name: url.split("/").at(-1), payload });
    if (url.endsWith("/get_owned_course_sources_for_actor_v1")) return json(readResult);
    if (url.endsWith("/execute_course_source_command_for_actor_v1")) {
      return json(changeResult);
    }
    assert.fail(`RPC inesperado: ${url}`);
  });

  const read = await value.getCourseSources({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    expectedRevision: 5,
    mode: "catalog"
  });
  assert.equal(read.items[0].sourceId, "source-a");
  assert.deepEqual(calls[0].payload, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_expected_revision: 5,
    p_mode: "catalog",
    p_source_id: null,
    p_target_kind: null,
    p_target_id: null,
    p_cursor: null,
    p_limit: 10
  });

  let contextualPayload = null;
  const contextualResult = {
    ...readResult,
    mode: "source",
    query: {
      sourceId: currentSourceId,
      targetKind: "study_unit",
      targetId: "unit-a"
    },
    items: [],
    nextCursor: null
  };
  const contextualValue = adapter(async (_url, init) => {
    contextualPayload = JSON.parse(init.body);
    return json(contextualResult);
  });
  assert.deepEqual(await contextualValue.getCourseSources({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    expectedRevision: 5,
    mode: "source",
    sourceId: currentSourceId,
    targetKind: "study_unit",
    targetId: "unit-a"
  }), contextualResult);
  assert.deepEqual(contextualPayload, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_expected_revision: 5,
    p_mode: "source",
    p_source_id: currentSourceId,
    p_target_kind: "study_unit",
    p_target_id: "unit-a",
    p_cursor: null,
    p_limit: 1
  });

  const changed = await value.executeCourseSourceCommand({
    principal: { actorId: USER_ID, authenticationKind: "oauth" },
    courseId: COURSE_ID,
    requestId: "request-source-0001",
    expectedCourseRevision: 5,
    command: {
      type: "retire_source",
      sourceId: currentSourceId,
      expectedSourceRevision: 1
    }
  });
  assert.equal(changed.courseRevision, 6);
  assert.equal(calls[1].payload.p_channel, "mcp");
  assert.deepEqual(calls[1].payload.p_command, {
    type: "retire_source",
    sourceId: currentSourceId,
    expectedSourceRevision: 1
  });

  let linkedPayload = null;
  const linkedValue = adapter(async (_url, init) => {
    linkedPayload = JSON.parse(init.body);
    return json({
      ...changeResult,
      requestId: "request-source-links-1",
      change: { type: "set_target_sources", subjectId: "unit-a", targetVersion: 2 }
    });
  });
  const currentLinks = [{
    sourceId: currentSourceId,
    linkId: currentSourceId, roles: [], occurrences: [],
    relation: "supported_by",
    anchors: [{ anchorId: "anchor-a" }]
  }];
  await linkedValue.executeCourseSourceCommand({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-source-links-1",
    expectedCourseRevision: 5,
    command: {
      type: "set_target_sources",
      targetKind: "study_unit",
      targetId: "unit-a",
      expectedTargetVersion: 2,
      sourceLinks: currentLinks
    }
  });
  assert.deepEqual(linkedPayload.p_command.sourceLinks, currentLinks);

  const mismatchedTargetVersion = adapter(async () => json({
    ...changeResult,
    requestId: "request-source-links-2",
    change: { type: "set_target_sources", subjectId: "unit-a", targetVersion: 3 }
  }));
  await assert.rejects(
    () => mismatchedTargetVersion.executeCourseSourceCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId: "request-source-links-2",
      expectedCourseRevision: 5,
      command: {
        type: "set_target_sources",
        targetKind: "study_unit",
        targetId: "unit-a",
        expectedTargetVersion: 2,
        sourceLinks: currentLinks
      }
    }),
    (error) => error.code === "course_service_unavailable"
  );

  for (const spoofed of [
    { ...readResult, courseId: USER_ID },
    { ...readResult, query: { sourceId: "source-a", targetKind: null, targetId: null } },
    { ...readResult, items: [{ ...readResult.items[0], actorId: USER_ID }] },
    { ...readResult, nextCursor: "source:cursor" }
  ]) {
    const invalid = adapter(async () => json(spoofed));
    await assert.rejects(
      () => invalid.getCourseSources({
        principal: { actorId: USER_ID },
        courseId: COURSE_ID,
        expectedRevision: 5,
        mode: "catalog"
      }),
      (error) => error.status === 503 && error.code === "course_service_unavailable"
    );
  }

  const oversized = adapter(async () => json({ payload: "x".repeat(270_000) }));
  await assert.rejects(
    () => oversized.getCourseSources({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      expectedRevision: 5,
      mode: "catalog"
    }),
    (error) => error.status === 413 && error.code === "course_sources_response_too_large"
  );

  await assert.rejects(
    () => value.executeCourseSourceCommand({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      requestId: "request-source-bad-1",
      expectedCourseRevision: 5,
      command: {
        type: "retire_source",
        sourceId: "source-a",
        expectedSourceRevision: 1,
        actorId: USER_ID
      }
    }),
    (error) => error.status === 422 && error.code === "invalid_course_source_command"
  );

  const spoofedChange = adapter(async () => json({
    ...changeResult,
    change: { ...changeResult.change, subjectId: "source-other" }
  }));
  await assert.rejects(
    () => spoofedChange.executeCourseSourceCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId: "request-source-0001",
      expectedCourseRevision: 5,
      command: {
        type: "retire_source",
        sourceId: currentSourceId,
        expectedSourceRevision: 1
      }
    }),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
});

test("comando de Fontes traduz a recusa de capacidade e de orçamento de Âncoras", async () => {
  const command = {
    type: "save_anchor",
    anchorId: "anchor-capacity",
    sourceId: "source-a",
    sourceRevision: 1,
    expectedAnchorRevision: 0,
    selector: { kind: "page_range", startPage: 1, endPage: 1 },
    contentHash: null,
    humanLocator: "Página 1",
    verificationExcerpt: null
  };
  // As respostas e as mensagens abaixo são as do produtor real (23514). O
  // PostgREST devolve a classe 23 com HTTP 400; o mapeamento de domínio precisa
  // olhar o código e a mensagem, não o transporte.
  const cases = [
    {
      message: "Esta revisão de Fonte já usa 64 identidades de Âncora, o máximo aceito. Reaproveite as âncoras existentes: revisar um localizador já usado não consome capacidade e nenhuma âncora precisa ser removida.",
      expected: { status: 409, code: "course_source_anchor_capacity_reached" }
    },
    {
      message: "As âncoras desta revisão de Fonte somam mais de 128 KiB, o orçamento aceito. Revise os trechos de conferência redundantes; a localização das âncoras já usadas permanece.",
      expected: { status: 413, code: "course_source_anchor_budget_exceeded" }
    }
  ];
  for (const current of cases) {
    const calls = [];
    const value = adapter(async (url, init) => {
      calls.push({ url, method: init.method, body: JSON.parse(init.body) });
      return json({ code: "23514", message: current.message }, 400);
    });
    await assert.rejects(
      () => value.executeCourseSourceCommand({
        principal: { actorId: USER_ID, authenticationKind: "application" },
        courseId: COURSE_ID,
        requestId: "request-source-anchor-1",
        expectedCourseRevision: 5,
        command
      }),
      (error) => error.status === current.expected.status &&
        error.code === current.expected.code &&
        error.message === current.message
    );
    assert.doesNotMatch(current.message, /divida a Fonte|duplicar a Fonte|duplicar o PDF|recicle/iu);
    assert.equal(calls.length, 1, "a escrita recusada não é repetida");
    assert.equal(calls[0].method, "POST");
    assert.match(calls[0].url, /\/rest\/v1\/rpc\/execute_course_source_command_for_actor_v1$/u);
    assert.equal(calls[0].body.p_channel, "application");
    assert.equal(calls[0].body.p_request_id, "request-source-anchor-1");
    assert.deepEqual(calls[0].body.p_command, command);
  }
});

test("ingestão server-side deriva identidade, sela o PDF e preserva lacunas bibliográficas", async () => {
  const pdfBytes = syntheticPdf("save-new");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const storagePath = `${COURSE_ID}/${contentHash}.pdf`;
  const calls = [];
  let derivedSourceId = null;
  const value = adapter(async (url, init) => {
    const isStorageUpload = init.method === "POST" &&
      url.includes("/storage/v1/object/course-source-pdfs/");
    const body = isStorageUpload || init.body == null ? init.body : JSON.parse(init.body);
    calls.push({ url, init, body });
    if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
      derivedSourceId = body.p_source_intent.sourceId;
      return json({
        contract: "aralearn.course-source-pdf-ingestion-preparation.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-ingest-save-1",
        sourceId: derivedSourceId,
        sourceRevision: 1,
        attachment: {
          contentHash,
          byteSize: pdfBytes.byteLength,
          mediaType: "application/pdf",
          storagePath
        },
        uploadRequired: true,
        alreadyLinked: false
      });
    }
    if (isStorageUpload) return json({ Key: storagePath });
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: {
          "Content-Length": String(pdfBytes.byteLength),
          "Content-Type": "application/pdf"
        }
      });
    }
    if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
      assert.deepEqual(body.p_source_intent.source.authors, []);
      assert.equal(body.p_source_intent.source.publicationDate, null);
      assert.equal(body.p_source_intent.source.identifier, null);
      assert.equal(body.p_source_intent.source.url, null);
      return json({
        contract: "aralearn.course-source-pdf-ingestion.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-ingest-save-1",
        idempotent: false,
        changed: true,
        change: { type: "ingest_pdf", subjectId: derivedSourceId, revision: 1 },
        source: {
          sourceId: derivedSourceId,
          sourceRevision: 1,
          bibliographyChanged: true
        },
        attachment: body.p_attachment,
        stored: true
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  const result = await value.ingestCourseSourcePdf({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-save-1",
    sourceIntent: {
      mode: "save",
      sourceId: null,
      expectedSourceRevision: 0,
      source: pdfSourceDocument()
    },
    bytes: pdfBytes.buffer,
    mediaType: "application/pdf"
  });
  assert.equal(result.stored, true);
  assert.equal(result.courseRevision, 6);
  assert.match(derivedSourceId, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  const upload = calls.find(({ url, init }) => init.method === "POST" &&
    url.includes("/storage/v1/object/course-source-pdfs/"));
  assert(upload);
  assert.deepEqual(new Uint8Array(upload.body), pdfBytes);
  assert.equal(new Headers(upload.init.headers).get("content-type"), "application/pdf");
  assert.equal(new Headers(upload.init.headers).get("x-upsert"), "false");
  assert.equal(new Headers(upload.init.headers).get("apikey"), "sb_secret_test");
  assert.match(upload.url, new RegExp(`${COURSE_ID}/${contentHash}\\.pdf$`, "u"));
});

test("adapter recupera recibo de ingestão pelo arquivo público e reverifica o PDF privado", async () => {
  const pdfBytes = syntheticPdf("receipt");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const storagePath = `${COURSE_ID}/${contentHash}.pdf`;
  const fileIdentity = {
    fileId: "file-adapter-receipt-0001",
    fileName: "edital.pdf",
    mediaType: "application/pdf"
  };
  const calls = [];
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, method: init.method, body });
    if (url.endsWith("/get_course_source_pdf_ingestion_receipt_for_actor_v1")) {
      assert.deepEqual(body.p_file_identity, fileIdentity);
      return json({
        contract: "aralearn.course-source-pdf-ingestion.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-ingest-receipt-1",
        idempotent: true,
        changed: true,
        change: { type: "ingest_pdf", subjectId: "source-pdf", revision: 2 },
        source: {
          sourceId: "source-pdf",
          sourceRevision: 2,
          bibliographyChanged: false
        },
        attachment: {
          contentHash,
          byteSize: pdfBytes.byteLength,
          mediaType: "application/pdf",
          storagePath
        },
        stored: true
      });
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: {
          "Content-Length": String(pdfBytes.byteLength),
          "Content-Type": "application/pdf"
        }
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  const result = await value.getCourseSourcePdfIngestionReceipt({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-receipt-1",
    sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
    fileIdentity
  });
  assert.equal(result.idempotent, true);
  assert.equal(result.stored, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, "GET");
});

test("recibo de Fonte nova aceita uma revisão única e rejeita a contagem dupla antiga", async () => {
  const pdfBytes = syntheticPdf("new-source-receipt");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const storagePath = `${COURSE_ID}/${contentHash}.pdf`;
  const sourceId = "source-new-receipt";
  const requestId = "request-ingest-new-receipt-1";
  const sourceIntent = {
    mode: "save",
    sourceId,
    expectedSourceRevision: 0,
    source: pdfSourceDocument()
  };
  const fileIdentity = {
    fileId: "file-new-source-receipt-0001",
    fileName: "edital.pdf",
    mediaType: "application/pdf"
  };
  const receipt = (courseRevision) => ({
    contract: "aralearn.course-source-pdf-ingestion.v1",
    courseId: COURSE_ID,
    courseRevision,
    requestId,
    idempotent: true,
    changed: true,
    change: { type: "ingest_pdf", subjectId: sourceId, revision: 1 },
    source: { sourceId, sourceRevision: 1, bibliographyChanged: true },
    attachment: {
      contentHash,
      byteSize: pdfBytes.byteLength,
      mediaType: "application/pdf",
      storagePath
    },
    stored: true
  });
  const input = {
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId,
    sourceIntent,
    fileIdentity
  };

  const valid = adapter(async (url) => {
    if (url.endsWith("/get_course_source_pdf_ingestion_receipt_for_actor_v1")) {
      return json(receipt(6));
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: { "Content-Length": String(pdfBytes.byteLength) }
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  assert.equal((await valid.getCourseSourcePdfIngestionReceipt(input)).courseRevision, 6);

  let storageReads = 0;
  const doubleCounted = adapter(async (url) => {
    if (url.endsWith("/get_course_source_pdf_ingestion_receipt_for_actor_v1")) {
      return json(receipt(7));
    }
    storageReads += 1;
    assert.fail(`A revisão inválida não pode alcançar o Storage: ${url}`);
  });
  await assert.rejects(
    () => doubleCounted.getCourseSourcePdfIngestionReceipt(input),
    (error) => error.status === 409 && error.code === "course_source_pdf_write_uncertain" &&
      /pode ter sido concluída/iu.test(error.message)
  );
  assert.equal(storageReads, 0);
});

test("reanexo idempotente reutiliza o mesmo objeto e caminho", async () => {
  const pdfBytes = syntheticPdf("reattach-removed-inherited");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const originCourseId = COURSE_ID;
  const storagePath = `${originCourseId}/${contentHash}.pdf`;
  const calls = [];
  const value = adapter(async (url, init) => {
    const isUpload = init.method === "POST" &&
      url.includes("/storage/v1/object/course-source-pdfs/");
    const body = isUpload || init.body == null ? init.body : JSON.parse(init.body);
    calls.push({ url, method: init.method, body });
    if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-pdf-ingestion-preparation.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-ingest-reattach-1",
        sourceId: "source-pdf",
        sourceRevision: 2,
        attachment: {
          contentHash,
          byteSize: pdfBytes.byteLength,
          mediaType: "application/pdf",
          storagePath
        },
        uploadRequired: true,
        alreadyLinked: true
      });
    }
    if (isUpload) {
      assert.equal(url.endsWith(`/course-source-pdfs/${storagePath}`), true);
      return json({ Key: storagePath });
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      assert.equal(url.endsWith(`/course-source-pdfs/${storagePath}`), true);
      return new Response(pdfBytes, {
        headers: { "Content-Length": String(pdfBytes.byteLength) }
      });
    }
    if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
      assert.equal(body.p_attachment.storagePath, storagePath);
      return json({
        contract: "aralearn.course-source-pdf-ingestion.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-ingest-reattach-1",
        idempotent: false,
        changed: true,
        change: { type: "ingest_pdf", subjectId: "source-pdf", revision: 2 },
        source: {
          sourceId: "source-pdf",
          sourceRevision: 2,
          bibliographyChanged: false
        },
        attachment: body.p_attachment,
        stored: true
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  const result = await value.ingestCourseSourcePdf({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-reattach-1",
    sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
    bytes: pdfBytes,
    mediaType: "application/pdf"
  });
  assert.equal(result.stored, true);
  assert.equal(calls.filter(({ url }) =>
    url.includes("/storage/v1/object/course-source-pdfs/")).length, 1);
});

test("ingestão recusa mídia e estrutura inválidas antes de acessar Supabase", async () => {
  let calls = 0;
  const value = adapter(async () => {
    calls += 1;
    assert.fail("PDF inválido não pode acessar o Supabase.");
  });
  const input = {
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-invalid-1",
    sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
    bytes: syntheticPdf("invalid"),
    mediaType: "application/pdf"
  };
  await assert.rejects(
    () => value.ingestCourseSourcePdf({ ...input, mediaType: "text/plain" }),
    (error) => error.status === 422 && error.code === "invalid_course_source_pdf"
  );
  await assert.rejects(
    () => value.ingestCourseSourcePdf({
      ...input,
      requestId: "request-ingest-invalid-2",
      bytes: new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
    }),
    (error) => error.status === 422 && error.code === "invalid_course_source_pdf"
  );
  await assert.rejects(
    () => value.ingestCourseSourcePdf({
      ...input,
      requestId: "request-ingest-invalid-3",
      bytes: new Uint8Array()
    }),
    (error) => error.status === 422 && error.code === "invalid_course_source_pdf"
  );
  assert.equal(calls, 0);
});

test("ingestão traduz cota e limite de anexos em mensagens humanas", async () => {
  const cases = [{
    message: "A cota de 64 MiB de PDFs únicos do Curso seria excedida.",
    code: "course_source_pdf_quota_exceeded",
    pattern: /cota de 64 MiB/iu
  }, {
    message: "Uma revisão de Fonte aceita no máximo oito anexos PDF.",
    code: "course_source_pdf_attachment_limit",
    pattern: /máximo de oito PDFs/iu
  }];
  for (const [index, current] of cases.entries()) {
    const pdfBytes = syntheticPdf(`limit-${index}`);
    const value = adapter(async (url) => {
      if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
        return json({ code: "23514", message: current.message }, 400);
      }
      if (url.endsWith("/cancel_course_source_pdf_ingestion_for_actor_v1")) {
        return json(true);
      }
      assert.fail(`Requisição inesperada: ${url}`);
    });
    await assert.rejects(
      () => value.ingestCourseSourcePdf({
        principal: { actorId: USER_ID, authenticationKind: "application" },
        courseId: COURSE_ID,
        expectedCourseRevision: 5,
        requestId: `request-ingest-limit-${index + 1}`,
        sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
        bytes: pdfBytes,
        mediaType: "application/pdf"
      }),
      (error) => error.status === 413 && error.code === current.code &&
        current.pattern.test(error.message),
      current.code
    );
  }
});

test("conflito de upload é deduplicação binária e ainda exige verificação e vínculo", async () => {
  const pdfBytes = syntheticPdf("dedup");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const attachment = {
    contentHash,
    byteSize: pdfBytes.byteLength,
    mediaType: "application/pdf",
    storagePath: `${COURSE_ID}/${contentHash}.pdf`
  };
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, method: init.method });
    if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-pdf-ingestion-preparation.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-ingest-dedup-1",
        sourceId: "source-pdf",
        sourceRevision: 2,
        attachment,
        uploadRequired: true,
        alreadyLinked: false
      });
    }
    if (init.method === "POST" && url.includes("/storage/v1/object/course-source-pdfs/")) {
      return json({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }, 409);
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: { "Content-Length": String(pdfBytes.byteLength) }
      });
    }
    if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-pdf-ingestion.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-ingest-dedup-1",
        idempotent: false,
        changed: true,
        change: { type: "ingest_pdf", subjectId: "source-pdf", revision: 2 },
        source: {
          sourceId: "source-pdf",
          sourceRevision: 2,
          bibliographyChanged: false
        },
        attachment,
        stored: true
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const result = await value.ingestCourseSourcePdf({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-dedup-1",
    sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
    bytes: pdfBytes,
    mediaType: "application/pdf"
  });
  assert.equal(result.stored, true);
  assert.equal(calls.some(({ method }) => method === "DELETE"), false);
  assert.equal(calls.filter(({ url }) =>
    url.includes("/storage/v1/object/authenticated/course-source-pdfs/")).length, 2);
});

test("upload ambíguo relê preflight e objeto antes de finalizar", async () => {
  const pdfBytes = syntheticPdf("uncertain");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const attachment = {
    contentHash,
    byteSize: pdfBytes.byteLength,
    mediaType: "application/pdf",
    storagePath: `${COURSE_ID}/${contentHash}.pdf`
  };
  let preparations = 0;
  let uploadAttempts = 0;
  const value = adapter(async (url, init) => {
    if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
      preparations += 1;
      return json({
        contract: "aralearn.course-source-pdf-ingestion-preparation.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-ingest-uncertain-1",
        sourceId: "source-pdf",
        sourceRevision: 2,
        attachment,
        uploadRequired: preparations === 1,
        alreadyLinked: false
      });
    }
    if (init.method === "POST" && url.includes("/storage/v1/object/course-source-pdfs/")) {
      uploadAttempts += 1;
      throw new TypeError("resposta perdida após o envio");
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: { "Content-Length": String(pdfBytes.byteLength) }
      });
    }
    if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-pdf-ingestion.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-ingest-uncertain-1",
        idempotent: false,
        changed: true,
        change: { type: "ingest_pdf", subjectId: "source-pdf", revision: 2 },
        source: {
          sourceId: "source-pdf",
          sourceRevision: 2,
          bibliographyChanged: false
        },
        attachment,
        stored: true
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const result = await value.ingestCourseSourcePdf({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-uncertain-1",
    sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
    bytes: pdfBytes,
    mediaType: "application/pdf"
  });
  assert.equal(result.stored, true);
  assert.equal(preparations, 2);
  assert.equal(uploadAttempts, 1);
});

test("replay pós-timeout recupera receipt e o mesmo caminho antes de confirmar stored", async () => {
  const pdfBytes = syntheticPdf("replay");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const storageOriginCourseId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const inheritedAttachment = {
    contentHash,
    byteSize: pdfBytes.byteLength,
    mediaType: "application/pdf",
    storagePath: `${storageOriginCourseId}/${contentHash}.pdf`
  };
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push(url);
    if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
      return json({ code: "PT409", message: "O Curso mudou." }, 409);
    }
    if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
      const body = JSON.parse(init.body);
      assert.deepEqual(body.p_attachment, {
        contentHash,
        byteSize: pdfBytes.byteLength,
        mediaType: "application/pdf",
        storagePath: `${COURSE_ID}/${contentHash}.pdf`
      });
      return json({
        contract: "aralearn.course-source-pdf-ingestion.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-ingest-replay-1",
        idempotent: true,
        changed: false,
        change: null,
        source: {
          sourceId: "source-pdf",
          sourceRevision: 2,
          bibliographyChanged: false
        },
        attachment: inheritedAttachment,
        stored: true
      });
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: { "Content-Length": String(pdfBytes.byteLength) }
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const result = await value.ingestCourseSourcePdf({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-ingest-replay-1",
    sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
    bytes: pdfBytes,
    mediaType: "application/pdf"
  });
  assert.equal(result.idempotent, true);
  assert.equal(calls.length, 3);
  assert.equal(calls.filter((url) =>
    url.includes("/storage/v1/object/authenticated/course-source-pdfs/")).length, 1);
  assert.equal(calls.some((url) => url.endsWith(
    `/course-source-pdfs/${storageOriginCourseId}/${contentHash}.pdf`
  )), true);
});

test("receipt com objeto ausente ou corrompido vira escrita incerta não repetível", async () => {
  const cases = [
    { label: "ausente", objectResponse: () => new Response(null, { status: 404 }) },
    {
      label: "corrompido",
      objectResponse: () => {
        const bytes = syntheticPdf("outro-binario");
        return new Response(bytes, {
          headers: { "Content-Length": String(bytes.byteLength) }
        });
      }
    }
  ];
  for (const current of cases) {
    const pdfBytes = syntheticPdf(`replay-${current.label}`);
    const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
    const requestId = `request-ingest-replay-${current.label}`;
    const attachment = {
      contentHash,
      byteSize: pdfBytes.byteLength,
      mediaType: "application/pdf",
      storagePath: `${COURSE_ID}/${contentHash}.pdf`
    };
    let cancels = 0;
    const value = adapter(async (url) => {
      if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
        return json({ code: "PT409", message: "O Curso mudou." }, 409);
      }
      if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
        return json({
          contract: "aralearn.course-source-pdf-ingestion.v1",
          courseId: COURSE_ID,
          courseRevision: 6,
          requestId,
          idempotent: true,
          changed: true,
          change: { type: "ingest_pdf", subjectId: "source-pdf", revision: 2 },
          source: {
            sourceId: "source-pdf",
            sourceRevision: 2,
            bibliographyChanged: false
          },
          attachment,
          stored: true
        });
      }
      if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
        return current.objectResponse();
      }
      if (url.endsWith("/cancel_course_source_pdf_ingestion_for_actor_v1")) {
        cancels += 1;
        return json(true);
      }
      assert.fail(`Requisição inesperada em ${current.label}: ${url}`);
    });
    await assert.rejects(
      () => value.ingestCourseSourcePdf({
        principal: { actorId: USER_ID, authenticationKind: "application" },
        courseId: COURSE_ID,
        expectedCourseRevision: 5,
        requestId,
        sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
        bytes: pdfBytes,
        mediaType: "application/pdf"
      }),
      (error) => error.status === 409 &&
        error.code === "course_source_pdf_write_uncertain" &&
        /pode ter sido concluída/iu.test(error.message),
      current.label
    );
    assert.equal(cancels, 1, current.label);
  }
});

test("falha após upload cancela a intent e deixa o órfão para a manutenção", async () => {
  const pdfBytes = syntheticPdf("residual-maintenance");
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex");
  const attachment = {
    contentHash,
    byteSize: pdfBytes.byteLength,
    mediaType: "application/pdf",
    storagePath: `${COURSE_ID}/${contentHash}.pdf`
  };
  let uploads = 0;
  let cancels = 0;
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, method: init.method });
    if (url.endsWith("/prepare_course_source_pdf_ingestion_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-pdf-ingestion-preparation.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        requestId: "request-ingest-residual-1",
        sourceId: "source-pdf",
        sourceRevision: 2,
        attachment,
        uploadRequired: true,
        alreadyLinked: false
      });
    }
    if (init.method === "POST" && url.includes("/storage/v1/object/course-source-pdfs/")) {
      uploads += 1;
      return json({ Key: attachment.storagePath });
    }
    if (url.includes("/storage/v1/object/authenticated/course-source-pdfs/")) {
      return new Response(pdfBytes, {
        headers: { "Content-Length": String(pdfBytes.byteLength) }
      });
    }
    if (url.endsWith("/ingest_course_source_pdf_for_actor_v1")) {
      return json({ code: "XX000", message: "falha após upload" }, 500);
    }
    if (url.endsWith("/cancel_course_source_pdf_ingestion_for_actor_v1")) {
      cancels += 1;
      return json(true);
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  await assert.rejects(
    () => value.ingestCourseSourcePdf({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      expectedCourseRevision: 5,
      requestId: "request-ingest-residual-1",
      sourceIntent: { mode: "existing", sourceId: "source-pdf", sourceRevision: 2 },
      bytes: pdfBytes,
      mediaType: "application/pdf"
    }),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
  assert.equal(uploads, 1);
  assert.equal(cancels, 1);
  assert.equal(calls.some(({ method }) => method === "DELETE"), false);
  assert.equal(calls.some(({ url }) =>
    url.endsWith("/can_compensate_course_source_pdf_ingestion_for_actor_v1")), false);
});

test("Adapter assina somente download autorizado da Fonte exata", async () => {
  const contentHash = "a".repeat(64);
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, body: init.body == null ? null : JSON.parse(init.body) });
    if (url.endsWith("/rpc/get_course_source_pdf_download_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-pdf-download.v1",
        courseId: COURSE_ID,
        courseRevision: 5,
        sourceId: "source-pdf",
        sourceRevision: 2,
        storageOriginCourseId: COURSE_ID,
        attachment: {
          contentHash,
          byteSize: 1024,
          mediaType: "application/pdf",
          storagePath: `${COURSE_ID}/${contentHash}.pdf`,
          createdAt: "2026-08-20T12:00:00.000Z"
        }
      });
    }
    if (url.includes("/storage/v1/object/sign/course-source-pdfs/")) {
      return json({ signedURL: `/object/sign/course-source-pdfs/${COURSE_ID}/${contentHash}.pdf?token=sealed` });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const downloaded = await value.getCourseSourcePdfDownload({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    expectedRevision: 5,
    sourceId: "source-pdf",
    sourceRevision: 2,
    contentHash
  });
  assert.equal(downloaded.contract, "aralearn.course-source-pdf-download.v2");
  assert.deepEqual(downloaded.attachment, { contentHash, byteSize: 1024, mediaType: "application/pdf" });
  assert.equal("storageOriginCourseId" in downloaded, false);
  assert.equal("storagePath" in downloaded.attachment, false);
  assert.match(downloaded.signedUrl, /token=sealed/u);
  assert.equal(new URL(downloaded.signedUrl).searchParams.has("download"), false);
  assert.deepEqual(calls[0].body, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_expected_course_revision: 5,
    p_source_id: "source-pdf",
    p_source_revision: 2,
    p_content_hash: contentHash
  });
});

function recoveryInput() {
  return {
    principal: { actorId: USER_ID, authenticationKind: "application" },
    sourceCourseId: COURSE_ID,
    requestId: "recover-original-request-0001",
    expectedSourceCourseRevision: 3,
    expectedStudyUnitVersion: 2,
    didacticMicrosequenceId: "micro-a",
    studyUnit: { id: "study-a", position: 1, title: "Rascunho guardado", role: "theory",
      content: [{ id: "paragraph-a", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Conteúdo preservado." } }],
      response: null, feedback: [], topics: [] },
    applicationOrigin: "manual"
  };
}

function recoveryReceipt(overrides = {}) {
  return {
    contract: "aralearn.owned-course-copy-recovery.v1", status: "confirmed",
    sourceCourseId: COURSE_ID, targetCourseId: OTHER_COURSE_ID,
    currentCourseRevision: 8, currentStudyUnitVersion: null,
    studyUnitId: "study-a", initialCourseRevision: 2, initialStudyUnitVersion: 1,
    applicationOrigin: "manual", confirmedAt: "2026-09-05T12:00:00.000Z",
    ...overrides
  };
}

test("recuperação consulta apenas a prova original sem repetir o writer nem reconstruir a composição", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    assert.match(url, /\/rpc\/recover_owned_course_copy_for_actor_v1$/u);
    return json(recoveryReceipt());
  });
  const input = recoveryInput();
  const result = await value.recoverOwnedCourseCopy(input);
  assert.deepEqual(result, recoveryReceipt());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.p_request_id, input.requestId);
  assert.equal(calls[0].body.p_actor_id, USER_ID);
  assert.equal(calls[0].body.p_expected_source_revision, 3);
  assert.equal(calls[0].body.p_expected_study_unit_version, 2);
  assert.equal(calls[0].body.p_application_origin, "manual");
  assert.equal(calls[0].body.p_upsert.entityId, input.studyUnit.id);
  assert.deepEqual(calls[0].body.p_upsert.content.content, input.studyUnit.content);
});

test("recuperação rejeita recibos incompatíveis e não converte ambiguidade em curso confirmado", async (context) => {
  const variants = [
    ["curso origem divergente", { sourceCourseId: OTHER_COURSE_ID }],
    ["unidade divergente", { studyUnitId: "other-unit" }],
    ["destino igual à origem", { targetCourseId: COURSE_ID }],
    ["revisão atual anterior à prova", { currentCourseRevision: 1 }],
    ["origem da alteração divergente", { applicationOrigin: "provider_assistance" }],
    ["data ausente", { confirmedAt: null }],
    ["resultado inconclusivo com destino", { status: "unresolved" }],
    ["campo inesperado", { createdCopy: true }]
  ];
  for (const [name, overrides] of variants) {
    await context.test(name, async () => {
      let calls = 0;
      const value = adapter(async () => { calls += 1; return json(recoveryReceipt(overrides)); });
      await assert.rejects(() => value.recoverOwnedCourseCopy(recoveryInput()));
      assert.equal(calls, 1);
    });
  }
  const unresolved = recoveryReceipt({ status: "unresolved", targetCourseId: null,
    currentCourseRevision: null, currentStudyUnitVersion: null, initialCourseRevision: null,
    initialStudyUnitVersion: null, confirmedAt: null });
  const value = adapter(async () => json(unresolved));
  assert.deepEqual(await value.recoverOwnedCourseCopy(recoveryInput()), unresolved);
});

test("leitura de Design da StudyUnit conserva o inventário da Microssequência", async () => {
  let payload = null;
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/get_owned_course_design_for_actor_v3$/u);
    payload = JSON.parse(init.body);
    return json(studyUnitCourseDesignRead());
  });
  const result = await value.getCourseDesign({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    scopeKind: "study_unit",
    scopeRef: "unit-a",
    childLimit: 1,
    childCursor: null
  });
  assert.equal(payload.p_scope_kind, "study_unit");
  assert.equal(payload.p_scope_ref, "unit-a");
  assert.deepEqual(result.targetPlanItems, {
    instructionalAnalysisUnitIds: [PLAN_ID],
    evidenceRequirementIds: [STEP_ID]
  });
});




test("remove_pdf apaga via Storage somente após claim global e confirma a intenção", async () => {
  const contentHash = "a".repeat(64);
  const storagePath = `${COURSE_ID}/${contentHash}.pdf`;
  const calls = [];
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, method: init.method, body });
    if (url.endsWith("/remove_course_source_pdf_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-change.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-source-pdf-remove-1",
        idempotent: false,
        changed: true,
        change: { type: "remove_pdf", subjectId: "source-pdf", revision: 2 }
      });
    }
    if (url.endsWith("/claim_course_source_pdf_delete_for_actor_v1")) {
      return json({ storagePath });
    }
    if (init.method === "DELETE" &&
        url.endsWith("/storage/v1/object/course-source-pdfs")) {
      assert.deepEqual(body, { prefixes: [storagePath] });
      return json([]);
    }
    if (url.endsWith("/complete_course_source_pdf_delete_for_actor_v1")) {
      assert.equal(body.p_storage_path, storagePath);
      return json(true);
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const result = await value.executeCourseSourceCommand({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-source-pdf-remove-1",
    expectedCourseRevision: 5,
    command: {
      type: "remove_pdf",
      sourceId: "source-pdf",
      expectedSourceRevision: 2,
      contentHash
    }
  });
  assert.equal(result.changed, true);
  assert.deepEqual(calls.map(({ method, url }) => [method, url.split("/").at(-1)]), [
    ["POST", "remove_course_source_pdf_for_actor_v1"],
    ["POST", "claim_course_source_pdf_delete_for_actor_v1"],
    ["DELETE", "course-source-pdfs"],
    ["POST", "complete_course_source_pdf_delete_for_actor_v1"]
  ]);

  let storageDelete = false;
  const shared = adapter(async (url, init) => {
    if (url.endsWith("/remove_course_source_pdf_for_actor_v1")) {
      return json({
        contract: "aralearn.course-source-change.v1",
        courseId: COURSE_ID,
        courseRevision: 6,
        requestId: "request-source-pdf-shared-1",
        idempotent: false,
        changed: true,
        change: { type: "remove_pdf", subjectId: "source-pdf", revision: 2 }
      });
    }
    if (url.endsWith("/claim_course_source_pdf_delete_for_actor_v1")) return json(null);
    if (init.method === "DELETE") storageDelete = true;
    assert.fail(`Requisição inesperada: ${url}`);
  });
  await shared.executeCourseSourceCommand({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-source-pdf-shared-1",
    expectedCourseRevision: 5,
    command: {
      type: "remove_pdf",
      sourceId: "source-pdf",
      expectedSourceRevision: 2,
      contentHash
    }
  });
  assert.equal(storageDelete, false);
});

test("retomada por Fonte conclui delete físico pendente com a identidade original", async () => {
  const contentHash = "c".repeat(64);
  const storagePath = `${COURSE_ID}/${contentHash}.pdf`;
  const requestId = "request-source-pdf-pending-1";
  const calls = [];
  let claims = 0;
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, method: init.method, body });
    if (url.endsWith(
      "/claim_pending_course_source_pdf_delete_for_source_for_actor_v1"
    )) {
      claims += 1;
      assert.deepEqual(body, {
        p_actor_id: USER_ID,
        p_course_id: COURSE_ID,
        p_source_id: "source-pdf"
      });
      return json(claims === 1 ? { requestId, storagePath } : null);
    }
    if (init.method === "DELETE" &&
        url.endsWith("/storage/v1/object/course-source-pdfs")) {
      assert.deepEqual(body, { prefixes: [storagePath] });
      return json([]);
    }
    if (url.endsWith("/complete_course_source_pdf_delete_for_actor_v1")) {
      assert.deepEqual(body, {
        p_actor_id: USER_ID,
        p_course_id: COURSE_ID,
        p_request_id: requestId,
        p_storage_path: storagePath
      });
      return json(true);
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });

  const result = await value.resumeCourseSourcePdfDeletes({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    sourceId: "source-pdf"
  });
  assert.deepEqual(result, { deleted: 1 });
  assert.deepEqual(calls.map(({ method, url }) => [method, url.split("/").at(-1)]), [
    ["POST", "claim_pending_course_source_pdf_delete_for_source_for_actor_v1"],
    ["DELETE", "course-source-pdfs"],
    ["POST", "complete_course_source_pdf_delete_for_actor_v1"],
    ["POST", "claim_pending_course_source_pdf_delete_for_source_for_actor_v1"]
  ]);
});


test("normaliza targetPlanItems somente para leitura e rejeita segundo writer", async () => {
  const readFixture = courseDesignRead();
  readFixture.scopeContext = {
    current: { kind: "didactic_microsequence", ref: "micro-a", label: "Micro A" },
    ancestors: [
      { kind: "course", ref: COURSE_ID, label: "Curso" },
      { kind: "module", ref: "module-a", label: "Módulo A" },
      { kind: "lesson", ref: "lesson-a", label: "Lição A" }
    ],
    children: [],
    childCount: 0,
    hasMoreChildren: false,
    nextChildCursor: null
  };
  readFixture.targetPlanItems = {
    instructionalAnalysisUnitIds: [PLAN_ID],
    evidenceRequirementIds: [STEP_ID]
  };
  const calls = [];
  const value = adapter(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (url.endsWith("/rpc/get_owned_course_design_for_actor_v3")) return json(readFixture);
    return json({
      contract: "aralearn.course-design-change.v3",
      courseId: COURSE_ID,
      courseRevision: 6,
      requestId: "request-target-items-0001",
      idempotent: false,
      changed: true,
      change: {
        type: "set_target_plan_items",
        scope: { kind: "didactic_microsequence", ref: "micro-a" },
        parameterId: null
      }
    });
  });
  const read = await value.getCourseDesign({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    scopeKind: "didactic_microsequence",
    scopeRef: "micro-a"
  });
  assert.deepEqual(read.targetPlanItems, readFixture.targetPlanItems);

  const command = {
    type: "set_target_plan_items",
    scope: { kind: "didactic_microsequence", ref: "micro-a" },
    instructionalAnalysisUnitIds: [PLAN_ID],
    evidenceRequirementIds: [STEP_ID]
  };
  await assert.rejects(() => value.applyCourseDesignCommand({
    principal: { actorId: USER_ID, authenticationKind: "oauth" },
    courseId: COURSE_ID,
    requestId: "request-target-items-0001",
    expectedCourseRevision: 5,
    command
  }), (error) => error.code === "invalid_course_design_command");
  assert.equal(calls.length, 1);

  const invalid = structuredClone(readFixture);
  invalid.targetPlanItems.instructionalAnalysisUnitIds.push(PLAN_ID);
  await assert.rejects(
    () => adapter(async () => json(invalid)).getCourseDesign({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      scopeKind: "didactic_microsequence",
      scopeRef: "micro-a"
    }),
    (error) => error.code === "course_service_unavailable"
  );
});

test("prontidão de áudio preserva a causa corrigível sem expor detalhes internos do banco", async () => {
  for (const [databaseCode, message, expectedCode, fragment] of [
    ["PT422", "A faixa 2 precisa de gravação antes de publicar ou compartilhar. private.secret", "course_audio_recording_required", "faixa 2"],
    ["PT422", "O arquivo da faixa 3 não está disponível neste curso. private.secret", "course_audio_file_unavailable", "faixa 3"],
    ["PT422", "O áudio necessário ao estudo não está liberado para o público. Defina a política de acesso aos arquivos antes de publicar.", "course_audio_public_access_required", "acesso público"],
    ["PT409", "Esta gravação ainda compõe o estudo. Substitua ou retire suas faixas antes de remover o arquivo.", "course_audio_in_use", "Substitua ou retire"],
    ["PT422", "private.secret", "invalid_course_command", "dados do Curso"]
  ]) {
    const status = databaseCode === "PT409" ? 409 : 422;
    const value = adapter(async () => json({ code: databaseCode, message }, status));
    await assert.rejects(value.setCourseVisibility({ principal: { actorId: USER_ID }, courseId: COURSE_ID,
      expectedRevision: 1, visibility: "public", publicFileAccess: "restricted", confirmed: true, requestId: "audio-readiness-test" }), error => {
      assert.equal(error.status, status); assert.equal(error.code, expectedCode);
      assert.ok(error.message.includes(fragment)); assert.ok(!error.message.includes("private.secret"));
      return true;
    });
  }
});

test("orçamento do comando instrucional devolve causa própria de tamanho sem expor detalhes internos do banco", async () => {
  const payload = {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_expected_course_revision: 5,
    p_command: { type: "apply_study_unit_configuration", scope: { kind: "didactic_microsequence", ref: "micro-a" },
      expectedPlanVersion: 3, units: [] },
    p_request_id: "command-budget-0001",
    p_request_hash: "a".repeat(64),
    p_channel: "mcp"
  };
  const budgetMessage = "O comando instrucional excede o orçamento de 262144 octetos e nada foi gravado. " +
    "Divida o lote em pedidos menores, preservando o texto de cada unidade.";
  const value = adapter(async () => json({ code: "PT413", message: budgetMessage }, 400));
  await assert.rejects(
    () => value.rpc("apply_course_design_command_for_actor_v3", payload),
    error => {
      assert.equal(error.status, 413);
      assert.equal(error.code, "course_command_too_large");
      assert.match(error.message, /orçamento de 262144 octetos/u);
      assert.match(error.message, /pedidos menores/u);
      return true;
    }
  );
  const unexpected = adapter(async () => json({ code: "PT413", message: "Constraint relacional private.secret" }, 400));
  await assert.rejects(
    () => unexpected.rpc("apply_course_design_command_for_actor_v3", payload),
    error => {
      assert.notEqual(error.code, "course_command_too_large");
      assert.ok(!error.message.includes("private.secret"));
      return true;
    }
  );
});

test("mapa em rascunho recusa a produção com causa específica, sem expor detalhes internos do banco", async () => {
  const value = adapter(async () => json({ code: "23514",
    message: "A producao so pode ser organizada depois da aprovacao do mapa curricular. private.secret" }, 422));
  await assert.rejects(
    () => value.saveCourseAuthoringPart({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      requestId: "map-approval-test",
      expectedCourseRevision: 5,
      expectedPlanVersion: 5,
      part: { partId: null, position: 0, title: "Parte 1", intent: "Exemplo de intenção.",
        progression: ["Primeiro passo"], microsequences: [{ microsequenceId: "micro-a", position: 0 }] }
    }),
    error => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "curricular_map_not_approved");
      assert.match(error.message, /mapa curricular aprovado pela pessoa ou autonomia explícita solicitada para este curso/u);
      assert.ok(!error.message.includes("private.secret"));
      return true;
    }
  );
});

test("dependência curricular ausente recusa com causa recuperável, sem expor detalhes internos do banco", async () => {
  const value = adapter(async (url) => {
    assert.match(url, /\/rpc\/materialize_course_authoring_part_for_actor_v2$/u);
    return json({ code: "23514",
      message: "Uma dependencia curricular precisa estar produzida ou integrar o mesmo lote. private.secret" }, 422);
  });
  await assert.rejects(
    () => value.materializeCourseAuthoringPart({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      authoringPartId: PART_ID,
      requestId: "curricular-dependency-test",
      expectedCourseRevision: 5,
      expectedAuthoringPartVersion: 2,
      targetPlanItems: [{ didacticMicrosequenceId: "micro-b", instructionalAnalysisUnitIds: [], evidenceRequirementIds: [] }],
      units: [{ studyUnitId: "unit-b", didacticMicrosequenceId: "micro-b", position: 1, content: { title: "B" } }],
      explanations: [],
      placements: [{ studyUnitId: "unit-b", didacticMicrosequenceId: "micro-b", position: 1 }],
      complete: false
    }),
    error => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "curricular_dependency_not_produced");
      assert.match(error.message, /Produza essa dependência antes ou inclua as duas no mesmo pedido/u);
      assert.ok(!/23514|private\.secret|materialize_course_authoring_part/u.test(error.message));
      return true;
    }
  );
});

test("leitura de Fontes traduz PT409 sem repetir a revisão desatualizada", async () => {
  let sourceCalls = 0;
  const value = adapter(async (url, init) => {
    sourceCalls += 1;
    assert.match(url, /\/rpc\/get_owned_course_sources_for_actor_v1$/u);
    assert.equal(JSON.parse(init.body).p_expected_revision, 5);
    return json({ code: "PT409", message: "private.source-revision" }, 409);
  }, { attempts: 3 });

  await assert.rejects(
    () => value.getCourseSources({
      principal: { actorId: USER_ID },
      courseId: COURSE_ID,
      expectedRevision: 5,
      mode: "catalog"
    }),
    (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "stale_course_state");
      assert.equal(error.message.includes("private.source-revision"), false);
      return true;
    }
  );
  assert.equal(sourceCalls, 1);
});

test("traduz concorrência do banco sem expor detalhes internos", async () => {
  let concurrencyCalls = 0;
  const value = adapter(async () => {
    concurrencyCalls += 1;
    return json({ code: "40001", message: "private.secret" }, 500);
  });
  await assert.rejects(
    () => value.commitCourseComposition({
      principal: { actorId: USER_ID, authenticationKind: "oauth" },
      courseId: COURSE_ID,
      requestId: "request-change-0001",
      expectedRevision: 2,
      upserts: [],
      deletes: []
    }),
    (error) => error.status === 409 &&
      error.code === "stale_course_state" &&
      !error.message.includes("private.secret")
  );
  assert.equal(concurrencyCalls, 1);

  const requestConflict = adapter(async () => json({
    code: "23514",
    message: "requestId reutilizado com comando incompatível."
  }, 400));
  await assert.rejects(
    () => requestConflict.applyCourseDesignCommand({
      principal: { actorId: USER_ID, authenticationKind: "application" },
      courseId: COURSE_ID,
      requestId: "request-design-conflict",
      expectedCourseRevision: 5,
      command: { type: "clear_guidance", scope: { kind: "course", ref: COURSE_ID } }
    }),
    (error) => error.status === 409 && error.code === "request_id_conflict"
  );
});

test("replay idempotente chega ao receipt mesmo após a revisão avançar", async () => {
  const calls = [];
  const value = adapter(async (url) => {
    calls.push(url);
    if (url.endsWith("/rpc/commit_course_composition_for_actor_v1")) {
      return json({ courseId: COURSE_ID, revision: 3, idempotent: true });
    }
    assert.fail("Replay não deve reler as entidades da revisão anterior.");
  });
  const result = await value.commitCourseComposition({
    principal: { actorId: USER_ID, authenticationKind: "oauth" },
    courseId: COURSE_ID,
    requestId: "request-replay-0001",
    expectedRevision: 2,
    upserts: [{
      entityType: "module",
      entityId: "module-a",
      parentType: null,
      parentId: null,
      position: 0,
      content: { title: "Módulo A" }
    }],
    deletes: []
  });
  assert.equal(result.idempotent, true);
  assert.deepEqual(calls.map((url) => url.split("/").at(-1)), [
    "commit_course_composition_for_actor_v1"
  ]);
});










test("encaminha somente o segmento alterado sem reler a composição integral", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    assert.match(url, /commit_course_composition_for_actor_v1$/u);
    return json({
      courseId: COURSE_ID,
      revision: 3,
      operation: "commit_course_composition",
      createdCount: 0,
      updatedCount: 1,
      upsertedCount: 1,
      deletedCount: 0,
      idempotent: false,
      updatedAt: "2026-08-20T22:45:00.000Z"
    });
  });
  const upserts = [{
    entityType: "module",
    entityId: "module-a",
    parentType: null,
    parentId: null,
    position: 0,
    content: { title: "Módulo A" }
  }];
  const result = await value.commitCourseComposition({
    principal: { actorId: USER_ID, authenticationKind: "oauth" },
    courseId: COURSE_ID,
    requestId: "request-change-segment-0001",
    expectedRevision: 2,
    upserts,
    deletes: [],
    sourceAttributionApplications: []
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body.p_upserts, upserts);
  assert.deepEqual(calls[0].body.p_source_attribution_applications, []);
  assert.equal(calls[0].body.p_channel, "mcp");
  assert.deepEqual(Object.keys(result).sort(), [
    "courseId", "createdCount", "deepLink", "deletedCount", "idempotent",
    "operation", "revision", "updatedAt", "updatedCount", "upsertedCount"
  ]);
});

test("composição da aplicação deriva canal e aceita somente metadado fechado", async () => {
  let rpc = null;
  const sourceLinks = [{
    sourceId: "fonte retirada",
    linkId: "fonte retirada", roles: [], occurrences: [],
    relation: "needs_verification",
    anchors: []
  }];
  const value = adapter(async (url, init) => {
    rpc = { url, body: JSON.parse(init.body) };
    return json({
      courseId: COURSE_ID,
      revision: 5,
      operation: "commit_course_composition",
      createdCount: 0,
      updatedCount: 1,
      upsertedCount: 1,
      deletedCount: 0,
      idempotent: false,
      updatedAt: "2026-08-20T22:45:00.000Z",
      channel: "application",
      applicationOrigin: "manual",
      expectedStudyUnitVersion: 2
    });
  });
  const input = {
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-manual-edit-0001",
    expectedRevision: 4,
    expectedStudyUnitVersion: 2,
    applicationOrigin: "manual",
    upserts: [{
      entityType: "study_unit",
      entityId: "unit-a",
      parentType: "microsequence",
      parentId: "micro-a",
      position: 1,
      content: { title: "Unidade revista" }
    }],
    deletes: [],
    sourceAttributionApplications: [{ studyUnitId: "unit-a", sourceLinks }]
  };

  const result = await value.commitCourseComposition(input);

  assert.match(rpc.url, /commit_course_composition_for_actor_v1$/u);
  assert.equal(rpc.body.p_channel, "application");
  assert.equal(rpc.body.p_application_origin, "manual");
  assert.equal(rpc.body.p_expected_study_unit_version, 2);
  assert.deepEqual(
    rpc.body.p_source_attribution_applications[0].sourceLinks,
    sourceLinks
  );
  assert.equal(result.channel, "application");
  assert.match(result.deepLink, /revisao=5$/u);

  await assert.rejects(
    () => value.commitCourseComposition({ ...input, applicationOrigin: "prompt livre" }),
    (error) => error.code === "invalid_course_composition_origin"
  );
  await assert.rejects(
    () => value.commitCourseComposition({
      ...input,
      principal: { actorId: USER_ID, authenticationKind: "oauth" }
    }),
    (error) => error.code === "invalid_course_composition_origin"
  );
});

test("composição ampla da aplicação preserva o contrato sem metadados focais", async () => {
  let rpc = null;
  const value = adapter(async (url, init) => {
    rpc = { url, body: JSON.parse(init.body) };
    return json({
      courseId: COURSE_ID,
      revision: 3,
      operation: "commit_course_composition",
      createdCount: 1,
      updatedCount: 0,
      upsertedCount: 1,
      deletedCount: 0,
      idempotent: false,
      updatedAt: "2026-08-20T22:45:00.000Z",
      channel: "application",
      applicationOrigin: null,
      expectedStudyUnitVersion: null
    });
  });
  const result = await value.commitCourseComposition({
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    requestId: "request-broad-application-composition-0001",
    expectedRevision: 2,
    upserts: [{
      entityType: "module",
      entityId: "module-a",
      parentType: null,
      parentId: null,
      position: 0,
      content: { title: "Módulo A" }
    }],
    deletes: [],
    sourceAttributionApplications: []
  });

  assert.match(rpc.url, /commit_course_composition_for_actor_v1$/u);
  assert.equal(rpc.body.p_channel, "application");
  assert.equal(rpc.body.p_application_origin, null);
  assert.equal(rpc.body.p_expected_study_unit_version, null);
  assert.equal(result.revision, 3);
});

test("perfil e acesso usam somente os RPCs canônicos para o ator autenticado", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ name: url.split("/").at(-1), payload: JSON.parse(init.body) });
    if (url.endsWith("/get_person_profile_for_actor_v2")) {
      return json({ userId: USER_ID, handle: null });
    }
    if (url.endsWith("/update_person_profile_for_actor_v2")) {
      return json({ userId: USER_ID, handle: "pesquisadora" });
    }
    if (url.endsWith("/list_course_access_for_actor_v3")) {
      return json({ courseId: COURSE_ID, items: [] });
    }
    if (url.endsWith("/manage_course_access_for_actor_v3")) {
      return json({ courseId: COURSE_ID, changed: true });
    }
    assert.fail(`RPC inesperado: ${url}`);
  });
  const principal = { actorId: USER_ID };

  await value.getPersonProfile({ principal });
  await value.updatePersonProfile({ principal, patch: { handle: "pesquisadora" } });
  await value.listCourseAccess({ principal, courseId: COURSE_ID });
  await value.manageCourseAccess({
    principal,
    courseId: COURSE_ID,
    operation: "grant_access",
    handle: "pessoa", targetUserId: USER_ID, canCopy: true,
    confirmed: true,
    requestId: "request-access-0001"
  });
  await value.manageCourseAccess({
    principal,
    courseId: COURSE_ID,
    operation: "revoke_access",
    targetUserId: USER_ID,
    confirmed: true,
    requestId: "request-access-0002"
  });

  assert.deepEqual(calls.map(({ name }) => name), [
    "get_person_profile_for_actor_v2",
    "update_person_profile_for_actor_v2",
    "list_course_access_for_actor_v3",
    "manage_course_access_for_actor_v3",
    "manage_course_access_for_actor_v3"
  ]);
  assert.equal(calls.every(({ payload }) => payload.p_actor_id === USER_ID), true);
  assert.equal(calls[3].payload.p_target_handle, "pessoa");
  assert.equal(calls[3].payload.p_can_copy, true);
  assert.equal(calls[4].payload.p_can_copy, null);
  assert.equal(calls[4].payload.p_target_user_id, USER_ID);
});

test("identificador público ocupado retorna conflito sem expor o erro SQL", async () => {
  const value = adapter(async (url) => {
    assert.match(url, /\/update_person_profile_for_actor_v2$/u);
    return json({ code: "PH409", message: "internal constraint person_handle_unique", details: "private row" }, 400);
  });
  await assert.rejects(() => value.updatePersonProfile({
    principal: { actorId: USER_ID }, patch: { handle: "pesquisadora" }
  }), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, "person_handle_unavailable");
    assert.doesNotMatch(JSON.stringify(error) + error.message, /constraint|private row|PH409/u);
    return true;
  });
});

test("busca de pessoas assina por 60 segundos somente o avatar do resultado autorizado", async () => {
  const avatarObjectKey = `${USER_ID}/${AUDIT_RUN_ID}.webp`;
  const calls = [];
  const value = adapter(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/search_course_access_people_for_actor_v1")) {
      return json({ contract: "aralearn.course-people-search.v1", courseId: COURSE_ID,
        items: [{ userId: USER_ID, handle: "pesquisadora", avatarObjectKey }] });
    }
    assert.ok(url.endsWith(`/storage/v1/object/sign/person-avatars/${avatarObjectKey}`));
    return json({ signedURL: `/object/sign/person-avatars/${avatarObjectKey}?token=sealed` });
  });
  const result = await value.searchCourseAccessPeople({
    principal: { actorId: USER_ID }, courseId: COURSE_ID, query: "pes", limit: 5
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body, { p_actor_id: USER_ID, p_course_id: COURSE_ID, p_query: "pes", p_limit: 5 });
  assert.deepEqual(calls[1].body, { expiresIn: 60 });
  assert.equal(result.items[0].avatarUrl,
    `https://project.example/storage/v1/object/sign/person-avatars/${avatarObjectKey}?token=sealed`);
});

test("rejeição da credencial administrativa no Storage vira indisponibilidade, sem exigir nova sessão", async () => {
  const avatarObjectKey = `${USER_ID}/${AUDIT_RUN_ID}.webp`;
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/search_course_access_people_for_actor_v1")) {
      return json({ contract: "aralearn.course-people-search.v1", courseId: COURSE_ID,
        items: [{ userId: USER_ID, handle: "pesquisadora", avatarObjectKey }] });
    }
    assert.ok(url.endsWith(`/storage/v1/object/sign/person-avatars/${avatarObjectKey}`));
    return json({ code: "PGRST303", message: "JWT issued at future" }, 401);
  });

  await assert.rejects(
    () => value.searchCourseAccessPeople({
      principal: { actorId: USER_ID }, courseId: COURSE_ID, query: "pes", limit: 5
    }),
    (error) => error.status === 503 && error.code === "course_service_unavailable" &&
      !/PGRST|JWT|28000|secret/iu.test(String(error.message))
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.headers.apikey, "sb_secret_test");
});

test("busca recusa resultado divergente antes de assinar qualquer avatar", async (context) => {
  const person = { userId: USER_ID, handle: "pesquisadora", avatarObjectKey: `${USER_ID}/${AUDIT_RUN_ID}.webp` };
  const result = { contract: "aralearn.course-people-search.v1", courseId: COURSE_ID, items: [person] };
  for (const [name, response] of [
    ["curso", { ...result, courseId: OTHER_COURSE_ID }],
    ["proprietário do avatar", { ...result, items: [{ ...person, avatarObjectKey: `${OTHER_COURSE_ID}/${AUDIT_RUN_ID}.webp` }] }],
    ["pessoa fora do prefixo", { ...result, items: [{ ...person, handle: "outra" }] }],
    ["campo privado adicional", { ...result, items: [{ ...person, email: "private@example.test" }] }]
  ]) {
    await context.test(name, async () => {
      let calls = 0;
      const value = adapter(async (url) => {
        calls += 1;
        assert.match(url, /\/search_course_access_people_for_actor_v1$/u);
        return json(response);
      });
      await assert.rejects(() => value.searchCourseAccessPeople({
        principal: { actorId: USER_ID }, courseId: COURSE_ID, query: "pes", limit: 5
      }), (error) => error.status === 503 && error.code === "course_service_unavailable");
      assert.equal(calls, 1);
    });
  }
});

test("ciclo de vida nunca apaga por prefixo PDF que pode permanecer referenciado", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, init, body });
    if (url.endsWith("/rest/v1/rpc/maintain_course_for_actor_v1")) {
      return json({
        contract: "aralearn.course-lifecycle.v1",
        courseId: COURSE_ID,
        operation: "delete_owned_course",
        status: "completed",
        changed: true,
        requestId: "request-delete-course-0001"
      });
    }
    if (url.endsWith("/storage/v1/object/list/course-source-pdfs")) return json([{ name: `${"a".repeat(64)}.pdf` }]);
    assert.fail(`Requisição inesperada: ${url}`);
  });
  assert.deepEqual(await value.maintainCourse({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    operation: "delete_owned_course",
    confirmed: true,
    requestId: "request-delete-course-0001"
  }), {
    contract: "aralearn.course-lifecycle.v1",
    courseId: COURSE_ID,
    operation: "delete_owned_course",
    status: "completed",
    changed: true,
    requestId: "request-delete-course-0001",
    fileCleanupPending: false
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.includes("/storage/v1/object"), false);
  assert.equal(calls.some(call => call.init.method === "DELETE"), false);
});

test("exclusão sem arquivos não inventa limpeza pendente", async () => {
  const value = adapter(async url => {
    if (url.endsWith("/rest/v1/rpc/maintain_course_for_actor_v1")) return json({
      contract: "aralearn.course-lifecycle.v1", courseId: COURSE_ID, operation: "delete_owned_course",
      status: "completed", changed: true, requestId: "delete-empty-course-303"
    });
    if (url.endsWith("/storage/v1/object/list/course-source-pdfs")) return json([]);
    assert.fail(url);
  });
  const result = await value.maintainCourse({ principal: { actorId: USER_ID }, courseId: COURSE_ID,
    operation: "delete_owned_course", confirmed: true, requestId: "delete-empty-course-303" });
  assert.equal(result.fileCleanupPending, false);
});

test("repetição de exclusão já concluída não ganha autoridade sobre Storage órfão", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/rest/v1/rpc/maintain_course_for_actor_v1")) {
      return json({
        contract: "aralearn.course-lifecycle.v1",
        courseId: COURSE_ID,
        operation: "delete_owned_course",
        status: "already_absent",
        changed: false,
        requestId: "request-delete-course-0001"
      });
    }
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const result = await value.maintainCourse({
    principal: { actorId: USER_ID },
    courseId: COURSE_ID,
    operation: "delete_owned_course",
    confirmed: true,
    requestId: "request-delete-course-0001"
  });
  assert.equal(result.status, "already_absent");
  assert.equal(result.fileCleanupPending, false);
  assert.equal(calls.length, 1);
});

test("Manutenção remove somente o objeto revalidado e relê o inventário", async () => {
  const calls = [];
  const objectPath = `${USER_ID}/${AUDIT_RUN_ID}.png`;
  const maintenanceState = {
    contract: "aralearn.current-maintenance.v1",
    role: "administrator",
    retention: { scheduled: true, schedule: "17 3 * * *" },
    inventory: { items: [] }
  };
  const value = adapter(async (url, init) => {
    const body = init.body == null ? null : JSON.parse(init.body);
    calls.push({ url, init, body });
    if (url.endsWith("/authorize_current_orphan_removal_for_actor_v1")) {
      return json({
        contract: "aralearn.current-maintenance-removal.v1",
        classification: "avatar_profile_unlinked",
        bucketId: "person-avatars",
        objectPath,
        authorized: true
      });
    }
    if (url.endsWith("/storage/v1/object/person-avatars")) return json({});
    if (url.endsWith("/complete_current_orphan_removal_for_actor_v1")) return json(true);
    if (url.endsWith("/get_current_maintenance_for_actor_v1")) return json(maintenanceState);
    assert.fail(`Requisição inesperada: ${url}`);
  });
  const result = await value.executeCurrentMaintenance({
    principal: { actorId: USER_ID },
    operation: "remove_orphan_object",
    classification: "avatar_profile_unlinked",
    objectPath,
    confirmed: true
  });
  assert.equal(result.contract, "aralearn.current-maintenance-action.v1");
  assert.equal(result.result.removed, true);
  assert.deepEqual(result.state, maintenanceState);
  assert.deepEqual(calls[1].body, { prefixes: [objectPath] });
  assert.equal(calls[1].init.headers.apikey, "sb_secret_test");
});

test("resolvePrincipal repete a RPC de leitura em 503 transitorio com os mesmos argumentos", async () => {
  const calls = [];
  const value = adapter(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (calls.length === 1) return json({ code: "XX000", message: "indisponivel" }, 503);
    return json({ contract: "aralearn.mcp-oauth-principal.v1", actorId: USER_ID, oauthClientId: MCP_CLIENT_ID });
  }, { attempts: 2, oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } } });
  const principal = await value.resolvePrincipal({ kind: "oauth", credential: "token", resource: MCP_RESOURCE });
  assert.equal(principal.actorId, USER_ID);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.url.endsWith("/rest/v1/rpc/resolve_mcp_oauth_principal_v1")), "sem outra escrita antes da autenticacao");
  assert.deepEqual(calls[0].body, calls[1].body);
});

test("resolvePrincipal repete apos abort de prazo da RPC e conclui", async () => {
  const calls = [];
  let firstAttemptAborted = null;
  const value = adapter(async (url, init) => {
    calls.push(url);
    if (calls.length === 1) {
      await new Promise((resolve) => setTimeout(resolve, 30));
      firstAttemptAborted = init.signal.aborted;
      throw new DOMException("aborted", "AbortError");
    }
    return json({ contract: "aralearn.mcp-oauth-principal.v1", actorId: USER_ID, oauthClientId: MCP_CLIENT_ID });
  }, { attempts: 2, requestTimeoutMs: 5, oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } } });
  const principal = await value.resolvePrincipal({ kind: "oauth", credential: "token", resource: MCP_RESOURCE });
  assert.equal(principal.actorId, USER_ID);
  assert.equal(calls.length, 2);
  assert.equal(firstAttemptAborted, true, "o prazo deve ter abortado a primeira tentativa");
});

test("resolvePrincipal nao repete 403/404 de revogacao e converte em token invalido", async () => {
  for (const setting of [[403, "42501"], [404, "PT404"]]) {
    let calls = 0;
    const value = adapter(async () => { calls += 1; return json({ code: setting[1], message: "revogado" }, setting[0]); },
      { attempts: 3, oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } } });
    await assert.rejects(
      () => value.resolvePrincipal({ kind: "oauth", credential: "token", resource: MCP_RESOURCE }),
      (error) => error.status === 401 && error.code === "invalid_oauth_token"
    );
    assert.equal(calls, 1, "status " + setting[0] + " nao deve ser repetido");
  }
});

test("resolvePrincipal isola 401 do PostgREST da chave administrativa como indisponibilidade repetivel, sem confundir com credencial do usuario", async () => {
  let calls = 0;
  const value = adapter(async () => { calls += 1; return json({ code: "PGRST301", message: "chave rejeitada" }, 401); },
    { attempts: 2, oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } } });
  await assert.rejects(
    () => value.resolvePrincipal({ kind: "oauth", credential: "token", resource: MCP_RESOURCE }),
    (error) => error.status === 503 && error.code === "course_service_unavailable"
  );
  assert.equal(calls, 2, "falha do servico e repetivel dentro do prazo");
});

test("resolvePrincipal respeita o limite de tentativas e o prazo esgotado", async () => {
  let calls = 0;
  const value = adapter(async () => { calls += 1; return json({ code: "XX000", message: "indisponivel" }, 503); },
    { attempts: 3, oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } } });
  await assert.rejects(
    () => value.resolvePrincipal({ kind: "oauth", credential: "token", resource: MCP_RESOURCE }),
    (error) => error.status >= 500
  );
  assert.equal(calls, 3);

  let afterDeadline = 0;
  const expired = adapter(async () => { afterDeadline += 1; return json({}); },
    { oauthJwtVerifier: { async verify() { return protectedMcpClaims(); } } });
  await assert.rejects(
    () => expired.resolvePrincipal({ kind: "oauth", credential: "token", resource: MCP_RESOURCE }, { deadlineAt: Date.now() - 1 }),
    (error) => error.status === 503 && error.code === "service_timeout"
  );
  assert.equal(afterDeadline, 0);
});

test("recuperação da materialização consulta o recibo focal por ator, curso e tentativa", async () => {
  const body = [];
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/get_course_part_materialization_receipt_for_actor_v1$/u);
    body.push(JSON.parse(init.body));
    return json({ contract: "aralearn.course-part-materialization-receipt.v1", status: "confirmed",
      courseId: COURSE_ID, requestId: "materializacao-original-0001",
      result: { contract: "aralearn.course-part-materialization.v1", courseId: COURSE_ID, courseRevision: 8,
        authoringPartId: PART_ID, changed: true, studyUnitCount: 1, idempotent: true } });
  });
  const receipt = await value.getCoursePartMaterializationReceipt({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, requestId: "materializacao-original-0001" });
  assert.equal(receipt.status, "confirmed");
  assert.equal(receipt.result.courseRevision, 8);
  assert.equal(receipt.result.studyUnitCount, 1);
  assert.equal(receipt.result.idempotent, true);
  assert.deepEqual(body, [{ p_actor_id: USER_ID, p_course_id: COURSE_ID,
    p_request_id: "materializacao-original-0001" }]);
});

test("recuperação da materialização preserva estados ausentes e recusa recibo incoerente sem escrever", async () => {
  for (const [status, payload] of [["in_flight", {}], ["not_recorded", {}], ["expired", {}]]) {
    let calls = 0;
    const value = adapter(async () => { calls += 1; return json({ contract: "aralearn.course-part-materialization-receipt.v1",
      status, courseId: COURSE_ID, requestId: "materializacao-original-0002", ...payload }); });
    const receipt = await value.getCoursePartMaterializationReceipt({ principal: { actorId: USER_ID },
      courseId: COURSE_ID, requestId: "materializacao-original-0002" });
    assert.deepEqual(receipt, { status });
    assert.equal(calls, 1);
  }
  // Resposta de outro curso ou tentativa não é o recibo desta consulta.
  for (const override of [{ courseId: OTHER_COURSE_ID }, { requestId: "materializacao-outra-0003" },
    { status: "unknown" }, { result: { contract: "aralearn.course-part-materialization.v1" } }]) {
    const value = adapter(async () => json({ contract: "aralearn.course-part-materialization-receipt.v1",
      status: "confirmed", courseId: COURSE_ID, requestId: "materializacao-original-0003",
      result: { contract: "aralearn.course-part-materialization.v1", courseId: COURSE_ID, courseRevision: 8,
        authoringPartId: PART_ID, changed: true, studyUnitCount: 1, idempotent: true }, ...override }));
    await assert.rejects(value.getCoursePartMaterializationReceipt({ principal: { actorId: USER_ID },
      courseId: COURSE_ID, requestId: "materializacao-original-0003" }),
    error => error.code === "course_service_unavailable");
  }
  // Identidade inválida é recusada antes de qualquer RPC.
  let network = 0;
  const value = adapter(async () => { network += 1; return json({}); });
  await assert.rejects(value.getCoursePartMaterializationReceipt({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, requestId: "curto" }), error => error.code === "invalid_materialization_recovery");
  await assert.rejects(value.getCoursePartMaterializationReceipt({ principal: { actorId: USER_ID },
    courseId: "não-é-uuid", requestId: "materializacao-original-0004" }),
  error => error.code === "invalid_materialization_recovery");
  assert.equal(network, 0);
});

test("descoberta da materialização consulta o leitor paginado por ator, curso e Parte", async () => {
  const body = [];
  const item = { requestId: "materializacao-original-0001", authoringPartId: PART_ID,
    courseRevision: 8, changed: true, studyUnitCount: 2, createdAt: "2026-10-17T12:00:00.000+00:00",
    expired: false };
  const value = adapter(async (url, init) => {
    assert.match(url, /\/rpc\/discover_course_part_materialization_receipts_for_actor_v1$/u);
    body.push(JSON.parse(init.body));
    return json({ contract: "aralearn.course-part-materialization-discovery.v1", courseId: COURSE_ID,
      authoringPartId: PART_ID, status: "candidate", candidateCount: 1, expiredCount: 0, illegible: 0,
      items: [item], hasMore: false, nextCursor: null });
  });
  const found = await value.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, authoringPartId: PART_ID });
  assert.equal(found.status, "candidate");
  assert.deepEqual(found.items, [item]);
  assert.equal(found.candidateCount, 1);
  assert.equal(found.hasMore, false);
  assert.equal(found.nextCursor, null);
  assert.deepEqual(body[0], { p_actor_id: USER_ID, p_course_id: COURSE_ID,
    p_authoring_part_id: PART_ID, p_limit: 32, p_cursor: null });
  // A continuação é encaminhada como estava; o recorte continua o mesmo.
  const continued = adapter(async (url, init) => { body.push(JSON.parse(init.body));
    return json({ contract: "aralearn.course-part-materialization-discovery.v1", courseId: COURSE_ID,
      authoringPartId: null, status: "ambiguous", candidateCount: 2, expiredCount: 64, illegible: 0,
      items: [{ ...item, expired: true }], hasMore: true, nextCursor: "0|1|materializacao-original-0001" }); });
  const page = await continued.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, cursor: "1|1|materializacao-original-0001" });
  assert.equal(page.status, "ambiguous");
  assert.equal(page.expiredCount, 64);
  assert.deepEqual(body[1], { p_actor_id: USER_ID, p_course_id: COURSE_ID,
    p_authoring_part_id: null, p_limit: 32, p_cursor: "1|1|materializacao-original-0001" });
});

test("descoberta da materialização recusa página incoerente sem escrever", async () => {
  const coherent = { contract: "aralearn.course-part-materialization-discovery.v1", courseId: COURSE_ID,
    authoringPartId: PART_ID, status: "candidate", candidateCount: 1, expiredCount: 0, illegible: 0,
    items: [{ requestId: "materializacao-original-0001", authoringPartId: PART_ID, courseRevision: 8,
      changed: true, studyUnitCount: 2, createdAt: "2026-10-17T12:00:00.000+00:00", expired: false }],
    hasMore: false, nextCursor: null };
  for (const override of [
    { status: "unknown" },
    { contract: "aralearn.course-part-materialization-receipt.v1" },
    { courseId: OTHER_COURSE_ID },
    { authoringPartId: "20000000-0000-4000-8000-000000000009" },
    { status: "ambiguous", candidateCount: 1 },
    { candidateCount: 0 },
    { candidateCount: 2, status: "candidate" },
    { status: "none" },
    { status: "none", candidateCount: 0, expiredCount: 0,
      items: [{ ...coherent.items[0], expired: true }] },
    { illegible: -1 },
    { hasMore: true },
    { hasMore: true, nextCursor: "sem-forma" },
    { nextCursor: "1|1|materializacao-original-0001" },
    { items: [] },
    { items: [coherent.items[0], coherent.items[0]] },
    { items: [{ ...coherent.items[0], changed: "sim" }] },
    { items: [{ ...coherent.items[0], expired: "sim" }] },
    { items: [{ ...coherent.items[0], createdAt: "ontem" }] },
    { items: [{ ...coherent.items[0], extra: 1 }] },
    { items: Array.from({ length: 33 }, (_, index) => ({ ...coherent.items[0],
      requestId: "materializacao-original-" + String(index).padStart(4, "0") })), candidateCount: 33 }
  ]) {
    const value = adapter(async () => json({ ...coherent, ...override }));
    await assert.rejects(value.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
      courseId: COURSE_ID, authoringPartId: PART_ID }),
    error => error.code === "course_service_unavailable", JSON.stringify(override).slice(0, 90));
  }
  // Identidade e continuação inválidas são recusadas antes de qualquer RPC.
  let network = 0;
  const value = adapter(async () => { network += 1; return json({}); });
  await assert.rejects(value.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, authoringPartId: "não-é-uuid" }),
  error => error.code === "invalid_materialization_discovery");
  await assert.rejects(value.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: "não-é-uuid" }), error => error.code === "invalid_materialization_discovery");
  await assert.rejects(value.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, cursor: "sem-forma" }), error => error.code === "invalid_materialization_discovery");
  assert.equal(network, 0);
});

test("página posterior sem a vigente preserva a unicidade global", async () => {
  const expiredItem = { requestId: "materializacao-vencida-0001-1", authoringPartId: PART_ID,
    courseRevision: 8, changed: true, studyUnitCount: 2, createdAt: "2026-10-17T12:00:00.000+00:00",
    expired: true };
  const page = { contract: "aralearn.course-part-materialization-discovery.v1", courseId: COURSE_ID,
    authoringPartId: PART_ID, status: "candidate", candidateCount: 1, expiredCount: 64, illegible: 0,
    items: [expiredItem], hasMore: false, nextCursor: null };
  const value = adapter(async () => json(page));
  const later = await value.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, authoringPartId: PART_ID,
    cursor: "0|1792241100000000|materializacao-vencida-0001-1" });
  assert.equal(later.status, "candidate");
  assert.equal(later.candidateCount, 1);
  assert.equal(later.items[0].expired, true, "a página não fabrica candidato");
  // A mesma página sem continuação não pode reivindicar a vigente única.
  const first = adapter(async () => json(page));
  await assert.rejects(first.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, authoringPartId: PART_ID }),
  error => error.code === "course_service_unavailable");
  // Duas vigentes numa página contradizem o recorte com uma única vigente.
  const two = adapter(async () => json({ ...page, items: [expiredItem,
    { ...expiredItem, requestId: "materializacao-vencida-0002-1", expired: false },
    { ...expiredItem, requestId: "materializacao-vencida-0003-1", expired: false }] }));
  await assert.rejects(two.discoverCoursePartMaterializationReceipts({ principal: { actorId: USER_ID },
    courseId: COURSE_ID, authoringPartId: PART_ID }),
  error => error.code === "course_service_unavailable");
});


test("lote de desenho envia comandos normalizados, lê recibo exato e preserva timeout SQL", async () => {
  const commands = [
    {
      type: "set_parameter",
      scope: { kind: "course", ref: COURSE_ID },
      parameterId: COURSE_DESIGN_PARAMETER_DEFINITIONS[0].id,
      value: COURSE_DESIGN_PARAMETER_DEFINITIONS[0].defaultValue,
      origin: "author",
      reason: "Escolha do lote."
    },
    {
      type: "set_guidance",
      scope: { kind: "course", ref: COURSE_ID },
      guidance: "Preserve a progressão.",
      origin: "author",
      reason: "Direção do lote."
    }
  ];
  const changes = commands.map(command => ({
    type: command.type,
    scope: command.scope,
    parameterId: command.parameterId ?? null
  }));
  const batchResult = {
    contract: "aralearn.course-design-batch-change.v1",
    courseId: COURSE_ID,
    courseRevision: 7,
    requestId: "request-design-batch-1",
    idempotent: false,
    changed: true,
    changes
  };
  const calls = [];
  const value = adapter(async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push({ url, payload });
    if (url.endsWith("/rpc/apply_course_design_command_batch_for_actor_v3")) return json(batchResult);
    if (url.endsWith("/rpc/get_course_design_recovery_receipt_for_actor_v1")) {
      return json({ status: "confirmed", result: { ...batchResult, idempotent: true } });
    }
    throw new Error("RPC inesperada: " + url);
  });
  const request = {
    principal: { actorId: USER_ID, authenticationKind: "application" },
    courseId: COURSE_ID,
    expectedCourseRevision: 5,
    requestId: "request-design-batch-1",
    commands
  };
  assert.deepEqual(await value.applyCourseDesignCommandBatch(request), batchResult);
  assert.equal(calls[0].payload.p_commands.length, 2);
  assert.match(calls[0].payload.p_request_hash, /^[a-f0-9]{64}$/u);
  assert.equal(calls[0].payload.p_channel, "application");

  const receipt = await value.getCourseDesignBatchReceipt({
    principal: request.principal,
    courseId: COURSE_ID,
    requestId: request.requestId
  });
  assert.equal(receipt.status, "confirmed");
  assert.equal(receipt.result.idempotent, true);
  assert.deepEqual(calls[1].payload, {
    p_actor_id: USER_ID,
    p_course_id: COURSE_ID,
    p_operation: "apply_course_design_command_batch_v3",
    p_request_id: request.requestId
  });

  const absent = adapter(async () => json({ status: "absent" }));
  assert.deepEqual(await absent.getCourseDesignBatchReceipt({
    principal: request.principal,
    courseId: COURSE_ID,
    requestId: request.requestId
  }), { status: "absent" });

  const legacy = adapter(async () => json({ status: "confirmed", result: {
    contract: "aralearn.course-design-change.v3",
    courseId: COURSE_ID,
    courseRevision: 8,
    requestId: "request-design-legacy-recovery",
    idempotent: true,
    changed: true,
    change: changes[0]
  } }));
  const legacyReceipt = await legacy.getCourseDesignRecoveryReceipt({
    principal: request.principal,
    courseId: COURSE_ID,
    requestId: "request-design-legacy-recovery",
    operation: "apply_course_design_command_v3"
  });
  assert.deepEqual(legacyReceipt.result.change, changes[0]);
  assert.equal(Object.hasOwn(legacyReceipt.result, "changes"), false);

  const timeout = adapter(async () => json({
    code: "57014",
    message: "canceling statement due to statement timeout"
  }, 500));
  await assert.rejects(() => timeout.applyCourseDesignCommandBatch(request),
    error => error.status === 503 && error.code === "statement_timeout" &&
      !/^canceling/u.test(error.message));

  const mismatch = adapter(async () => json({
    code: "23514",
    message: "A tentativa do desenho pertence a outra alteração."
  }, 400));
  await assert.rejects(() => mismatch.getCourseDesignBatchReceipt({
    principal: request.principal,
    courseId: COURSE_ID,
    requestId: request.requestId
  }), error => error.status === 409 &&
    error.code === "course_design_recovery_mismatch");
});


test("leituras preparadas traduzem PT409 sem retentar nem expor detalhes do banco", async () => {
  const cases = [
    ["getPreparedHumanReadStamp", "get_prepared_course_read_stamp_for_actor_v1"],
    ["savePreparedHumanRead", "save_prepared_course_read_batch_for_actor_v1"],
    ["readPreparedHumanRead", "read_prepared_course_read_for_actor_v1"]
  ];
  for (const [method, rpc] of cases) {
    let calls = 0;
    const value = adapter(async url => {
      calls += 1;
      assert.ok(url.endsWith('/rpc/' + rpc));
      return json({ code: "PT409", message: "private.prepared-read-conflict" }, 409);
    }, { attempts: 3 });
    await assert.rejects(() => value[method]({
      principal: { actorId: USER_ID }, courseId: COURSE_ID, expectedRevision: 7,
      readId: PART_ID, stamp: { courseId: COURSE_ID, revision: 7 },
      requestHash: "a".repeat(64), digest: "b".repeat(64), state: {},
      chunks: ["literal"], nextPage: null, envelope: { result: "Leitura" }, finalNextDecision: null
    }), error => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "stale_course_state");
      assert.equal(error.message.includes("private.prepared-read-conflict"), false);
      return true;
    });
    assert.equal(calls, 1, method);
  }
});


const preparedSaveRequest526 = () => ({
  principal: { actorId: USER_ID }, readId: PART_ID,
  stamp: { courseId: COURSE_ID, revision: 7 }, requestHash: "a".repeat(64),
  digest: "b".repeat(64), state: {}, chunks: ["literal"], nextPage: null,
  envelope: { result: "Leitura" }, finalNextDecision: null
});

test('lotes da leitura compartilham o prazo total e não repetem escrita incompleta',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1_000_000});
  let calls=0,lastSignal;
  const value=adapter((_url,init)=>new Promise((resolve,reject)=>{
    const request=JSON.parse(init.body);calls++;lastSignal=init.signal;
    assert.ok(request.p_chunks.length<=128);
    init.signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')),{once:true});
    setTimeout(()=>resolve(json({readId:PART_ID,digest:'b'.repeat(64),total:request.p_total,
      received:request.p_start+request.p_chunks.join('').length,ready:request.p_ordinal>1})),30_000);
  }),{attempts:3});
  const pending=value.savePreparedHumanRead({...preparedSaveRequest526(),chunks:Array(129).fill('a'.repeat(12000))});
  const rejected=assert.rejects(pending,e=>e.status===503&&e.code==='service_timeout');
  t.mock.timers.tick(30_000);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);
  t.mock.timers.tick(9_999);assert.equal(lastSignal.aborted,false);
  t.mock.timers.tick(1);await rejected;
  assert.equal(calls,2,'a later batch cannot receive a fresh 40-second budget or retry');
});

test("#526 persistência preparada conclui depois do timeout curto dentro do orçamento", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  let calls = 0;
  const saved = { readId: PART_ID, digest: "b".repeat(64), total: 7 };
  const value = adapter((_url, init) => new Promise((resolve, reject) => {
    calls += 1;
    init.signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    setTimeout(() => resolve(json({ ...saved, received: 7, ready: true })), 9_000);
  }), { attempts: 3 });
  const pending = value.savePreparedHumanRead({ ...preparedSaveRequest526(), deadlineAt: Date.now() + 30_000 });
  t.mock.timers.tick(9_000);
  assert.deepEqual(await pending, saved);
  assert.equal(calls, 1);
});

for (const [label, budget] of [["deadline menor", 4_000], ["teto próprio sem deadline", 40_000]]) {
  test("#526 persistência preparada respeita " + label + " sem repetir escrita", async t => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    let calls = 0;
    let signal;
    const value = adapter((_url, init) => new Promise((_resolve, reject) => {
      calls += 1; signal = init.signal;
      signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    }), { attempts: 3 });
    const pending = value.savePreparedHumanRead({ ...preparedSaveRequest526(),
      ...(budget === 4_000 ? { deadlineAt: Date.now() + budget } : {}) });
    const rejected = assert.rejects(pending, error => error.status === 503 && error.code === "service_timeout");
    t.mock.timers.tick(budget - 1);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1);
    await rejected;
    assert.equal(signal.aborted, true);
    assert.equal(calls, 1);
  });
}
