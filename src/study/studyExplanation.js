import { newStudySupports } from "./studyRepresentationGuidance.js";
import { normalizeMicrosequenceExplanation } from "../domain/courseExplanation.js";
import { listCourseSourceOccurrenceTargets, resolveCourseSourceOccurrences } from "../domain/courseSourceOccurrences.js";
import { formatCourseSourceReference } from "../domain/courseSourceReference.js";
import { renderPackageStudyUnitBlocks } from "../render/renderPackageStudyUnit.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../resources/packages/index.js";
import { escapePackageHtml as escape } from "../resources/sdk/html.js";
import { renderUiIcon } from "../ui/renderUiIcons.js";
import { captureRenderState, restoreRenderState } from "../ui/renderState.js";
import { publicErrorMessage } from "../ui/publicErrorMessage.js";
import { placeStudyCitationMarkers, renderStudyCitations, renderStudySourceMarkers, studyCitationMarkers } from "./studyCitations.js";
import { createStudyTools, openStudyResourceUrl, renderStudyToolActions } from "./studyTools.js";
import { buildSourceDocumentUrl } from "./sourceDocumentUrl.js";
import {
  activateManualStudyUnitEdit,
  applyExplanationTextFields,
  listExplanationEditableFields,
  readManualStudyUnitEditPathValues
} from "../ui/manualStudyUnitEdit.js";

const SOURCE_OPTIONS = Object.freeze({ targetKind: "microsequence_explanation" });
export { applyExplanationTextFields, listExplanationEditableFields };
// Identidade semântica do alvo focado dentro da folha. O caminho por índices deixa de valer
// quando o conteúdo muda de forma entre a leitura e a reabertura (bloco preposto, retirada ou
// reordenação). Os atributos já existem nos marcadores, nas referências e nas ações da folha.
const FOCUS_IDENTITY_ATTRIBUTES = Object.freeze(["data-citation-occurrence-id", "data-citation-link-id",
  "data-citation-reference-id", "data-manual-edit-path", "data-explanation-edit-key",
  "data-explanation-title", "data-action", "data-explanation-reading"]);
function semanticFocusIdentities(root, active) {
  if (!root || !active || active === root || !root.contains(active)) return [];
  if (active.hasAttribute("data-close-explanation")) return [];
  const tag = active.tagName.toLowerCase();
  const candidates = [];
  for (const attribute of FOCUS_IDENTITY_ATTRIBUTES) {
    const value = active.getAttribute(attribute);
    if (value) candidates.push({ attribute, value, tag });
  }
  const href = tag === "a" ? active.getAttribute("href") : null;
  if (href) candidates.push({ attribute: "href", value: href, tag });
  return candidates;
}
// Restaura pelo primeiro candidato que resolve exatamente um controle do mesmo tipo: duas
// marcas iguais deixam o foco seguro da abertura em vez de escolher um deles por ordem.
function findSemanticFocus(root, identities) {
  if (!root || !Array.isArray(identities)) return null;
  for (const identity of identities) {
    const matches = [...root.querySelectorAll(`[${identity.attribute}]`)]
      .filter(node => node.tagName.toLowerCase() === identity.tag && node.getAttribute(identity.attribute) === identity.value);
    if (matches.length === 1) return matches[0];
  }
  return null;
}
const SOURCE_SCOPE_EXPLANATION = "explanation";
const SOURCE_SCOPE_UNIT = "unit";
const citationStatusNotice = status => status?.serviceUnavailable ? "Serviço indisponível. Exibindo as fontes salvas desta revisão." :
  status?.offline ? "Sem conexão. Exibindo as fontes salvas nesta cópia; arquivos externos podem estar indisponíveis." :
  status?.source === "cache" ? "Fontes da revisão salva nesta cópia." : "";
const contentSignature = value => JSON.stringify(value && {
  courseId: value.courseId, courseRevision: value.courseRevision, microsequenceId: value.microsequenceId,
  explanation: value.explanation
});

/** Escopo único apresentado pela folha; a Explicação nunca recebe as fontes da unidade (O008/P015). */
export function explanationSourceScope(requestedCitation) {
  return requestedCitation?.source === SOURCE_SCOPE_UNIT ? SOURCE_SCOPE_UNIT : SOURCE_SCOPE_EXPLANATION;
}

/** Afirmações citadas cujo trecho não pôde ser localizado nesta cópia (O031/O058). */
export function unlocatedSourceMarkers(studyUnit, citations, sourceOptions = SOURCE_OPTIONS) {
  const placed = new Set(studyCitationMarkers(studyUnit, citations, sourceOptions).map(marker => marker.linkId));
  return (citations?.citations || []).flatMap((citation, index) =>
    citation.occurrences?.length && !placed.has(citation.linkId)
      ? [{ linkId: citation.linkId, number: index + 1, needsReview: true }] : []);
}

/** Apenas entrada de apresentação para o renderer comum; nunca é persistida como unidade. */
export function explanationRenderingUnit(explanation, id = "explanation") {
  const content = normalizeMicrosequenceExplanation(explanation);
  return { id, position: 1, title: content.title, content: content.content, role: "theory", response: null, feedback: [], topics: [] };
}

function explanationPathSegments(path) {
  const segments = [];
  let current = "";
  for (const character of String(path || "")) {
    if (character === "." || character === "[") {
      if (current) { segments.push(current); current = ""; }
    } else if (character === "]") {
      if (current !== "") { segments.push(Number(current)); current = ""; }
    } else current += character;
  }
  if (current !== "") segments.push(current);
  return segments;
}

function explanationUnitFromFields(unit, fields) {
  const draft = structuredClone(unit);
  for (const field of fields) {
    if (field.targetId === "study_unit") {
      if (field.path === "title") draft.title = String(field.value ?? "");
      continue;
    }
    const instanceId = String(field.targetId).replace(/^content:/u, "");
    const instance = draft.content?.find((item) => item.id === instanceId);
    if (!instance?.data) continue;
    const segments = explanationPathSegments(field.path);
    const last = segments.pop();
    if (last === undefined) continue;
    const parent = segments.reduce((value, segment) => value?.[segment], instance.data);
    if (parent && typeof parent === "object" && Object.hasOwn(parent, last) && typeof parent[last] === "string") {
      parent[last] = String(field.value ?? "");
    }
  }
  return draft;
}

/**
 * Aplica uma prévia da IA à Explicação corrente. A prévia pode trocar, remover,
 * acrescentar ou reordenar componentes reais de conteúdo, todos validados pelo
 * registro em normalizeMicrosequenceExplanation. Título, reconciliação e demais
 * dados do Curso não podem ser alterados pela prévia; a declaração de
 * reconciliação só permanece quando o documento resultante é o mesmo.
 */
