import assert from "node:assert/strict";
import test from "node:test";

import {
  COURSE_INSPECTION_MAX_WINDOW_ITEMS,
  COURSE_INSPECTION_PAGE_SIZE,
  buildCourseInspectionSearchIndex,
  createCourseInspectionSequence,
  inspectionRequestFromTarget,
  normalizeCourseInspectionPage,
  searchCourseInspectionIndex
} from "../../src/ui/CourseInspectionSequence.js";
import { renderPackageStudyUnitBlocksWithDock } from
  "../../src/render/renderPackageStudyUnit.js";
import { listCourseSourceOccurrenceTargets } from "../../src/domain/courseSourceOccurrences.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const PART_ID = "20000000-0000-4000-8000-000000000002";
const ANALYSIS_TABLE_ID = "30000000-0000-4000-8000-000000000003";
const ANALYSIS_ASSOCIATION_ID = "30000000-0000-4000-8000-000000000004";
const ANALYSIS_MAC_ID = "30000000-0000-4000-8000-000000000005";
const ANALYSIS_PORT_ID = "30000000-0000-4000-8000-000000000006";
const REVISION = 7;

class FakeRoot {
  constructor() {
    this.innerHTML = "";
    this.attributes = new Map();
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  removeEventListener(type, listener) {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }

  querySelector() {
    return null;
  }

  querySelectorAll() {
    return [];
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
}

class FakeWindow {
  constructor() {
    this.listeners = new Map();
    this.scrolls = [];
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  removeEventListener(type, listener) {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }

  scrollBy(value) {
    this.scrolls.push(value);
  }

  matchMedia() {
    return { matches: false };
  }
}

class FakeBroadcastChannel {
  static instances = [];

  constructor(name) {
    this.name = name;
    this.listener = null;
    this.messages = [];
    this.closed = false;
    FakeBroadcastChannel.instances.push(this);
  }

  addEventListener(type, listener) {
    if (type === "message") this.listener = listener;
  }

  removeEventListener(type, listener) {
    if (type === "message" && this.listener === listener) this.listener = null;
  }

  postMessage(value) {
    this.messages.push(structuredClone(value));
  }

  close() {
    this.closed = true;
  }
}

function clickInspection(root, selector, dataset) {
  return root.listeners.get("click")({
    preventDefault() {},
    target: { closest(value) { return value === selector ? { dataset } : null; } }
  });
}

async function editInspectionTitle(root, studyUnitId, title) {
  assert.equal(await clickInspection(root, "[data-inspection-unit-mode]", {
    studyUnitId, inspectionUnitMode: "edit"
  }), true);
  assert.match(root.innerHTML, /data-inspection-manual-title/u);
  root.listeners.get("input")({
    target: {
      textContent: title,
      matches(selector) { return selector === "[data-inspection-manual-title]"; }
    }
  });
}

function studyUnit(index) {
  return {
    id: `unit-${String(index).padStart(2, "0")}`,
    position: index,
    title: `Unidade ${index}`,
    role: "theory",
    content: [{
      id: `paragraph-${index}`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: `Conteúdo curricular ${index}.` }
    }],
    response: null,
    feedback: [],
    topics: []
  };
}

function inspectionItem(index) {
  return {
    studyUnit: studyUnit(index),
    version: 1,
    updatedAt: "2026-08-17T12:00:00Z",
    ordinal: index,
    curriculumPath: {
      module: { id: "module-a", position: 0, title: "Fundamentos" },
      lesson: { id: "lesson-a", position: 0, title: "Relações" },
      didacticMicrosequence: {
        id: "micro-a",
        position: 0,
        title: "Relações essenciais"
      }
    },
    authoringPart: {
      id: PART_ID,
      position: 0,
      title: "Parte inicial",
      state: "materialized"
    },
    authorship: {
      createdOrigin: "gpt",
      lastRevisionOrigin: "gpt",
      design: {
        application: {
          mode: "expository",
          componentRefs: ["aralearn.resource.paragraph@1.0.0"],
          analysisIdeas: index === 1 ? {
            introduced: [{
              name: "tabela MAC",
              description: "Registro que associa endereços MAC às portas conhecidas."
            }, {
              name: "associação entre MAC e porta",
              description: "Relação usada para localizar a porta de saída."
            }],
            used: [{
              name: "endereço MAC",
              description: "Identificador já estabelecido para origem e destino do quadro."
            }],
            revisited: [{
              name: "porta do switch",
              description: "Ponto de entrada ou saída retomado para acompanhar o encaminhamento."
            }]
          } : {
            introduced: [],
            used: [],
            revisited: []
          }
        }
      }
    },
    deepLink: `#/authoring/courses/${COURSE_ID}?section=content&studyUnitId=unit-${String(index).padStart(2, "0")}`
  };
}

function anchoredAnnotation(index) {
  const annotationId = `60000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  return {
    contract: "aralearn.course-anchored-annotation.v1",
    annotationId,
    annotationVersion: 1,
    courseId: COURSE_ID,
    provenance: { origin: "author", channel: "authoring_interface" },
    contributor: { kind: "self", role: "author", ref: "self", label: "Você" },
    target: {
      kind: "study_unit",
      id: "unit-01",
      observedPath: [
        { kind: "course", id: COURSE_ID, label: "Curso", version: REVISION },
        { kind: "study_unit", id: "unit-01", label: "Unidade 1", version: 1 }
      ],
      currentAvailable: true,
      currentPath: [
        { kind: "course", id: COURSE_ID, label: "Curso", version: REVISION },
        { kind: "study_unit", id: "unit-01", label: "Unidade 1", version: 1 }
      ],
      deepLink: `#/authoring/courses/${COURSE_ID}?section=content&studyUnitId=unit-01`
    },
    observedRevision: { certainty: "known", courseRevision: REVISION, targetVersion: 1 },
    rawText: `Observação da página ${index}.`,
    category: null,
    briefSummary: null,
    subjectClassification: {
      status: "unclassified",
      automatic: {
        method: "target_scope_unclassified",
        methodVersion: 1,
        taxonomyRevision: REVISION,
        subjects: []
      },
      effective: {
        method: "target_scope_unclassified",
        methodVersion: 1,
        taxonomyRevision: REVISION,
        subjects: []
      },
      correctedAt: null
    },
    state: "open",
    ownerResponse: null,
    timestamps: {
      capturedAt: "2026-08-17T14:00:00.000Z",
      createdAt: "2026-08-17T14:00:00.000Z",
      updatedAt: "2026-08-17T14:00:00.000Z",
      firstConsideredAt: null,
      respondedAt: null,
      resolvedAt: null,
      withdrawnAt: null
    },
    capabilities: {
      canRevise: false,
      canWithdraw: false,
      canConsider: true,
      canRespond: true,
      canResolve: true,
      canReopen: false,
      canCorrectSubjects: true
    },
    deepLink: `#/authoring/courses/${COURSE_ID}?section=review&annotationId=${annotationId}`
  };
}

function pageFor(options, totalCount = 60) {
  const all = Array.from({ length: totalCount }, (_, index) => inspectionItem(index + 1));
  const cursorIndex = options.cursor
    ? all.findIndex(({ studyUnit: value }) => value.id === options.cursor.studyUnitId)
    : -1;
  const anchorIndex = options.anchorStudyUnitId
    ? all.findIndex(({ studyUnit: value }) => value.id === options.anchorStudyUnitId)
    : -1;
  let start;
  let items;
  if (options.direction === "backward" && cursorIndex >= 0) {
    start = Math.max(0, cursorIndex - options.limit);
    items = all.slice(start, cursorIndex);
  } else {
    start = cursorIndex >= 0 ? cursorIndex + 1 : Math.max(0, anchorIndex);
    items = all.slice(start, start + options.limit);
  }
  const end = start + items.length;
  return {
    contract: "aralearn.course-study-unit-inspection-page.v2",
    courseId: COURSE_ID,
    courseRevision: REVISION,
    scope: options.scope,
    totalCount,
    scopeOptions: {
      authoringParts: [{
        id: PART_ID,
        position: 0,
        title: "Parte inicial",
        state: "materialized"
      }],
      unassignedStudyUnitCount: 0
    },
    items,
    hasPrevious: start > 0,
    hasMore: end < totalCount,
    previousCursor: start > 0 ? { studyUnitId: items[0].studyUnit.id } : null,
    nextCursor: end < totalCount ? { studyUnitId: items.at(-1).studyUnit.id } : null,
    pageBytes: 16_384
  };
}

function courseDocument(totalCount = 60) {
  return {
    document: {
      courses: [{
        id: COURSE_ID,
        position: 0,
        modules: [{
          id: "module-a",
          position: 0,
          title: "Fundamentos",
          lessons: [{
            id: "lesson-a",
            position: 0,
            title: "Relações",
            microsequences: [{
              id: "micro-a",
              position: 0,
              title: "Relações essenciais",
              studyUnits: Array.from({ length: totalCount }, (_, index) => studyUnit(index + 1))
            }]
          }]
        }]
      }]
    }
  };
}

function controllerFixture(overrides = {}, { totalCount = 60 } = {}) {
  const calls = [];
  const documentCalls = [];
  const controller = {
    calls,
    documentCalls,
    async loadAuthoringStudyUnits(courseId, options) {
      calls.push({ courseId, options: structuredClone(options) });
      return pageFor(options, totalCount);
    },
    async loadCourseDocument(courseId, options) {
      documentCalls.push({ courseId, options: structuredClone(options) });
      return courseDocument(totalCount);
    },
    async loadAuthoringInspectionPosition() {
      return null;
    },
    async saveAuthoringInspectionPosition() {
      return undefined;
    },
    ...overrides
  };
  return controller;
}

test("minipainel mostra função, evidência aplicada, origem, revisão e contagem sem leitura adicional", async () => {
  const root = new FakeRoot(); let annotationReads = 0;
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(_courseId, options) {
      const page = pageFor(options, 1); const item = page.items[0];
      item.pendingAuthoringObservationCount = 3;
      item.contentReview = { state: "stale", reviewedAt: "2026-09-09T04:00:00Z" };
      item.authorship.design.application.practiceEvidence = [{ name: "Identificar a porta de saída", description: "A resposta deve relacionar endereço e porta." }];
      return page;
    },
    async loadCourseAnchoredAnnotations() { annotationReads++; throw new Error("Não deve consultar a fila antes de abri-la."); }
  });
  const sequence = createCourseInspectionSequence({ root, controller,
    course: { courseId: COURSE_ID, revision: REVISION }, windowValue: new FakeWindow(), documentValue: { activeElement: null }, navigatorValue: null });
  await sequence.open();
  assert.match(root.innerHTML, /Função instrucional/u);
  assert.match(root.innerHTML, /Texto explicado/u);
  assert.match(root.innerHTML, /Identificar a porta de saída/u);
  assert.match(root.innerHTML, /Revisão autoral desatualizada/u);
  assert.match(root.innerHTML, /<dt>Origem<\/dt><dd>IA<\/dd>/u);
  assert.match(root.innerHTML, /aria-label="Observações autorais do curso, 3 pendentes"/u);
  assert.equal(annotationReads, 0); sequence.destroy();
});

test("índice curricular pesquisa hierarquia sem acento e prioriza título, caminho e ordinal", () => {
  const source = courseDocument(40).document;
  const course = source.courses[0];
  course.title = "Curso de Decisão";
  course.modules[0].lessons[0].microsequences[0].studyUnits[4].title = "Árvore de decisão";
  const index = buildCourseInspectionSearchIndex(source, COURSE_ID, {
    authoringParts: [{ id: PART_ID, position: 0, title: "Parte inicial" }]
  });

  assert.equal(searchCourseInspectionIndex(index, "arvore de decisao")[0].id, "unit-05");
  assert.equal(searchCourseInspectionIndex(index, "relacoes essenciais")[0].kind,
    "didactic_microsequence");
  assert.equal(searchCourseInspectionIndex(index, "40")[0].id, "unit-40");
  assert.equal(searchCourseInspectionIndex(index, "unidade 40")[0].id, "unit-40");
  assert.equal(searchCourseInspectionIndex(index, "curso de")[0].kind, "course");
  assert.equal(searchCourseInspectionIndex(index, "parte inicial")[0].kind, "authoring_part");
  const contentMatch = searchCourseInspectionIndex(index, "curricular 17")[0];
  assert.equal(contentMatch.id, "unit-17");
  assert.match(contentMatch.matchExcerpt, /Conteúdo curricular 17/u);
});

