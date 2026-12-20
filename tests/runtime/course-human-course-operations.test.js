import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { executeHumanCourseTask } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { courseAuthoringAnalyticsFixture } from "../helpers/courseAuthoringAnalyticsFixture.js";
import { assembleCourseAuthoringExport, buildCourseAuthoringComparison, serializeCourseAuthoringExport } from "../../src/domain/courseAuthoringComparison.js";
import { exportHumanCourse } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanCourseOperations.js";
import { createAuthoringActionHandler } from "../../supabase/functions/_shared/aralearn-authoring/courseActionServer.js";
import { encodeCourseActionTaskRequest } from "../../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js";
import { ARALEARN_MCP_PROTOCOL_VERSION, createAuthoringMcpHandler } from "../../supabase/functions/_shared/aralearn-authoring/mcpServer.js";
import { preparedReadDatabase } from "../support/preparedHumanReadPglite.js";
import { preparedReadFixture } from "../support/preparedReadFixture.js";

const LEFT = "30600000-0000-4000-8000-000000000101";
const RIGHT = "30600000-0000-4000-8000-000000000102";
const principal = { actorId: "30600000-0000-4000-8000-000000000001", authenticationKind: "oauth", scopes: ["authoring:read", "authoring:write"] };
const readPrincipal = { ...principal, scopes: ["authoring:read"] };
const LITERAL_TEXT = 'Wi\u2011Fi, sequência literal \\u2011, 日本語 😀 e\u0301 <texto> "aspas" e \\ caminho.';
const sha256 = value => createHash("sha256").update(value).digest("hex");
const call = (adapter, name, rawArguments, actor = principal) => executeHumanCourseTask({ adapter, principal: actor, name, rawArguments });
function readers({ preparedRead = true } = {}) {
  const calls = [];
  const adapter = { publicAppUrl: "https://app.example", calls,
    ...(preparedRead ? preparedReadFixture() : {}),
    resolvePrincipal: async () => readPrincipal,
    resolveActionPrincipal: async () => ({ ...readPrincipal, authenticationKind: "action" }),
    getCourseCreationGeneration: async () => null,
    listCourses: async request => { calls.push(["list", request]); return { items: [{ courseId: request.query === "Direita" ? RIGHT : LEFT, title: request.query }], hasMore: false }; },
    getCourse: async request => { calls.push(["get", request]); return { courseId: request.courseId, title: request.courseId === RIGHT ? "Direita" : "Esquerda", revision: 7, annotationSetVersion: 1, deepLink: `https://app.example/#/estudo/${request.courseId}?revisao=7` }; }
  };
  return adapter;
}
function page(courseId = LEFT, title = "Esquerda", studyUnits = []) { return courseAuthoringAnalyticsFixture({ courseId, title, studyUnits }); }
function exportValue({ large = false } = {}) {
  const document = JSON.parse(readFileSync(new URL("../fixtures/package/project-minimal.json", import.meta.url), "utf8"));
  const course = document.courses[0]; course.id = LEFT; course.title = "Esquerda";
  const firstUnit = course.modules[0].lessons[0].microsequences[0].studyUnits[0];
  firstUnit.content = [{ id: "literal-text", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: LITERAL_TEXT } }];
  if (large) {
    const micro = course.modules[0].lessons[0].microsequences[0];
    const template = micro.studyUnits[0];
    const count = Number.isSafeInteger(large) ? large : 30;
    micro.studyUnits = Array.from({ length: count }, (_, index) => ({ ...structuredClone(template), id: `literal-${index}`, position: index + 1,
      content: [{ id: `paragraph-${index}`, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: `Literal ${index}: ${LITERAL_TEXT} `.repeat(100) } }] }));
  }
  const units = course.modules.flatMap(module => module.lessons.flatMap(lesson => lesson.microsequences.flatMap(micro => micro.studyUnits)))
    .map(unit => ({ studyUnitRef: unit.id, title: unit.title }));
  return assembleCourseAuthoringExport({ analytics: page(LEFT, "Esquerda", units), document });
}

test("exportação persiste o literal e retoma em novo adapter sem reler o curso inteiro", async () => {
  const db = await preparedReadDatabase({ courseId: LEFT, actorId: principal.actorId });
  try {
    const exported = exportValue({ large: 30 });
    let builds = 0;
    const adapter = Object.assign(db.adapter(), readers({ preparedRead: false }));
    adapter.getCourseAuthoringExport = async () => { builds++; return structuredClone(exported); };
    const args = { recorte: { curso: "Esquerda" } };
    let response = await call(adapter, "exportar_autoria", args), literal = "", count = 0;
    while (true) {
      literal += response.context.fragmento.texto;
      count++;
      if (!response.context.temMais) break;
      const before = db.calls.length;
      // Has only the real SQL continuation reader, no list/export/plan stubs.
      response = await call(db.adapter(), "exportar_autoria", { ...args, continuacao: response.context.continuacao });
      assert.equal(db.calls.length, before + 1);
      assert.equal(db.calls.at(-1).name, "read_prepared_course_read_for_actor_v1");
    }
    assert.ok(count > 20); assert.equal(builds, 1);
    const expected = `{"authoringExport":${serializeCourseAuthoringExport(exported)}}`.replaceAll("\u2011", "\\u2011");
    assert.equal(literal, expected);
    assert.equal(sha256(literal), sha256(expected));
  } finally { await db.db.close(); }
});

