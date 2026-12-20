import test from "node:test";
import assert from "node:assert/strict";

import {
  CourseEntityError,
  composeCourseDocument,
  courseEntityOutline,
  flattenCourseDocument,
  normalizeCourseEntityRows,
  validateCourseEntityContent
} from "../../src/domain/courseEntities.js";

test("revisão agregada substituída não é aceita como declaração por objeto", () => {
  const rows = flattenCourseDocument(documentFixture()).rows;
  const original = rows.find(row => row.entityType === "microsequence");
  original.contentReview = { state: "current", approvedAt: "2026-09-07T12:00:00Z" };
  assert.throws(() => normalizeCourseEntityRows(rows), { code: "invalid_course_content_review" });
  assert.equal(original.contentReview.state, "current");
});

test("campo histórico legacyMicrosequenceReview é recusado sem alterar a entidade", () => {
  const rows = flattenCourseDocument(documentFixture()).rows;
  const original = rows.find(row => row.entityType === "microsequence");
  original.legacyMicrosequenceReview = {
    state: "current",
    approvedAt: "2026-09-07T12:00:00Z"
  };
  assert.throws(
    () => normalizeCourseEntityRows(rows),
    (error) => error.code === "unknown_course_entity_field" &&
      error.details.field === "legacyMicrosequenceReview"
  );
  assert.deepEqual(original.legacyMicrosequenceReview, {
    state: "current",
    approvedAt: "2026-09-07T12:00:00Z"
  });
});

function documentFixture() {
  return {
    contract: "aralearn.course.v1",
    courses: [{
      id: "course-a",
      title: "Curso A",
      goal: "Compreender A.",
      modules: [{
        id: "module-a",
        title: "Módulo A",
        guide: {
          goal: "Delimitar A.",
          include: ["A"],
          exclude: [],
          notation: [],
          avoid: []
        },
        lessons: [{
          id: "lesson-a",
          title: "Lição A",
          guide: {
            goal: "Ensinar A.",
            include: ["A"],
            exclude: [],
            notation: [],
            avoid: []
          },
          topics: [{
            id: "topic-a",
            label: "A",
            kind: "concept",
            checks: ["reconhecer A"],
            errors: ["confundir A"]
          }],
          microsequences: [{
            id: "microsequence-a",
            title: "Microssequência A",
            goal: "Explicar A.",
            role: "explain",
            dependsOn: [],
            covers: ["A"],
            checks: ["reconhecer A"],
            errors: ["confundir A"],
            studyUnits: [{
              id: "card-a",
              position: 1,
              title: "A",
              role: "theory",
              content: [{
                id: "content-a",
                package: "aralearn.resource.paragraph",
                version: "1.0.0",
                data: { text: "A é apresentado aqui." }
              }],
              response: null,
              feedback: [],
              topics: []
            }]
          }]
        }]
      }]
    }]
  };
}

test("leitura explícita de rascunho conserva dependências pendentes e conteúdo sem aprovar importação", () => {
  const document = documentFixture();
  const microsequence = document.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.dependsOn = ["microsequence-pendente"];
  assert.throws(() => flattenCourseDocument(document), { code: "invalid_course_document" });
  const { course, rows } = flattenCourseDocument(document, { allowIncompleteCurriculum: true });
  assert.throws(() => composeCourseDocument(course, rows), { code: "invalid_course_document" });
  assert.deepEqual(composeCourseDocument(course, rows, { allowIncompleteCurriculum: true }), document);
  const invalid = structuredClone(document);
  invalid.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0].content[0].package = "unknown";
  assert.throws(() => flattenCourseDocument(invalid, { allowIncompleteCurriculum: true }), { code: "invalid_course_document" });
});