test("índice curricular preserva a ordem canônica do documento sem posições estruturais", () => {
  const source = courseDocument(1).document;
  const course = source.courses[0];
  delete course.modules[0].position;
  delete course.modules[0].lessons[0].position;
  delete course.modules[0].lessons[0].microsequences[0].position;
  course.modules.push({
    id: "a-module",
    title: "Segundo módulo",
    lessons: [{
      id: "a-lesson",
      title: "Segunda lição",
      microsequences: [{
        id: "a-microsequence",
        title: "Segunda microssequência",
        studyUnits: [{ ...studyUnit(2), id: "unit-second" }]
      }]
    }]
  });
  course.modules[0].id = "z-module";
  course.modules[0].lessons[0].id = "z-lesson";
  course.modules[0].lessons[0].microsequences[0].id = "z-microsequence";
  course.modules[0].lessons[0].microsequences[0].studyUnits[0].id = "unit-first";

  const index = buildCourseInspectionSearchIndex(source, COURSE_ID);

  assert.equal(searchCourseInspectionIndex(index, "unidade 1")[0].id, "unit-first");
  assert.equal(searchCourseInspectionIndex(index, "unidade 2")[0].id, "unit-second");
});

test("normaliza o DTO paginado exato e recusa revisão, ordem ou campos extras", () => {
  const options = {
    expectedRevision: REVISION,
    scope: { kind: "course", id: null },
    cursor: null,
    direction: "forward",
    limit: COURSE_INSPECTION_PAGE_SIZE,
    maxBytes: 1_500_000
  };
  const value = pageFor(options);
  const page = normalizeCourseInspectionPage(value, {
    expectedCourseId: COURSE_ID,
    expectedRevision: REVISION,
    expectedScope: options.scope
  });
  assert.equal(page.items.length, 12);
  assert.equal(page.items[0].studyUnit.id, "unit-01");
  assert.deepEqual(page.items[0].authoringPart, {
    id: PART_ID,
    position: 0,
    title: "Parte inicial",
    state: "materialized"
  });
  assert.equal(page.nextCursor.studyUnitId, "unit-12");
  assert.equal(normalizeCourseInspectionPage({
    ...value,
    items: page.items
  }, {
    expectedCourseId: COURSE_ID,
    expectedRevision: REVISION,
    expectedScope: options.scope
  }).items.length, 12);

  const withAppliedDesign = structuredClone(value);
  withAppliedDesign.items[0].designApplication = { mode: "expository", componentRefs: [] };
  withAppliedDesign.items[0].designSnapshot = { contract: "aralearn.study-unit-design-snapshot.v2" };
  const appliedDesignPage = normalizeCourseInspectionPage(withAppliedDesign, {
    expectedCourseId: COURSE_ID,
    expectedRevision: REVISION,
    expectedScope: options.scope
  });
  assert.deepEqual(appliedDesignPage.items[0].designApplication, withAppliedDesign.items[0].designApplication);
  assert.deepEqual(appliedDesignPage.items[0].designSnapshot, withAppliedDesign.items[0].designSnapshot);

  assert.throws(() => normalizeCourseInspectionPage({ ...value, extra: true }), /página/u);
  assert.throws(() => normalizeCourseInspectionPage({ ...value, courseRevision: 8 }, {
    expectedRevision: REVISION
  }), /mudou/u);
  assert.throws(() => normalizeCourseInspectionPage({
    ...value,
    items: [value.items[1], value.items[0]]
  }), /ordem/u);
});

test("inspeção conserva enunciados e descrições integrais de ideias e evidências nos limites persistidos", () => {
  const value = pageFor({ scope: { kind: "course", id: null }, direction: "forward", limit: 1 }, 1);
  const entry = { name: "E".repeat(2_000), description: "D".repeat(4_000) };
  const application = value.items[0].authorship.design.application;
  application.practiceEvidence = [structuredClone(entry)];
  for (const field of ["introduced", "used", "revisited"]) application.analysisIdeas[field] = [structuredClone(entry)];
  const normalized = normalizeCourseInspectionPage(value).items[0].authorship.design.application;
  assert.deepEqual(normalized.practiceEvidence, [entry]);
  for (const field of ["introduced", "used", "revisited"]) assert.deepEqual(normalized.analysisIdeas[field], [entry]);
  for (const group of ["practiceEvidence", "introduced", "used", "revisited"]) {
    for (const field of ["name", "description"]) {
      const invalid = structuredClone(value);
      const target = invalid.items[0].authorship.design.application;
      const entries = group === "practiceEvidence" ? target.practiceEvidence : target.analysisIdeas[group];
      entries[0][field] += "X";
      assert.throws(() => normalizeCourseInspectionPage(invalid), /inválido/u, `${group}.${field} deve respeitar o contrato persistido`);
    }
  }
  const invalidTitle = structuredClone(value);
  invalidTitle.items[0].curriculumPath.module.title = "T".repeat(301);
  assert.throws(() => normalizeCourseInspectionPage(invalidTitle), /inválido/u, "títulos mantêm seu limite próprio");
});

test("traduz cada alvo de rota para um único scope ou âncora", () => {
  assert.deepEqual(inspectionRequestFromTarget(null), {
    scope: { kind: "course", id: null },
    anchorStudyUnitId: null
  });
  assert.deepEqual(inspectionRequestFromTarget({ kind: "study_unit", id: "unit-20" }), {
    scope: { kind: "course", id: null },
    anchorStudyUnitId: "unit-20"
  });
  assert.deepEqual(inspectionRequestFromTarget({ kind: "authoring_part", id: PART_ID }), {
    scope: { kind: "authoring_part", id: PART_ID },
    anchorStudyUnitId: null
  });
});


test("Unidade oferece parâmetros, fontes e observações imediatas e revisão no menu", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(_courseId, options) {
      return pageFor(options, 2);
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    onOpenParameters() {},
    course: {
      courseId: COURSE_ID,
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });

  assert.equal(await sequence.open(), true);
  assert.match(root.innerHTML, /class="course-inspection-item-menu"[^>]*aria-label="Mais ações para Unidade 1"/u);
  assert.match(root.innerHTML, /class="course-inspection-mode-actions" role="group" aria-label="Ações da unidade de estudo"/u);
  assert.match(
    root.innerHTML,
    /<button type="button" data-inspection-open-parameters data-study-unit-id="unit-01" data-inspection-control-key="design:unit-01" aria-label="Consultar parâmetros aplicáveis a Unidade 1" title="Consultar parâmetros da unidade de estudo"><svg[\s\S]*?<\/svg><\/button>/u
  );
  assert.match(root.innerHTML, /aria-label="Observações autorais do curso, contagem ainda não disponível" title="Observações autorais pendentes"><svg/u);
  assert.match(root.innerHTML, /aria-label="Editar referências de Unidade 1" title="Editar referências"><svg/u);
  assert.match(root.innerHTML, /data-inspection-control-key="review:unit-01" aria-label="Revisar unidade" title="Revisar unidade"><svg/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-provider-assistance/u);
  assert.doesNotMatch(root.innerHTML, /course-inspection-design-comparison|Usado nesta versão|Vigente agora/u);
  assert.doesNotMatch(root.innerHTML, /Produção|Materialização|materializationId|data-inspection-review-state="materialization"/iu);
  assert.doesNotMatch(root.innerHTML, new RegExp("a{64}|b{64}", "u"));
  sequence.destroy();
});

test("detalhes da unidade apresentam ideias em português sem expor metamodelo nem IDs", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(_courseId, options) {
      return pageFor(options, 2);
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: {
      courseId: COURSE_ID,
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });

  assert.equal(await sequence.open(), true);
  assert.match(
    root.innerHTML,
    /<details class="course-inspection-item-details">[\s\S]*?course-inspection-item-detail-panel[\s\S]*?Ideias trabalhadas[\s\S]*?Introduzidas aqui[\s\S]*?Já estabelecidas[\s\S]*?Retomadas[\s\S]*?<\/details>/u,
    "As ideias devem ficar nos detalhes progressivos da unidade, e não disputar espaço com o conteúdo."
  );
  for (const visibleIdea of [
    "tabela MAC",
    "Registro que associa endereços MAC às portas conhecidas.",
    "associação entre MAC e porta",
    "Relação usada para localizar a porta de saída.",
    "endereço MAC",
    "Identificador já estabelecido para origem e destino do quadro.",
    "porta do switch",
    "Ponto de entrada ou saída retomado para acompanhar o encaminhamento."
  ]) assert.match(root.innerHTML, new RegExp(visibleIdea, "u"));

  assert.doesNotMatch(
    root.innerHTML,
    /StudyUnits?|AnalysisUnits?|analysisIdeas|introducedInstructionalAnalysisUnitIds|usedInstructionalAnalysisUnitIds|explanationApplications|designSnapshot/u
  );
  const visibleCopy = root.innerHTML.replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ");
  for (const internalId of [
    ANALYSIS_TABLE_ID,
    ANALYSIS_ASSOCIATION_ID,
    ANALYSIS_MAC_ID,
    ANALYSIS_PORT_ID
  ]) assert.doesNotMatch(visibleCopy, new RegExp(internalId, "u"));
  sequence.destroy();
});

test("leitor renderiza uma única StudyUnit completa e troca o objeto por anterior ou próxima", async () => {
  const root = new FakeRoot();
  const finalMarker = "CORPO_FINAL_DA_SEGUNDA_UNIT";
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(_courseId, options) {
      const page = pageFor(options, 2);
      page.items[1].studyUnit.content[0].data.text =
        `Início da explicação completa. ${finalMarker}`;
      return page;
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });

  assert.equal(await sequence.open(), true);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-01"/u);
  assert.match(root.innerHTML, /data-package-instance-id="paragraph-1"/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-study-unit="unit-02"/u);
  assert.doesNotMatch(root.innerHTML, new RegExp(finalMarker, "u"));

  assert.equal(await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-action]"
          ? { dataset: { inspectionAction: "next" } }
          : null;
      }
    }
  }), true);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-02"/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-study-unit="unit-01"/u);
  assert.match(root.innerHTML, new RegExp(finalMarker, "u"));
  assert.doesNotMatch(root.innerHTML, /data-package-instance-id="paragraph-1"/u);
  assert.match(root.innerHTML, /data-inspection-copy-link[^>]*data-deep-link="[^"]*studyUnitId=unit-02/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-preview|course-inspection-spacer|data-inspection-load/u);

  sequence.destroy();
});

