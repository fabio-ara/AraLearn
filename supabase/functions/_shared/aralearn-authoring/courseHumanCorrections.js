import { AuthoringApiError } from "./errors.js";
import { coverageAfterWrite } from "./courseLearnerPassTasks.js";
import { completeHumanContent, completeHumanExplanationContent } from "./courseFocalMaterialization.js";
import {
  executeTrustedCourseWrite,
  resolveHumanCourseContext
} from "./courseHumanTaskExecutor.js";
import { listExistingPartStudyUnits, resolveHumanSourceLinks, preserveMatchingSourceIdentities, reconcileHumanExplanation, EXPLANATION_SOURCE_OCCURRENCE_OPTIONS }
  from "./courseHumanMaterialization.js";
import { requireCourseSourceEvidence } from "../aralearn/runtime/domain/courseSources.js";
import { requireCoursePracticeAuthoring } from "../aralearn/runtime/domain/coursePracticeAuthoring.js";
import { requireBpmnAuthoring } from "../aralearn/runtime/resources/packages/bpmn-process/semantics.js";
import { validateCourseEntityContent } from
  "../aralearn/runtime/domain/courseEntities.js";
import { normalizeMicrosequenceExplanation } from "../aralearn/runtime/domain/courseExplanation.js";
import { canonicalAuthoringValue } from "../aralearn/runtime/domain/courseAuthoringBasis.js";
import { courseObservationTargets, normalizeCourseObservationCorrectionReferences, normalizeCourseObservationCorrection } from
  "../aralearn/runtime/domain/courseAnchoredAnnotations.js";
import { createHumanNavigation, buildHumanNavigationEnvelope } from "./courseHumanNavigation.js";
import { COURSE_AUTHORING_SHARED_REVIEW_GUIDANCE } from "./courseKnowledge.js";
import {
  decodeEvidenceDescription,
  practicesForEdit,
  unitRepresentationLosses,
  removedRepresentations,
  requiredRepresentations
} from "../aralearn/runtime/domain/courseDesignParameters.js";

function plainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function fail(code, message, status = 422) {
  throw new AuthoringApiError(status, code, message);
}

function withoutIdentity(value) {
  const copy = structuredClone(value ?? {});
  delete copy.id;
  delete copy.position;
  return copy;
}

function withoutTitle(value) {
  const copy = withoutIdentity(value);
  delete copy.title;
  return copy;
}

function correctionApplicationImpact(prepared, preparedExplanations) {
  const unitContentChanged = prepared.some(({ unit, content }) =>
    canonicalAuthoringValue(withoutIdentity(unit.studyUnit)) !== canonicalAuthoringValue(withoutIdentity(content)));
  const applicationInvalidated = prepared.some(({ unit, content }) =>
    canonicalAuthoringValue(withoutTitle(unit.studyUnit)) !== canonicalAuthoringValue(withoutTitle(content)));
  const explanationContentChanged = preparedExplanations.some(entry => entry.contentChanged);
  const contentChanged = unitContentChanged || explanationContentChanged;
  const sourceRequested = [...prepared, ...preparedExplanations].some(entry => entry.requestedSources !== undefined);
  const recorte = applicationInvalidated
    ? "unidades com conteúdo estrutural alterado"
    : contentChanged
    ? "conteúdo corrigido sem alteração estrutural da aplicação"
    : sourceRequested
    ? "somente vínculos de fontes"
    : "sem alteração de conteúdo";
  return {
    estado: applicationInvalidated ? "invalidada_por_conteudo" : "preservada",
    recorte,
    retomada: applicationInvalidated
      ? "Leia o conteúdo atual, verifique e reaplique as escolhas instrucionais sobre essa base e depois registre a inspeção."
      : "Leia o conteúdo atual e registre ou atualize a inspeção conforme o recorte."
  };
}

// O seletor posicional pertence à correção focal que relê os vínculos do alvo;
// as demais ferramentas reenviam a seleção completa sem essa autoridade.
function sourceLinkSelectorError(links, { allowed }) {
  const selected = (links ?? []).filter((link) => plainObject(link) && link.vinculo !== undefined);
  if (!selected.length) return null;
  if (!allowed) return "O seletor de vínculo pertence à correção focal de conteúdo.";
  return selected.some((link) => !Number.isSafeInteger(link.vinculo) ||
    link.vinculo < 1 || link.vinculo > 32)
    ? "O vínculo da fonte precisa ser uma posição inteira de 1 a 32." : null;
}