test("cópia humana prepara a intenção sem efeito e recupera a mesma identidade sem reler origem", async () => {
  const adapter = readers(); const writes = [];
  adapter.copyCourse = async request => {
    writes.push(request);
    if (writes.length === 1) throw Object.assign(new Error("Resposta perdida"), { status: 503 });
    return { targetCourseId: RIGHT, initialCourseRevision: 1, idempotent: true };
  };
  const prepared = await call(adapter, "copiar_curso", { curso: "Esquerda", titulo: "Minha cópia" });
  assert.equal(writes.length, 0);
  assert.ok(adapter.calls.every(([, request]) => request.copySourcesOnly === true));
  const args = { curso: "Esquerda", titulo: "Minha cópia", confirmacao: prepared.context.confirmacao };
  adapter.listCourses = adapter.getCourse = async () => { throw Error("A origem não deve ser procurada novamente"); };
  await assert.rejects(call(adapter, "copiar_curso", args), /Resposta perdida/u);
  const recovered = await call(adapter, "copiar_curso", args);
  assert.equal(recovered.context.confirmacao, args.confirmacao);
  assert.equal(recovered.deepLink, `https://app.example/#/estudo/${RIGHT}?revisao=1`);
  const { deadlineAt: ignored1, ...first } = writes[0]; const { deadlineAt: ignored2, ...second } = writes[1];
  assert.ok(ignored1 > 0 && ignored2 > 0); assert.deepEqual(first, second);
  assert.equal(first.confirmed, true);
  assert.match(first.requestId, /^copy:[0-9]{13}:[a-f0-9-]{36}$/u);
  assert.equal(new Date(Number(first.requestId.split(":")[1])).toISOString(), first.requestedAt);
});

test("cópia humana recusa troca de conta, título, origem e escopo antes do writer", async () => {
  const adapter = readers(); let writes = 0;
  adapter.copyCourse = async () => { writes++; };
  const prepared = await call(adapter, "copiar_curso", { curso: "Esquerda", titulo: "Minha cópia" });
  const args = { curso: "Esquerda", titulo: "Minha cópia", confirmacao: prepared.context.confirmacao };
  for (const invalid of [{ ...args, titulo: "Outro" }, { ...args, curso: "Direita" }, { ...args, confirmacao: "inválida" }]) {
    await assert.rejects(call(adapter, "copiar_curso", invalid), error => error.status === 422);
  }
  await assert.rejects(call(adapter, "copiar_curso", args, { ...principal, actorId: RIGHT }), error => error.status === 422);
  await assert.rejects(call(adapter, "copiar_curso", args, readPrincipal), error => error.status === 403);
  assert.equal(writes, 0);
});

test("resolver de fontes copiáveis inclui concessão explícita e conserva o reader owner nas outras tarefas", async () => {
  const adapter = new CourseSupabaseAdapter({ supabaseUrl: "https://project.example", serverApiKey: "sb_secret_fixture", publishableKey: "sb_publishable_fixture", publicAppUrl: "https://app.example", fetchImpl: () => { throw Error("Unexpected network"); } });
  const rpcs = [];
  adapter.rpc = async (name, input) => { rpcs.push([name, input]); return name.startsWith("list_") ? { items: input.p_course_id
    ? [{ courseId: LEFT, title: "Esquerda", canCopy: true }]
    : [{ courseId: LEFT, title: "Esquerda", canCopy: true }, { courseId: RIGHT, title: "Direita", canCopy: false }], hasMore: false } : { courseId: LEFT, canCopy: true }; };
  assert.deepEqual((await adapter.listCourses({ principal, copySourcesOnly: true })).items.map(item => item.courseId), [LEFT]);
  await adapter.getCourse({ principal, courseId: LEFT, copySourcesOnly: true });
  await adapter.listCourses({ principal }); await adapter.getCourse({ principal, courseId: LEFT });
  assert.deepEqual(rpcs.map(([name]) => name), ["list_copyable_courses_for_actor_v1", "list_copyable_courses_for_actor_v1", "list_owned_courses_for_actor_v1", "get_owned_course_for_actor_v1"]);
  assert.equal(rpcs[0][1].p_course_id, null);
  assert.equal(rpcs[1][1].p_course_id, LEFT);
  assert.equal(rpcs[1][1].p_limit, 1);
  adapter.rpc = async () => ({ items: null, canCopy: false });
  await assert.rejects(adapter.listCourses({ principal, copySourcesOnly: true }), error => error.status === 503);
  await assert.rejects(adapter.getCourse({ principal, courseId: LEFT, copySourcesOnly: true }), error => error.status === 503);
  adapter.rpc = async () => ({ items: [] });
  await assert.rejects(adapter.getCourse({ principal, courseId: LEFT, copySourcesOnly: true }), error => error.status === 404);
  adapter.rpc = async () => ({ items: [{ courseId: RIGHT, canCopy: true }] });
  await assert.rejects(adapter.getCourse({ principal, courseId: LEFT, copySourcesOnly: true }), error => error.status === 503);
});