test("anterior e próxima trocam o objeto focal sem observar a rolagem", async () => {
  const root = new FakeRoot();
  const authoringScroller = new FakeWindow();
  const windowValue = new FakeWindow();
  root.closest = (selector) => selector === ".course-authoring-root" ? authoringScroller : null;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        const page = pageFor(options, 2);
        page.items[1].curriculumPath = {
          module: { id: "module-b", position: 1, title: "Aplicações" },
          lesson: { id: "lesson-b", position: 1, title: "Cenários" },
          didacticMicrosequence: { id: "micro-b", position: 1, title: "Decisões aplicadas" }
        };
        return page;
      }
    }),
    course: {
      courseId: COURSE_ID,
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    onEditContent() {},
    windowValue,
    documentValue: { activeElement: null }
  });
  await sequence.open();
  assert.equal(authoringScroller.listeners.has("scroll"), false);
  assert.equal(windowValue.listeners.has("scroll"), false);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);

  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-action]"
          ? { dataset: { inspectionAction: "next" } }
          : null;
      }
    }
  });

  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(root.innerHTML, /data-inspection-context-position>2\/2<\/span>/u);
  assert.match(root.innerHTML, /Aplicações · Cenários/u);
  assert.match(root.innerHTML, /Decisões aplicadas/u);
  assert.match(root.innerHTML, /moduleId=module-b/u);
  assert.match(root.innerHTML, /lessonId=lesson-b/u);
  assert.match(root.innerHTML, /didacticMicrosequenceId=micro-b/u);
  assert.match(root.innerHTML, /studyUnitId=unit-02/u);
  sequence.destroy();
});

test("localizador abre e fecha sem permitir rolagem nativa do summary", async () => {
  const root = new FakeRoot();
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  const details = { open: false };
  const focuses = [];
  const summary = {
    closest(selector) {
      if (selector === ".course-inspection-context-selector > summary") return this;
      if (selector === "details") return details;
      return null;
    },
    focus(options) { focuses.push(options); }
  };
  let pointerPrevented = false;
  root.listeners.get("pointerdown")({
    target: summary,
    preventDefault() { pointerPrevented = true; }
  });
  let clickPrevented = false;
  assert.equal(await root.listeners.get("click")({
    target: summary,
    preventDefault() { clickPrevented = true; }
  }), true);
  assert.equal(pointerPrevented, true);
  assert.equal(clickPrevented, true);
  assert.equal(details.open, true);
  assert.deepEqual(focuses, [{ preventScroll: true }]);

  await root.listeners.get("click")({ target: summary, preventDefault() {} });
  assert.equal(details.open, false);
  sequence.destroy();
});

test("pagina de 12 em 12 na memória e mantém somente a StudyUnit ativa no DOM", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture();
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });

  assert.equal(await sequence.open(), true);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  await sequence.loadMore("forward");
  await sequence.loadMore("forward");
  await sequence.loadMore("forward");
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.doesNotMatch(root.innerHTML, /data-inspection-study-unit="unit-01"/u);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-13"/u);
  assert.equal(sequence.snapshot().itemCount, COURSE_INSPECTION_MAX_WINDOW_ITEMS);
  assert.equal(controller.calls.length, 4);
  controller.calls.forEach(({ courseId, options }) => {
    assert.equal(courseId, COURSE_ID);
    assert.equal(options.expectedRevision, REVISION);
    assert.equal(options.limit, 12);
    assert.equal(options.maxBytes, 1_500_000);
    assert.deepEqual(options.scope, { kind: "course", id: null });
  });
  sequence.destroy();
});

test("combobox curricular alcança uma Unidade distante e mantém a sequência contígua", async () => {
  const root = new FakeRoot();
  let searchFocusCount = 0;
  const searchControl = { focus() { searchFocusCount += 1; } };
  root.querySelector = (selector) => {
    if (selector === '[data-inspection-control-key="search"]') return searchControl;
    if (selector === '[data-inspection-study-unit="unit-858"]') {
      return { getBoundingClientRect() { return { top: 0 }; } };
    }
    return null;
  };
  const controller = controllerFixture({}, { totalCount: 858 });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  assert.equal((root.innerHTML.match(/data-inspection-search-input/gu) || []).length, 1);
  assert.doesNotMatch(root.innerHTML, /data-inspection-jump|data-inspection-scope|Todas as Partes|Sem Parte/u);
  assert.equal(await root.listeners.get("input")({
    target: {
      value: "858",
      matches(selector) {
        return selector === "[data-inspection-search-input]";
      }
    }
  }), true);
  assert.match(root.innerHTML, /role="option"[^>]*data-inspection-search-option="study_unit:unit-858"/u);
  assert.equal(await root.listeners.get("click")({
    preventDefault() {},
    target: {
      dataset: { inspectionSearchOption: "study_unit:unit-858" },
      closest(selector) {
        return selector === "[data-inspection-search-option]" ? this : null;
      }
    }
  }), true);

  assert.equal(sequence.snapshot().studyUnitId, "unit-858");
  assert.equal(sequence.snapshot().itemCount, 1);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.doesNotMatch(root.innerHTML, /data-inspection-study-unit="unit-846"/u);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-858"/u);
  assert.equal(controller.calls.length, 2);
  assert.equal(controller.calls.at(-1).options.anchorStudyUnitId, "unit-858");
  assert.equal(controller.documentCalls.length, 1);
  assert.deepEqual(controller.documentCalls[0].options, { verifiedRevision: REVISION });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(searchFocusCount, 1);
  sequence.destroy();
});

test("falha do índice curricular não repete a leitura a cada tecla", async () => {
  const root = new FakeRoot();
  let documentAttempts = 0;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadCourseDocument() {
        documentAttempts += 1;
        throw new Error("Índice indisponível.");
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  const input = root.listeners.get("input");
  for (const value of ["u", "un", "uni"]) {
    assert.equal(await input({
      target: {
        value,
        matches(selector) { return selector === "[data-inspection-search-input]"; }
      }
    }), false);
  }
  assert.equal(documentAttempts, 1);

  assert.equal(await input({
    target: {
      value: "",
      matches(selector) { return selector === "[data-inspection-search-input]"; }
    }
  }), true);
  assert.equal(await input({
    target: {
      value: "unidade",
      matches(selector) { return selector === "[data-inspection-search-input]"; }
    }
  }), false);
  assert.equal(documentAttempts, 2);
  sequence.destroy();
});

test("seleção do combobox prevalece sobre pré-carga concorrente e libera paginação", async () => {
  const root = new FakeRoot();
  const inspectionCalls = [];
  let releasePrefetch;
  let delayedPrefetch = false;
  const prefetchGate = new Promise((resolve) => {
    releasePrefetch = resolve;
  });
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(courseId, options) {
      inspectionCalls.push({ courseId, options: structuredClone(options) });
      if (!delayedPrefetch && options.cursor?.studyUnitId === "unit-12" &&
          options.direction === "forward") {
        delayedPrefetch = true;
        await prefetchGate;
      }
      return pageFor(options);
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  const prefetch = sequence.loadMore("forward");
  assert.equal(await root.listeners.get("input")({
    target: {
      value: "40",
      matches(selector) {
        return selector === "[data-inspection-search-input]";
      }
    }
  }), true);
  assert.equal(await root.listeners.get("click")({
    preventDefault() {},
    target: {
      dataset: { inspectionSearchOption: "study_unit:unit-40" },
      closest(selector) {
        return selector === "[data-inspection-search-option]" ? this : null;
      }
    }
  }), true);
  assert.equal(sequence.snapshot().studyUnitId, "unit-40");
  assert.equal(inspectionCalls.length, 3);
  assert.equal(inspectionCalls.at(-1).options.anchorStudyUnitId, "unit-40");

  releasePrefetch();
  assert.equal(await prefetch, false);
  assert.equal(sequence.snapshot().studyUnitId, "unit-40");
  assert.equal(await sequence.loadMore("forward"), true);
  assert.equal(inspectionCalls.length, 4);
  sequence.destroy();
});

test("combobox conserva o zoom atual ao selecionar uma Unidade já visível", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture();
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "module", id: "module-a" },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();
  const callsBeforeSearch = controller.calls.length;

  await root.listeners.get("input")({
    target: {
      value: "2",
      matches(selector) { return selector === "[data-inspection-search-input]"; }
    }
  });
  assert.equal(await root.listeners.get("click")({
    preventDefault() {},
    target: {
      dataset: { inspectionSearchOption: "study_unit:unit-02" },
      closest(selector) { return selector === "[data-inspection-search-option]" ? this : null; }
    }
  }), true);

  assert.deepEqual(sequence.snapshot().scope, { kind: "module", id: "module-a" });
  assert.equal(sequence.snapshot().studyUnitId, "unit-02");
  assert.equal(controller.calls.length, callsBeforeSearch);
  sequence.destroy();
});

test("combobox conserva o zoom atual ao buscar uma Unidade distante do mesmo escopo", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture();
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "module", id: "module-a" },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  await root.listeners.get("input")({
    target: {
      value: "40",
      matches(selector) { return selector === "[data-inspection-search-input]"; }
    }
  });
  assert.equal(await root.listeners.get("click")({
    preventDefault() {},
    target: {
      dataset: { inspectionSearchOption: "study_unit:unit-40" },
      closest(selector) { return selector === "[data-inspection-search-option]" ? this : null; }
    }
  }), true);

  assert.deepEqual(sequence.snapshot().scope, { kind: "module", id: "module-a" });
  assert.equal(sequence.snapshot().studyUnitId, "unit-40");
  assert.deepEqual(controller.calls.at(-1).options.scope, { kind: "module", id: "module-a" });
  assert.equal(controller.calls.at(-1).options.anchorStudyUnitId, "unit-40");
  sequence.destroy();
});

test("combobox abre Parte e hierarquia curricular sem renderizar seus conteúdos juntos", async () => {
  const root = new FakeRoot();
  const navigations = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: { courseId: COURSE_ID, revision: REVISION },
    onNavigate(hash, options) {
      navigations.push({ hash, options });
      return true;
    },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  await root.listeners.get("input")({
    target: {
      value: "Parte inicial",
      matches(selector) { return selector === "[data-inspection-search-input]"; }
    }
  });
  assert.match(root.innerHTML, new RegExp(
    `data-inspection-search-option="authoring_part:${PART_ID}"`,
    "u"
  ));
  assert.equal(await root.listeners.get("click")({
    preventDefault() {},
    target: {
      dataset: { inspectionSearchOption: `authoring_part:${PART_ID}` },
      closest(selector) { return selector === "[data-inspection-search-option]" ? this : null; }
    }
  }), true);
  assert.match(navigations[0].hash, new RegExp(`section=content&authoringPartId=${PART_ID}`, "u"));

  await root.listeners.get("input")({
    target: {
      value: "Fundamentos",
      matches(selector) {
        return selector === "[data-inspection-search-input]";
      }
    }
  });
  assert.match(root.innerHTML, /data-inspection-search-option="module:module-a"/u);
  assert.equal(await root.listeners.get("click")({
    preventDefault() {},
    target: {
      dataset: { inspectionSearchOption: "module:module-a" },
      closest(selector) {
        return selector === "[data-inspection-search-option]" ? this : null;
      }
    }
  }), true);
  assert.equal(navigations.length, 2);
  assert.match(navigations[1].hash, /section=content&moduleId=module-a/u);
  sequence.destroy();
});

test("Inspeção incorpora sem tradução o mesmo renderer de Unidade usado no Estudo", async () => {
  const root = new FakeRoot();
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  assert.match(root.innerHTML, /aria-label="Unidades de estudo"/u);
  assert.doesNotMatch(root.innerHTML, /<h2[^>]*>Unidades<\/h2>/u);
  assert.match(root.innerHTML, /aria-label="Navegação entre unidades"/u);
  assert.doesNotMatch(root.innerHTML, />Inspeção<|Navegação na Inspeção/u);
  const expected = renderPackageStudyUnitBlocksWithDock(studyUnit(1), {
    omitRepeatedHeading: true,
    sourceTextTargets: listCourseSourceOccurrenceTargets(studyUnit(1)),
    blockKeyPrefix: "inspection:unit-01"
  });
  assert.notEqual(expected.bodyHtml, "");
  assert.equal(root.innerHTML.includes(expected.bodyHtml), true);
  sequence.destroy();
});

