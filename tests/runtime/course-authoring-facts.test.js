import assert from "node:assert/strict";
import test from "node:test";
import { loadCourseAuthoringFacts } from "../../src/assist/courseAuthoringFacts.js";
import { isCourseContentInspectionSatisfied } from "../../src/domain/courseContentInspection.js";
import { CourseApiClient } from "../../src/supabase/CourseApiClient.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const OTHER_COURSE_ID = "20000000-0000-4000-8000-000000000002";
const PLAN_ID = "30000000-0000-4000-8000-000000000003";
const HASH = "a".repeat(64);

function jsonResponse(value) {
  return new Response(JSON.stringify(value), {
    status: 200, headers: { "Content-Type": "application/json" }
  });
}

function component(id, text) {
  return { id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } };
}

function explanation(title, text) {
  return { title, content: [component(`paragraph-${title}`, text)] };
}

function sufficientChecks() {
  return ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"]
    .map((dimension) => ({
      dimension, result: "sufficient", reason: "O critério foi conferido na base vigente.", evidence: ["Trecho apresentado"]
    }));
}

function inspection(targetKind, targetId, {
  courseId = COURSE_ID,
  revision = 7,
  state = "current"
} = {}) {
  const pending = { state: "pending", basisHash: "b".repeat(64) };
  if (state === "pending") {
    return { contract: "aralearn.course-ai-inspection.v1", courseId, courseRevision: revision,
      targetKind, targetId, basisHash: pending.basisHash, inspection: pending };
  }
  const outcome = state === "human_preference_retained" ? state : "consistent";
  return {
    contract: "aralearn.course-ai-inspection.v1", courseId, courseRevision: revision,
    targetKind, targetId, basisHash: HASH,
    inspection: {
      state: "current", basisHash: HASH, inspectedAt: "2026-12-26T12:00:00.000Z",
      report: {
        summary: "A base foi conferida integralmente.", outcome,
        findings: outcome === "human_preference_retained" ? ["A escolha humana foi preservada."] : [],
        checks: sufficientChecks()
      }
    }
  };
}

function curriculum() {
  return { modules: [
    {
      id: "module-a", position: 0, title: "Módulo A planejado", objective: "Objetivo A",
      lessons: [{
        id: "lesson-a", position: 0, title: "Lição A", objective: "Objetivo da lição A",
        microsequences: [
          { id: "micro-a1", position: 0, title: "Micro A1", objective: "Objetivo A1", role: "explain", dependencyMicrosequenceIds: [] },
          { id: "micro-a2", position: 1, title: "Micro A2", objective: "Objetivo A2", role: "explain", dependencyMicrosequenceIds: ["micro-a1"] }
        ]
      }]
    },
    {
      id: "module-b", position: 1, title: "Módulo B planejado", objective: "Objetivo B",
      lessons: [{
        id: "lesson-b", position: 0, title: "Lição B", objective: "Objetivo da lição B",
        microsequences: [
          { id: "micro-b1", position: 0, title: "Micro B1", objective: "Objetivo B1", role: "explain", dependencyMicrosequenceIds: [] }
        ]
      }]
    }
  ] };
}

function plan(courseId = COURSE_ID, revision = 7, withCurriculum = true) {
  return {
    contract: "aralearn.course-instructional-plan.v3", courseId, courseRevision: revision,
    plan: {
      id: PLAN_ID, version: 1, title: "Curso sintético", objective: "Conferir fatos da autoria",
      ...(withCurriculum ? { curriculum: curriculum() } : {}), parts: []
    }
  };
}

function outline(courseId = COURSE_ID, revision = 7) {
  return {
    contract: "aralearn.course.v1", courseId, revision,
    outline: {
      courseId, title: "Curso sintético", goal: "Conferir fatos da autoria",
      modules: [
        { id: "module-a", title: "Módulo A atual", lessons: [{
          id: "lesson-a", title: "Lição A", topics: [], microsequences: [
            { id: "micro-a1", title: "Micro A1", studyUnitCount: 1 },
            { id: "micro-a2", title: "Micro A2", studyUnitCount: 0 }
          ]
        }] },
        { id: "module-b", title: "Módulo B atual", lessons: [{
          id: "lesson-b", title: "Lição B", topics: [], microsequences: [
            { id: "micro-b1", title: "Micro B1", studyUnitCount: 1 }
          ]
        }] }
      ]
    }
  };
}

function entityRow(entityType, entityId, parentType, parentId, position, content) {
  return { entityType, entityId, parentType, parentId, position, content, version: 1 };
}