function validateCorrections(corrections, explanations, { allowSourceLinkSelector = false } = {}) {
  if (!Array.isArray(corrections) || corrections.length > 64 ||
      !Array.isArray(explanations) || explanations.length > 64 ||
      corrections.length + explanations.length < 1 || corrections.length + explanations.length > 64) {
    fail("invalid_human_corrections", "Informe de 1 a 64 correções focais.");
  }
  for (const [index, correction] of corrections.entries()) {
    if (!plainObject(correction) || !Object.hasOwn(correction, "unidade") ||
        !plainObject(correction.conteudo) ||
        correction.fontes != null && !Array.isArray(correction.fontes)) {
      fail("invalid_human_corrections", `A correção ${index + 1} é inválida.`);
    }
    const selectorError = sourceLinkSelectorError(correction.fontes, { allowed: allowSourceLinkSelector });
    if (selectorError) fail("invalid_human_corrections", `A correção ${index + 1} é inválida: ${selectorError}`);
    if ((correction.fontes ?? []).some((link) => !plainObject(link))) {
      fail("invalid_human_corrections", `A correção ${index + 1} tem um vínculo de fonte inválido.`);
    }
  }
  for (const explanation of explanations) {
    if (!plainObject(explanation) || !Object.hasOwn(explanation, "microssequencia") ||
        Object.keys(explanation).some((key) => !["microssequencia", "conteudo", "fontes", "reconciliacao"].includes(key)) ||
        explanation.fontes !== undefined && !Array.isArray(explanation.fontes)) {
      fail("invalid_human_explanation", "A correção da explicação precisa indicar microssequência, conteúdo e fontes pertinentes.");
    }
    try {
      normalizeMicrosequenceExplanation(completeHumanExplanationContent(explanation.conteudo, {
        microsequenceTitle: "Microssequência"
      }));
    }
    catch (error) { fail("invalid_human_explanation", error.message); }
    const selectorError = sourceLinkSelectorError(explanation.fontes, { allowed: allowSourceLinkSelector });
    if (selectorError) fail("invalid_human_explanation", `A explicação é inválida: ${selectorError}`);
    if ((explanation.fontes ?? []).some((link) => !plainObject(link) ||
      link.ocorrencias !== undefined && (!Array.isArray(link.ocorrencias) ||
        link.ocorrencias.some((occurrence) => !plainObject(occurrence) || occurrence.lugar !== "conteudo")))) {
      fail("invalid_human_explanation", "A ocorrência da explicação pertence somente ao conteúdo do apoio.");
    }
  }
}

function hasRepresentationRequirements(plan) {
  return (Array.isArray(plan?.evidenceRequirements) ? plan.evidenceRequirements : [])
    .some((item) => Boolean(decodeEvidenceDescription(item?.description).representacoes));
}

function requiredRepresentationsForDesign(plan, design) {
  const links = design?.targetPlanItems?.evidenceRequirementIds;
  if (!Array.isArray(links) || !links.length) return [];
  try {
    return requiredRepresentations(plan, links);
  } catch (error) {
    throw new AuthoringApiError(
      422,
      error?.code ?? "invalid_evidence_requirements",
      error?.message ?? "Releia o plano e os requisitos desta microssequência.",
      error?.details ?? null
    );
  }
}

function assertRepresentationsPreserved(removed, path, microsequence) {
  if (!removed.length) return;
  if (removed.some(gap => gap.revalidar)) {
    fail("practice_revalidation_required",
      "A atividade vinculada mudou de identidade ou de função. Preserve a prática ou reveja sua aplicação instrucional.");
  }
  const where = path === "explicacao" ? "na Explicação" : "nas unidades antes da resposta";
  const first = removed[0];
  const label = microsequence ? ` da microssequência “${microsequence}”` : "";
  const components = [...new Set(removed.map((gap) => gap.componente))];
  throw new AuthoringApiError(
    422,
    "missing_required_representation",
    `A correção não pode remover ${components.join(", ")} ${where}${label} para ensinar “${first.operacao}”. ` +
      "Mantenha os componentes exigidos pelo plano no conteúdo corrigido.",
    {
      path,
      errors: removed.map((gap) => ({ path: gap.percurso, rule: "required_representation" }))
    }
  );
}

async function loadCorrectionPlan({ adapter, principal, course, deadlineAt }) {
  if (typeof adapter.getCourseInstructionalPlan !== "function") return null;
  const plan = await adapter.getCourseInstructionalPlan({
    principal,
    courseId: course.id,
    expectedRevision: course.revision,
    recentLimit: 1,
    deadlineAt
  });
  const revision = Number(plan?.courseRevision);
  if (!plainObject(plan?.plan) || !Number.isSafeInteger(revision) || revision < 1) {
    fail("course_service_unavailable", "O planejamento do curso é inválido.", 503);
  }
  if (revision !== course.revision) {
    fail("course_revision_conflict", "O curso mudou; releia o conteúdo antes de corrigir.", 409);
  }
  return plan;
}

async function readDesignForRepresentations({
  adapter,
  principal,
  course,
  microsequenceId,
  deadlineAt,
  cache
}) {
  if (cache?.has(microsequenceId)) return cache.get(microsequenceId);
  if (typeof adapter.getCourseDesign !== "function") {
    throw new AuthoringApiError(
      503,
      "course_service_unavailable",
      "O desenho da microssequência precisa ser lido para preservar as representações exigidas pelo plano."
    );
  }
  const design = await adapter.getCourseDesign({
    principal,
    courseId: course.id,
    scopeKind: "didactic_microsequence",
    scopeRef: microsequenceId,
    childLimit: 1,
    childCursor: null,
    deadlineAt
  });
  cache?.set(microsequenceId, design);
  return design;
}