test("posição local removida rebasa no Curso; alvo explícito removido permanece visível", async () => {
  const localRoot = new FakeRoot();
  const localCalls = [];
  const localController = controllerFixture({
    async loadAuthoringInspectionPosition() {
      return {
        scope: { kind: "authoring_part", id: PART_ID },
        studyUnitId: "unit-30",
        offsetFromStickyTop: 18,
        courseRevision: REVISION - 1
      };
    },
    async loadAuthoringStudyUnits(courseId, options) {
      localCalls.push(structuredClone(options));
      if (options.scope.kind === "authoring_part") {
        const error = new Error("Parte removida");
        error.code = "not_found";
        throw error;
      }
      return pageFor(options);
    }
  });
  const localSequence = createCourseInspectionSequence({
    root: localRoot,
    controller: localController,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  assert.equal(await localSequence.open(), true);
  assert.deepEqual(localCalls.map(({ scope }) => scope.kind), ["authoring_part", "course"]);
  assert.match(localRoot.innerHTML, /data-inspection-study-unit="unit-01"/u);
  localSequence.destroy();

  const explicitRoot = new FakeRoot();
  const explicitSequence = createCourseInspectionSequence({
    root: explicitRoot,
    controller: controllerFixture({
      async loadAuthoringStudyUnits() {
        const error = new Error("Unidade removida");
        error.status = 404;
        throw error;
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-99" },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  assert.equal(await explicitSequence.open(), false);
  assert.match(explicitRoot.innerHTML, /Ponto não encontrado/u);
  assert.match(explicitRoot.innerHTML, /Ir ao início da sequência/u);
  explicitSequence.destroy();
});

test("deep link de unidade movida ignora o escopo antigo persistido", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture({
    async loadAuthoringInspectionPosition() {
      return { scope: { kind: "authoring_part", id: PART_ID }, studyUnitId: "unit-20",
        offsetFromStickyTop: 18, courseRevision: REVISION - 1 };
    }
  });
  const sequence = createCourseInspectionSequence({ root, controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-20" }, intendedRevision: REVISION - 1,
    windowValue: new FakeWindow(), documentValue: { activeElement: null } });
  assert.equal(await sequence.open(), true);
  assert.equal(controller.calls[0].options.scope.kind, "course");
  assert.equal(controller.calls[0].options.anchorStudyUnitId, "unit-20");
  assert.match(root.innerHTML, /O conteúdo mudou desde este link/u);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-20"/u);
  sequence.destroy();
});

test("link explícito não substitui unidade ausente pelo primeiro cartão devolvido", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture({ async loadAuthoringStudyUnits(courseId, options) {
    return pageFor({ ...options, anchorStudyUnitId: null });
  } });
  const sequence = createCourseInspectionSequence({ root, controller,
    course: { courseId: COURSE_ID, revision: REVISION }, routeTarget: { kind: "study_unit", id: "unit-99" },
    windowValue: new FakeWindow(), documentValue: { activeElement: null } });
  assert.equal(await sequence.open(), false);
  assert.match(root.innerHTML, /Ponto não encontrado/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-study-unit="unit-01"/u);
  assert.deepEqual(inspectionRequestFromTarget({ kind: "microsequence_explanation", id: "micro-a" }), {
    scope: { kind: "didactic_microsequence", id: "micro-a" }, anchorStudyUnitId: null
  });
  sequence.destroy();
});

test("revisão nova mantém deep link removido como Ponto não encontrado", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(courseId, options) {
      if (options.expectedRevision === REVISION + 1) {
        const error = new Error("Unidade removida na nova revisão");
        error.code = "PT404";
        throw error;
      }
      return pageFor(options);
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-20" },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  assert.equal(await sequence.open(), true);
  assert.equal(await sequence.refresh(REVISION + 1), false);
  assert.match(root.innerHTML, /Ponto não encontrado/u);
  assert.equal(sequence.snapshot().courseRevision, REVISION + 1);
  sequence.destroy();
});

test("retorno contextual restaura o foco na ação exata da Unidade", async () => {
  const root = new FakeRoot();
  let focused = 0;
  const unitElement = { getBoundingClientRect: () => ({ top: 24 }) };
  const control = { focus() { focused += 1; } };
  root.querySelector = (selector) => {
    if (selector === '[data-inspection-study-unit="unit-20"]') return unitElement;
    if (selector === '[data-inspection-control-key="design:unit-20"]') return control;
    return null;
  };
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-20" },
    initialFocusKey: "design:unit-20",
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(focused, 1);
  sequence.destroy();
});

test("sincroniza abas só por sinal e relê a posição local antes de reancorar", async () => {
  FakeBroadcastChannel.instances.length = 0;
  let persistedPosition = null;
  let positionReads = 0;
  const controller = controllerFixture({
    async loadAuthoringInspectionPosition() {
      positionReads += 1;
      return persistedPosition;
    },
    async saveAuthoringInspectionPosition(courseId, position) {
      assert.equal(courseId, COURSE_ID);
      persistedPosition = structuredClone(position);
    }
  });
  const windowValue = new FakeWindow();
  windowValue.BroadcastChannel = FakeBroadcastChannel;
  const sequence = createCourseInspectionSequence({
    root: new FakeRoot(),
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue,
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  const channel = FakeBroadcastChannel.instances[0];
  assert.equal(channel.name, "aralearn.course-authoring-inspection.v1");
  assert.equal(await sequence.savePosition(), true);
  assert.deepEqual(channel.messages, [{
    courseId: COURSE_ID,
    revision: REVISION,
    studyUnitId: "unit-01"
  }]);

  persistedPosition = {
    scope: { kind: "course", id: null },
    studyUnitId: "unit-25",
    offsetFromStickyTop: 14,
    courseRevision: REVISION
  };
  const readsBeforeSignal = positionReads;
  const callsBeforeSignal = controller.calls.length;
  await channel.listener({
    data: {
      courseId: COURSE_ID,
      revision: REVISION,
      studyUnitId: "unit-25",
      page: "conteúdo proibido"
    }
  });
  assert.equal(positionReads, readsBeforeSignal);
  assert.equal(controller.calls.length, callsBeforeSignal);

  await channel.listener({
    data: {
      courseId: COURSE_ID,
      revision: REVISION,
      studyUnitId: "unit-25"
    }
  });
  assert.equal(positionReads, readsBeforeSignal + 1);
  assert.equal(controller.calls.at(-1).options.anchorStudyUnitId, "unit-25");
  assert.equal(sequence.snapshot().studyUnitId, "unit-25");

  sequence.destroy();
  assert.equal(channel.closed, true);
});

test("Inspeção abre atribuição completa da versão exata da Unidade", async () => {
  const root = new FakeRoot();
  const targets = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: {
      courseId: COURSE_ID,
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    onEditSources(target) {
      targets.push(target);
    },
    windowValue: new FakeWindow(),
    documentValue: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
    navigatorValue: {}
  });
  await sequence.open();
  assert.match(root.innerHTML, /data-inspection-edit-sources/u);

  const node = {
    dataset: { studyUnitId: "unit-01" },
    closest(selector) {
      return selector === "[data-inspection-edit-sources]" ? this : null;
    }
  };
  await root.listeners.get("click")({ target: node, preventDefault() {} });
  assert.deepEqual(targets, [{
    targetKind: "study_unit",
    targetId: "unit-01",
    targetVersion: 1,
    targetLabel: "Unidade 1",
    targetStudyUnit: studyUnit(1),
    returnFocusKey: "sources:unit-01",
    returnPosition: {
      scope: { kind: "course", id: null },
      studyUnitId: "unit-01",
      offsetFromStickyTop: 0,
      courseRevision: REVISION
    }
  }]);
  sequence.destroy();
});

test("Unidade conserva link e revisão contextual sem duplicar o debate no chat", async () => {
  const root = new FakeRoot();
  const requests = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: { courseId: COURSE_ID, revision: REVISION },
    onRequestChat(request) {
      requests.push(structuredClone(request));
      throw new Error("Falha isolada do integrador");
    },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  assert.doesNotMatch(root.innerHTML, /data-inspection-request-chat|Trabalhar com o ChatGPT/u);
  assert.doesNotMatch(root.innerHTML, /Debater com GPT|data-copy-authoring-debate/u);
  assert.match(root.innerHTML, /data-inspection-copy-link[^>]*aria-label="Copiar link"/u);
  assert.deepEqual(requests, []);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-01"/u);
  sequence.destroy();
});

test("retorno direto à Unidade recupera o zoom estrutural salvo", async () => {
  const controller = controllerFixture({
    async loadAuthoringInspectionPosition() {
      return {
        scope: { kind: "module", id: "module-a" },
        studyUnitId: "unit-20",
        offsetFromStickyTop: 18,
        courseRevision: REVISION
      };
    }
  });
  const sequence = createCourseInspectionSequence({
    root: new FakeRoot(),
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-20" },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  assert.deepEqual(sequence.snapshot().scope, { kind: "module", id: "module-a" });
  assert.equal(sequence.snapshot().studyUnitId, "unit-20");
  assert.equal(controller.calls[0].options.anchorStudyUnitId, "unit-20");
  assert.deepEqual(controller.calls[0].options.scope, { kind: "module", id: "module-a" });
  sequence.destroy();
});

test("alvo direto divergente ignora o deslocamento salvo de outra Unidade", async () => {
  const root = new FakeRoot();
  const target = {
    getBoundingClientRect() { return { top: 110, bottom: 310, height: 200 }; }
  };
  root.querySelector = (selector) => {
    if (selector === '.course-inspection-sticky-context') {
      return { getBoundingClientRect() { return { bottom: 10 }; } };
    }
    if (selector === '[data-inspection-study-unit="unit-25"]') return target;
    return null;
  };
  const windowValue = new FakeWindow();
  const controller = controllerFixture({
    async loadAuthoringInspectionPosition() {
      return {
        scope: { kind: "module", id: "module-a" },
        studyUnitId: "unit-24",
        offsetFromStickyTop: 18,
        courseRevision: REVISION
      };
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-25" },
    windowValue,
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sequence.snapshot().scope, { kind: "course", id: null });
  assert.equal(controller.calls[0].options.anchorStudyUnitId, "unit-25");
  assert.deepEqual(windowValue.scrolls[0], { top: 100, left: 0, behavior: "auto" });
  sequence.destroy();
});

test("localização compacta preserva a edição estrutural por entityPath", async () => {
  const root = new FakeRoot();
  const edits = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: {
      courseId: COURSE_ID,
      title: "Curso",
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    onEditContent(target) {
      edits.push(structuredClone(target));
    },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();

  assert.match(root.innerHTML, /data-inspection-edit-content="module"[^>]*aria-label="Editar Módulo"/u);
  assert.match(root.innerHTML, /data-inspection-edit-content="lesson"[^>]*aria-label="Editar Lição"/u);
  assert.match(root.innerHTML, /data-inspection-edit-content="didactic_microsequence"[^>]*aria-label="Editar Microssequência"/u);
  assert.match(root.innerHTML,
    /data-inspection-edit-content="lesson"[^>]*data-inspection-control-key="edit:lesson"/u);
  assert.equal(await root.listeners.get("click")({
    target: {
      dataset: { inspectionEditContent: "lesson", inspectionControlKey: "edit:lesson" },
      closest(selector) {
        return selector === "[data-inspection-edit-content]" ? this : null;
      }
    }
  }), true);
  assert.deepEqual(edits, [{
    kind: "lesson",
    id: "lesson-a",
    entityPath: [COURSE_ID, "module-a", "lesson-a"],
    returnFocusKey: "edit:lesson"
  }]);
  sequence.destroy();
});

test("escopo estrutural sem Unidade mantém contexto e edição situados", async () => {
  const root = new FakeRoot();
  const edits = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({}, { totalCount: 0 }),
    course: {
      courseId: COURSE_ID,
      title: "Curso vazio",
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    routeTarget: { kind: "module", id: "module-a" },
    onEditContent(target) { edits.push(structuredClone(target)); },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  assert.match(root.innerHTML, /course-inspection-empty-context/u);
  assert.match(root.innerHTML, /<small>Módulo<\/small><strong>Fundamentos<\/strong>/u);
  assert.match(root.innerHTML,
    /data-inspection-edit-content="module"[^>]*data-target-id="module-a"/u);
  const edit = {
    dataset: { inspectionEditContent: "module", targetId: "module-a" },
    closest(selector) { return selector === "[data-inspection-edit-content]" ? this : null; }
  };
  assert.equal(await root.listeners.get("click")({ target: edit }), true);
  assert.deepEqual(edits, [{
    kind: "module",
    id: "module-a",
    entityPath: [COURSE_ID, "module-a"],
    returnFocusKey: ""
  }]);
  sequence.destroy();
});

test("Curso sem Unidade mantém o próprio título e a edição situados", async () => {
  const root = new FakeRoot();
  const edits = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({}, { totalCount: 0 }),
    course: {
      courseId: COURSE_ID,
      title: "Curso vazio",
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    onEditContent(target) { edits.push(structuredClone(target)); },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  assert.match(root.innerHTML, /<small>Curso<\/small><strong>Curso vazio<\/strong>/u);
  const edit = {
    dataset: { inspectionEditContent: "course", targetId: COURSE_ID },
    closest(selector) { return selector === "[data-inspection-edit-content]" ? this : null; }
  };
  assert.equal(await root.listeners.get("click")({ target: edit }), true);
  assert.deepEqual(edits, [{
    kind: "course",
    id: COURSE_ID,
    entityPath: [COURSE_ID],
    returnFocusKey: ""
  }]);
  sequence.destroy();
});

test("Inspeção compõe no alvo sem N+1 e carrega a lista somente quando solicitada", async () => {
  const root = new FakeRoot();
  const annotationCalls = [];
  const controller = controllerFixture({
    async loadCourseAnchoredAnnotations(courseId, options) {
      annotationCalls.push({ courseId, options: structuredClone(options) });
      return {
        contract: "aralearn.course-anchored-annotation-page.v1",
        courseId: COURSE_ID,
        courseRevision: REVISION,
        annotationSetVersion: 3,
        query: structuredClone(options.query),
        summary: {
          matchingTotal: 0,
          byOrigin: {},
          byChannel: {},
          byState: {},
          unclassifiedTotal: 0
        },
        items: [],
        hasMore: false,
        nextCursor: null
      };
    },
    async mutateCourseAnchoredAnnotations() {
      throw new Error("Não deve alterar neste teste.");
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });
  await sequence.open();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(root.innerHTML, /<\/header><div class="course-inspection-item-actions"/u);
  assert.match(root.innerHTML, /class="course-inspection-item-menu"/u);
  assert.match(root.innerHTML, /aria-label="Observações autorais do curso, contagem ainda não disponível"/u);
  assert.match(root.innerHTML, /aria-label="Visualizar"/u);
  assert.doesNotMatch(root.innerHTML.match(/<nav class="course-inspection-mode-actions"[\s\S]*?<\/nav>/u)?.[0], /<span>Visualizar<\/span>/u);
  assert.match(root.innerHTML, /data-inspection-view-action="toggle-multiple"[^>]*aria-pressed="false"/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-selection-action="toggle-unit"/u);
  assert.equal(annotationCalls.length, 0);

  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });
  assert.match(root.innerHTML, /Central de observações autorais/u);
  assert.match(root.innerHTML, /data-observation-composer/u);
  assert.doesNotMatch(root.innerHTML, /Nova observação/u);
  assert.doesNotMatch(root.innerHTML, /Observações · 0/u);
  assert.equal(annotationCalls.length, 1);
  assert.equal(annotationCalls[0].options.limit, 24);
  assert.equal(annotationCalls[0].options.query.mode, "inbox");
  assert.deepEqual(annotationCalls[0].options.query.states, ["open", "considered"]);
  assert.deepEqual(annotationCalls[0].options.query.origins, ["author"]);

  const counter = { textContent: "" };
  root.querySelector = (selector) => selector === "#study-observation-counter" ? counter : null;
  root.listeners.get("input")({
    target: {
      value: "😀a",
      matches(selector) { return selector === "[data-field='study-unit-observation']"; }
    }
  });
  assert.equal(counter.textContent, "2/2.000 caracteres · 5 B/16 KiB");
  sequence.destroy();
});

test("seleção registra uma observação multialvo e retoma a mesma tentativa sem duplicar", async () => {
  const root = new FakeRoot();
  const requests = [];
  let failedSecondTarget = false;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) { return pageFor(options, 2); },
      async loadCourseAnchoredAnnotations() {
        throw new Error("O lote não deve criar consulta ou entidade intermediária.");
      },
      async mutateCourseAnchoredAnnotations(input) {
        requests.push(structuredClone(input));
        if (!failedSecondTarget) {
          failedSecondTarget = true;
          const error = new Error("A conexão caiu depois do envio.");
          error.code = "network_error";
          throw error;
        }
        return {
          contract: "aralearn.course-anchored-annotation-change.v1",
          courseId: COURSE_ID,
          courseRevision: REVISION,
          annotationSetVersion: requests.length + 3,
          requestId: input.requestId,
          idempotent: false,
          changed: true,
          annotation: null
        };
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();
  const clickSelection = (action, studyUnitId = "") => root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-selection-action]"
          ? { dataset: { inspectionSelectionAction: action, studyUnitId } }
          : selector === "[data-inspection-action]" && action === "next"
            ? { dataset: { inspectionAction: "next" } }
            : null;
      }
    }
  });
  assert.equal(await clickInspection(root, "[data-inspection-view-action]", {
    inspectionViewAction: "toggle-multiple", studyUnitId: "unit-01"
  }), true);
  assert.equal(await clickSelection("toggle-unit", "unit-01"), true);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 2);
  assert.equal(await clickSelection("toggle-unit", "unit-02"), true);
  assert.match(root.innerHTML, /2 unidades selecionadas/u);
  assert.doesNotMatch(
    root.innerHTML,
    /data-inspection-selection-action="observe-selected"[^>]*disabled/iu
  );

  assert.match(root.innerHTML, /data-inspection-selection-composer/u);
  assert.match(root.innerHTML, /2 unidades selecionadas/u);
  root.listeners.get("input")({
    target: {
      value: "Rever a transição entre as duas Unidades.",
      matches(selector) { return selector === "[data-field='study-unit-observation']"; },
      closest() { return null; }
    }
  });
  assert.equal(await clickSelection("observe-selected"), true);
  assert.equal(await clickSelection("observe-selected"), true);
  assert.match(root.innerHTML, /Rever a transição entre as duas Unidades\./u,
    "reabrir o conjunto não apaga o texto ainda não enviado");
  root.listeners.get("submit")({
    preventDefault() {},
    target: { matches(selector) { return selector === "[data-observation-composer]"; } }
  });
  for (let attempt = 0; attempt < 8 && requests.length < 1; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].command.targets, [{ kind: "study_unit", id: "unit-01" }, { kind: "study_unit", id: "unit-02" }]);
  assert.match(root.innerHTML, /conexão caiu|concluir|enviado/iu);
  const failedRequestId = requests[0].requestId;
  assert.equal(await clickSelection("clear"), false, "limpar não descarta um envio parcial");
  assert.equal(await clickSelection("toggle-unit", "unit-02"), false);
  assert.match(root.innerHTML, /2 unidades selecionadas/u);

  root.listeners.get("submit")({
    preventDefault() {},
    target: { matches(selector) { return selector === "[data-observation-composer]"; } }
  });
  for (let attempt = 0; attempt < 8 && requests.length < 2; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests[1].command.target.id, "unit-01");
  assert.equal(requests[1].requestId, failedRequestId, "retry precisa reutilizar a observação multialvo incerta");
  assert.match(root.innerHTML, /Observação registrada nas 2 unidades selecionadas/iu);
  assert.equal(requests.some((request) => Object.hasOwn(request, "batchId")), false);

  root.listeners.get("input")({
    target: {
      value: "Adicionar uma segunda Observação ao mesmo conjunto.",
      matches(selector) { return selector === "[data-field='study-unit-observation']"; },
      closest() { return null; }
    }
  });
  root.listeners.get("submit")({
    preventDefault() {},
    target: { matches(selector) { return selector === "[data-observation-composer]"; } }
  });
  for (let attempt = 0; attempt < 8 && requests.length < 3; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[2].command.targets, requests[0].command.targets);
  assert.notEqual(requests[2].command.annotationId, requests[0].command.annotationId);
  sequence.destroy();
});

test("visão múltipla pagina nos dois sentidos e focaliza unidade carregada depois sem retornar à primeira", async () => {
  const root = new FakeRoot();
  const saved = [];
  const focusKeys = [];
  root.querySelector = (selector) => {
    if (selector === ".course-inspection-sticky-context") {
      return { getBoundingClientRect: () => ({ bottom: 40 }) };
    }
    if (selector.startsWith("[data-inspection-study-unit=")) {
      return { getBoundingClientRect: () => ({ top: 112, bottom: 900 }) };
    }
    if (selector.startsWith("[data-inspection-control-key=")) {
      return { focus() { focusKeys.push(selector); } };
    }
    return null;
  };
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(_courseId, options) {
      return pageFor(options, 84);
    },
    async saveAuthoringInspectionPosition(_courseId, value) { saved.push(value); }
  });
  const sequence = createCourseInspectionSequence({
    root, controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    routeTarget: { kind: "study_unit", id: "unit-25" },
    windowValue: new FakeWindow(), documentValue: { activeElement: null }
  });
  await sequence.open();
  const select = (action, studyUnitId) => clickInspection(root,
    "[data-inspection-selection-action]", { inspectionSelectionAction: action, studyUnitId });
  const view = (studyUnitId) => clickInspection(root,
    "[data-inspection-view-action]", { inspectionViewAction: "toggle-multiple", studyUnitId });
  assert.equal(await view("unit-25"), true);
  assert.equal(await select("toggle-unit", "unit-25"), true);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 12);
  assert.doesNotMatch(root.innerHTML, /Unidade de referência/u);
  assert.equal(await select("backward"), true);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-13"/u);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-36"/u);
  assert.equal(await select("forward"), true);
  assert.equal(await select("forward"), true);
  assert.equal(await select("toggle-unit", "unit-60"), true);
  assert.equal(await select("forward"), true);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 36);
  assert.doesNotMatch(root.innerHTML, /data-inspection-study-unit="unit-25"/u);
  assert.match(root.innerHTML, /2 unidades selecionadas/u);
  assert.equal(await view("unit-60"), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-60"/u);
  assert.doesNotMatch(root.innerHTML, /data-inspection-selection-bar/u);
  assert.equal(saved.at(-1).studyUnitId, "unit-60");
  assert.equal(saved.at(-1).offsetFromStickyTop, 0);
  assert.ok(focusKeys.includes('[data-inspection-control-key="view:unit-60"]'));
  sequence.destroy();
});

test("ações de revisão autoral identificam base e unidade individualmente", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(_courseId, options) { return pageFor(options, 2); },
    async getContentReview() {}, async setContentReview() {}, async exportCourseAuthoring() {}
  });
  const sequence = createCourseInspectionSequence({ root, controller,
    course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
    windowValue: new FakeWindow(), documentValue: { activeElement: null }, navigatorValue: null });
  assert.equal(await sequence.open(), true);
  assert.match(root.innerHTML, /data-inspection-open-explanation[^>]*data-study-unit-id="unit-01"[^>]*aria-label="Abrir explicação"/u);
  assert.match(root.innerHTML, /data-inspection-review-unit[^>]*data-study-unit-id="unit-01"[^>]*data-inspection-control-key="content-review:unit-01"[^>]*aria-label="Revisão autoral desta unidade"/u);
  assert.doesNotMatch(root.innerHTML, /aria-label="Explicação e revisão da microssequência"/u);
  sequence.destroy();
});

