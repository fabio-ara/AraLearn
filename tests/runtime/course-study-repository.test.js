import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { CourseLocalStore } from "../../src/persistence/CourseLocalStore.js";
import { CoursePersonalStateRepository, COURSE_PERSONAL_STATE_CACHE_CONTRACT } from "../../src/persistence/CoursePersonalStateRepository.js";

import { CourseStudyRepository } from "../../src/study/CourseStudyRepository.js";
import { CourseStudyBridge } from "../../src/study/CourseStudyBridge.js";
import { createEmptyCourseSourceBibliographicMetadata } from "../../src/domain/courseSources.js";
import { wrapGeminiPcmAsWav } from "../../src/generation/providers/geminiSpeechProvider.js";

const COURSE_A = "10000000-0000-4000-8000-000000000001";
const COURSE_B = "20000000-0000-4000-8000-000000000002";

async function explanationRepositoryFixture() {
  const document = course(COURSE_A, "a");
  const ms = document.modules[0].lessons[0].microsequences[0];
  ms.explanation = { title: "Processo e transporte", content: [structuredClone(ms.studyUnits[0].content[0])] };
  const local = cache(); const navigator = { onLine: true }; const calls = [];
  let failure = null;
  const descriptor = { courseId: COURSE_A, title: "Curso", revision: 1, ownership: "public", canEdit: false };
  const bridge = {
    async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
    async loadCourse() { return { course: descriptor, revision: 1, document: { courses: [document] },
      rows: [{ entityType: "microsequence", entityId: "micro-a", contentReview: { state: "current", approvedAt: "2026-09-07T00:00:00Z" } }] }; },
    async clearCourse() {}
  };
  const api = { async getExplanationCitations(courseId, targetId, { expectedRevision }) {
    calls.push({ courseId, targetId, expectedRevision });
    if (failure) throw failure;
    return { contract: "aralearn.course-study-citations.v2", bibliographyStyle: "abnt-2025",
      courseId, courseRevision: expectedRevision, targetKind: "microsequence_explanation", targetId, citations: [] };
  } };
  const repository = new CourseStudyRepository({ bridge, api, cache: local, visitor: true, windowValue: { navigator } });
  await repository.initialize(); await repository.loadCourse(COURSE_A);
  return { repository, local, navigator, calls, api, bridge,
    reference: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"], setFailure(value) { failure = value; } };
}

test("fontes da unidade conservam snapshot offline, invalidam revisão e são purgadas com o acesso", async () => {
  const { repository, api, local, navigator, reference } = await explanationRepositoryFixture();
  let reads = 0;
  api.getStudyUnitCitations = async (courseId, studyUnitId, { expectedRevision }) => {
    reads += 1;
    return { contract: "aralearn.course-study-citations.v2", bibliographyStyle: "abnt-2025",
      courseId, courseRevision: expectedRevision, studyUnitId, citations: [] };
  };
  const saved = await repository.loadStudyUnitCitations(reference);
  navigator.onLine = false;
  assert.deepEqual(await repository.loadStudyUnitCitations(reference), saved);
  assert.equal(reads, 1);
  assert.equal(repository.loadStudyUnitCitationStatus(reference).offline, true);
  await assert.rejects(repository.loadStudyUnitCitations([...reference.slice(0, 4), "other"]),
    error => error.code === "study_citations_not_saved");
  repository.loadedCourseById.get(COURSE_A).revision = 2;
  await assert.rejects(repository.loadStudyUnitCitations(reference), error => error.code === "study_citations_not_saved");
  navigator.onLine = true;
  api.getStudyUnitCitations = async () => { throw Object.assign(new Error("Acesso encerrado"), { status: 403 }); };
  await assert.rejects(repository.loadStudyUnitCitations(reference), error => error.status === 403);
  assert.equal(await local.getCache(`course.v1.study-unit-citations:${COURSE_A}`), null);
  assert.equal(repository.loadExplanationContext(reference), null);
});

test("apoio é recuperado da cópia aberta, sem rede, e conserva revisão, origem e estados honestos", async () => {
  const { repository, reference, calls } = await explanationRepositoryFixture();
  const before = repository.loadProject();
  const context = repository.loadExplanationContext(reference);
  assert.equal(context.state, "available"); assert.equal(context.targetKind, "microsequence_explanation");
  assert.equal(context.targetId, "micro-a"); assert.equal(context.courseRevision, 1);
  assert.deepEqual(context.entityPath, reference); assert.equal(context.contentReview.state, "current");
  context.explanation.title = "Não deve mutar a cópia";
  assert.deepEqual(repository.loadProject(), before); assert.deepEqual(calls, []);
  assert.equal(repository.loadExplanationContext([COURSE_A, "outro-modulo", "lesson-a", "micro-a", "unit-a"]), null);
  const loaded = repository.loadedCourseById.get(COURSE_A);
  loaded.rows[0].contentReview = { state: "stale", approvedAt: "2026-09-07T00:00:00Z" };
  assert.equal(repository.loadExplanationContext(reference).state, "draft");
  assert.equal(repository.loadExplanationContext(reference).contentReview.state, "stale");
  loaded.rows = []; delete loaded.course.modules[0].lessons[0].microsequences[0].explanation;
  assert.equal(repository.loadExplanationContext(reference).state, "missing");
  assert.equal(repository.loadExplanationContext(reference).contentReview.state, "unregistered");
  loaded.pendingReviewMicrosequenceIds = ["micro-a"];
  assert.equal(repository.loadExplanationContext(reference).state, "draft");
  await repository.close();
});

test("citações do apoio sobrevivem offline e serviço indisponível sem trocar tipo, alvo ou revisão", async () => {
  const { repository, reference, navigator, calls, setFailure, local } = await explanationRepositoryFixture();
  const remote = await repository.loadExplanationCitations(reference);
  navigator.onLine = false;
  assert.deepEqual(await repository.loadExplanationCitations(reference), remote);
  assert.equal(calls.length, 1);
  assert.deepEqual(repository.loadExplanationCitationStatus(reference), {
    courseRevision: 1, source: "cache", offline: true, serviceUnavailable: false
  });
  await assert.rejects(repository.loadExplanationCitations({ courseId: COURSE_A, microsequenceId: "other" }),
    error => error.code === "explanation_citations_not_saved");
  navigator.onLine = true; setFailure(Object.assign(new Error("Serviço indisponível"), { status: 503 }));
  assert.deepEqual(await repository.loadExplanationCitations(reference), remote);
  assert.equal(repository.loadExplanationCitationStatus(reference).serviceUnavailable, true);
  assert.equal(repository.loadExplanationCitationStatus(reference).offline, false);
  repository.loadedCourseById.get(COURSE_A).revision = 2;
  navigator.onLine = false;
  await assert.rejects(repository.loadExplanationCitations(reference), error => error.code === "explanation_citations_not_saved");
  await assert.rejects(repository.loadExplanationCitations({ courseId: COURSE_A, microsequenceId: "micro-a", courseRevision: 1 }),
    error => error.code === "course_revision_changed");
  assert.equal((await local.getCache(`course.v1.explanation-citations:${COURSE_A}`)).courseRevision, 1);
  await repository.close();
});

test("manual e cópia retida usam citações já salvas; revogação e conflito não são ocultados pelo cache", async () => {
  const { repository, reference, calls, setFailure, local } = await explanationRepositoryFixture();
  await repository.loadExplanationCitations(reference);
  repository.setSynchronizationMode("manual");
  await repository.loadExplanationCitations(reference); assert.equal(calls.length, 1);
  repository.setSynchronizationMode("automatic");
  repository.loadedCourseById.get(COURSE_A).retainedForReview = true;
  await repository.loadExplanationCitations(reference); assert.equal(calls.length, 1);
  repository.loadedCourseById.get(COURSE_A).retainedForReview = false;
  setFailure(Object.assign(new Error("Mudou"), { status: 500, code: "40001" }));
  await assert.rejects(repository.loadExplanationCitations(reference), error => error.code === "course_revision_changed");
  setFailure(Object.assign(new Error("Revogado"), { status: 403 }));
  await assert.rejects(repository.loadExplanationCitations(reference), error => error.status === 403);
  assert.equal(await local.getCache(`course.v1.explanation-citations:${COURSE_A}`), null);
  assert.equal(repository.loadExplanationContext(reference), null);
  await repository.close();
});

test("resposta tardia de citações não substitui cache de outra revisão", async () => {
  const { repository, reference, api, local } = await explanationRepositoryFixture();
  const original = api.getExplanationCitations;
  api.getExplanationCitations = async (...args) => {
    const response = await original(...args);
    repository.loadedCourseById.get(COURSE_A).revision = 2;
    return response;
  };
  await assert.rejects(repository.loadExplanationCitations(reference), error => error.code === "course_revision_changed");
  assert.equal(await local.getCache(`course.v1.explanation-citations:${COURSE_A}`), null);
  await repository.close();
});

test("citações salvas sobrevivem nova instância e rejeitam cache de outro alvo", async () => {
  const { repository, reference, bridge, api, local, navigator, calls } = await explanationRepositoryFixture();
  const saved = await repository.loadExplanationCitations(reference);
  await repository.close(); navigator.onLine = false;
  const reopened = new CourseStudyRepository({ bridge, api, cache: local, visitor: true, windowValue: { navigator } });
  await reopened.initialize(); await reopened.loadCourse(COURSE_A);
  assert.deepEqual(await reopened.loadExplanationCitations(reference), saved);
  assert.equal(calls.length, 1);
  const key = `course.v1.explanation-citations:${COURSE_A}`;
  const cached = await local.getCache(key); cached.items["micro-a"].targetId = "other-micro";
  await local.putCache(key, cached);
  await assert.rejects(reopened.loadExplanationCitations(reference), /não correspondem/u);
  await reopened.close();
});

test("áudio e PDF externos não ganham autorização offline ao abrir a Explicação", async () => {
  const { repository, reference, navigator, bridge } = await explanationRepositoryFixture();
  navigator.onLine = false; let requests = 0;
  bridge.getCourseMediaDownload = async () => { requests++; throw new Error("Não deve buscar"); };
  bridge.getCourseSourceAttachmentDownload = async () => { requests++; throw new Error("Não deve buscar"); };
  await assert.rejects(repository.downloadExplanationMedia(reference, { contentHash: "a".repeat(64), byteSize: 50, mediaType: "audio/wav" }),
    error => error.code === "study_media_unavailable_offline");
  await assert.rejects(repository.getStudyCitationAttachmentDownload(reference, { courseRevision: 1 }),
    error => error.code === "study_attachment_unavailable_offline");
  await assert.rejects(repository.getStudyInstructionalAttachmentDownload(reference, {}),
    error => error.code === "study_attachment_unavailable_offline");
  navigator.onLine = true;
  await assert.rejects(repository.getStudyInstructionalAttachmentDownload({ courseId: COURSE_A, courseRevision: 2 }, {}),
    error => error.code === "course_revision_changed");
  assert.equal(requests, 0); assert.equal(repository.loadExplanationContext(reference).explanation.title, "Processo e transporte");
  await repository.close();
});

test("áudio do apoio usa sua microssequência e revisão, valida bytes e recusa alvo ou contexto trocado", async () => {
  const { repository, reference, bridge, api, local } = await explanationRepositoryFixture();
  const bytes = wrapGeminiPcmAsWav(new Uint8Array(96));
  const media = { contentHash: createHash("sha256").update(bytes).digest("hex"), byteSize: bytes.length, mediaType: "audio/wav" };
  const requests = []; let wrongTarget = false; let downloads = 0;
  api.http = { projectUrl: "https://example.test", fetchImpl: async () => { downloads++; return new Response(bytes); } };
  bridge.getCourseMediaDownload = async values => {
    requests.push(values);
    return { contract: "aralearn.course-media-download.v1", courseId: COURSE_A, courseRevision: 1,
      targetKind: "microsequence_explanation", targetId: wrongTarget ? "another-micro" : "micro-a", media,
      signedUrl: `https://example.test/storage/v1/object/sign/course-media/${COURSE_A}/${media.contentHash}.wav?token=synthetic`,
      expiresAt: new Date(Date.now() + 300000).toISOString() };
  };
  const downloaded = await repository.downloadExplanationMedia(reference, media);
  assert.deepEqual(new Uint8Array(await downloaded.blob.arrayBuffer()), bytes);
  assert.deepEqual(requests, [{ courseId: COURSE_A, expectedRevision: 1,
    targetKind: "microsequence_explanation", targetId: "micro-a", contentHash: media.contentHash }]);
  assert.equal(await local.getCache(`course.v1.explanation-citations:${COURSE_A}`), null);
  wrongTarget = true;
  await assert.rejects(repository.downloadExplanationMedia(reference, media), /não corresponde/u);
  assert.equal(downloads, 1);
  const context = repository.loadExplanationContext(reference);
  repository.loadedCourseById.get(COURSE_A).revision = 2;
  assert.throws(() => repository.downloadExplanationMedia(context, media), error => error.code === "course_revision_changed");
  await repository.close();
});

test("Estudo informa cópia anterior e lê citações do apoio pela revisão íntegra conservada", async () => {
  const document = course(COURSE_A, "a");
  const calls = [];
  const descriptor = { courseId: COURSE_A, title: "Curso", revision: 2, ownership: "public", canEdit: false };
  const bridge = {
    async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
    async loadCourse() { return { course: { ...descriptor, revision: 1 }, revision: 1,
      document: { courses: [document] }, rows: [], retainedForReview: true, availableRevision: 2,
      pendingReviewMicrosequenceIds: ["micro-a"], stale: true, readOnly: true }; }
  };
  const api = {
    async getExplanationCitations(courseId, targetId, options) {
      calls.push({ courseId, targetId, options });
      return { contract: "aralearn.course-study-citations.v2", bibliographyStyle: "abnt-2025",
        courseId, courseRevision: 1, targetKind: "microsequence_explanation", targetId, citations: [] };
    }
  };
  const repository = new CourseStudyRepository({ bridge, api, cache: cache(), visitor: true, windowValue: null });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  const before = repository.loadProject();
  const status = repository.loadRuntimeStatus(COURSE_A);
  assert.equal(status.retainedForReview, true);
  assert.equal(status.courseRevision, 1);
  assert.equal(status.availableRevision, 2);
  assert.equal(status.offline, false);
  await repository.loadExplanationCitations([COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"]);
  assert.deepEqual(calls, [{ courseId: COURSE_A, targetId: "micro-a", options: { expectedRevision: 1 } }]);
  assert.deepEqual(repository.loadProject(), before);
  await repository.close();
});

async function savedCourseRepositoryFixture() {
  const descriptors = [COURSE_A, COURSE_B].map((courseId) => ({
    courseId, revision: 1, title: "Curso local", ownership: "owned", canEdit: true
  }));
  const result = (index, revision = 1) => ({
    courseId: descriptors[index].courseId, revision,
    course: { ...descriptors[index], revision },
    document: { contract: "aralearn.course.v1", courses: [course(descriptors[index].courseId, index ? "b" : "a")] },
    rows: [], cacheOnly: true
  });
  let saved = result(0, 2);
  const calls = [];
  const forbidden = () => { throw new Error("A reconciliação não consulta a rede."); };
  const bridge = {
    async listCachedCourses() { return { items: descriptors.map((value) => ({ ...value })), hasMore: false }; },
    listAccessibleCourses: forbidden, loadCourse: forbidden,
    async loadCachedCourse(courseId) { calls.push({ cache: courseId }); return typeof saved === "function" ? saved() : structuredClone(saved); },
    async hasOfflineCourse() { return true; }
  };
  const repository = new CourseStudyRepository({ bridge, cache: cache(), synchronizationMode: "manual",
    windowValue: null, BroadcastChannelValue: null, api: {
      loadPersonalState: forbidden, mutatePersonalState: forbidden,
      async getStudyUnitCitations(courseId, studyUnitId, options) {
        calls.push({ courseId, studyUnitId, options });
        return { contract: "aralearn.course-study-citations.v2", bibliographyStyle: "abnt-2025",
          courseId, courseRevision: options.expectedRevision, studyUnitId, citations: [] };
      }
    } });
  await repository.initialize();
  for (let index = 0; index < 2; index += 1) await repository.loadCourse(descriptors[index].courseId, { initialResult: result(index) });
  return { repository, calls, result, setSaved(value) { saved = value; } };
}

test("a abertura atualiza a lista antes de salvar quando o documento autorizado é mais novo", async () => {
  const fixture = await savedCourseRepositoryFixture();
  const { repository } = fixture;
  try {
    const current = { ...fixture.result(0, 3), cacheOnly: false };
    await repository.loadCourse(COURSE_A, { initialResult: current, explicit: true });
    assert.equal(repository.loadCourseSummaries()[0].revision, 3);
    assert.equal(repository.loadCourseSummaries()[0].canEdit, true);
    fixture.setSaved(fixture.result(0, 4));
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 4), true);
    assert.equal(repository.loadCourseSummaries()[0].revision, 4);
    for (const condition of [{ stale: true }, { offline: true }, { readOnly: true },
      { retainedForReview: true }, { cacheOnly: true }]) {
      await repository.loadCourse(COURSE_A, {
        initialResult: { ...fixture.result(0, 5), cacheOnly: false, ...condition }, explicit: true
      });
      assert.equal(repository.loadCourseSummaries()[0].revision, 4);
      assert.equal(repository.loadCourseSummaries()[0].canEdit, false);
      assert.equal(await repository.reconcileSavedCourse(COURSE_A, 5), false);
    }
    const denied = { ...fixture.result(0, 5), cacheOnly: false };
    denied.course.canEdit = false;
    await repository.loadCourse(COURSE_A, { initialResult: denied, explicit: true });
    assert.equal(repository.loadCourseSummaries()[0].canEdit, false);
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 5), false);
  } finally {
    await repository.close();
  }
});