// Monta o estado que ficará gravado, inclusive os vizinhos não editados.
// A origem das práticas vem sempre da inspeção da revisão atual.
async function assertRequiredUnitRepresentations({
  adapter, principal, course, plan, upserts, deletes = [], focal = false, parents = [], deadlineAt, designCache
}) {
  const required = hasRepresentationRequirements(plan.plan);
  if (!required && !focal) return;
  const byId = new Map(upserts.map(row => [row.entityId, row]));
  const deleted = new Set(deletes.map(row => row.entityId));
  const unknown = new Set([...deleted, ...byId.keys()]);
  const affected = new Set(upserts.map(row => row.parentId));
  const checked = new Set();
  let entities;
  if (parents.some(row => affected.has(row.entityId))) {
    // Uma microssequência que o lote acabará de criar ainda não tem desenho.
    entities = await correctionEntities({ adapter, principal, course, deadlineAt });
    for (const { entityId } of parents) {
      if (!entities.some(row => row.entityType === "microsequence" && row.entityId === entityId)) {
        affected.delete(entityId);
      }
    }
  }
  const inspect = async microId => {
    const bySlot = await listExistingPartStudyUnits({
      adapter, principal,
      context: { course, part: { id: null, microsequences: [{ id: microId }] } },
      deadlineAt
    });
    checked.add(microId);
    const before = [];
    const after = [];
    const practices = new Map();
    for (const { item } of bySlot.values()) {
      if (microsequenceId(item) !== microId) continue;
      const unit = item.studyUnit;
      before.push(unit);
      unknown.delete(unit.id);
      practices.set(unit.id, practicesForEdit(item));
      const change = byId.get(unit.id);
      if (focal && change && change.position !== unit.position) {
        fail("invalid_course_entity_position", "A edição de conteúdo deve preservar a posição da unidade.");
      }
      if (!change && !deleted.has(unit.id)) after.push(unit);
    }
    if (!required) return;
    for (const row of upserts) if (row.parentId === microId) {
      after.push({ ...row.content, id: row.entityId, position: row.position });
    }
    const design = await readDesignForRepresentations({
      adapter, principal, course, microsequenceId: microId, deadlineAt, cache: designCache
    });
    const requirements = requiredRepresentationsForDesign(plan.plan, design);
    assertRepresentationsPreserved(
      unitRepresentationLosses(requirements, before, after, practices), "unidades",
      design?.scopeContext?.current?.label ?? microId
    );
  };
  for (const id of affected) await inspect(id);
  if (focal && unknown.size) fail("invalid_course_command", "A unidade não pertence à microssequência indicada.");
  // A exclusão só traz o ID. Uma inserção também pode ser a transferência
  // de uma unidade já existente. Confira a origem antes de aceitar o lote.
  if (unknown.size) {
    entities ??= await correctionEntities({ adapter, principal, course, deadlineAt });
    for (const row of entities) {
      if (row.entityType === "study_unit" && unknown.has(row.entityId) && !checked.has(row.parentId)) {
        await inspect(row.parentId);
      }
    }
  }
}

// Tanto o aceite focal quanto a composição estrutural passam pela mesma
// verificação. A RPC decide conflitos e reenvios de uma revisão já gravada.
export async function checkAssistedUnitCommit({ adapter, principal, courseId, value, deadlineAt }) {
  const units = row => row.entityType === "study_unit";
  const upserts = value.upserts.filter(units);
  const deletes = value.deletes.filter(units);
  if (!upserts.length && !deletes.length) return;
  const plan = await adapter.getCourseInstructionalPlan({ principal, courseId, deadlineAt });
  if (plan.courseRevision !== value.expectedRevision) return;
  const course = { id: courseId, revision: value.expectedRevision };
  await assertRequiredUnitRepresentations({
    adapter, principal, course, plan, upserts, deletes, focal: value.expectedStudyUnitVersion != null,
    parents: value.upserts.filter(row => row.entityType === "microsequence"), deadlineAt
  });
}

async function correctionEntities({ adapter, principal, course, deadlineAt }) {
  const entities = [];
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const result = await adapter.listCourseEntities({ principal, courseId: course.id,
      expectedRevision: course.revision, limit: 200, afterEntityType: cursor?.entityType ?? null,
      afterEntityId: cursor?.entityId ?? null, deadlineAt });
    if (!result || !Array.isArray(result.items)) fail("course_service_unavailable", "A leitura da explicação está incompleta; releia o recorte.", 503);
    entities.push(...result.items);
    if (!result.hasMore) break;
    if (!result.nextCursor || page === 99) fail("course_service_unavailable", "A leitura da explicação está incompleta; releia o recorte.", 503);
    cursor = result.nextCursor;
  }
  return entities;
}

