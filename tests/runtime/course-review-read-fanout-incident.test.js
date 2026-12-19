import { preparedReadFixture } from "../support/preparedReadFixture.js";
// Regressão do incidente de leitura (outubro de 2026): a seleção explícita de
// unidades em preparar_revisao precisa respeitar o cap da página lógica
// (12 alvos / 65536 bytes UTF-8) ANTES das leituras caras, conservando ordem,
// identidades, bases correntes da Explicação e retomada por continuação
// persistida (transporte em memória e prova PGlite); nenhuma chamada hospedada.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { executeHumanCourseTask } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import { AuthoringApiError, readDependencyDiagnostic, withDependencyDiagnostic }
  from "../../supabase/functions/_shared/aralearn-authoring/errors.js";
import { normalizeMicrosequenceExplanation } from "../../src/domain/courseExplanation.js";
import { preparedReadDatabase } from "../support/preparedHumanReadPglite.js";

const UNIT_COUNT = 47;
const COURSE = Object.freeze({ id: "1a000000-0000-4000-8000-000000000001", revision: 41 });
const PART = "3a000000-0000-4000-8000-000000000001";
const MS = "ms-protocolos";
const MS_TITLE = "Protocolos e portas";
const TITLE = "Curso sintético do incidente";
const PRINCIPAL = Object.freeze({ actorId: "2a000000-0000-4000-8000-000000000001",
  scopes: ["authoring:read", "authoring:write"] });
const MAX_PAGE_ITEMS = 12;
const MAX_PAGE_BYTES = 65536;
const encoder = new TextEncoder();

const unitText = (index, size, multibyte = false) => {
  if (multibyte) return "中".repeat(size);
  const base = `Unidade ${index}: α 中 😀 — `;
  const pad = "protocolo serviço porta host ".repeat(Math.ceil(size / 27));
  return (base + pad).slice(0, size);
};

function studyUnit(index, size, multibyte, microsequenceId = MS, microsequenceTitle = MS_TITLE) {
  return { ordinal: index, version: 5,
    curriculumPath: { didacticMicrosequence: { id: microsequenceId, title: microsequenceTitle } },
    studyUnit: { id: `unit-${index}`, version: 5, title: `Unidade ${index}`, kind: "theory",
      content: [{ id: `paragraph-${index}`, package: "aralearn.resource.paragraph", version: "1.0.0",
        data: { text: unitText(index, size, multibyte) } }],
      response: null, feedback: [] },
    authorship: {} };
}

function explanation() {
  return normalizeMicrosequenceExplanation({ title: "Explicação sintética da prova",
    content: [{ id: "explanation-paragraph-1", package: "aralearn.resource.paragraph", version: "1.0.0",
      data: { text: "Texto sintético mínimo que define o termo fictício e o relaciona ao objetivo da prova focal." } }] });
}

function microsequence(id = MS, title = MS_TITLE) {
  return { id, title, position: 0, goal: "Relacionar protocolos, serviços e portas.",
    objective: "Relacionar protocolos, serviços e portas.",
    explanationPlan: { purpose: "Explicitar a relação.", prerequisites: [], relations: [], sourceIds: [] },
    explanation: explanation(), contentReview: { state: "draft" } };
}

function withoutPlanContentReviews(value) {
  const result = structuredClone(value);
  for (const moduleValue of result.plan.curriculum.modules) {
    for (const lesson of moduleValue.lessons) {
      for (const item of lesson.microsequences) delete item.contentReview;
    }
  }
  for (const part of result.plan.parts) {
    for (const item of part.microsequences) delete item.contentReview;
  }
  return result;
}

function leanReviewPlan(value, courseId) {
  const plan = withoutPlanContentReviews(value).plan;
  const curriculumByMicrosequenceId = new Map(plan.curriculum.modules.flatMap(moduleValue =>
    moduleValue.lessons.flatMap(lesson => lesson.microsequences.map(microsequence =>
      [microsequence.id, microsequence]))));
  return {
    contract: "aralearn.course-review-plan.v1",
    courseId,
    courseRevision: value.courseRevision,
    plan: {
      id: plan.id, version: plan.version, title: plan.title, objective: plan.objective,
      audience: plan.audience, curriculumMapStatus: plan.curriculumMapStatus,
      declaredPrerequisites: structuredClone(plan.declaredPrerequisites),
      curriculum: { modules: plan.curriculum.modules.map(moduleValue => ({
        id: moduleValue.id, position: moduleValue.position, title: moduleValue.title, objective: moduleValue.objective,
        lessons: moduleValue.lessons.map(lesson => ({
          id: lesson.id, position: lesson.position, title: lesson.title, objective: lesson.objective,
          microsequences: lesson.microsequences.map(microsequence => ({
            id: microsequence.id, position: microsequence.position, title: microsequence.title,
            objective: microsequence.objective, explanationPlan: structuredClone(microsequence.explanationPlan),
            explanation: structuredClone(microsequence.explanation),
            dependencyMicrosequenceIds: structuredClone(microsequence.dependencyMicrosequenceIds ?? microsequence.dependsOn ?? [])
          }))
        }))
      })) },
      curriculumScopeItems: plan.curriculumScopeItems.map(scopeItem => ({
        id: scopeItem.id, position: scopeItem.position, statement: scopeItem.statement,
        curriculumTargets: structuredClone(scopeItem.curriculumTargets ?? [])
      })),
      parts: plan.parts.map(part => ({
        id: part.id, position: part.position, title: part.title, intent: part.intent,
        progression: structuredClone(part.progression ?? []), version: part.version,
        microsequences: part.microsequences.map(entry => {
          const source = curriculumByMicrosequenceId.get(entry.id);
          return {
            id: entry.id, productionPosition: entry.productionPosition,
            curriculumPath: structuredClone(entry.curriculumPath),
            title: source?.title, goal: source?.objective,
            explanationPlan: structuredClone(source?.explanationPlan),
            explanation: structuredClone(source?.explanation)
          };
        })
      })),
      updatedAt: plan.updatedAt
    }
  };
}

