import { createUuid, UUID_PATTERN } from "../domain/identifiers.js";
import { buildCourseStudyRoute } from "../domain/courseStudyRoute.js";
import { publicErrorMessage } from "./publicErrorMessage.js";
import { renderUiIcon } from "./renderUiIcons.js";

const PEOPLE_CONTRACT = "aralearn.course-people.v3";
const PERSON_HANDLE_PATTERN = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/u;
const COURSE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SEARCH_DEBOUNCE_MS = 250;
const FEEDBACK_TIMEOUT_MS = 3500;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizePerson(value, label, { searchResult = false, accessGrant = false } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} inválida.`);
  }
  const userId = text(value.userId).toLowerCase();
  const handle = text(value.handle) || null;
  const avatarObjectKey = text(value.avatarObjectKey) || null;
  if (!UUID_PATTERN.test(userId) ||
      (handle && !PERSON_HANDLE_PATTERN.test(handle)) ||
      accessGrant && typeof value.canCopy !== "boolean") {
    throw new TypeError(`${label} inválida.`);
  }
  return Object.freeze({
    userId,
    handle,
    avatarObjectKey,
    ...(searchResult ? { avatarUrl: value.avatarUrl || null } : {}),
    ...(accessGrant ? { canCopy: value.canCopy } : {}),
    grantedAt: text(value.grantedAt) || null
  });
}

function normalizeCoursePeople(value, courseId) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.contract !== PEOPLE_CONTRACT ||
      value.courseId !== courseId ||
      !Array.isArray(value.people)) {
    throw new TypeError("A lista de pessoas do curso é inválida.");
  }
  const owner = normalizePerson(value.owner, "Pessoa proprietária");
  const people = value.people.map((person) =>
    normalizePerson(person, "Pessoa com acesso", { accessGrant: true }));
  if (people.some((person) => person.userId === owner.userId) ||
      new Set(people.map((person) => person.userId)).size !== people.length) {
    throw new TypeError("A lista de pessoas do curso é inconsistente.");
  }
  return Object.freeze({ owner, people: Object.freeze(people) });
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
      message: "O curso mudou durante a leitura. Recarregue para ver a versão atual."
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
    return Object.freeze({ kind: "error", message: "Leitura cancelada. Tente novamente." });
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
        ? "A leitura excedeu o tempo limite. Tente novamente."
        : /fetch|network|connection|socket|offline/u.test(`${code} ${technicalMessage}`)
          ? "Não foi possível alcançar o serviço. Verifique a conexão e tente novamente."
          : "Não foi possível carregar esta área agora.";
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
    return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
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
    "pt404"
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

function pendingWriteMatches(pending, draft) {
  return pending != null && JSON.stringify(pending.draft) === JSON.stringify(draft);
}

function ambiguousWriteFailureMessage(error) {
  return `${writeFailureMessage(error)} Tente novamente para confirmar a mesma operação.`;
}

function selectorForActionNode(node) {
  const action = node?.dataset?.courseSharingAction;
  if (!action) return "";
  let selector = `[data-course-sharing-action="${action}"]`;
  if (node.dataset?.userId) selector += `[data-user-id="${node.dataset.userId}"]`;
  return selector;
}

function focusSelectorFor(element) {
  if (!element) return "";
  if (element.id) return `#${element.id}`;
  const action = element.dataset?.courseSharingAction ||
    element.getAttribute?.("data-course-sharing-action");
  if (action) {
    let selector = `[data-course-sharing-action="${action}"]`;
    const userId = element.dataset?.userId || element.getAttribute?.("data-user-id");
    if (userId) selector += `[data-user-id="${userId}"]`;
    return selector;
  }
  if (element.matches?.("[data-course-sharing-visibility]")) {
    return "[data-course-sharing-visibility]";
  }
  return "";
}

function renderPersonAvatar(person, avatarUrls) {
  const source = person?.avatarUrl || (person?.avatarObjectKey
    ? avatarUrls?.get?.(person.avatarObjectKey) || ""
    : "");
  return source
    ? `<img class="course-sharing-avatar" src="${escapeHtml(source)}" alt="">`
    : `<span class="course-sharing-avatar is-fallback">${renderUiIcon(
        "account", "course-sharing-icon"
      )}</span>`;
}

function renderPersonRow(person, { owner = false, avatarUrls = null, busy = false,
  pendingCommand = null, unavailable = false } = {}) {
  const name = person.handle ? `@${person.handle}` : "Identificador ainda não escolhido";
  const recovering = pendingCommand?.draft?.operation === "set_copy_permission" &&
    pendingCommand.draft.userId === person.userId;
  const recoveringRevoke = pendingCommand?.draft?.operation === "revoke_access" &&
    pendingCommand.draft.userId === person.userId;
  const copyLabel = recovering ? `Confirmar permissão de cópia de ${name}`
    : `${person.canCopy ? "Revogar permissão de cópia de" : "Permitir cópia para"} ${name}`;
  const blocked = busy || unavailable && !recovering || pendingCommand && !recovering;
  return '<article class="course-sharing-person">' +
    renderPersonAvatar(person, avatarUrls) +
    `<div><strong>${escapeHtml(name)}</strong><span>${owner ? "Proprietário" :
      person.canCopy ? "Estudo e cópia independente" : "Acesso ao Estudo"}</span></div>` +
    (owner ? "" : '<div class="course-sharing-person-actions">' +
      '<button type="button" data-course-sharing-action="set-copy-permission"' +
      ` data-user-id="${escapeHtml(person.userId)}" aria-pressed="${person.canCopy === true}"` +
      ` aria-label="${escapeHtml(copyLabel)}" title="${escapeHtml(copyLabel)}"` +
      `${blocked || !person.handle ? " disabled" : ""}>` +
      renderUiIcon("copy", "course-sharing-button-icon") + '</button>' +
      '<button type="button" data-course-sharing-action="revoke-access"' +
      ` data-user-id="${escapeHtml(person.userId)}" data-display-name="${escapeHtml(name)}"` +
      ` aria-label="Revogar acesso de ${escapeHtml(name)}" title="Revogar acesso"` +
      `${busy || (pendingCommand || unavailable) && !recoveringRevoke ? " disabled" : ""}>` +
      renderUiIcon("trash", "course-sharing-button-icon") + "</button></div>") +
    "</article>";
}