test("contexto preserva rascunho e só atualiza CAS depois de reler texto e hierarquia equivalentes", async () => {
  const root = new FakeRoot();
  const contexts = [];
  const writes = [];
  let version = 1;
  let contentChanged = false;
  let unavailable = false;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        if (unavailable) throw Object.assign(new Error("Unidade ausente"), { status: 404 });
        const page = pageFor(options, 1);
        page.courseRevision = options.expectedRevision;
        page.items[0].version = version;
        if (contentChanged) page.items[0].studyUnit.content[0].data.text = "Texto externo concorrente.";
        return page;
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
    onOpenParameters(payload) { contexts.push(payload); },
    onEditSources(payload) { contexts.push(payload); },
    onSaveManualEdit(payload) {
      writes.push(payload);
      return { studyUnit: payload.studyUnit, version: version + 1, courseRevision: REVISION + 2 };
    },
    windowValue: new FakeWindow(), documentValue: { activeElement: null }
  });
  await sequence.open();
  await editInspectionTitle(root, "unit-01", "Título local ainda em edição");
  assert.doesNotMatch(root.innerHTML, /<button[^>]*data-inspection-edit-sources[^>]*\sdisabled\b/u,
    "referências permanecem acessíveis com rascunho pendente");
  await clickInspection(root, "[data-inspection-open-parameters]", { studyUnitId: "unit-01" });
  await clickInspection(root, "[data-inspection-edit-sources]", { studyUnitId: "unit-01" });
  assert.equal(contexts.length, 2);
  assert.equal(writes.length, 0);
  assert.equal(sequence.hasPendingDraft(), true);
  version = 2;
  assert.equal(await sequence.refreshContext(REVISION + 1, {
    returnPosition: contexts[1].returnPosition, returnFocusKey: contexts[1].returnFocusKey
  }), true, "vínculo atualizado sem alteração textual pode avançar a base");
  assert.equal(sequence.snapshot().courseRevision, REVISION + 1);
  assert.match(root.innerHTML, /Título local ainda em edição/u);
  contentChanged = true;
  version = 3;
  assert.equal(await sequence.refreshContext(REVISION + 2), false);
  assert.equal(sequence.snapshot().courseRevision, REVISION + 1);
  assert.match(root.innerHTML, /Título local ainda em edição/u);
  assert.doesNotMatch(root.innerHTML, /Texto externo concorrente/u);
  unavailable = true;
  assert.equal(await sequence.refreshContext(REVISION + 3), false);
  assert.match(root.innerHTML, /Título local ainda em edição/u, "alvo removido não apaga o rascunho");
  assert.equal(sequence.snapshot().courseRevision, REVISION + 1);
  assert.equal(await clickInspection(root, "[data-inspection-manual-action]", {
    inspectionManualAction: "save"
  }), true);
  assert.equal(writes[0].expectedVersion, 2, "recusa de refresh não substitui a versão comprovada");
  assert.equal(writes[0].expectedCourseRevision, REVISION + 1);
  assert.equal(writes[0].studyUnit.title, "Título local ainda em edição");
  assert.equal(writes[0].origin, "manual");
  sequence.destroy();
});