test("metadados de revisão permanecem na leitura de entidades sem conceder aprovação ao documento", () => {
  const document = documentFixture();
  const { course, rows } = flattenCourseDocument(document);
  const review = { state: "current", reviewedAt: "2026-09-07T12:00:00Z" };
  for (const row of rows) row.contentReview = row.entityType === "microsequence" ? review : null;
  const normalized = normalizeCourseEntityRows(rows);
  assert.deepEqual(normalized.find(row => row.entityType === "microsequence").contentReview, review);
  assert.deepEqual(composeCourseDocument(course, normalized), document);
  assert.equal(flattenCourseDocument(composeCourseDocument(course, normalized)).rows.some(row => Object.hasOwn(row, "contentReview")), false);
  for (const invalid of [{ state: "approved" }, { state: "current" }, { state: "current", reviewedAt: "ontem" },
    { state: "draft", reviewedAt: review.reviewedAt }, { ...review, reviewedBy: "private-actor" }]) {
    const bad = structuredClone(rows);
    bad.find(row => row.entityType === "microsequence").contentReview = invalid;
    assert.throws(() => normalizeCourseEntityRows(bad), { code: "invalid_course_content_review" });
  }
  const wrongTarget = structuredClone(rows);
  wrongTarget.find(row => row.entityType === "module").contentReview = review;
  assert.throws(() => normalizeCourseEntityRows(wrongTarget), { code: "invalid_course_content_review" });
  const forged = structuredClone(document);
  forged.courses[0].modules[0].lessons[0].microsequences[0].contentReview = review;
  assert.throws(() => flattenCourseDocument(forged), { code: "invalid_course_document" });
});

function globalCurriculumRows() {
  const guide = { goal: "Desenvolver o objetivo.", include: [], exclude: [], notation: [], avoid: [] };
  const scopeIds = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  const row = (entityType, entityId, parentType, parentId, position, content) => (
    { entityType, entityId, parentType, parentId, position, content }
  );
  const micro = (id, lesson, dependsOn, scopeItemIds) => row("microsequence", id, "lesson", lesson, 0, {
    title: id, goal: "Conectar os conceitos.", role: "explain", dependsOn,
    scopeItemIds, covers: ["Objetivo de cobertura."], checks: [], errors: []
  });
  return [
    row("module", "module-a", null, null, 0, { title: "Módulo A", guide }),
    row("lesson", "lesson-a", "module", "module-a", 0, { title: "Lição A", guide }),
    micro("micro-a", "lesson-a", [], [scopeIds[0]]),
    row("lesson", "lesson-b", "module", "module-a", 1, { title: "Lição B", guide }),
    micro("micro-b", "lesson-b", ["micro-a"], [scopeIds[1]]),
    row("module", "module-b", null, null, 1, { title: "Módulo B", guide }),
    row("lesson", "lesson-c", "module", "module-b", 0, { title: "Lição C", guide }),
    micro("micro-c", "lesson-c", ["micro-b"], scopeIds)
  ];
}

test("recompõe o mapa curricular corrente preservando cobertura e dependências entre lições e módulos", () => {
  const rows = globalCurriculumRows();
  const course = { id: "course-global", title: "Curso global", goal: "Conectar etapas anteriores." };
  const document = composeCourseDocument(course, rows);
  const micros = document.courses[0].modules.flatMap((module) =>
    module.lessons.flatMap((lesson) => lesson.microsequences));
  assert.deepEqual(micros.map(({ dependsOn }) => dependsOn), [[], ["micro-a"], ["micro-b"]]);
  assert.deepEqual(micros.map(({ scopeItemIds }) => scopeItemIds), rows
    .filter(({ entityType }) => entityType === "microsequence").map(({ content }) => content.scopeItemIds));
  assert.deepEqual(flattenCourseDocument(document), { course, rows });
});