function renderStatePanel({ title, message, action = "", actionLabel = "" }) {
  return '<section class="course-sharing-state is-error" role="alert">' +
    renderUiIcon("remove-state", "course-sharing-state-icon") +
    `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p>` +
    (action && actionLabel
      ? '<button type="button" class="course-sharing-icon-action"' +
        ` data-course-sharing-action="${escapeHtml(action)}"` +
        ` aria-label="${escapeHtml(actionLabel)}" title="${escapeHtml(actionLabel)}">` +
        `${renderUiIcon("rotate", "course-sharing-button-icon")}</button>`
      : "") +
    "</section>";
}

function renderPeopleSearchResults(state) {
  if (state.peopleSearchLoading) return '<p role="status">Buscando identificadores…</p>';
  if (state.peopleSearchError) return `<p role="status">${escapeHtml(state.peopleSearchError)}</p>`;
  if (!state.peopleCandidates?.length) return "";
  return '<div id="course-sharing-candidates" role="listbox" aria-label="Pessoas encontradas">' +
    state.peopleCandidates.map((person) =>
      `<button type="button" role="option" aria-selected="false" data-course-sharing-action="select-access-person" data-user-id="${escapeHtml(person.userId)}">${renderPersonAvatar(person, state.avatarUrls)}<span>@${escapeHtml(person.handle)}</span></button>`
    ).join("") + "</div>";
}

function renderGrantForm(state) {
  return '<form class="course-sharing-grant" data-course-sharing-grant>' +
    '<label class="course-sharing-visually-hidden" for="course-sharing-access-handle">Identificador da pessoa</label>' +
    '<input id="course-sharing-access-handle" name="handle" maxlength="31" role="combobox"' +
    ' aria-autocomplete="list" aria-controls="course-sharing-candidates" aria-expanded="false"' +
    ' autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="@identificador"' +
    ` value="${escapeHtml(state.grantDraftHandle)}">` +
    `<button id="course-sharing-grant-submit" type="submit" aria-label="Conceder acesso" title="Conceder acesso"${state.grantSelectedPerson ? "" : " disabled"}>` +
    renderUiIcon("save", "course-sharing-button-icon") + "</button>" +
    '<button type="button" data-course-sharing-action="cancel-grant" aria-label="Cancelar" title="Cancelar">' +
    renderUiIcon("remove-state", "course-sharing-button-icon") + "</button>" +
    '<div class="course-sharing-search-results" data-sharing-search-results>' +
    renderPeopleSearchResults(state) + "</div></form>";
}

function renderVisibilityForm(state, { visibility, fileAccess }) {
  return '<form class="course-sharing-visibility-form" data-course-sharing-visibility-form>' +
    '<label>Acesso ao curso<select name="visibility" data-course-sharing-visibility>' +
    `<option value="private"${visibility === "private" ? " selected" : ""}>Privado</option>` +
    `<option value="public"${visibility === "public" ? " selected" : ""}>Público</option>` +
    "</select></label>" +
    (visibility === "public"
      ? '<label>Arquivos para visitantes<select name="publicFileAccess">' +
        `<option value="restricted"${fileAccess === "restricted" ? " selected" : ""}>Restritos a pessoas autorizadas</option>` +
        `<option value="available"${fileAccess === "available" ? " selected" : ""}>Disponíveis para estudo</option>` +
        "</select></label>" +
        "<p>As exceções de cada fonte continuam valendo. Arquivos já abertos ou baixados não podem ser recolhidos.</p>"
      : "") +
    '<div class="course-sharing-visibility-actions">' +
    `<button id="course-sharing-save-visibility" type="submit" aria-label="Salvar acesso ao curso" title="Salvar acesso ao curso"${state.busy ? " disabled" : ""}>` +
    renderUiIcon("save", "course-sharing-button-icon") + "</button>" +
    `<a href="${escapeHtml(buildCourseStudyRoute([state.course.courseId]))}" aria-label="Abrir link de estudo" title="Abrir link de estudo">` +
    renderUiIcon("arrow-right", "course-sharing-button-icon") + "</a></div></form>";
}

function renderPeopleSection(state) {
  const people = state.people;
  const pendingCopy = state.pendingCommand?.draft?.operation === "set_copy_permission";
  const content = state.peopleLoading && !people
    ? '<p class="course-sharing-loading" role="status">Carregando pessoas…</p>'
    : !people
      ? renderStatePanel({
          title: "Pessoas indisponíveis",
          message: state.peopleFailure || "Não foi possível consultar os acessos.",
          action: "retry-people",
          actionLabel: "Tentar novamente"
        })
      : renderPersonRow(people.owner, { owner: true, avatarUrls: state.avatarUrls }) +
        (people.people.length
          ? `<div class="course-sharing-people-list">${people.people.map((person) =>
              renderPersonRow(person, { avatarUrls: state.avatarUrls,
                busy: state.busy || state.peopleLoading,
                pendingCommand: state.pendingCommand,
                unavailable: Boolean(state.peopleFailure) })).join("")}</div>`
          : `<p class="course-sharing-people-empty">${state.course.visibility === "public" ? "Qualquer pessoa pode estudar. Não há concessões individuais." : "Somente você tem acesso."}</p>`);
  const visibility = state.visibilityDraft?.visibility || state.course.visibility || "private";
  const fileAccess = state.visibilityDraft?.publicFileAccess || state.course.publicFileAccess || "restricted";
  return '<section class="course-sharing-section course-sharing-people"' +
    ' aria-labelledby="course-sharing-people-title">' +
    '<h3 id="course-sharing-people-title">Pessoas e acesso</h3>' +
    '<header class="course-sharing-people-toolbar" aria-label="Ações de acesso">' +
    '<button type="button" class="course-sharing-people-add"' +
    ` data-course-sharing-action="open-grant" aria-label="Conceder acesso" title="Conceder acesso"${state.busy || pendingCopy || state.pendingCommand?.draft?.operation === "revoke_access" ? " disabled" : ""}>` +
    renderUiIcon("add", "course-sharing-button-icon") + "</button></header>" +
    '<details class="course-sharing-settings" data-course-sharing-settings' +
    (state.settingsOpen ? " open" : "") + ">" +
    "<summary>Acesso e cópia</summary>" +
    renderVisibilityForm(state, { visibility, fileAccess }) +
    '<p class="course-sharing-copy-help">Acesso ao Estudo não permite copiar ou editar o original. Autorize a cópia separadamente para cada pessoa. As cópias e seus arquivos permanecem após revogar a permissão.</p>' +
    "</details>" +
    (state.grantOpen ? renderGrantForm(state) : "") +
    `<div class="course-sharing-people-content">${content}</div></section>`;
}