test("reconcilia gravação confirmada pelo cache no modo manual e usa a nova revisão nas citações", async () => {
  const fixture = await savedCourseRepositoryFixture();
  const { repository, calls } = fixture;
  try {
    const reference = [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"];
    await repository.setStudyUnitReviewMark(reference, true);
    const personal = repository.personalByCourseId.get(COURSE_A);
    const other = repository.loadedCourseById.get(COURSE_B);
    const saved = fixture.result(0, 2);
    saved.document.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0].content[0].data.text = "Texto salvo pela pessoa.";
    saved.rows = [{ entityType: "study_unit", entityId: "unit-a", version: 2, parentId: "micro-a" }];
    fixture.setSaved(saved);
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 2), true);
    assert.deepEqual(repository.loadedCourseById.get(COURSE_A).course, saved.document.courses[0]);
    assert.deepEqual(repository.loadedCourseById.get(COURSE_A).rows, saved.rows);
    assert.equal(repository.loadCourseSummaries()[0].revision, 2);
    assert.equal(repository.loadedCourseById.get(COURSE_B), other);
    assert.equal(repository.personalByCourseId.get(COURSE_A), personal);
    assert.equal(repository.isStudyUnitMarkedForReview(reference), true);
    assert.equal(repository.synchronizationMode, "manual");
    await repository.loadStudyUnitCitations(reference);
    assert.deepEqual(calls, [{ cache: COURSE_A }, { courseId: COURSE_A, studyUnitId: "unit-a", options: { expectedRevision: 2 } }]);
    // A replay of the same saved revision also adopts only the verified composition.
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 2), true);
  } finally { await repository.close(); }
});

test("recusa reconciliação sem cache correspondente, com metadados inválidos ou sem acesso editável", async () => {
  const fixture = await savedCourseRepositoryFixture();
  const { repository } = fixture;
  try {
    const before = repository.loadProject();
    const loaded = repository.loadedCourseById.get(COURSE_A);
    const badResults = [null, fixture.result(0, 3), fixture.result(1, 2)];
    for (const patch of [
      { courseId: COURSE_B }, { revision: "2" }, { course: { ...fixture.result(0, 2).course, revision: 1 } },
      { course: { ...fixture.result(0, 2).course, ownership: "public" } },
      { course: { ...fixture.result(0, 2).course, canEdit: false } },
      { document: { contract: "wrong", courses: [course(COURSE_A, "a")] } },
      { document: { contract: "aralearn.course.v1", courses: [course(COURSE_B, "b")] } },
      { document: { contract: "aralearn.course.v1", courses: [course(COURSE_A, "a"), course(COURSE_B, "b")] } },
      { rows: null }, { stale: true }, { readOnly: true }, { retainedForReview: true }
    ]) badResults.push({ ...fixture.result(0, 2), ...patch });
    for (const value of badResults) {
      fixture.setSaved(value);
      assert.equal(await repository.reconcileSavedCourse(COURSE_A, 2), false);
      assert.equal(repository.loadedCourseById.get(COURSE_A), loaded);
      assert.deepEqual(repository.loadProject(), before);
      assert.equal(repository.loadCourseSummaries()[0].revision, 1);
    }
    fixture.setSaved(fixture.result(0, 2));
    repository.courseList[0].canEdit = false;
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 2), false);
    repository.courseList[0].canEdit = true;
    repository.visitor = true;
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 2), false);
    repository.visitor = false;
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, "2"), false);
  } finally { await repository.close(); }
});

test("recibo atrasado não rebaixa revisão carregada ou anunciada durante a leitura local", async () => {
  const fixture = await savedCourseRepositoryFixture();
  const { repository, calls } = fixture;
  try {
    fixture.setSaved(fixture.result(0, 3));
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 3), true);
    const newer = repository.loadedCourseById.get(COURSE_A);
    fixture.setSaved(fixture.result(0, 2));
    const beforeCalls = calls.length;
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 2), false);
    assert.equal(calls.length, beforeCalls);
    assert.equal(repository.loadedCourseById.get(COURSE_A), newer);
    fixture.setSaved(() => {
      repository.courseList[0].revision = 5;
      return fixture.result(0, 4);
    });
    assert.equal(await repository.reconcileSavedCourse(COURSE_A, 4), false);
    assert.equal(repository.loadedCourseById.get(COURSE_A), newer);
    assert.equal(repository.courseList[0].revision, 5);
  } finally { await repository.close(); }
});