function createAdapter({ unitCount = UNIT_COUNT, unitSize = 1500, multibyte = false,
  reviewProjection = "full", persistentRead = true } = {}) {
  const units = Array.from({ length: unitCount }, (_, index) => studyUnit(index + 1, unitSize, multibyte));
  const calls = { courses: [], units: [], unitBodies: [], outlines: [], reviews: [], inspections: [], annotations: [], sources: [], events: [],
    instructionalPlans: [], reviewPlans: [], preparedStamps: [], preparedSaves: [], preparedReads: [] };
  const totals = { instructionalPlans: 0, reviewPlans: 0 };
  const persistence = persistentRead ? preparedReadFixture() : null;
  const plan = { courseRevision: COURSE.revision, plan: { id: "plan-review", version: 2,
    title: TITLE, objective: "Objetivo sintético", updatedAt: "2026-10-17T00:00:00Z",
    audience: "Turma sintética", declaredPrerequisites: [], curriculumMapStatus: "approved",
    instructionalAnalysisUnits: [{ id: "analysis-unused", statement: "Proveniência descartada." }],
    evidenceRequirements: [], curriculumScopeItems: [{ id: "scope-1", position: 0,
      statement: "Cobertura preservada", state: "planned", developedIn: [],
      curriculumTargets: [{ moduleId: "module-1", lessonId: "lesson-1", didacticMicrosequenceIds: [MS] }] }],
    curriculum: { modules: [{ id: "module-1", position: 0, title: "Módulo", lessons: [
      { id: "lesson-1", position: 0, title: "Lição", microsequences: [{ ...microsequence(), position: 0, scopeItemIds: ["scope-1"],
        dependencyMicrosequenceIds: [] }] }] }] },
    parts: [{ id: PART, position: 0, title: "Parte única", intent: "Cobrir protocolos.",
      progression: [], version: 1, progress: { state: "planned" },
      microsequences: [{ ...microsequence(), productionPosition: 0, studyUnitCount: 1,
        curriculumPath: { moduleId: "module-1", moduleTitle: "Módulo", lessonId: "lesson-1", lessonTitle: "Lição" } }] }] } };
  const adapter = {
    calls, totals, plan, revision: COURSE.revision, publicAppUrl: "https://app.example/",
    // Versão independente do conjunto de observações: por contrato do banco ela não
    // pertence à revisão do curso e precisa invalidar qualquer cursor persistido.
    annotationSetVersion: 1,
    preparedGeneration: 0,
    selectionFingerprint: "a".repeat(64),
    annotationItems: { 1: [] },
    reset() { for (const key of Object.keys(calls)) calls[key].length = 0; },
    async resolvePrincipal() { return { ...PRINCIPAL, authenticationKind: "oauth" }; },
    ...(persistence ? {
      async getPreparedHumanReadStamp(input) {
        calls.preparedStamps.push(input);
        return persistence.getPreparedHumanReadStamp.call(adapter, input);
      },
      async savePreparedHumanRead(input) {
        calls.preparedSaves.push(input);
        return persistence.savePreparedHumanRead.call(adapter, input);
      },
      async readPreparedHumanRead(input) {
        calls.preparedReads.push(input);
        return persistence.readPreparedHumanRead.call(adapter, input);
      },
      discardPreparedHumanRead(readId) { return persistence.discardPreparedHumanRead(readId); }
    } : {}),
    async listCourses() { return { items: [{ courseId: COURSE.id, title: TITLE }], hasMore: false, nextCursor: null }; },
    async getCourse(input) { calls.courses.push(input);
      return { courseId: input.courseId, revision: adapter.revision, annotationSetVersion: adapter.annotationSetVersion,
        title: TITLE }; },
    async getCourseInstructionalPlan(input) { calls.instructionalPlans.push(input);
      totals.instructionalPlans += 1;
      return { ...structuredClone(plan), courseRevision: adapter.revision }; },
    async getCourseReviewPlan(input) { calls.reviewPlans.push(input); calls.events.push("review-plan");
      totals.reviewPlans += 1;
      const full = withoutPlanContentReviews({ ...plan, courseRevision: adapter.revision });
      const sourceFingerprint = createHash("sha256").update(JSON.stringify(full)).digest("hex");
      if (reviewProjection === "lean") {
        const projected = leanReviewPlan(full, input.courseId);
        const selected = new Set(input.explanationIds ?? []);
        for (const moduleValue of projected.plan.curriculum.modules) for (const lesson of moduleValue.lessons) {
          for (const item of lesson.microsequences) if (!selected.has(item.id)) item.explanation = null;
        }
        return { ...projected, sourceFingerprint };
      }
      return { contract: "aralearn.course-instructional-plan.v3", courseId: input.courseId,
        ...full, sourceFingerprint }; },
    async getCourseInspectionTriageOutline(input) { calls.outlines.push(input); calls.events.push("outline");
      const outlineModules = adapter.plan.plan.curriculum.modules.map(moduleValue => ({ id: moduleValue.id,
        title: moduleValue.title, position: moduleValue.position, lessons: moduleValue.lessons.map(lesson => ({
          id: lesson.id, title: lesson.title, position: lesson.position,
          microsequences: lesson.microsequences.map(item => ({ id: item.id, title: item.title, position: item.position }))
        })) }));
      const outlineParts = adapter.plan.plan.parts.map(part => ({ id: part.id, title: part.title,
        position: part.position, microsequences: part.microsequences.map(item => ({ id: item.id,
          title: item.title, productionPosition: item.productionPosition })) }));
      return { contract: "aralearn.course-inspection-triage-outline.v1", courseId: input.courseId,
        courseRevision: adapter.revision, plan: { title: TITLE,
          curriculum: { modules: outlineModules }, parts: outlineParts,
          studyUnits: units.map((item, index) => ({ id: item.studyUnit.id, title: item.studyUnit.title,
            ordinal: index + 1, curriculumPath: { moduleId: "module-1", lessonId: "lesson-1",
              didacticMicrosequenceId: MS }, authoringPartId: item.ordinal > 2 ? PART : null })) } }; },
    async getCourseContentReview(input) { calls.reviews.push(input);
      return { contract: "aralearn.course-content-review.v1", courseId: input.courseId, courseRevision: adapter.revision,
        targetKind: input.targetKind, targetId: input.targetId, entityVersion: 5, basisHash: "a".repeat(64),
        contentReview: { state: "draft" }, reviewPolicy: "saved" }; },
    async getCourseContentInspection(input) { calls.inspections.push(input);
      return { contract: "aralearn.course-ai-inspection.v1", courseId: input.courseId, courseRevision: adapter.revision,
        targetKind: input.targetKind, targetId: input.targetId, basisHash: "b".repeat(64),
        inspection: { state: "unregistered", basisHash: "b".repeat(64) },
        pedagogicalBasis: { targetKind: input.targetKind, targetId: input.targetId, audience: null,
          microsequence: (() => { const value = microsequence(); delete value.explanation; return value; })(),
          planItems: [], dependencies: [], studyUnits: [], citations: [], additionalContext: {} } }; },
    async getCourseContentInspectionReceipt() { return null; },
    async listCourseStudyUnits(input) { calls.units.push(input); calls.events.push("unit-page");
      if (input.anchorStudyUnitId) {
        const item = units.find(unit => unit.studyUnit.id === input.anchorStudyUnitId);
        if (item) calls.unitBodies.push(item.studyUnit.id);
        const index = item ? units.indexOf(item) : -1;
        const canonical = item ? { ...structuredClone(item),
          ordinal: input.scopeKind === "authoring_part" ? index - 1 : index + 1,
          curriculumPath: { module: { id: "module-1" }, lesson: { id: "lesson-1" },
            didacticMicrosequence: { id: MS } },
          authoringPart: index >= 2 ? { id: PART } : null } : null;
        return { courseRevision: adapter.revision, items: canonical ? [canonical] : [], hasMore: false, nextCursor: null };
      }
      const start = input.cursorStudyUnitId === null || input.cursorStudyUnitId === undefined
        ? 0 : Number(String(input.cursorStudyUnitId).split("-").at(-1));
      const limit = Number.isSafeInteger(input.limit) && input.limit > 0 ? input.limit : 12;
      const items = units.slice(start, start + limit);
      calls.unitBodies.push(...items.map(item => item.studyUnit.id));
      const end = start + items.length;
      return { items: structuredClone(items), hasMore: end < units.length,
        nextCursor: end < units.length ? { studyUnitId: `unit-${end}` } : null }; },
    async getCourseSources(input) { calls.sources.push(input);
      if (input.mode === "target") return { items: [{ targetKind: input.targetKind, targetId: input.targetId,
        sourceLinks: [] }], nextCursor: null };
      return { items: [], nextCursor: null }; },
    async getCourseAnchoredAnnotations() { calls.annotations.push(true);
      return { items: structuredClone(adapter.annotationItems[adapter.annotationSetVersion] ?? []),
        annotationSetVersion: adapter.annotationSetVersion,
        courseRevision: adapter.revision, hasMore: false, nextCursor: null }; }
  };
  return { adapter, calls, units };
}

test("revisão formal persistida mantém bases e bytes entre adapters sem repetir fontes/inspeções/plano", async () => {
  const sql = await preparedReadDatabase({ courseId: COURSE.id, actorId: PRINCIPAL.actorId, revision: COURSE.revision });
  try {
    const original = createAdapter({ unitCount: 1, unitSize: 80_000, reviewProjection: "lean" });
    const baseline = await readAll(original.adapter, { curso: TITLE, unidades: [1], auditoria: true });
    // O adaptador sintético fornece apenas os dados; o PGlite conserva a
    // persistência real do recorte ao cruzar adapters.
    const fixture = createAdapter({ unitCount: 1, unitSize: 80_000, reviewProjection: "lean", persistentRead: false });
    const firstAdapter = Object.assign(sql.adapter(), fixture.adapter);
    const args = { curso: TITLE, unidades: [1], auditoria: true };
    let response = await executeHumanCourseTask({ adapter: firstAdapter, principal: PRINCIPAL,
      name: "preparar_revisao", rawArguments: args }), literal = "", count = 0;
    const initialCalls = structuredClone(fixture.calls);
    while (true) {
      literal += response.context.fragmento.texto; count++;
      if (!response.context.temMais) break;
      const before = sql.calls.length;
      response = await executeHumanCourseTask({ adapter: sql.adapter(), principal: PRINCIPAL,
        name: "preparar_revisao", rawArguments: { ...args, continuacao: response.context.continuacao } });
      assert.equal(sql.calls.length, before + 1);
      assert.equal(sql.calls.at(-1).name, "read_prepared_course_read_for_actor_v1");
    }
    assert.ok(count > 5);
    assert.deepEqual(fixture.calls, initialCalls);
    assert.ok(initialCalls.inspections.length > 0);
    assert.equal(fixture.adapter.totals.reviewPlans, 1);
    assert.deepEqual(JSON.parse(literal), baseline.pages[0]);
  } finally { await sql.db.close(); }
});

function configureReviewPageScope(adapter, units, microsequences, { unitMicrosequenceIds = [], partUnitIds = [],
  partMicrosequenceIds = microsequences.map(item => item.id) } = {}) {
  const partUnits = new Set(partUnitIds);
  const specsById = new Map(microsequences.map(item => [item.id, item]));
  units.forEach((unit, index) => {
    const selected = specsById.get(unitMicrosequenceIds[index] ?? microsequences[0]?.id);
    assert.ok(selected, `unit-${index + 1} has a configured microsequence`);
    unit.curriculumPath.didacticMicrosequence = { id: selected.id, title: selected.title };
  });
  const moduleValue = adapter.plan.plan.curriculum.modules[0];
  const lesson = moduleValue.lessons[0];
  const microById = new Map(microsequences.map((item, position) => [item.id, {
    ...microsequence(item.id, item.title), position, scopeItemIds: ["scope-1"], dependencyMicrosequenceIds: []
  }]));
  lesson.microsequences = [...microById.values()];
  adapter.plan.plan.parts[0].microsequences = partMicrosequenceIds.map((id, productionPosition) => {
    const item = specsById.get(id);
    assert.ok(item, `parte inclui microssequência conhecida ${id}`);
    return {
      ...structuredClone(microById.get(item.id)), productionPosition,
      studyUnitCount: units.filter(unit => unit.curriculumPath.didacticMicrosequence.id === item.id &&
        partUnits.has(unit.studyUnit.id)).length,
      curriculumPath: { moduleId: moduleValue.id, moduleTitle: moduleValue.title,
        lessonId: lesson.id, lessonTitle: lesson.title }
    };
  });

  const indexedUnits = units.map((unit, index) => {
    const micro = unit.curriculumPath.didacticMicrosequence;
    const inPart = partUnits.has(unit.studyUnit.id);
    return { unit, id: unit.studyUnit.id, microsequenceId: micro.id, microsequenceTitle: micro.title,
      authoringPartId: inPart ? PART : null, globalOrdinal: index + 1 };
  });
  adapter.getCourseInspectionTriageOutline = async input => {
    adapter.calls.outlines.push(input);
    adapter.calls.events.push("outline");
    const outlineModules = adapter.plan.plan.curriculum.modules.map(value => ({ id: value.id,
      title: value.title, position: value.position, lessons: value.lessons.map(current => ({
        id: current.id, title: current.title, position: current.position,
        microsequences: current.microsequences.map(item => ({ id: item.id, title: item.title, position: item.position }))
      })) }));
    const outlineParts = adapter.plan.plan.parts.map(value => ({ id: value.id, title: value.title,
      position: value.position, microsequences: value.microsequences.map(item => ({ id: item.id,
        title: item.title, productionPosition: item.productionPosition })) }));
    return { contract: "aralearn.course-inspection-triage-outline.v1", courseId: COURSE.id,
      courseRevision: adapter.revision, plan: { title: TITLE,
        curriculum: { modules: outlineModules }, parts: outlineParts,
        studyUnits: indexedUnits.map(item => ({ id: item.id, title: item.unit.studyUnit.title,
          ordinal: item.authoringPartId ? indexedUnits.filter(value => value.authoringPartId === item.authoringPartId)
            .findIndex(value => value.id === item.id) + 1 : item.globalOrdinal,
          curriculumPath: { moduleId: moduleValue.id, lessonId: lesson.id,
            didacticMicrosequenceId: item.microsequenceId }, authoringPartId: item.authoringPartId })) } };
  };
  adapter.listCourseStudyUnits = async input => {
    adapter.calls.units.push(input);
    adapter.calls.events.push("unit-page");
    let scoped = indexedUnits;
    if (input.scopeKind === "authoring_part") scoped = scoped.filter(item => item.authoringPartId === input.scopeId);
    if (input.scopeKind === "didactic_microsequence") scoped = scoped.filter(item => item.microsequenceId === input.scopeId);
    if (input.anchorStudyUnitId) {
      const index = scoped.findIndex(item => item.id === input.anchorStudyUnitId);
      const item = index < 0 ? null : scoped[index];
      if (item) adapter.calls.unitBodies.push(item.id);
      return { courseRevision: adapter.revision, items: item ? [{ ...structuredClone(item.unit),
        ordinal: index + 1, curriculumPath: { module: { id: moduleValue.id }, lesson: { id: lesson.id },
          didacticMicrosequence: { id: item.microsequenceId, title: item.microsequenceTitle } },
        authoringPart: item.authoringPartId ? { id: item.authoringPartId } : null }] : [],
        hasMore: false, nextCursor: null };
    }
    const cursorIndex = input.cursorStudyUnitId == null ? -1 : scoped.findIndex(item => item.id === input.cursorStudyUnitId);
    if (input.cursorStudyUnitId != null && cursorIndex < 0) {
      return { courseRevision: adapter.revision, items: [], hasMore: false, nextCursor: null };
    }
    const start = cursorIndex + 1;
    const selected = [];
    let bytes = 0;
    for (let index = start; index < scoped.length; index += 1) {
      const item = scoped[index];
      const canonical = { ...structuredClone(item.unit),
        ordinal: index + 1, curriculumPath: { module: { id: moduleValue.id }, lesson: { id: lesson.id },
          didacticMicrosequence: { id: item.microsequenceId, title: item.microsequenceTitle } },
        authoringPart: item.authoringPartId ? { id: item.authoringPartId } : null };
      const size = Buffer.byteLength(JSON.stringify(canonical));
      if (selected.length && (selected.length >= input.limit || bytes + size > input.maxBytes)) break;
      selected.push({ item, canonical });
      bytes += size;
    }
    adapter.calls.unitBodies.push(...selected.map(value => value.item.id));
    return { courseRevision: adapter.revision, items: selected.map(value => value.canonical),
      hasMore: start + selected.length < scoped.length,
      nextCursor: start + selected.length < scoped.length && selected.length
        ? { studyUnitId: selected.at(-1).item.id } : null };
  };
}