test("preparação de cópia relê a origem autorizada pela RPC corrente sem tocar no writer", async () => {
  const requests = [];
  const course = { courseId: LEFT, title: "Esquerda", revision: 7, canCopy: true, ownership: "shared" };
  const adapter = new CourseSupabaseAdapter({ supabaseUrl: "https://project.example",
    serverApiKey: "sb_secret_fixture", publishableKey: "sb_publishable_fixture", publicAppUrl: "https://app.example",
    fetchImpl: async (url, options) => {
      const pathname = new URL(url).pathname;
      const input = JSON.parse(options.body);
      if (pathname === "/rest/v1/rpc/get_course_creation_generation_for_actor_v1") {
        assert.equal(input.p_actor_id, principal.actorId);
        return Response.json({ generation: null });
      }
      assert.equal(pathname, "/rest/v1/rpc/list_copyable_courses_for_actor_v1");
      requests.push(input);
      assert.equal(input.p_actor_id, principal.actorId);
      return Response.json({ contract: "aralearn.course-list.v2", items: [course], hasMore: false, nextCursor: null });
    }
  });
  const prepared = await call(adapter, "copiar_curso", { curso: "Esquerda", titulo: "Minha cópia" });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].p_query, "Esquerda");
  assert.equal(requests[0].p_course_id, null);
  assert.equal(requests[1].p_course_id, LEFT);
  assert.equal(prepared.context.titulo, "Minha cópia");
  assert.ok(prepared.context.confirmacao);
  assert.match(prepared.deepLink, new RegExp(LEFT, "u"));
});

test("comparação humana preserva inventário literal e IDs sem abrir leitura de curso alheio", async () => {
  const adapter = readers(); const left = page(); const right = page(RIGHT, "Direita");
  left.basis.analysisUnits = [{ ref: "analysis-one", position: 1, statement: "Literal 日本語", description: "steps, id e payload são palavras literais." }];
  const comparison = buildCourseAuthoringComparison({ left, right });
  adapter.compareCourseAuthoring = async request => { assert.deepEqual(request.left, { courseId: LEFT, expectedRevision: 7, scope: { kind: "course", ref: null } }); return comparison; };
  const output = await call(adapter, "comparar_cursos", { esquerda: { curso: "Esquerda" }, direita: { curso: "Direita" } }, readPrincipal);
  assert.deepEqual(output.context.authoringComparison, comparison);
  assert.ok(adapter.calls.every(([, request]) => request.copySourcesOnly === undefined));
  adapter.compareCourseAuthoring = async () => ({ ...comparison, left: { ...comparison.left, course: { ...comparison.left.course, revision: 8 } } });
  await assert.rejects(call(adapter, "comparar_cursos", { esquerda: { curso: "Esquerda" }, direita: { curso: "Direita" } }), /edição/u);
});

test("seleção humana de unidade usa a identidade do reader curricular", async () => {
  const adapter = readers(); const exported = exportValue();
  const selected = { kind: "study_unit", ref: "unit-selected", label: "Unidade escolhida" };
  exported.scope = selected; exported.analytics.scope = { selected, options: [selected] };
  adapter.listCourseStudyUnits = async () => { throw Error("A resolução compacta não deve abrir a lista antiga de unidades."); };
  const outlineRequests = [];
  adapter.getCourseInspectionTriageOutline = async request => {
    outlineRequests.push(request);
    return { courseId: request.courseId, courseRevision: request.expectedRevision,
      plan: { studyUnits: [{ id: "unit-selected", ordinal: 1, title: "Unidade escolhida" }] } };
  };
  adapter.getCourseAuthoringExport = async request => { assert.deepEqual(request.scope, { kind: "study_unit", ref: "unit-selected" }); return exported; };
  let continuation, literal = "", pages = 0;
  do {
    const output = await call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda", unidade: 1 },
      ...(continuation ? { continuacao: continuation } : {}) }, readPrincipal);
    const fragment = output.context.fragmento;
    assert.equal(fragment.inicio, literal.length);
    assert.ok(fragment.fim > fragment.inicio);
    literal += fragment.texto;
    assert.equal(fragment.fim, literal.length);
    continuation = output.context.continuacao;
    assert.equal(output.context.temMais, continuation !== null);
    assert.ok(++pages <= Math.ceil(fragment.total / 1000) + 1);
  } while (continuation);
  assert.deepEqual(JSON.parse(literal), { authoringExport: exported });
  assert.equal(JSON.parse(literal).authoringExport.scope.ref, "unit-selected");
  assert.ok(outlineRequests.length > 0);
  assert.ok(outlineRequests.every(request => request.courseId === LEFT && request.expectedRevision === 7));
});