test("manual usa lista e conteúdo em cache, mantém versão aberta e verifica revogação separadamente", async () => {
  let reads = 0;
  let revision = 1;
  let revoked = false;
  const descriptor = () => ({ courseId: COURSE_A, title: `Curso ${revision}`, revision, ownership: "public", canEdit: false });
  const result = () => ({ course: descriptor(), revision, document: { courses: [{ ...course(COURSE_A, "a"), title: `Curso ${revision}` }] }, rows: [] });
  const bridge = {
    async listAccessibleCourses() { reads += 1; return { items: [descriptor()], hasMore: false }; },
    async listCachedCourses() { return { items: [descriptor()], hasMore: false }; },
    async loadCachedCourse() { return result(); },
    async loadCourse() { reads += 1; return result(); },
    async checkCourseAccess() { if (revoked) throw Object.assign(new Error("Revogado"), { status: 403 }); return descriptor(); },
    async clearCourse() {}
  };
  const local = cache();
  const forbidden = () => { throw new Error("Tráfego pessoal de fundo"); };
  const repository = new CourseStudyRepository({ bridge, cache: local, api: { loadPersonalState: forbidden, mutatePersonalState: forbidden }, synchronizationMode: "manual", windowValue: null });
  await repository.initialize();
  await repository.loadCourse(COURSE_A, { initialResult: result() });
  revision = 2;
  await repository.refreshCourses();
  await repository.refreshPersonalState();
  await repository.flush();
  await repository.checkAccess();
  assert.equal(reads, 0);
  assert.equal(repository.loadProject().courses[0].title, "Curso 1");
  const otherTab = new CoursePersonalStateRepository({ courseId: COURSE_A, course: course(COURSE_A, "a"),
    api: { loadPersonalState: forbidden, mutatePersonalState: forbidden }, cache: local, synchronizationMode: "manual" });
  await otherTab.initialize();
  await otherTab.setStudyUnitReviewMark([COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"], true);
  await repository.loadCourseById(COURSE_A);
  assert.equal(repository.isStudyUnitMarkedForReview([COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"]), true);
  assert.equal(reads, 0);
  await repository.refreshCourses({ explicit: true });
  await repository.loadCourse(COURSE_A, { explicit: true });
  assert.equal(repository.loadProject().courses[0].title, "Curso 2");
  revoked = true;
  const checked = await repository.checkAccess();
  assert.deepEqual(checked.revokedCourseIds, [COURSE_A]);
  assert.equal(checked.changed, true);
  assert.equal(checked.project.courses.length, 0);
});

test("reentrada no Estudo revalida a revisão do Curso aberto quando a atualização comum foi adiada", async () => {
  const previous = course(COURSE_A, "a");
  previous.modules[0].lessons[0].microsequences.push({
    id: "micro-a-next", title: "Qual é o próximo passo?", goal: "Explicar o próximo passo.",
    role: "explain", dependsOn: [], covers: [], checks: [], errors: [], studyUnits: []
  });
  const current = structuredClone(previous);
  const baseUnit = previous.modules[0].lessons[0].microsequences[0].studyUnits[0];
  const nextUnit = { ...structuredClone(baseUnit), id: "unit-a-next-1", title: "Primeiro passo" };
  nextUnit.content = nextUnit.content.map((item) => ({ ...item, id: `${item.id}-next` }));
  current.modules[0].lessons[0].microsequences[1].studyUnits.push(nextUnit);

  let revision = 1;
  const documents = { 1: previous, 2: current };
  const reads = { list: 0, content: 0, access: 0 };
  const studyUnitCount = () => documents[revision].modules[0].lessons[0].microsequences
    .reduce((total, microsequence) => total + microsequence.studyUnits.length, 0);
  const descriptor = () => ({
    courseId: COURSE_A, title: "Curso a", revision, ownership: "owned", canEdit: true,
    canObserve: true, visibility: "private", publicFileAccess: "restricted",
    moduleCount: 1, lessonCount: 1, microsequenceCount: 2,
    studyUnitCount: studyUnitCount(), completedStudyUnitCount: 0
  });
  const bridge = {
    async listAccessibleCourses() { reads.list += 1; return { items: [descriptor()], hasMore: false }; },
    async listCachedCourses() { return { items: [descriptor()], hasMore: false }; },
    async loadCourse() {
      reads.content += 1;
      return { course: descriptor(), revision, document: { courses: [documents[revision]] }, rows: [] };
    },
    async checkCourseAccess(courseId) {
      reads.access += 1;
      return { contract: "aralearn.course.v1", courseId, revision };
    },
    async clearCourse() {}
  };
  const api = {
    async loadPersonalState() {
      return { contract: "aralearn.course-personal-state.v2", courseId: COURSE_A, revision: 1,
        updatedAt: "2026-09-27T10:00:00.000Z",
        state: { version: 2, progress: { version: 3, lessons: {} }, reviewMarks: {} } };
    },
    async mutatePersonalState() { throw new Error("Esta prova não grava estado pessoal"); }
  };
  const navigatorValue = { onLine: true };
  const repository = new CourseStudyRepository({ bridge, api, cache: cache(),
    synchronizationMode: "automatic", windowValue: { navigator: navigatorValue } });
  const microsequenceUnits = (project, microsequenceId) => project.courses[0].modules[0].lessons[0]
    .microsequences.find((microsequence) => microsequence.id === microsequenceId).studyUnits.length;
  try {
    await repository.initialize();
    await repository.loadCourseById(COURSE_A);
    assert.equal(microsequenceUnits(repository.loadProject(), "micro-a-next"), 0);
    const preservedReference = [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"];
    await repository.setStudyUnitCompleted(preservedReference, true, { synchronize: false });
    assert.equal(repository.isStudyUnitCompleted(preservedReference), true);
    assert.equal(repository.loadRuntimeStatus(COURSE_A).pending, true);

    // Alteração externa de revisão; a atualização comum foi adiada antes da reentrada.
    revision = 2;
    await repository.loadCourseById(COURSE_A);

    const project = repository.loadProject();
    assert.equal(repository.courseList[0].revision, 2);
    assert.equal(repository.loadedCourseById.get(COURSE_A).revision, 2);
    assert.equal(microsequenceUnits(project, "micro-a-next"), 1,
      "A reentrada precisa usar as unidades da revisão atual");
    assert.equal(repository.isStudyUnitCompleted(preservedReference), true,
      "A atualização do conteúdo não pode perder progresso local pendente");
    assert.equal(repository.loadRuntimeStatus(COURSE_A).pending, true,
      "A atualização do conteúdo não pode limpar estado sujo local");
    assert.equal(repository.loadCourseSummaries()[0].studyUnitCount, 2,
      "A lista também precisa refletir as unidades atuais");
    assert.equal(repository.loadRuntimeStatus(COURSE_A).stale, false);
    assert.equal(reads.access, 1, "A revisão é verificada na reentrada, sem custo extra na primeira abertura");
    assert.equal(reads.list, 2);
    assert.equal(reads.content, 2);

    // Sem conexão, a reentrada reutiliza a cópia carregada sem consultar a nuvem.
    navigatorValue.onLine = false;
    revision = 3;
    await repository.loadCourseById(COURSE_A);
    assert.equal(reads.access, 1);
    assert.equal(repository.loadedCourseById.get(COURSE_A).revision, 2);
    assert.equal(microsequenceUnits(repository.loadProject(), "micro-a-next"), 1);
  } finally { await repository.close({ flush: false }); }
});

test("reentrada automática purga Curso cuja autorização foi revogada", async () => {
  let revoked = false;
  let cleared = 0;
  const descriptor = { courseId: COURSE_A, title: "Curso", revision: 1,
    ownership: "owned", canEdit: true };
  const bridge = {
    async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
    async loadCourse() { return { course: descriptor, revision: 1,
      document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
    async checkCourseAccess() {
      if (revoked) throw Object.assign(new Error("Acesso revogado"), { status: 403 });
      return descriptor;
    },
    async clearCourse() { cleared += 1; }
  };
  const api = {
    async loadPersonalState() { return { contract: "aralearn.course-personal-state.v2",
      courseId: COURSE_A, revision: 1, updatedAt: "2026-09-27T10:00:00.000Z",
      state: { version: 2, progress: { version: 3, lessons: {} }, reviewMarks: {} } }; },
    async mutatePersonalState() { throw new Error("não usado"); }
  };
  const repository = new CourseStudyRepository({ bridge, api, cache: cache(),
    synchronizationMode: "automatic", windowValue: { navigator: { onLine: true } } });
  try {
    await repository.initialize();
    await repository.loadCourseById(COURSE_A);
    revoked = true;
    await assert.rejects(() => repository.loadCourseById(COURSE_A), /Acesso revogado/u);
    assert.deepEqual(repository.loadProject().courses, []);
    assert.equal(cleared, 1);
  } finally { await repository.close({ flush: false }); }
});

test("acesso confirmado após reconexão retira offline em Manual sem sincronizar conteúdo ou pendências", async (context) => {
  for (const offlineSource of ["lista", "curso"]) {
    await context.test(offlineSource, async () => {
      const descriptor = { courseId: COURSE_A, title: "Curso aberto", revision: 1,
        ownership: "public", canEdit: false };
      let accessReads = 0;
      let accessFailure = Object.assign(new Error("Serviço indisponível"), { status: 503 });
      let contentReads = 0;
      let personalRequests = 0;
      const local = cache();
      const forbidden = () => { personalRequests += 1; throw new Error("Manual não envia estado pessoal em segundo plano"); };
      const bridge = {
        async listCachedCourses() { return { items: [descriptor], hasMore: false }; },
        async listAccessibleCourses() {
          return { items: [descriptor], hasMore: false, offline: true, stale: true };
        },
        async loadCourse() { contentReads += 1; throw new Error("Acesso não substitui conteúdo em Manual"); },
        async checkCourseAccess() {
          accessReads += 1;
          if (accessFailure) throw accessFailure;
          return { ...descriptor, revision: 2 };
        }
      };
      const repository = new CourseStudyRepository({ bridge, cache: local,
        api: { loadPersonalState: forbidden, mutatePersonalState: forbidden },
        synchronizationMode: "manual", windowValue: null });
      await repository.initialize();
      await repository.loadCourse(COURSE_A, { initialResult: {
        course: descriptor, revision: 1,
        document: { courses: [course(COURSE_A, "a")] }, rows: [],
        offline: offlineSource === "curso", stale: offlineSource === "curso"
      } });
      if (offlineSource === "lista") await repository.refreshCourses({ explicit: true });
      await repository.setStudyUnitReviewMark([COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"], true);
      const beforeProject = repository.loadProject();
      const beforePersonal = await local.getCache(`${COURSE_PERSONAL_STATE_CACHE_CONTRACT}:${COURSE_A}`);
      const beforeStatus = repository.loadRuntimeStatus(COURSE_A);
      assert.equal(beforeStatus.offline, true);
      assert.equal(beforeStatus.pending, true);

      await repository.checkAccess();
      assert.deepEqual(repository.loadRuntimeStatus(COURSE_A), beforeStatus);
      accessFailure = null;

      const checked = await repository.checkAccess();

      assert.deepEqual(checked.revokedCourseIds, []);
      assert.equal(accessReads, 2);
      assert.equal(contentReads, 0);
      assert.equal(personalRequests, 0);
      assert.deepEqual(repository.loadProject(), beforeProject);
      assert.deepEqual(await local.getCache(`${COURSE_PERSONAL_STATE_CACHE_CONTRACT}:${COURSE_A}`), beforePersonal);
      assert.deepEqual(repository.loadRuntimeStatus(COURSE_A), { ...beforeStatus, offline: false });
    });
  }
});

test("incorporação explícita é aditiva, por conta e snapshot, sem alterar visitante ou posição da conta", async () => {
  const indexedDb = new IDBFactory();
  const visitorCache = await CourseLocalStore.open(indexedDb, { visitor: true });
  const accountCache = await CourseLocalStore.open(indexedDb, { userId: COURSE_B });
  const document = course(COURSE_A, "a");
  document.modules[0].lessons[0].microsequences[0].studyUnits.push({ ...structuredClone(document.modules[0].lessons[0].microsequences[0].studyUnits[0]), id: "unit-b" });
  const reference = (id) => [COURSE_A, "module-a", "lesson-a", "micro-a", id];
  const guest = new CoursePersonalStateRepository({ courseId: COURSE_A, cache: visitorCache, course: document, localOnly: true });
  await guest.initialize();
  await guest.setStudyUnitCompleted(reference("unit-b"));
  await guest.setStudyUnitReviewMark(reference("unit-b"), true);
  const originalVisitor = await visitorCache.readCachePrefix(COURSE_PERSONAL_STATE_CACHE_CONTRACT);
  let writes = 0;
  const api = {
    async loadPersonalState() { return { contract: "aralearn.course-personal-state.v2", courseId: COURSE_A, revision: 4,
      updatedAt: "2026-09-05T12:00:00.000Z", state: { version: 2, progress: { version: 3, lessons: {
        "lesson-a": { cursorStudyUnitId: "unit-a", completedStudyUnitIds: ["unit-a"] }
      } }, reviewMarks: {} } }; },
    async mutatePersonalState() { writes += 1; throw new Error("Manual não deve enviar ao incorporar"); }
  };
  const descriptor = { courseId: COURSE_A, title: "Curso acessível", revision: 1, ownership: "public", canEdit: false };
  const bridge = { async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
    async listCachedCourses() { return { items: [descriptor], hasMore: false }; },
    async checkCourseAccess() { return descriptor; }, async clearCourse() {},
    async loadCourse() { return { revision: 1, course: descriptor, document: { courses: [document] }, rows: [] }; }
  };
  const account = new CourseStudyRepository({ bridge, api, cache: accountCache, synchronizationMode: "manual", windowValue: null });
  await account.initialize();
  const preview = await account.previewVisitorState(visitorCache);
  assert.deepEqual(preview.courses, [{ courseId: COURSE_A, title: "Curso acessível", completedCount: 1, reviewCount: 1 }]);
  assert.equal(await accountCache.getCache(`${COURSE_PERSONAL_STATE_CACHE_CONTRACT}:${COURSE_A}`), null);
  await account.adoptVisitorState(visitorCache, { courseIds: [COURSE_A], expectedSnapshotId: preview.snapshotId });
  const key = `${COURSE_PERSONAL_STATE_CACHE_CONTRACT}:${COURSE_A}`;
  const adopted = await accountCache.getCache(key);
  assert.deepEqual(adopted.state.progress.lessons["lesson-a"], { cursorStudyUnitId: "unit-a", completedStudyUnitIds: ["unit-a", "unit-b"] });
  assert.ok(adopted.state.reviewMarks["unit-b"]);
  assert.ok(adopted.pending);
  assert.equal(account.loadRuntimeStatus().pending, true);
  await account.adoptVisitorState(visitorCache, { courseIds: [COURSE_A], expectedSnapshotId: preview.snapshotId });
  assert.deepEqual(await accountCache.getCache(key), adopted);
  assert.deepEqual(await visitorCache.readCachePrefix(COURSE_PERSONAL_STATE_CACHE_CONTRACT), originalVisitor);
  assert.equal(writes, 0);
  await guest.setStudyUnitReviewMark(reference("unit-a"), true);
  await assert.rejects(account.adoptVisitorState(visitorCache, { courseIds: [COURSE_A], expectedSnapshotId: preview.snapshotId }), /visitante mudou/u);
  await account.close();
  accountCache.close();
  visitorCache.close();
});

test("visitante estuda curso público, persiste Rever e não usa endpoints pessoais", async () => {
  const local = cache();
  const descriptor = { courseId: COURSE_A, title: "Curso público", revision: 1, ownership: "public", canEdit: false, canObserve: false };
  const bridge = {
    async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
    async loadCourse() { return { course: descriptor, revision: 1, document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
    async clearCourse() {}
  };
  const forbidden = () => { throw new Error("Endpoint pessoal não deve ser chamado"); };
  const api = {
    loadPersonalState: forbidden, mutatePersonalState: forbidden, listCourseReviewItems: forbidden,
    getMyCourseAnchoredAnnotations: forbidden, executeMyCourseAnchoredAnnotationCommand: forbidden
  };
  const repository = new CourseStudyRepository({ bridge, cache: local, api, visitor: true, windowValue: null });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  const reference = [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"];
  await repository.setStudyUnitCompleted(reference, true);
  await repository.setStudyUnitReviewMark(reference, true);
  assert.equal(repository.isStudyUnitCompleted(reference), true);
  assert.equal(repository.loadRuntimeStatus(COURSE_A).localOnly, true);
  assert.equal(repository.loadRuntimeStatus(COURSE_A).pending, false);
  assert.equal(repository.loadCourseSummaries()[0].canEdit, false);
  await assert.rejects(() => repository.createAnnotationForPath(reference, { rawText: "Observação" }), /Entre na sua conta/u);
  await repository.flush();
  const reopened = new CourseStudyRepository({ bridge, cache: local, api, visitor: true, windowValue: null });
  await reopened.initialize();
  assert.equal(reopened.loadReviewItems()[0].studyUnitId, "unit-a");
  await reopened.loadCourse(COURSE_A);
  assert.equal(reopened.isStudyUnitCompleted(reference), true);
  assert.equal(reopened.isStudyUnitMarkedForReview(reference), true);
});

test("endereço direto carrega curso acessível ausente da lista uma única vez", async () => {
  let reads = 0;
  const repository = new CourseStudyRepository({
    visitor: true, cache: cache(), api: {}, windowValue: null,
    bridge: {
      async listAccessibleCourses() { return { items: [], hasMore: false }; },
      async loadCourse(courseId) {
        reads += 1;
        return { course: { courseId, title: "Curso", revision: 1, ownership: "public" }, revision: 1,
          document: { courses: [course(courseId, "a")] }, rows: [] };
      }
    }
  });
  await repository.initialize();
  await repository.loadCourseById(COURSE_A);
  assert.equal(reads, 1);
  assert.equal(repository.loadProject().courses[0].modules[0].id, "module-a");
  assert.equal(repository.resolveCourseContractKey(COURSE_A), COURSE_A);
});

test("visitante baixa o PDF lógico pela ponte canônica e recusa resposta divergente", async () => {
  const calls = [];
  const descriptor = { courseId: COURSE_A, title: "Curso público", revision: 3, ownership: "public" };
  const attachment = { contentHash: "a".repeat(64), byteSize: 2_048, mediaType: "application/pdf" };
  let responseOverride = {};
  const bridge = new CourseStudyBridge({ controller: {
    async listCourses() { return { items: [descriptor], hasMore: false }; },
    async loadCourseDocument() { return { course: descriptor, document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
    async clearCourse() {},
    async hasVerifiedCourseDocument() { return true; },
    async getCourseSourceAttachmentDownload(request) {
      calls.push(request);
      return { contract: "aralearn.course-source-pdf-download.v2", courseId: COURSE_A,
        courseRevision: 3, sourceId: "source-a", sourceRevision: 2, attachment,
        signedUrl: `https://project.example/storage/v1/object/sign/course-source-pdfs/${COURSE_A}/${attachment.contentHash}.pdf?token=sealed`,
        expiresAt: "2026-09-05T12:01:00Z", ...responseOverride };
    }
  } });
  const repository = new CourseStudyRepository({ bridge, cache: cache(), api: {}, visitor: true, windowValue: null });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  const reference = { courseId: COURSE_A, studyUnitId: "unit-a" };
  const citation = { courseRevision: 3, sourceId: "source-a", sourceRevision: 2, attachment };
  const download = await repository.getStudyCitationAttachmentDownload(reference, citation);
  assert.deepEqual(download.attachment, attachment);
  assert.deepEqual(calls, [{ courseId: COURSE_A, expectedCourseRevision: 3,
    sourceId: "source-a", sourceRevision: 2, contentHash: attachment.contentHash }]);
  for (const overrides of [{ sourceId: "other-source" }, { sourceRevision: 4 },
    { courseId: COURSE_B }, { attachment: { ...attachment, byteSize: 2_049 } }, { signedUrl: "javascript:alert(1)" }]) {
    responseOverride = overrides;
    await assert.rejects(() => repository.getStudyCitationAttachmentDownload(reference, citation));
  }
  const previousCalls = calls.length;
  await assert.rejects(() => repository.getStudyCitationAttachmentDownload(reference, { ...citation, courseRevision: 2 }),
    (error) => error.code === "course_revision_changed");
  assert.equal(calls.length, previousCalls);
  assert.equal(repository.loadProject().courses[0].id, COURSE_A);
});

function course(courseId, suffix) {
  return {
    id: courseId,
    title: `Curso ${suffix}`,
    goal: "Aprender.",
    modules: [{
      id: `module-${suffix}`,
      title: "Módulo",
      guide: { goal: "Guiar.", include: [], exclude: [], notation: [], avoid: [] },
      lessons: [{
        id: `lesson-${suffix}`,
        title: "Lição",
        guide: { goal: "Ensinar.", include: [], exclude: [], notation: [], avoid: [] },
        topics: [],
        microsequences: [{
          id: `micro-${suffix}`,
          title: "Microssequência",
          goal: "Explicar.",
          role: "explain",
          dependsOn: [], covers: [], checks: [], errors: [],
          studyUnits: [{
            id: `unit-${suffix}`,
            position: 1,
            title: "Unidade",
            role: "theory",
            content: [{
              id: `paragraph-${suffix}`,
              package: "aralearn.resource.paragraph",
              version: "1.0.0",
              data: { text: "Conteúdo." }
            }],
            response: null,
            feedback: [], topics: []
          }]
        }]
      }]
    }]
  };
}

function addSecondModule(courseValue, suffix) {
  courseValue.modules.push({
    id: `module-${suffix}`,
    title: "Outro Módulo",
    guide: { goal: "Separar.", include: [], exclude: [], notation: [], avoid: [] },
    lessons: [{
      id: `lesson-${suffix}`,
      title: "Outra Lição",
      guide: { goal: "Preservar.", include: [], exclude: [], notation: [], avoid: [] },
      topics: [],
      microsequences: [{
        id: `micro-${suffix}`,
        title: "Outra Microssequência",
        goal: "Verificar.",
        role: "explain",
        dependsOn: [], covers: [], checks: [], errors: [],
        studyUnits: [{
          id: `unit-${suffix}-first`,
          position: 1,
          title: "Primeira Unidade",
          role: "theory",
          content: [{
            id: `paragraph-${suffix}-first`,
            package: "aralearn.resource.paragraph",
            version: "1.0.0",
            data: { text: "Conteúdo anterior." }
          }],
          response: null,
          feedback: [], topics: []
        }, {
          id: `unit-${suffix}`,
          position: 2,
          title: "Unidade posterior",
          role: "theory",
          content: [{
            id: `paragraph-${suffix}`,
            package: "aralearn.resource.paragraph",
            version: "1.0.0",
            data: { text: "Outro conteúdo." }
          }],
          response: null,
          feedback: [], topics: []
        }]
      }]
    }]
  });
}

function cache() {
  const values = new Map();
  return {
    async getCache(key) { return structuredClone(values.get(key) ?? null); },
    async putCache(key, value) {
      if (value == null) values.delete(key);
      else values.set(key, structuredClone(value));
    },
    async updateCache(key, updater) {
      const next = updater(structuredClone(values.get(key) ?? null));
      if (next == null) values.delete(key);
      else values.set(key, structuredClone(next));
      return structuredClone(next);
    },
    async updateCaches(keys, updater) {
      const current = Object.fromEntries(keys.map((key) => [
        key,
        structuredClone(values.get(key) ?? null)
      ]));
      const next = updater(current);
      for (const key of keys) {
        if (next[key] == null) values.delete(key);
        else values.set(key, structuredClone(next[key]));
      }
      return structuredClone(next);
    },
    async deleteCachePrefix(prefix) {
      for (const key of values.keys()) if (key.startsWith(prefix)) values.delete(key);
    }
  };
}

test("compõe a tela de Estudo de Cursos e isola estado pessoal por courseId", async () => {
  const courseA = course(COURSE_A, "a");
  addSecondModule(courseA, "c");
  courseA.modules[0].lessons[0].microsequences.push({
    id: "micro-a-later",
    title: "Microssequência posterior",
    goal: "Preservar escopo.",
    role: "explain",
    dependsOn: [], covers: [], checks: [], errors: [],
    studyUnits: [{
      id: "unit-a-later",
      position: 2,
      title: "Unidade posterior",
      role: "theory",
      content: [{
        id: "paragraph-a-later",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: "Conteúdo posterior." }
      }],
      response: null,
      feedback: [], topics: []
    }]
  });
  const documents = new Map([
    [COURSE_A, courseA],
    [COURSE_B, course(COURSE_B, "b")]
  ]);
  const remoteStates = new Map();
  const clearedCourses = [];
  const loadedCourses = [];
  const bridge = {
    async listAccessibleCourses() {
      return {
        items: [...documents].map(([courseId, value]) => ({
          courseId, title: value.title, goal: value.goal, revision: 1,
          moduleCount: 1, lessonCount: 1, studyUnitCount: 1,
          completedStudyUnitCount: 0
        })),
        hasMore: false,
        nextCursor: null
      };
    },
    async loadCourse(courseId) {
      loadedCourses.push(courseId);
      return {
        document: { contract: "aralearn.course.v1", courses: [documents.get(courseId)] }
      };
    },
    async clearCourse(courseId) {
      clearedCourses.push(courseId);
    }
  };
  const api = {
    async listCourseReviewItems() {
      return { items: [], hasMore: false, nextCursor: null };
    },
    async loadPersonalState(courseId) { return remoteStates.get(courseId) || null; },
    async mutatePersonalState({ courseId, expectedRevision, operations }) {
      const current = remoteStates.get(courseId) || {
        contract: "aralearn.course-personal-state.v2",
        courseId,
        revision: 0,
        state: {
          version: 2,
          progress: { version: 3, lessons: {} },
          reviewMarks: {}
        }
      };
      assert.equal(current.revision, expectedRevision);
      for (const operation of operations) {
        const target = operation.collection === "progress.lessons"
          ? current.state.progress.lessons : current.state[operation.collection];
        if (operation.kind === "delete") delete target[operation.path];
        else target[operation.path] = structuredClone(operation.value);
      }
      current.revision += 1;
      current.updatedAt = "2026-08-17T12:00:00.000Z";
      remoteStates.set(courseId, current);
      return {
        courseId,
        revision: current.revision,
        updatedAt: current.updatedAt,
        idempotent: false
      };
    }
  };
  const repository = new CourseStudyRepository({
    bridge,
    api,
    cache: cache(),
    clock: () => "2026-08-17T12:00:00.000Z"
  });
  await repository.initialize();

  assert.deepEqual(repository.loadProject().courses.map(({ id }) => id), [COURSE_A, COURSE_B]);
  assert.deepEqual(loadedCourses, []);
  assert.deepEqual(repository.loadProject().courses[0].modules, []);
  assert.equal(repository.loadCourseSummaries()[0].studyUnitCount, 1);
  assert.equal(repository.resolveCourseContractKey(COURSE_A), COURSE_A);
  const reference = {
    courseId: COURSE_B,
    moduleId: "module-b",
    lessonId: "lesson-b",
    microsequenceId: "micro-b",
    studyUnitId: "unit-b"
  };
  await repository.loadCourse(COURSE_B);
  await repository.setStudyUnitCompleted(reference, true);
  assert.equal(repository.isStudyUnitCompleted(reference), true);
  const referenceA = {
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a",
    studyUnitId: "unit-a"
  };
  await repository.loadCourse(COURSE_A);
  await repository.setStudyUnitCompleted(referenceA, true);
  await repository.clearCourseProgress(COURSE_B);
  assert.equal(repository.isStudyUnitCompleted(reference), false);
  assert.equal(repository.isStudyUnitCompleted(referenceA), true);
  const referenceC = {
    courseId: COURSE_A,
    moduleId: "module-c",
    lessonId: "lesson-c",
    microsequenceId: "micro-c",
    studyUnitId: "unit-c"
  };
  await repository.setStudyUnitCompleted(referenceC, true);
  const referenceLater = {
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a-later",
    studyUnitId: "unit-a-later"
  };
  await repository.setStudyUnitCompleted(referenceLater, true);
  await repository.clearProgressScope({
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a",
    studyUnitId: "unit-a"
  });
  assert.equal(repository.isStudyUnitCompleted(referenceA), false);
  assert.equal(repository.isStudyUnitCompleted(referenceLater), false);
  assert.equal(repository.isStudyUnitCompleted(referenceC), true);
  await repository.setStudyUnitCompleted(referenceA, true);
  await repository.setStudyUnitCompleted(referenceLater, true);
  await repository.clearProgressScope({
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a"
  });
  assert.equal(repository.isStudyUnitCompleted(referenceA), false);
  assert.equal(repository.isStudyUnitCompleted(referenceLater), true);
  assert.equal(repository.isStudyUnitCompleted(referenceC), true);
  assert.equal(repository.loadCourseSummaries()[0].completedStudyUnitCount, 2);
  assert.equal(remoteStates.has(COURSE_A), true);
  assert.equal(remoteStates.has(COURSE_B), true);
  assert.deepEqual(loadedCourses, [COURSE_B, COURSE_A]);

  documents.delete(COURSE_B);
  await repository.refreshCourses();
  assert.deepEqual(repository.loadProject().courses.map(({ id }) => id), [COURSE_A]);
  assert.deepEqual(clearedCourses, [COURSE_B]);
  assert.equal(remoteStates.has(COURSE_B), true);
});

test("mantém a composição carregada até a revisão anunciada ser validada", async () => {
  const previousCourse = course(COURSE_A, "a");
  const currentCourse = structuredClone(previousCourse);
  currentCourse.title = "Curso atualizado";
  let announcedRevision = 3;
  let currentCompositionIsValid = false;
  const loadOptions = [];
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: announcedRevision === 3 ? previousCourse.title : currentCourse.title,
            goal: previousCourse.goal,
            revision: announcedRevision,
            moduleCount: 1,
            lessonCount: 1,
            microsequenceCount: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse(_courseId, options) {
        loadOptions.push(structuredClone(options));
        if (announcedRevision === 4 && currentCompositionIsValid) {
          return {
            revision: 4,
            document: { contract: "aralearn.course.v1", courses: [currentCourse] }
          };
        }
        return {
          revision: 3,
          document: { contract: "aralearn.course.v1", courses: [previousCourse] },
          stale: announcedRevision !== 3,
          readOnly: announcedRevision !== 3
        };
      },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: cache()
  });

  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  announcedRevision = 4;
  await repository.refreshCourses();

  assert.equal(repository.loadProject().courses[0].title, previousCourse.title);
  assert.deepEqual(repository.loadRuntimeStatus(COURSE_A), {
    offline: false,
    stale: true,
    readOnly: true,
    pending: false,
    synchronizationMode: "automatic", synchronizing: false, syncError: null, conflict: null
  });

  const preserved = await repository.loadCourse(COURSE_A);
  assert.equal(preserved.title, previousCourse.title);
  assert.deepEqual(loadOptions.at(-1), { verifiedRevision: 4 });
  assert.equal(repository.loadProject().courses[0].title, previousCourse.title);

  currentCompositionIsValid = true;
  const promoted = await repository.loadCourse(COURSE_A);
  assert.equal(promoted.title, currentCourse.title);
  assert.deepEqual(repository.loadRuntimeStatus(COURSE_A), {
    offline: false,
    stale: false,
    readOnly: false,
    pending: false,
    synchronizationMode: "automatic", synchronizing: false, syncError: null, conflict: null
  });
});

test("expõe o contexto canônico da Unidade carregada para gravação autoral", async () => {
  const courseValue = course(COURSE_A, "a");
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: courseValue.title,
            goal: courseValue.goal,
            revision: 7,
            ownership: "owned",
            canEdit: true,
            moduleCount: 1,
            lessonCount: 1,
            microsequenceCount: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() {
        return {
          revision: 7,
          document: { contract: "aralearn.course.v1", courses: [courseValue] },
          rows: [{
            entityType: "study_unit",
            entityId: "unit-a",
            parentId: "micro-a",
            version: 3
          }]
        };
      },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("Não usado."); }
    },
    cache: cache()
  });
  const reference = {
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a",
    studyUnitId: "unit-a"
  };

  await repository.initialize();
  assert.equal(repository.loadStudyUnitCompositionContext(reference), null);
  await repository.loadCourse(COURSE_A);
  assert.deepEqual(repository.loadStudyUnitCompositionContext(reference), {
    courseId: COURSE_A,
    courseRevision: 7,
    didacticMicrosequenceId: "micro-a",
    studyUnitId: "unit-a",
    studyUnitVersion: 3
  });
  assert.equal(repository.loadStudyUnitCompositionContext({
    ...reference,
    studyUnitId: "unit-inexistente"
  }), null);
});

test("carrega a fila Rever por páginas somente quando solicitado", async () => {
  const courseValue = course(COURSE_A, "a");
  const cursors = [];
  const review = (unitId, markedAt) => ({
    courseId: COURSE_A,
    title: unitId,
    context: "Curso · Módulo · Lição · Microssequência",
    entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", unitId],
    reviewMarkedAt: markedAt
  });
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: courseValue.title,
            goal: courseValue.goal,
            revision: 1,
            studyUnitCount: 2,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null,
          offline: true,
          stale: true,
          readOnly: true
        };
      },
      async loadCourse() {
        return { document: { contract: "aralearn.course.v1", courses: [courseValue] } };
      },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems({ limit, cursor }) {
        assert.equal(limit, 20);
        cursors.push(structuredClone(cursor));
        return cursor == null
          ? {
              items: [review("unit-a", "2026-08-17T12:00:00.000Z")],
              hasMore: true,
              nextCursor: {
                beforeMarkedAt: "2026-08-17T12:00:00.000Z",
                beforeCourseId: COURSE_A,
                beforeStudyUnitId: "unit-a"
              }
            }
          : {
              items: [review("unit-b", "2026-08-17T11:00:00.000Z")],
              hasMore: false,
              nextCursor: null
            };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("Não usado."); }
    },
    cache: cache()
  });

  await repository.initialize();
  assert.deepEqual(repository.loadRuntimeStatus(COURSE_A), {
    offline: true,
    stale: true,
    readOnly: true,
    pending: false,
    synchronizationMode: "automatic", synchronizing: false, syncError: null, conflict: null
  });
  assert.equal(cursors.length, 1);
  assert.equal(repository.loadReviewItems().length, 1);
  assert.equal(repository.hasMoreReviewItems(), true);
  await repository.loadMoreReviewItems();
  assert.equal(cursors.length, 2);
  assert.equal(repository.loadReviewItems().length, 2);
  assert.equal(repository.hasMoreReviewItems(), false);
});

test("atualiza progresso e Rever alterados em outro dispositivo", async () => {
  const courseValue = course(COURSE_A, "a");
  let remoteState = null;
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: courseValue.title,
            goal: courseValue.goal,
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() {
        return { document: { contract: "aralearn.course.v1", courses: [courseValue] } };
      },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() {
        return structuredClone(remoteState);
      },
      async mutatePersonalState() {
        throw new Error("Não usado.");
      }
    },
    cache: cache(),
    clock: () => "2026-08-17T12:00:00.000Z"
  });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  const reference = {
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a",
    studyUnitId: "unit-a"
  };
  remoteState = {
    contract: "aralearn.course-personal-state.v2",
    courseId: COURSE_A,
    revision: 1,
    updatedAt: "2026-08-17T12:30:00.000Z",
    state: {
      version: 2,
      progress: {
        version: 3,
        lessons: {
          "lesson-a": {
            cursorStudyUnitId: "unit-a",
            completedStudyUnitIds: ["unit-a"]
          }
        }
      },
      reviewMarks: { "unit-a": "2026-08-17T12:20:00.000Z" }
    }
  };

  const refreshedProject = await repository.refreshPersonalState();

  assert.deepEqual(refreshedProject, repository.loadProject());
  assert.equal(repository.isStudyUnitCompleted(reference), true);
  assert.equal(repository.loadCourseSummaries()[0].completedStudyUnitCount, 1);
  assert.equal(repository.isStudyUnitMarkedForReview(reference), true);
  assert.equal(repository.loadReviewItems()[0].studyUnitId, "unit-a");
});

