import test from "node:test";
import assert from "node:assert/strict";

import { CourseController } from "../../src/supabase/CourseController.js";
import { CourseStudyBridge } from "../../src/study/CourseStudyBridge.js";
import { CourseStudyRepository } from "../../src/study/CourseStudyRepository.js";
import { renderCourseStudyScreen } from "../../src/study/CourseStudyScreen.js";
import { renderHomeScreen } from "../../src/ui/renderHomeScreen.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";

class MemoryStateStore {
  values = new Map();

  async getCache(key) {
    return structuredClone(this.values.get(key) ?? null);
  }

  async putCache(key, value) {
    if (value == null) this.values.delete(key);
    else this.values.set(key, structuredClone(value));
  }

  async updateCache(key, updater) {
    const next = updater(this.values.has(key) ? structuredClone(this.values.get(key)) : null);
    if (next == null) this.values.delete(key);
    else this.values.set(key, structuredClone(next));
    return next == null ? null : structuredClone(next);
  }

  async deleteCachePrefix(prefix) {
    for (const key of this.values.keys()) {
      if (key.startsWith(prefix)) this.values.delete(key);
    }
  }
}

function networkFailure() {
  const error = new Error("offline");
  error.status = 0;
  error.code = "network_error";
  return error;
}

function courseListItem(overrides = {}) {
  return {
    courseId: COURSE_ID,
    title: "Curso público ativo",
    goal: "Aprender.",
    revision: 1,
    ownership: "public",
    canEdit: false,
    canObserve: false,
    visibility: "public",
    publicFileAccess: "restricted",
    moduleCount: 0,
    lessonCount: 0,
    topicCount: 0,
    microsequenceCount: 0,
    studyUnitCount: 0,
    completedStudyUnitCount: 0,
    updatedAt: "2026-12-18T12:00:00.000Z",
    ...overrides
  };
}

function courseListPage(items = [], overrides = {}) {
  return {
    contract: "aralearn.course-list.v2",
    items,
    hasMore: false,
    nextCursor: null,
    ...overrides
  };
}

function sampleHistory(title = "Curso removido") {
  return [{
    title,
    updatedAt: "2026-12-19T12:00:00.000Z",
    units: [
      { lesson: "Lição A", title: "Unidade 1", cursor: false },
      { lesson: "Lição A", title: "Unidade 2", cursor: true }
    ]
  }];
}

test("controller preserva comprovantes validados no cache e na leitura offline", async () => {
  const store = new MemoryStateStore();
  let online = true;
  const history = sampleHistory();
  const controller = new CourseController({
    store,
    navigatorValue: { onLine: true },
    api: {
      async listCourses() {
        if (!online) throw networkFailure();
        return courseListPage([], { studyHistory: history });
      },
      async getCourse() { throw new Error("não usado"); }
    }
  });

  const fresh = await controller.listCourses();
  assert.deepEqual(fresh.studyHistory, history);
  assert.equal(fresh.offline, false);

  online = false;
  controller.navigator = { onLine: false };
  const offline = await controller.listCourses();
  assert.equal(offline.offline, true);
  assert.equal(offline.stale, true);
  assert.deepEqual(offline.studyHistory, history);
  assert.deepEqual((await controller.listCachedCourses()).studyHistory, history);
});