test("seleção por microssequência usa outline compacto para ordinal global e local sem chamar plano integral", async () => {
  const adapter = readers();
  const outline = { courseId: LEFT, courseRevision: 7, plan: {
    title: "Esquerda",
    curriculum: { modules: [{ id: "module-1", title: "M1", position: 0, lessons: [{ id: "lesson-1", title: "L1", position: 0,
      microsequences: [{ id: "micro-a", title: "Endereçamento", position: 0 },
        { id: "micro-b", title: "Roteamento", position: 1 }] }] }] },
    parts: [{ id: "part-1", title: "Fundamentos", position: 4,
      microsequences: [{ id: "micro-a", title: "Endereçamento", productionPosition: 0 }] }], studyUnits: []
  } };
  const outlineReads = [];
  adapter.getCourseInspectionTriageOutline = async request => { outlineReads.push(request); return structuredClone(outline); };
  adapter.getCourseInstructionalPlan = async () => { throw Error("A seleção export não deve carregar plano integral"); };
  for (const [recorte, expectedRef, label] of [
    [{ curso: "Esquerda", microssequencia: 2 }, "micro-b", "Roteamento"],
    [{ curso: "Esquerda", parte: 5, microssequencia: 1 }, "micro-a", "Endereçamento"],
    [{ curso: "Esquerda", parte: "Fundamentos", microssequencia: "Endereçamento" }, "micro-a", "Endereçamento"]
  ]) {
    const exported = exportValue();
    exported.scope = { kind: "didactic_microsequence", ref: expectedRef, label };
    exported.analytics.scope = { selected: exported.scope, options: [exported.scope] };
    adapter.getCourseAuthoringExport = async request => {
      assert.deepEqual(request.scope, { kind: "didactic_microsequence", ref: expectedRef });
      return exported;
    };
    await call(adapter, "exportar_autoria", { recorte }, readPrincipal);
  }
  for (const invalidIdentity of [{ courseId: RIGHT }, { courseRevision: 8 }]) {
    adapter.getCourseInspectionTriageOutline = async () => ({ ...structuredClone(outline), ...invalidIdentity });
    adapter.getCourseAuthoringExport = async () => { throw Error("Não exportar com uma identidade/revisão divergente"); };
    await assert.rejects(call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda", microssequencia: 1 } }, readPrincipal),
      error => error.status === 409 && error.code === "course_revision_conflict");
  }
  assert.equal(outlineReads.length, 3);
  assert.ok(outlineReads.every(request => request.courseId === LEFT && request.expectedRevision === 7));
});

test("comparação resolve as duas unidades pelo índice compacto e conserva identidade/revisão", async () => {
  const adapter = readers();
  const left = page(); const right = page(RIGHT, "Direita");
  const leftScope = { kind: "study_unit", ref: "left-unit", label: "Unidade esquerda" };
  const rightScope = { kind: "study_unit", ref: "right-unit", label: "Unidade direita" };
  left.scope = { selected: leftScope, options: [leftScope] };
  right.scope = { selected: rightScope, options: [rightScope] };
  const comparison = buildCourseAuthoringComparison({ left, right });
  const requests = [];
  adapter.listCourseStudyUnits = async () => { throw Error("A comparação não deve paginar a lista antiga."); };
  adapter.getCourseInspectionTriageOutline = async request => {
    requests.push(request);
    const target = request.courseId === LEFT
      ? { id: "left-unit", ordinal: 67, title: "Unidade esquerda" }
      : { id: "right-unit", ordinal: 12, title: "Unidade direita" };
    return { courseId: request.courseId, courseRevision: request.expectedRevision, plan: { studyUnits: [target] } };
  };
  adapter.compareCourseAuthoring = async request => {
    assert.deepEqual(request.left, { courseId: LEFT, expectedRevision: 7, scope: { kind: leftScope.kind, ref: leftScope.ref } });
    assert.deepEqual(request.right, { courseId: RIGHT, expectedRevision: 7, scope: { kind: rightScope.kind, ref: rightScope.ref } });
    return comparison;
  };
  const output = await call(adapter, "comparar_cursos", {
    esquerda: { curso: "Esquerda", unidade: 67 }, direita: { curso: "Direita", unidade: 12 }
  }, readPrincipal);
  assert.deepEqual(output.context.authoringComparison, comparison);
  assert.deepEqual(requests.map(({ courseId, expectedRevision }) => [courseId, expectedRevision]), [[LEFT, 7], [RIGHT, 7]]);
});