test("retira somente o Curso cujo acesso foi revogado durante o refresh pessoal", async () => {
  const documents = new Map([
    [COURSE_A, course(COURSE_A, "a")],
    [COURSE_B, course(COURSE_B, "b")]
  ]);
  const clearedCourses = [];
  let revokedCourseId = "";
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [...documents].map(([courseId, value]) => ({
            courseId,
            title: value.title,
            goal: value.goal,
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          })),
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse(courseId) {
        return {
          document: { contract: "aralearn.course.v1", courses: [documents.get(courseId)] }
        };
      },
      async clearCourse(courseId) {
        clearedCourses.push(courseId);
      }
    },
    api: {
      async listCourseReviewItems() {
        return {
          items: [{
            courseId: COURSE_B,
            title: "Unidade B",
            context: "Curso B",
            entityPath: [COURSE_B, "module-b", "lesson-b", "micro-b", "unit-b"],
            reviewMarkedAt: "2026-08-17T12:00:00.000Z"
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadPersonalState(courseId) {
        if (courseId === revokedCourseId) {
          throw Object.assign(new Error("Acesso revogado."), { status: 403, code: "42501" });
        }
        return null;
      },
      async mutatePersonalState() {
        throw new Error("Não usado.");
      }
    },
    cache: cache()
  });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  await repository.loadCourse(COURSE_B);
  revokedCourseId = COURSE_B;

  const projectAfterRevocation = await repository.refreshPersonalState();

  assert.deepEqual(projectAfterRevocation.courses.map(({ id }) => id), [COURSE_A]);
  assert.deepEqual(repository.loadCourseSummaries().map(({ courseId }) => courseId), [COURSE_A]);
  assert.deepEqual(repository.loadReviewItems(), []);
  assert.deepEqual(clearedCourses, [COURSE_B]);
  assert.doesNotThrow(() => repository.loadProgress());
});

test("flush purga Curso revogado após mutação offline pendente e libera ciclos seguintes", async () => {
  const courseValue = course(COURSE_A, "a");
  const clearedCourses = [];
  let accessible = true;
  let offline = true;
  let revoked = false;
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: accessible ? [{
            courseId: COURSE_A,
            title: courseValue.title,
            goal: courseValue.goal,
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }] : [],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() {
        return { document: { contract: "aralearn.course.v1", courses: [courseValue] } };
      },
      async clearCourse(courseId) {
        clearedCourses.push(courseId);
      }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() {
        return null;
      },
      async mutatePersonalState() {
        if (offline) throw new TypeError("Failed to fetch");
        if (revoked) {
          throw Object.assign(new Error("Acesso revogado."), { status: 403, code: "42501" });
        }
        throw new Error("Mutação inesperada.");
      }
    },
    cache: cache(),
    clock: () => "2026-08-17T12:00:00.000Z"
  });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  const reference = {
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a",
    studyUnitId: "unit-a"
  };
  await repository.setStudyUnitCompleted(reference, true);
  assert.equal(repository.isStudyUnitCompleted(reference), true);
  assert.equal(repository.loadRuntimeStatus(COURSE_A).pending, true);

  offline = false;
  revoked = true;
  accessible = false;
  await repository.flush();

  assert.deepEqual(repository.loadProject().courses, []);
  assert.deepEqual(clearedCourses, [COURSE_A]);
  await repository.refreshCourses();
  await repository.refreshPersonalState();
  await repository.flush();
  assert.deepEqual(repository.loadCourseSummaries(), []);
  assert.deepEqual(repository.loadReviewItems(), []);
});

