import { isCourseContentInspectionSatisfied } from "../domain/courseContentInspection.js";

const COURSE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const MAX_ATTEMPTS = 2;
const MAX_ENTITY_PAGES = 100;
const ENTITY_PAGE_LIMIT = 500;
const INSPECTION_CONCURRENCY = 4;

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function courseIdOf(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function positiveRevision(value) {
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision >= 1 ? revision : null;
}

function textId(value) {
  if (typeof value !== "string") return "";
  const id = value.trim();
  return id ? id : "";
}

function titleOf(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function changedError(message = "Não foi possível confirmar o mesmo Curso e a revisão vigente durante a leitura do planejamento e da produção.", cause = null) {
  const error = new Error(message);
  error.name = "CourseRevisionChangedError";
  error.status = 409;
  error.code = "course_revision_changed";
  if (cause) error.cause = cause;
  return error;
}

function invalidRead(message) {
  const error = new TypeError(message);
  error.code = "invalid_course_authoring_facts";
  return error;
}

function isRevisionConflict(error) {
  const status = Number(error?.status ?? error?.response?.status ?? 0);
  const code = String(error?.code ?? error?.response?.code ?? "").toLowerCase();
  return error?.code === "course_revision_changed" || status === 409 ||
    code === "40001" || code === "course_revision_changed";
}

function confirmSnapshot(value, expectedCourseId, expectedRevision, label, revisionField = "revision") {
  if (!plainObject(value)) throw invalidRead(`A leitura de ${label} é inválida.`);
  const returnedCourseId = courseIdOf(value.courseId);
  if (!returnedCourseId) throw invalidRead(`A leitura de ${label} não identificou o Curso.`);
  if (returnedCourseId !== expectedCourseId) {
    throw changedError(`A leitura de ${label} pertence a outro Curso; a coleta foi reiniciada.`);
  }
  const returnedRevision = positiveRevision(value[revisionField]);
  if (returnedRevision === null) throw invalidRead(`A leitura de ${label} não informou uma revisão válida.`);
  if (returnedRevision !== expectedRevision) {
    throw changedError(`A revisão mudou durante a leitura de ${label}; a coleta foi reiniciada.`);
  }
  return value;
}

function addId(set, value) {
  const id = textId(value);
  if (!id) return "";
  set.add(id);
  return id;
}

function collectCurriculum(curriculum, structure, moduleRecords) {
  if (!plainObject(curriculum) || !Array.isArray(curriculum.modules)) return false;
  for (const moduleValue of curriculum.modules) {
    if (!plainObject(moduleValue)) continue;
    const moduleId = addId(structure.modules, moduleValue.id);
    if (!moduleId) continue;
    const record = moduleRecords.get(moduleId) || { id: moduleId, title: "", microIds: new Set() };
    record.title ||= titleOf(moduleValue.title);
    moduleRecords.set(moduleId, record);
    if (!Array.isArray(moduleValue.lessons)) continue;
    for (const lessonValue of moduleValue.lessons) {
      if (!plainObject(lessonValue)) continue;
      addId(structure.lessons, lessonValue.id);
      if (!Array.isArray(lessonValue.microsequences)) continue;
      for (const microsequenceValue of lessonValue.microsequences) {
        if (!plainObject(microsequenceValue)) continue;
        const microsequenceId = addId(structure.microsequences, microsequenceValue.id);
        if (microsequenceId) record.microIds.add(microsequenceId);
      }
    }
  }
  return true;
}

async function readOutline(api, courseId, revision) {
  if (typeof api.loadAuthoringOutline !== "function") return { available: false, result: null };
  const result = await api.loadAuthoringOutline(courseId);
  if (result == null) return { available: false, result: null };
  confirmSnapshot(result, courseId, revision, "estrutura autoral");
  if (!plainObject(result.outline) || !Array.isArray(result.outline.modules)) {
    return { available: false, result: null };
  }
  return { available: true, result };
}

async function readEntities(api, courseId, revision) {
  if (typeof api.getCourseEntities !== "function") return { available: false, rows: [] };
  const rows = [];
  const cursors = new Set();
  let cursor = null;
  for (let pageIndex = 0; pageIndex < MAX_ENTITY_PAGES; pageIndex += 1) {
    const page = await api.getCourseEntities(courseId, {
      revision,
      cursor,
      limit: ENTITY_PAGE_LIMIT,
      ownerOnly: true
    });
    if (page == null) return { available: false, rows: [] };
    confirmSnapshot(page, courseId, revision, "entidades do Curso");
    if (page.contract !== undefined && page.contract !== "aralearn.course-entities.v1") {
      throw invalidRead("O contrato da página de entidades não corresponde à leitura de Autoria.");
    }
    if (!Array.isArray(page.items) || typeof page.hasMore !== "boolean") {
      throw invalidRead("A página de entidades do Curso é inválida.");
    }
    rows.push(...page.items);
    if (!page.hasMore) return { available: true, rows };
    if (!plainObject(page.nextCursor)) {
      throw invalidRead("A página de entidades omitiu o cursor seguinte.");
    }
    const cursorKey = JSON.stringify(page.nextCursor);
    if (cursors.has(cursorKey)) throw invalidRead("A paginação de entidades repetiu o mesmo cursor.");
    cursors.add(cursorKey);
    cursor = page.nextCursor;
  }
  throw invalidRead("A leitura de entidades excedeu o limite seguro de páginas.");
}

export async function loadCorrectionUnits(api, courseId, revision) {
  const { rows } = await readEntities(api, courseId, revision);
  return rows.filter(row => row.entityType === "study_unit" && row.parentType === "microsequence");
}

function hasMeaningfulData(value) {
  if (typeof value === "string") return Boolean(value.trim());
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.some(hasMeaningfulData);
  if (plainObject(value)) return Object.values(value).some(hasMeaningfulData);
  return false;
}

function hasAuthoredExplanation(value) {
  if (!plainObject(value) || !titleOf(value.title) || !Array.isArray(value.content)) return false;
  return value.content.some((instance) => plainObject(instance) && titleOf(instance.package) &&
    plainObject(instance.data) && hasMeaningfulData(instance.data));
}

function analyzeEntities(rows) {
  const structure = { modules: new Set(), lessons: new Set(), microsequences: new Set() };
  const moduleRows = [];
  const lessonToModule = new Map();
  const microsequenceToLesson = new Map();
  const actualMicrosequences = new Map();
  const explanationIds = new Set();
  const unitsByMicrosequence = new Map();
  const unitIds = new Set();

  for (const row of rows) {
    if (!plainObject(row)) continue;
    const entityId = textId(row.entityId);
    const entityType = typeof row.entityType === "string" ? row.entityType.trim() : "";
    if (!entityId) continue;
    if (entityType === "module") {
      structure.modules.add(entityId);
      moduleRows.push(row);
    } else if (entityType === "lesson") {
      structure.lessons.add(entityId);
      if (row.parentType === "module") {
        const parentId = textId(row.parentId);
        if (parentId) lessonToModule.set(entityId, parentId);
      }
    } else if (entityType === "microsequence") {
      structure.microsequences.add(entityId);
      actualMicrosequences.set(entityId, row);
      if (row.parentType === "lesson") {
        const parentId = textId(row.parentId);
        if (parentId) microsequenceToLesson.set(entityId, parentId);
      }
      if (plainObject(row.content) && hasAuthoredExplanation(row.content.explanation)) {
        explanationIds.add(entityId);
      }
    } else if (entityType === "study_unit") {
      unitIds.add(entityId);
      if (row.parentType === "microsequence") {
        const parentId = textId(row.parentId);
        if (parentId) {
          const units = unitsByMicrosequence.get(parentId) || new Set();
          units.add(entityId);
          unitsByMicrosequence.set(parentId, units);
        }
      }
    }
  }

  const materializedIds = new Set();
  for (const microsequenceId of explanationIds) {
    if (actualMicrosequences.has(microsequenceId) &&
        (unitsByMicrosequence.get(microsequenceId)?.size || 0) > 0) {
      materializedIds.add(microsequenceId);
    }
  }

  return {
    structure,
    moduleRows,
    lessonToModule,
    microsequenceToLesson,
    explanationIds,
    materializedIds,
    unitsByMicrosequence,
    unitIds
  };
}

function moduleTitleFromRow(row) {
  return plainObject(row.content) ? titleOf(row.content.title) : "";
}

function buildStructureAndOutline({
  planMapAvailable,
  planCurriculum,
  outlineAvailable,
  outlineModules,
  entitiesAvailable,
  actual
}) {
  const structure = { modules: new Set(), lessons: new Set(), microsequences: new Set() };
  const records = new Map();
  const order = [];
  const titlePriority = new Map();

  function rememberModule(id, title, priority, microIds = []) {
    let record = records.get(id);
    if (!record) {
      record = { id, title: "", microIds: new Set() };
      records.set(id, record);
      order.push(id);
      titlePriority.set(id, -1);
    }
    const cleanTitle = titleOf(title);
    if (cleanTitle && priority > titlePriority.get(id)) {
      record.title = cleanTitle;
      titlePriority.set(id, priority);
    }
    for (const microId of microIds) if (microId) record.microIds.add(microId);
  }

  if (planMapAvailable) {
    const planRecords = new Map();
    collectCurriculum(planCurriculum, structure, planRecords);
    for (const record of planRecords.values()) {
      rememberModule(record.id, record.title, 1, record.microIds);
    }
  }

  if (outlineAvailable) {
    const outlineRecords = new Map();
    collectCurriculum({ modules: outlineModules }, structure, outlineRecords);
    for (const record of outlineRecords.values()) {
      rememberModule(record.id, record.title, 3, record.microIds);
    }
  }

  if (entitiesAvailable) {
    for (const type of ["modules", "lessons", "microsequences"]) {
      for (const id of actual.structure[type]) structure[type].add(id);
    }
    const sortedModuleRows = [...actual.moduleRows].sort((left, right) =>
      (Number(left.position) || 0) - (Number(right.position) || 0) ||
      textId(left.entityId).localeCompare(textId(right.entityId)));
    const microIdsByModule = new Map();
    for (const [microsequenceId, lessonId] of actual.microsequenceToLesson) {
      const moduleId = actual.lessonToModule.get(lessonId);
      if (!moduleId) continue;
      const set = microIdsByModule.get(moduleId) || new Set();
      set.add(microsequenceId);
      microIdsByModule.set(moduleId, set);
    }
    for (const row of sortedModuleRows) {
      const moduleId = textId(row.entityId);
      if (!moduleId) continue;
      rememberModule(moduleId, moduleTitleFromRow(row), 2, microIdsByModule.get(moduleId) || []);
    }
  }

  const outline = order.map((id) => {
    const record = records.get(id);
    let state = "unknown";
    if (entitiesAvailable) {
      const total = record.microIds.size;
      const materializedCount = [...record.microIds].filter((microId) =>
        actual.materializedIds.has(microId)).length;
      state = total > 0 && materializedCount === total ? "materialized"
        : materializedCount > 0 ? "partially_materialized" : "planned";
    }
    return { title: record.title || "Módulo sem título", state };
  });

  return { structure, outline };
}

async function runWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function countSatisfiedInspections(api, courseId, revision, targets) {
  if (typeof api.getContentInspection !== "function") return null;
  if (!targets.length) return new Set();
  const satisfied = await runWithConcurrency(targets, INSPECTION_CONCURRENCY, async (target) => {
    const value = await api.getContentInspection(courseId, target.kind, target.id);
    if (value == null) return null;
    confirmSnapshot(value, courseId, revision, "inspeção pedagógica", "courseRevision");
    if (value.targetKind !== target.kind || value.targetId !== target.id) {
      throw changedError("A inspeção retornada pertence a outro alvo; a coleta foi reiniciada.");
    }
    return isCourseContentInspectionSatisfied(value.inspection) ? 1 : 0;
  });
  if (satisfied.some((value) => value === null)) return null;
  return new Set(targets.flatMap(({ kind, id }, i) => satisfied[i] ? [kind + "/" + id] : []));
}

function plural(value, singular, pluralValue) {
  return value === 1 ? singular : pluralValue;
}

function buildSummary(facts) {
  const pieces = [`Revisão ${facts.revision} do Curso.`];
  if (facts.modules === null || facts.lessons === null || facts.microsequences === null) {
    pieces.push("A estrutura curricular não pôde ser contada por completo.");
  } else {
    pieces.push(`Estrutura curricular: ${facts.modules} ${plural(facts.modules, "módulo", "módulos")}, ` +
      `${facts.lessons} ${plural(facts.lessons, "lição", "lições")} e ` +
      `${facts.microsequences} ${plural(facts.microsequences, "microssequência", "microssequências")} distintos no mapa ou nos objetos atuais.`);
  }
  if (facts.materialized === null || facts.explanations === null || facts.units === null) {
    pieces.push("A produção gravada está indisponível nesta leitura.");
  } else {
    pieces.push(`Produção gravada: ${facts.materialized} ${plural(facts.materialized, "microssequência materializada", "microssequências materializadas")} ` +
      `com explicação e unidade, ${facts.explanations} ${plural(facts.explanations, "explicação", "explicações")} e ` +
      `${facts.units} ${plural(facts.units, "unidade", "unidades")} gravadas.`);
  }
  if (facts.inspected === null) {
    pieces.push(facts.expected === null
      ? "Os alvos de inspeção pedagógica estão indisponíveis."
      : `Os alvos de inspeção pedagógica satisfeitos estão indisponíveis; ${facts.expected} ${plural(facts.expected, "alvo seria esperado", "alvos seriam esperados")} na revisão vigente.`);
  } else if (facts.expected === null) {
    pieces.push("Os alvos esperados para a inspeção pedagógica estão indisponíveis.");
  } else {
    pieces.push(`Alvos de inspeção pedagógica satisfeitos: ${facts.inspected} de ${facts.expected} esperados na revisão vigente.`);
  }
  pieces.push("A inspeção registrada não equivale à conclusão do Curso, ao progresso do estudante nem à aprovação humana.");
  return pieces.join(" ");
}

async function loadOnce(api, courseId, includeFocuses) {
  const planRead = await api.loadAuthoringPlan(courseId);
  confirmSnapshot(planRead, courseId, positiveRevision(planRead?.courseRevision), "planejamento", "courseRevision");
  const revision = positiveRevision(planRead.courseRevision);
  if (!plainObject(planRead.plan)) throw invalidRead("O planejamento do Curso é inválido.");

  const [outlineRead, entityRead] = await Promise.all([
    readOutline(api, courseId, revision),
    readEntities(api, courseId, revision)
  ]);
  const actual = analyzeEntities(entityRead.rows);
  const planMapAvailable = plainObject(planRead.plan.curriculum) &&
    Array.isArray(planRead.plan.curriculum.modules);
  const outlineModules = outlineRead.available ? outlineRead.result.outline.modules : [];
  const { structure, outline } = buildStructureAndOutline({
    planMapAvailable,
    planCurriculum: planRead.plan.curriculum,
    outlineAvailable: outlineRead.available,
    outlineModules,
    entitiesAvailable: entityRead.available,
    actual
  });
  const structuralAvailable = planMapAvailable || outlineRead.available || entityRead.available;
  const targets = entityRead.available
    ? [
        ...[...actual.explanationIds].sort().map((id) => ({ kind: "microsequence_explanation", id })),
        ...[...actual.unitIds].sort().map((id) => ({ kind: "study_unit", id }))
      ]
    : null;
  const satisfied = targets === null
    ? null
    : await countSatisfiedInspections(api, courseId, revision, targets);

  if (typeof api.getCourse === "function") {
    const current = await api.getCourse(courseId, { ownerOnly: true });
    confirmSnapshot(current, courseId, revision, "confirmação do Curso");
  } else {
    const reread = await api.loadAuthoringPlan(courseId);
    confirmSnapshot(reread, courseId, revision, "confirmação do planejamento", "courseRevision");
  }

  const facts = {
    revision,
    modules: structuralAvailable ? structure.modules.size : null,
    lessons: structuralAvailable ? structure.lessons.size : null,
    microsequences: structuralAvailable ? structure.microsequences.size : null,
    materialized: entityRead.available ? actual.materializedIds.size : null,
    units: entityRead.available ? actual.unitIds.size : null,
    explanations: entityRead.available ? actual.explanationIds.size : null,
    inspected: satisfied?.size ?? null,
    expected: targets === null ? null : targets.length,
    summary: "",
    outline
  };
  if (includeFocuses) facts.focuses = [...actual.structure.microsequences].map(id => {
    const units = [...actual.unitsByMicrosequence.get(id) ?? []];
    return { id, lesson: actual.microsequenceToLesson.get(id), materialized: actual.materializedIds.has(id),
      inspected: Boolean(units.length && satisfied?.has("microsequence_explanation/" + id) &&
        units.every(unit => satisfied.has("study_unit/" + unit))) };
  });
  facts.summary = buildSummary(facts);
  return facts;
}

export async function loadCourseAuthoringFacts(api, courseId, { includeFocuses = false } = {}) {
  if (!api || typeof api.loadAuthoringPlan !== "function") {
    throw new TypeError("A API de Cursos precisa oferecer a leitura do planejamento.");
  }
  const normalizedCourseId = courseIdOf(courseId);
  if (!COURSE_ID_PATTERN.test(normalizedCourseId)) throw new TypeError("Curso inválido.");

  let lastConflict = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      return await loadOnce(api, normalizedCourseId, includeFocuses);
    } catch (error) {
      if (!isRevisionConflict(error)) throw error;
      lastConflict = error;
    }
  }
  throw changedError(undefined, lastConflict);
}