test("exportação de 405 unidades usa posição 67 no índice e mantém integral o artefato paginado", async () => {
  const adapter = readers(); const exported = exportValue({ large: 405 });
  const selected = { kind: "study_unit", ref: "literal-66", label: "Unidade literal-66" };
  exported.scope = selected; exported.analytics.scope = { selected, options: [selected] };
  const outline = Array.from({ length: 405 }, (_, index) => ({ id: `literal-${index}`, ordinal: index + 1, title: `Unidade ${index + 1}` }));
  let outlineReads = 0, oldScans = 0, exportReads = 0;
  adapter.getCourseInspectionTriageOutline = async request => {
    outlineReads++;
    assert.equal(request.courseId, LEFT); assert.equal(request.expectedRevision, 7);
    return { courseId: LEFT, courseRevision: 7, plan: { studyUnits: outline } };
  };
  adapter.listCourseStudyUnits = async () => { oldScans++; throw Error("Lista paginada antiga chamada"); };
  adapter.getCourseAuthoringExport = async request => {
    exportReads++;
    assert.equal(request.principal, readPrincipal);
    assert.equal(request.courseId, LEFT); assert.equal(request.expectedRevision, 7);
    assert.deepEqual(request.scope, { kind: selected.kind, ref: selected.ref });
    assert.ok(request.deadlineAt > 0);
    return exported;
  };
  const output = await call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda", unidade: 67 } }, readPrincipal);
  const fragment = output.context.fragmento;
  assert.equal(fragment.inicio, 0);
  assert.equal(fragment.total, JSON.stringify({ authoringExport: exported }).replaceAll("\u2011", "\\u2011").length);
  assert.equal(output.context.temMais, true);
  assert.equal(exported.scope.ref, "literal-66");
  const returnedDocument = exported.artifact.document.courses[0].modules[0].lessons[0].microsequences[0];
  assert.equal(returnedDocument.studyUnits.length, 405);
  assert.match(returnedDocument.studyUnits[404].content[0].data.text, /Literal 404/u);
  assert.equal(oldScans, 0);
  assert.equal(outlineReads, 1);
  assert.equal(exportReads, 1);
});

test("seleção compacta mantém ambiguidade explícita para títulos repetidos", async () => {
  const adapter = readers(); let exportReads = 0, oldScans = 0;
  adapter.getCourseInspectionTriageOutline = async request => ({ courseId: request.courseId,
    courseRevision: request.expectedRevision, plan: { studyUnits: [
      { id: "ambiguous-a", ordinal: 1, title: "Endereçamento" },
      { id: "ambiguous-b", ordinal: 2, title: "Endereçamento" }
    ] } });
  adapter.listCourseStudyUnits = async () => { oldScans++; throw Error("Lista antiga chamada"); };
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exportValue(); };
  await assert.rejects(call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda", unidade: "Endereçamento" } }, readPrincipal),
    error => error.code === "ambiguous_human_reference");
  assert.equal(oldScans, 0); assert.equal(exportReads, 0);
});