function renderFeedbackExplanation(state) {
  if (!state.peopleFailure) return "";
  const pending = state.pendingCommand;
  const pendingCopy = pending?.draft?.operation === "set_copy_permission";
  return '<section class="course-sharing-feedback-explanation" aria-label="Aviso">' +
    `<p role="alert">${escapeHtml(state.peopleFailure)}</p>` +
    (pendingCopy
      ? "<p>Use o botão de cópia da pessoa para confirmar o mesmo pedido.</p>" +
        '<button type="button" class="course-sharing-icon-action" data-course-sharing-action="cancel-copy-permission"' +
        ' aria-label="Encerrar recuperação da permissão de cópia" title="Encerrar recuperação da permissão de cópia">' +
        renderUiIcon("remove-state", "course-sharing-button-icon") + "</button>"
      : pending
        ? "<p>Repita a mesma ação para confirmar o mesmo pedido ou encerre a recuperação para reler os dados.</p>" +
          '<button type="button" class="course-sharing-icon-action" data-course-sharing-action="cancel-pending-recovery"' +
          ' aria-label="Encerrar recuperação" title="Encerrar recuperação">' +
          renderUiIcon("remove-state", "course-sharing-button-icon") + "</button>"
        : '<button type="button" class="course-sharing-icon-action" data-course-sharing-action="retry-people"' +
          ' aria-label="Atualizar acessos" title="Atualizar acessos">' +
          renderUiIcon("rotate", "course-sharing-button-icon") + "</button>") +
    "</section>";
}

function renderTransientFeedback(state) {
  if (!state.peopleMessage) return "";
  return '<div class="course-sharing-notice course-sharing-transient-feedback">' +
    `<p role="status">${escapeHtml(state.peopleMessage)}</p>` +
    '<button type="button" data-course-sharing-action="dismiss-feedback" aria-label="Fechar aviso" title="Fechar aviso">' +
    renderUiIcon("remove-state", "course-sharing-button-icon") + "</button></div>";
}

function renderActionConfirmation(confirmation) {
  if (!confirmation) return "";
  const tone = confirmation.tone || "danger";
  const confirmClass = tone === "danger"
    ? "is-danger"
    : tone === "primary"
      ? "is-primary"
      : "course-sharing-secondary";
  const icon = confirmation.icon || (tone === "danger" ? "trash" : "ready-state");
  return '<div class="course-sharing-confirm-backdrop" data-course-sharing-confirm-backdrop>' +
    '<section class="course-sharing-confirm-dialog" role="alertdialog" aria-modal="true"' +
    ` data-confirmation-tone="${escapeHtml(tone)}"` +
    ' aria-labelledby="course-sharing-confirm-title" aria-describedby="course-sharing-confirm-message">' +
    '<h2 id="course-sharing-confirm-title">Confirmar ação</h2>' +
    `<p id="course-sharing-confirm-message">${escapeHtml(confirmation.message)}</p>` +
    '<div class="course-sharing-confirm-actions">' +
    '<button type="button" data-course-sharing-action="cancel-action-confirmation"' +
    ' aria-label="Cancelar" title="Cancelar">' +
    `${renderUiIcon("remove-state", "course-sharing-button-icon")}</button>` +
    `<button type="button" class="${confirmClass}"` +
    ' data-course-sharing-action="confirm-action-confirmation"' +
    ` aria-label="${escapeHtml(confirmation.confirmLabel || "Confirmar")}"` +
    ` title="${escapeHtml(confirmation.confirmLabel || "Confirmar")}">` +
    `${renderUiIcon(icon, "course-sharing-button-icon")}</button></div></section></div>`;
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
      title: "Compartilhamento indisponível",
      message: state.failure,
      action: "retry-load",
      actionLabel: "Tentar novamente"
    });
  } else if (state.course && !canShareCourse(state.course)) {
    content = '<section class="course-sharing-state is-error" role="alert">' +
      renderUiIcon("remove-state", "course-sharing-state-icon") +
      "<h3>Somente o proprietário</h3><p>Somente o proprietário pode compartilhar este curso.</p></section>";
  } else if (state.course) {
    content = renderFeedbackExplanation(state) +
      renderPeopleSection(state) +
      renderTransientFeedback(state);
  }
  return '<header class="course-sharing-header">' +
    '<h2 id="course-sharing-title" tabindex="-1">Compartilhar curso</h2>' +
    '<button type="button" class="course-sharing-close" data-course-sharing-action="close"' +
    ' aria-label="Fechar" title="Fechar">' +
    renderUiIcon("remove-state", "course-sharing-button-icon") + "</button></header>" +
    `<div class="course-sharing-body"><p id="course-sharing-description" class="course-sharing-course">${escapeHtml(description)}</p>` +
    content + "</div>" +
    renderActionConfirmation(state.actionConfirmation);
}

