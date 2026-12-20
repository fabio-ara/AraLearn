import assert from "node:assert/strict";
import test from "node:test";
import { createHumanNavigation, normalizeHumanNavigation, normalizeHumanNavigationEnvelope, buildHumanNavigationEnvelope } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanNavigation.js";
import { buildCourseStudyRoute, parseStudyDestination, parseCourseStudyRoute,
  resolveStudyDestination } from "../../src/domain/courseStudyRoute.js";

const courseId = "10000000-0000-4000-8000-000000000001";
const adapter = { publicAppUrl: "https://example.test/AraLearn" };

test("destinos de conteúdo usam a rota de Estudo com alvo e revisão exatos", () => {
  for (const kind of ["module", "lesson", "didactic_microsequence", "microsequence_explanation", "study_unit"]) {
    const id = kind === "module" ? "module-á" : `id-${kind}`;
    const content = createHumanNavigation(adapter, { courseId, relation: "content", target: { kind, id }, revision: 7 });
    const hash = new URL(content.url).hash;
    assert.equal(hash, `#/estudo/${courseId}?alvo=${kind}&id=${encodeURIComponent(id)}&revisao=7`);
    assert.deepEqual(parseStudyDestination(hash), {
      entityPath: [courseId], target: { kind, id }, revision: 7
    });
    assert.deepEqual(parseCourseStudyRoute(hash), [courseId]);
    assert.deepEqual(normalizeHumanNavigation(content), content);
    assert.equal(content.label, "Abrir no Estudo");
  }
  const withoutTarget = createHumanNavigation(adapter, { courseId, relation: "content" });
  assert.equal(new URL(withoutTarget.url).hash, `#/estudo/${courseId}`);
  assert.equal(withoutTarget.revision, undefined);
  const wholeCourse = createHumanNavigation(adapter, { courseId, relation: "content", revision: 7 });
  assert.equal(new URL(wholeCourse.url).hash, `#/estudo/${courseId}?revisao=7`);
  assert.equal(wholeCourse.revision, 7);
  assert.equal(wholeCourse.target, null);
});

test("relações e destinos removidos não geram links inventados", () => {
  for (const relation of ["observations", "planning", "sources", "parameters", "review"])
    assert.equal(createHumanNavigation(adapter, { courseId, relation, target: { kind: "study_unit", id: "unit-a" } }), null);
  for (const kind of ["authoring_part", "topic", "anchored_annotation", "course_source"])
    assert.equal(createHumanNavigation(adapter, { courseId, relation: "content", target: { kind, id: "x" } }), null);
  assert.equal(createHumanNavigation({}, { courseId, relation: "content" }), null);
});

test("relação, identidade e revisão divergentes falham antes de abrir o navegador", () => {
  const content = createHumanNavigation(adapter, { courseId, relation: "content",
    target: { kind: "study_unit", id: "unit-a" }, revision: 3 });
  for (const change of [{ relation: "observations" }, { target: { kind: "study_unit", id: "unit-b" } },
    { revision: 4 }, { url: "javascript:alert(1)" }, { target: { kind: "study_unit", id: "" } },
    { url: content.url.replace("revisao=3", "revisao=4") }]) {
    assert.throws(() => normalizeHumanNavigation({ ...content, ...change }), TypeError);
  }
  assert.throws(() => createHumanNavigation(adapter, { courseId, relation: "content",
    target: { kind: "study_unit", id: "" } }), TypeError);
});

test("origem ausente não inventa endereço nem instrução de navegação", () => {
  const primary = createHumanNavigation({}, { courseId, relation: "content" });
  assert.deepEqual(buildHumanNavigationEnvelope(primary), { deepLink: null, links: [], nextDecision: null });
});

test("resultado exige destino principal igual ao primeiro link tipado", () => {
  const content = createHumanNavigation(adapter, { courseId, relation: "content", target: { kind: "study_unit", id: "u1" } });
  const other = createHumanNavigation(adapter, { courseId, relation: "content", target: { kind: "lesson", id: "l1" },
    revision: 2 });
  assert.deepEqual(normalizeHumanNavigationEnvelope({ deepLink: content.url, links: [content, other] }),
    { deepLink: content.url, links: [content, other] });
  for (const value of [
    { deepLink: content.url, links: [] }, { deepLink: content.url, links: [other, content] },
    { deepLink: other.url, links: [content] }, { deepLink: null, links: {} },
    { deepLink: content.url, links: [{ ...content, target: { kind: "study_unit", id: "u2" } }] }
  ]) assert.throws(() => normalizeHumanNavigationEnvelope(value), TypeError);
});

test("resolução do destino confere revisão e identifica o objeto exato na árvore", () => {
  const micro = { id: "micro-1", explanation: { id: "micro-1" }, studyUnits: [{ id: "unit-1" }] };
  const course = { id: courseId, modules: [{ id: "module-1", lessons: [{ id: "lesson-1", microsequences: [micro] }] }] };
  const destination = parseStudyDestination(buildCourseStudyRoute([courseId], {
    target: { kind: "microsequence_explanation", id: "micro-1" }, revision: 5
  }));
  assert.deepEqual(destination, { entityPath: [courseId], target: { kind: "microsequence_explanation", id: "micro-1" }, revision: 5 });
  assert.deepEqual(resolveStudyDestination(destination, course, 5), [courseId, "module-1", "lesson-1", "micro-1"]);
  assert.equal(resolveStudyDestination(destination, course, 6), null);
  assert.equal(resolveStudyDestination({ ...destination, target: { kind: "study_unit", id: "missing" } }, course, 5), null);
  assert.equal(parseStudyDestination("#/authoring/courses/x"), null);
});