test("contexto não muda a revisão de uma gravação ambígua nem repete o escritor", async () => {
  const root = new FakeRoot();
  const controller = controllerFixture();
  let writes = 0;
  const sequence = createCourseInspectionSequence({
    root, controller,
    course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
    onSaveManualEdit() {
      writes += 1;
      throw Object.assign(new Error("Resposta perdida"), { code: "network_error" });
    },
    windowValue: new FakeWindow(), documentValue: { activeElement: null }
  });
  await sequence.open();
  await editInspectionTitle(root, "unit-01", "Trabalho ainda sem recibo");
  assert.equal(await clickInspection(root, "[data-inspection-manual-action]", {
    inspectionManualAction: "save"
  }), false);
  assert.equal(await sequence.refreshContext(REVISION + 1), false);
  assert.equal(await sequence.refresh(REVISION + 1, { reread: true }), false);
  assert.equal(controller.calls.length, 1);
  assert.equal(writes, 1);
  assert.equal(sequence.snapshot().courseRevision, REVISION);
  assert.match(root.innerHTML, /Trabalho ainda sem recibo/u);
  sequence.destroy();
});

test("edição manual atualiza revisão e autoria relidas sem recarregar e não mantém metadados sem confirmação", async (t) => {
  for (const reconciled of [true, false]) await t.test(`reconciled=${reconciled}`, async () => {
    const root = new FakeRoot();
    let reads = 0;
    let writes = 0;
    const sequence = createCourseInspectionSequence({
      root,
      controller: controllerFixture({
        async loadAuthoringStudyUnits(_courseId, options) {
          reads += 1;
          const page = pageFor(options, 1);
          page.items[0].contentReview = { state: "current", reviewedAt: "2026-09-09T04:00:00Z" };
          return page;
        }
      }),
      course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
      onSaveManualEdit(payload) {
        writes += 1;
        return { studyUnit: payload.studyUnit, version: 2, courseRevision: REVISION + 1,
          updatedAt: "2026-09-09T04:05:00Z", reconciled,
          contentReview: reconciled ? { state: "stale", reviewedAt: "2026-09-09T04:00:00Z" } : null,
          authorship: reconciled ? { createdOrigin: "gpt", lastRevisionOrigin: "human", design: { application: null } } : null };
      },
      windowValue: new FakeWindow(), documentValue: { activeElement: null }, navigatorValue: null
    });
    await sequence.open();
    assert.match(root.innerHTML, /Revisão autoral declarada/u);
    assert.match(root.innerHTML, /<dt>Última intervenção<\/dt><dd>IA<\/dd>/u);
    await editInspectionTitle(root, "unit-01", "Título revisado manualmente");
    assert.equal(await clickInspection(root, "[data-inspection-manual-action]", { inspectionManualAction: "save" }), true);
    assert.match(root.innerHTML, /Título revisado manualmente/u);
    assert.doesNotMatch(root.innerHTML, /Revisão autoral declarada/u);
    assert.match(root.innerHTML, reconciled ? /Revisão autoral desatualizada/u : /Estado da revisão ainda não consultado/u);
    assert.match(root.innerHTML, reconciled
      ? /<dt>Última intervenção<\/dt><dd>Autoria humana<\/dd>/u
      : /<dt>Última intervenção<\/dt><dd>Origem não informada<\/dd>/u);
    assert.match(root.innerHTML, /<dt>Origem<\/dt><dd>IA<\/dd>/u);
    assert.match(root.innerHTML, /Configuração ainda não consultada/u);
    assert.doesNotMatch(root.innerHTML, /Ideias introduzidas aqui/u);
    assert.equal(reads, 1);
    assert.equal(writes, 1);
    assert.equal(sequence.snapshot().courseRevision, REVISION + 1);
    assert.equal(sequence.hasPendingDraft(), false);
    sequence.destroy();
  });
});

test("vazio oferece o mapa existente e parâmetros sem callback não geram rota substituta", async () => {
  const root = new FakeRoot();
  const sequence = createCourseInspectionSequence({
    root, controller: controllerFixture({}, { totalCount: 0 }),
    course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
    windowValue: new FakeWindow(), documentValue: { activeElement: null }
  });
  await sequence.open();
  assert.match(root.innerHTML, /section=planning[^>]*data-inspection-route[^>]*>Abrir mapa curricular/u);
  assert.doesNotMatch(root.innerHTML, /section=parameters/u);
  sequence.destroy();
});

test("entrada recente pede âncora global de atualização e mantém ordem curricular e rascunho", async () => {
  const root = new FakeRoot();
  const changes = [];
  const controller = controllerFixture({
    async loadAuthoringStudyUnits(courseId, options) {
      controller.calls.push({ courseId, options: structuredClone(options) });
      return pageFor(options.entry === "latest_updated"
        ? { ...options, anchorStudyUnitId: "unit-50" }
        : options);
    }
  });
  const sequence = createCourseInspectionSequence({
    root, controller,
    course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
    onStudyUnitChange(id) { changes.push(id); }, onSaveManualEdit() {},
    windowValue: new FakeWindow(), documentValue: { activeElement: null }
  });
  await sequence.open();
  assert.equal(await clickInspection(root, "[data-inspection-action]", {
    inspectionAction: "latest-updated"
  }), true);
  const latest = controller.calls.at(-1).options;
  assert.equal(latest.entry, "latest_updated");
  assert.equal(Object.hasOwn(latest, "anchorStudyUnitId"), false);
  assert.equal(latest.cursor, null);
  assert.equal(latest.expectedRevision, REVISION);
  assert.deepEqual(latest.scope, { kind: "course", id: null });
  assert.equal(sequence.snapshot().studyUnitId, "unit-50");
  assert.deepEqual(changes, ["unit-50"]);
  assert.match(root.innerHTML, /Atualizado em/u);
  assert.doesNotMatch(root.innerHTML, /Produzido em|Data de produção/u);
  assert.equal(await clickInspection(root, "[data-inspection-action]", { inspectionAction: "next" }), true);
  assert.equal(sequence.snapshot().studyUnitId, "unit-51");
  await editInspectionTitle(root, "unit-51", "Rascunho preservado");
  assert.equal(await clickInspection(root, "[data-inspection-action]", {
    inspectionAction: "latest-updated"
  }), false);
  assert.equal(controller.calls.length, 2);
  assert.match(root.innerHTML, /Rascunho preservado/u);
  sequence.destroy();
});

test("observação resolvida deixa de marcar a Unidade como pendente", async () => {
  const root = new FakeRoot();
  const resolved = anchoredAnnotation(1);
  resolved.state = "resolved";
  resolved.timestamps.resolvedAt = "2026-08-17T15:00:00.000Z";
  resolved.capabilities.canResolve = false;
  resolved.capabilities.canReopen = true;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        return pageFor(options);
      },
      async loadCourseAnchoredAnnotations(_courseId, options) {
        return {
          contract: "aralearn.course-anchored-annotation-page.v1",
          courseId: COURSE_ID,
          courseRevision: REVISION,
          annotationSetVersion: 3,
          query: structuredClone(options.query),
          summary: {
            matchingTotal: 1,
            byOrigin: { learner: 1 },
            byChannel: { study_interface: 1 },
            byState: { resolved: 1 },
            unclassifiedTotal: 1
          },
          items: [resolved],
          hasMore: false,
          nextCursor: null
        };
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  await sequence.open();
  assert.doesNotMatch(root.innerHTML, /data-inspection-review-state="observations"/u);
  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });
  assert.doesNotMatch(root.innerHTML, /data-inspection-review-state="observations"/u);
  sequence.destroy();
});