function entityPages() {
  const moduleA = entityRow("module", "module-a", null, null, 0, { title: "Módulo A salvo" });
  const moduleB = entityRow("module", "module-b", null, null, 1, { title: "Módulo B salvo" });
  const lessonA = entityRow("lesson", "lesson-a", "module", "module-a", 0, { title: "Lição A" });
  const lessonB = entityRow("lesson", "lesson-b", "module", "module-b", 0, { title: "Lição B" });
  const microA1 = entityRow("microsequence", "micro-a1", "lesson", "lesson-a", 0, {
    title: "Micro A1", goal: "Objetivo A1", role: "explain",
    explanation: explanation("Explicação A1", "TEXTO-BRUTO-EXPLICACAO-A1")
  });
  const microA2 = entityRow("microsequence", "micro-a2", "lesson", "lesson-a", 1, {
    title: "Micro A2", goal: "Objetivo A2", role: "explain",
    explanation: explanation("Explicação A2", "TEXTO-BRUTO-EXPLICACAO-A2")
  });
  const microB1 = entityRow("microsequence", "micro-b1", "lesson", "lesson-b", 0, {
    title: "Micro B1", goal: "Objetivo B1", role: "explain"
  });
  const unitU1 = entityRow("study_unit", "unit-u1", "microsequence", "micro-a1", 1, {
    title: "Unidade U1", role: "theory", content: [component("unit-u1-paragraph", "TEXTO-BRUTO-UNIDADE-U1")]
  });
  const unitU2 = entityRow("study_unit", "unit-u2", "microsequence", "micro-b1", 1, {
    title: "Unidade U2", role: "theory", content: [component("unit-u2-paragraph", "TEXTO-BRUTO-UNIDADE-U2")]
  });
  return [
    { contract: "aralearn.course-entities.v1", courseId: COURSE_ID, revision: 7,
      items: [moduleA, lessonA, microA1, unitU1], hasMore: true,
      nextCursor: { entityType: "study_unit", entityId: "unit-u1" } },
    { contract: "aralearn.course-entities.v1", courseId: COURSE_ID, revision: 7,
      items: [moduleA, moduleB, lessonA, lessonB, microA1, microA2, microB1, unitU1, unitU2],
      hasMore: false, nextCursor: null }
  ];
}

test("reúne contagens distintas da página e dos objetos atuais e confirma a revisão", async () => {
  const calls = { entities: [], inspections: [], course: 0, outline: 0, plan: 0 };
  const pages = entityPages();
  const outcomes = new Map([
    ["microsequence_explanation:micro-a1", inspection("microsequence_explanation", "micro-a1")],
    ["microsequence_explanation:micro-a2", inspection("microsequence_explanation", "micro-a2", { state: "human_preference_retained" })],
    ["study_unit:unit-u1", inspection("study_unit", "unit-u1")],
    ["study_unit:unit-u2", inspection("study_unit", "unit-u2", { state: "pending" })]
  ]);
  const api = {
    async loadAuthoringPlan() { calls.plan += 1; return plan(); },
    async loadAuthoringOutline() { calls.outline += 1; return outline(); },
    async getCourseEntities(_courseId, options) {
      calls.entities.push(structuredClone(options));
      return structuredClone(pages[calls.entities.length - 1]);
    },
    async getContentInspection(_courseId, targetKind, targetId) {
      calls.inspections.push({ targetKind, targetId });
      return structuredClone(outcomes.get(`${targetKind}:${targetId}`));
    },
    async getCourse(_courseId, options) {
      calls.course += 1;
      assert.deepEqual(options, { ownerOnly: true });
      return { contract: "aralearn.course.v1", courseId: COURSE_ID, revision: 7 };
    }
  };

  const facts = await loadCourseAuthoringFacts(api, COURSE_ID.toUpperCase());
  assert.equal(facts.revision, 7);
  assert.equal(facts.modules, 2);
  assert.equal(facts.lessons, 2);
  assert.equal(facts.microsequences, 3);
  assert.equal(facts.materialized, 1);
  assert.equal(facts.units, 2);
  assert.equal(facts.explanations, 2);
  assert.equal(facts.expected, 4);
  assert.equal(facts.inspected, 2);
  assert.deepEqual(facts.outline, [
    { title: "Módulo A atual", state: "partially_materialized" },
    { title: "Módulo B atual", state: "planned" }
  ]);
  assert.match(facts.summary, /2 módulos/iu);
  assert.match(facts.summary, /2 de 4/iu);
  assert.match(facts.summary, /não equivale à conclusão do Curso.*progresso.*aprovação humana/iu);
  assert.doesNotMatch(JSON.stringify(facts), /TEXTO-BRUTO/iu);
  assert.deepEqual(calls.entities.map(({ revision, cursor, limit, ownerOnly }) => ({ revision, cursor, limit, ownerOnly })), [
    { revision: 7, cursor: null, limit: 500, ownerOnly: true },
    { revision: 7, cursor: { entityType: "study_unit", entityId: "unit-u1" }, limit: 500, ownerOnly: true }
  ]);
  assert.deepEqual(calls.inspections.map(({ targetKind, targetId }) => `${targetKind}:${targetId}`), [
    "microsequence_explanation:micro-a1", "microsequence_explanation:micro-a2",
    "study_unit:unit-u1", "study_unit:unit-u2"
  ]);
  assert.equal(calls.course, 1);
  assert.equal(calls.plan, 1);
  assert.equal(calls.outline, 1);
  assert.equal(isCourseContentInspectionSatisfied(outcomes.get("microsequence_explanation:micro-a2").inspection), false);
});