export function applyExplanationPreview(currentValue, candidate) {
  const current = normalizeMicrosequenceExplanation(structuredClone(currentValue));
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new Error("A prévia da Explicação precisa ser um documento de conteúdo.");
  }
  const allowed = new Set(["title", "content", "reconciliation"]);
  if (Object.keys(candidate).some((key) => !allowed.has(key))) {
    throw new Error("A prévia só pode alterar os componentes de conteúdo da própria Explicação. " +
      "Os demais dados do curso são preservados.");
  }
  let preview;
  try {
    preview = normalizeMicrosequenceExplanation(structuredClone(candidate));
  } catch (error) {
    const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
    throw new Error(`A prévia da Explicação não é válida.${detail}`.trim(), { cause: error });
  }
  if (preview.title !== current.title) {
    throw new Error("A prévia altera o título da Explicação. O título salvo é preservado.");
  }
  if (candidate.reconciliation !== undefined &&
      JSON.stringify(preview.reconciliation ?? null) !== JSON.stringify(current.reconciliation ?? null)) {
    throw new Error("A prévia altera a reconciliação da Explicação. Os vínculos existentes são preservados.");
  }
  const changed = JSON.stringify(preview.content) !== JSON.stringify(current.content);
  const explanation = { title: current.title, content: preview.content };
  if (!changed && current.reconciliation !== undefined) {
    explanation.reconciliation = structuredClone(current.reconciliation);
  }
  return { explanation, changed, reconciliationDropped: changed && current.reconciliation !== undefined };
}

/** Resolve o rascunho completo (estrutura e campos textuais) com validação integral. */
export function resolveExplanationDraft({ current, draft, fields = [], microsequenceId = "explanation" } = {}) {
  const original = normalizeMicrosequenceExplanation(structuredClone(current));
  const unit = explanationRenderingUnit(draft ?? original, microsequenceId);
  const resolved = explanationUnitFromFields(unit, fields);
  const normalized = normalizeMicrosequenceExplanation({ title: resolved.title, content: resolved.content });
  const unchanged = normalized.title === original.title &&
    JSON.stringify(normalized.content) === JSON.stringify(original.content);
  if (!unchanged || original.reconciliation === undefined) return normalized;
  return normalizeMicrosequenceExplanation({ title: normalized.title, content: normalized.content,
    reconciliation: structuredClone(original.reconciliation) });
}