test("controller rejeita histórico malformado e só aceita o campo na primeira página sem busca", async () => {
  const validUnit = { lesson: "Lição", title: "Unidade", cursor: false };
  const malformedHistories = [
    "texto",
    {},
    [{ title: "", updatedAt: "2026-12-19T12:00:00.000Z", units: [validUnit] }],
    [{ title: "Curso", updatedAt: "data inválida", units: [validUnit] }],
    [{ title: "Curso", updatedAt: "2026-12-19T12:00:00.000Z", units: [] }],
    [{ title: "Curso", updatedAt: "2026-12-19T12:00:00.000Z", units: [{ ...validUnit, cursor: "true" }] }],
    [{ title: "Curso", updatedAt: "2026-12-19T12:00:00.000Z", units: [{ ...validUnit, lesson: "" }] }]
  ];
  for (const studyHistory of malformedHistories) {
    const controller = new CourseController({
      store: new MemoryStateStore(),
      api: {
        async listCourses() { return courseListPage([], { studyHistory }); },
        async getCourse() { throw new Error("não usado"); }
      }
    });
    await assert.rejects(() => controller.listCourses(), /Resposta da lista de Cursos inválida/u);
  }

  const pageWithHistory = () => courseListPage([], { studyHistory: sampleHistory() });
  const controller = new CourseController({
    store: new MemoryStateStore(),
    api: {
      async listCourses() { return pageWithHistory(); },
      async getCourse() { throw new Error("não usado"); }
    }
  });
  assert.equal(Object.hasOwn(await controller.listCourses({ query: "busca" }), "studyHistory"), false);
  assert.equal(Object.hasOwn(await controller.listCourses({
    cursor: { beforeUpdatedAt: "2026-12-18T12:00:00.000Z", beforeId: COURSE_ID }
  }), "studyHistory"), false);

  const authoring = new CourseController({
    ownerOnly: true,
    store: new MemoryStateStore(),
    api: {
      async listCourses() { return pageWithHistory(); },
      async getCourse() { throw new Error("não usado"); }
    }
  });
  assert.equal(Object.hasOwn(await authoring.listCourses(), "studyHistory"), false);
});

test("Estudo isola comprovantes por conta, não cria curso removido e os apresenta offline", async () => {
  async function initializeRepository(store, history, online = true) {
    let available = online;
    const api = {
      async listCourses() {
        if (!available) throw networkFailure();
        return courseListPage([courseListItem()], { studyHistory: history });
      },
      async getCourse() { throw new Error("não usado"); },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    };
    const controller = new CourseController({ api, store, navigatorValue: { onLine: available } });
    const repository = new CourseStudyRepository({
      bridge: new CourseStudyBridge({ controller }),
      api,
      cache: store,
      windowValue: { navigator: { onLine: available } }
    });
    await repository.initialize();
    return { repository, setOnline(value) { available = value; } };
  }

  const historyA = sampleHistory("Curso removido A");
  const historyB = sampleHistory("Curso removido B");
  const storeA = new MemoryStateStore();
  const storeB = new MemoryStateStore();
  const accountA = await initializeRepository(storeA, historyA);
  const accountB = await initializeRepository(storeB, historyB);
  assert.deepEqual(accountA.repository.loadStudyHistory(), historyA);
  assert.deepEqual(accountB.repository.loadStudyHistory(), historyB);
  assert.equal(accountA.repository.loadProject().studyHistory, undefined);
  assert.equal(accountB.repository.loadProject().studyHistory, undefined);
  assert.deepEqual(accountA.repository.loadProject().courses.map((course) => course.title), ["Curso público ativo"]);

  const offline = await initializeRepository(storeA, historyA, false);
  assert.equal(offline.repository.loadRuntimeStatus().offline, true);
  assert.deepEqual(offline.repository.loadStudyHistory(), historyA);
});

