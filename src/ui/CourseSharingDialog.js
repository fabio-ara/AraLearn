import { createUuid, UUID_PATTERN } from "../domain/identifiers.js";
import { publicErrorMessage } from "./publicErrorMessage.js";
import { renderUiIcon } from "./renderUiIcons.js";

const PEOPLE_CONTRACT = "aralearn.course-people.v3";
const COURSE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const DIRECTORY_PAGE_SIZE = 10;
const FILTER_DEBOUNCE_MS = 250;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/u;

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function clone(value) {
  return structuredClone(value);
}

function normalizeUsername(value, { required = true } = {}) {
  const raw = text(value).replace(/^@+/u, "").toLowerCase();
  if (!raw) {
    if (required) throw new TypeError("O identificador da pessoa é inválido.");
    return "";
  }
  if (raw.length > 80) throw new TypeError("O identificador da pessoa é inválido.");
  for (const character of raw) {
    const code = character.codePointAt(0);
    if (/\s/u.test(character) || code < 32 || code === 127) {
      throw new TypeError("O identificador da pessoa é inválido.");
    }
  }
  return raw;
}

function normalizeCursor(value) {
  if (value == null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "object") return clone(value);
  const cursor = typeof value === "string" ? value.trim() : "";
  if (!cursor || cursor.length > 512) {
    throw new TypeError("O cursor de pessoas é inválido.");
  }
  return cursor;
}

function normalizeDirectoryPerson(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Pessoa da lista inválida.");
  }
  const userId = text(value.userId).toLowerCase();
  if (!UUID_PATTERN.test(userId)) throw new TypeError("Pessoa da lista inválida.");
  const username = normalizeUsername(value.username ?? value.handle);
  const canCopy = typeof value.canCopy === "boolean" ? value.canCopy : null;
  let hasAccess = null;
  if (typeof value.hasAccess === "boolean") hasAccess = value.hasAccess;
  else if (typeof value.accessGranted === "boolean") hasAccess = value.accessGranted;
  else if (typeof value.granted === "boolean") hasAccess = value.granted;
  const accessText = text(value.access ?? value.status ?? value.state).toLowerCase();
  if (hasAccess == null && accessText) {
    if (["study", "access", "granted", "active", "copy", "copia", "estudo", "acesso"].includes(accessText)) {
      hasAccess = true;
    } else if (["none", "revoked", "removed", "denied"].includes(accessText)) {
      hasAccess = false;
    }
  }
  if (hasAccess == null && canCopy != null) hasAccess = true;
  const isOwner = value.isOwner === true || value.owner === true;
  const isSelf = isOwner || value.isSelf === true || value.self === true ||
    value.currentUser === true;
  return Object.freeze({
    userId,
    username,
    canCopy,
    hasAccess,
    accessKnown: canCopy != null || hasAccess != null,
    isOwner,
    isSelf
  });
}

function normalizeDirectoryPage(value, courseId, requestedCursor = null) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !Array.isArray(value.people)) {
    throw new TypeError("A lista de pessoas é inválida.");
  }
  if (value.courseId !== undefined &&
      text(value.courseId).toLowerCase() !== courseId) {
    throw new TypeError("A lista de pessoas não corresponde ao curso.");
  }
  const people = value.people.map(normalizeDirectoryPerson);
  if (new Set(people.map((person) => person.userId)).size !== people.length) {
    throw new TypeError("A lista de pessoas repetiu uma pessoa.");
  }
  const nextCursor = normalizeCursor(value.nextCursor);
  if (requestedCursor != null && JSON.stringify(nextCursor) === JSON.stringify(requestedCursor)) {
    throw new TypeError("A página de pessoas repetiu o cursor.");
  }
  return Object.freeze({ people: Object.freeze(people), nextCursor });
}

function normalizePerson(value, label, { accessGrant = false } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " inválida.");
  }
  const userId = text(value.userId).toLowerCase();
  const username = normalizeUsername(value.username ?? value.handle, { required: false });
  if (!UUID_PATTERN.test(userId) ||
      (username && !USERNAME_PATTERN.test(username)) ||
      (accessGrant && typeof value.canCopy !== "boolean")) {
    throw new TypeError(label + " inválida.");
  }
  return Object.freeze({
    userId,
    username,
    canCopy: accessGrant ? value.canCopy : null
  });
}

function normalizeCoursePeople(value, courseId) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.contract !== PEOPLE_CONTRACT ||
      text(value.courseId).toLowerCase() !== courseId ||
      !Array.isArray(value.people)) {
    throw new TypeError("A lista de pessoas com acesso é inválida.");
  }
  const owner = normalizePerson(value.owner, "Pessoa proprietária");
  const people = value.people.map((person) =>
    normalizePerson(person, "Pessoa com acesso", { accessGrant: true }));
  if (people.some((person) => person.userId === owner.userId) ||
      new Set(people.map((person) => person.userId)).size !== people.length) {
    throw new TypeError("A lista de pessoas com acesso é inconsistente.");
  }
  return Object.freeze({ owner, people: Object.freeze(people) });
}

function extractOwnerId(course) {
  if (!course || typeof course !== "object") return "";
  const raw = course.ownerId ?? course.ownerUserId ?? course.owner?.userId ??
    course.owner?.id ?? course.creatorId ?? "";
  const normalized = text(raw).toLowerCase();
  return UUID_PATTERN.test(normalized) ? normalized : "";
}

function extractOwnerUsername(course) {
  if (!course || typeof course !== "object") return "";
  try {
    return normalizeUsername(course.owner?.username ?? course.owner?.handle ??
      course.ownerUsername ?? course.ownerHandle, { required: false });
  } catch {
    return "";
  }
}

function extractEmbeddedAccess(course) {
  if (!course || typeof course !== "object") return null;
  const ownerRaw = course.owner && typeof course.owner === "object" &&
    UUID_PATTERN.test(text(course.owner.userId).toLowerCase()) ? course.owner : null;
  const list = Array.isArray(course.people) ? course.people
    : Array.isArray(course.access?.people) ? course.access.people
      : Array.isArray(course.grants) ? course.grants : null;
  if (!ownerRaw && !list) return null;
  try {
    const owner = ownerRaw ? normalizePerson(ownerRaw, "Pessoa proprietária") : null;
    const people = [];
    for (const entry of list || []) {
      if (!entry || typeof entry !== "object") continue;
      const userId = text(entry.userId ?? entry.id).toLowerCase();
      if (!UUID_PATTERN.test(userId) || userId === owner?.userId) continue;
      const username = normalizeUsername(entry.username ?? entry.handle, { required: false });
      const canCopy = typeof entry.canCopy === "boolean" ? entry.canCopy : false;
      if (!people.some((person) => person.userId === userId)) {
        people.push(Object.freeze({ userId, username, canCopy }));
      }
    }
    return Object.freeze({ owner, people: Object.freeze(people) });
  } catch {
    return null;
  }
}

function normalizeSharedCourse(value, expectedCourseId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("O curso devolvido é inválido.");
  }
  const courseId = text(value.courseId).toLowerCase();
  const title = text(value.title);
  if (!COURSE_ID_PATTERN.test(courseId) || !title ||
      (expectedCourseId && courseId !== expectedCourseId)) {
    throw new TypeError("O curso devolvido não corresponde ao solicitado.");
  }
  if (!Number.isSafeInteger(value.revision) || value.revision < 1) {
    throw new TypeError("A versão do curso é inválida.");
  }
  const ownership = text(value.ownership);
  if (!["owned", "shared", "public"].includes(ownership) ||
      typeof value.canEdit !== "boolean" ||
      value.canEdit !== (ownership === "owned")) {
    throw new TypeError("O tipo de acesso ao curso é inválido.");
  }
  const visibility = value.visibility ?? "private";
  const publicFileAccess = value.publicFileAccess ?? "restricted";
  if (!["private", "public"].includes(visibility) ||
      !["restricted", "available"].includes(publicFileAccess)) {
    throw new TypeError("A política de acesso do curso é inválida.");
  }
  return Object.freeze({
    courseId,
    title,
    revision: value.revision,
    ownership,
    canEdit: value.canEdit,
    visibility,
    publicFileAccess
  });
}

function canShareCourse(course) {
  return course?.ownership === "owned" && course?.canEdit === true;
}

