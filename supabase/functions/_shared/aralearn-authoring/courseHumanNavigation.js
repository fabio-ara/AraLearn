import { buildCourseStudyRoute, parseStudyDestination } from "../aralearn/runtime/domain/courseStudyRoute.js";

const DESTINATIONS = Object.freeze({
  content: { label: "Abrir no Estudo", nextDecision: "Leia o conteúdo indicado antes de decidir o próximo passo." }
});

export function normalizeHumanNavigation(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !["relation", "target", "label", "url"].every(key => Object.hasOwn(value, key)) ||
      Object.keys(value).some(key => !["relation", "target", "label", "url", "revision"].includes(key)) ||
      typeof value.label !== "string" || !value.label.trim() || value.label.length > 300 ||
      typeof value.url !== "string" || value.url.length > 4096) {
    throw new TypeError("O destino humano é inválido.");
  }
  let url;
  try { url = new URL(value.url); } catch { throw new TypeError("A URL de navegação é inválida."); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new TypeError("A URL de navegação é inválida.");
  }
  const route = parseStudyDestination(url.hash);
  if (!route || value.relation !== "content" || buildCourseStudyRoute([route.entityPath[0]], value) !== url.hash) {
    throw new TypeError("A relação e o alvo discordam da rota de navegação.");
  }
  return Object.freeze({ relation: value.relation, target: route.target, label: value.label,
    url: value.url, ...(route.revision == null ? {} : { revision: route.revision }) });
}

export function normalizeHumanNavigationEnvelope({ deepLink, links = [] }) {
  if (!Array.isArray(links) || !(deepLink === null || typeof deepLink === "string")) {
    throw new TypeError("Os destinos da tarefa são inválidos.");
  }
  const normalized = links.map(normalizeHumanNavigation);
  if ((normalized[0]?.url ?? null) !== deepLink) {
    throw new TypeError("O destino principal precisa corresponder ao primeiro link tipado.");
  }
  return { deepLink, links: normalized };
}

export function createHumanNavigation(adapter, { courseId, relation, target = null, revision = null, label = null }) {
  if (relation !== "content" || ["authoring_part", "topic", "anchored_annotation", "course_source"].includes(target?.kind)) return null;
  const hash = buildCourseStudyRoute([courseId], { target, revision });
  if (!adapter.publicAppUrl) return null;
  const base = String(adapter.publicAppUrl).replace(/\/+$/u, "");
  return normalizeHumanNavigation({ relation, target, label: label || DESTINATIONS[relation].label,
    url: `${base}/${hash}`, ...(revision == null ? {} : { revision }) });
}

export function buildHumanNavigationEnvelope(primary, related = [], { nextDecision } = {}) {
  const links = [primary, ...related].filter(Boolean).map(normalizeHumanNavigation);
  return { deepLink: links[0]?.url ?? null, links,
    nextDecision: nextDecision === undefined && primary ? DESTINATIONS[primary.relation].nextDecision : nextDecision ?? null };
}
