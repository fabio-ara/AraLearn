import { componentIndex } from "../resources/catalog/resourceCatalog.js";

function refs(contents) {
  return new Set(contents.flatMap(item => (item?.content ?? []).map(value =>
    value.package + "@" + value.version)));
}

function microsequence(project, courseId, id) {
  return project?.courses?.find(course => course.id === courseId)?.modules
    ?.flatMap(module => module.lessons).flatMap(lesson => lesson.microsequences)
    .find(micro => micro.id === id);
}

// Derive the reminder from the approved content and registered capabilities.
// Neither the student's conversation nor provider output becomes an instruction.
export function newStudySupports(before, after) {
  const old = refs(before);
  const current = refs(after);
  return componentIndex().filter(row => current.has(row.referencia) && !old.has(row.referencia))
    .map(row => row.referencia);
}

export function addedUnitSupports(project, value) {
  const before = microsequence(project, value.courseId, value.didacticMicrosequenceId)
    ?.studyUnits.find(unit => unit.id === value.studyUnitId);
  return before ? newStudySupports([before], [value.studyUnit]) : [];
}

export function addedSequenceSupports(value) {
  if (value.scope !== "didactic_microsequence") return [];
  const args = [value.courseId, value.selection?.microsequenceId];
  const original = microsequence(value.originalProject, ...args);
  const updated = microsequence(value.proposedProject, ...args);
  return original && updated ? newStudySupports(original.studyUnits, updated.studyUnits) : [];
}

const reason = "Recurso incorporado durante o estudo por confirmação da pessoa titular.";

// Content already has its own definitive receipt. A failed second CAS can
// never cause a replay of the student's edit or overwrite concurrent work.
export async function rememberStudySupports({ controller, courseId, microsequenceId, revision,
  references, chapter = false, requestId }) {
  const unchanged = { revision, guidancePending: false };
  if (!references?.length) return unchanged;
  const pending = { revision, guidancePending: true };
  const scope = { kind: "didactic_microsequence", ref: microsequenceId };
  try {
    const additions = componentIndex().filter(row => references.includes(row.referencia));
    if (!additions.length) return unchanged;
    const design = await controller.loadCourseDesign(courseId, { scope, limit: 1 });
    if (design.courseRevision !== revision || design.courseId !== courseId ||
        design.scopeContext.current.ref !== scope.ref || design.scopeContext.current.kind !== scope.kind) return pending;
    const local = design.guidance.localAssignment;
    if (local && (local.origin !== "automatic" || local.reason !== reason)) return pending;
    const prefix = chapter ? "Na Explicação" : "Nas unidades";
    const lines = (local?.guidance ?? "").split("\n").filter(Boolean);
    for (const row of additions) {
      const line = prefix + ", preserve a função de " + row.referencia + " enquanto pertinente ao objetivo. " +
        row.finalidade + " Verifique a leitura no material atual antes de substituir.";
      if (!lines.includes(line)) lines.push(line);
    }
    const guidance = lines.join("\n");
    if (guidance === local?.guidance) return unchanged;
    if (new TextEncoder().encode(guidance).length > 8192) return pending;
    const result = await controller.api.mutateCourseDesign({
      courseId, requestId: requestId(), expectedRevision: revision,
      designCommand: { type: "set_guidance", scope, origin: "automatic", reason, guidance }
    });
    if (result.courseId !== courseId || !Number.isSafeInteger(result.courseRevision) ||
        result.courseRevision < revision) return pending;
    return { revision: result.courseRevision, guidancePending: false };
  } catch {
    return pending;
  }
}