test("limpeza local fecha o Estudo sem reenviar pendências, enquanto a saída comum faz flush", async () => {
  const createRepositoryWithPendingProgress = async () => {
    const courseValue = course(COURSE_A, "a");
    const state = { acceptMutation: false, mutationCalls: 0 };
    const repository = new CourseStudyRepository({
      bridge: {
        async listAccessibleCourses() {
          return {
            items: [{
              courseId: COURSE_A,
              title: courseValue.title,
              goal: courseValue.goal,
              revision: 1,
              studyUnitCount: 1,
              completedStudyUnitCount: 0
            }],
            hasMore: false,
            nextCursor: null
          };
        },
        async loadCourse() {
          return { document: { contract: "aralearn.course.v1", courses: [courseValue] } };
        },
        async clearCourse() {}
      },
      api: {
        async listCourseReviewItems() {
          return { items: [], hasMore: false, nextCursor: null };
        },
        async loadPersonalState() { return null; },
        async mutatePersonalState({ courseId }) {
          state.mutationCalls += 1;
          if (!state.acceptMutation) throw new TypeError("Failed to fetch");
          return {
            courseId,
            revision: 1,
            updatedAt: "2026-08-17T12:00:00.000Z",
            idempotent: false
          };
        }
      },
      cache: cache(),
      clock: () => "2026-08-17T12:00:00.000Z"
    });
    await repository.initialize();
    await repository.loadCourse(COURSE_A);
    await repository.setStudyUnitCompleted({
      courseId: COURSE_A,
      moduleId: "module-a",
      lessonId: "lesson-a",
      microsequenceId: "micro-a",
      studyUnitId: "unit-a"
    }, true);
    assert.equal(state.mutationCalls, 1);
    return { repository, state };
  };

  const destructive = await createRepositoryWithPendingProgress();
  destructive.state.acceptMutation = true;
  await destructive.repository.close({ flush: false });
  assert.equal(destructive.state.mutationCalls, 1);

  const ordinary = await createRepositoryWithPendingProgress();
  ordinary.state.acceptMutation = true;
  await ordinary.repository.close();
  assert.equal(ordinary.state.mutationCalls, 2);
});