function classifySharingError(error, { knownCourse = false } = {}) {
  const code = text(error?.code).toLowerCase();
  const technicalMessage = text(error?.message).toLowerCase();
  const status = Number(error?.status || error?.response?.status || 0);
  const offline = error?.offline === true || globalThis.navigator?.onLine === false;
  if ([
    "access_revoked",
    "course_access_revoked",
    "course_not_found",
    "forbidden",
    "pt404",
    "course_not_owned"
  ].includes(code) || status === 403 || status === 404) {
    return Object.freeze({
      kind: "access-revoked",
      message: "O acesso a este curso não está mais disponível."
    });
  }
  if (["40001", "course_revision_changed"].includes(code)) {
    return Object.freeze({
      kind: "revision-changed",
      message: "O curso mudou durante a ação. O estado atual será relido."
    });
  }
  if (status === 401 || code === "auth_required" || code === "auth_timeout") {
    return Object.freeze({
      kind: "error",
      message: code === "auth_timeout"
        ? "Não foi possível verificar sua sessão no tempo limite. Tente novamente."
        : "Sua sessão precisa ser renovada. Entre novamente."
    });
  }
  if (error?.name === "AbortError") {
    return Object.freeze({ kind: "error", message: "Ação cancelada. Tente novamente." });
  }
  if (offline && knownCourse) {
    return Object.freeze({
      kind: "offline-known",
      message: "Este curso é conhecido neste dispositivo, mas o conteúdo não está disponível agora."
    });
  }
  const serviceMessage = status === 429
    ? "O serviço recebeu muitas solicitações. Aguarde e tente novamente."
    : status >= 500 || code === "service_unavailable"
      ? "O serviço está temporariamente indisponível. Tente novamente."
      : code === "request_timeout"
        ? "A operação excedeu o tempo limite. Tente novamente."
        : /fetch|network|connection|socket|offline/u.test(code + " " + technicalMessage)
          ? "Não foi possível alcançar o serviço. Verifique a conexão e tente novamente."
          : "Não foi possível concluir esta ação agora.";
  return Object.freeze({
    kind: "error",
    message: offline
      ? "Não foi possível acessar os cursos sem conexão."
      : serviceMessage
  });
}

function writeFailureMessage(error) {
  if (error instanceof TypeError) {
    return publicErrorMessage(error, "Não foi possível salvar a alteração.");
  }
  return classifySharingError(error).message;
}

function ambiguousWriteFailure(error) {
  const rawStatus = error?.status ?? error?.response?.status;
  const status = rawStatus == null || rawStatus === "" ? null : Number(rawStatus);
  const code = String(error?.code || error?.response?.code || "").trim().toLowerCase();
  const message = String(error?.message || "").trim().toLowerCase();
  if (error?.ambiguous === true ||
      error?.name === "AbortError" || error?.name === "TimeoutError") {
    return true;
  }
  if (status != null && Number.isFinite(status)) {
    return status === 0 || status === 408 || status === 425 || status >= 500;
  }
  if ([
    "40001",
    "access_revoked",
    "course_access_revoked",
    "course_not_found",
    "course_not_owned",
    "course_revision_changed",
    "forbidden",
    "invalid_course_command",
    "invalid_tool_argument",
    "pt404",
    "rate_limited"
  ].includes(code) || code.startsWith("invalid_")) {
    return false;
  }
  return [
    "failed_to_fetch",
    "gateway_timeout",
    "network_error",
    "network_unavailable",
    "offline",
    "request_timeout",
    "service_unavailable"
  ].includes(code) ||
    /(?:failed to fetch|fetch failed|network|offline|load failed|connection|socket|timeout)/u
      .test(message) ||
    (status == null && !code);
}

function isRevisionConflict(error) {
  const code = text(error?.code).toLowerCase();
  const status = Number(error?.status || error?.response?.status || 0);
  return status === 409 || ["40001", "course_revision_changed"].includes(code);
}

function normalizeFilterQuery(value) {
  return text(value).replace(/^@+/u, "").toLowerCase();
}

function courseWithProjection(course, queue) {
  const projected = {
    visibility: course.visibility || "private",
    publicFileAccess: course.publicFileAccess || "restricted"
  };
  for (const op of queue) {
    const draft = op.draft;
    if (draft.courseId !== course.courseId) continue;
    if (draft.operation === "set_visibility") {
      projected.visibility = draft.visibility;
      projected.publicFileAccess = draft.publicFileAccess;
    }
  }
  return projected;
}

function computeProjection(state) {
  const course = state.course
    ? Object.freeze({
        ...state.course,
        ...courseWithProjection(state.course, state.queue)
      })
    : null;
  const accesses = new Map();
  for (const person of state.access?.people || []) {
    accesses.set(person.userId, {
      userId: person.userId,
      username: person.username,
      canCopy: person.canCopy === true
    });
  }
  if (!state.access) {
    for (const person of state.directory) {
      if (person.hasAccess === true) {
        accesses.set(person.userId, {
          userId: person.userId,
          username: person.username,
          canCopy: person.canCopy === true
        });
      } else if (person.hasAccess === false) {
        accesses.delete(person.userId);
      }
    }
  }
  for (const op of state.queue) {
    const draft = op.draft;
    if (!state.course || draft.courseId !== state.course.courseId) continue;
    if (draft.operation === "grant_access" || draft.operation === "set_copy_permission") {
      const prior = accesses.get(draft.userId);
      accesses.set(draft.userId, {
        userId: draft.userId,
        username: prior?.username || draft.handle,
        canCopy: draft.operation === "grant_access" ? false : draft.canCopy === true
      });
    } else if (draft.operation === "revoke_access") {
      accesses.delete(draft.userId);
    }
  }
  return { course, accesses };
}

function resolveOwner(state) {
  const directorySelf = state.directory.find((person) =>
    person.isOwner || person.isSelf) || null;
  const baseOwnerId = state.access?.owner?.userId || state.courseOwnerId ||
    directorySelf?.userId || "";
  const fallbackSelf = !baseOwnerId && state.directory.length ? state.directory[0] : null;
  const ownerId = baseOwnerId || fallbackSelf?.userId || "";
  const directoryOwner = ownerId
    ? state.directory.find((person) => person.userId === ownerId)
    : null;
  const username = state.access?.owner?.username ||
    (directoryOwner && directoryOwner.userId === ownerId ? directoryOwner.username : "") ||
    directorySelf?.username || fallbackSelf?.username || state.courseOwnerUsername || "";
  return {
    userId: ownerId || "self",
    username,
    isOwner: true
  };
}

function buildPeopleRows(state, projection) {
  const owner = resolveOwner(state);
  const query = normalizeFilterQuery(state.filterQuery);
  const rowsById = new Map();
  const ownerId = owner.userId === "self" ? "" : owner.userId;
  for (const person of state.directory) {
    if (person.userId === ownerId) continue;
    rowsById.set(person.userId, {
      userId: person.userId,
      username: person.username,
      usernameLower: person.username.toLowerCase(),
      hasAccess: false,
      canCopy: false,
      isDirectory: true,
      pending: null
    });
  }
  for (const grant of projection.accesses.values()) {
    if (grant.userId === ownerId) continue;
    const existing = rowsById.get(grant.userId);
    rowsById.set(grant.userId, {
      userId: grant.userId,
      username: existing?.username || grant.username || "identificador-indisponivel",
      usernameLower: (existing?.username || grant.username || "identificador-indisponivel").toLowerCase(),
      hasAccess: true,
      canCopy: grant.canCopy === true,
      isDirectory: Boolean(existing),
      pending: null
    });
  }
  const pendingByUser = new Map();
  for (const op of state.queue) {
    const userId = op.draft.userId;
    if (userId) pendingByUser.set(userId, op);
  }
  const rows = [];
  for (const row of rowsById.values()) {
    if (query && !row.usernameLower.includes(query)) continue;
    const pendingOp = pendingByUser.get(row.userId);
    if (pendingOp) {
      row.pending = {
        status: pendingOp.status,
        label: pendingOp.status === "unresolved"
          ? "Aguardando confirmação"
          : pendingOp.status === "running" ? "Salvando…" : "Na fila"
      };
    }
    rows.push(row);
  }
  rows.sort((left, right) =>
    Number(right.hasAccess) - Number(left.hasAccess) ||
    left.usernameLower.localeCompare(right.usernameLower));
  return { owner, rows };
}

function activePendingOperation(state) {
  return state.queue.find((op) => op.status === "unresolved") ||
    state.queue.find((op) => op.status === "running") ||
    state.queue[0] || null;
}

function describeOperation(op) {
  const draft = op.draft;
  if (draft.operation === "grant_access") {
    return "Conceder estudo sem cópia a @" + draft.handle;
  }
  if (draft.operation === "set_copy_permission") {
    return (draft.canCopy ? "Permitir cópia para @" : "Retirar cópia de @") + draft.handle;
  }
  if (draft.operation === "revoke_access") {
    return "Revogar acesso de @" + draft.handle;
  }
  if (draft.operation === "set_visibility") {
    if (draft.visibility === "public") {
      return "Tornar o curso público com arquivos " +
        (draft.publicFileAccess === "available" ? "disponíveis" : "restritos");
    }
    return "Tornar o curso privado";
  }
  return "Alterar acesso";
}

function successMessageFor(op) {
  const draft = op.draft;
  if (draft.operation === "grant_access") {
    return "Acesso concedido a @" + draft.handle + ".";
  }
  if (draft.operation === "set_copy_permission") {
    return draft.canCopy
      ? "Cópia permitida para @" + draft.handle + "."
      : "Cópia retirada de @" + draft.handle + "; o acesso ao estudo foi preservado.";
  }
  if (draft.operation === "revoke_access") {
    return "Acesso revogado; o estado pessoal foi preservado.";
  }
  return "Acesso ao curso atualizado.";
}