for (const channel of ["actions", "mcp"]) for (const large of [false, true]) {
  test(`exportação ${channel} ${large ? "paginada" : "pequena"} conserva texto e hash sob troca de hífen no envelope`, async () => {
    const adapter = readers(); const exported = exportValue({ large });
    const original = structuredClone(exported); const reads = [];
    adapter.getCourseAuthoringExport = async request => { reads.push(request); return exported; };
    const origin = "https://chatgpt.com";
    const base = `https://project.example/functions/v1/aralearn-authoring-${channel === "actions" ? "action" : "mcp"}`;
    const handler = channel === "actions"
      ? createAuthoringActionHandler({ adapter, allowedOrigins: new Set([origin]), actionBaseUrl: base, publicAppUrl: adapter.publicAppUrl })
      : createAuthoringMcpHandler({ adapter, allowedOrigins: new Set([origin]), resourceUrl: base, authorizationServer: "https://project.example/auth/v1" });
    let continuation, rawLiteral = "", retainedLiteral = "", pages = 0;
    const digests = new Set(); let allFragmented = true;
    do {
      const args = { recorte: { curso: "Esquerda" }, ...(continuation ? { continuacao: continuation } : {}) };
      const action = channel === "actions" ? encodeCourseActionTaskRequest("exportar_autoria", args) : null;
      const response = await handler(new Request(action ? `${base}/${action.operationName}` : base, {
        method: "POST", headers: { Origin: origin, Authorization: "Bearer synthetic-export-token",
          "Content-Type": "application/json", Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": ARALEARN_MCP_PROTOCOL_VERSION },
        body: JSON.stringify(action ? action.arguments : { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "exportar_autoria", arguments: args } })
      }));
      const raw = await response.text();
      assert.equal(response.status, 200, raw);
      // Simulação local da conversão observada no histórico, não prova do cliente real.
      const retained = raw.replaceAll("\u2011", "-");
      const rawPayload = JSON.parse(raw), retainedPayload = JSON.parse(retained);
      if (channel === "mcp") assert.equal(rawPayload.result.isError, false);
      const value = channel === "actions" ? rawPayload : rawPayload.result.structuredContent;
      const received = channel === "actions" ? retainedPayload : retainedPayload.result.structuredContent;
      if (channel === "mcp") assert.ok(retainedPayload.result.content[0].text.startsWith(received.result));
      assert.ok(JSON.stringify(value).length < 99_999);
      assert.ok(JSON.stringify(value.context).length <= 12_000);
      assert.ok(Buffer.byteLength(JSON.stringify(value.context)) <= 16 * 1024);
      const fragment = received.context.fragmento;
      allFragmented &&= Boolean(fragment);
      if (fragment) {
        assert.equal(fragment.formato, "application/json");
        assert.equal(fragment.inicio, retainedLiteral.length);
        assert.ok(fragment.fim > fragment.inicio);
        assert.equal(fragment.fim, fragment.inicio + fragment.texto.length);
        rawLiteral += value.context.fragmento.texto;
        retainedLiteral += fragment.texto;
        assert.equal(fragment.texto.includes("\u2011"), false);
        if (!received.context.temMais) assert.equal(fragment.total, retainedLiteral.length);
      } else {
        // Antes da correção, o export pequeno expunha o caractere e perdia literalidade.
        const { continuacao: omittedCursor, temMais: omittedMore, ...context } = received.context;
        assert.equal(omittedCursor, null); assert.equal(omittedMore, false);
        retainedLiteral = JSON.stringify(context);
      }
      continuation = received.context.continuacao;
      assert.equal(received.context.temMais, continuation !== null);
      if (continuation) digests.add(JSON.parse(Buffer.from(continuation, "base64url").toString("utf8")).h);
      assert.ok(++pages <= Math.ceil((fragment?.total ?? retainedLiteral.length) / 1000) + 1);
    } while (continuation);
    assert.deepEqual(JSON.parse(retainedLiteral), { authoringExport: original });
    assert.ok(allFragmented, "export pequeno também usa JSON literal protegido");
    assert.match(retainedLiteral, /\\u2011/u);
    assert.equal(sha256(retainedLiteral), sha256(rawLiteral));
    if (large) assert.ok(pages > 1);
    if (pages > 1) assert.deepEqual([...digests], [sha256(retainedLiteral)]);
    assert.deepEqual(exported, original, "a representação não altera os dados entregues pelo adapter");
    assert.ok(reads.every(request => request.courseId === LEFT && request.expectedRevision === 7 &&
      request.scope.kind === "course" && request.scope.ref === null));
  });
}

test("exportação humana grande reconstrói JSON literal por fragmentos e recusa edição misturada", async () => {
  const adapter = readers(); const exported = exportValue({ large: true });
  let exportReads = 0;
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exported; };
  let continuation; let literal = ""; let pages = 0; let firstContinuation;
  do {
    const output = await call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda" }, ...(continuation ? { continuacao: continuation } : {}) }, readPrincipal);
    assert.ok(JSON.stringify(output).length < 99_999);
    const fragment = output.context.fragmento;
    assert.equal(fragment.inicio, literal.length); assert.ok(fragment.fim > fragment.inicio);
    literal += fragment.texto; assert.equal(fragment.fim, literal.length);
    continuation = output.context.continuacao; firstContinuation ??= continuation; pages++;
    assert.ok(pages <= Math.ceil(fragment.total / 1000) + 1);
  } while (continuation);
  assert.ok(pages > 1); assert.deepEqual(JSON.parse(literal), { authoringExport: exported });
  assert.equal(exportReads, 1, "continuações da mesma revisão reutilizam a montagem validada");
  const text = exported.artifact.document.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0].content[0].data;
  const originalText = text.text;
  text.text = text.text.replaceAll("\u2011", "-");
  const retained = await call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda" }, continuacao: firstContinuation });
  const retainedFragment = retained.context.fragmento;
  assert.equal(retainedFragment.texto, literal.slice(retainedFragment.inicio, retainedFragment.fim),
    "uma continuação conserva o literal imutável da revisão já entregue");
  assert.equal(exportReads, 1, "mutação do objeto retornado não substitui o literal já validado");
  text.text = originalText;
  adapter.getCourse = async request => ({ courseId: request.courseId, title: "Esquerda", revision: 8, annotationSetVersion: 1 });
  adapter.revision = 8;
  await assert.rejects(call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda" }, continuacao: firstContinuation }), error => error.code === "human_read_context_changed");
});