async function loadExplanationCorrections({ adapter, principal, course, explanations, deadlineAt,
  designCache = new Map() }) {
  if (!explanations.length) return [];
  const entities = await correctionEntities({ adapter, principal, course, deadlineAt });
  const seen = new Set();
  return await Promise.all(explanations.map(async (entry) => {
    const context = await resolveHumanCourseContext({ adapter, principal, course: course.title,
      microsequence: entry.microssequencia, deadlineAt });
    const entity = entities.find((row) => row.entityType === "microsequence" && row.entityId === context.microsequence.id);
    if (context.course.revision !== course.revision || !entity) fail("course_revision_conflict", "O curso mudou; releia a explicação antes de corrigir.", 409);
    if (seen.has(entity.entityId)) fail("invalid_human_explanation", "Uma correção não pode repetir a mesma explicação.");
    seen.add(entity.entityId);
    const currentSupport = entity.content?.explanation
      ? normalizeMicrosequenceExplanation(entity.content.explanation)
      : null;
    const proposal = completeHumanExplanationContent(entry.conteudo, {
      current: currentSupport,
      microsequenceTitle: context.microsequence.title
    });
    try { requireBpmnAuthoring(normalizeMicrosequenceExplanation(proposal)); }
    catch (error) {
      throw new AuthoringApiError(422, error.code ?? "invalid_human_explanation", error.message, error.details);
    }
    const support = await reconcileHumanExplanation(proposal, entry.reconciliacao, context);
    if (entry.reconciliacao === undefined && currentSupport?.reconciliation &&
        canonicalAuthoringValue({ title: support.title, content: support.content }) ===
        canonicalAuthoringValue({ title: currentSupport.title, content: currentSupport.content })) {
      // A source-only write preserves the existing declaration literally; an
      // edited document never inherits a declaration for another text.
      support.reconciliation = structuredClone(currentSupport.reconciliation);
    }
    const content = { ...structuredClone(entity.content), explanation: support };
    const microId = context.microsequence?.id ?? entity.entityId;
    if (hasRepresentationRequirements(context.plan?.plan)) {
      const design = await readDesignForRepresentations({
        adapter,
        principal,
        course: context.course,
        microsequenceId: microId,
        deadlineAt,
        cache: designCache
      });
      const requirements = requiredRepresentationsForDesign(context.plan.plan, design)
        .filter((requirement) => Array.isArray(requirement.explicacao) && requirement.explicacao.length);
      if (requirements.length) {
        const microTitle = context.microsequence?.title ?? currentSupport?.title ?? microId;
        assertRepresentationsPreserved(
          removedRepresentations(requirements, "explicacao",
            currentSupport ? [currentSupport] : [], [support]),
          "explicacao",
          microTitle
        );
      }
    }
    const page = await adapter.getCourseSources({ principal, courseId: course.id, expectedRevision: course.revision,
      mode: "target", sourceId: null, targetKind: "microsequence_explanation", targetId: entity.entityId,
      cursor: null, limit: 1, deadlineAt });
    const currentLinks = page.items?.[0]?.sourceLinks ?? [];
    return { entity, content, support, contentChanged: !currentSupport ||
      canonicalAuthoringValue({ title: support.title, content: support.content }) !==
      canonicalAuthoringValue({ title: currentSupport.title, content: currentSupport.content }), currentLinks,
      sourceLinks: entry.fontes === undefined ? currentLinks : null, requestedSources: entry.fontes };
  }));
}

function microsequenceId(item) {
  const id = item?.curriculumPath?.didacticMicrosequence?.id ??
    item?.didacticMicrosequenceId ?? item?.microsequenceId;
  if (typeof id !== "string" || !id) {
    fail("course_service_unavailable", "A unidade de estudo não informa sua microssequência.", 503);
  }
  return id;
}

async function currentSourceLinks({ adapter, principal, course, unit, deadlineAt }) {
  const page = await adapter.getCourseSources({
    principal,
    courseId: course.id,
    expectedRevision: course.revision,
    mode: "target",
    sourceId: null,
    targetKind: "study_unit",
    targetId: unit.studyUnit.id,
    cursor: null,
    limit: 1,
    deadlineAt
  });
  const current = Array.isArray(page?.items) && page.items.length === 1
    ? page.items[0]
    : null;
  return Array.isArray(current?.sourceLinks) ? structuredClone(current.sourceLinks) : [];
}