function focusSelectorFor(element) {
  if (!element) return "";
  const action = element.dataset?.courseSharingAction ||
    element.getAttribute?.("data-course-sharing-action");
  if (action) {
    let selector = '[data-course-sharing-action="' + action + '"]';
    const userId = element.dataset?.userId || element.getAttribute?.("data-user-id");
    if (userId) selector += '[data-user-id="' + userId + '"]';
    return selector;
  }
  if (element.matches?.("[data-course-sharing-visibility]")) {
    return "[data-course-sharing-visibility]:checked";
  }
  if (element.matches?.("[data-course-sharing-file-access]")) {
    return "[data-course-sharing-file-access]:checked";
  }
  if (element.matches?.("[data-course-sharing-filter]")) {
    return "[data-course-sharing-filter]";
  }
  if (element.matches?.("[data-course-sharing-people-list]")) {
    return "[data-course-sharing-people-list]";
  }
  if (element.id) return "#" + element.id;
  return "";
}

function renderStatePanel({ title, message, action = "", actionLabel = "" }) {
  return '<section class="course-sharing-state is-error" role="alert">' +
    renderUiIcon("remove-state", "course-sharing-state-icon") +
    "<h3>" + escapeHtml(title) + "</h3><p>" + escapeHtml(message) + "</p>" +
    (action && actionLabel
      ? '<button type="button" class="course-sharing-secondary" data-course-sharing-action="' +
        escapeHtml(action) + '">' + escapeHtml(actionLabel) + "</button>"
      : "") +
    "</section>";
}

function renderVisibilitySection({ course }) {
  const isPublic = course.visibility === "public";
  function choices(field, name, label, value, entries, disabled = false) {
    return '<div class="course-sharing-choices" role="radiogroup" aria-label="' + label + '">' +
      entries.map(([id, title]) => '<label><input type="radio" data-course-sharing-' + field +
        ' name="' + name + '" value="' + id + '"' + (value === id ? " checked" : "") +
        (disabled ? " disabled" : "") + '><span>' + title + "</span></label>").join("") + "</div>";
  }
  return '<section class="course-sharing-section course-sharing-policy">' +
    choices("visibility", "visibility", "Acesso ao curso", isPublic ? "public" : "private",
      [["private", "Privado"], ["public", "Público"]]) +
    '<span class="course-sharing-caption">Arquivos para visitantes</span>' +
    choices("file-access", "publicFileAccess", "Arquivos para visitantes",
      course.publicFileAccess === "available" ? "available" : "restricted",
      [["restricted", "Restritos"], ["available", "Disponíveis"]], !isPublic) +
    "</section>";
}

function renderOwnerRow(owner) {
  return '<article class="course-sharing-person is-owner" data-course-sharing-owner data-course-sharing-self' +
    (owner.userId && owner.userId !== "self" ? ' data-user-id="' + escapeHtml(owner.userId) + '"' : "") + ">" +
    '<label><input type="checkbox" checked disabled><strong>Você</strong></label>' +
    '<span class="course-sharing-caption">Titular</span></article>';
}

function renderPeopleRow(row) {
  const username = escapeHtml("@" + row.username);
  const user = ' data-user-id="' + escapeHtml(row.userId) + '"';
  const copyLabel = (row.canCopy ? "Retirar cópia de " : "Permitir cópia para ") + username;
  const studyLabel = row.hasAccess ? (row.canCopy ? "Estudo e cópia independente" : "Acesso ao estudo") : "Sem acesso";
  return '<article class="course-sharing-person" data-course-sharing-row="' + escapeHtml(row.userId) + '"' +
    user + (row.pending ? ' aria-busy="true"' : "") + ">" +
    '<button class="course-sharing-person-check" type="button" role="checkbox" aria-checked="' +
    String(row.hasAccess) + '" data-course-sharing-action="' + (row.hasAccess ? "revoke-access" : "grant-access") +
    '"' + user + ' title="' + studyLabel + '">' +
    '<span class="course-sharing-check" aria-hidden="true">' + (row.hasAccess ? "✓" : "") + "</span>" +
    "<span>" + username + "</span></button>" +
    (row.pending ? '<span class="course-sharing-pending-badge">' + escapeHtml(row.pending.label) + "</span>" : "") +
    (row.hasAccess ? '<button type="button" class="course-sharing-row-action" data-course-sharing-action="set-copy-permission"' +
      user + ' aria-pressed="' + String(row.canCopy) + '" aria-label="' + copyLabel + '" title="' + copyLabel + '">' +
      renderUiIcon("copy", "course-sharing-button-icon") + "</button>" : "") + "</article>";
}

function renderPublicPeople(state, owner) {
  return renderOwnerRow(owner) +
    '<dialog id="course-public-info" class="course-assistance-info" data-course-sharing-public-note' +
    ' aria-labelledby="course-public-info-title"><header><h2 id="course-public-info-title">Curso público</h2>' +
    '<button type="button" class="course-sharing-icon-action" data-course-sharing-action="close-info" aria-label="Fechar informações">' +
    renderUiIcon("remove-state", "course-sharing-button-icon") + "</button></header>" +
    "<div><p>A gestão individual fica suspensa enquanto o curso estiver público. " +
    "Quando ele voltar a ser privado, os acessos anteriores voltam a valer.</p>" +
    "<p>As exceções de cada fonte continuam valendo. Quem já obteve um arquivo pode manter a cópia.</p></div></dialog>";
}

function renderPrivatePeople(state, projection) {
  const owner = resolveOwner(state);
  const rows = buildPeopleRows(state, projection).rows;
  const accessUnavailable = Boolean(state.accessFailure);
  let body;
  if (state.accessLoading && !state.accessLoaded) {
    body = '<p class="course-sharing-loading" role="status">Carregando acessos…</p>';
  } else if (accessUnavailable) {
    body = renderStatePanel({
      title: "Acessos indisponíveis",
      message: state.accessFailure,
      action: "retry-access",
      actionLabel: "Tentar novamente"
    });
  } else if (!state.accessLoaded) {
    body = '<p class="course-sharing-loading" role="status">' +
      (projection.course.visibility === "private"
        ? "Carregando acessos…"
        : "A lista de pessoas será carregada quando o curso estiver privado.") + "</p>";
  } else if (state.directoryFailure && !state.directoryFailureAppend) {
    body = renderOwnerRow(owner) + renderStatePanel({
      title: "Pessoas indisponíveis",
      message: state.directoryFailure,
      action: "retry-people",
      actionLabel: "Tentar novamente"
    });
  } else {
    const loadingFirst = state.directoryLoading && !state.directoryLoaded &&
      !state.directoryFailure;
    body = renderOwnerRow(owner);
    if (loadingFirst) {
      body += '<p class="course-sharing-loading" role="status">Carregando pessoas…</p>';
    } else {
      body += rows.map(renderPeopleRow).join("");
      if (!rows.length && !state.directoryLoading) {
        const empty = state.filterQuery
          ? "Nenhuma pessoa encontrada para este filtro."
          : "Nenhuma outra pessoa disponível para conceder acesso.";
        body += '<p class="course-sharing-people-empty">' + empty + "</p>";
      }
      if (state.directoryLoading && state.directoryAppend) {
        body += '<p class="course-sharing-loading" role="status">Carregando mais pessoas…</p>';
      }
      if (state.directoryFailure && state.directoryFailureAppend) {
        body += '<div class="course-sharing-inline-error" role="alert"' +
          ' data-course-sharing-directory-failure>' +
          "<p>" + escapeHtml(state.directoryFailure) + "</p>" +
          '<button type="button" class="course-sharing-secondary"' +
          ' data-course-sharing-action="retry-people">Tentar carregar mais</button></div>';
      } else if (state.nextCursor) {
        const loadingMore = state.directoryLoading && state.directoryAppend;
        body += '<button type="button" class="course-sharing-load-more"' +
          ' data-course-sharing-action="load-more-people"' +
          ' aria-label="Carregar mais pessoas" title="Carregar mais pessoas"' +
          (loadingMore ? " disabled" : "") + ">" +
          renderUiIcon("arrow-down", "course-sharing-button-icon") +
          "<span>" + (loadingMore ? "Carregando mais pessoas…" : "Carregar mais pessoas") + "</span></button>";
      }
    }
  }
  const filterDisabled = accessUnavailable || !state.accessLoaded;
  return '<label class="course-sharing-filter-field">' +
    '<span class="course-sharing-visually-hidden">Filtrar pessoas</span>' +
    '<input type="search" data-course-sharing-filter value="' +
    escapeHtml(state.filter) + '" placeholder="Filtrar pessoas" aria-label="Filtrar pessoas"' +
    ' autocomplete="off" autocapitalize="none" spellcheck="false"' +
    (filterDisabled ? " disabled" : "") + "></label>" +
    '<div class="course-sharing-people-scroll" data-course-sharing-people-list' +
    ' tabindex="0" role="region" aria-label="Pessoas">' + body + "</div>";
}