const execute = (adapter, args) => executeHumanCourseTask({ adapter, principal: PRINCIPAL,
  name: "preparar_revisao", rawArguments: { curso: TITLE, auditoria: true, ...args } });

const studyUnitReviews = calls => calls.reviews.filter(review => review.targetKind === "study_unit").length;

const allInspections = calls => calls.inspections.length;

// Leitor resiliente: segue continuações de página e reconstrói fragmentos literais.
async function readAll(adapter, baseArgs) {
  const pages = [];
  const perCallReviews = [];
  const perCallInspections = [];
  const perCallReviewPlans = [];
  const perCallReviewPlanExplanationIds = [];
  const perCallUnitBodies = [];
  const perCallUnitRequests = [];
  const perCallPreparedSaves = [];
  const perCallPreparedReads = [];
  const perPageFragments = [];
  let cursor;
  let literal = "";
  let fragments = 0;
  let fragmentsInPage = 0;
  let guard = 0;
  while (true) {
    assert.ok(++guard < 400, "a leitura não pode entrar em laço");
    adapter.reset();
    const response = await execute(adapter, { ...baseArgs, ...(cursor === undefined ? {} : { continuacao: cursor }) });
    perCallReviews.push(studyUnitReviews(adapter.calls));
    perCallInspections.push(allInspections(adapter.calls));
    perCallReviewPlans.push(adapter.calls.reviewPlans.length);
    perCallReviewPlanExplanationIds.push(adapter.calls.reviewPlans[0]?.explanationIds ?? []);
    perCallUnitBodies.push(adapter.calls.unitBodies.slice());
    perCallUnitRequests.push(adapter.calls.units.slice());
    perCallPreparedSaves.push(adapter.calls.preparedSaves.length);
    perCallPreparedReads.push(adapter.calls.preparedReads.length);
    const page = response.context;
    if (page.fragmento) {
      fragments += 1;
      fragmentsInPage += 1;
      assert.equal(page.fragmento.inicio, literal.length, "fragmento contíguo");
      assert.equal(page.fragmento.formato, "application/json");
      literal += page.fragmento.texto;
      if (page.fragmento.fim < page.fragmento.total) { cursor = page.continuacao; continue; }
      assert.equal(literal.length, page.fragmento.total);
      pages.push(JSON.parse(literal));
      literal = "";
      perPageFragments.push(fragmentsInPage);
      fragmentsInPage = 0;
      cursor = page.continuacao;
      if (cursor === null || cursor === undefined) break;
      continue;
    }
    pages.push(page);
    perPageFragments.push(1);
    cursor = page.continuacao;
    if (!page.temMais) break;
  }
  assert.equal(perPageFragments.length, pages.length, "cada página lógica é contabilizada uma vez");
  return { pages, perCallReviews, perCallInspections, perCallReviewPlans, perCallUnitBodies,
    perCallUnitRequests, perCallPreparedSaves, perCallPreparedReads,
    perCallReviewPlanExplanationIds, perPageFragments, fragments };
}

const pageUnitIds = pages => pages.flatMap(page => (page.studyUnits ?? []).map(entry => entry.studyUnit.id));

function reviewPlanIdsByPage(result) {
  let offset = 0;
  return result.perPageFragments.map(fragmentCount => {
    const counts = result.perCallReviewPlans.slice(offset, offset + fragmentCount);
    const calls = result.perCallReviewPlanExplanationIds.slice(offset, offset + fragmentCount);
    offset += fragmentCount;
    assert.equal(counts[0], 1, "cada página materializa um único plano de revisão");
    assert.ok(Array.isArray(calls[0]), "o foco do plano pertence à abertura da página");
    for (let index = 1; index < counts.length; index += 1) {
      assert.equal(counts[index], 0, "fragmento persistido não reexecuta a projeção do plano");
      assert.deepEqual(calls[index], [], "fragmento persistido não pede novo foco");
    }
    return calls[0];
  });
}

// A identidade s do leitor persistido é um UUID novo por materialização; o
// restante do cursor lógico precisa coincidir entre caminhos equivalentes.
function comparableContext(context) {
  const value = structuredClone(context);
  if (typeof value.continuacao === "string") {
    const token = JSON.parse(Buffer.from(value.continuacao, "base64url").toString("utf8"));
    delete token.s;
    value.continuacao = token;
  }
  return value;
}

const scopedMicroSpecs = [
  { id: "ms-page-a", title: "Explicação A" },
  { id: "ms-page-b", title: "Explicação B" },
  { id: "ms-empty", title: "Explicação sem unidades" }
];

test("seleção global projeta explicações pela página e inclui vazias só na primeira", async () => {
  const { adapter, units } = createAdapter({ unitCount: 14, unitSize: 1_000 });
  configureReviewPageScope(adapter, units, scopedMicroSpecs, {
    unitMicrosequenceIds: [...Array(13).fill("ms-page-a"), "ms-page-b"]
  });
  const result = await readAll(adapter, {});

  assert.deepEqual(pageUnitIds(result.pages), Array.from({ length: 14 }, (_, index) => `unit-${index + 1}`));
  assert.equal(result.pages.length, 2, "o cap de 12 unidades produz duas páginas lógicas");
  const plans = reviewPlanIdsByPage(result);
  assert.deepEqual(plans, [["ms-page-a", "ms-empty"], ["ms-page-a", "ms-page-b"]]);
  assert.deepEqual([...new Set(plans.flat())].sort(), scopedMicroSpecs.map(item => item.id).sort(),
    "a união das páginas cobre todas as explicações do curso");
  assert.deepEqual(result.pages.map(page => page.explicacoes.map(item => item.microssequencia)),
    [["Explicação A", "Explicação sem unidades"], ["Explicação A", "Explicação B"]]);
});

test("seleção por parte projeta unidades da parte e vazias apenas na primeira página", async () => {
  const { adapter, units } = createAdapter({ unitCount: 15, unitSize: 1_000 });
  const partMicroSpecs = [...scopedMicroSpecs, { id: "ms-outside", title: "Explicação fora da parte" }];
  configureReviewPageScope(adapter, units, partMicroSpecs, {
    unitMicrosequenceIds: [...Array(7).fill("ms-page-a"), ...Array(7).fill("ms-page-b"), "ms-outside"],
    partMicrosequenceIds: ["ms-page-a", "ms-page-b", "ms-empty"],
    partUnitIds: units.slice(0, 14).map(unit => unit.studyUnit.id)
  });
  const result = await readAll(adapter, { parte: 1 });

  assert.deepEqual(pageUnitIds(result.pages), Array.from({ length: 14 }, (_, index) => `unit-${index + 1}`),
    "unit-15 pertence a uma microssequência fora da parte e não a torna vazia dentro deste escopo");
  assert.equal(result.pages.length, 2);
  const plans = reviewPlanIdsByPage(result);
  assert.deepEqual(plans, [["ms-page-a", "ms-page-b", "ms-empty"], ["ms-page-b"]]);
  assert.deepEqual([...new Set(plans.flat())].sort(), scopedMicroSpecs.map(item => item.id).sort(),
    "a união das páginas da parte cobre todas as explicações no escopo");
  assert.deepEqual(result.pages.map(page => page.explicacoes.map(item => item.microssequencia)),
    [["Explicação A", "Explicação B", "Explicação sem unidades"], ["Explicação B"]]);
});