test("fila autoral não oferece retirada nem consome ao acionar controle antigo", async () => {
  const root = new FakeRoot();
  const focusedSelectors = [];
  root.querySelector = (selector) => selector.includes("data-observation-action")
    ? { focus: () => focusedSelectors.push(selector) }
    : null;
  const documentListeners = new Map();
  const documentValue = {
    activeElement: null,
    addEventListener(type, listener) { documentListeners.set(type, listener); },
    removeEventListener(type, listener) {
      if (documentListeners.get(type) === listener) documentListeners.delete(type);
    }
  };
  const tabMoves = [];
  const cancelControl = { focus: () => tabMoves.push("cancel") };
  const confirmControl = { focus: () => tabMoves.push("confirm") };
  root.querySelectorAll = (selector) => selector.includes("data-inspection-confirmation")
    ? [cancelControl, confirmControl]
    : [];
  documentValue.activeElement = confirmControl;
  const commands = [];
  const annotationPage = (options) => {
    const value = anchoredAnnotation(1);
    value.capabilities.canWithdraw = true;
    return {
      contract: "aralearn.course-anchored-annotation-page.v1",
      courseId: COURSE_ID,
      courseRevision: REVISION,
      annotationSetVersion: 3,
      query: structuredClone(options.query),
      summary: {
        matchingTotal: 1,
        byOrigin: { learner: 1 },
        byChannel: { study_interface: 1 },
        byState: { open: 1 },
        unclassifiedTotal: 1
      },
      items: [value],
      hasMore: false,
      nextCursor: null
    };
  };
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadCourseAnchoredAnnotations(_courseId, options) {
        return annotationPage(options);
      },
      async mutateCourseAnchoredAnnotations(input) {
        commands.push(structuredClone(input.command));
        return {
          contract: "aralearn.course-anchored-annotation-change.v1",
          courseId: COURSE_ID,
          courseRevision: REVISION,
          annotationSetVersion: 4,
          requestId: input.requestId,
          idempotent: false,
          changed: true,
          annotation: null
        };
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue
  });
  await sequence.open();
  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });
  const annotationId = anchoredAnnotation(1).annotationId;
  const clickObservationAction = (action) => root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-observation-action]"
          ? { dataset: { observationAction: action, observationId: annotationId } }
          : null;
      }
    }
  });

  assert.doesNotMatch(root.innerHTML, /data-observation-action="withdraw"/u);
  await clickObservationAction("withdraw");
  await clickObservationAction("confirm-withdraw");
  assert.doesNotMatch(root.innerHTML, /role="alertdialog"/u);
  assert.equal(commands.length, 0);
  assert.match(root.innerHTML, /Observação da página 1/u);
  sequence.destroy();
  assert.equal(documentListeners.size, 0);
});

test("Inspeção agrega sete páginas byte-limited antes de renderizar o contexto", async () => {
  const root = new FakeRoot();
  const cursors = [];
  const controller = controllerFixture({
    async loadCourseAnchoredAnnotations(_courseId, options) {
      cursors.push(options.cursor);
      const index = options.cursor === null ? 0 : Number(options.cursor.replace("cursor", ""));
      const hasMore = index < 6;
      return {
        contract: "aralearn.course-anchored-annotation-page.v1",
        courseId: COURSE_ID,
        courseRevision: REVISION,
        annotationSetVersion: 3,
        query: structuredClone(options.query),
        summary: {
          matchingTotal: 7,
          byOrigin: { learner: 7 },
          byChannel: { study_interface: 7 },
          byState: { open: 7 },
          unclassifiedTotal: 7
        },
        items: [anchoredAnnotation(index + 1)],
        hasMore,
        nextCursor: hasMore ? `cursor${index + 1}` : null
      };
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });
  await sequence.open();
  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });

  assert.deepEqual(cursors, [null, "cursor1", "cursor2", "cursor3", "cursor4", "cursor5", "cursor6"]);
  assert.match(root.innerHTML, /aria-label="Observações autorais do curso, 7 pendentes"/u);
  assert.match(root.innerHTML, /Observação da página 7\./u);
  sequence.destroy();
});

test("Inspeção lê todas as páginas da central antes de permitir decisão em lote", async () => {
  const root = new FakeRoot();
  const cursors = [];
  const controller = controllerFixture({
    async loadCourseAnchoredAnnotations(_courseId, options) {
      cursors.push(options.cursor);
      const index = options.cursor === null ? 0 : Number(options.cursor.replace("cursor", ""));
      const annotation = anchoredAnnotation(index + 1);
      annotation.contributor = {
        kind: "protected_person",
        role: "author",
        ref: "person-0123456789abcdef",
        label: index < 128 ? "Estudante A" : "Estudante B"
      };
      const hasMore = index < 128;
      return {
        contract: "aralearn.course-anchored-annotation-page.v1",
        courseId: COURSE_ID,
        courseRevision: REVISION,
        annotationSetVersion: 3,
        query: structuredClone(options.query),
        summary: {
          matchingTotal: 129,
          byOrigin: { learner: 129 },
          byChannel: { study_interface: 129 },
          byState: { open: 129 },
          unclassifiedTotal: 129
        },
        items: [annotation],
        hasMore,
        nextCursor: hasMore ? `cursor${index + 1}` : null
      };
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });
  await sequence.open();
  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });

  assert.equal(cursors.length, 129);
  assert.equal(cursors.at(-1), "cursor128");
  assert.match(root.innerHTML, /aria-label="Observações autorais do curso, 129 pendentes"/u);
  assert.doesNotMatch(root.innerHTML, /Exibindo 128 de 129/u);
  assert.doesNotMatch(root.innerHTML, /Abrir todas na área Observações/u);
  assert.match(root.innerHTML, /section=review/u);
  assert.match(root.innerHTML, /Observação da página 129\./u);
  assert.doesNotMatch(root.innerHTML, /Estudante B/u);
  sequence.destroy();
});

test("Inspeção recusa cursor repetido sem renderizar inbox parcial", async () => {
  const root = new FakeRoot();
  let reads = 0;
  const controller = controllerFixture({
    async loadCourseAnchoredAnnotations(_courseId, options) {
      reads += 1;
      return {
        contract: "aralearn.course-anchored-annotation-page.v1",
        courseId: COURSE_ID,
        courseRevision: REVISION,
        annotationSetVersion: 3,
        query: structuredClone(options.query),
        summary: {
          matchingTotal: 3,
          byOrigin: { learner: 3 },
          byChannel: { study_interface: 3 },
          byState: { open: 3 },
          unclassifiedTotal: 3
        },
        items: [anchoredAnnotation(reads)],
        hasMore: true,
        nextCursor: "cursor-repetido"
      };
    }
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller,
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null },
    navigatorValue: null
  });
  await sequence.open();
  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });

  assert.equal(reads, 2);
  assert.match(root.innerHTML, /Não foi possível carregar as observações\./u);
  assert.doesNotMatch(root.innerHTML, /paginação|cursor/iu);
  assert.doesNotMatch(root.innerHTML, /Observação da página 1\./u);
  sequence.destroy();
});

test("Inspeção distingue vazio, cache offline, falha inicial e falha parcial", async () => {
  const windowValue = new FakeWindow();
  const documentValue = { activeElement: null };
  const optionsPage = (options, totalCount = 60) => pageFor(options, totalCount);

  const emptyRoot = new FakeRoot();
  const empty = createCourseInspectionSequence({
    root: emptyRoot,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        return optionsPage(options, 0);
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue,
    documentValue
  });
  assert.equal(await empty.open(), true);
  assert.match(emptyRoot.innerHTML, /Nenhuma unidade de estudo materializada/u);
  empty.destroy();

  const offlineRoot = new FakeRoot();
  const offline = createCourseInspectionSequence({
    root: offlineRoot,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        return { ...optionsPage(options), offline: true, stale: true };
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue,
    documentValue
  });
  assert.equal(await offline.open(), true);
  assert.match(offlineRoot.innerHTML, /class="course-inspection-sync-state is-offline"[^>]*aria-label="Sem sincronização com a nuvem"/u);
  assert.doesNotMatch(offlineRoot.innerHTML, />Sem conexão · exibindo/u);
  offline.destroy();

  const failureRoot = new FakeRoot();
  const failure = createCourseInspectionSequence({
    root: failureRoot,
    controller: controllerFixture({
      async loadAuthoringStudyUnits() {
        throw new TypeError("Failed to fetch");
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue,
    documentValue
  });
  assert.equal(await failure.open(), false);
  assert.match(failureRoot.innerHTML, /Conteúdo indisponível/u);
  assert.match(failureRoot.innerHTML, /Não foi possível alcançar o serviço/u);
  failure.destroy();

  const partialRoot = new FakeRoot();
  let partialReads = 0;
  const partial = createCourseInspectionSequence({
    root: partialRoot,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        partialReads += 1;
        if (partialReads > 1) throw new TypeError("Network failure");
        return optionsPage(options);
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue,
    documentValue
  });
  assert.equal(await partial.open(), true);
  assert.equal(await partial.loadMore("forward"), false);
  assert.equal((partialRoot.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(partialRoot.innerHTML, /Não foi possível alcançar o serviço/u);
  assert.match(partialRoot.innerHTML, /aria-label="Próxima unidade"/u);
  partial.destroy();
});

test("reconexão relê a página offline mesmo quando a revisão não mudou", async () => {
  const root = new FakeRoot();
  let online = false;
  let reads = 0;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        reads += 1;
        return online ? pageFor(options) : { ...pageFor(options), offline: true, stale: true };
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  assert.match(root.innerHTML, /course-inspection-sync-state is-offline/u);
  online = true;
  assert.equal(await sequence.refresh(REVISION), true);
  assert.equal(reads, 2);
  assert.doesNotMatch(root.innerHTML, /course-inspection-sync-state is-offline/u);
  assert.match(root.innerHTML, /aria-label="Sincronização com a nuvem disponível"/u);
  sequence.destroy();
});

test("atualização na mesma revisão relê marcadores alterados por MCP ou Actions", async () => {
  const root = new FakeRoot();
  let reads = 0;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        reads += 1;
        const page = pageFor(options);
        page.items[0].studyUnit.content[0].data.text = reads === 1
          ? "Conteúdo inicial."
          : "Conteúdo atualizado fora desta tela.";
        return page;
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  assert.equal(await sequence.refresh(REVISION), true);
  assert.equal(reads, 2);
  assert.doesNotMatch(root.innerHTML, /data-inspection-review-state="observations"/u);
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(root.innerHTML, /data-inspection-study-unit="unit-01"/u);
  assert.match(root.innerHTML, /Conteúdo atualizado fora desta tela/u);
  sequence.destroy();
});

test("atualização externa só interrompe quando conflita com edição local real", async () => {
  const root = new FakeRoot();
  let reads = 0;
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        reads += 1;
        const page = pageFor(options);
        page.courseRevision = options.expectedRevision;
        if (reads > 1) {
          page.items[0].version = 2;
          page.items[0].studyUnit.title = "Título externo";
        }
        return page;
      }
    }),
    course: {
      courseId: COURSE_ID,
      revision: REVISION,
      ownership: "owned",
      canEdit: true
    },
    onSaveManualEdit() {},
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  assert.equal(await sequence.open(), true);
  await editInspectionTitle(root, "unit-01", "Título local");

  assert.equal(await sequence.refresh(REVISION + 1), false);
  assert.equal(sequence.snapshot().courseRevision, REVISION);
  assert.equal(sequence.snapshot().studyUnitId, "unit-01");
  assert.equal((root.innerHTML.match(/data-inspection-study-unit=/gu) || []).length, 1);
  assert.match(root.innerHTML, /Título local/u);
  assert.match(root.innerHTML, /mudou fora desta tela/iu);
  assert.doesNotMatch(root.innerHTML, /Título externo/u);
  sequence.destroy();
});

test("revisão nova cancela paginação antiga e mantém somente o trecho ancorado", async () => {
  const root = new FakeRoot();
  let releaseOldPage;
  const oldPage = new Promise((resolve) => {
    releaseOldPage = resolve;
  });
  const calls = [];
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        calls.push(structuredClone(options));
        if (options.expectedRevision === REVISION && options.cursor) return oldPage;
        return { ...pageFor(options), courseRevision: options.expectedRevision };
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });

  assert.equal(await sequence.open(), true);
  const loading = sequence.loadMore("forward");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await sequence.refresh(REVISION + 1), true);
  releaseOldPage(pageFor(calls[1]));
  assert.equal(await loading, false);
  assert.equal(sequence.snapshot().courseRevision, REVISION + 1);
  assert.equal(sequence.snapshot().itemCount, COURSE_INSPECTION_PAGE_SIZE);
  assert.doesNotMatch(root.innerHTML, /O curso mudou durante a leitura/u);
  assert.equal(calls.at(-1).anchorStudyUnitId, "unit-01");
  sequence.destroy();
});