test("exportação sem recibo do adapter normaliza integralmente e serializer genérico não autentica", async () => {
  const adapter = readers(); const malformed = exportValue();
  delete malformed.artifact.contentReviews;
  serializeCourseAuthoringExport(malformed);
  adapter.getCourseAuthoringExport = async () => malformed;
  await assert.rejects(exportHumanCourse({ adapter, principal: readPrincipal,
    args: { recorte: { curso: "Esquerda" } } }), error => error.name === "CourseAuthoringBasisError");
});

test("cache revalida ACL e seleção antes de reutilizar literal, e versão de observações invalida o snapshot", async () => {
  const adapter = readers(); const exported = exportValue({ large: 24 }); let exportReads = 0; let annotationSetVersion = 4;
  adapter.getCourse = async request => ({ courseId: request.courseId, title: "Esquerda", revision: 7, annotationSetVersion });
  const baseStamp = adapter.getPreparedHumanReadStamp.bind(adapter);
  adapter.getPreparedHumanReadStamp = async input => ({ ...await baseStamp(input), annotationSetVersion });
  const baseRead = adapter.readPreparedHumanRead.bind(adapter);
  adapter.readPreparedHumanRead = async input => {
    const read = await baseRead(input);
    if (!read) return null;
    const current = await adapter.getCourse({ courseId: read.courseId });
    return current.revision === read.revision && current.annotationSetVersion === read.annotationSetVersion ? read : null;
  };
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exported; };
  const args = { recorte: { curso: "Esquerda" } };
  const first = await call(adapter, "exportar_autoria", args, readPrincipal);
  assert.ok(first.context.continuacao);
  adapter.getCourse = async () => { throw Object.assign(new Error("ACL revogada"), { status: 404 }); };
  await assert.rejects(call(adapter, "exportar_autoria", { ...args, continuacao: first.context.continuacao }, readPrincipal), error => error.status === 404);
  assert.equal(exportReads, 1, "a permissão é verificada antes de consultar a cache");

  adapter.getCourse = async request => ({ courseId: request.courseId, title: "Esquerda", revision: 7, annotationSetVersion });
  annotationSetVersion += 1;
  await assert.rejects(call(adapter, "exportar_autoria", { ...args, continuacao: first.context.continuacao }, readPrincipal),
    error => error.code === "human_read_context_changed");
  assert.equal(exportReads, 1, "mudança na versão das observações não serve literal obsoleto nem reconstrói cursor antigo");
});

test("exportação descarta cold read quando a versão de observações muda durante a montagem", async () => {
  const adapter = readers(); let exportReads = 0; let versionReads = 0;
  adapter.getCourse = async request => ({ courseId: request.courseId, title: "Esquerda", revision: 7,
    annotationSetVersion: ++versionReads <= 3 ? 8 : 9 });
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exportValue(); };
  await assert.rejects(call(adapter, "exportar_autoria", { recorte: { curso: "Esquerda" } }, readPrincipal),
    error => error.code === "human_read_context_changed");
  assert.equal(exportReads, 1);
  assert.equal(versionReads, 4, "seleção e fences usam o leitor de curso, sem RPC de limpeza de anotações");
});