test("seleções explícitas e escopos sem unidades preservam os corpos esperados", async () => {
  {
    const { adapter, units } = createAdapter({ unitCount: 2, unitSize: 1_000 });
    configureReviewPageScope(adapter, units, scopedMicroSpecs,
      { unitMicrosequenceIds: ["ms-page-a", "ms-page-b"] });
    await execute(adapter, { microssequencia: "Explicação sem unidades" });
    assert.deepEqual(adapter.calls.reviewPlans[0].explanationIds, ["ms-empty"], "microssequência explícita permanece integral");
  }
  {
    const { adapter, units } = createAdapter({ unitCount: 2, unitSize: 1_000 });
    configureReviewPageScope(adapter, units, scopedMicroSpecs,
      { unitMicrosequenceIds: ["ms-page-a", "ms-page-b"] });
    await execute(adapter, { unidades: [2] });
    assert.deepEqual(adapter.calls.reviewPlans[0].explanationIds, ["ms-page-b"], "unidade explícita mantém foco próprio");
  }
  {
    const { adapter, units } = createAdapter({ unitCount: 0, unitSize: 1_000 });
    configureReviewPageScope(adapter, units, scopedMicroSpecs);
    const result = await readAll(adapter, {});
    assert.equal(result.pages.length, 1);
    assert.deepEqual(reviewPlanIdsByPage(result), [["ms-page-a", "ms-page-b", "ms-empty"]],
      "sem unidades, o escopo global continua cobrindo todas as explicações");
  }
});

test("seleção de 47 unidades limita calls por página e conserva 47 únicas na ordem", async () => {
  const { adapter } = createAdapter();
  const selection = Array.from({ length: UNIT_COUNT }, (_, index) => index + 1);
  const { pages, perCallReviews } = await readAll(adapter, { unidades: selection });
  assert.ok(pages.length >= 4, "47 unidades não cabem em menos de quatro páginas lógicas");
  for (const count of perCallReviews) {
    assert.ok(count <= MAX_PAGE_ITEMS, `cada chamada lê no máximo 12 alvos, veio ${count}`);
  }
  const ids = pageUnitIds(pages);
  assert.equal(ids.length, UNIT_COUNT, "todas as 47 unidades foram lidas uma vez");
  assert.equal(new Set(ids).size, UNIT_COUNT, "nenhuma unidade repetida");
  assert.deepEqual(ids, selection.map(index => `unit-${index}`), "a ordem vigente da seleção é preservada");
  for (const page of pages) {
    const review = page.explicacoes?.[0];
    assert.ok(review, "a Explicação acompanha cada página");
    assert.equal(review.microssequencia, MS_TITLE);
    assert.ok(review.referenciaRevisao, "base de revisão corrente presente");
    assert.ok(review.referenciaInspecao, "base de inspeção corrente presente");
    assert.ok(page.alcanceDaAuditoria, "alcance da auditoria preservado");
  }
});

test("seleção não monotônica preserva a ordem vigente e não ordena por identificador", async () => {
  const { adapter } = createAdapter({ unitCount: 6 });
  const { pages } = await readAll(adapter, { unidades: [3, 1, 5, 2] });
  assert.deepEqual(pageUnitIds(pages), ["unit-3", "unit-1", "unit-5", "unit-2"]);
});

test("preparar_revisao resolve por índice e hidrata somente os IDs selecionados", async () => {
  const { adapter } = createAdapter({ unitCount: 196 });
  adapter.reset();
  await execute(adapter, { unidades: ["Unidade 46", 44, 45] });
  assert.deepEqual(adapter.calls.unitBodies, ["unit-46", "unit-44", "unit-45"]);
  assert.equal(adapter.calls.units.length, 3, "uma leitura canônica ancorada por ID selecionado");
  assert.equal(adapter.calls.outlines.length, 1, "a identidade vem do índice compacto autenticado");
  assert.equal(adapter.calls.events.indexOf("review-plan") > adapter.calls.events.lastIndexOf("unit-page"), true,
    "o plano só é projetado depois que a página de unidades define o foco");
  assert.deepEqual(adapter.calls.reviewPlans[0].explanationIds, [MS],
    "auditoria de unidades inclui só as explicações consumidas pelo contexto");
  adapter.reset();
  await execute(adapter, { auditoria: false, unidades: [46] });
  assert.deepEqual(adapter.calls.reviewPlans[0].explanationIds, [],
    "foco de unidade sem corpo não pede explicações que explanationReadContext não apresenta");
});

test("ordinais de escopo permanecem locais e títulos continuam resolvidos", async () => {
  // O próprio texto ultrapassa uma página mesmo quando a orientação de revisão encolhe.
  const { adapter } = createAdapter({ unitCount: UNIT_COUNT, unitSize: 13_000 });
  adapter.reset();
  const local = await readAll(adapter, { parte: "Parte única", unidades: [1] });
  assert.equal(local.pages.length, 1);
  assert.ok(local.perPageFragments[0] > 1, "a resposta continua usando fragmentação literal");
  assert.deepEqual(local.perCallUnitBodies[0], ["unit-3"],
    "ordinal 1 da parte aponta para seu primeiro alvo ao materializar a página");
  for (const ids of local.perCallUnitBodies.slice(1)) {
    assert.deepEqual(ids, [], "fragmento persistido não relê nem reposiciona o corpo da unidade");
  }
  adapter.reset();
  await execute(adapter, { unidades: ["Unidade 47"] });
  assert.deepEqual(adapter.calls.unitBodies, ["unit-47"]);
});

test("cursor p fora da seleção é rejeitado com 409 antes de novas leituras", async () => {
  const { adapter } = createAdapter({ unitCount: 6 });
  const first = await execute(adapter, { unidades: [1, 2, 3] });
  const state = JSON.parse(Buffer.from(first.context.continuacao, "base64url").toString("utf8"));
  const tampered = Buffer.from(JSON.stringify({ ...state, p: "unit-999" }), "utf8").toString("base64url");
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1, 2, 3], continuacao: tampered }),
    error => error.code === "human_read_context_changed" && error.status === 409);
  assert.equal(adapter.calls.unitBodies.length, 0, "cursor fora da seleção é rejeitado antes de hidratar corpos");
  assert.equal(adapter.calls.reviews.length, 0, "nenhum alvo foi lido antes de rejeitar");
});

test("mudança de revisão ou de argumentos é rejeitada com 409 antes das leituras", async () => {
  const { adapter } = createAdapter({ unitCount: 6 });
  const first = await execute(adapter, { unidades: [1, 2, 3] });
  const cursor = first.context.continuacao;
  adapter.reset();
  adapter.revision = COURSE.revision + 1;
  await assert.rejects(() => execute(adapter, { unidades: [1, 2, 3], continuacao: cursor }),
    error => error.status === 409);
  assert.equal(adapter.calls.unitBodies.length, 0, "revisão divergente não hidrata unidades");
  assert.equal(adapter.calls.reviews.length, 0, "revisão divergente não lê alvos");
  adapter.revision = COURSE.revision;
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1, 2, 3, 4], continuacao: cursor }),
    error => error.status === 409);
  assert.equal(adapter.calls.unitBodies.length, 0, "argumentos divergentes não hidratam unidades");
  assert.equal(adapter.calls.reviews.length, 0, "argumentos divergentes não leem alvos");
});

test("mesmo cursor persistido devolve a mesma página (replay offline)", async () => {
  const { adapter } = createAdapter({ unitCount: 6 });
  const first = await execute(adapter, { unidades: [1, 2, 3, 4, 5, 6] });
  const cursor = first.context.continuacao;
  const replayA = await execute(adapter, { unidades: [1, 2, 3, 4, 5, 6], continuacao: cursor });
  const replayB = await execute(adapter, { unidades: [1, 2, 3, 4, 5, 6], continuacao: cursor });
  assert.deepEqual(replayA.context, replayB.context, "a retomada é determinística");
  assert.deepEqual(pageUnitIds([replayA.context]), pageUnitIds([replayB.context]));
});

test("um alvo acima de 64 KiB ainda devolve a página com um alvo e fragmentos", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const { pages, fragments } = await readAll(adapter, { unidades: [1] });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].studyUnits.length, 1, "o primeiro alvo entra mesmo acima do cap de bytes");
  assert.ok(fragments > 0, "o volume acima do cap é recuperado por fragmentos literais");
  assert.equal(pageUnitIds(pages)[0], "unit-1");
});

test("o cap de bytes conta UTF-8 e separa identidades exatas", async () => {
  // Cada alvo tem 12000 caracteres UTF-16 (中) mas ~36000 bytes UTF-8. Dois alvos
  // caberiam no cap por caracteres, mas estouram o cap de bytes: um cap por
  // caracteres encaixaria os dois e seria falso positivo.
  const { adapter } = createAdapter({ unitCount: 4, unitSize: 12_000, multibyte: true });
  const { pages, perCallReviews, perPageFragments } = await readAll(adapter, { unidades: [1, 2, 3, 4] });
  assert.deepEqual(pageUnitIds(pages), ["unit-1", "unit-2", "unit-3", "unit-4"]);
  // O cap limita cada chamada; o fanout, porém, pertence à página lógica: cada página
  // lê seus alvos uma vez (na primeira chamada) e os fragmentos seguintes são
  // transporte. O total por página é o que separa as identidades exatas.
  let call = 0;
  for (const pageFragments of perPageFragments) {
    const perCall = perCallReviews.slice(call, call + pageFragments);
    for (const count of perCall) assert.ok(count <= MAX_PAGE_ITEMS);
    assert.ok(perCall[0] >= 1, "a primeira chamada da página lê seus alvos");
    assert.equal(perCall.reduce((total, count) => total + count, 0), perCall[0],
      "a página lógica paga o próprio fanout uma vez, não uma vez por fragmento");
    call += pageFragments;
  }
  assert.equal(call, perCallReviews.length, "todas as chamadas pertencem a uma página");
  const rawItem = item => ({ ordinal: item.ordinal, version: item.version,
    curriculumPath: item.curriculumPath, studyUnit: item.studyUnit, authorship: item.authorship });
  const pair = [rawItem(pages[0].studyUnits[0]), rawItem(pages[1].studyUnits[0])];
  assert.ok(JSON.stringify(pair).length <= MAX_PAGE_BYTES, "a soma em caracteres caberia no cap");
  assert.ok(encoder.encode(JSON.stringify(pair)).byteLength > MAX_PAGE_BYTES,
    "a soma em bytes UTF-8 excede o cap");
  for (const page of pages) assert.ok(page.studyUnits.length < 2,
    `o cap de bytes separa os alvos, veio ${page.studyUnits.length}`);
});