function renderPending(state) {
  const op = activePendingOperation(state);
  if (!op) return "";
  const unresolved = op.status === "unresolved";
  const running = op.status === "running";
  const queuedCount = state.queue.filter((item) => item !== op).length;
  let message;
  if (unresolved) {
    message = op.readFailure
      ? op.readFailure + " Releia o estado antes de repetir; o mesmo pedido será reutilizado se necessário."
      : "A resposta não confirmou o resultado. Releia o estado antes de repetir; o mesmo pedido será reutilizado se necessário.";
  } else if (state.confirming) {
    message = "Conciliando a pendência por releitura antes de repetir…";
  } else if (running) {
    message = "Aguardando confirmação por releitura." +
      (queuedCount ? " " + queuedCount + " gesto(s) aguardando envio em sequência." : "");
  } else {
    message = (queuedCount ? queuedCount + " gesto(s) na fila. " : "") +
      "O envio será sequencial.";
  }
  return '<section class="course-sharing-pending" role="status" data-course-sharing-pending>' +
    renderUiIcon(unresolved ? "rotate" : "save", "course-sharing-button-icon") +
    '<div><strong>' +
    (unresolved ? "Alteração pendente de confirmação"
      : state.confirming ? "Conciliando alteração pendente…"
        : running ? "Salvando: " + escapeHtml(describeOperation(op)) + "…"
          : "Alteração na fila: " + escapeHtml(describeOperation(op))) +
    "</strong><p>" + escapeHtml(message) + "</p></div>" +
    (unresolved && !state.confirming
      ? '<button type="button" class="course-sharing-secondary"' +
        ' data-course-sharing-action="confirm-pending">Confirmar por releitura</button>'
      : "") +
    "</section>";
}

function renderWriteFailure(state) {
  if (!state.writeFailure) return "";
  return '<section class="course-sharing-alert" role="alert" data-course-sharing-failure>' +
    renderUiIcon("remove-state", "course-sharing-state-icon") +
    '<div><strong>Falha na alteração</strong><p>' + escapeHtml(state.writeFailure) +
    "</p></div></section>";
}

function renderNotice(state) {
  if (!state.notice) return "";
  return '<div class="course-sharing-notice" role="status" data-course-sharing-notice>' +
    renderUiIcon("ready-state", "course-sharing-button-icon") +
    "<p>" + escapeHtml(state.notice) + "</p></div>";
}

function renderSharingDialog(state) {
  const description = state.course
    ? state.course.title
    : "Controle quem pode estudar e copiar este curso.";
  let content = "";
  if (state.loading) {
    content = '<p class="course-sharing-loading" role="status">Carregando curso…</p>';
  } else if (state.failure) {
    content = renderStatePanel({
      title: "Acesso ao curso indisponível",
      message: state.failure,
      action: "retry-load",
      actionLabel: "Tentar novamente"
    });
  } else if (state.course && !canShareCourse(state.course)) {
    content = renderStatePanel({
      title: "Somente o proprietário",
      message: "Somente o proprietário pode alterar o acesso e as cópias deste curso."
    });
  } else if (state.course) {
    const projection = computeProjection(state);
    content = renderVisibilitySection(projection) +
      '<div class="course-sharing-status">' + renderPending(state) +
      renderWriteFailure(state) + renderNotice(state) + "</div>" +
      '<section class="course-sharing-section course-sharing-people"' +
      ' aria-labelledby="course-sharing-people-title">' +
      '<h3 id="course-sharing-people-title">Pessoas' +
      (projection.course.visibility === "private" && state.accessLoaded && !state.accessFailure
        ? ' <span class="course-sharing-count">' + (summarizeCourseAccess(state.access).count ?? "—") + "</span>" : "") +
      "</h3>" +
      (projection.course.visibility === "public"
        ? renderPublicPeople(state, resolveOwner(state))
        : renderPrivatePeople(state, projection)) +
      "</section>";
  }
  return '<header class="course-sharing-header">' +
    (state.course && canShareCourse(state.course) && computeProjection(state).course.visibility === "public"
      ? '<button type="button" class="course-sharing-icon-action" data-course-sharing-action="info" aria-controls="course-public-info" aria-haspopup="dialog" aria-label="Informações sobre o acesso público">' +
        renderUiIcon("info", "course-sharing-button-icon") + "</button>" : "") +
    '<h2 id="course-sharing-title" tabindex="-1">Acesso ao curso</h2>' +
    '<button type="button" class="course-sharing-close" data-course-sharing-action="close"' +
    ' aria-label="Fechar" title="Fechar">' +
    renderUiIcon("remove-state", "course-sharing-button-icon") + "</button></header>" +
    '<div class="course-sharing-body">' +
    '<p id="course-sharing-description" class="course-sharing-visually-hidden">' +
    escapeHtml(description) + "</p>" + content + "</div>";
}

function createInitialState(courseId = "") {
  return {
    opened: false,
    courseId,
    course: null,
    rawCourse: null,
    loading: false,
    failure: "",
    courseOwnerId: "",
    courseOwnerUsername: "",
    access: null,
    accessLoaded: false,
    accessLoading: false,
    accessFailure: "",
    directory: [],
    directoryLoaded: false,
    directoryLoading: false,
    directoryAppend: false,
    nextCursor: null,
    directoryFailure: "",
    directoryFailureAppend: false,
    filter: "",
    filterQuery: "",
    queue: [],
    writeFailure: "",
    notice: "",
    confirming: false,
    statusBusy: false
  };
}

