import { UUID_PATTERN } from "./identifiers.js";

const targetKinds = new Set(["module", "lesson", "didactic_microsequence", "microsequence_explanation", "study_unit"]);

export function buildCourseStudyRoute(entityPath, { target = null, revision = null } = {}) {
  if (!Array.isArray(entityPath) || entityPath.length < 1 || entityPath.length > 5 ||
      !UUID_PATTERN.test(String(entityPath[0] || "")) || entityPath.some((id) =>
        typeof id !== "string" || !id || id !== id.trim() || [...id].length > 240 ||
        new TextEncoder().encode(id).byteLength > 960 || [...id].some((character) =>
          character.codePointAt(0) < 32 ||
          character.codePointAt(0) >= 127 && character.codePointAt(0) <= 159))) {
    throw new TypeError("Caminho de Estudo inválido.");
  }
  const query = new URLSearchParams();
  if (target !== null) {
    if (entityPath.length !== 1 || !targetKinds.has(target.kind) ||
        Object.keys(target).sort().join(",") !== "id,kind") throw new TypeError("Alvo de Estudo inválido.");
    buildCourseStudyRoute([entityPath[0], target.id]);
    query.set("alvo", target.kind);
    query.set("id", target.id);
  }
  if (revision !== null) {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new TypeError("Revisão de Estudo inválida.");
    query.set("revisao", String(revision));
  }
  return `#/estudo/${entityPath.map(encodeURIComponent).join("/")}${query.size ? "?" + query : ""}`;
}

export function parseStudyDestination(hash) {
  if (typeof hash !== "string" || !hash.startsWith("#/estudo/")) return null;
  try {
    const [path, search] = hash.slice("#/estudo/".length).split("?");
    const entityPath = path.split("/").map(decodeURIComponent);
    const query = new URLSearchParams(search);
    const target = query.has("alvo") ? { kind: query.get("alvo"), id: query.get("id") } : null;
    const revision = query.has("revisao") ? Number(query.get("revisao")) : null;
    if (buildCourseStudyRoute(entityPath, { target, revision }) !== hash) return null;
    return { entityPath, target, revision };
  } catch { return null; }
}

export function parseCourseStudyRoute(hash) {
  return parseStudyDestination(hash)?.entityPath ?? null;
}

// Os links do assistente identificam um objeto. O caminho só é conhecido
// depois de carregar a árvore disponível para esta pessoa.
export function resolveStudyDestination(destination, course, revision) {
  const { entityPath, target } = destination;
  if (course?.id !== entityPath[0] || destination.revision !== null && destination.revision !== revision) return null;
  const children = ["modules", "lessons", "microsequences", "studyUnits"];
  const kinds = ["module", "lesson", "didactic_microsequence", "study_unit"];
  const matches = [];
  function visit(parent, path) {
    const depth = path.length - 1;
    if (target ? target.id === parent.id && (target.kind === kinds[depth - 1] ||
        target.kind === "microsequence_explanation" && depth === 3 && parent.explanation)
      : path.length === entityPath.length) {
      matches.push(path);
      return;
    }
    if (depth === children.length) return;
    for (const child of parent[children[depth]] ?? []) {
      if (target || entityPath[depth + 1] === child.id) visit(child, [...path, child.id]);
    }
  }
  visit(course, [course.id]);
  return matches.length === 1 ? matches[0] : null;
}