test("hidratação interrompe no cap UTF-8 com um lookahead e retoma sem ler o resto da seleção", async () => {
  const { adapter } = createAdapter({ unitCount: 12, unitSize: 12_000, multibyte: true });
  const selection = Array.from({ length: 12 }, (_, index) => index + 1);
  const { pages, perCallUnitBodies, perPageFragments } = await readAll(adapter, { unidades: selection });
  assert.equal(pages.length, 12, "cada unidade grande inicia a próxima página lógica");
  assert.deepEqual(pageUnitIds(pages), selection.map(index => `unit-${index}`), "o cursor mantém a ordem completa");
  assert.ok(perPageFragments.some(count => count > 1), "o corpo ainda é recomposto por fragmentos");
  assert.ok(perCallUnitBodies.length > 12, "a prova exercita continuações de fragmento e página");
  for (const ids of perCallUnitBodies) {
    assert.ok(ids.length <= 2, `uma página de um alvo aceita no máximo o alvo e um lookahead, leu ${ids.length}`);
  }
  assert.deepEqual(perCallUnitBodies[0], ["unit-1", "unit-2"], "o segundo corpo só mede a fronteira");
  assert.ok(perCallUnitBodies.slice(1).some(ids => ids[0] === "unit-2"),
    "o lookahead não avança o cursor e volta como primeiro alvo da próxima página");
});

// O custo do recorte é por PÁGINA LÓGICA, não por fragmento: a abertura persiste
// o literal completo uma vez e os fragmentos seguintes só retomam essa leitura
// pelo leitor persistente, sem reexecutar plano, fontes, observações ou alvos.
test("consumir todos os fragmentos não repete a revisão global por fragmento", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const { pages, perCallReviews, perCallInspections, perCallReviewPlans, perCallPreparedSaves,
    perCallPreparedReads, fragments } = await readAll(adapter, { unidades: [1] });
  assert.ok(fragments > 1, `a página lógica precisa de mais de um fragmento, veio ${fragments}`);
  assert.equal(pages.length, 1);
  // Um fanout lê cada alvo da página uma vez: a unidade selecionada e a
  // Explicação de sua microssequência. O total por página lógica é o da primeira
  // chamada; multiplicá-lo pelo número de fragmentos é a regressão do incidente.
  const alvosPorPagina = perCallReviews[0];
  assert.ok(alvosPorPagina >= 1 && alvosPorPagina <= MAX_PAGE_ITEMS, `fanout por página = ${alvosPorPagina}`);
  const totalReviews = perCallReviews.reduce((total, count) => total + count, 0);
  const totalInspections = perCallInspections.reduce((total, count) => total + count, 0);
  assert.equal(totalReviews, perCallReviews[0],
    `o fanout de revisão ocorre uma vez por página lógica; veio ${totalReviews} em ${fragments} fragmentos`);
  assert.equal(totalInspections, perCallInspections[0],
    `o fanout de inspeção ocorre uma vez por página lógica; veio ${totalInspections} em ${fragments} fragmentos`);
  assert.ok(perCallInspections[0] >= 2, "a página audita a unidade e a Explicação da microssequência");
  assert.equal(adapter.totals.instructionalPlans, 0,
    "as continuações não chamam o plano integral com avaliação global de revisão");
  assert.equal(perCallReviewPlans.reduce((total, count) => total + count, 0), 1,
    "a projeção estrutural é pedida uma vez ao materializar a página, não uma vez por fragmento");
  assert.equal(perCallPreparedSaves.reduce((total, count) => total + count, 0), 1,
    "o literal completo é persistido uma única vez na abertura da página");
  assert.deepEqual(perCallPreparedReads, [0, ...Array(fragments - 1).fill(1)],
    "cada fragmento seguinte consulta uma vez o leitor persistente");
  for (const count of perCallReviews.slice(1)) assert.equal(count, 0, "o fragmento persistido não relê alvos");
  for (const count of perCallInspections.slice(1)) assert.equal(count, 0, "o fragmento persistido não reabre inspeções");
  assert.equal(pageUnitIds(pages).join(","), "unit-1");
});

test("mudança de revisão no meio da página falha a continuação sem novas leituras de alvo", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  assert.ok(cursor, "a página grande precisa de continuação");
  adapter.revision = COURSE.revision + 1;
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }),
    error => error.status === 409);
  assert.equal(adapter.calls.reviews.length, 0, "revisão divergente não lê alvos");
});

test("a versão do conjunto de observações invalida o cursor persistido sem alterar o recorte", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  // Mesma página, mesma revisão: o fragmento seguinte é transporte, não nova leitura.
  adapter.reset();
  const resumed = await execute(adapter, { unidades: [1], continuacao: cursor });
  assert.equal(adapter.calls.reviews.length, 0, "o fragmento da mesma página não relê os alvos");
  assert.equal(adapter.calls.preparedReads.length, 1, "a retomada usa o leitor persistente");
  assert.equal(resumed.context.fragmento.inicio, first.context.fragmento.fim);
  const baseline = await readAll(adapter, { unidades: [1] });
  // As observações têm versão própria e NÃO pertencem à revisão do curso: mudar só a
  // versão invalida o cursor persistido, que é recusado em vez de ser recomposto.
  adapter.reset();
  adapter.annotationSetVersion += 1;
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }),
    error => error.status === 409 && error.code === "human_read_context_changed");
  assert.equal(adapter.calls.reviews.length, 0, "a invalidação não recompõe alvos com o cursor antigo");
  assert.equal(adapter.calls.reviewPlans.length, 0, "a invalidação não reexecuta o plano de revisão");
  assert.equal(adapter.calls.preparedSaves.length, 0, "nada novo é persistido para o cursor inválido");
  const fresh = await readAll(adapter, { unidades: [1] });
  assert.deepEqual(fresh.pages, baseline.pages,
    "sem mudança de conteúdo visível, uma consulta nova produz o mesmo recorte");
});

test("fragmento persistido retoma pelo leitor sem reler curso, observações, fontes ou alvos", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  const token = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  adapter.reset();
  const resumed = await execute(adapter, { unidades: [1], continuacao: cursor });
  assert.ok(resumed.context.fragmento, "o fragmento solicitado é entregue");
  assert.equal(resumed.context.fragmento.inicio, first.context.fragmento.fim,
    "o fragmento retomado é contíguo ao anterior");
  assert.equal(adapter.calls.preparedReads.length, 1, "a retomada usa uma única consulta persistida");
  const request = adapter.calls.preparedReads[0];
  assert.equal(request.readId, token.s, "a leitura persistida é identificada pelo cursor");
  assert.deepEqual(request.principal, PRINCIPAL, "o ator acompanha a retomada");
  assert.deepEqual(request.state, token, "o cursor lógico chega intacto ao leitor");
  assert.match(request.requestHash, /^[a-f0-9]{64}$/u, "o hash da consulta é encaminhado");
  assert.ok(Number.isSafeInteger(request.deadlineAt), "o prazo da requisição é propagado");
  assert.equal(adapter.calls.preparedStamps.length, 0, "o fragmento não abre novo carimbo");
  assert.equal(adapter.calls.courses.length, 0, "a retomada não relê o Curso");
  assert.equal(adapter.calls.annotations.length, 0,
    "o fragmento não invoca a lista que executa cleanup_course_anchored_annotations_v1");
  assert.equal(adapter.calls.reviewPlans.length, 0, "o fragmento não reexecuta a projeção do plano");
  assert.equal(adapter.calls.units.length, 0, "o fragmento não relê a página de unidades");
  assert.equal(adapter.calls.reviews.length, 0, "o fragmento não relê alvos");
  assert.equal(adapter.calls.inspections.length, 0, "o fragmento não reabre inspeções");
  assert.equal(adapter.calls.sources.length, 0, "o fragmento não relê fontes");
  assert.equal(adapter.calls.preparedSaves.length, 0, "o fragmento não regrava o literal");
});

test("carimbo ausente, divergente ou malformado é recusado antes do fanout", async () => {
  const valid = { courseId: COURSE.id, revision: COURSE.revision, generation: 0,
    selectionFingerprint: "a".repeat(64), annotationSetVersion: 1 };
  const malformed = [
    null,
    undefined,
    { ...valid, courseId: "outro-curso" },
    { ...valid, revision: COURSE.revision + 1 },
    { ...valid, annotationSetVersion: -1 },
    { ...valid, annotationSetVersion: 1.5 },
    { courseId: COURSE.id, revision: COURSE.revision },
    { ...valid, generation: -1 },
    { ...valid, generation: 1.5 },
    { ...valid, selectionFingerprint: "0".repeat(63) },
    { ...valid, selectionFingerprint: undefined }
  ];
  for (const stamp of malformed) {
    const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
    adapter.getPreparedHumanReadStamp = async () => stamp;
    adapter.reset();
    await assert.rejects(() => execute(adapter, { unidades: [1] }),
      error => error.status === 409 && error.code === "human_read_context_changed");
    assert.equal(adapter.calls.reviewPlans.length, 0, "o carimbo inválido não pede o plano de revisão");
    assert.equal(adapter.calls.units.length, 0, "o carimbo inválido não hidrata unidades");
    assert.equal(adapter.calls.reviews.length, 0, "o carimbo inválido não lê alvos");
    assert.equal(adapter.calls.inspections.length, 0, "o carimbo inválido não abre inspeções");
    assert.equal(adapter.calls.annotations.length, 0, "o carimbo inválido não lê observações");
    assert.equal(adapter.calls.sources.length, 0, "o carimbo inválido não lê fontes");
    assert.equal(adapter.calls.preparedSaves.length, 0, "o carimbo inválido não persiste fragmentos");
    assert.equal(adapter.totals.instructionalPlans, 0, "não há retorno ao plano integral alternativo");
  }
});