test("o grafo curricular global recusa dependência ausente, futura, cíclica e autorreferência", () => {
  const course = { id: "course-global", title: "Curso global", goal: "Conectar etapas anteriores." };
  const cases = [
    { id: "micro-c", dependsOn: ["micro-missing"], expected: /Dependência inexistente no Curso/u },
    { id: "micro-a", dependsOn: ["micro-c"], clearDependenciesFrom: "micro-c", expected: /microssequência anterior no Curso/u },
    { id: "micro-a", dependsOn: ["micro-c"], expected: /não pode formar ciclo/u },
    { id: "micro-c", dependsOn: ["micro-c"], expected: /não pode depender de si mesma/u }
  ];
  for (const { id, dependsOn, clearDependenciesFrom, expected } of cases) {
    const rows = globalCurriculumRows();
    rows.find(({ entityId }) => entityId === id).content.dependsOn = dependsOn;
    if (clearDependenciesFrom) {
      rows.find(({ entityId }) => entityId === clearDependenciesFrom).content.dependsOn = [];
    }
    assert.throws(() => composeCourseDocument(course, rows), (error) => (
      error instanceof CourseEntityError && error.code === "invalid_course_document" &&
      error.details.errors.some(({ message }) => expected.test(message))
    ), String(expected));
  }
});

test("vínculos de cobertura recusam formato inválido, duplicação e excesso sem aceitar campos desconhecidos", () => {
  const course = { id: "course-global", title: "Curso global", goal: "Preservar vínculos válidos." };
  const scopeId = "11111111-1111-4111-8111-111111111111";
  const cases = [
    { value: null, expected: /scopeItemIds deve ser array/u },
    { value: ["scope-free-text"], expected: /UUID canônico/u },
    { value: [` ${scopeId}`], expected: /UUID canônico/u },
    { value: [`${scopeId}\n`], expected: /UUID canônico/u },
    { value: [scopeId, scopeId], expected: /Item duplicado/u },
    { value: Array.from({ length: 65 }, (_, index) =>
      `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`), expected: /no máximo 64/u }
  ];
  for (const { value, expected } of cases) {
    const rows = globalCurriculumRows();
    rows.find(({ entityId }) => entityId === "micro-a").content.scopeItemIds = value;
    assert.throws(() => composeCourseDocument(course, rows), (error) => (
      error instanceof CourseEntityError && error.code === "invalid_course_document" &&
      error.details.errors.some(({ message }) => expected.test(message))
    ), String(expected));
  }
  const rows = globalCurriculumRows();
  rows.find(({ entityId }) => entityId === "micro-a").content.unknownCoverage = [];
  assert.throws(() => composeCourseDocument(course, rows), (error) =>
    error.details.errors.some(({ path, message }) => path.endsWith(".unknownCoverage") &&
      message.includes("Campo fora do schema")));
});

test("achata e recompõe um Curso sem envelopes de Workspace ou publicação", () => {
  const source = documentFixture();
  const flattened = flattenCourseDocument(source);

  assert.deepEqual(flattened.course, {
    id: "course-a",
    title: "Curso A",
    goal: "Compreender A."
  });
  assert.deepEqual(
    flattened.rows.map(({ entityType }) => entityType),
    ["module", "lesson", "topic", "microsequence", "study_unit"]
  );
  assert.equal(flattened.rows[0].parentType, null);
  assert.equal(flattened.rows[0].parentId, null);
  assert.equal(flattened.rows.some(({ entityType }) => entityType === "course"), false);
  assert.equal(flattened.rows.some(({ entityType }) => entityType === "project"), false);
  assert.deepEqual(composeCourseDocument(flattened.course, flattened.rows), source);
});

test("Curso em planejamento pode existir sem entidades didáticas", () => {
  assert.deepEqual(
    composeCourseDocument({ id: "course-empty", title: "Curso vazio", goal: "Planejar." }, []),
    {
      contract: "aralearn.course.v1",
      courses: [{
        id: "course-empty",
        title: "Curso vazio",
        goal: "Planejar.",
        modules: []
      }]
    }
  );
});