test("citações são buscadas somente por Unidade carregada e vinculadas à revisão do Curso", async () => {
  const calls = [];
  const clearedCourses = [];
  let citationFailure = "";
  const document = course(COURSE_A, "a");
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: document.title,
            goal: document.goal,
            revision: 4,
            ownership: "shared",
            canEdit: false,
            moduleCount: 1,
            lessonCount: 1,
            microsequenceCount: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() {
        return { document: { contract: "aralearn.course.v1", courses: [document] } };
      },
      async clearCourse(courseId) {
        clearedCourses.push(courseId);
      }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() {
        return null;
      },
      async mutatePersonalState() {
        throw new Error("Não deve alterar estado pessoal.");
      },
      async getStudyUnitCitations(courseId, studyUnitId, options) {
        calls.push({ courseId, studyUnitId, options });
        if (citationFailure === "stale") {
          throw Object.assign(new Error("Revisão base desatualizada."), {
            status: 500,
            code: "40001"
          });
        }
        if (citationFailure === "revoked") {
          throw Object.assign(new Error("Curso não encontrado"), {
            status: 404,
            code: "PT404"
          });
        }
        return {
          contract: "aralearn.course-study-citations.v2",
          bibliographyStyle: "abnt-2025",
          courseId,
          courseRevision: 4,
          studyUnitId,
          citations: [{
            linkId: "link-fonte-publica", kind: "document", authors: [], publicationDate: null,
            identifier: null, language: null, bibliographic: createEmptyCourseSourceBibliographicMetadata(),
            citationMode: "manual", relation: "informed_by", roles: ["technical_conceptual"], occurrences: [],
            sourceId: "fonte-publica",
            sourceRevision: 1,
            attachments: [],
            title: "Fonte pública",
            citationText: "Autoria. Fonte pública. 2026.",
            url: "https://example.test/fonte",
            editionOrVersion: null,
            anchors: [{
              anchorId: "anchor-publica",
              selector: { kind: "page_range", startPage: 8, endPage: 9 }, humanLocator: null, contentHash: null
            }]
          }]
        };
      }
    },
    cache: cache()
  });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);

  const citations = await repository.loadStudyUnitCitations({
    courseId: COURSE_A,
    studyUnitId: "unit-a"
  });
  assert.deepEqual(calls, [{
    courseId: COURSE_A,
    studyUnitId: "unit-a",
    options: { expectedRevision: 4 }
  }]);
  assert.equal(citations.citations[0].title, "Fonte pública");
  assert.equal("verificationExcerpt" in citations.citations[0].anchors[0], false);

  citationFailure = "stale";
  await assert.rejects(
    repository.loadStudyUnitCitations({
      courseId: COURSE_A,
      studyUnitId: "unit-removed-after-revision-4"
    }),
    (error) => error?.code === "course_revision_changed" &&
      error?.status === 409 && error?.cause?.code === "40001"
  );
  assert.equal(repository.loadProject().courses[0]?.id, COURSE_A);
  assert.equal(repository.loadCourseSummaries()[0]?.courseId, COURSE_A);
  assert.deepEqual(clearedCourses, []);

  citationFailure = "revoked";
  await assert.rejects(
    repository.loadStudyUnitCitations({ courseId: COURSE_A, studyUnitId: "unit-a" }),
    (error) => error?.status === 404 && error?.code === "PT404"
  );
  assert.deepEqual(repository.loadProject().courses, []);
  assert.deepEqual(repository.loadCourseSummaries(), []);
  assert.deepEqual(clearedCourses, [COURSE_A]);
});