test("conversa com o CourseApiClient real pelos métodos públicos existentes", async () => {
  const pages = entityPages();
  const calls = [];
  let entityPage = 0;
  const client = new CourseApiClient({
    projectUrl: "https://project.invalid", publishableKey: "sb_publishable_test",
    authClient: { getAccessToken: async () => "synthetic-token" },
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ pathname: parsed.pathname, query: Object.fromEntries(parsed.searchParams), method: init.method, body });
      if (parsed.pathname.includes("/rest/v1/rpc/")) {
        if (parsed.pathname.endsWith("/list_owned_course_entities_v1")) {
          return jsonResponse(pages[entityPage++]);
        }
        if (parsed.pathname.endsWith("/get_course_ai_inspection_v1")) {
          const state = body.p_target_kind === "microsequence_explanation" && body.p_target_id === "micro-a2"
            ? "human_preference_retained" : body.p_target_kind === "study_unit" && body.p_target_id === "unit-u2"
              ? "pending" : "current";
          return jsonResponse(inspection(body.p_target_kind, body.p_target_id, { state }));
        }
        if (parsed.pathname.endsWith("/get_owned_course_v1")) {
          return jsonResponse({ contract: "aralearn.course.v1", courseId: COURSE_ID, revision: 7 });
        }
      } else if (parsed.searchParams.get("view") === "outline") {
        return jsonResponse({ ok: true, data: outline() });
      } else if (parsed.pathname.endsWith("/instructional-plan")) {
        return jsonResponse({ ok: true, data: plan() });
      }
      throw new Error(`Chamada inesperada: ${parsed.pathname}`);
    }
  });

  const facts = await loadCourseAuthoringFacts(client, COURSE_ID);
  assert.equal(facts.materialized, 1);
  assert.equal(facts.inspected, 2);
  assert.equal(facts.expected, 4);
  assert.ok(calls.some((call) => call.method === "GET" && call.pathname.endsWith("/instructional-plan")));
  assert.ok(calls.some((call) => call.method === "GET" && call.query.view === "outline"));
  const entityCalls = calls.filter((call) => call.pathname.endsWith("/list_owned_course_entities_v1"));
  assert.equal(entityCalls.length, 2);
  assert.equal(entityCalls[0].body.p_limit, 500);
  assert.equal(entityCalls[0].body.p_expected_revision, 7);
  assert.equal(entityCalls[0].body.p_after_entity_type, null);
  assert.equal(entityCalls[1].body.p_after_entity_type, "study_unit");
  assert.equal(calls.some((call) => call.pathname.endsWith("/list_course_entities_v1")), false);
  assert.equal(calls.filter((call) => call.pathname.endsWith("/get_course_ai_inspection_v1")).length, 4);
});

test("refaz a coleta quando a revisão muda antes da confirmação final", async () => {
  const seenRevisions = [];
  let attempt = 0;
  let confirmations = 0;
  const api = {
    async loadAuthoringPlan() {
      attempt += 1;
      return plan(COURSE_ID, attempt === 1 ? 7 : 8);
    },
    async loadAuthoringOutline() {
      return outline(COURSE_ID, attempt === 1 ? 7 : 8);
    },
    async getCourseEntities(_courseId, options) {
      seenRevisions.push(options.revision);
      return { contract: "aralearn.course-entities.v1", courseId: COURSE_ID, revision: options.revision,
        items: [], hasMore: false, nextCursor: null };
    },
    async getContentInspection() { throw new Error("Não deveria consultar inspeção sem alvos."); },
    async getCourse() {
      confirmations += 1;
      return { courseId: COURSE_ID, revision: 8 };
    }
  };

  const facts = await loadCourseAuthoringFacts(api, COURSE_ID);
  assert.equal(facts.revision, 8);
  assert.equal(attempt, 2);
  assert.deepEqual(seenRevisions, [7, 8]);
  assert.equal(confirmations, 2);
  assert.equal(facts.materialized, 0);
  assert.equal(facts.inspected, 0);
  assert.equal(facts.expected, 0);
});