async function loadCorrectionState({
  adapter,
  principal,
  course,
  corrections,
  explanations,
  observations,
  deadlineAt
}) {
  const resolved = await resolveHumanCourseContext({
    adapter,
    principal,
    course,
    studyUnits: corrections.map(({ unidade }) => unidade),
    deadlineAt
  });
  const prepared = await Promise.all(corrections.map(async (correction, index) => {
    const unit = resolved.studyUnits[index];
    const currentLinks = await currentSourceLinks({
      adapter,
      principal,
      course: resolved.course,
      unit,
      deadlineAt
    });
    const sourceLinks = correction.fontes === undefined ? currentLinks : null;
    const candidate = {
      ...correction.conteudo,
      id: unit.studyUnit.id,
      position: unit.studyUnit.position
    };
    const validation = validateCourseEntityContent("study_unit", candidate);
    if (!validation.valid) {
      fail(
        "invalid_human_study_unit",
        `A correção da unidade de estudo ${index + 1} é inválida: ${validation.errors.join(" ")}`
      );
    }
    const currentRole = unit.studyUnit?.role;
    try { requireBpmnAuthoring(validation.normalized); }
    catch (error) { throw new AuthoringApiError(422, error.code, error.message, error.details); }
    try { requireCoursePracticeAuthoring(validation.normalized, unit.studyUnit); }
    catch (error) { fail(error.code, error.message); }
    if (!new Set(["theory", "practice"]).has(currentRole)) {
      fail(
        "course_service_unavailable",
        "A unidade de estudo não informa sua função instrucional corrente.",
        503
      );
    }
    if (validation.normalized.role !== currentRole) {
      fail(
        "invalid_human_study_unit",
        "Uma correção focal não pode mudar a função instrucional da unidade de estudo; " +
          "rematerialize a parte para redistribuir teoria e prática."
      );
    }
    const content = structuredClone(validation.normalized);
    delete content.id;
    delete content.position;
    return { unit, content, currentLinks, sourceLinks, requestedSources: correction.fontes };
  }));
  const plan = corrections.length
    ? await loadCorrectionPlan({ adapter, principal, course: resolved.course, deadlineAt })
    : null;
  const representationDesigns = new Map();
  if (plan) {
    await assertRequiredUnitRepresentations({
      adapter,
      principal,
      course: resolved.course,
      plan,
      upserts: prepared.map(({ unit, content }) => ({
        entityId: unit.studyUnit.id, parentId: microsequenceId(unit), position: unit.studyUnit.position, content
      })),
      deadlineAt,
      designCache: representationDesigns
    });
  }
  const preparedExplanations = await loadExplanationCorrections({ adapter, principal,
    course: resolved.course, explanations, deadlineAt, designCache: representationDesigns });
  const applicationImpact = correctionApplicationImpact(prepared, preparedExplanations);
  const targets = [...prepared.map(({ unit }) => ({ targetKind: "study_unit", targetId: unit.studyUnit.id })),
    ...preparedExplanations.map(({ entity }) => ({ targetKind: "microsequence_explanation", targetId: entity.entityId }))];
  const pendingObservations = await readPendingObservations({ adapter, principal, course: resolved.course, targets, deadlineAt });
  for (const reference of observations) {
    if (!targets.some((target) => target.targetKind === reference.targetKind && target.targetId === reference.targetId)) {
      fail("invalid_course_observation_correction", "A observação indicada não pertence ao recorte corrigido.");
    }
    if (!pendingObservations.some((annotation) => matchesPendingIncidence(annotation, reference))) {
      fail("course_observation_version_conflict", "A observação mudou; releia a fila antes de corrigir a versão indicada.", 409);
    }
  }
  return { ...resolved, prepared, preparedExplanations, pendingObservations, applicationImpact };
}

function hasPendingTarget(annotation, targetKind, targetId) {
  return courseObservationTargets(annotation).some(target => target.kind === targetKind &&
    target.id === targetId && target.state === "pending");
}

function matchesPendingIncidence(annotation, reference) {
  return annotation.annotationId === reference.annotationId &&
    annotation.annotationVersion === reference.annotationVersion &&
    hasPendingTarget(annotation, reference.targetKind, reference.targetId);
}

async function readPendingObservations({ adapter, principal, course, targets, deadlineAt }) {
  if (typeof adapter.getCourseAnchoredAnnotations !== "function") {
    fail("course_service_unavailable", "A fila de observações precisa ser lida antes da correção.", 503);
  }
  const result = new Map();
  const unique = new Map(targets.map((target) => [`${target.targetKind}\0${target.targetId}`, target]));
  let annotationSetVersion = null;
  for (const { targetKind, targetId } of unique.values()) {
    let cursor = null;
    const cursors = new Set();
    for (let pageIndex = 0; pageIndex < 32; pageIndex += 1) {
      const page = await adapter.getCourseAnchoredAnnotations({ principal, courseId: course.id,
        expectedCourseRevision: course.revision, annotationSetVersion, cursor, limit: 24, deadlineAt,
        query: { mode: "target", origins: ["author"], channels: [], states: ["open", "considered"], categories: [],
          includeUncategorized: true, subjectIds: [], hierarchy: { target: { kind: targetKind, id: targetId }, includeDescendants: false }, annotationId: null } });
      if (!Array.isArray(page?.items) || page.items.some((entry) => entry.provenance?.origin !== "author" ||
          !["open", "considered"].includes(entry.state) || !hasPendingTarget(entry, targetKind, targetId)) ||
          annotationSetVersion !== null && page.annotationSetVersion !== annotationSetVersion) {
        fail("course_service_unavailable", "A fila de observações está incompleta; releia o recorte.", 503);
      }
      for (const entry of page.items) {
        const previous = result.get(entry.annotationId);
        if (previous && canonicalAuthoringValue(previous) !== canonicalAuthoringValue(entry)) {
          fail("course_service_unavailable", "A observação mudou entre os alvos; releia o recorte.", 503);
        }
        result.set(entry.annotationId, entry);
      }
      annotationSetVersion = page.annotationSetVersion;
      if (!page.hasMore) break;
      if (!page.nextCursor || cursors.has(page.nextCursor) || pageIndex === 31) {
        fail("course_service_unavailable", "A fila de observações perdeu o ponto de leitura.", 503);
      }
      cursor = page.nextCursor;
      cursors.add(cursor);
    }
  }
  return [...result.values()];
}