test("conflito de revisão na leitura de citações recarrega o Curso e relê na mesma revisão", async () => {
  const document = course(COURSE_A, "a");
  const reads = [];
  let serverRevision = 4;
  let accessRevision = 4;
  const descriptor = () => ({
    courseId: COURSE_A, title: "Curso", revision: accessRevision, ownership: "owned", canEdit: true,
    moduleCount: 1, lessonCount: 1, microsequenceCount: 1, studyUnitCount: 1, completedStudyUnitCount: 0
  });
  const bridge = {
    async listAccessibleCourses() { return { items: [descriptor()], hasMore: false, nextCursor: null }; },
    async checkCourseAccess() { return descriptor(); },
    async loadCourse() {
      const value = structuredClone(document);
      value.title = `Curso revisão ${serverRevision}`;
      return { course: { ...descriptor(), revision: serverRevision }, revision: serverRevision,
        document: { contract: "aralearn.course.v1", courses: [value] }, rows: [] };
    },
    async clearCourse() {}
  };
  const api = {
    async listCourseReviewItems() { return { items: [], hasMore: false, nextCursor: null }; },
    async loadPersonalState() { return null; },
    async mutatePersonalState() { throw new Error("Não deve alterar estado pessoal."); },
    async getStudyUnitCitations(courseId, studyUnitId, { expectedRevision }) {
      reads.push(expectedRevision);
      if (expectedRevision !== serverRevision) {
        throw Object.assign(new Error("Revisão base desatualizada."), { status: 409, code: "40001" });
      }
      return { contract: "aralearn.course-study-citations.v2", bibliographyStyle: "abnt-2025",
        courseId, courseRevision: expectedRevision, studyUnitId, citations: [] };
    }
  };
  const repository = new CourseStudyRepository({ bridge, api, cache: cache() });
  const reference = [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"];
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  assert.equal((await repository.loadStudyUnitCitations(reference)).courseRevision, 4);

  // A autoria grava durante a leitura: a revisão corrente avança e a leitura conflita
  // sem promover conteúdo nem fontes para a revisão nova.
  serverRevision = 5;
  accessRevision = 5;
  await assert.rejects(repository.loadStudyUnitCitations(reference),
    (error) => error.code === "course_revision_changed" && error.status === 409);
  assert.equal(repository.loadedCourseById.get(COURSE_A).revision, 4);

  // Reconciliação de leitura: a revisão corrente é observada e o conteúdo é recarregado
  // antes da nova leitura, então conteúdo e fontes pertencem à mesma revisão.
  assert.equal(await repository.reconcileCourseRevision(COURSE_A), 5);
  const reconciled = await repository.loadStudyUnitCitations(reference);
  assert.equal(reconciled.courseRevision, 5);
  assert.equal(repository.loadExplanationContext(reference).courseRevision, 5);
  assert.deepEqual(reads, [4, 4, 5]);

  // Sem avanço observável nada é promovido e o conflito permanece explícito.
  serverRevision = 6;
  accessRevision = 5;
  await assert.rejects(repository.loadStudyUnitCitations(reference),
    (error) => error.code === "course_revision_changed");
  assert.equal(await repository.reconcileCourseRevision(COURSE_A), 5);
  await assert.rejects(repository.loadStudyUnitCitations(reference),
    (error) => error.code === "course_revision_changed");
  assert.equal(repository.loadCourseSummaries()[0].revision, 5);
  assert.deepEqual(reads, [4, 4, 5, 5, 5]);
});

test("revogação nas observações purga o Curso, mas anotação ausente não", async () => {
  const courseValue = course(COURSE_A, "a");
  const cleared = [];
  let failureCode = "ANNOTATION_NOT_FOUND";
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: courseValue.title,
            goal: courseValue.goal,
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() {
        return { document: { contract: "aralearn.course.v1", courses: [courseValue] } };
      },
      async clearCourse(courseId) { cleared.push(courseId); }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("Não usado."); },
      async getMyCourseAnchoredAnnotations() {
        const error = new Error(failureCode === "PT404"
          ? "Curso inacessível."
          : "Observação ausente.");
        error.status = failureCode === "PT404" ? 400 : 404;
        error.code = failureCode;
        throw error;
      },
      async executeMyCourseAnchoredAnnotationCommand() { throw new Error("Não usado."); }
    },
    cache: cache()
  });
  await repository.initialize();
  await repository.loadCourse(COURSE_A);
  const target = {
    courseId: COURSE_A,
    moduleId: "module-a",
    lessonId: "lesson-a",
    microsequenceId: "micro-a",
    studyUnitId: "unit-a"
  };

  await assert.rejects(
    repository.refreshAnnotationsForPath(target),
    /Observação ausente/u
  );
  assert.equal(repository.loadProject().courses.length, 1);
  assert.deepEqual(cleared, []);

  failureCode = "PT404";
  await assert.rejects(
    repository.refreshAnnotationsForPath(target),
    /Curso inacessível/u
  );
  assert.equal(repository.loadProject().courses.length, 0);
  assert.deepEqual(cleared, [COURSE_A]);
});

test("valida e persiste a seleção e a posição locais em um envelope fechado", async () => {
  const store = cache();
  const navigationKey = "course.v1.study-navigation";
  const invalidNavigation = {
    contract: "aralearn.course-study-navigation.v1",
    selectedCourseId: COURSE_A,
    positions: {
      [COURSE_A]: {
        view: "microsequence",
        entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
        microsequenceMode: "play",
        updatedAt: "2026-08-17T11:00:00.000Z",
        internalDebugField: true
      }
    },
    updatedAt: "2026-08-17T11:00:00.000Z"
  };
  await store.putCache(navigationKey, invalidNavigation);
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: "Curso A",
            goal: "Aprender.",
            revision: 7,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() { throw new Error("não usado"); },
      async clearCourse() {},
      async hasOfflineCourse() { return false; }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    clock: () => "2026-08-17T12:00:00.000Z"
  });

  await assert.rejects(repository.initialize(), /Posição de Estudo inválida/u);
  assert.deepEqual(await store.getCache(navigationKey), invalidNavigation);
  await store.putCache(navigationKey, null);
  await repository.initialize();
  assert.deepEqual(repository.loadStudyNavigation(), {
    contract: "aralearn.course-study-navigation.v1",
    selectedCourseId: COURSE_A,
    positions: {},
    updatedAt: "2026-08-17T12:00:00.000Z"
  });

  const saved = await repository.saveStudyNavigation({
    selectedCourseId: COURSE_A,
    position: {
      view: "microsequence",
      entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
      microsequenceMode: "overview"
    }
  });
  assert.deepEqual(saved, {
    contract: "aralearn.course-study-navigation.v1",
    selectedCourseId: COURSE_A,
    positions: {
      [COURSE_A]: {
        view: "microsequence",
        entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
        microsequenceMode: "overview",
        updatedAt: "2026-08-17T12:00:00.000Z"
      }
    },
    updatedAt: "2026-08-17T12:00:00.000Z"
  });
  saved.positions[COURSE_A].entityPath[4] = "mutado-fora";
  assert.equal(repository.loadStudyNavigation().positions[COURSE_A].entityPath[4], "unit-a");
  assert.deepEqual(await store.getCache(navigationKey), repository.loadStudyNavigation());

  await assert.rejects(
    repository.saveStudyNavigation({
      selectedCourseId: COURSE_A,
      position: {
        view: "microsequence",
        entityPath: [COURSE_B, "module-a", "lesson-a", "micro-a", "unit-a"],
        microsequenceMode: "play"
      }
    }),
    /outro curso/u
  );
  assert.equal(repository.loadStudyNavigation().positions[COURSE_A].entityPath[0], COURSE_A);
});

test("flush aguarda a gravação local da navegação antes de concluir", async () => {
  const store = cache();
  const originalUpdateCache = store.updateCache.bind(store);
  let blockNavigationWrite = false;
  let releaseWrite;
  let signalWriteStarted;
  const writeStarted = new Promise((resolve) => { signalWriteStarted = resolve; });
  const writeGate = new Promise((resolve) => { releaseWrite = resolve; });
  store.updateCache = async (key, updater) => {
    if (blockNavigationWrite && key === "course.v1.study-navigation") {
      signalWriteStarted();
      await writeGate;
    }
    return originalUpdateCache(key, updater);
  };
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: "Curso A",
            goal: "Aprender.",
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() { throw new Error("não usado"); },
      async clearCourse() {},
      async hasOfflineCourse() { return false; }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    clock: () => "2026-08-17T12:00:00.000Z"
  });
  await repository.initialize();
  blockNavigationWrite = true;

  const save = repository.saveStudyNavigation({
    selectedCourseId: COURSE_A,
    position: {
      view: "lesson",
      entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
      microsequenceMode: "play"
    }
  });
  await writeStarted;
  let flushFinished = false;
  const flush = repository.flush().then(() => { flushFinished = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(flushFinished, false);

  releaseWrite();
  await Promise.all([save, flush]);
  assert.equal(flushFinished, true);
  assert.equal(
    (await store.getCache("course.v1.study-navigation")).positions[COURSE_A].view,
    "lesson"
  );
});

test("limpeza de posição inválida não apaga uma retomada mais nova de outra aba", async () => {
  const store = cache();
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: "Curso A",
            goal: "Aprender A.",
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() { throw new Error("não usado"); },
      async clearCourse() {},
      async hasOfflineCourse() { return false; }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    clock: () => "2026-08-21T12:00:00.000Z"
  });
  await repository.initialize();
  await repository.saveStudyNavigation({
    selectedCourseId: COURSE_A,
    position: {
      view: "course",
      entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
      microsequenceMode: "play"
    }
  });
  const stalePosition = repository.loadStudyNavigation().positions[COURSE_A];
  const newerPosition = {
    view: "lesson",
    entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
    microsequenceMode: "play",
    updatedAt: "2026-08-21T12:01:00.000Z"
  };
  await store.updateCache("course.v1.study-navigation", (current) => ({
    ...current,
    positions: { ...current.positions, [COURSE_A]: newerPosition },
    updatedAt: newerPosition.updatedAt
  }));

  assert.equal(await repository.clearStudyNavigationPosition(COURSE_A, {
    expectedPosition: stalePosition
  }), false);
  assert.deepEqual(repository.loadStudyNavigation().positions[COURSE_A], newerPosition);
  assert.deepEqual(
    (await store.getCache("course.v1.study-navigation")).positions[COURSE_A],
    newerPosition
  );

  assert.equal(await repository.clearStudyNavigationPosition(COURSE_A, {
    expectedPosition: newerPosition
  }), true);
  assert.equal(repository.loadStudyNavigation().positions[COURSE_A], undefined);
});