test("Estudo oculta comprovantes do visitante e lê ou limpa o histórico no modo manual", async () => {
  const history = sampleHistory();
  const visitorApi = {
    async listCourses() { return courseListPage([], { studyHistory: history }); },
    async getCourse() { throw new Error("não usado"); }
  };
  const visitor = new CourseStudyRepository({
    bridge: new CourseStudyBridge({ controller: new CourseController({
      api: visitorApi, store: new MemoryStateStore()
    }) }),
    api: {},
    cache: new MemoryStateStore(),
    visitor: true,
    windowValue: null
  });
  await visitor.initialize();
  assert.deepEqual(visitor.loadStudyHistory(), []);

  const store = new MemoryStateStore();
  await store.putCache("course.v1.list::start", {
    savedAt: "2026-12-19T12:30:00.000Z",
    data: courseListPage([], { studyHistory: history })
  });
  let cachedPage = courseListPage([], { studyHistory: history });
  const bridge = {
    async listCachedCourses() { return cachedPage; },
    async listAccessibleCourses() { throw new Error("rede proibida"); },
    async loadCourse() { throw new Error("não usado"); },
    async clearCourse() {}
  };
  const manual = new CourseStudyRepository({
    bridge,
    api: {
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    synchronizationMode: "manual",
    windowValue: null
  });
  await manual.initialize();
  assert.deepEqual(manual.loadStudyHistory(), history);
  cachedPage = courseListPage([]);
  await manual.refreshCourses();
  assert.deepEqual(manual.loadStudyHistory(), []);
});

test("Home exibe comprovantes escapados, sem link de curso, inclusive sem cursos e só autenticada", () => {
  const project = { contract: "aralearn.course.v1", courses: [] };
  const progress = { version: 1, lessons: {} };
  const history = [{
    title: 'Curso <img src=x onerror="alert(1)"> & "aspas"',
    updatedAt: "2026-12-19T12:00:00.000Z",
    units: [
      { lesson: "Lição <b>1</b>", title: "Unidade & uma", cursor: false },
      { lesson: "Lição A", title: "Unidade 'dois' final", cursor: true }
    ]
  }];

  const html = renderHomeScreen({ project, progress, studyHistory: history });
  const block = html.match(
    /<details class="study-review-queue clean-card study-history-receipts">[\s\S]*?<\/details>/u
  )?.[0] || "";
  assert.ok(block, "o bloco de comprovantes deve aparecer mesmo sem cursos ativos");
  assert.match(block, /<strong>Comprovantes de estudo<\/strong>/u);
  assert.match(block, /aria-label="Comprovantes de estudo: 1 comprovante"/u);
  assert.match(block, /Curso &lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; &quot;aspas&quot;/u);
  assert.match(block, /Lição &lt;b&gt;1&lt;\/b&gt;/u);
  assert.match(block, /Unidade &amp; uma/u);
  assert.match(block, /Unidade &#39;dois&#39; final/u);
  assert.match(block, /datetime="2026-12-19T12:00:00\.000Z"/u);
  assert.match(block, /data-cursor="false"/u);
  assert.match(block, /data-cursor="true"/u);
  assert.equal((block.match(/Última posição desta lição/gu) || []).length, 1);
  assert.doesNotMatch(block, /<img|<b>|<a\b|<button\b|data-action=|data-course-id=/u);

  const plain = renderHomeScreen({ project, progress });
  const emptyHistory = renderHomeScreen({ project, progress, studyHistory: [] });
  assert.equal(emptyHistory, plain, "a ausência de comprovantes não altera o layout");
  assert.doesNotMatch(plain, /Comprovantes de estudo|study-history-receipts/u);

  const visitor = renderHomeScreen({ project, progress, visitor: true, studyHistory: history });
  assert.doesNotMatch(visitor, /Comprovantes de estudo|study-history-receipts/u);
  const projectHistory = renderHomeScreen({
    project: { ...project, studyHistory: history },
    progress,
    visitor: true
  });
  assert.doesNotMatch(projectHistory, /Comprovantes de estudo|study-history-receipts/u);

  const viaProject = renderHomeScreen({ project: { ...project, studyHistory: history }, progress });
  assert.doesNotMatch(viaProject, /study-history-receipts/u);
  const viaStudyScreen = renderCourseStudyScreen({
    project, progress, view: "courses", studyHistory: history
  });
  assert.match(viaStudyScreen, /study-history-receipts/u);
  const viaStudyScreenProject = renderCourseStudyScreen({
    project: { ...project, studyHistory: history }, progress, view: "courses"
  });
  assert.doesNotMatch(viaStudyScreenProject, /study-history-receipts/u);
});