test("ação contextual de parâmetros abre a StudyUnit e preserva retorno", async () => {
  const root = new FakeRoot();
  const events = [];
  const activeElement = {
    closest(selector) {
      if (selector === "[data-inspection-control-key]") {
        return { dataset: { inspectionControlKey: "design:unit-01" } };
      }
      return null;
    }
  };
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadAuthoringStudyUnits(_courseId, options) {
        const page = pageFor(options);
        page.items = page.items.map((item) => ({
          ...item,
          deepLink: `https://app.example/AraLearn/${item.deepLink}`
        }));
        return page;
      },
      async saveAuthoringInspectionPosition(_courseId, position) {
        events.push(["save", structuredClone(position)]);
      }
    }),
    course: { courseId: COURSE_ID, revision: REVISION, ownership: "owned", canEdit: true },
    onOpenParameters(options) {
      events.push(["context", structuredClone(options)]);
    },
    windowValue: new FakeWindow(),
    documentValue: { activeElement }
  });
  await sequence.open();

  const routeNode = {
    dataset: { inspectionControlKey: "design:unit-02", studyUnitId: "unit-02" },
    closest(selector) {
      return selector === "[data-inspection-study-unit]"
        ? { dataset: { inspectionStudyUnit: "unit-02" } }
        : null;
    }
  };
  await root.listeners.get("click")({
    preventDefault() {},
    target: {
      closest(selector) {
        return selector === "[data-inspection-open-parameters]"
          ? routeNode
          : null;
      }
    }
  });

  assert.deepEqual(events.map(([kind]) => kind), ["save", "context"]);
  assert.equal(events[0][1].studyUnitId, "unit-02");
  assert.deepEqual(events[1], [
    "context",
    {
      studyUnitId: "unit-02",
      targetScope: { kind: "study_unit", ref: "unit-02" },
      targetLabel: "Unidade 2",
      returnPosition: {
        scope: { kind: "course", id: null },
        studyUnitId: "unit-02",
        offsetFromStickyTop: 0,
        courseRevision: REVISION
      },
      returnFocusKey: "design:unit-02"
    }
  ]);
  sequence.destroy();
});

test("teclado fecha menus, clique externo os recolhe e a navegação usa o rolador da Autoria", async () => {
  const root = new FakeRoot();
  const summary = { focused: false, focus() { this.focused = true; } };
  const menu = {
    open: true,
    querySelector(selector) { return selector === "summary" ? summary : null; }
  };
  const unitTwo = {
    scroll: null,
    getBoundingClientRect() { return { top: 240 }; },
    scrollIntoView(value) { this.scroll = value; }
  };
  root.querySelectorAll = (selector) => selector.includes("details.course-inspection")
    ? [menu]
    : [];
  root.querySelector = (selector) => selector.includes('data-inspection-study-unit="unit-02"')
    ? unitTwo
    : null;
  const documentListeners = new Map();
  const documentValue = {
    activeElement: { closest: () => menu },
    addEventListener(type, listener) { documentListeners.set(type, listener); },
    removeEventListener(type, listener) {
      if (documentListeners.get(type) === listener) documentListeners.delete(type);
    }
  };
  const windowValue = new FakeWindow();
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture(),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue,
    documentValue
  });
  await sequence.open();

  let prevented = false;
  root.listeners.get("keydown")({
    key: "Escape",
    preventDefault() { prevented = true; },
    stopPropagation() {}
  });
  assert.equal(menu.open, false);
  assert.equal(summary.focused, true);
  assert.equal(prevented, true);

  menu.open = true;
  documentListeners.get("click")({ target: { closest: () => null } });
  assert.equal(menu.open, false);

  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-action]"
          ? { dataset: { inspectionAction: "next" } }
          : null;
      }
    }
  });
  assert.equal(unitTwo.scroll, null);
  assert.deepEqual(windowValue.scrolls.at(-1), { top: 240, left: 0, behavior: "auto" });
  assert.match(root.innerHTML, /data-inspection-context-position>2\/60<\/span>/u);
  assert.match(root.innerHTML,
    /data-inspection-study-unit="unit-02"[^>]*>[\s\S]*?<article[^>]*aria-current="true"/u);
  assert.match(root.innerHTML, /aria-posinset="2" aria-setsize="60"/u);
  sequence.destroy();
  assert.equal(documentListeners.size, 0);
});

test("Inspeção preserva rascunho de criação e edição após validação e restaura o foco", async () => {
  const root = new FakeRoot();
  const focused = [];
  root.querySelector = (selector) => selector === "[data-field='study-unit-observation']"
    ? { focus: () => focused.push(selector) }
    : null;
  const annotation = anchoredAnnotation(1);
  annotation.capabilities.canRevise = true;
  const annotationPage = (options) => ({
    contract: "aralearn.course-anchored-annotation-page.v1",
    courseId: COURSE_ID,
    courseRevision: REVISION,
    annotationSetVersion: 3,
    query: structuredClone(options.query),
    summary: {
      matchingTotal: 1,
      byOrigin: { learner: 1 },
      byChannel: { study_interface: 1 },
      byState: { open: 1 },
      unclassifiedTotal: 1
    },
    items: [structuredClone(annotation)],
    hasMore: false,
    nextCursor: null
  });
  const sequence = createCourseInspectionSequence({
    root,
    controller: controllerFixture({
      async loadCourseAnchoredAnnotations(_courseId, options) { return annotationPage(options); },
      async mutateCourseAnchoredAnnotations() { throw new Error("Não deve alterar."); }
    }),
    course: { courseId: COURSE_ID, revision: REVISION },
    windowValue: new FakeWindow(),
    documentValue: { activeElement: null }
  });
  await sequence.open();
  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-inspection-observations]"
          ? { dataset: { studyUnitId: "unit-01" } }
          : null;
      }
    }
  });

  const invalidText = `<rascunho>&${"x".repeat(2_000)}`;
  root.listeners.get("change")({
    target: {
      value: "suggestion",
      matches(selector) { return selector === "[data-field='study-unit-observation-category']"; }
    }
  });
  root.listeners.get("input")({
    target: {
      value: invalidText,
      matches(selector) { return selector === "[data-field='study-unit-observation']"; }
    }
  });
  root.listeners.get("submit")({
    preventDefault() {},
    target: { matches(selector) { return selector === "[data-observation-composer]"; } }
  });
  assert.match(root.innerHTML, /&lt;rascunho&gt;&amp;/u);
  assert.match(root.innerHTML, /<option value="suggestion" selected>Sugestão<\/option>/u);
  assert.match(root.innerHTML, /A observação pode ter no máximo 2\.000 caracteres/u);
  assert.equal(focused.at(-1), "[data-field='study-unit-observation']");

  await root.listeners.get("click")({
    target: {
      closest(selector) {
        return selector === "[data-observation-action]"
          ? { dataset: { observationAction: "edit", observationId: annotation.annotationId } }
          : null;
      }
    }
  });
  root.listeners.get("input")({
    target: {
      value: invalidText,
      matches(selector) { return selector === "[data-field='study-unit-observation']"; }
    }
  });
  root.listeners.get("submit")({
    preventDefault() {},
    target: { matches(selector) { return selector === "[data-observation-composer]"; } }
  });
  assert.match(root.innerHTML, /Editar observação/u);
  assert.match(root.innerHTML, /&lt;rascunho&gt;&amp;/u);
  assert.equal(focused.at(-1), "[data-field='study-unit-observation']");
  sequence.destroy();
});

test("Inspeção repete pelo composer renderizado a mesma criação ou edição ambígua", async (t) => {
  for (const mode of ["create", "edit"]) {
    await t.test(mode === "create" ? "criação" : "edição", async () => {
      const root = new FakeRoot();
      let renderedHtml = root.innerHTML;
      let renderGeneration = 0;
      Object.defineProperty(root, "innerHTML", {
        configurable: true,
        get() { return renderedHtml; },
        set(value) {
          renderedHtml = String(value);
          renderGeneration += 1;
        }
      });
      const requests = [];
      const annotation = anchoredAnnotation(1);
      annotation.capabilities.canRevise = true;
      const pageItems = mode === "edit" ? [annotation] : [];
      const annotationPage = (options) => ({
        contract: "aralearn.course-anchored-annotation-page.v1",
        courseId: COURSE_ID,
        courseRevision: REVISION,
        annotationSetVersion: 3,
        query: structuredClone(options.query),
        summary: {
          matchingTotal: pageItems.length,
          byOrigin: { learner: pageItems.length },
          byChannel: { study_interface: pageItems.length },
          byState: { open: pageItems.length },
          unclassifiedTotal: pageItems.length
        },
        items: structuredClone(pageItems),
        hasMore: false,
        nextCursor: null
      });
      const sequence = createCourseInspectionSequence({
        root,
        controller: controllerFixture({
          async loadCourseAnchoredAnnotations(_courseId, options) { return annotationPage(options); },
          async mutateCourseAnchoredAnnotations(input) {
            requests.push(structuredClone(input));
            if (requests.length === 1) {
              const error = new Error("A conexão caiu depois do envio.");
              error.code = "network_error";
              throw error;
            }
            return {
              contract: "aralearn.course-anchored-annotation-change.v1",
              courseId: COURSE_ID,
              courseRevision: REVISION,
              annotationSetVersion: 4,
              requestId: input.requestId,
              idempotent: true,
              changed: false,
              annotation: null
            };
          }
        }),
        course: { courseId: COURSE_ID, revision: REVISION },
        windowValue: new FakeWindow(),
        documentValue: { activeElement: null }
      });
      await sequence.open();
      await root.listeners.get("click")({
        target: {
          closest(selector) {
            return selector === "[data-inspection-observations]"
              ? { dataset: { studyUnitId: "unit-01" } }
              : null;
          }
        }
      });
      if (mode === "edit") {
        await root.listeners.get("click")({
          target: {
            closest(selector) {
              return selector === "[data-observation-action]"
                ? { dataset: { observationAction: "edit", observationId: annotation.annotationId } }
                : null;
            }
          }
        });
      }
      const rawText = mode === "edit"
        ? "Edição na Inspeção preservada."
        : "Criação na Inspeção preservada.";
      root.listeners.get("change")({
        target: {
          value: "suggestion",
          matches(selector) { return selector === "[data-field='study-unit-observation-category']"; }
        }
      });
      root.listeners.get("input")({
        target: {
          value: rawText,
          matches(selector) { return selector === "[data-field='study-unit-observation']"; }
        }
      });
      const composerFromCurrentDom = ({ expectDraft = false } = {}) => {
        assert.match(root.innerHTML, /data-observation-composer/u);
        if (expectDraft) assert.match(root.innerHTML, new RegExp(rawText, "u"));
        return {
          renderGeneration,
          matches(selector) { return selector === "[data-observation-composer]"; }
        };
      };
      const firstComposer = composerFromCurrentDom();
      root.listeners.get("submit")({ preventDefault() {}, target: firstComposer });
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(requests.length, 1);
      assert.match(root.innerHTML, new RegExp(rawText, "u"));
      assert.match(root.innerHTML, /confirmar exatamente a mesma operação/u);
      assert.equal(sequence.hasPendingDraft(), true);
      const retryComposer = composerFromCurrentDom({ expectDraft: true });
      assert.notEqual(retryComposer.renderGeneration, firstComposer.renderGeneration);
      assert.notStrictEqual(retryComposer, firstComposer);
      root.listeners.get("submit")({ preventDefault() {}, target: retryComposer });
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(requests.length, 2);
      assert.deepEqual(requests[1], requests[0]);
      assert.equal(requests[0].command.type, mode === "edit"
        ? "revise_anchored_annotation"
        : "create_anchored_annotation");
      assert.equal(sequence.hasPendingDraft(), false);
      sequence.destroy();
    });
  }
});