function correctionUncertain(courseId, requestId) {
  throw new AuthoringApiError(409, "course_write_uncertain", "A correção ainda precisa ser reconciliada pela mesma tentativa; conserve a fila e o conteúdo salvo.",
    { requestId, targetCourseId: courseId, operation: "course_observation_correction" });
}

async function confirmPersistedObservationCorrection({ adapter, principal, courseId, requestId, deadlineAt }) {
  let receipt = normalizeCourseObservationCorrection(await adapter.getCourseObservationCorrection({ principal, courseId, requestId, deadlineAt }));
  if (receipt.status !== "persisted" || receipt.courseId !== courseId || receipt.requestId !== requestId) correctionUncertain(courseId, requestId);
  const course = await adapter.getCourse({ principal, courseId, includeOutline: false, deadlineAt });
  const revision = Number(course?.revision ?? course?.courseRevision);
  if (course?.courseId !== courseId || !Number.isSafeInteger(revision) || revision < 1) correctionUncertain(courseId, requestId);
  // Releitura real do conteúdo e dos vínculos, inclusive na retomada. O hash
  // opaco do recibo não substitui a leitura do objeto e da fila pelo canal.
  const targets = new Map(receipt.observations.map((reference) => [`${reference.targetKind}\0${reference.targetId}`, reference]));
  const seenTargets = new Set();
  let cursor = null;
  const cursors = new Set();
  for (let index = 0; index < 100; index += 1) {
    const page = await adapter.listCourseEntities({ principal, courseId, expectedRevision: revision, limit: 200,
      afterEntityType: cursor?.entityType ?? null, afterEntityId: cursor?.entityId ?? null, deadlineAt });
    if (!Array.isArray(page?.items)) correctionUncertain(courseId, requestId);
    for (const entity of page.items) {
      const kind = entity.entityType === "microsequence" ? "microsequence_explanation" : entity.entityType;
      const key = `${kind}\0${entity.entityId}`;
      if (!targets.has(key) || !plainObject(entity.content)) continue;
      await adapter.getCourseSources({ principal, courseId, expectedRevision: revision, mode: "target", sourceId: null,
        targetKind: kind, targetId: entity.entityId, cursor: null, limit: 1, deadlineAt });
      seenTargets.add(key);
    }
    if (!page.hasMore) break;
    const key = JSON.stringify(page.nextCursor);
    if (!page.nextCursor || cursors.has(key) || index === 99) correctionUncertain(courseId, requestId);
    cursor = page.nextCursor;
    cursors.add(key);
  }
  const pending = await readPendingObservations({ adapter, principal, course: { id: courseId, revision }, targets: [...targets.values()], deadlineAt });
  receipt = normalizeCourseObservationCorrection(await adapter.getCourseObservationCorrection({ principal, courseId, requestId, deadlineAt }));
  if (receipt.status !== "persisted" || receipt.courseId !== courseId || receipt.requestId !== requestId) correctionUncertain(courseId, requestId);
  const confirmations = receipt.observations.filter((entry) => entry.changed && !entry.confirmed &&
    entry.currentEffectHash === entry.effectHash && seenTargets.has(`${entry.targetKind}\0${entry.targetId}`) &&
    pending.some((annotation) => matchesPendingIncidence(annotation, entry)))
    .map(({ annotationId, annotationVersion, targetKind, targetId, effectHash }) =>
      ({ annotationId, annotationVersion, targetKind, targetId, effectHash }));
  if (!confirmations.length) return { receipt, pendingObservationCount: pending.length };
  const confirmed = normalizeCourseObservationCorrection(await adapter.confirmCourseObservationCorrection({ principal, courseId, requestId, confirmations, deadlineAt }));
  if (confirmed.status !== "persisted" || confirmed.courseId !== courseId || confirmed.requestId !== requestId) correctionUncertain(courseId, requestId);
  return { receipt: confirmed, pendingObservationCount: pending.length };
}