const unavailableDependency = { rpc: "get_owned_course_for_actor_v1", reason: "attempt_abort",
  attemptsStarted: 3, attemptsAllowed: 3, elapsedMs: 24_000, remainingMs: 8_000 };
const dependencyFailure = () => withDependencyDiagnostic(new AuthoringApiError(
  503, "service_timeout", "A dependência não respondeu dentro do orçamento."
), unavailableDependency);

test("indisponibilidade tipada do carimbo interrompe antes de iniciar o fanout", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const failure = dependencyFailure();
  const original = adapter.getPreparedHumanReadStamp;
  let stampCalls = 0;
  adapter.getPreparedHumanReadStamp = async () => {
    stampCalls += 1;
    throw failure;
  };
  adapter.reset();
  let thrown = null;
  try { await execute(adapter, { unidades: [1] }); }
  catch (error) { thrown = error; }
  assert.equal(thrown, failure, "o erro tipado do carimbo deve propagar");
  assert.equal(thrown.status, 503);
  assert.equal(thrown.code, "service_timeout");
  assert.deepEqual(readDependencyDiagnostic(thrown), unavailableDependency,
    "o diagnóstico e o orçamento restante continuam disponíveis");
  assert.equal(stampCalls, 1);
  assert.equal(adapter.calls.reviewPlans.length, 0, "o carimbo indisponível não inicia o fanout");
  assert.equal(adapter.calls.units.length, 0, "nenhuma unidade é lida");
  assert.equal(adapter.calls.reviews.length, 0, "nenhum alvo é lido");
  assert.equal(adapter.calls.inspections.length, 0, "nenhuma inspeção é aberta");
  assert.equal(adapter.calls.annotations.length, 0, "nenhuma observação é lida");
  assert.equal(adapter.calls.sources.length, 0, "nenhuma fonte é lida");
  assert.equal(adapter.calls.preparedSaves.length, 0, "nada é persistido sem carimbo");

  adapter.getPreparedHumanReadStamp = original;
  adapter.reset();
  const retried = await execute(adapter, { unidades: [1] });
  assert.ok(retried.context.fragmento, "restabelecido o carimbo, a consulta começa do início");
  assert.equal(adapter.calls.preparedSaves.length, 1, "o recorte é persistido após o carimbo válido");
});

test("indisponibilidade tipada do leitor persistido interrompe a retomada e preserva o ponto", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  assert.ok(cursor, "a página precisa de continuação");
  const failure = dependencyFailure();
  const baseRead = adapter.readPreparedHumanRead.bind(adapter);
  let readAttempts = 0;
  adapter.readPreparedHumanRead = async input => {
    readAttempts += 1;
    if (readAttempts === 1) throw failure;
    return baseRead(input);
  };
  adapter.reset();
  let thrown = null;
  try { await execute(adapter, { unidades: [1], continuacao: cursor }); }
  catch (error) { thrown = error; }
  assert.equal(thrown, failure, "o erro tipado do leitor persistido deve propagar sem recomposição");
  assert.equal(thrown.status, 503);
  assert.equal(thrown.code, "service_timeout");
  assert.deepEqual(readDependencyDiagnostic(thrown), unavailableDependency,
    "o diagnóstico e o orçamento restante continuam disponíveis");
  assert.equal(readAttempts, 1, "a retomada falha na única consulta persistida");
  assert.equal(adapter.calls.reviewPlans.length, 0, "a falha não reexecuta o plano de revisão");
  assert.equal(adapter.calls.units.length, 0, "a falha não relê unidades");
  assert.equal(adapter.calls.reviews.length, 0, "a falha não relê alvos");
  assert.equal(adapter.calls.inspections.length, 0, "a falha não reabre inspeções");
  assert.equal(adapter.calls.sources.length, 0, "a falha não relê fontes");
  assert.equal(adapter.calls.annotations.length, 0, "a falha não lê observações");
  assert.equal(adapter.calls.preparedSaves.length, 0, "a falha não grava novo recorte");

  // A falha não descarta o recorte persistido: restabelecido o leitor, a mesma
  // continuação retoma exatamente do ponto anterior.
  const offset = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")).o;
  adapter.reset();
  const retried = await execute(adapter, { unidades: [1], continuacao: cursor });
  assert.equal(retried.context.fragmento.inicio, offset, "o cursor permanece no mesmo ponto");
  assert.equal(retried.context.fragmento.total, first.context.fragmento.total,
    "o recorte retomado mantém o mesmo tamanho");
  assert.equal(readAttempts, 2);
  assert.equal(adapter.calls.preparedReads.length, 1, "a retomada usa o leitor persistente");
  assert.equal(adapter.calls.reviewPlans.length, 0, "a retomada não recompõe o plano");
  assert.equal(adapter.calls.reviews.length, 0, "a nova tentativa não relê alvos");
  assert.equal(adapter.calls.inspections.length, 0, "a nova tentativa não refaz a inspeção");
});

test("falha de autorização no carimbo ou na retomada propaga sem recompor", async () => {
  const failure = new AuthoringApiError(403, "not_authorized", "O acesso não foi autorizado.");
  {
    const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
    adapter.getPreparedHumanReadStamp = async () => { throw failure; };
    adapter.reset();
    await assert.rejects(() => execute(adapter, { unidades: [1] }), error => {
      assert.equal(error, failure);
      assert.equal(error.status, 403);
      assert.equal(error.code, "not_authorized");
      return true;
    });
    assert.equal(adapter.calls.reviewPlans.length, 0, "o carimbo sem autorização não inicia o fanout");
    assert.equal(adapter.calls.units.length, 0, "nenhuma unidade é lida");
    assert.equal(adapter.calls.reviews.length, 0, "nenhum alvo é lido");
    assert.equal(adapter.calls.inspections.length, 0, "nenhuma inspeção é aberta");
    assert.equal(adapter.calls.annotations.length, 0, "nenhuma observação é lida");
    assert.equal(adapter.calls.preparedSaves.length, 0, "nada é persistido sem autorização");
  }
  {
    const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
    const first = await execute(adapter, { unidades: [1] });
    const cursor = first.context.continuacao;
    let denied = true;
    const baseRead = adapter.readPreparedHumanRead.bind(adapter);
    adapter.readPreparedHumanRead = async input => {
      if (denied) throw failure;
      return baseRead(input);
    };
    adapter.reset();
    await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }), error => {
      assert.equal(error, failure);
      assert.equal(error.status, 403);
      assert.equal(error.code, "not_authorized");
      return true;
    });
    assert.equal(adapter.calls.reviewPlans.length, 0, "a retomada sem autorização não recompõe o plano");
    assert.equal(adapter.calls.units.length, 0, "a retomada sem autorização não relê unidades");
    assert.equal(adapter.calls.reviews.length, 0, "a retomada sem autorização não relê alvos");
    assert.equal(adapter.calls.inspections.length, 0, "a retomada sem autorização não abre inspeções");
    assert.equal(adapter.calls.annotations.length, 0, "a retomada sem autorização não lê observações");
    denied = false;
    adapter.reset();
    const recovered = await execute(adapter, { unidades: [1], continuacao: cursor });
    assert.equal(recovered.context.fragmento.inicio, first.context.fragmento.fim,
      "restaurado o acesso, a leitura persistida retoma do ponto anterior");
    assert.equal(adapter.calls.preparedReads.length, 1, "a retomada autorizada consulta o leitor persistido");
    assert.equal(adapter.calls.reviews.length, 0, "a retomada autorizada não refaz o fanout");
  }
});

test("revisão nova recusa o cursor anterior e a consulta sem cursor lê a revisão vigente", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  adapter.revision = COURSE.revision + 1;
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }), error => {
    assert.equal(error.status, 409);
    assert.equal(error.code, "human_read_context_changed");
    return true;
  });
  assert.equal(adapter.calls.reviewPlans.length, 0, "a divergência de revisão não recompõe o plano");
  assert.equal(adapter.calls.reviews.length, 0, "a divergência de revisão não relê alvos");
  assert.equal(adapter.calls.inspections.length, 0, "a divergência de revisão não reabre inspeções");
  assert.equal(adapter.calls.annotations.length, 0, "a divergência de revisão não lê observações");
  adapter.reset();
  const current = await execute(adapter, { unidades: [1] });
  assert.ok(current.context.fragmento, "a consulta nova materializa a revisão corrente");
  assert.equal(adapter.calls.reviewPlans.length, 1, "a consulta nova usa um plano de revisão");
  assert.equal(adapter.calls.reviewPlans[0].expectedRevision, adapter.revision,
    "o plano acompanha a revisão corrente");
});

test("stale_course_state do leitor persistido vira recusa sem recompor", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  adapter.readPreparedHumanRead = async () => {
    throw new AuthoringApiError(409, "stale_course_state", "O Curso avançou.");
  };
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }), error => {
    assert.equal(error.status, 409);
    assert.equal(error.code, "human_read_context_changed");
    return true;
  });
  assert.equal(adapter.calls.reviewPlans.length, 0, "o estado obsoleto não reexecuta o plano");
  assert.equal(adapter.calls.units.length, 0, "o estado obsoleto não relê unidades");
  assert.equal(adapter.calls.reviews.length, 0, "o estado obsoleto não relê alvos");
  assert.equal(adapter.calls.inspections.length, 0, "o estado obsoleto não reabre inspeções");
  assert.equal(adapter.calls.annotations.length, 0, "o estado obsoleto não lê observações");
  assert.equal(adapter.calls.preparedSaves.length, 0, "o estado obsoleto não persiste novo recorte");
});