function createInitialState(courseId = "") {
  return {
    opened: false,
    courseId,
    course: null,
    loading: false,
    failure: "",
    people: null,
    peopleLoading: false,
    peopleFailure: "",
    peopleMessage: "",
    busy: false,
    settingsOpen: false,
    grantOpen: false,
    grantDraftHandle: "",
    grantSelectedPerson: null,
    peopleCandidates: [],
    peopleSearchLoading: false,
    peopleSearchError: "",
    visibilityDraft: null,
    pendingCommand: null,
    actionConfirmation: null,
    lastActionFocus: "",
    avatarUrls: new Map()
  };
}

export function createCourseSharingDialog({ root, controller, onChanged = null } = {}) {
  const documentValue = root?.ownerDocument || globalThis.document || null;
  if (!root || typeof root.append !== "function" || !documentValue ||
      typeof documentValue.createElement !== "function") {
    throw new TypeError("Elemento raiz do compartilhamento de cursos ausente.");
  }
  for (const method of [
    "getCourse",
    "listCourseAccess",
    "searchCourseAccessPeople",
    "grantCourseAccess",
    "revokeCourseAccess",
    "setCourseVisibility"
  ]) {
    if (typeof controller?.[method] !== "function") {
      throw new TypeError(`Controle de cursos sem ${method}.`);
    }
  }
  if (onChanged != null && typeof onChanged !== "function") {
    throw new TypeError("Observador de alterações do compartilhamento inválido.");
  }

  const urlValue = globalThis.URL || null;
  const dialog = documentValue.createElement("dialog");
  dialog.className = "course-sharing-dialog";
  dialog.setAttribute("aria-labelledby", "course-sharing-title");
  dialog.setAttribute("aria-describedby", "course-sharing-description");
  root.append(dialog);

  let state = createInitialState();
  let dialogEpoch = 0;
  let opener = null;
  let feedbackTimer = null;
  let peopleSearchEpoch = 0;
  let peopleSearchTimer = null;

  function isCurrent(epoch, courseId) {
    return state.opened && dialogEpoch === epoch && state.courseId === courseId;
  }

  function clearAvatarUrls() {
    state.avatarUrls.forEach((source) => urlValue?.revokeObjectURL?.(source));
    state.avatarUrls.clear();
  }

  function clearPeopleSearch() {
    peopleSearchEpoch += 1;
    if (peopleSearchTimer !== null) globalThis.clearTimeout(peopleSearchTimer);
    peopleSearchTimer = null;
    state.grantSelectedPerson = null;
    state.peopleCandidates = [];
    state.peopleSearchLoading = false;
    state.peopleSearchError = "";
  }

  function activeDialogFocusSelector() {
    const active = documentValue?.activeElement;
    if (!active) return "";
    if (typeof dialog.contains === "function" && !dialog.contains(active)) return "";
    return focusSelectorFor(active);
  }

  function scheduleFeedbackDismissal() {
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    if (state.busy || !state.peopleMessage) return;
    const message = state.peopleMessage;
    feedbackTimer = globalThis.setTimeout(() => {
      feedbackTimer = null;
      if (!state.opened || state.busy || state.peopleMessage !== message) return;
      const notice = dialog.querySelector?.(".course-sharing-transient-feedback");
      const active = documentValue?.activeElement;
      if (notice && active && notice.contains?.(active)) return;
      dismissFeedback({ restoreFocus: true });
    }, FEEDBACK_TIMEOUT_MS);
    feedbackTimer?.unref?.();
  }

  function dismissFeedback({ restoreFocus = false } = {}) {
    if (!state.peopleMessage && feedbackTimer === null) return false;
    state.peopleMessage = "";
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    const focus = restoreFocus
      ? state.lastActionFocus || activeDialogFocusSelector() ||
        '[data-course-sharing-action="close"]'
      : "";
    render({ focus });
    return true;
  }

  function render({ focus = "" } = {}) {
    if (!state.opened) return;
    const preserved = focus || activeDialogFocusSelector();
    const settings = dialog.querySelector?.("[data-course-sharing-settings]");
    if (settings && typeof settings.open === "boolean") state.settingsOpen = settings.open;
    const scrollTop = dialog.open && settings ? dialog.querySelector(".course-sharing-body")?.scrollTop : 0;
    dialog.innerHTML = renderSharingDialog(state);
    if (scrollTop && dialog.querySelector("[data-course-sharing-settings]")) {
      dialog.querySelector(".course-sharing-body").scrollTop = scrollTop;
    }
    scheduleFeedbackDismissal();
    if (preserved) {
      globalThis.queueMicrotask?.(() => {
        dialog.querySelector?.(preserved)?.focus?.({ preventScroll: true });
      });
    }
  }

  function openActionConfirmation({
    message,
    confirmLabel,
    tone = "danger",
    icon = "",
    execute,
    triggerSelector = ""
  }) {
    if (!String(message || "").trim() || typeof execute !== "function") return false;
    state.actionConfirmation = {
      message: String(message).trim(),
      confirmLabel: String(confirmLabel || "Confirmar").trim(),
      tone,
      icon: icon || (tone === "danger" ? "trash" : "ready-state"),
      execute,
      triggerSelector: triggerSelector || activeDialogFocusSelector()
    };
    render({ focus: '[data-course-sharing-action="cancel-action-confirmation"]' });
    return true;
  }

  function closeActionConfirmation({ restoreFocus = true } = {}) {
    if (!state.actionConfirmation) return false;
    const triggerSelector = state.actionConfirmation.triggerSelector;
    state.actionConfirmation = null;
    render({
      focus: restoreFocus
        ? triggerSelector || '[data-course-sharing-action="close"]'
        : ""
    });
    return true;
  }

  function confirmAction() {
    const execute = state.actionConfirmation?.execute;
    if (typeof execute !== "function") return false;
    const triggerSelector = state.actionConfirmation.triggerSelector;
    state.actionConfirmation = null;
    if (triggerSelector) state.lastActionFocus = triggerSelector;
    render({ focus: triggerSelector || "" });
    void Promise.resolve().then(execute);
    return true;
  }

  function trapConfirmationTab(event) {
    if (event?.key !== "Tab") return false;
    const controls = [...(dialog.querySelectorAll?.(
      ".course-sharing-confirm-dialog button:not(:disabled)"
    ) || [])];
    if (controls.length === 0) return false;
    const first = controls[0];
    const last = controls.at(-1);
    const active = documentValue?.activeElement;
    let destination = null;
    if (!controls.includes(active)) destination = event.shiftKey ? last : first;
    else if (event.shiftKey && active === first) destination = last;
    else if (!event.shiftKey && active === last) destination = first;
    if (!destination) return false;
    destination.focus?.({ preventScroll: true });
    event.preventDefault?.();
    return true;
  }

  function paintPeopleSearch() {
    const host = dialog.querySelector?.("[data-sharing-search-results]");
    if (!host) return;
    host.innerHTML = renderPeopleSearchResults(state);
    dialog.querySelector?.("#course-sharing-access-handle")?.setAttribute?.(
      "aria-expanded", String(state.peopleCandidates.length > 0));
    const submit = dialog.querySelector?.("[data-course-sharing-grant] [type='submit']");
    if (submit) submit.disabled = state.busy || !state.grantSelectedPerson;
  }

  function searchPeople() {
    clearPeopleSearch();
    const query = state.grantDraftHandle.trim().replace(/^@/u, "").toLowerCase();
    const courseId = state.course?.courseId;
    if (!courseId || query.length < 2) {
      state.peopleSearchError = query ? "Digite pelo menos dois caracteres." : "";
      paintPeopleSearch();
      return;
    }
    const epoch = peopleSearchEpoch;
    state.peopleSearchLoading = true;
    paintPeopleSearch();
    peopleSearchTimer = globalThis.setTimeout(async () => {
      peopleSearchTimer = null;
      try {
        const result = await controller.searchCourseAccessPeople(courseId, { query, limit: 10 });
        if (epoch !== peopleSearchEpoch || !state.grantOpen ||
            state.course?.courseId !== courseId) return;
        if (!result || !Array.isArray(result.items)) {
          throw new TypeError("Resultado da busca de pessoas inválido.");
        }
        state.peopleCandidates = result.items.map((person) =>
          normalizePerson(person, "Pessoa encontrada", { searchResult: true }));
        state.peopleSearchError = result.rateLimited
          ? "Limite de buscas atingido. Aguarde alguns minutos antes de buscar novamente."
          : state.peopleCandidates.length ? "" : "Nenhum identificador encontrado.";
        state.peopleSearchLoading = false;
        paintPeopleSearch();
      } catch (error) {
        if (epoch !== peopleSearchEpoch) return;
        state.peopleSearchError = publicErrorMessage(
          error, "Não foi possível buscar identificadores.");
      } finally {
        if (epoch === peopleSearchEpoch) {
          state.peopleSearchLoading = false;
          paintPeopleSearch();
        }
      }
    }, SEARCH_DEBOUNCE_MS);
    peopleSearchTimer?.unref?.();
  }

  async function loadPeople(courseId, { announce = false, epoch = dialogEpoch } = {}) {
    if (!isCurrent(epoch, courseId)) return false;
    state.peopleLoading = true;
    state.peopleFailure = "";
    state.peopleMessage = announce ? "Atualizando acessos…" : "";
    render();
    try {
      const result = normalizeCoursePeople(
        await controller.listCourseAccess(courseId), courseId);
      if (!isCurrent(epoch, courseId)) return false;
      state.people = result;
      clearAvatarUrls();
      if (typeof controller.loadAvatar === "function" &&
          typeof urlValue?.createObjectURL === "function") {
        const objectKeys = [result.owner, ...result.people]
          .map((person) => person.avatarObjectKey)
          .filter(Boolean);
        await Promise.all(objectKeys.map(async (objectKey) => {
          try {
            const blob = await controller.loadAvatar(objectKey);
            if (!isCurrent(epoch, courseId)) return;
            state.avatarUrls.set(objectKey, urlValue.createObjectURL(blob));
          } catch {
            // O nome acessível permanece disponível quando a imagem não carrega.
          }
        }));
      }
      if (!isCurrent(epoch, courseId)) return false;
      state.peopleMessage = "";
      return true;
    } catch (error) {
      if (!isCurrent(epoch, courseId)) return false;
      state.peopleFailure = classifySharingError(error).message;
      state.peopleMessage = "";
      return false;
    } finally {
      if (isCurrent(epoch, courseId)) {
        state.peopleLoading = false;
        render();
      }
    }
  }

  async function reloadCourse(courseId, epoch = dialogEpoch) {
    const course = normalizeSharedCourse(
      await controller.getCourse(courseId), courseId);
    if (!isCurrent(epoch, courseId)) return false;
    state.course = course;
    if (!canShareCourse(course)) {
      state.people = null;
      render();
      return true;
    }
    await loadPeople(courseId, { epoch });
    return true;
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

  async function runWrite({
    draft,
    request,
    method,
    operation,
    startedMessage,
    successMessage,
    refreshAfterSuccess = true,
    returnFocus = "",
    afterSuccess = null
  }) {
    if (!state.course || state.busy) return false;
    if (state.pendingCommand && !pendingWriteMatches(state.pendingCommand, draft)) return false;
    if (!pendingWriteMatches(state.pendingCommand, draft)) {
      state.pendingCommand = null;
    }
    state.pendingCommand ||= {
      draft: structuredClone(draft),
      request: {
        requestId: createUuid(),
        ...structuredClone(request)
      }
    };
    const pending = state.pendingCommand;
    const courseId = state.course.courseId;
    const epoch = dialogEpoch;
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    state.busy = true;
    state.peopleFailure = "";
    state.peopleMessage = startedMessage;
    state.lastActionFocus = returnFocus;
    render();
    try {
      let result;
      try {
        result = await controller[method](structuredClone(pending.request));
      } catch (error) {
        if (!isCurrent(epoch, courseId)) return false;
        const ambiguous = ambiguousWriteFailure(error);
        if (!ambiguous) state.pendingCommand = null;
        state.peopleFailure = ambiguous
          ? ambiguousWriteFailureMessage(error)
          : writeFailureMessage(error);
        state.peopleMessage = "";
        return false;
      }
      if (!isCurrent(epoch, courseId)) return false;
      state.pendingCommand = null;
      if (result?.rateLimited) {
        state.peopleFailure =
          "Limite de concessões atingido. Aguarde alguns minutos antes de tentar novamente.";
        state.peopleMessage = "";
        return false;
      }
      let refreshError = null;
      try {
        if (afterSuccess) await afterSuccess(result, epoch);
        if (refreshAfterSuccess) await loadPeople(courseId, { epoch });
      } catch (error) {
        if (isCurrent(epoch, courseId)) refreshError = error;
      }
      if (!isCurrent(epoch, courseId)) return false;
      state.peopleMessage = successMessage;
      if (refreshError) state.peopleFailure = writeFailureMessage(refreshError);
      notifyChanged(operation, result);
      return true;
    } finally {
      if (isCurrent(epoch, courseId)) {
        state.busy = false;
        render({ focus: returnFocus });
      }
    }
  }

  async function open(courseId) {
    if (state.busy) return false;
    const normalizedId = String(courseId || "").trim().toLowerCase();
    if (!COURSE_ID_PATTERN.test(normalizedId)) {
      throw new TypeError("Curso inválido para compartilhamento.");
    }
    const epoch = ++dialogEpoch;
    if (!dialog.open) opener = documentValue.activeElement || null;
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    clearPeopleSearch();
    clearAvatarUrls();
    state = createInitialState(normalizedId);
    state.opened = true;
    state.loading = true;
    render();
    if (!dialog.open) dialog.showModal();
    try {
      const course = normalizeSharedCourse(
        await controller.getCourse(normalizedId), normalizedId);
      if (!isCurrent(epoch, normalizedId)) return false;
      state.course = course;
      state.loading = false;
      if (!canShareCourse(course)) {
        render();
        return true;
      }
      await loadPeople(normalizedId, { epoch });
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
    state.opened = false;
    clearPeopleSearch();
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    clearAvatarUrls();
    state.actionConfirmation = null;
    if (dialog.open) dialog.close();
    const returnTo = opener;
    opener = null;
    if (returnTo && returnTo.isConnected !== false) {
      returnTo.focus?.({ preventScroll: true });
    }
  }

  function handleBack() {
    if (!state.opened) return false;
    if (state.actionConfirmation) {
      closeActionConfirmation();
      return true;
    }
    if (state.busy) return true;
    if (state.pendingCommand) {
      const focus = state.pendingCommand.draft?.operation === "set_copy_permission"
        ? '[data-course-sharing-action="cancel-copy-permission"]'
        : '[data-course-sharing-action="cancel-pending-recovery"]';
      render({ focus });
      return true;
    }
    if (state.grantOpen) {
      clearPeopleSearch();
      state.grantOpen = false;
      state.grantDraftHandle = "";
      state.grantSelectedPerson = null;
      render({ focus: '[data-course-sharing-action="open-grant"]' });
      return true;
    }
    closeDialog();
    return true;
  }

  function handleClick(event) {
    if (!state.opened) return;
    if (event.target?.matches?.("[data-course-sharing-confirm-backdrop]")) {
      closeActionConfirmation();
      return;
    }
    const node = event.target?.closest?.("[data-course-sharing-action]");
    if (!node) return;
    const action = node.dataset?.courseSharingAction;
    if (action === "close") {
      handleBack();
      return;
    }
    if (action === "retry-load") {
      void open(state.courseId);
      return;
    }
    if (action === "dismiss-feedback") {
      event.preventDefault?.();
      dismissFeedback({ restoreFocus: true });
      return;
    }
    if (action === "retry-people") {
      if (state.course && !state.busy) {
        void loadPeople(state.course.courseId, { announce: true });
      }
      return;
    }
    if (action === "confirm-action-confirmation") {
      event.preventDefault?.();
      confirmAction();
      return;
    }
    if (action === "cancel-action-confirmation") {
      event.preventDefault?.();
      closeActionConfirmation();
      return;
    }
    if (action === "open-grant") {
      if (state.busy ||
          state.pendingCommand && state.pendingCommand.draft.operation !== "grant_access") return;
      clearPeopleSearch();
      if (state.pendingCommand?.draft?.operation !== "grant_access") {
        state.pendingCommand = null;
        state.grantDraftHandle = "";
      } else {
        state.grantDraftHandle = state.pendingCommand.draft.handle;
        state.grantSelectedPerson = {
          userId: state.pendingCommand.draft.userId,
          handle: state.pendingCommand.draft.handle
        };
      }
      state.grantOpen = true;
      state.peopleFailure = "";
      render({ focus: "#course-sharing-access-handle" });
      return;
    }
    if (action === "cancel-grant") {
      if (state.busy ||
          state.pendingCommand?.draft?.operation === "set_copy_permission") return;
      clearPeopleSearch();
      state.grantOpen = false;
      state.grantDraftHandle = "";
      state.pendingCommand = null;
      render({ focus: '[data-course-sharing-action="open-grant"]' });
      return;
    }
    if (action === "select-access-person") {
      const selected = state.peopleCandidates.find((person) =>
        person.userId === node.dataset?.userId);
      if (!selected) return;
      clearPeopleSearch();
      state.grantSelectedPerson = selected;
      state.grantDraftHandle = selected.handle;
      const input = dialog.querySelector?.("#course-sharing-access-handle");
      if (input) {
        input.value = `@${selected.handle}`;
        input.focus?.();
      }
      paintPeopleSearch();
      return;
    }
    if (action === "set-copy-permission" && state.course &&
        canShareCourse(state.course) && !state.busy && !state.peopleLoading) {
      const person = state.people?.people.find((candidate) =>
        candidate.userId === node.dataset?.userId);
      if (!person?.handle) return;
      const pending = state.pendingCommand;
      if (pending && (pending.draft.operation !== "set_copy_permission" ||
          pending.draft.userId !== person.userId) ||
          state.peopleFailure && !pending) return;
      const courseId = state.course.courseId;
      const draft = pending?.draft || {
        operation: "set_copy_permission",
        courseId,
        userId: person.userId,
        handle: person.handle,
        canCopy: !person.canCopy
      };
      const { userId, handle, canCopy } = draft;
      openActionConfirmation({
        triggerSelector: selectorForActionNode(node),
        message: canCopy
          ? `Permitir que @${handle} copie o curso e os arquivos incluídos para um curso privado independente? A pessoa poderá editar a própria cópia, sem editar este original. Cópias já criadas permanecem com ela mesmo se você revogar esta permissão ou o acesso depois.`
          : `Revogar a permissão de cópia de @${handle}? A pessoa continuará com acesso ao Estudo, sem editar este original. Cópias independentes já criadas e seus arquivos permanecem com ela.`,
        confirmLabel: canCopy ? "Permitir cópia" : "Revogar permissão de cópia",
        tone: canCopy ? "primary" : "danger",
        icon: "copy",
        execute: () => {
          void runWrite({
            draft,
            request: { courseId, userId, handle, canCopy, confirmed: true },
            method: "grantCourseAccess",
            operation: "set_copy_permission",
            startedMessage: "Salvando permissão de cópia…",
            successMessage: canCopy
              ? `Cópia permitida para @${handle}.`
              : `Permissão de cópia revogada; o acesso ao Estudo de @${handle} foi preservado.`,
            returnFocus: `[data-course-sharing-action="set-copy-permission"][data-user-id="${userId}"]`
          });
        }
      });
      return;
    }
    if (action === "cancel-copy-permission" && state.course && !state.busy &&
        state.pendingCommand?.draft?.operation === "set_copy_permission") {
      const { userId } = state.pendingCommand.draft;
      const courseId = state.course.courseId;
      openActionConfirmation({
        triggerSelector: selectorForActionNode(node),
        message: "Encerrar a recuperação deste pedido e reler os acessos? A alteração pode já ter sido aplicada. Encerrar não desfaz a permissão nem apaga cópias existentes.",
        confirmLabel: "Encerrar e reler",
        tone: "secondary",
        icon: "remove-state",
        execute: async () => {
          const epoch = dialogEpoch;
          state.pendingCommand = null;
          await loadPeople(courseId, { epoch });
          if (isCurrent(epoch, courseId)) {
            render({
              focus: `[data-course-sharing-action="set-copy-permission"][data-user-id="${userId}"]`
            });
          }
        }
      });
      return;
    }
    if (action === "cancel-pending-recovery" && state.course && !state.busy &&
        state.pendingCommand && state.pendingCommand.draft?.operation !== "set_copy_permission") {
      const courseId = state.course.courseId;
      openActionConfirmation({
        triggerSelector: selectorForActionNode(node),
        message: "Encerrar a recuperação deste pedido e reler os dados? A alteração pode já ter sido aplicada. Encerrar não desfaz a alteração.",
        confirmLabel: "Encerrar e reler",
        tone: "secondary",
        icon: "remove-state",
        execute: async () => {
          const epoch = dialogEpoch;
          state.pendingCommand = null;
          try {
            await reloadCourse(courseId, epoch);
          } catch (error) {
            if (isCurrent(epoch, courseId)) {
              state.peopleFailure = classifySharingError(error).message;
            }
          }
          if (isCurrent(epoch, courseId)) {
            render({ focus: '[data-course-sharing-action="open-grant"]' });
          }
        }
      });
      return;
    }
    if (action === "revoke-access" && state.course && !state.busy &&
        state.pendingCommand?.draft?.operation !== "set_copy_permission") {
      const userId = String(node.dataset?.userId || "");
      const displayName = String(node.dataset?.displayName || "esta pessoa");
      const courseId = state.course.courseId;
      const draft = { operation: "revoke_access", courseId, userId };
      if (state.pendingCommand && !pendingWriteMatches(state.pendingCommand, draft)) return;
      if (!pendingWriteMatches(state.pendingCommand, draft)) {
        state.pendingCommand = null;
      }
      openActionConfirmation({
        triggerSelector: selectorForActionNode(node),
        message: `Revogar o acesso de ${displayName}? O estado pessoal de Estudo será preservado.`,
        confirmLabel: "Revogar acesso",
        execute: () => {
          void runWrite({
            draft,
            request: { courseId, userId, confirmed: true },
            method: "revokeCourseAccess",
            operation: "revoke_access",
            startedMessage: "Revogando acesso…",
            successMessage: "Acesso revogado; o estado pessoal foi preservado.",
            returnFocus: '[data-course-sharing-action="open-grant"]'
          });
        }
      });
    }
  }

  function handleSubmit(event) {
    if (!state.opened) return;
    if (event.target?.matches?.("[data-course-sharing-grant]")) {
      event.preventDefault();
      if (!state.course || state.busy ||
          state.pendingCommand && state.pendingCommand.draft.operation !== "grant_access") return;
      const selected = state.grantSelectedPerson;
      const enteredHandle = String(event.target.elements?.handle?.value || "")
        .trim().replace(/^@/u, "").toLowerCase();
      if (!selected || enteredHandle !== selected.handle) {
        state.peopleSearchError = "Escolha uma pessoa entre os identificadores encontrados.";
        paintPeopleSearch();
        return;
      }
      const { userId, handle } = selected;
      const courseId = state.course.courseId;
      const canCopy = state.people?.people.find((person) =>
        person.userId === userId)?.canCopy === true;
      const draft = { operation: "grant_access", courseId, userId, handle, canCopy };
      state.grantDraftHandle = handle;
      if (!pendingWriteMatches(state.pendingCommand, draft)) {
        state.pendingCommand = null;
      }
      openActionConfirmation({
        triggerSelector: "#course-sharing-grant-submit",
        message: `Conceder a @${handle} acesso para estudo neste curso?`,
        confirmLabel: "Conceder acesso",
        tone: "primary",
        icon: "account-add",
        execute: () => {
          void runWrite({
            draft,
            request: { courseId, userId, handle, canCopy, confirmed: true },
            method: "grantCourseAccess",
            operation: "grant_access",
            startedMessage: "Concedendo acesso…",
            successMessage: `Acesso concedido a @${handle}.`,
            returnFocus: '[data-course-sharing-action="open-grant"]',
            afterSuccess() {
              state.grantOpen = false;
              state.grantDraftHandle = "";
              clearPeopleSearch();
            }
          });
        }
      });
      return;
    }
    if (event.target?.matches?.("[data-course-sharing-visibility-form]")) {
      event.preventDefault();
      if (!state.course || state.busy) return;
      const courseId = state.course.courseId;
      const visibility = event.target.elements?.visibility?.value;
      const publicFileAccess = event.target.elements?.publicFileAccess?.value ||
        state.course.publicFileAccess || "restricted";
      if (!["private", "public"].includes(visibility) ||
          !["restricted", "available"].includes(publicFileAccess)) return;
      const request = {
        courseId,
        expectedRevision: state.course.revision,
        visibility,
        publicFileAccess,
        confirmed: true
      };
      const draft = { operation: "set_visibility", ...request };
      openActionConfirmation({
        triggerSelector: "#course-sharing-save-visibility",
        message: visibility === "public"
          ? `Tornar este curso público para leitura e prática? Os arquivos ficarão ${publicFileAccess === "available" ? "disponíveis a visitantes" : "restritos a pessoas autorizadas"}, respeitando as exceções de cada fonte. Observações e dados de autoria continuam privados.`
          : "Tornar este curso privado? Somente você e as pessoas autorizadas poderão abrir o curso conectado. Conteúdo já baixado não pode ser recolhido.",
        confirmLabel: visibility === "public" ? "Tornar público" : "Tornar privado",
        tone: "primary",
        execute: () => {
          void runWrite({
            draft,
            request,
            method: "setCourseVisibility",
            operation: "set_visibility",
            startedMessage: "Salvando acesso…",
            successMessage: "Acesso ao curso atualizado.",
            refreshAfterSuccess: false,
            returnFocus: "[data-course-sharing-visibility]",
            afterSuccess: async (result, epoch) => {
              state.visibilityDraft = null;
              await reloadCourse(courseId, epoch);
            }
          });
        }
      });
    }
  }

  function handleFieldChange(event) {
    if (!state.opened) return;
    if (event.target?.matches?.("#course-sharing-access-handle")) {
      state.grantDraftHandle = String(event.target.value || "");
      state.pendingCommand = null;
      if (event.type === "input") searchPeople();
      return;
    }
    const form = event.target?.closest?.("[data-course-sharing-visibility-form]");
    if (!form) return;
    const visibility = form.elements?.visibility?.value ||
      state.course?.visibility || "private";
    const previousVisibility = state.visibilityDraft?.visibility ||
      state.course?.visibility || "private";
    state.visibilityDraft = {
      visibility,
      publicFileAccess: visibility === "public" && previousVisibility !== "public"
        ? "available"
        : form.elements?.publicFileAccess?.value ||
          state.visibilityDraft?.publicFileAccess ||
          state.course?.publicFileAccess || "restricted"
    };
    if (event.type === "change" &&
        event.target.matches?.("[data-course-sharing-visibility]")) {
      render({ focus: "[data-course-sharing-visibility]" });
    }
  }

  function handleKeyDown(event) {
    if (!state.opened) return;
    if (state.actionConfirmation && event.key === "Tab") {
      if (trapConfirmationTab(event)) return;
    }
    const accessInput = event.target?.matches?.("#course-sharing-access-handle");
    const accessOption = event.target?.closest?.(
      "[data-course-sharing-action='select-access-person']");
    if ((accessInput || accessOption) &&
        ["ArrowDown", "ArrowUp", "Escape"].includes(event.key)) {
      const options = [...(dialog.querySelectorAll?.(
        "[data-course-sharing-action='select-access-person']") || [])];
      if (event.key === "Escape" && options.length) {
        clearPeopleSearch();
        paintPeopleSearch();
        dialog.querySelector?.("#course-sharing-access-handle")?.focus?.({ preventScroll: true });
      } else if (options.length && event.key !== "Escape") {
        const index = options.indexOf(accessOption);
        const next = event.key === "ArrowDown"
          ? (index + 1) % options.length
          : index < 0 ? options.length - 1 : (index - 1 + options.length) % options.length;
        options[next].focus?.({ preventScroll: true });
      } else return;
      event.preventDefault?.();
      event.stopPropagation?.();
    }
  }

  dialog.addEventListener("click", handleClick);
  dialog.addEventListener("submit", handleSubmit);
  dialog.addEventListener("input", handleFieldChange);
  dialog.addEventListener("change", handleFieldChange);
  dialog.addEventListener("keydown", handleKeyDown);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault?.();
    if (state.actionConfirmation) {
      closeActionConfirmation();
      return;
    }
    handleBack();
  });
  dialog.addEventListener("close", () => {
    if (!state.opened) return;
    dialogEpoch += 1;
    state.opened = false;
    clearPeopleSearch();
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    clearAvatarUrls();
  });

  function destroy() {
    dialogEpoch += 1;
    state.opened = false;
    clearPeopleSearch();
    if (feedbackTimer !== null) globalThis.clearTimeout(feedbackTimer);
    feedbackTimer = null;
    clearAvatarUrls();
    opener = null;
    dialog.remove?.();
  }

  return Object.freeze({ open, handleBack, destroy });
}