export function summarizeCourseAccess(access) {
  if (!access || typeof access !== "object" || Array.isArray(access)) {
    return { count: null, visibility: null };
  }
  const rawVisibility = access.visibility ?? access.courseVisibility ??
    access.course?.visibility ?? access.curso?.visibility ?? access.mode ??
    access.access?.visibility;
  let visibility = null;
  const visibilityText = text(rawVisibility).toLowerCase();
  if (["public", "público", "publico"].includes(visibilityText)) visibility = "public";
  else if (["private", "privado"].includes(visibilityText)) visibility = "private";
  else if (typeof access.isPublic === "boolean") {
    visibility = access.isPublic ? "public" : "private";
  } else if (typeof access.public === "boolean") {
    visibility = access.public ? "public" : "private";
  } else if (rawVisibility === undefined || rawVisibility === null) {
    visibility = "private";
  }
  if (!visibility) return { count: null, visibility: null };
  if (visibility === "public") return { count: null, visibility: "public" };

  let incomplete = false;
  if (access.complete === false || access.isComplete === false ||
      access.incomplete === true || access.isIncomplete === true ||
      access.partial === true || access.peopleComplete === false ||
      access.grantsComplete === false || access.studyComplete === false) {
    incomplete = true;
  }
  if (access.loading === true || access.isLoading === true ||
      access.peopleLoading === true || access.accessLoading === true ||
      access.busy === true || access.confirming === true ||
      access.stale === true || access.truncated === true) {
    incomplete = true;
  }
  const accessState = text(access.status ?? access.state).toLowerCase();
  if (["incomplete", "partial", "loading", "stale", "failed", "error", "pending"]
    .includes(accessState)) {
    incomplete = true;
  }
  if (access.hasMore === true || access.peopleHasMore === true ||
      (access.nextCursor != null && access.nextCursor !== "") ||
      (access.peopleNextCursor != null && access.peopleNextCursor !== "")) {
    incomplete = true;
  }
  for (const key of ["error", "failure", "readError", "accessFailure", "peopleFailure",
    "directoryFailure"]) {
    const failure = access[key];
    if (failure === true || (typeof failure === "string" && failure.trim()) ||
        (failure && typeof failure === "object" && !Array.isArray(failure))) {
      incomplete = true;
    }
  }
  const pages = [access.page, access.pagination,
    ...(Array.isArray(access.pages) ? access.pages : [])].filter(Boolean);
  for (const page of pages) {
    if (!page || typeof page !== "object") continue;
    if (page.hasMore === true || page.complete === false ||
        page.incomplete === true ||
        (page.nextCursor != null && page.nextCursor !== "")) {
      incomplete = true;
    }
  }
  if ((Array.isArray(access.pendingCommands) && access.pendingCommands.length > 0) ||
      (Array.isArray(access.pending) && access.pending.length > 0) ||
      (Array.isArray(access.queue) && access.queue.length > 0) ||
      access.pending === true || access.hasPending === true) {
    incomplete = true;
  }
  if (incomplete) return { count: null, visibility: "private" };

  const ids = new Set();
  const addId = (value) => {
    if (value == null) return;
    const id = typeof value === "string" || typeof value === "number"
      ? String(value).trim().toLowerCase() : "";
    if (id) ids.add(id);
  };
  const addOwner = (candidate) => {
    if (candidate == null) return;
    if (typeof candidate === "string" || typeof candidate === "number") {
      addId(candidate);
      return;
    }
    if (typeof candidate === "object") {
      addId(candidate.userId ?? candidate.id ?? candidate.user_id);
    }
  };
  for (const candidate of [
    access.owner, access.ownerId, access.ownerUserId, access.titular,
    access.titularId, access.self, access.selfId, access.selfUserId,
    access.currentUser, access.currentUserId, access.you, access.me,
    access.course?.owner, access.course?.ownerId,
    access.course?.owner?.userId
  ]) addOwner(candidate);

  const isDirectory = access.kind === "directory" || access.directory === true ||
    access.isDirectory === true;
  const excludedStates = new Set([
    "pending", "queued", "unconfirmed", "revoked", "removed", "failed",
    "error", "none", "no_access", "sem_acesso", "denied", "recusado", "public"
  ]);
  const includedStates = new Set([
    "study", "estudo", "access", "acesso", "granted", "active", "member",
    "membro", "copy", "copia", "independent_copy", "can_copy", "owner",
    "proprietario"
  ]);
  const collectEntry = (entry) => {
    if (entry == null) return;
    if (typeof entry === "string" || typeof entry === "number") {
      addId(entry);
      return;
    }
    if (Array.isArray(entry)) {
      for (const item of entry) collectEntry(item);
      return;
    }
    if (entry instanceof Map) {
      for (const value of entry.values()) collectEntry(value);
      return;
    }
    if (entry instanceof Set) {
      for (const value of entry) collectEntry(value);
      return;
    }
    if (typeof entry !== "object") return;
    const id = entry.userId ?? entry.id ?? entry.personId ?? entry.memberId ??
      entry.actorId ?? entry.user_id ?? entry.targetUserId;
    if (id != null) {
      if (entry.confirmed === false || entry.isConfirmed === false ||
          entry.pending === true || entry.unconfirmed === true ||
          entry.queued === true || entry.failed === true ||
          entry.revoked === true ||
          entry.hasAccess === false || entry.hasStudyAccess === false ||
          entry.granted === false || entry.accessGranted === false) return;
      const stateText = text(entry.status ?? entry.state ?? entry.kind ??
        entry.type ?? entry.role ?? entry.access ?? entry.accessType ??
        entry.permission).toLowerCase();
      if (excludedStates.has(stateText)) return;
      const explicitAccess = entry.hasAccess === true ||
        entry.hasStudyAccess === true || entry.granted === true ||
        entry.accessGranted === true || entry.studyAccess === true ||
        entry.study === true || entry.active === true;
      if (isDirectory && !explicitAccess && typeof entry.canCopy !== "boolean" &&
          !includedStates.has(stateText)) return;
      addId(id);
      return;
    }
    for (const key of ["people", "grants", "items", "ids", "userIds", "members",
      "confirmed", "confirmedStudyIds", "confirmedStudyUserIds",
      "studyConfirmedIds", "studyConfirmedUserIds", "studyUserIds"]) {
      if (Object.hasOwn(entry, key)) collectEntry(entry[key]);
    }
    const keys = Object.keys(entry);
    if (keys.length && keys.some((key) => UUID_PATTERN.test(key.toLowerCase()))) {
      for (const key of keys) collectEntry(entry[key]);
    }
  };
  for (const source of [
    access.confirmedStudyUserIds, access.confirmedStudyIds, access.studyUserIds,
    access.studyConfirmedIds, access.studyConfirmedUserIds, access.confirmedIds,
    access.studyIds, access.confirmedStudyPeople, access.studyPeople,
    access.studyGrants, access.confirmedPeople, access.confirmedAccess,
    access.studyMembers, access.study, access.people, access.grants,
    access.accessPeople, access.members, access.users, access.entries,
    access.access?.people, access.access?.grants,
    Array.isArray(access.access) ? access.access : null
  ]) collectEntry(source);

  return { count: ids.size, visibility: "private" };
}