/** Folha de leitura: mantém o card montado e usa os mesmos componentes, fontes e ferramentas. */
export function createStudyExplanation({ root, repository, getContext, getReference, getContextKey,
  getStudyUnit = () => null, loadUnitCitations, canOpen, canEditExplanation = null, onSaveExplanation = null,
  applySavedExplanation = null, onOpen, downloadPdf, reconcileCitationsRevision = null,
  calculatorMemory, canDiscuss = () => false, toggleDiscussion, closeDiscussion = () => {} }) {
  if (canEditExplanation !== null && typeof canEditExplanation !== "function") {
    throw new TypeError("Permissão de edição da explicação inválida.");
  }
  if (onSaveExplanation !== null && typeof onSaveExplanation !== "function") {
    throw new TypeError("Gravação da explicação inválida.");
  }
  if (applySavedExplanation !== null && typeof applySavedExplanation !== "function") {
    throw new TypeError("Aplicação da explicação salva inválida.");
  }
  let overlay = null;
  let tools = null;
  let captured = null;
  let contextKey = "";
  let contextValue = null;
  let renderingUnit = null;
  let signature = "";
  let epoch = 0;
  let citations = null;
  let references = {};
  let loading = false;
  let sourceError = "";
  let sourceNotice = "";
  let sourceOpen = false;
  let sourceReturn = null;
  let sourceScope = SOURCE_SCOPE_EXPLANATION;
  let selectedOccurrenceId = "";
  let downloadPending = false;
  let downloadError = "";
  let sourcesRecoveredFor = null;
  let detachedFocus = null;
  let detachedIdentities = [];
  // O alvo do foco pode nascer no painel de referências, renderizado depois da reabertura:
  // a identidade fica pendente até o painel assentar, sem escolher outro controle por ordem.
  let pendingFocusIdentities = [];
  let detachedState = null;
  let unitSources = null;
  let unitValue = null;
  let requestedCitation = null;
  let sourceScroll = 0;
  let editing = false;
  let assistedEdit = false;
  let draftExplanation = null;
  let editFields = [];
  let editBaseline = new Map();
  let inlineControllers = [];
  let savingExplanation = false;
  let editError = "";
  let editStatus = "";
  let editEpoch = 0;
  let contentGeneration = 0;
  let overlayTitle = "Explicação";
  let overlayCloseLabel = "Fechar explicação";
  let readingFailure = "";
  const scrollByContext = new Map();

  const panel = () => overlay?.querySelector(".study-explanation-panel");
  const body = () => overlay?.querySelector(".study-explanation-body");
  const scrollKey = () => `${contextKey}::${sourceScope}`;
  // Episódio de leitura: uma recuperação automática por alvo/escopo, consumida antes da
  // espera; nova ação explícita ou leitura bem-sucedida inicia outro episódio.
  const sourceEpisode = () => `${contextKey}::${sourceScope}`;
  const entryAction = () => requestedCitation?.source === SOURCE_SCOPE_UNIT ? "open-unit-sources" : "open-explanation";
  const reference = () => ({ ...getReference(), targetKind: "microsequence_explanation",
    courseRevision: contextValue?.courseRevision,
    targetId: contextValue?.microsequenceId || getReference().microsequenceId });

  function explanationEditable() {
    const allowed = typeof canEditExplanation === "function" ? canEditExplanation() : true;
    return Boolean(renderingUnit && contextValue?.explanation &&
      typeof onSaveExplanation === "function" && allowed);
  }

  function stopInlineEditors() {
    inlineControllers.forEach((controller) => controller?.destroy?.());
    inlineControllers = [];
  }

  function setExplanationStatus(message = "", error = false) {
    editStatus = error ? "" : message;
    editError = error ? message : "";
    const node = overlay?.querySelector("[data-explanation-status]");
    if (!node) return;
    node.textContent = editError || editStatus || "";
    node.scrollTop = 0;
    node.classList.toggle("is-error", Boolean(editError));
    node.setAttribute("role", editError ? "alert" : "status");
  }

  function captureExplanationFields() {
    if (!editing || !overlay || !contextValue?.explanation) return editFields;
    const title = body()?.querySelector("[data-explanation-title]");
    if (title) {
      const field = editFields.find((item) => item.targetId === "study_unit" && item.path === "title");
      if (field) field.value = title.textContent || "";
    }
    body()?.querySelectorAll("[data-explanation-edit-target]").forEach((container) => {
      const targetId = container.dataset.explanationEditTarget;
      const values = readManualStudyUnitEditPathValues(container);
      editFields.filter((field) => field.targetId === targetId && Object.hasOwn(values, field.path))
        .forEach((field) => { field.value = values[field.path]; });
    });
    return editFields;
  }

  function explanationEditChanged() {
    if (!editing || !contextValue?.explanation || !draftExplanation) return false;
    captureExplanationFields();
    const draft = draftExplanationFromFields();
    if (!draft) return false;
    return draft.title !== contextValue.explanation.title ||
      JSON.stringify(draft.content) !== JSON.stringify(contextValue.explanation.content);
  }

  function draftExplanationFromFields() {
    if (!draftExplanation || !contextValue?.explanation) return null;
    const unit = explanationRenderingUnit(draftExplanation, contextValue.microsequenceId);
    return explanationUnitFromFields(unit, editFields);
  }

  function primeEditDraft(explanation, baseline = explanation) {
    draftExplanation = { title: explanation.title, content: structuredClone(explanation.content) };
    editFields = listExplanationEditableFields(draftExplanation);
    const baselineFields = listExplanationEditableFields(baseline);
    const baselineByKey = new Map(baselineFields
      .map((field) => [`${field.targetId}:${field.path}`, field.value]));
    editBaseline = new Map(editFields.map((field) => {
      const key = `${field.targetId}:${field.path}`;
      return [key, baselineByKey.has(key) ? baselineByKey.get(key) : field.value];
    }));
  }

  function placeCaretAtEnd(field) {
    const selection = field?.ownerDocument?.getSelection?.();
    if (!selection || !field?.ownerDocument?.createRange) return;
    const range = field.ownerDocument.createRange();
    range.selectNodeContents(field);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function currentEditFocusKey() {
    const active = overlay?.ownerDocument?.activeElement;
    if (!active || !overlay?.contains(active)) return "";
    if (active.hasAttribute("data-explanation-title")) return "title";
    return active.dataset?.explanationEditKey ? `key:${active.dataset.explanationEditKey}` : "";
  }

  function focusEditTarget(kind = "first") {
    const host = body();
    if (!host) return false;
    const title = host.querySelector("[data-explanation-title]");
    if (kind === "title" && title) {
      title.focus({ preventScroll: true });
      placeCaretAtEnd(title);
      return true;
    }
    if (typeof kind === "string" && kind.startsWith("key:")) {
      const key = kind.slice(4);
      const field = [...host.querySelectorAll("[data-explanation-edit-key]")]
        .find((node) => node.dataset.explanationEditKey === key);
      if (field) { field.focus({ preventScroll: true }); return true; }
    }
    const fields = inlineControllers.flatMap((controller) => controller?.fields || []);
    const target = fields.find((field) => !field.classList?.contains("is-manual-edit-proxied-source")) ||
      fields[0] || title;
    if (!target) return false;
    target.focus({ preventScroll: true });
    if (target === title) placeCaretAtEnd(target);
    return true;
  }

  function activateEditControllers() {
    stopInlineEditors();
    const host = body();
    if (!host) return;
    [...host.querySelectorAll("[data-explanation-edit-target]")].forEach((container) => {
      const targetId = container.dataset.explanationEditTarget;
      const pathValues = {};
      editFields.filter((field) => field.targetId === targetId).forEach((field) => {
        const key = `${targetId}:${field.path}`;
        if (!editBaseline.has(key) || editBaseline.get(key) !== field.value) pathValues[field.path] = field.value;
      });
      const controller = activateManualStudyUnitEdit(container, { pathValues });
      (controller?.fields || []).forEach((field) => {
        if (field.dataset?.manualEditPath) {
          field.dataset.explanationEditKey = `${targetId}::${field.dataset.manualEditPath}`;
        }
      });
      if (controller) inlineControllers.push(controller);
    });
  }

  function headerActionsHtml() {
    const actions = [];
    if (editing) {
      actions.push(`<button class="icon-ghost" type="button" data-explanation-save aria-label="Salvar explicação" title="Salvar explicação"${savingExplanation ? ' disabled aria-disabled="true"' : ""}>${renderUiIcon(savingExplanation ? "rotate" : "save", "home-tab-icon")}</button>`);
      actions.push(`<button class="icon-ghost" type="button" data-explanation-cancel aria-label="Cancelar edição" title="Cancelar edição"${savingExplanation ? ' disabled aria-disabled="true"' : ""}>${renderUiIcon("remove-state", "home-tab-icon")}</button>`);
    } else if (explanationEditable()) {
      actions.push(`<button class="icon-ghost" type="button" data-explanation-edit aria-label="Editar explicação" title="Editar explicação">${renderUiIcon("edit", "home-tab-icon")}</button>`);
    }
    if (!editing) actions.push(`<button class="icon-ghost" type="button" data-close-explanation aria-label="${overlayCloseLabel}" title="${overlayCloseLabel}">${renderUiIcon("remove-state", "home-tab-icon")}</button>`);
    return actions.join("");
  }

  const discussionTrigger = () => overlay?.querySelector("[data-explanation-assistance]");
  const discussing = () => Boolean(panel()?.querySelector("[data-course-assistance]"));
  const discussionAvailable = () => explanationEditable() && canDiscuss() && !editing && !savingExplanation;

  function headerHtml() {
    return `<header class="editor-head"><h2 id="study-explanation-title" class="visually-hidden">${escape(overlayTitle)}</h2>` +
      `<div class="study-explanation-head-actions">` +
      (renderingUnit ? `<div class="study-explanation-tools" data-explanation-tools>${renderStudyToolActions(renderingUnit, RESOURCE_PACKAGE_REGISTRY, { compact: true, contextual: true })}</div>` : "") +
      '<p class="study-explanation-status" data-explanation-status role="status" aria-live="polite"></p>' +
      (discussionAvailable() ? '<button type="button" class="icon-ghost" data-explanation-assistance' +
        ' aria-label="Assistência por IA" title="Assistência por IA" aria-expanded="false">' +
        renderUiIcon("sparkles", "home-tab-icon") + '</button>' : "") +
      `<div class="study-explanation-head-buttons" data-explanation-head-actions>${headerActionsHtml()}</div>` +
      '</div></header>';
  }

  const HEADER_ACTIONS = ["data-explanation-edit", "data-explanation-save", "data-explanation-cancel", "data-close-explanation"];
  function renderHeader() {
    if (!overlay) return;
    const active = overlay.ownerDocument?.activeElement;
    const focusAttribute = active && overlay.contains(active)
      ? HEADER_ACTIONS.find((name) => active.hasAttribute(name)) || "" : "";
    const header = overlay.querySelector(".study-explanation-reading > .editor-head");
    if (!header) return;
    const title = header.querySelector("#study-explanation-title");
    if (title) title.textContent = overlayTitle;
    const actionsHost = header.querySelector("[data-explanation-head-actions]");
    if (actionsHost) actionsHost.innerHTML = headerActionsHtml();
    else header.outerHTML = headerHtml();
    if (focusAttribute) overlay.querySelector(`[${focusAttribute}]`)?.focus?.({ preventScroll: true });
  }

  function updateToolButtons() {
    if (!overlay) return;
    const locked = editing || savingExplanation;
    const assistant = discussionTrigger();
    if (assistant) assistant.disabled = !discussionAvailable();
    overlay.querySelectorAll(".study-explanation-tools [data-study-tool-id]").forEach((button) => {
      button.disabled = locked;
      if (locked) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
    });
  }

  function renderExplanationContent({ focus = false, restoreFocusKey = "" } = {}) {
    if (!overlay) return;
    const host = body();
    const marker = host?.querySelector("[data-explanation-source-markers]");
    if (!host || !marker) return;
    const scrollTop = host.scrollTop;
    [...host.children].forEach((child) => {
      if (child !== marker && !child.hasAttribute("data-explanation-references")) child.remove();
    });
    let html = "";
    if (editing) {
      const explanation = draftExplanation || contextValue?.explanation;
      const unit = explanation ? explanationRenderingUnit(explanation, contextValue.microsequenceId) : null;
      if (unit) {
        const draft = explanationUnitFromFields(unit, editFields);
        const titleField = editFields.find((field) => field.targetId === "study_unit" && field.path === "title");
        const title = titleField ? titleField.value : draft.title;
        const components = draft.content.map((instance) => {
          const targetId = `content:${instance.id}`;
          return `<div class="study-explanation-component" data-explanation-edit-target="${escape(targetId)}">` +
            renderPackageStudyUnitBlocks({ ...draft, content: [instance] }, {
              revealPracticeAnswers: true,
              sourceTextTargets: listCourseSourceOccurrenceTargets(explanation, SOURCE_OPTIONS),
              blockKeyPrefix: "study-explanation",
              manualEditingTargetId: targetId
            }) + "</div>";
        }).join("");
        html = `<h3 data-explanation-title="true" contenteditable="${savingExplanation ? "false" : "plaintext-only"}" role="textbox" aria-multiline="false" spellcheck="true" aria-label="Título da explicação">${escape(title ?? "")}</h3>` +
          (components ? `<div class="runtime-resource-stack">${components}</div>` : "");
      }
    } else if (readingFailure) {
      html = `<p role="alert">${escape(readingFailure)}</p>`;
    } else if (!contextValue?.explanation) {
      html = sourceScope === SOURCE_SCOPE_UNIT ? "" : '<p role="status">Esta microssequência ainda não tem explicação. Você pode continuar o estudo.</p>';
    } else {
      const title = renderingUnit?.title || contextValue.explanation.title;
      const blocks = renderPackageStudyUnitBlocks(renderingUnit, {
        toolsInActionBar: true,
        sourceTextTargets: listCourseSourceOccurrenceTargets(contextValue.explanation, SOURCE_OPTIONS),
        blockKeyPrefix: `explanation:${contextKey}`
      });
      html = `<h3>${escape(title)}</h3>${blocks}`;
    }
    marker.insertAdjacentHTML("beforebegin", html);
    host.scrollTop = scrollTop;
    const generation = ++contentGeneration;
    void RESOURCE_PACKAGE_REGISTRY.hydrate(host).then(() => {
      if (!overlay || generation !== contentGeneration) return;
      if (editing) {
        placeSources({ allowEditing: true });
        activateEditControllers();
        if (restoreFocusKey) focusEditTarget(restoreFocusKey);
        else if (focus) focusEditTarget("first");
      } else {
        placeSources();
      }
    }).catch(() => {
      if (!overlay || generation !== contentGeneration) return;
      host.insertAdjacentHTML("beforeend", '<p role="alert">Um componente não pôde ser preparado. Feche e reabra a explicação para tentar novamente.</p>');
    });
  }

  function beginExplanationEdit(suggestion = null) {
    if (!explanationEditable() || editing || savingExplanation) return false;
    tools?.close?.();
    if (!suggestion) closeDiscussion();
    assistedEdit = Boolean(suggestion);
    editing = true;
    ++editEpoch;
    primeEditDraft(suggestion || contextValue.explanation);
    editError = "";
    editStatus = "";
    updateToolButtons();
    renderHeader();
    renderExplanationContent({ focus: true });
    setExplanationStatus("A alteração vale para todas as unidades desta microssequência.");
    return true;
  }

  function cancelExplanationEdit({ focus = true, status = "Edição cancelada." } = {}) {
    if (!editing) return false;
    ++editEpoch;
    stopInlineEditors();
    editing = false;
    draftExplanation = null;
    savingExplanation = false;
    editFields = [];
    editBaseline = new Map();
    editError = "";
    editStatus = "";
    overlay?.removeAttribute("aria-busy");
    const host = body();
    if (!host || !contextValue?.explanation) return false;
    renderHeader();
    renderExplanationContent({ focus: false });
    updateToolButtons();
    setExplanationStatus(status);
    if (focus) overlay?.querySelector("[data-explanation-edit]")?.focus?.({ preventScroll: true });
    return true;
  }

  async function saveExplanationEdit({ savedNotice = "" } = {}) {
    if (!editing || savingExplanation || !explanationEditable()) return false;
    captureExplanationFields();
    let next;
    try {
      next = resolveExplanationDraft({ current: contextValue.explanation, draft: draftExplanation,
        fields: editFields, microsequenceId: contextValue.microsequenceId });
    } catch (error) {
      setExplanationStatus(publicErrorMessage(error, "A edição da explicação é inválida."), true);
      return false;
    }
    if (JSON.stringify(next) === JSON.stringify(contextValue.explanation)) {
      cancelExplanationEdit({ status: "Nenhuma alteração para salvar." });
      return true;
    }
    const fallback = getReference();
    const courseId = contextValue.courseId || fallback.courseId;
    const microsequenceId = contextValue.microsequenceId || fallback.microsequenceId;
    const expectedRevision = Number(contextValue.courseRevision);
    if (typeof courseId !== "string" || !courseId || typeof microsequenceId !== "string" || !microsequenceId ||
        !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
      setExplanationStatus("O estado atual da explicação não está disponível para edição.", true);
      return false;
    }
    const ownEpoch = editEpoch;
    savingExplanation = true;
    overlay?.setAttribute("aria-busy", "true");
    renderHeader();
    setExplanationStatus("Salvando explicação…");
    const lockedFields = [...(body()?.querySelectorAll("[data-explanation-title], [data-manual-edit-path]") || [])]
      .filter((node) => node.getAttribute("contenteditable") === "plaintext-only");
    lockedFields.forEach((node) => node.setAttribute("contenteditable", "false"));
    updateToolButtons();
    try {
      const receipt = await onSaveExplanation({
        courseId,
        microsequenceId,
        expectedRevision,
        ...(assistedEdit ? { studySupports: newStudySupports([contextValue.explanation], [next]) } : {}),
        explanation: structuredClone(next)
      });
      if (!overlay || ownEpoch !== editEpoch) return false;
      if (!Number.isSafeInteger(receipt?.courseRevision) || receipt.courseRevision < expectedRevision ||
          typeof receipt.reconciled !== "boolean" || !receipt.requestId) {
        throw new TypeError("Não foi possível confirmar a edição da explicação.");
      }
      const saved = normalizeMicrosequenceExplanation(receipt.explanation);
      const nextRevision = receipt.courseRevision;
      contextValue = { ...contextValue, courseRevision: nextRevision, explanation: saved };
      renderingUnit = explanationRenderingUnit(saved, contextValue.microsequenceId);
      signature = contentSignature(contextValue);
      applySavedExplanation?.(saved, receipt);
      savingExplanation = false;
      editing = false;
      draftExplanation = null;
      stopInlineEditors();
      editFields = [];
      editBaseline = new Map();
      overlay.removeAttribute("aria-busy");
      renderHeader();
      renderExplanationContent({ focus: false });
      updateToolButtons();
      setExplanationStatus([receipt.reconciled ? "Explicação salva." : "Explicação salva. A atualização deste dispositivo está pendente.",
        receipt.guidancePending ? "A orientação para a próxima revisão ficou pendente." : "", savedNotice].filter(Boolean).join(" "));
      overlay.querySelector("[data-explanation-edit]")?.focus?.({ preventScroll: true });
      return true;
    } catch (error) {
      if (!overlay || ownEpoch !== editEpoch) return false;
      savingExplanation = false;
      overlay.removeAttribute("aria-busy");
      lockedFields.forEach((node) => { if (node.isConnected) node.setAttribute("contenteditable", "plaintext-only"); });
      renderHeader();
      updateToolButtons();
      setExplanationStatus(publicErrorMessage(error, "Não foi possível salvar a explicação. Seu texto foi preservado."), true);
      return false;
    }
  }

  async function applySuggestion(candidate, { save, revision }) {
    if (!contextValue?.explanation) {
      throw new Error("A Explicação atual não está disponível para receber a prévia.");
    }
    if (typeof canEditExplanation === "function" && !canEditExplanation()) {
      throw new Error("Somente o proprietário pode aplicar a prévia à Explicação.");
    }
    if (!explanationEditable()) throw new Error("A Explicação não está disponível para edição.");
    if (editing || savingExplanation) {
      throw new Error("Conclua ou cancele a edição atual antes de aplicar a prévia.");
    }
    if (!canDiscuss()) throw new Error("A assistência por IA não está disponível para aplicar a prévia.");
    if (!discussing()) throw new Error("Abra a conversa com a assistência para aplicar a prévia.");
    if (contextValue.courseRevision !== revision) {
      throw new Error("A explicação mudou. Reabra a conversa para conferir o texto atual.");
    }
    const preview = applyExplanationPreview(contextValue.explanation, candidate);
    if (!beginExplanationEdit(preview.explanation)) throw new Error("Não foi possível abrir o rascunho.");
    const reconciliationNotice = preview.reconciliationDropped
      ? "A reconciliação anterior foi removida porque o conteúdo mudou."
      : "";
    if (save) return await saveExplanationEdit({ savedNotice: reconciliationNotice });
    setExplanationStatus([preview.changed
      ? "Prévia aplicada ao rascunho. Revise e salve para gravar."
      : "A prévia não altera o conteúdo da Explicação.", reconciliationNotice]
      .filter(Boolean).join(" "));
    return true;
  }

  function requestClose() {
    if (!overlay || savingExplanation) return false;
    if (editing && explanationEditChanged()) {
      setExplanationStatus("Conclua ou cancele a edição antes de fechar.", true);
      return false;
    }
    return close();
  }

  function setBackground(inert) {
    const screen = root.querySelector(".app-shell > .screen");
    if (!screen) return;
    screen.inert = inert;
    if (inert) screen.setAttribute("aria-hidden", "true");
    else screen.removeAttribute("aria-hidden");
    for (const action of ["open-explanation", "open-unit-sources"]) {
      root.querySelector(`[data-action='${action}']`)?.setAttribute("aria-expanded", String(inert && action === entryAction()));
    }
  }

  function close({ restore = true } = {}) {
    if (!overlay) return false;
    closeDiscussion();
    ++epoch;
    ++editEpoch;
    ++contentGeneration;
    stopInlineEditors();
    editing = false;
    draftExplanation = null;
    savingExplanation = false;
    editFields = [];
    editBaseline = new Map();
    editError = "";
    editStatus = "";
    readingFailure = "";
    // A folha desanexada em beforeRender leria scrollTop 0: isso sobrescreveria a posição
    // da leitura com o valor de um DOM fora do documento. Só a folha no documento registra.
    const scrollNode = body();
    if (scrollNode?.isConnected) scrollByContext.set(scrollKey(), scrollNode.scrollTop);
    if (scrollByContext.size > 32) scrollByContext.delete(scrollByContext.keys().next().value);
    tools?.destroy(); tools = null;
    detachedIdentities = [];
    pendingFocusIdentities = [];
    overlay.remove(); overlay = null;
    sourceOpen = false; sourceReturn = null;
    root.ownerDocument.removeEventListener("keydown", handleKeyDown);
    setBackground(false);
    if (restore) {
      restoreRenderState(root, captured, { restoreFocus: false, restorePageScroll: true });
      const returnNode = requestedCitation?.trigger?.isConnected ? requestedCitation.trigger :
        root.querySelector(`[data-action='${entryAction()}']`) ||
        root.querySelector("[data-study-destination-heading]");
      returnNode?.focus({ preventScroll: true });
    }
    return true;
  }

  function handleKeyDown(event) {
    if (!overlay || tools?.isOpen() || overlay.querySelector("dialog[open]")) return;
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation();
      if (discussing()) toggleDiscussion();
      else if (sourceOpen) closeSources(); else requestClose();
      return;
    }
    if (event.key !== "Tab") return;
    const nodes = [...panel().querySelectorAll("button, a[href], input, textarea, select, summary, [tabindex='0']")]
      .filter(node => !node.disabled && !node.closest("[hidden]") && node.getClientRects().length);
    if (!nodes.length) return;
    const index = nodes.indexOf(root.ownerDocument.activeElement);
    if (event.shiftKey && index <= 0) { event.preventDefault(); nodes.at(-1).focus(); }
    else if (!event.shiftKey && (index < 0 || index === nodes.length - 1)) {
      event.preventDefault(); nodes[0].focus();
    }
  }

  function closeSources() {
    if (!sourceOpen) return false;
    sourceOpen = false;
    const returnNode = sourceReturn?.isConnected && overlay.contains(sourceReturn) ? sourceReturn :
      [...body().querySelectorAll("[data-action='open-citation']")].find(node =>
        node.dataset.citationLinkId === sourceReturn?.dataset?.citationLinkId &&
        node.dataset.citationOccurrenceId === sourceReturn?.dataset?.citationOccurrenceId);
    if (returnNode) {
      body().scrollTop = sourceScroll;
      returnNode.focus({ preventScroll: true });
    } else if (requestedCitation?.source === "unit") close();
    else overlay.querySelector("[data-close-explanation]")?.focus({ preventScroll: true });
    return true;
  }

  function updateSources() {
    if (!overlay) return;
    const host = overlay.querySelector("[data-explanation-references]");
    const scrollTop = body().scrollTop;
    const previous = captureRenderState(host);
    // A folha apresenta um escopo por vez: referências da Explicação sob “Referências”
    // (sem estado vazio verboso) ou as fontes da unidade quando a leitura veio delas.
    const unit = sourceScope === SOURCE_SCOPE_UNIT;
    const explanationEmpty = !loading && !sourceError && !citations?.citations?.length;
    host.innerHTML = unit ? renderStudyCitations({ open: true, contextId: "unit",
      heading: "Referências desta unidade", loading: !unitSources, value: unitSources?.citations,
      error: unitSources?.error, formattedReferences: unitSources?.references, studyUnit: unitValue,
      selectedOccurrenceId,
      sourceOptions: {},
      downloadPending: unitSources?.downloadPending, downloadError: unitSources?.downloadError })
      : explanationEmpty ? "" : renderStudyCitations({ open: true, heading: "Referências",
        loading, value: citations, error: sourceError, downloadPending, downloadError,
        selectedOccurrenceId, formattedReferences: references, studyUnit: contextValue.explanation,
        sourceOptions: SOURCE_OPTIONS });
    const notice = unit ? citationStatusNotice(unitSources?.status) : sourceNotice;
    if (notice) host.querySelector(`[data-citation-context='${unit ? "unit" : "explanation"}']`)
      ?.insertAdjacentHTML("afterbegin", `<p class="study-citations-status" role="status">${escape(notice)}</p>`);
    host.querySelector(".study-bibliography")?.setAttribute("tabindex", "-1");
    body().scrollTop = scrollTop;
    restoreRenderState(host, previous, { restorePageScroll: false });
    host.querySelectorAll("[data-action='retry-citations']").forEach(node => node.addEventListener("click", () => void loadSources({ retry: true })));
    host.querySelectorAll("[data-action='download-citation-attachment']").forEach(node =>
      node.addEventListener("click", event => {
        event.preventDefault();
        if (node.getAttribute("aria-disabled") !== "true") void downloadAttachment(node);
      }));
    host.querySelectorAll("[data-action='return-citation']").forEach(node => node.addEventListener("click", () => returnToOccurrence(node)));
    if (requestedCitation && !requestedCitation.focused && (unit ? Boolean(unitSources) : !loading)) {
      requestedCitation.focused = true;
      openSources(requestedCitation.trigger, requestedCitation.source, requestedCitation.linkId,
        requestedCitation.occurrenceId);
    }
    applyPendingFocus();
  }

  // O alvo pode nascer no painel de referências depois da reabertura: a identidade pendente
  // espera o painel assentar e só então foca, sem escolher outro controle por ordem.
  function applyPendingFocus() {
    if (!overlay || !pendingFocusIdentities.length) return;
    const target = findSemanticFocus(overlay, pendingFocusIdentities);
    if (target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
      pendingFocusIdentities = [];
      return;
    }
    if (!loading && !sourceError) pendingFocusIdentities = [];
  }

  function openSources(node, source = SOURCE_SCOPE_EXPLANATION, linkId = node?.dataset.citationLinkId || "",
    occurrenceId = node?.dataset.citationOccurrenceId || "") {
    sourceReturn = node || root.ownerDocument.activeElement;
    sourceScroll = body().scrollTop;
    const nextScope = source === SOURCE_SCOPE_UNIT ? SOURCE_SCOPE_UNIT : SOURCE_SCOPE_EXPLANATION;
    if (nextScope !== sourceScope || occurrenceId !== selectedOccurrenceId) {
      sourceScope = nextScope;
      selectedOccurrenceId = occurrenceId;
      updateSources();
    }
    sourceOpen = true;
    const section = [...overlay.querySelectorAll(".study-bibliography")].find(item => item.dataset.citationContext === source);
    const target = [...section?.querySelectorAll("[data-citation-reference-id]") || []]
      .find(item => item.dataset.citationReferenceId === linkId) || section;
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  }

  function returnToOccurrence(node) {
    const unit = node.dataset.citationContext === "unit";
    const host = unit ? root.querySelector(".study-reader-screen") : body();
    const marker = [...host.querySelectorAll("[data-action='open-citation']")].find(item =>
      item.dataset.citationLinkId === node.dataset.citationLinkId &&
      item.dataset.citationOccurrenceId === node.dataset.citationOccurrenceId);
    if (unit) close();
    sourceOpen = false;
    marker?.scrollIntoView({ block: "nearest" });
    marker?.focus({ preventScroll: true });
  }

  function placeSources({ allowEditing = false } = {}) {
    if (!overlay || !contextValue?.explanation) return;
    if (editing && !allowEditing) return;
    const reading = body();
    const markers = studyCitationMarkers(contextValue.explanation, citations, SOURCE_OPTIONS);
    placeStudyCitationMarkers(reading, contextValue.explanation, citations, SOURCE_OPTIONS);
    // Fonte registrada com trecho não localizável permanece declarada na leitura,
    // distinta da ausência de fonte (O031/O058).
    const unplaced = [...markers.filter(marker => !marker.target),
      ...unlocatedSourceMarkers(contextValue.explanation, citations, SOURCE_OPTIONS)];
    const general = overlay.querySelector("[data-explanation-source-markers]");
    general.innerHTML = unplaced.length
      ? '<p class="study-citation-unplaced">Fontes registradas sem trecho localizado nesta cópia: ' +
        renderStudySourceMarkers(unplaced) + "</p>"
      : "";
    reading.querySelectorAll("[data-action='open-citation']").forEach(node =>
      node.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); openSources(node); }));
    if (editing) reading.querySelectorAll("[data-action='open-citation']").forEach((node) => {
      node.disabled = true;
      node.setAttribute("aria-disabled", "true");
    });
  }

  async function loadSources({ retry = false } = {}) {
    const ownEpoch = ++epoch;
    // Ação explícita do usuário inicia um episódio novo de recuperação.
    if (retry) sourcesRecoveredFor = null;
    loading = true; sourceError = ""; sourceNotice = ""; updateSources();
    try {
      if (sourceScope === SOURCE_SCOPE_UNIT) {
        const result = typeof loadUnitCitations === "function" ? await loadUnitCitations({ retry }) : { citations: null, references: {} };
        if (overlay && ownEpoch === epoch) unitSources = result;
        return;
      }
      const result = typeof repository.loadExplanationCitations === "function" ? await repository.loadExplanationCitations(reference()) :
        { citations: [], courseRevision: contextValue.courseRevision };
      if (!overlay || ownEpoch !== epoch) return;
      citations = { ...result, citations: result.citations.map(citation => ({ ...citation,
        occurrences: resolveCourseSourceOccurrences(contextValue.explanation,
          (citation.occurrences || []).map(occurrence => Object.fromEntries(
            Object.entries(occurrence).filter(([field]) => field !== "status"))), SOURCE_OPTIONS) })) };
      const formatted = Object.fromEntries(await Promise.all(citations.citations.map(async citation => {
        try { return [citation.linkId, await formatCourseSourceReference(citation, { style: result.bibliographyStyle })]; }
        catch { return [citation.linkId, { text: citation.citationText || "Referência indisponível. Consulte a fonte.", runs: [] }]; }
      })));
      if (!overlay || ownEpoch !== epoch) return;
      references = formatted;
      const status = repository.loadExplanationCitationStatus?.(reference());
      sourceNotice = citationStatusNotice(status);
      placeSources();
      sourcesRecoveredFor = null;
    } catch (error) {
      if (!overlay || ownEpoch !== epoch) return;
      if (sourceScope === SOURCE_SCOPE_UNIT) {
        unitSources = { citations: null, references: {},
          error: publicErrorMessage(error, "Não foi possível consultar as fontes desta unidade.") };
        return;
      }
      // Conflito de revisão: a reconciliação recarrega o Curso e a folha reabre com o
      // conteúdo e as fontes da mesma revisão. Ela é automática uma vez por episódio;
      // depois disso o conflito fica explícito e a retentativa volta a ser do usuário.
      if (String(error?.code || "").toLowerCase() === "course_revision_changed" &&
          sourcesRecoveredFor !== sourceEpisode() && typeof reconcileCitationsRevision === "function") {
        // O consumo é marcado ANTES da espera: a reabertura provocada pela reconciliação
        // muda a época e não pode devolver orçamento (nem ser escrita depois dela).
        sourcesRecoveredFor = sourceEpisode();
        const pendingReference = JSON.stringify(reference());
        await reconcileCitationsRevision(contextValue?.courseId || getReference().courseId);
        // A espera pode fechar a folha, reabri-la para outro alvo ou trocar o contexto: o
        // conflito antigo não escreve no estado da folha vigente.
        if (!overlay || ownEpoch !== epoch) return;
        if (JSON.stringify(reference()) !== pendingReference) return;
        // Sem reabertura (mesmo epoch), o conflito continua declarado em vez de deixar o
        // painel vazio; a folha reaberta já está relendo com o conteúdo recarregado.
      }
      sourceError = publicErrorMessage(error, "Não foi possível consultar as fontes da explicação.", {
        conflict: "O curso mudou e as fontes ainda não correspondem à revisão atual. Sincronize e reabra a explicação.",
        network: "As fontes não estão salvas nesta cópia e não foi possível consultá-las."
      });
    } finally {
      if (overlay && ownEpoch === epoch) {
        loading = false;
        if (!editing) placeSources();
        updateSources();
      }
    }
  }

  async function downloadAttachment(node) {
    if (downloadPending) return;
    const unit = node.closest("[data-citation-context]")?.dataset.citationContext === "unit";
    const selectedCitations = unit ? unitSources?.citations : citations;
    const citation = selectedCitations?.citations?.[Number(node.dataset.citationIndex)];
    const attachment = citation?.attachments?.[Number(node.dataset.attachmentIndex)];
    if (!attachment) return;
    const ownEpoch = epoch;
    downloadPending = true; downloadError = "";
    if (unit) unitSources = { ...unitSources, downloadPending: true, downloadError: "" };
    updateSources();
    try {
      const result = await repository.getStudyCitationAttachmentDownload(unit ? getReference() : reference(), {
        courseRevision: selectedCitations.courseRevision, sourceId: citation.sourceId,
        sourceRevision: citation.sourceRevision, attachment: structuredClone(attachment)
      });
      if (!overlay || ownEpoch !== epoch) return;
      const anchorIndex = Number(node.dataset.citationAnchorIndex);
      const anchor = Number.isSafeInteger(anchorIndex) && anchorIndex >= 0 ? citation.anchors?.[anchorIndex] ?? null : null;
      downloadPdf(buildSourceDocumentUrl(result.signedUrl, { attachment, anchor }), attachment);
    } catch (error) {
      if (!overlay || ownEpoch !== epoch) return;
      downloadError = publicErrorMessage(error, "Não foi possível abrir este PDF.", {
        network: "O texto está salvo, mas este PDF externo precisa de conexão e acesso autorizado.",
        conflict: "O curso mudou. Reabra a explicação para consultar o PDF atual."
      });
      if (unit) { unitSources.downloadError = downloadError; downloadError = ""; }
    } finally {
      if (overlay && ownEpoch === epoch) { downloadPending = false; if (unitSources) unitSources.downloadPending = false; updateSources(); }
    }
  }

  function open(request = null) {
    if (!canOpen()) return false;
    onOpen();
    close({ restore: false });
    captured = captureRenderState(root, { includePageScroll: true });
    requestedCitation = request;
    unitValue = getStudyUnit(); unitSources = null;
    contextKey = getContextKey();
    citations = null; references = {}; loading = false; sourceError = ""; sourceNotice = "";
    sourceOpen = false; sourceReturn = null;
    sourceScope = explanationSourceScope(request);
    selectedOccurrenceId = request?.occurrenceId || "";
    downloadPending = false; downloadError = "";
    contextValue = null; signature = ""; renderingUnit = null; readingFailure = "";
    editing = false; draftExplanation = null; savingExplanation = false; editFields = []; editBaseline = new Map();
    editError = ""; editStatus = "";
    const unitSourcesOnly = sourceScope === SOURCE_SCOPE_UNIT;
    try {
      contextValue = unitSourcesOnly ? { courseId: getReference().courseId } : getContext();
      signature = contentSignature(contextValue);
      renderingUnit = contextValue.explanation ? explanationRenderingUnit(contextValue.explanation, contextValue.microsequenceId) : null;
    } catch (error) {
      renderingUnit = null;
      readingFailure = publicErrorMessage(error, "Não foi possível abrir a explicação desta cópia.");
    }
    overlayTitle = unitSourcesOnly ? "Fontes da unidade" : "Explicação";
    overlayCloseLabel = unitSourcesOnly ? "Fechar fontes" : "Fechar explicação";
    overlay = root.ownerDocument.createElement("section");
    overlay.className = "editor-overlay study-explanation-overlay";
    overlay.innerHTML = '<article class="editor-sheet study-explanation-panel" role="dialog" aria-modal="true" aria-labelledby="study-explanation-title">' +
      '<div class="study-explanation-reading">' + headerHtml() +
      '<div class="editor-body study-explanation-body" tabindex="0" data-explanation-reading="body"><div data-explanation-source-markers></div><div data-explanation-references></div></div>' +
      '</div></article>';
    root.querySelector(".app-shell").append(overlay);
    renderExplanationContent({ focus: false });
    setBackground(true);
    body().scrollTop = scrollByContext.get(scrollKey()) || 0;
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) { requestClose(); return; }
      if (event.target.closest("[data-close-explanation]")) { requestClose(); return; }
      if (event.target.closest("[data-explanation-assistance]")) {
        if (discussionAvailable()) {
          tools?.close({ restore: false });
          toggleDiscussion();
        }
        return;
      }
      if (event.target.closest("[data-explanation-edit]")) { beginExplanationEdit(); return; }
      if (event.target.closest("[data-explanation-save]")) { void saveExplanationEdit(); return; }
      if (event.target.closest("[data-explanation-cancel]")) { cancelExplanationEdit(); return; }
    });
    root.ownerDocument.addEventListener("keydown", handleKeyDown);
    overlay.querySelector("[data-close-explanation]")?.focus({ preventScroll: true });
    tools = createStudyTools({ root: overlay, getStudyUnit: () => renderingUnit, getContextKey: () => contextKey,
      // A folha da explicação é aria-modal: o apoio encaixado precisa viver dentro dela
      // para continuar exposto à tecnologia assistiva.
      getOverlayHost: () => panel() || overlay, getBackground: panel,
      contextual: true,
      // Apoio encaixado dentro da folha: divide a altura com a leitura em vez de sobrepô-la.
      docked: true,
      canOpen: () => Boolean(overlay && renderingUnit && !sourceOpen && !editing && !savingExplanation),
      onOpen: closeDiscussion,
      getHost: async () => ({
        calculatorMemory,
        canRevealAnswers: false,
        loadAudioConfiguration: () => repository.loadStudyAudioConfiguration(reference()),
        downloadMedia: (media, options) => repository.downloadExplanationMedia(reference(), media, options),
        openExternalUrl: url => openStudyResourceUrl(url, root.ownerDocument),
        openSourceAttachment: async target => {
          const result = await repository.getStudyInstructionalAttachmentDownload(reference(), target);
          downloadPdf(result.signedUrl, result.attachment);
        }
      }) });
    tools.afterRender();
    updateToolButtons();
    if (contextValue) void loadSources();
    return true;
  }

  return Object.freeze({
    open, close, isOpen: () => Boolean(overlay), isEditing: () => editing,
    canDiscuss: discussionAvailable, discussionTrigger, discussionHost: panel,
    content: () => structuredClone(contextValue?.explanation),
    discussionError: (message) => setExplanationStatus(message, true),
    showDiscussion(open) {
      discussionTrigger()?.setAttribute("aria-expanded", String(open));
      if (open) setExplanationStatus("");
    },
    applySuggestion,
    handleBack() {
      const diagram = overlay?.querySelector("dialog[open]");
      if (diagram) { diagram.close(); return true; }
      if (tools?.isOpen()) return tools.close();
      if (discussing()) { toggleDiscussion(); return true; }
      if (editing) {
        if (savingExplanation) return true;
        captureExplanationFields();
        if (explanationEditChanged()) {
          setExplanationStatus("Conclua ou cancele a edição antes de fechar.", true);
          return true;
        }
        requestClose();
        return true;
      }
      return sourceOpen ? closeSources() : close();
    },
    beforeRender() {
      // Só a folha aberta tem foco a preservar: sem ela o alvo ativo é irrelevante, e a
      // montagem headless dos testes runtime não traz ownerDocument. Ler o foco apenas
      // quando a folha existe mantém a montagem sem documento válida.
      const active = overlay ? root.ownerDocument.activeElement : null;
      // Só a folha no documento registra leitura: uma folha já desanexada leria rolagem
      // zero em qualquer captura e apagaria a posição guardada. A regra é a mesma do
      // close(), que só grava a posição com o nó conectado. O teste headless não declara
      // o campo, então só o false explícito recusa a captura.
      if (overlay && overlay.isConnected !== false) {
        detachedFocus = overlay.contains(active) ? active : null;
        detachedIdentities = semanticFocusIdentities(overlay, active);
        // O alvo focado pertence ao contrato do estado: a reabertura da mesma leitura o
        // reencontra pela identidade semântica (ocorrência, vínculo, ação, href ou o próprio
        // corpo de leitura), nunca pelo índice do caminho nem guardando o nó do DOM antigo.
        detachedState = captureRenderState(overlay, { includeFocus: true });
      }
      overlay?.remove();
    },
    afterRender() {
      if (!overlay) return;
      if (!canOpen() || contextKey !== getContextKey()) { close({ restore: false }); return; }
      let nextSignature;
      try { nextSignature = sourceScope === SOURCE_SCOPE_UNIT ? signature : contentSignature(getContext()); } catch { nextSignature = "unavailable"; }
      if (signature !== nextSignature) {
        if (editing) {
          captureExplanationFields();
          const previousFields = editFields.map((field) => ({ ...field }));
          let draftSnapshot = null;
          try {
            const draft = draftExplanationFromFields();
            if (draft) draftSnapshot = normalizeMicrosequenceExplanation({ title: draft.title, content: draft.content });
          } catch {
            draftSnapshot = null;
          }
          const focusKey = currentEditFocusKey();
          open(requestedCitation);
          if (overlay && contextValue?.explanation && explanationEditable()) {
            ++editEpoch;
            editing = true;
            savingExplanation = false;
            if (draftSnapshot) {
              primeEditDraft(draftSnapshot, contextValue.explanation);
            } else {
              draftExplanation = { title: contextValue.explanation.title,
                content: structuredClone(contextValue.explanation.content) };
              editFields = previousFields;
              editBaseline = new Map(listExplanationEditableFields(contextValue.explanation)
                .map((field) => [`${field.targetId}:${field.path}`, field.value]));
            }
            editError = "";
            editStatus = "";
            updateToolButtons();
            renderHeader();
            renderExplanationContent({ focus: Boolean(focusKey), restoreFocusKey: focusKey });
          } else if (overlay) {
            setExplanationStatus("O conteúdo mudou e a edição não está mais disponível.", true);
          }
          detachedFocus = null; detachedIdentities = [];
          return;
        }
        // open() reabre e o close interno limpa o estado de foco: as identidades precisam ser
        // lidas antes, senão a reabertura perde o alvo capturado em beforeRender.
        const focusIdentities = detachedIdentities;
        open(requestedCitation);
        // Mesma leitura com conteúdo atualizado: a folha reaberta conserva a rolagem
        // capturada antes de desanexar (corpo e quadros de tabela), sem repor conteúdo antigo.
        // O foco volta ao alvo de mesma identidade semântica (link de referência inclusive, que
        // não é capturável pelo caminho): nada é atribuído por índice a outro controle. Alvo
        // ausente ou ambíguo mantém o foco seguro já aplicado pela abertura.
        if (overlay) {
          restoreRenderState(overlay, detachedState, { restoreFocus: false, restorePageScroll: false });
          const target = findSemanticFocus(overlay, focusIdentities);
          if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
          // Alvo ainda ausente (painel de referências em construção) fica pendente para o
          // instante em que o painel assenta; alvo ambíguo ou removido não recebe foco.
          pendingFocusIdentities = target ? [] : focusIdentities;
        }
        detachedFocus = null; detachedIdentities = [];
        return;
      }
      root.querySelector(".app-shell")?.append(overlay);
      setBackground(true);
      // Desanexar a folha tira diálogos nativos do top layer, embora conserve open.
      // Reabre a mesma instância para preservar o viewport e sua interação.
      overlay.querySelectorAll("dialog[open]").forEach(dialog => {
        if (!dialog.matches(":modal")) {
          dialog.removeAttribute("open");
          dialog.showModal();
        }
      });
      restoreRenderState(overlay, detachedState, { restoreFocus: false, restorePageScroll: false });
      if (detachedFocus?.isConnected) detachedFocus.focus({ preventScroll: true });
      detachedFocus = null;
      renderHeader();
      updateToolButtons();
      if (editing && !explanationEditable()) {
        cancelExplanationEdit({ focus: false, status: "A edição da explicação não está mais disponível." });
      }
    },
    destroy() { close({ restore: false }); scrollByContext.clear(); }
  });
}