test("revogação poda a posição inacessível e limpar progresso preserva o Curso selecionado", async () => {
  const documents = new Map([
    [COURSE_A, course(COURSE_A, "a")],
    [COURSE_B, course(COURSE_B, "b")]
  ]);
  const cleared = [];
  let revokeCourseB = false;
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [...documents].map(([courseId, value], index) => ({
            courseId,
            title: value.title,
            goal: value.goal,
            revision: index + 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          })),
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse(courseId) {
        if (courseId === COURSE_B && revokeCourseB) {
          throw Object.assign(new Error("Acesso revogado."), {
            status: 403,
            code: "42501"
          });
        }
        return {
          document: { contract: "aralearn.course.v1", courses: [documents.get(courseId)] }
        };
      },
      async clearCourse(courseId, options) { cleared.push([courseId, options]); },
      async hasOfflineCourse(courseId) { return courseId === COURSE_B; }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: cache(),
    clock: () => "2026-08-17T12:00:00.000Z"
  });
  await repository.initialize();
  await repository.saveStudyNavigation({
    selectedCourseId: COURSE_A,
    position: {
      view: "course",
      entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
      microsequenceMode: "play"
    }
  });
  await repository.saveStudyNavigation({
    selectedCourseId: COURSE_B,
    position: {
      view: "microsequence",
      entityPath: [COURSE_B, "module-b", "lesson-b", "micro-b", "unit-b"],
      microsequenceMode: "play"
    }
  });
  assert.equal(await repository.refreshCourseOfflineAvailability(COURSE_B), true);
  assert.equal(repository.loadCourseSummaries()[1].availableOffline, true);

  revokeCourseB = true;
  await assert.rejects(() => repository.loadCourse(COURSE_B), /Acesso revogado/u);
  assert.deepEqual(repository.loadCourseSummaries().map(({ courseId }) => courseId), [COURSE_A]);
  assert.deepEqual(cleared, [[COURSE_B, { clearLists: true }]]);
  assert.deepEqual(repository.loadStudyNavigation(), {
    contract: "aralearn.course-study-navigation.v1",
    selectedCourseId: COURSE_A,
    positions: {
      [COURSE_A]: {
        view: "course",
        entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
        microsequenceMode: "play",
        updatedAt: "2026-08-17T12:00:00.000Z"
      }
    },
    updatedAt: "2026-08-17T12:00:00.000Z"
  });

  assert.equal(await repository.clearStudyNavigationPosition(COURSE_A), true);
  assert.deepEqual(repository.loadStudyNavigation(), {
    contract: "aralearn.course-study-navigation.v1",
    selectedCourseId: COURSE_A,
    positions: {},
    updatedAt: "2026-08-17T12:00:00.000Z"
  });
  assert.equal(await repository.clearStudyNavigationPosition(COURSE_A), false);
});

test("refresh online apaga cache e navegação de Curso que deixou de ser acessível", async () => {
  const cleared = [];
  let accessibleCourseIds = [COURSE_A, COURSE_B];
  let stale = false;
  const store = cache();
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: accessibleCourseIds.map((courseId, index) => ({
            courseId,
            title: `Curso ${index + 1}`,
            goal: "Aprender.",
            revision: 1,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          })),
          hasMore: false,
          stale,
          nextCursor: null
        };
      },
      async loadCourse() { throw new Error("não usado"); },
      async clearCourse(courseId) { cleared.push(courseId); },
      async hasOfflineCourse(courseId) { return courseId === COURSE_B; }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    clock: () => "2026-08-17T12:00:00.000Z"
  });
  await repository.initialize();
  await repository.saveStudyNavigation({
    selectedCourseId: COURSE_B,
    position: {
      view: "microsequence",
      entityPath: [COURSE_B, "module-b", "lesson-b", "micro-b", "unit-b"],
      microsequenceMode: "play"
    }
  });
  assert.equal(await repository.refreshCourseOfflineAvailability(COURSE_B), true);

  accessibleCourseIds = [COURSE_A];
  stale = true;
  await repository.refreshCourses();
  assert.deepEqual(cleared, [], "Lista local incompleta não demonstra revogação.");
  assert.ok(repository.loadStudyNavigation().positions[COURSE_B]);
  stale = false;
  await repository.refreshCourses();

  assert.deepEqual(cleared, [COURSE_B]);
  assert.deepEqual(repository.loadCourseSummaries().map(({ courseId }) => courseId), [COURSE_A]);
  assert.deepEqual(repository.loadStudyNavigation(), {
    contract: "aralearn.course-study-navigation.v1",
    selectedCourseId: COURSE_A,
    positions: {},
    updatedAt: "2026-08-17T12:00:00.000Z"
  });
});

test("consulta disponibilidade offline somente para o Curso selecionado e sua revisão", async () => {
  const offlineRevisions = new Map([[COURSE_A, 7]]);
  let courseARevision = 7;
  const checks = [];
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return {
          items: [{
            courseId: COURSE_A,
            title: "Curso A",
            goal: "Aprender A.",
            revision: courseARevision,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }, {
            courseId: COURSE_B,
            title: "Curso B",
            goal: "Aprender B.",
            revision: 9,
            studyUnitCount: 1,
            completedStudyUnitCount: 0
          }],
          hasMore: false,
          nextCursor: null
        };
      },
      async loadCourse() { throw new Error("não usado"); },
      async clearCourse() {},
      async hasOfflineCourse(courseId, options) {
        checks.push([courseId, structuredClone(options)]);
        return offlineRevisions.get(courseId) === options.revision;
      }
    },
    api: {
      async listCourseReviewItems() {
        return { items: [], hasMore: false, nextCursor: null };
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: cache()
  });

  await repository.initialize();
  assert.deepEqual(checks, [[COURSE_A, { revision: 7 }]]);
  assert.deepEqual(repository.loadCourseSummaries().map((item) => item.availableOffline), [
    true,
    false
  ]);

  assert.equal(await repository.refreshCourseOfflineAvailability(COURSE_B), false);
  offlineRevisions.set(COURSE_B, 9);
  assert.equal(await repository.refreshCourseOfflineAvailability(COURSE_B), true);
  assert.deepEqual(checks.slice(1), [
    [COURSE_B, { revision: 9 }],
    [COURSE_B, { revision: 9 }]
  ]);
  assert.equal(repository.loadCourseSummaries()[1].availableOffline, true);

  courseARevision = 8;
  await repository.refreshCourses();
  assert.equal(repository.loadCourseSummaries()[0].availableOffline, false);
  assert.deepEqual(checks.at(-1), [COURSE_A, { revision: 8 }]);

  offlineRevisions.set(COURSE_A, 8);
  await repository.refreshCourses();
  assert.equal(repository.loadCourseSummaries()[0].availableOffline, true);
  assert.deepEqual(checks.at(-1), [COURSE_A, { revision: 8 }]);
});

test("falha online da fila Rever não relê o cache silenciosamente", async () => {
  const store = cache();
  const cachedReview = {
    items: [{
      courseId: COURSE_A,
      title: "Revisão anterior",
      context: "Curso",
      entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
      reviewMarkedAt: "2026-08-17T11:00:00.000Z"
    }],
    hasMore: false,
    nextCursor: null
  };
  await store.putCache("course.v1.review-page", cachedReview);
  const descriptor = { courseId: COURSE_A, title: "Curso A", revision: 1, ownership: "public", canEdit: false };
  let reviewReads = 0;
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
      async loadCourse() { return { course: descriptor, revision: 1, document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() {
        reviewReads += 1;
        throw new TypeError("Failed to fetch");
      },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    windowValue: null
  });

  await assert.rejects(repository.initialize(), /Failed to fetch/u);
  assert.equal(reviewReads, 1);
  assert.deepEqual(await store.getCache("course.v1.review-page"), cachedReview);
});

test("lista offline deliberada conserva a fila Rever em cache após falha de rede", async () => {
  const store = cache();
  const cachedItem = {
    courseId: COURSE_A,
    title: "Revisão salva",
    context: "Curso",
    entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
    reviewMarkedAt: "2026-08-17T11:00:00.000Z"
  };
  await store.putCache("course.v1.review-page", {
    items: [cachedItem],
    hasMore: false,
    nextCursor: null
  });
  const descriptor = { courseId: COURSE_A, title: "Curso A", revision: 1, ownership: "public", canEdit: false };
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() {
        return { items: [descriptor], hasMore: false, offline: true, stale: true };
      },
      async loadCourse() { return { course: descriptor, revision: 1, document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() { throw new TypeError("Failed to fetch"); },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    windowValue: null
  });

  await repository.initialize();
  assert.deepEqual(repository.loadReviewItems(), [cachedItem]);
  assert.deepEqual(await store.getCache("course.v1.review-page"), {
    items: [cachedItem],
    hasMore: false,
    nextCursor: null
  });
});

test("navegação persistida incompatível falha sem apagar o registro guardado", async () => {
  const store = cache();
  const navigationKey = "course.v1.study-navigation";
  const descriptor = { courseId: COURSE_A, title: "Curso A", revision: 1, ownership: "public", canEdit: false };
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
      async loadCourse() { return { course: descriptor, revision: 1, document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() { return { items: [], hasMore: false, nextCursor: null }; },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: store,
    windowValue: null
  });
  await repository.initialize();
  const incompatible = { contract: "aralearn.course-study-navigation.v1", extra: true };
  await store.putCache(navigationKey, incompatible);

  await assert.rejects(
    repository.saveStudyNavigation({
      selectedCourseId: COURSE_A,
      position: {
        view: "course",
        entityPath: [COURSE_A, "module-a", "lesson-a", "micro-a", "unit-a"],
        microsequenceMode: "play"
      }
    }),
    /Navegação de Estudo inválida/u
  );
  await assert.rejects(
    repository.clearStudyNavigationPosition(COURSE_A),
    /Navegação de Estudo inválida/u
  );
  assert.deepEqual(await store.getCache(navigationKey), incompatible);
});

test("erro de contrato ao revalidar reentrada não é tratado como indisponibilidade", async () => {
  const descriptor = { courseId: COURSE_A, title: "Curso A", revision: 1, ownership: "public", canEdit: false };
  const bridge = {
    async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
    async loadCourse() { throw new Error("não usado"); },
    async checkCourseAccess() { throw new TypeError("Confirmação de acesso inválida."); },
    async clearCourse() {}
  };
  const repository = new CourseStudyRepository({
    bridge,
    api: {
      async listCourseReviewItems() { return { items: [], hasMore: false, nextCursor: null }; },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: cache(),
    windowValue: null
  });
  await repository.initialize();
  await repository.loadCourse(COURSE_A, { initialResult: {
    course: descriptor,
    revision: 1,
    document: { contract: "aralearn.course.v1", courses: [course(COURSE_A, "a")] },
    rows: []
  } });

  await assert.rejects(
    repository.loadCourse(COURSE_A),
    /Confirmação de acesso inválida/u
  );
});

test("falha ao verificar a cópia offline não é mascarada como indisponibilidade", async () => {
  const descriptor = { courseId: COURSE_A, title: "Curso A", revision: 1, ownership: "public", canEdit: false };
  const repository = new CourseStudyRepository({
    bridge: {
      async listAccessibleCourses() { return { items: [descriptor], hasMore: false }; },
      async loadCourse() { return { course: descriptor, revision: 1, document: { courses: [course(COURSE_A, "a")] }, rows: [] }; },
      async hasOfflineCourse() { throw new TypeError("Cópia local incompatível."); },
      async clearCourse() {}
    },
    api: {
      async listCourseReviewItems() { return { items: [], hasMore: false, nextCursor: null }; },
      async loadPersonalState() { return null; },
      async mutatePersonalState() { throw new Error("não usado"); }
    },
    cache: cache(),
    windowValue: null
  });
  await assert.rejects(
    repository.initialize(),
    /Cópia local incompatível/u
  );
});