test("outline deriva contagens da composição corrente", () => {
  const { course, rows } = flattenCourseDocument(documentFixture());
  const outline = courseEntityOutline(course, rows);

  assert.equal(outline.courseId, "course-a");
  assert.equal(outline.modules[0].lessons[0].microsequences[0].studyUnitCount, 1);
});

test("rejeita pai ausente e posição estrutural não contígua", () => {
  const { rows } = flattenCourseDocument(documentFixture());
  const orphan = structuredClone(rows);
  orphan.find(({ entityType }) => entityType === "lesson").parentId = "module-missing";
  assert.throws(
    () => normalizeCourseEntityRows(orphan),
    (error) => error instanceof CourseEntityError &&
      error.code === "course_entity_parent_not_found"
  );

  const nonContiguous = structuredClone(rows);
  nonContiguous.find(({ entityType }) => entityType === "module").position = 2;
  assert.throws(
    () => normalizeCourseEntityRows(nonContiguous),
    (error) => error instanceof CourseEntityError &&
      error.code === "non_contiguous_course_entity_positions"
  );
});

test("rejeita identidade estrutural duplicada no conteúdo JSON", () => {
  const { rows } = flattenCourseDocument(documentFixture());
  rows[0].content.id = "module-shadow";
  assert.throws(
    () => normalizeCourseEntityRows(rows),
    (error) => error instanceof CourseEntityError &&
      error.code === "duplicated_course_entity_field"
  );
});

test("rejeita o tipo de entidade substituído sem alias", () => {
  const { rows } = flattenCourseDocument(documentFixture());
  const legacyRow = rows.find(({ entityType }) => entityType === "study_unit");
  legacyRow.entityType = "card";
  assert.throws(
    () => normalizeCourseEntityRows(rows),
    (error) => error instanceof CourseEntityError &&
      error.code === "invalid_course_entity_identity"
  );
});

test("valida o conteúdo semântico de cada tipo sem recompor o Curso inteiro", () => {
  const { rows } = flattenCourseDocument(documentFixture());
  for (const row of rows) {
    const result = validateCourseEntityContent(row.entityType, {
      id: row.entityId,
      position: row.position,
      ...row.content
    });
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.equal(result.normalized.id, row.entityId);
    assert.equal(result.normalized.position, row.position);
  }

  const invalidModule = rows.find(({ entityType }) => entityType === "module");
  invalidModule.content.guide.include = "A";
  const moduleResult = validateCourseEntityContent("module", {
    id: invalidModule.entityId,
    position: invalidModule.position,
    ...invalidModule.content
  });
  assert.equal(moduleResult.valid, false);
  assert.match(moduleResult.errors[0].path, /guide\.include/u);

  const invalidMicrosequence = rows.find(({ entityType }) => entityType === "microsequence");
  invalidMicrosequence.content.role = "invalid";
  const microsequenceResult = validateCourseEntityContent("microsequence", {
    id: invalidMicrosequence.entityId,
    position: invalidMicrosequence.position,
    ...invalidMicrosequence.content
  });
  assert.equal(microsequenceResult.valid, false);
  assert.match(microsequenceResult.errors[0].path, /role/u);
});

test("validador segmentado rejeita relações embutidas e tipo substituído", () => {
  const relationResult = validateCourseEntityContent("lesson", {
    id: "lesson-a",
    position: 0,
    title: "Lição A",
    guide: {
      goal: "Ensinar A.",
      include: ["A"],
      exclude: [],
      notation: [],
      avoid: []
    },
    topics: []
  });
  assert.equal(relationResult.valid, false);
  assert.equal(relationResult.errors[0].path, "$.topics");

  const legacyResult = validateCourseEntityContent("card", {
    id: "legacy-a",
    position: 1
  });
  assert.equal(legacyResult.valid, false);
  assert.equal(legacyResult.normalized, null);

  assert.equal(validateCourseEntityContent("__proto__", {}).valid, false);
});