export async function resumeHumanCourseObservationCorrection({ adapter, principal, courseId, requestId, deadlineAt = null }) {
  try {
    const { receipt, pendingObservationCount } = await confirmPersistedObservationCorrection({ adapter, principal, courseId, requestId, deadlineAt });
    const confirmed = receipt.observations.filter((entry) => entry.confirmed).length;
    const targets = [...new Map(receipt.observations.map(entry => [`${entry.targetKind}\0${entry.targetId}`,
      { kind: entry.targetKind, id: entry.targetId }])).values()];
    const links = targets.map(target => createHumanNavigation(adapter, { courseId, relation: "content", target }));
    return { result: `Reconciliada a correção salva. ${pendingObservationCount} observações aguardam decisão humana no recorte.`,
      ...buildHumanNavigationEnvelope(links[0], links.slice(1), {
        nextDecision: "Leia o conteúdo corrigido e decida sobre as observações pendentes. " + COURSE_AUTHORING_SHARED_REVIEW_GUIDANCE }),
      context: { correctionRequestId: requestId, confirmedObservationCount: confirmed, pendingObservationCount } };
  } catch (error) {
    if (error instanceof AuthoringApiError && [401, 403, 404].includes(error.status)) throw error;
    throw new AuthoringApiError(409, "course_write_uncertain", "A retomada ainda não confirmou o resultado; conserve a mesma tentativa.",
      { requestId, targetCourseId: courseId, operation: "course_observation_correction" });
  }
}

// O resolver de fontes aceita somente os campos públicos do vínculo; o seletor
// posicional `vinculo` é metadado da correção e não segue para a materialização.
function withoutSourceLinkSelectors(requested) {
  return requested.map((entry) => {
    if (!plainObject(entry)) return entry;
    const rest = { ...entry };
    delete rest.vinculo;
    return rest;
  });
}