export function createCourseSharingDialog({ root, controller, onChanged = null } = {}) {
  const documentValue = root?.ownerDocument || globalThis.document || null;
  if (!root || typeof root.append !== "function" || !documentValue ||
      typeof documentValue.createElement !== "function") {
    throw new TypeError("Elemento raiz do painel de acesso aos cursos ausente.");
  }
  for (const method of [
    "getCourse",
    "listCourseAccessPeople",
    "grantCourseAccess",
    "revokeCourseAccess",
    "setCourseVisibility"
  ]) {
    if (typeof controller?.[method] !== "function") {
      throw new TypeError("Controle de cursos sem " + method + ".");
    }
  }
  if (onChanged != null && typeof onChanged !== "function") {
    throw new TypeError("Observador de alterações de acesso inválido.");
  }

  const dialog = documentValue.createElement("dialog");
  dialog.className = "course-sharing-dialog";
  dialog.setAttribute("aria-labelledby", "course-sharing-title");
  dialog.setAttribute("aria-describedby", "course-sharing-description");
  root.append(dialog);

  let state = createInitialState();
  let dialogEpoch = 0;
  let directoryEpoch = 0;
  let filterTimer = null;
  let opener = null;
  let processing = false;
  let processingEpoch = 0;

  function isCurrent(epoch, courseId = state.courseId) {
    return state.opened && dialogEpoch === epoch && state.courseId === courseId;
  }

  function clearFilterTimer() {
    if (filterTimer !== null) globalThis.clearTimeout(filterTimer);
    filterTimer = null;
  }

  function clearDirectoryState() {
    directoryEpoch += 1;
    clearFilterTimer();
    state.directory = [];
    state.directoryLoaded = false;
    state.directoryLoading = false;
    state.directoryAppend = false;
    state.nextCursor = null;
    state.directoryFailure = "";
    state.directoryFailureAppend = false;
  }

  function activeDialogFocusSelector() {
    const active = documentValue?.activeElement;
    if (!active) return "";
    if (typeof dialog.contains === "function" && !dialog.contains(active)) return "";
    return focusSelectorFor(active);
  }

  function render({ focus = "", fallbackFocus = "", resetListScroll = false } = {}) {
    if (!state.opened) return;
    const epoch = dialogEpoch;
    const activeSelector = activeDialogFocusSelector();
    const selected = focus || activeSelector;
    const body = dialog.querySelector?.(".course-sharing-body");
    const list = dialog.querySelector?.("[data-course-sharing-people-list]");
    const bodyScrollTop = body?.scrollTop ?? 0;
    const listScrollTop = list?.scrollTop ?? 0;
    const active = documentValue?.activeElement;
    const selection = selected === "[data-course-sharing-filter]" &&
      typeof active?.selectionStart === "number"
      ? [active.selectionStart, active.selectionEnd]
      : null;
    const showingInfo = dialog.querySelector?.("#course-public-info")?.open;
    dialog.innerHTML = renderSharingDialog(state);
    if (showingInfo) dialog.querySelector?.("#course-public-info")?.showModal();
    const nextBody = dialog.querySelector?.(".course-sharing-body");
    if (nextBody) nextBody.scrollTop = bodyScrollTop;
    const nextList = dialog.querySelector?.("[data-course-sharing-people-list]");
    if (nextList) nextList.scrollTop = resetListScroll ? 0 : listScrollTop;
    const preferred = selected || fallbackFocus;
    if (!preferred) return;
    globalThis.queueMicrotask?.(() => {
      if (!state.opened || dialogEpoch !== epoch) return;
      let target = dialog.querySelector?.(preferred) || null;
      if (!target && fallbackFocus && fallbackFocus !== preferred) {
        target = dialog.querySelector?.(fallbackFocus) || null;
      }
      if (!target) {
        target = dialog.querySelector?.("[data-course-sharing-filter]") ||
          dialog.querySelector?.('[data-course-sharing-action="close"]') || null;
      }
      target?.focus?.({ preventScroll: true });
      if (selection && previewIsFilter(target)) {
        target?.setSelectionRange?.(selection[0], selection[1]);
      }
    });
  }

  function previewIsFilter(element) {
    return Boolean(element?.matches?.("[data-course-sharing-filter]") ||
      element?.dataset?.courseSharingFilter !== undefined);
  }

  function notifyChanged(operation, result) {
    if (typeof onChanged !== "function") return;
    try {
      const pending = onChanged({
        courseId: state.course?.courseId || state.courseId,
        operation,
        result,
        course: state.course
      });
      if (pending && typeof pending.catch === "function") pending.catch(() => {});
    } catch {
      // O observador não altera uma operação já confirmada pelo servidor.
    }
  }

  function applyDirectoryAccessSnapshot(people) {
    if (!Array.isArray(people) || !people.some((person) => person.accessKnown)) return;
    const owner = state.access?.owner || (state.courseOwnerId
      ? { userId: state.courseOwnerId, username: state.courseOwnerUsername }
      : null);
    const grants = new Map((state.access?.people || []).map((person) =>
      [person.userId, { userId: person.userId, username: person.username,
        canCopy: person.canCopy === true }]));
    for (const person of people) {
      if (!person.accessKnown) continue;
      const hasAccess = person.hasAccess == null
        ? Boolean(grants.has(person.userId))
        : person.hasAccess;
      if (hasAccess) {
        const prior = grants.get(person.userId);
        grants.set(person.userId, {
          userId: person.userId,
          username: person.username || prior?.username || "",
          canCopy: person.canCopy == null ? prior?.canCopy === true : person.canCopy
        });
      } else {
        grants.delete(person.userId);
      }
    }
    state.access = {
      owner: owner && owner.userId
        ? { userId: owner.userId, username: owner.username || "" } : null,
      people: [...grants.values()].filter((person) => person.userId !== owner?.userId)
    };
    if (!state.courseOwnerId) state.courseOwnerId = state.access.owner?.userId || "";
    if (!state.courseOwnerUsername) {
      state.courseOwnerUsername = state.access.owner?.username || "";
    }
  }

  function canLoadDirectory() {
    if (!state.course || !canShareCourse(state.course) || !state.accessLoaded ||
        state.accessFailure || state.accessLoading) return false;
    const projection = computeProjection(state);
    return state.course.visibility === "private" &&
      projection.course.visibility === "private" &&
      !state.queue.some((op) => op.draft.operation === "set_visibility");
  }

  async function loadAccess(courseId, { epoch = dialogEpoch } = {}) {
    if (!isCurrent(epoch, courseId)) return false;
    state.accessLoading = true;
    state.accessFailure = "";
    state.statusBusy = true;
    render();
    try {
      let access = null;
      if (typeof controller.listCourseAccess === "function") {
        const raw = await controller.listCourseAccess(courseId);
        if (!isCurrent(epoch, courseId)) return false;
        access = normalizeCoursePeople(raw, courseId);
        const previousOwner = state.access?.owner?.userId;
        if (previousOwner && access.owner?.userId &&
            previousOwner !== access.owner.userId) {
          return false;
        }
      } else {
        access = extractEmbeddedAccess(state.rawCourse);
        if (!access) {
          access = {
            owner: state.courseOwnerId
              ? { userId: state.courseOwnerId, username: state.courseOwnerUsername }
              : null,
            people: state.access?.people || []
          };
        }
      }
      if (!isCurrent(epoch, courseId)) return false;
      state.access = access;
      if (access.owner?.userId) {
        state.courseOwnerId = access.owner.userId;
        state.courseOwnerUsername = access.owner.username || state.courseOwnerUsername;
      }
      if (typeof controller.listCourseAccess !== "function") {
        applyDirectoryAccessSnapshot(state.directory);
      }
      state.accessLoaded = true;
      return true;
    } catch (error) {
      if (!isCurrent(epoch, courseId)) return false;
      state.accessLoaded = false;
      state.accessFailure = classifySharingError(error).message;
      return false;
    } finally {
      if (isCurrent(epoch, courseId)) {
        state.accessLoading = false;
        state.statusBusy = false;
        render();
      }
    }
  }

  async function loadDirectoryPage({
    cursor = null,
    append = false,
    query = state.filterQuery,
    epoch = dialogEpoch
  } = {}) {
    const courseId = state.course?.courseId;
    if (!courseId || !isCurrent(epoch, courseId) || !canLoadDirectory()) return false;
    const readEpoch = ++directoryEpoch;
    const normalizedQuery = normalizeFilterQuery(query);
    let appendedPeople = [];
    state.directoryLoading = true;
    state.directoryAppend = append;
    state.directoryFailure = "";
    state.directoryFailureAppend = false;
    if (!append) {
      state.directory = [];
      state.directoryLoaded = false;
      state.nextCursor = null;
    }
    render({ resetListScroll: !append });
    try {
      const raw = await controller.listCourseAccessPeople(courseId, {
        cursor,
        limit: DIRECTORY_PAGE_SIZE,
        query: normalizedQuery
      });
      if (readEpoch !== directoryEpoch || !isCurrent(epoch, courseId) ||
          !canLoadDirectory()) return false;
      const page = normalizeDirectoryPage(raw, courseId, cursor);
      if (append) {
        const seen = new Set(state.directory.map((person) => person.userId));
        appendedPeople = page.people.filter((person) => !seen.has(person.userId));
        state.directory = [...state.directory, ...appendedPeople];
      } else {
        appendedPeople = [...page.people];
        state.directory = page.people;
      }
      state.nextCursor = page.nextCursor;
      state.directoryLoaded = true;
      if (typeof controller.listCourseAccess !== "function") {
        applyDirectoryAccessSnapshot(state.directory);
      }
      return true;
    } catch (error) {
      if (readEpoch !== directoryEpoch || !isCurrent(epoch, courseId)) return false;
      state.directoryFailure = classifySharingError(error).message;
      state.directoryFailureAppend = append && state.directory.length > 0;
      return false;
    } finally {
      if (readEpoch === directoryEpoch && isCurrent(epoch, courseId)) {
        state.directoryLoading = false;
        state.directoryAppend = false;
        let fallbackFocus = "";
        if (appendedPeople.length) {
          const projection = computeProjection(state);
          const last = appendedPeople.at(-1);
          if (last) {
            const row = buildPeopleRows(state, projection).rows
              .find((candidate) => candidate.userId === last.userId);
            if (row?.hasAccess) {
              fallbackFocus =
                '[data-course-sharing-action="set-copy-permission"][data-user-id="' +
                last.userId + '"]';
            } else if (row) {
              fallbackFocus =
                '[data-course-sharing-action="grant-access"][data-user-id="' +
                last.userId + '"]';
            }
          }
        }
        render({ fallbackFocus });
      }
    }
  }

  async function ensurePrivateData(epoch = dialogEpoch) {
    if (!state.opened || dialogEpoch !== epoch || !state.course ||
        !canShareCourse(state.course)) return;
    const projection = computeProjection(state);
    if (projection.course.visibility !== "private" ||
        state.course.visibility !== "private" ||
        state.queue.some((op) => op.draft.operation === "set_visibility")) return;
    if (!state.accessLoaded) {
      if (state.accessFailure) return;
      const ok = await loadAccess(state.course.courseId, { epoch });
      if (!ok || !isCurrent(epoch, state.course.courseId)) return;
    }
    if (!canLoadDirectory() || state.directoryLoaded || state.directoryLoading) return;
    await loadDirectoryPage({
      cursor: null,
      append: false,
      query: state.filterQuery,
      epoch
    });
  }

  function buildRequest(op) {
    const draft = op.draft;
    if (op.method === "setCourseVisibility") {
      return {
        courseId: draft.courseId,
        expectedRevision: state.course.revision,
        visibility: draft.visibility,
        publicFileAccess: draft.publicFileAccess,
        confirmed: true,
        requestId: op.requestId
      };
    }
    if (op.method === "grantCourseAccess") {
      return {
        courseId: draft.courseId,
        userId: draft.userId,
        handle: draft.handle,
        canCopy: draft.canCopy,
        confirmed: true,
        requestId: op.requestId
      };
    }
    return {
      courseId: draft.courseId,
      userId: draft.userId,
      confirmed: true,
      requestId: op.requestId
    };
  }

  function enqueueOperation({ operation, draft, method, fallbackFocus = "" }) {
    if (!state.course || !canShareCourse(state.course)) return null;
    const op = {
      id: Date.now().toString(36) + "-" + (state.queue.length + 1),
      operation,
      draft: clone({ operation, ...draft }),
      method,
      requestId: createUuid(),
      request: null,
      status: "queued",
      readFailure: "",
      lastResult: null
    };
    state.queue.push(op);
    state.notice = "";
    if (!state.queue.some((item) => item !== op && item.status === "unresolved")) {
      state.writeFailure = "";
    }
    if (operation === "set_visibility" && draft.visibility === "public") {
      clearDirectoryState();
    }
    render({ fallbackFocus });
    void processQueue();
    return op;
  }

  function compareDraftWithConfirmed(draft, course, access) {
    if (draft.operation === "set_visibility") {
      return course.visibility === draft.visibility &&
        course.publicFileAccess === draft.publicFileAccess;
    }
    if (!access) return null;
    if (draft.operation === "revoke_access") {
      return !access.people.some((person) => person.userId === draft.userId);
    }
    const person = access.people.find((item) => item.userId === draft.userId);
    if (!person) return false;
    if (draft.operation === "grant_access") return person.canCopy === false;
    return person.canCopy === draft.canCopy;
  }

  async function reconcileOperation(op, epoch) {
    const courseId = op.draft.courseId;
    try {
      if (op.operation === "set_visibility") {
        const raw = await controller.getCourse(courseId);
        if (!isCurrent(epoch, courseId)) return { status: "stale" };
        const rawOwner = extractOwnerId(raw);
        if (state.courseOwnerId && rawOwner && rawOwner !== state.courseOwnerId) {
          return { status: "stale" };
        }
        const course = normalizeSharedCourse(raw, courseId);
        if (!canShareCourse(course)) return { status: "stale" };
        state.course = course;
        state.rawCourse = raw;
        if (rawOwner) state.courseOwnerId = rawOwner;
        const rawOwnerName = extractOwnerUsername(raw);
        if (rawOwnerName) state.courseOwnerUsername = rawOwnerName;
        if (course.visibility === "public") clearDirectoryState();
        return {
          status: compareDraftWithConfirmed(op.draft, course, null)
            ? "applied" : "not-applied"
        };
      }
      if (typeof controller.listCourseAccess === "function") {
        const raw = await controller.listCourseAccess(courseId);
        if (!isCurrent(epoch, courseId)) return { status: "stale" };
        const access = normalizeCoursePeople(raw, courseId);
        const previousOwner = state.access?.owner?.userId;
        if (previousOwner && access.owner?.userId &&
            previousOwner !== access.owner.userId) {
          return { status: "stale" };
        }
        state.access = access;
        state.accessLoaded = true;
        state.accessFailure = "";
        if (access.owner?.userId) {
          state.courseOwnerId = access.owner.userId;
          state.courseOwnerUsername = access.owner.username || state.courseOwnerUsername;
        }
        return {
          status: compareDraftWithConfirmed(op.draft, state.course, access)
            ? "applied" : "not-applied"
        };
      }
      const rawCourse = await controller.getCourse(courseId);
      if (!isCurrent(epoch, courseId)) return { status: "stale" };
      const course = normalizeSharedCourse(rawCourse, courseId);
      state.course = course;
      state.rawCourse = rawCourse;
      const embedded = extractEmbeddedAccess(rawCourse);
      if (embedded) {
        state.access = embedded;
        state.accessLoaded = true;
        return {
          status: compareDraftWithConfirmed(op.draft, course, embedded)
            ? "applied" : "not-applied"
        };
      }
      const query = op.draft.handle || "";
      const rawPage = await controller.listCourseAccessPeople(courseId, {
        cursor: null,
        limit: DIRECTORY_PAGE_SIZE,
        query
      });
      if (!isCurrent(epoch, courseId)) return { status: "stale" };
      const page = normalizeDirectoryPage(rawPage, courseId, null);
      if (!page.people.some((person) => person.accessKnown)) {
        return { status: "unknown" };
      }
      applyDirectoryAccessSnapshot(page.people);
      state.accessLoaded = true;
      return {
        status: compareDraftWithConfirmed(op.draft, course, state.access)
          ? "applied" : "not-applied"
      };
    } catch (error) {
      return { status: "read-error", error };
    }
  }

  function applyOperationToLocalConfirmed(op) {
    const draft = op.draft;
    const owner = state.access?.owner || (state.courseOwnerId
      ? { userId: state.courseOwnerId, username: state.courseOwnerUsername }
      : null) || resolveOwner(state);
    const grants = new Map((state.access?.people || []).map((person) =>
      [person.userId, { userId: person.userId, username: person.username,
        canCopy: person.canCopy === true }]));
    if (draft.operation === "revoke_access") {
      grants.delete(draft.userId);
    } else if (draft.operation === "grant_access" ||
        draft.operation === "set_copy_permission") {
      const prior = grants.get(draft.userId);
      grants.set(draft.userId, {
        userId: draft.userId,
        username: prior?.username || draft.handle,
        canCopy: draft.operation === "grant_access" ? false : draft.canCopy === true
      });
    }
    state.access = {
      owner: owner && owner.userId
        ? { userId: owner.userId, username: owner.username || "" } : null,
      people: [...grants.values()].filter((person) => person.userId !== owner?.userId)
    };
    state.accessLoaded = true;
  }

  function finishOperation(op, { epoch, result }) {
    if (!isCurrent(epoch, op.draft.courseId) || state.queue[0] !== op) return false;
    state.queue.shift();
    state.writeFailure = "";
    state.notice = successMessageFor(op);
    render();
    notifyChanged(op.operation, result);
    return true;
  }

  async function processQueue() {
    const epoch = dialogEpoch;
    if (!state.opened || (processing && processingEpoch === epoch)) return;
    processing = true;
    processingEpoch = epoch;
    try {
      while (state.opened && dialogEpoch === epoch && state.queue.length) {
        const op = state.queue[0];
        if (!op || op.status === "unresolved") break;

        const courseId = op.draft.courseId;
        if (!isCurrent(epoch, courseId)) break;
        op.status = "running";
        if (!op.request) op.request = buildRequest(op);
        state.statusBusy = true;
        state.writeFailure = "";
        state.notice = "";
        render();
        let result = null;
        let writeError = null;
        try {
          result = await controller[op.method](clone(op.request));
        } catch (error) {
          writeError = error;
        }
        if (!isCurrent(epoch, courseId) || state.queue[0] !== op) return;
        if (writeError) {
          if (!ambiguousWriteFailure(writeError)) {
            state.queue.shift();
            state.writeFailure = writeFailureMessage(writeError);
            state.notice = "";
            if (op.operation === "set_visibility" && isRevisionConflict(writeError)) {
              try {
                const raw = await controller.getCourse(courseId);
                if (!isCurrent(epoch, courseId)) return;
                state.course = normalizeSharedCourse(raw, courseId);
                state.rawCourse = raw;
              } catch {
                // A próxima tentativa volta a reler o curso.
              }
            }
            render();
            continue;
          }
          op.status = "unresolved";
          op.readFailure = "";
          state.writeFailure = writeFailureMessage(writeError);
          state.notice = "";
          render();
          break;
        }
        if (result?.rateLimited) {
          state.queue.shift();
          state.writeFailure =
            "Limite de concessões atingido. Aguarde alguns minutos antes de tentar novamente.";
          state.notice = "";
          render();
          continue;
        }
        op.lastResult = result;
        const reconciliation = await reconcileOperation(op, epoch);
        if (!isCurrent(epoch, courseId) || state.queue[0] !== op) return;
        if (reconciliation.status === "applied") {
          finishOperation(op, { epoch, result });
          continue;
        }
        if (reconciliation.status === "unknown") {
          applyOperationToLocalConfirmed(op);
          finishOperation(op, { epoch, result });
          continue;
        }
        op.status = "unresolved";
        if (reconciliation.status === "not-applied") {
          op.readFailure = "A alteração ainda não aparece na releitura.";
          state.writeFailure = "Não foi possível confirmar a alteração pela releitura.";
        } else if (reconciliation.status === "read-error") {
          op.readFailure = writeFailureMessage(reconciliation.error);
          state.writeFailure = op.readFailure;
        } else {
          op.readFailure = "O estado lido não corresponde mais a esta conta ou curso.";
          state.writeFailure = op.readFailure;
        }
        state.notice = "";
        render();
        break;
      }
    } finally {
      if (processingEpoch === epoch) {
        processing = false;
        if (state.opened && dialogEpoch === epoch) {
          state.statusBusy = false;
          render();
          await ensurePrivateData(epoch);
        }
      }
    }
  }

  async function confirmPending() {
    if (!state.opened || state.confirming ||
        (processing && processingEpoch === dialogEpoch)) return false;
    const op = state.queue[0];
    const epoch = dialogEpoch;
    const courseId = op?.draft?.courseId;
    if (!op || op.status !== "unresolved" || !isCurrent(epoch, courseId)) return false;
    state.confirming = true;
    state.statusBusy = true;
    op.status = "running";
    render();
    try {
      const outcome = await reconcileOperation(op, epoch);
      if (!isCurrent(epoch, courseId) || state.queue[0] !== op) return false;
      if (outcome.status === "applied") {
        finishOperation(op, { epoch, result: op.lastResult });
        return true;
      }
      if (outcome.status === "unknown" && op.lastResult != null) {
        applyOperationToLocalConfirmed(op);
        finishOperation(op, { epoch, result: op.lastResult });
        return true;
      }
      if (outcome.status === "read-error" || outcome.status === "stale") {
        op.status = "unresolved";
        op.readFailure = outcome.status === "read-error"
          ? writeFailureMessage(outcome.error)
          : "O estado lido não corresponde mais a esta conta ou curso.";
        state.writeFailure = op.readFailure;
        return false;
      }
      op.status = "queued";
      return true;
    } finally {
      if (isCurrent(epoch, courseId)) {
        state.confirming = false;
        state.statusBusy = false;
        if (state.queue[0] === op && op.status === "unresolved") render();
        else if (state.queue[0] === op && op.status === "queued") {
          void processQueue();
        } else {
          render();
          void processQueue();
        }
      }
    }
  }

  async function retryAccess() {
    if (!state.course || !isCurrent(dialogEpoch, state.course.courseId)) return;
    const epoch = dialogEpoch;
    state.accessFailure = "";
    state.accessLoaded = false;
    await ensurePrivateData(epoch);
  }

  async function retryDirectory() {
    if (!state.course || state.directoryLoading) return;
    const epoch = dialogEpoch;
    if (state.directoryFailureAppend && state.nextCursor != null) {
      await loadDirectoryPage({
        cursor: state.nextCursor,
        append: true,
        query: state.filterQuery,
        epoch
      });
      return;
    }
    state.directoryFailure = "";
    state.directoryFailureAppend = false;
    state.nextCursor = null;
    await loadDirectoryPage({
      cursor: null,
      append: false,
      query: state.filterQuery,
      epoch
    });
  }

  function handleFilterInput(value) {
    state.filter = String(value == null ? "" : value);
    state.filterQuery = normalizeFilterQuery(state.filter);
    directoryEpoch += 1;
    clearFilterTimer();
    state.directory = [];
    state.directoryLoaded = false;
    state.directoryLoading = false;
    state.directoryAppend = false;
    state.nextCursor = null;
    state.directoryFailure = "";
    state.directoryFailureAppend = false;
    render({ resetListScroll: true });
    if (!canLoadDirectory()) return;
    const expectedQuery = state.filterQuery;
    const expectedEpoch = dialogEpoch;
    filterTimer = globalThis.setTimeout(() => {
      filterTimer = null;
      if (!isCurrent(expectedEpoch, state.courseId) ||
          state.filterQuery !== expectedQuery || !canLoadDirectory()) return;
      void loadDirectoryPage({
        cursor: null,
        append: false,
        query: expectedQuery,
        epoch: expectedEpoch
      });
    }, FILTER_DEBOUNCE_MS);
    filterTimer?.unref?.();
  }

  function enqueueVisibility(value, fileAccessValue) {
    if (!state.course || !canShareCourse(state.course)) return;
    const projection = computeProjection(state);
    const visibility = value === "public" ? "public" : value === "private" ? "private" : "";
    if (!visibility) return;
    let publicFileAccess = projection.course.publicFileAccess === "available"
      ? "available" : "restricted";
    if (fileAccessValue === "available" || fileAccessValue === "restricted") {
      publicFileAccess = fileAccessValue;
    }
    if (projection.course.visibility === visibility &&
        projection.course.publicFileAccess === publicFileAccess) return;
    enqueueOperation({
      operation: "set_visibility",
      draft: {
        courseId: state.course.courseId,
        visibility,
        publicFileAccess
      },
      method: "setCourseVisibility",
      fallbackFocus: visibility === "public"
        ? "[data-course-sharing-visibility]"
        : "[data-course-sharing-filter]"
    });
  }

  function handleClick(event) {
    if (!state.opened) return;
    const node = event.target?.closest?.("[data-course-sharing-action]");
    if (!node || node.disabled === true) return;
    const action = node.dataset?.courseSharingAction;
    if (action === "info") {
      dialog.querySelector("#course-public-info")?.showModal();
      return;
    }
    if (action === "close" || action === "close-info") {
      handleBack();
      return;
    }
    if (action === "retry-load") {
      void open(state.courseId);
      return;
    }
    if (action === "retry-access") {
      void retryAccess();
      return;
    }
    if (action === "retry-people") {
      void retryDirectory();
      return;
    }
    if (action === "load-more-people") {
      if (!state.directoryLoading && state.nextCursor != null && canLoadDirectory()) {
        void loadDirectoryPage({
          cursor: state.nextCursor,
          append: true,
          query: state.filterQuery
        });
      }
      return;
    }
    if (action === "confirm-pending") {
      event.preventDefault?.();
      void confirmPending();
      return;
    }
    if (!state.course || !canShareCourse(state.course)) return;
    const projection = computeProjection(state);
    if (projection.course.visibility !== "private" || state.course.visibility !== "private") {
      return;
    }
    const userId = String(node.dataset?.userId || "").toLowerCase();
    if (!UUID_PATTERN.test(userId)) return;
    if (state.accessFailure || !state.accessLoaded) return;
    const rows = buildPeopleRows(state, projection).rows;
    const row = rows.find((candidate) => candidate.userId === userId);
    if (!row) return;
    if (action === "grant-access") {
      if (row.hasAccess) return;
      enqueueOperation({
        operation: "grant_access",
        draft: {
          courseId: state.course.courseId,
          userId,
          handle: row.username,
          canCopy: false
        },
        method: "grantCourseAccess",
        fallbackFocus:
          '[data-course-sharing-action="set-copy-permission"][data-user-id="' + userId + '"]'
      });
      return;
    }
    if (action === "set-copy-permission") {
      if (!row.hasAccess) return;
      const canCopy = !row.canCopy;
      enqueueOperation({
        operation: "set_copy_permission",
        draft: {
          courseId: state.course.courseId,
          userId,
          handle: row.username,
          canCopy
        },
        method: "grantCourseAccess"
      });
      return;
    }
    if (action === "revoke-access") {
      if (!row.hasAccess) return;
      const fallbackFocus = row.isDirectory
        ? '[data-course-sharing-action="grant-access"][data-user-id="' + userId + '"]'
        : "[data-course-sharing-filter]";
      enqueueOperation({
        operation: "revoke_access",
        draft: {
          courseId: state.course.courseId,
          userId,
          handle: row.username
        },
        method: "revokeCourseAccess",
        fallbackFocus
      });
    }
  }

  function handleChange(event) {
    if (!state.opened) return;
    if (event.target?.matches?.("[data-course-sharing-visibility]")) {
      enqueueVisibility(String(event.target.value || ""), undefined);
      return;
    }
    if (event.target?.matches?.("[data-course-sharing-file-access]")) {
      const projection = computeProjection(state);
      if (projection.course.visibility !== "public") return;
      enqueueVisibility("public", String(event.target.value || ""));
    }
  }

  function handleInput(event) {
    if (!state.opened) return;
    if (event.target?.matches?.("[data-course-sharing-filter]")) {
      handleFilterInput(event.target.value);
    }
  }

  function handleKeyDown(event) {
    if (!state.opened) return;
    if (event.key === "Escape") {
      event.preventDefault?.();
      event.stopPropagation?.();
      handleBack();
    }
  }

  async function open(courseId) {
    const normalizedId = String(courseId || "").trim().toLowerCase();
    if (!COURSE_ID_PATTERN.test(normalizedId)) {
      throw new TypeError("Curso inválido para acesso.");
    }
    const epoch = ++dialogEpoch;
    if (!dialog.open) opener = documentValue.activeElement || null;
    clearFilterTimer();
    directoryEpoch += 1;
    state = createInitialState(normalizedId);
    state.opened = true;
    state.loading = true;
    processing = false;
    processingEpoch = epoch;
    render();
    if (!dialog.open) dialog.showModal?.();
    globalThis.queueMicrotask?.(() => {
      if (!isCurrent(epoch, normalizedId)) return;
      dialog.querySelector?.("#course-sharing-title")?.focus?.({ preventScroll: true });
    });
    try {
      const rawCourse = await controller.getCourse(normalizedId);
      if (!isCurrent(epoch, normalizedId)) return false;
      const course = normalizeSharedCourse(rawCourse, normalizedId);
      state.course = course;
      state.rawCourse = rawCourse;
      state.courseOwnerId = extractOwnerId(rawCourse);
      state.courseOwnerUsername = extractOwnerUsername(rawCourse);
      state.loading = false;
      if (!canShareCourse(course)) {
        render();
        return true;
      }
      render();
      await ensurePrivateData(epoch);
      return isCurrent(epoch, normalizedId);
    } catch (error) {
      if (!isCurrent(epoch, normalizedId)) return false;
      state.loading = false;
      state.failure = classifySharingError(error).message;
      render();
      return false;
    }
  }

  function closeDialog() {
    dialogEpoch += 1;
    directoryEpoch += 1;
    clearFilterTimer();
    state.opened = false;
    state.queue = [];
    state.directoryLoading = false;
    processing = false;
    processingEpoch = dialogEpoch;
    if (dialog.open) dialog.close?.();
    const returnTo = opener;
    opener = null;
    if (returnTo && returnTo.isConnected !== false) {
      returnTo.focus?.({ preventScroll: true });
    }
  }

  function handleBack() {
    if (!state.opened) return false;
    const info = dialog.querySelector?.("#course-public-info");
    if (info?.open) {
      info.close();
      dialog.querySelector('[data-course-sharing-action="info"]')?.focus();
      return true;
    }
    closeDialog();
    return true;
  }

  dialog.addEventListener("click", handleClick);
  dialog.addEventListener("change", handleChange);
  dialog.addEventListener("input", handleInput);
  dialog.addEventListener("keydown", handleKeyDown);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault?.();
    handleBack();
  });
  dialog.addEventListener("close", () => {
    if (!state.opened) return;
    dialogEpoch += 1;
    directoryEpoch += 1;
    clearFilterTimer();
    state.opened = false;
    state.queue = [];
    processing = false;
    opener = null;
  });

  function destroy() {
    dialogEpoch += 1;
    directoryEpoch += 1;
    clearFilterTimer();
    state.opened = false;
    state.queue = [];
    processing = false;
    opener = null;
    dialog.remove?.();
  }

  return Object.freeze({ open, handleBack, destroy });
}