test("o recorte materializado não atravessa atores", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  const outro = { actorId: "2a000000-0000-4000-8000-000000000002",
    scopes: ["authoring:read", "authoring:write"] };
  adapter.reset();
  await assert.rejects(() => executeHumanCourseTask({ adapter, principal: outro,
    name: "preparar_revisao", rawArguments: { curso: TITLE, auditoria: true, unidades: [1], continuacao: cursor } }),
    error => error.status === 409);
});

// Observação do autor que entra na fila durante a leitura: ela muda o literal do recorte.
const annotationItem = () => ({ annotationId: "5a000000-0000-4000-8000-000000000001", state: "open",
  provenance: { origin: "author" }, targets: [{ kind: "study_unit", id: "unit-1", state: "pending" }],
  rawText: "Observação sintética da prova focal.", annotationVersion: 1, targetSetVersion: 1,
  createdAt: "2026-10-15T10:00:00.000Z" });

test("observação nova no meio da página recusa a continuação com 409", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const cursor = first.context.continuacao;
  adapter.annotationSetVersion += 1;
  adapter.annotationItems[adapter.annotationSetVersion] = [annotationItem()];
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }),
    error => error.status === 409 && error.code === "human_read_context_changed");
  assert.equal(adapter.calls.reviewPlans.length, 0, "a observação nova invalida o cursor sem reexecutar o plano");
  assert.equal(adapter.calls.units.length, 0, "a observação nova não relê unidades");
  assert.equal(adapter.calls.reviews.length, 0, "a observação nova não recompõe alvos antes de recusar");
  assert.equal(adapter.calls.annotations.length, 0, "a observação nova não força nova leitura de observações");
  assert.equal(adapter.calls.preparedSaves.length, 0, "nada novo é persistido para o cursor invalidado");
});

test("cursor cuja leitura persistida foi descartada é recusado sem recompor", async () => {
  const { adapter } = createAdapter({ unitCount: 2, unitSize: 80_000 });
  const first = await execute(adapter, { unidades: [1] });
  const second = await execute(adapter, { unidades: [2] });
  const cursor1 = first.context.continuacao;
  const cursor2 = second.context.continuacao;
  const token1 = JSON.parse(Buffer.from(cursor1, "base64url").toString("utf8"));
  assert.match(token1.s ?? "", /^[a-f0-9-]{36}$/u, "o cursor carrega a identidade persistida");
  assert.equal(adapter.discardPreparedHumanRead(token1.s), true, "a leitura persistida é removida");
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor1 }),
    error => error.status === 409 && error.code === "human_read_context_changed");
  assert.equal(adapter.calls.preparedReads.length, 1, "a retomada consulta o leitor persistido");
  assert.equal(adapter.calls.reviewPlans.length, 0, "o cursor removido não reexecuta o plano");
  assert.equal(adapter.calls.units.length, 0, "o cursor removido não relê unidades");
  assert.equal(adapter.calls.reviews.length, 0, "o cursor removido não recompõe alvos");
  assert.equal(adapter.calls.inspections.length, 0, "o cursor removido não reabre inspeções");
  assert.equal(adapter.calls.annotations.length, 0, "o cursor removido não lê observações");
  assert.equal(adapter.calls.sources.length, 0, "o cursor removido não relê fontes");
  assert.equal(adapter.calls.preparedSaves.length, 0, "o cursor removido não grava novo recorte");

  adapter.reset();
  const kept = await execute(adapter, { unidades: [2], continuacao: cursor2 });
  assert.ok(kept.context.fragmento, "outra leitura persistida continua disponível");
  assert.equal(kept.context.fragmento.inicio, second.context.fragmento.fim,
    "a leitura não descartada retoma do seu ponto");
  assert.equal(adapter.calls.preparedReads.length, 1, "a retomada válida usa o leitor persistido");
  assert.equal(adapter.calls.reviews.length, 0, "a retomada válida não refaz o fanout");
  assert.equal(adapter.calls.reviewPlans.length, 0, "a retomada válida não reexecuta o plano");
});

test("acesso revogado na retomada propaga e a restauração volta a usar a leitura persistida", async () => {
  const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000 });
  const warm = await execute(adapter, { unidades: [1] });
  const cursor = warm.context.continuacao;
  const failure = new AuthoringApiError(403, "not_authorized", "O acesso não foi autorizado.");
  let revoked = true;
  const baseRead = adapter.readPreparedHumanRead.bind(adapter);
  adapter.readPreparedHumanRead = async input => {
    if (revoked) throw failure;
    return baseRead(input);
  };
  adapter.reset();
  await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }), error => {
    assert.equal(error, failure);
    assert.equal(error.status, 403);
    return true;
  });
  assert.equal(adapter.calls.reviewPlans.length, 0, "acesso revogado não recompõe o plano");
  assert.equal(adapter.calls.units.length, 0, "acesso revogado não relê unidades");
  assert.equal(adapter.calls.reviews.length, 0, "acesso revogado não lê alvos nem recompõe o recorte");
  assert.equal(adapter.calls.inspections.length, 0, "acesso revogado não reabre inspeções");
  assert.equal(adapter.calls.annotations.length, 0, "acesso revogado não lê observações");
  assert.equal(adapter.calls.preparedSaves.length, 0, "acesso revogado não grava novo recorte");
  revoked = false;
  adapter.reset();
  const recovered = await execute(adapter, { unidades: [1], continuacao: cursor });
  assert.equal(recovered.context.fragmento.inicio, warm.context.fragmento.fim,
    "a leitura autorizada volta a entregar o fragmento seguinte do recorte persistido");
  assert.equal(adapter.calls.preparedReads.length, 1, "a recuperação usa o leitor persistido");
  assert.equal(adapter.calls.reviews.length, 0, "a recuperação não refaz o fanout");
  assert.equal(adapter.calls.reviewPlans.length, 0, "a recuperação não reexecuta o plano");
});

test("projeção estrutural exige getCourseReviewPlan e entrega o mesmo contexto nos quatro seletores", async () => {
  const cases = [
    { name: "curso", args: {} },
    { name: "parte", args: { parte: 1 } },
    { name: "microssequência", args: { microssequencia: MS_TITLE } },
    { name: "unidades", args: { unidades: [1] } }
  ];
  for (const current of cases) {
    const optimized = createAdapter({ reviewProjection: "lean" });
    const full = createAdapter();
    const projected = await execute(optimized.adapter, current.args);
    const complete = await execute(full.adapter, current.args);
    assert.deepEqual(comparableContext(projected.context), comparableContext(complete.context),
      `${current.name}: contexto idêntico`);
    assert.equal(optimized.adapter.totals.instructionalPlans, 0,
      `${current.name}: não chama o plano com revisão global`);
    assert.equal(full.adapter.totals.instructionalPlans, 0,
      `${current.name}: o controle não volta ao plano integral`);
    assert.equal(optimized.adapter.totals.reviewPlans, 1,
      `${current.name}: uma projeção estrutural por requisição`);
    assert.equal(full.adapter.totals.reviewPlans, 1,
      `${current.name}: o controle também usa a leitura de revisão`);
    assert.deepEqual(optimized.adapter.calls.reviewPlans[0].explanationIds, [MS],
      `${current.name}: somente IDs do foco são solicitados ao plano`);
    assert.equal(full.adapter.calls.instructionalPlans.length, 0,
      `${current.name}: nenhuma chamada ao plano alternativo`);
  }

  const missing = createAdapter();
  delete missing.adapter.getCourseReviewPlan;
  missing.adapter.reset();
  await assert.rejects(() => execute(missing.adapter, {}),
    error => error.status === 503 && error.code === "course_service_unavailable");
  assert.equal(missing.adapter.calls.reviewPlans.length, 0, "sem leitura de revisão não há projeção");
  assert.equal(missing.adapter.calls.outlines.length, 0, "sem leitura de revisão não há outline");
  assert.equal(missing.adapter.calls.units.length, 0, "sem leitura de revisão não hidrata unidades");
  assert.equal(missing.adapter.calls.reviews.length, 0, "sem leitura de revisão não lê alvos");
  assert.equal(missing.adapter.calls.inspections.length, 0, "sem leitura de revisão não abre inspeções");
  assert.equal(missing.adapter.calls.annotations.length, 0, "sem leitura de revisão não lê observações");
  assert.equal(missing.adapter.calls.sources.length, 0, "sem leitura de revisão não lê fontes");
  assert.equal(missing.adapter.totals.instructionalPlans, 0, "não há retorno ao plano alternativo");
});

test("projeção lean e plano integral entregam o mesmo contexto final nos seletores ricos", async () => {
  const cases = [
    { name: "curso", args: {} },
    { name: "parte", args: { parte: 1 } },
    { name: "microssequência", args: { microssequencia: MS_TITLE } },
    { name: "unidades", args: { unidades: [2, 1, 3] } }
  ];
  for (const current of cases) {
    const full = createAdapter({ unitCount: 3, unitSize: 1_500, reviewProjection: "full" });
    const lean = createAdapter({ unitCount: 3, unitSize: 1_500, reviewProjection: "lean" });
    const complete = await execute(full.adapter, current.args);
    const projected = await execute(lean.adapter, current.args);
    assert.deepEqual(comparableContext(projected.context), comparableContext(complete.context),
      `${current.name}: o contexto final independe dos campos descartados`);
    assert.equal(full.adapter.totals.instructionalPlans, 0, `${current.name}: nenhum plano v5`);
    assert.equal(lean.adapter.totals.instructionalPlans, 0, `${current.name}: nenhum plano v5`);
    assert.equal(full.adapter.totals.reviewPlans, 1, `${current.name}: uma leitura de revisão no controle`);
    assert.equal(lean.adapter.totals.reviewPlans, 1, `${current.name}: uma leitura de revisão na projeção`);
  }
});