test("reader autenticado de curso devolve fence de anotações sem chamar limpeza na leitura", () => {
  const migration = readFileSync(new URL("../../supabase/migrations/20261019153000_course_export_annotation_fence.sql", import.meta.url), "utf8");
  assert.match(migration, /create or replace function public\.get_owned_course_for_actor_v1/u);
  assert.match(migration, /security definer[\s\S]*?perform private\.require_course_access_v1\(p_course_id, p_actor_id, true\)/u);
  assert.match(migration, /'annotationSetVersion',[\s\S]*?course\.annotation_set_version/u);
  assert.match(migration, /'reviewPolicy',[\s\S]*?course\.content_review_policy/u);
  assert.doesNotMatch(migration, /cleanup_course_anchored_annotations/u);
  assert.match(migration, /schemaRevision', '20261019153000'/u);
  assert.match(migration, /course-export-annotation-version-fence-v1/u);
});

test("mudança de resultado da seleção invalida literal mesmo com curso e revisão iguais", async () => {
  const adapter = readers(); let selectedRef = "micro-a"; let exportReads = 0;
  adapter.getCourseInspectionTriageOutline = async request => ({ courseId: LEFT, courseRevision: request.expectedRevision, plan: {
    title: "Esquerda", curriculum: { modules: [{ id: "module-a", title: "Módulo", position: 0, lessons: [{ id: "lesson-a", title: "Lição", position: 0,
      microsequences: [{ id: selectedRef, title: "Contexto", position: 0 }] }] }] }, parts: [], studyUnits: []
  } });
  const originalRef = selectedRef;
  const baseRead = adapter.readPreparedHumanRead.bind(adapter);
  adapter.readPreparedHumanRead = async input => {
    const read = await baseRead(input);
    if (!read) return null;
    const outline = await adapter.getCourseInspectionTriageOutline({ courseId: LEFT, expectedRevision: 7 });
    const currentRef = outline.plan.curriculum.modules[0].lessons[0].microsequences[0].id;
    return currentRef === originalRef ? read : null;
  };
  adapter.getCourseAuthoringExport = async request => {
    exportReads++;
    const exported = exportValue(); exported.scope = { kind: "didactic_microsequence", ref: request.scope.ref, label: "Contexto" };
    exported.analytics.scope = { selected: exported.scope, options: [exported.scope] };
    return exported;
  };
  const args = { recorte: { curso: "Esquerda", microssequencia: "Contexto" } };
  const first = await call(adapter, "exportar_autoria", args, readPrincipal);
  selectedRef = "micro-b";
  await assert.rejects(call(adapter, "exportar_autoria", { ...args, continuacao: first.context.continuacao }, readPrincipal),
    error => error.code === "human_read_context_changed");
  assert.equal(exportReads, 1, "a identidade corrente selecionada participa da chave e o cursor antigo é recusado");
});

test("continuação persistida preserva o literal para o mesmo ator após outra consulta", async () => {
  const adapter = readers(); let exportReads = 0;
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exportValue({ large: 24 }); };
  const firstArgs = { recorte: { curso: "Esquerda" } };
  const first = await call(adapter, "exportar_autoria", firstArgs, readPrincipal);
  await call(adapter, "exportar_autoria", { recorte: { curso: "ESQUERDA" } }, readPrincipal);
  assert.equal(exportReads, 2);
  const replay = await call(adapter, "exportar_autoria", { ...firstArgs, continuacao: first.context.continuacao }, readPrincipal);
  assert.equal(replay.context.fragmento.inicio, first.context.fragmento.fim);
  assert.equal(exportReads, 2, "a continuação usa a leitura persistida sem recompor a exportação");
});

test("continuação antiga falha quando annotationSetVersion muda após outra consulta", async () => {
  const adapter = readers(); let exportReads = 0; let annotationSetVersion = 2;
  adapter.getCourse = async request => ({ courseId: request.courseId, title: "Esquerda", revision: 7, annotationSetVersion });
  const baseStamp = adapter.getPreparedHumanReadStamp.bind(adapter);
  adapter.getPreparedHumanReadStamp = async input => ({ ...await baseStamp(input), annotationSetVersion });
  const baseRead = adapter.readPreparedHumanRead.bind(adapter);
  adapter.readPreparedHumanRead = async input => {
    const read = await baseRead(input);
    return read && read.annotationSetVersion === annotationSetVersion ? read : null;
  };
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exportValue({ large: 24 }); };
  const originalArgs = { recorte: { curso: "Esquerda" } };
  const first = await call(adapter, "exportar_autoria", originalArgs, readPrincipal);
  await call(adapter, "exportar_autoria", { recorte: { curso: "ESQUERDA" } }, readPrincipal);
  assert.equal(exportReads, 2, "a entrada original foi expulsa antes da retomada");
  annotationSetVersion += 1;
  await assert.rejects(call(adapter, "exportar_autoria", { ...originalArgs, continuacao: first.context.continuacao }, readPrincipal),
    error => error.code === "human_read_context_changed");
  assert.equal(exportReads, 2, "a versão participa do hash assinado mesmo sem entrada de cache para comparar");
});

test("literal de exportação é isolado por ator e a continuação não recompõe a consulta", async () => {
  const adapter = readers(); const exported = exportValue({ large: 24 }); let exportReads = 0;
  adapter.getCourseAuthoringExport = async () => { exportReads++; return exported; };
  const args = { recorte: { curso: "Esquerda" } };
  const first = await call(adapter, "exportar_autoria", args, readPrincipal);
  const cursor = first.context.continuacao;
  assert.ok(cursor);
  await assert.rejects(call(adapter, "exportar_autoria", { ...args, continuacao: cursor }, { ...readPrincipal, actorId: RIGHT }),
    error => error.code === "human_read_context_changed");
  assert.equal(exportReads, 1, "outro ator não reutiliza nem grava a leitura do primeiro");
  const replay = await call(adapter, "exportar_autoria", { ...args, continuacao: cursor }, readPrincipal);
  assert.equal(replay.context.fragmento.inicio, first.context.fragmento.fim);
  assert.equal(exportReads, 1, "a continuação reutiliza a leitura persistida sem nova exportação");
});