export async function applyHumanCourseCorrections({
  adapter,
  principal,
  course,
  corrections = [],
  explanations = [],
  observations = [],
  deadlineAt = null,
  allowSourceLinkSelector = false
}) {
  corrections = corrections.map(entry => ({ ...entry, conteudo: completeHumanContent(entry.conteudo) }));
  explanations = explanations.map(entry => ({ ...entry, conteudo: completeHumanContent(entry.conteudo, { explanation: true }) }));
  validateCorrections(corrections, explanations, { allowSourceLinkSelector });
  try { observations = normalizeCourseObservationCorrectionReferences(observations); }
  catch (error) { fail(error.code ?? "invalid_course_observation_correction", error.message); }
  let correctedCourseId = null;
  let correctedStudyUnits = [];
  let correctedExplanations = [];
  let pendingObservationCount = 0;
  let applicationImpact = null;
  // A posição do vínculo é lida no carregamento: uma recarga automática poderia
  // reordenar a lista e reaplicar a mesma posição a outro vínculo da mesma fonte.
  const positionalSelection = [...corrections, ...explanations].some(({ fontes }) =>
    (fontes ?? []).some((link) => plainObject(link) && link.vinculo !== undefined));
  const receipt = await executeTrustedCourseWrite({
    load: async () => {
      const state = await loadCorrectionState({
        adapter,
        principal,
        course,
        corrections,
        explanations,
        observations,
        deadlineAt
      });
      correctedCourseId = state.course.id;
      correctedStudyUnits = state.prepared.map(({ unit, content }) => ({ id: unit.studyUnit.id, title: content.title }));
      correctedExplanations = state.preparedExplanations.map(({ entity, support }) => ({
        id: entity.entityId, title: support.title
      }));
      pendingObservationCount = state.pendingObservations.length;
      applicationImpact = state.applicationImpact;
      return state;
    },
    async build(state, { newId }) {
      const sourceCache = new Map();
      const applications = await Promise.all(state.prepared.map(async (entry, index) => ({
        studyUnitId: entry.unit.studyUnit.id,
        ...(entry.requestedSources === undefined ? {} : { replaceExisting: true }),
        sourceLinks: entry.sourceLinks ?? preserveMatchingSourceIdentities(await resolveHumanSourceLinks({
          adapter, principal, courseContext: state, requested: withoutSourceLinkSelectors(entry.requestedSources),
          content: entry.content, newId, identityPrefix: `correction:${index}:source-link`,
          deadlineAt, sourceCache, allowMissingOccurrences: true
        }), entry.currentLinks, entry.requestedSources)
      })));
      applications.push(...await Promise.all(state.preparedExplanations.map(async (entry, index) => ({
        targetKind: "microsequence_explanation", targetId: entry.entity.entityId,
        ...(entry.requestedSources === undefined ? {} : { replaceExisting: true }),
        sourceLinks: entry.sourceLinks ?? preserveMatchingSourceIdentities(await resolveHumanSourceLinks({ adapter, principal, courseContext: state,
          requested: withoutSourceLinkSelectors(entry.requestedSources), content: entry.support, newId,
          options: EXPLANATION_SOURCE_OCCURRENCE_OPTIONS,
          identityPrefix: `explanation-correction:${index}`, deadlineAt, sourceCache, allowMissingOccurrences: true }), entry.currentLinks, entry.requestedSources)
      }))));
      for (const application of applications.filter(item => item.replaceExisting)) {
        for (const link of application.sourceLinks) {
          requireCourseSourceEvidence(link, [...sourceCache.values()].find(source => source.sourceId === link.sourceId));
        }
      }
      const contextualApplication = principal.authenticationKind === "application" &&
        state.prepared.length === 1 && !state.preparedExplanations.length;
      return {
        principal,
        courseId: state.course.id,
        expectedRevision: state.course.revision,
        ...(contextualApplication
          ? {
            expectedStudyUnitVersion: Number(state.prepared[0].unit.version),
            applicationOrigin: "provider_assistance"
          }
          : {}),
        upserts: [...state.prepared.map(({ unit, content }) => ({
          entityType: "study_unit",
          entityId: unit.studyUnit.id,
          parentType: "microsequence",
          parentId: microsequenceId(unit),
          position: unit.studyUnit.position,
          content
        })), ...state.preparedExplanations.map(({ entity, content }) => ({
          entityType: "microsequence", entityId: entity.entityId, parentType: entity.parentType,
          parentId: entity.parentId, position: entity.position, content
        }))],
        deletes: [],
        sourceAttributionApplications: applications,
        ...(observations.length ? { observations } : {}),
        deadlineAt
      };
    },
    commit: async ({ requestId, ...request }) => {
      if (!observations.length) return adapter.commitCourseComposition({ ...request, requestId });
      const correction = { ...request };
      delete correction.deletes;
      await adapter.commitCourseObservationCorrections({ ...correction, requestId });
      const confirmed = await confirmPersistedObservationCorrection({ adapter, principal, courseId: request.courseId, requestId, deadlineAt });
      pendingObservationCount = confirmed.pendingObservationCount;
      return confirmed.receipt;
    },
    ...(observations.length ? { maxCasRetries: 0, operation: "course_observation_correction",
      reconcile: async ({ request }) => {
        const confirmed = await confirmPersistedObservationCorrection({
          adapter, principal, courseId: request.courseId, requestId: request.requestId, deadlineAt });
        pendingObservationCount = confirmed.pendingObservationCount;
        return { status: "confirmed", result: confirmed.receipt };
      } } : positionalSelection ? { maxCasRetries: 0 } : {})
  });
  const unitLinks = correctedStudyUnits.map(({ id, title }) => createHumanNavigation(adapter,
    { courseId: correctedCourseId, relation: "content", target: { kind: "study_unit", id }, label: title }));
  const supportLinks = correctedExplanations.map(({ id, title }) => createHumanNavigation(adapter,
    { courseId: correctedCourseId, relation: "content", target: { kind: "microsequence_explanation", id }, label: title }));
  const links = [...unitLinks, ...supportLinks];
  const explanationLinks = correctedExplanations.map(({ title }, index) => ({ titulo: title, deepLink: supportLinks[index]?.url ?? null }));
  const baseResult = explanations.length ? "Corrigi o conteúdo e as explicações indicados; a revisão humana afetada precisa ser atualizada."
    : corrections.length === 1
    ? "A correção foi aplicada à unidade de estudo afetada."
    : `As ${corrections.length} correções coerentes foram aplicadas às unidades de estudo afetadas.`;
  return {
    result: applicationImpact.estado === "invalidada_por_conteudo"
      ? `${baseResult} A aplicação instrucional afetada precisa ser verificada e reaplicada sobre o conteúdo atual antes da inspeção.`
      : baseResult,
    ...buildHumanNavigationEnvelope(links[0], links.slice(1), {
      nextDecision: (applicationImpact.estado === "invalidada_por_conteudo"
        ? "Leia o conteúdo atual, verifique e reaplique as escolhas instrucionais sobre essa base e depois registre a inspeção; decida também sobre as observações pendentes."
        : "Leia o conteúdo corrigido e decida sobre as observações pendentes.") + " " + COURSE_AUTHORING_SHARED_REVIEW_GUIDANCE }),
    context: {
      correctionCount: corrections.length,
      ...await coverageAfterWrite({ adapter, principal, courseId: correctedCourseId, deadlineAt }),
      explanationCorrectionCount: explanations.length,
      aplicacaoInstrucional: applicationImpact,
      ...(explanationLinks.length ? { explicacoes: explanationLinks } : {}),
      ...(observations.length ? { correctionRequestId: receipt.requestId,
        confirmedObservationCount: receipt.observations.filter((entry) => entry.confirmed).length,
        pendingObservationCount }
        : { pendingObservationCount }),
      sourceMode: [...corrections, ...explanations].some(({ fontes }) => fontes !== undefined)
        ? "explicit"
        : "preserved"
    }
  };
}