function arrangePartOrderDifferentFromCurriculum(adapter) {
  const moduleValue = adapter.plan.plan.curriculum.modules[0];
  const lesson = moduleValue.lessons[0];
  const lessonTwo = { ...structuredClone(lesson), id: "lesson-2", title: "Lição 2", position: 1 };
  const first = { ...microsequence(), id: "ms-first", title: "Primeira da parte", position: 0 };
  const second = { ...microsequence(), id: "ms-second", title: "Segunda da parte", position: 1 };
  const selected = { ...microsequence(), position: 0 };
  lesson.microsequences = [first, second];
  moduleValue.lessons = [lesson, { ...lessonTwo, microsequences: [selected] }];
  adapter.plan.plan.parts[0].microsequences = [
    { ...structuredClone(adapter.plan.plan.parts[0].microsequences[0]), id: first.id,
      title: first.title, productionPosition: 0,
      curriculumPath: { moduleId: moduleValue.id, moduleTitle: moduleValue.title,
        lessonId: lesson.id, lessonTitle: lesson.title } },
    { ...structuredClone(adapter.plan.plan.parts[0].microsequences[0]), id: second.id,
      title: second.title, productionPosition: 1,
      curriculumPath: { moduleId: moduleValue.id, moduleTitle: moduleValue.title,
        lessonId: lesson.id, lessonTitle: lesson.title } },
    { ...structuredClone(adapter.plan.plan.parts[0].microsequences[0]), id: selected.id,
      title: selected.title, productionPosition: 2,
      curriculumPath: { moduleId: moduleValue.id, moduleTitle: moduleValue.title,
        lessonId: lessonTwo.id, lessonTitle: lessonTwo.title } }
  ];
}

test("seleção por parte preserva productionPosition quando diverge da posição curricular", async () => {
  const full = createAdapter({ unitCount: 3, unitSize: 1_500, reviewProjection: "full" });
  const lean = createAdapter({ unitCount: 3, unitSize: 1_500, reviewProjection: "lean" });
  arrangePartOrderDifferentFromCurriculum(full.adapter);
  arrangePartOrderDifferentFromCurriculum(lean.adapter);
  const args = { parte: 1, microssequencia: 3 };
  const complete = await readAll(full.adapter, args);
  const projected = await readAll(lean.adapter, args);
  assert.deepEqual(projected.pages, complete.pages,
    "a projeção mantém o mesmo literal mesmo quando a terceira da parte é a primeira da segunda lição");
  const unitRequest = projected.perCallUnitRequests[0][0];
  assert.equal(unitRequest.scopeKind, "didactic_microsequence");
  assert.equal(unitRequest.scopeId, MS,
    "a página continua vinculada à microssequência escolhida pela ordem da parte");
  assert.deepEqual(projected.pages[0].plan.parteEmFoco.microssequencias,
    [{ posicao: 3, titulo: MS_TITLE }], "a ordem de produção da parte é preservada no contexto final");
  assert.equal(projected.pages[0].plan.mapaCurricular.modulos[0].licoes[0].titulo, "Lição 2",
    "o caminho curricular original da microssequência permanece preservado");
});

test("drift do conjunto de partes durante resolução é recusado sem bump de revisão", async () => {
  const { adapter } = createAdapter({ unitCount: 3, unitSize: 1_500, reviewProjection: "lean" });
  const readPlan = adapter.getCourseReviewPlan.bind(adapter);
  adapter.getCourseReviewPlan = async input => {
    adapter.plan.plan.parts.push({ id: "part-added-during-read", position: 1,
      title: "Parte surgida durante a leitura", intent: "", progression: [], version: 1,
      microsequences: [] });
    return await readPlan(input);
  };
  await assert.rejects(() => execute(adapter, { parte: 1 }),
    error => error.status === 409 && error.code === "course_revision_conflict");
  assert.equal(adapter.calls.outlines.length, 1, "o primeiro conjunto foi resolvido pelo outline");
  assert.equal(adapter.calls.reviews.length, 0, "o drift é detectado antes da leitura de pareceres por alvo");
  assert.equal(adapter.calls.inspections.length, 0, "o drift é detectado antes de reler inspeções");
});

test("corpo, plano ou dependência da Explicação muda sem revision: geração invalida o cursor e a consulta nova reflete o conteúdo", async () => {
  const mutations = [
    {
      name: "corpo",
      mutate: (plan) => {
        plan.plan.curriculum.modules[0].lessons[0].microsequences[0].explanation.content[0].data.text =
          "Corpo focal materialmente alterado sem nova revisão do curso.";
      }
    },
    {
      name: "corpo fora do foco",
      visibleContentUnchanged: true,
      mutate: (plan) => {
        plan.plan.curriculum.modules[0].lessons[0].microsequences[1].explanation.content[0].data.text =
          "Corpo não projetado alterado sem bump da revisão.";
      }
    },
    {
      name: "dependência",
      dependency: true,
      mutate: (plan) => {
        plan.plan.curriculum.modules[0].lessons[0].microsequences[0].dependencyMicrosequenceIds = ["ms-base"];
        plan.plan.parts[0].microsequences[0].dependencyMicrosequenceIds = ["ms-base"];
      }
    },
    {
      name: "plano de explicação",
      mutate: (plan) => {
        plan.plan.curriculum.modules[0].lessons[0].microsequences[0].explanationPlan.purpose =
          "Propósito apresentado materialmente alterado.";
      }
    },
    {
      name: "campo descartado",
      visibleContentUnchanged: true,
      mutate: (plan) => {
        plan.plan.instructionalAnalysisUnits.push({ id: "analysis-new", statement: "Não apresentado." });
        plan.plan.parts[0].progress = { state: "materialized" };
      }
    }
  ];
  for (const current of mutations) {
    const { adapter } = createAdapter({ unitCount: 1, unitSize: 80_000, reviewProjection: "lean" });
    const base = microsequence();
    base.id = "ms-base";
    base.title = "Base necessária";
    base.position = 1;
    adapter.plan.plan.curriculum.modules[0].lessons[0].microsequences.push(base);
    const baseline = await readAll(adapter, { unidades: [1] });
    const first = await execute(adapter, { unidades: [1] });
    const cursor = first.context.continuacao;
    assert.ok(cursor, "a página precisa de continuação persistida");
    adapter.reset();
    const resumed = await execute(adapter, { unidades: [1], continuacao: cursor });
    assert.equal(adapter.calls.reviews.length, 0, "sem mudança, o fragmento persistido não relê alvos");
    assert.equal(adapter.calls.preparedReads.length, 1, "sem mudança, a retomada usa o leitor persistente");
    assert.equal(resumed.context.fragmento.inicio, first.context.fragmento.fim);

    const planRequest = { courseId: COURSE.id, expectedRevision: adapter.revision, explanationIds: [MS] };
    const projectedBefore = await adapter.getCourseReviewPlan(planRequest);
    current.mutate(adapter.plan);
    // O banco incrementa a geração a cada mutação de tabela fonte; a fixture
    // sintética replica o contrato sem exigir revisão nova do curso.
    adapter.preparedGeneration += 1;
    assert.equal(adapter.revision, COURSE.revision, "o discriminante não incrementa a revisão do curso");
    const projectedAfter = await adapter.getCourseReviewPlan(planRequest);
    assert.notEqual(projectedAfter.sourceFingerprint, projectedBefore.sourceFingerprint,
      "o carimbo interno detecta mudança de qualquer fonte, inclusive fora da projeção");
    if (current.name === "corpo fora do foco") {
      const outside = projectedAfter.plan.curriculum.modules[0].lessons[0].microsequences[1];
      assert.equal(outside.explanation, null, "o corpo alterado fora do foco segue omitido no transporte projetado");
    }
    adapter.reset();
    await assert.rejects(() => execute(adapter, { unidades: [1], continuacao: cursor }),
      error => error.status === 409 && error.code === "human_read_context_changed");
    assert.equal(adapter.calls.preparedReads.length, 1, "a recusa vem da consulta ao leitor persistido");
    assert.equal(adapter.calls.reviewPlans.length, 0, "o cursor invalidado não reexecuta o plano");
    assert.equal(adapter.calls.units.length, 0, "o cursor invalidado não relê unidades");
    assert.equal(adapter.calls.reviews.length, 0, "o cursor invalidado não relê alvos");
    assert.equal(adapter.calls.inspections.length, 0, "o cursor invalidado não reabre inspeções");
    assert.equal(adapter.calls.sources.length, 0, "o cursor invalidado não relê fontes");
    assert.equal(adapter.calls.annotations.length, 0, "o cursor invalidado não lê observações");
    assert.equal(adapter.calls.preparedSaves.length, 0, "o cursor invalidado não grava novo recorte");
    assert.equal(adapter.totals.instructionalPlans, 0,
      "a invalidação usa a projeção estrutural, não a avaliação global");

    // Nova consulta sem cursor recomeça do zero e lê o estado corrente.
    adapter.reset();
    const after = await readAll(adapter, { unidades: [1] });
    if (current.visibleContentUnchanged) {
      assert.deepEqual(after.pages, baseline.pages,
        "sem mudança de conteúdo apresentado, a consulta nova produz o mesmo recorte");
    } else {
      assert.notDeepEqual(after.pages, baseline.pages,
        "a consulta nova reflete a mudança de conteúdo ou do plano");
    }
    if (current.name === "corpo") {
      assert.match(JSON.stringify(after.pages[0].explicacoes), /Corpo focal materialmente alterado/u,
        "o corpo alterado aparece na Explicação da consulta nova");
    }
    if (current.name === "plano de explicação") {
      assert.match(JSON.stringify(after.pages[0].explicacoes), /Propósito apresentado materialmente alterado/u,
        "o plano de explicação alterado aparece na consulta nova");
    }
    if (current.dependency) {
      assert.match(JSON.stringify(after.pages[0].plan), /Base necessária/u,
        "a dependência alterada sem revisão aparece no plano focal da consulta nova");
    }
  }
});