test("falha se outra identidade de Curso ou revisão persistir depois da nova tentativa", async () => {
  let attempts = 0;
  const api = {
    async loadAuthoringPlan() { attempts += 1; return plan(); },
    async loadAuthoringOutline() { return outline(); },
    async getCourseEntities() {
      return { contract: "aralearn.course-entities.v1", courseId: OTHER_COURSE_ID, revision: 7,
        items: [], hasMore: false, nextCursor: null };
    },
    async getCourse() { return { courseId: COURSE_ID, revision: 7 }; }
  };

  await assert.rejects(
    () => loadCourseAuthoringFacts(api, COURSE_ID),
    (error) => error.code === "course_revision_changed" && error.status === 409 && attempts === 2
  );
});

test("retorna null nas contagens indisponíveis e mantém a vista sem inferir produção", async () => {
  const api = {
    async loadAuthoringPlan() { return plan(COURSE_ID, 7, false); },
    async getCourse() { return { courseId: COURSE_ID, revision: 7 }; }
  };

  const facts = await loadCourseAuthoringFacts(api, COURSE_ID);
  assert.deepEqual(facts, {
    revision: 7, modules: null, lessons: null, microsequences: null,
    materialized: null, units: null, explanations: null, inspected: null, expected: null,
    summary: facts.summary,
    outline: []
  });
  assert.match(facts.summary, /estrutura curricular não pôde ser contada/iu);
  assert.match(facts.summary, /produção gravada está indisponível/iu);
  assert.match(facts.summary, /não equivale à conclusão do Curso.*progresso.*aprovação humana/iu);
});

test("sem API de inspeção mantém as metas comprovadas e marca os pareceres como indisponíveis", async () => {
  const pages = entityPages();
  const api = {
    async loadAuthoringPlan() { return plan(); },
    async loadAuthoringOutline() { return outline(); },
    async getCourseEntities(_courseId, { cursor }) {
      return structuredClone(pages[cursor ? 1 : 0]);
    },
    async getCourse() { return { courseId: COURSE_ID, revision: 7 }; }
  };

  const facts = await loadCourseAuthoringFacts(api, COURSE_ID);
  assert.equal(facts.materialized, 1);
  assert.equal(facts.explanations, 2);
  assert.equal(facts.units, 2);
  assert.equal(facts.expected, 4);
  assert.equal(facts.inspected, null);
  assert.match(facts.summary, /satisfeitos estão indisponíveis.*4 alvos seriam esperados/iu);
});

test("não conta explicação vazia como conteúdo nem interpreta resposta nula de inspeção como ausência de parecer", async () => {
  const emptyExplanation = entityRow("microsequence", "micro-a1", "lesson", "lesson-a", 0, {
    title: "Micro A1", goal: "Objetivo A1", role: "explain",
    explanation: { title: "Rascunho vazio", content: [{ id: "empty", package: "aralearn.resource.paragraph", version: "1.0.0", data: {} }] }
  });
  const unit = entityRow("study_unit", "unit-u1", "microsequence", "micro-a1", 1, {
    title: "Unidade U1", role: "theory", content: []
  });
  const api = {
    async loadAuthoringPlan() {
      const value = plan();
      value.plan.curriculum.modules = [value.plan.curriculum.modules[0]];
      return value;
    },
    async getCourseEntities() {
      return { contract: "aralearn.course-entities.v1", courseId: COURSE_ID, revision: 7,
        items: [emptyExplanation, unit], hasMore: false, nextCursor: null };
    },
    async getContentInspection() { return null; },
    async getCourse() { return { courseId: COURSE_ID, revision: 7 }; }
  };

  const facts = await loadCourseAuthoringFacts(api, COURSE_ID);
  assert.equal(facts.explanations, 0);
  assert.equal(facts.materialized, 0);
  assert.equal(facts.units, 1);
  assert.equal(facts.expected, 1);
  assert.equal(facts.inspected, null);
  assert.equal(facts.outline.every(({ state }) => state === "planned"), true);
});
