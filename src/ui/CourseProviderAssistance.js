import { studyModelBudget } from "../domain/studyModelBudgets.js";
import { explanationRenderingUnit } from "../study/studyExplanation.js";
import { markStudySuggestions } from "./studyAssistanceHighlights.js";
import {
  assistanceRepresentationErrors,
  buildCourseAssistanceContext,
  prepareCourseAssistanceProposal,
  requestCourseAssistanceDiscussion,
  COURSE_ASSISTANCE_LIMITS
} from "../assist/courseContextualAssistance.js";
import { publicErrorMessage } from "./publicErrorMessage.js";
import { renderUiIcon } from "./renderUiIcons.js";
import { renderPackageStudyUnitBlocks } from "../render/renderPackageStudyUnit.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../resources/packages/index.js";

import { STUDY_PROVIDERS as PROVIDERS } from "../generation/providers/studyUnitAssistanceProviders.js";
import { createCourseProviderSession } from "../assist/courseProviderSession.js";
export { createCourseProviderSession };

const MODEL_PRESETS = Object.freeze(Object.entries(PROVIDERS).flatMap(([providerId, provider]) =>
  Object.entries(provider.models).map(([value, label]) => Object.freeze({ providerId, value, label }))));

const SCOPE_LABELS = Object.freeze({
  study_unit: "Unidade",
  didactic_microsequence: "Microssequência",
  lesson: "Lição"
});

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

function modelOptions(selected, providerId) {
  return MODEL_PRESETS.filter(item => item.providerId === providerId)
    .map(({ value, label }) => `<option value="${value}"${selected === value ? " selected" : ""}>${label}</option>`).join("");
}

function providerOptions(selected) {
  return '<option value="">Escolha o serviço</option>' + Object.entries(PROVIDERS)
    .map(([id, provider]) => `<option value="${id}"${selected === id ? " selected" : ""}>` +
      `${escapeHtml(provider.label)}</option>`).join("");
}

function conversationHtml(conversation) {
  if (!conversation.length) return "";
  return '<ol class="course-assistance-conversation" aria-label="Histórico da conversa">' +
    conversation.map((turn) => `<li class="is-${turn.role}"><span>${turn.role === "user" ? "Você" : "Assistência"}</span>` +
      `<p>${escapeHtml(turn.message)}</p></li>`).join("") + "</ol>";
}

function proposalHtml(proposal, pending) {
  if (!proposal) return "";
  return '<section class="course-assistance-plan" aria-labelledby="course-assistance-plan-title">' +
    '<h3 id="course-assistance-plan-title">Proposta</h3>' +
    `<p>${escapeHtml(proposal.summary)}</p>` +
    '<ul aria-label="Mudanças propostas">' + proposal.changes
      .map((change) => `<li>${escapeHtml(change)}</li>`).join("") + '</ul>' +
    '<div class="course-assistance-preview-actions">' +
    '<button class="open-mini course-authoring-icon-action" type="button" data-course-assistance-accept' +
    ` aria-label="Preparar prévia" title="Preparar prévia"${pending ? ' disabled aria-disabled="true"' : ""}>` +
    renderUiIcon("preview", "course-authoring-button-icon") + '</button>' +
    '<button class="course-authoring-icon-action is-danger" type="button" data-course-assistance-discard-plan' +
    ` aria-label="Descartar proposta" title="Descartar proposta"${pending ? " disabled" : ""}>` +
    renderUiIcon("remove-state", "course-authoring-button-icon") + '</button></div>' +
    '</section>';
}

function previewTargetHtml(target, scope) {
  const heading = `<h4>${escapeHtml(target.title)}</h4>` +
    (target.goal ? `<p>${escapeHtml(target.goal)}</p>` : "");
  if (scope === "study_unit") {
    return `<article>${heading}` + renderPackageStudyUnitBlocks(target, {
      revealPracticeAnswers: true, blockKeyPrefix: `assistance-preview:${target.id}`
    }) + "</article>";
  }
  const children = scope === "lesson" ? target.microsequences : target.studyUnits;
  const nextScope = scope === "lesson" ? "didactic_microsequence" : "study_unit";
  return `<section>${heading}` + children.map((child) =>
    previewTargetHtml(child, nextScope)).join("") + "</section>";
}

function previewHtml(prepared, active, mode, pending) {
  if (!prepared) return "";
  const original = active.explanationOnly ? active.originalExplanation
    : buildCourseAssistanceContext(active).context.readOnlyContext.target;
  const target = mode === "original" ? original : prepared.candidate;
  const differences = prepared.rewrites?.map(({ before, after }) =>
    `<p tabindex="-1" data-rewrite><del>${escapeHtml(before)}</del><ins>${escapeHtml(after)}</ins></p>`).join("") || "";
  const content = active.appendOnly && mode !== "original"
    ? target.studyUnits.slice(original.studyUnits.length).map(unit => previewTargetHtml(unit, "study_unit")).join("")
    : active.explanationOnly
      ? previewTargetHtml(explanationRenderingUnit(target, active.selection.microsequenceId), "study_unit")
      : previewTargetHtml(target, active.scope);
  return '<section class="course-assistance-preview" aria-label="Prévia da alteração">' +
    differences + '<div class="course-assistance-preview-actions" role="group" aria-label="Comparar conteúdo">' +
    [ ["original", "Original"], ["proposed", "Prévia"] ].map(([value, label]) =>
      `<button type="button" data-course-assistance-preview="${value}" aria-pressed="${mode === value}">${label}</button>`
    ).join("") + '</div><fieldset disabled aria-label="Conteúdo para conferência">' +
    content + '</fieldset>' +
    '<div class="course-assistance-preview-actions">' +
    '<button class="course-authoring-icon-action is-danger" type="button" data-course-assistance-discard-preview' +
    ` aria-label="Descartar prévia" title="Descartar prévia"${pending ? " disabled" : ""}>` +
    renderUiIcon("remove-state", "course-authoring-button-icon") + '</button>' +
    '<button class="open-mini course-authoring-icon-action" type="button" data-course-assistance-apply disabled' +
    ' aria-label="Aplicar ao rascunho" title="Aplicar ao rascunho">' +
    renderUiIcon("draft-state", "course-authoring-button-icon") + '</button>' +
    '</div></section>';
}

function focusable(sheet) {
  return [...(sheet?.querySelectorAll?.(
    'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
  ) || [])].filter((element) => {
    if (element.hidden || element.getAttribute?.("aria-hidden") === "true") return false;
    const closed = element.closest?.("details:not([open])");
    return !closed || element.tagName === "SUMMARY";
  });
}

export function createCourseProviderAssistance({
  documentValue = globalThis.document,
  windowValue = globalThis.window,
  runtimeConfig = globalThis.__ARALEARN_ENV__ || {},
  fetchImpl = globalThis.fetch,
  session: injectedSession = null
} = {}) {
  if (!documentValue?.body?.appendChild || !documentValue?.createElement) {
    throw new TypeError("Documento inválido para a assistência contextual.");
  }
  const ownsSession = injectedSession === null;
  const session = injectedSession || createCourseProviderSession();
  if (typeof session?.read !== "function" || typeof session?.update !== "function") {
    throw new TypeError("Sessão inválida para a assistência contextual.");
  }
  let active = null;
  let overlay = null;
  let requestController = null;
  let requestEpoch = 0;
  let conversation = [];
  let proposal = null;
  let prepared = null;
  let previewMode = "proposed";
  let previewReady = false;
  let messageDraft = "";
  let status = "";
  let error = "";
  let pending = false;
  let connectionOpen = false;
  let destroyed = false;
  let clearArmed = false;
  const suspended = new Map();
  let expanded = false;
  let previousCandidate = null;
  let settingsDirty = false;
  let reading = null;
  let originalScope = null;
  let sessionId = "";
  let choosingTargets = false;

  function abortPending() {
    requestEpoch += 1;
    requestController?.abort?.();
    requestController = null;
    pending = false;
  }

  function syncForm() {
    if (!overlay || !active) return;
    const current = session.read();
    messageDraft = overlay.querySelector("[data-course-assistance-message]")?.value ?? messageDraft;
    if (!connectionOpen) return;
    const field = overlay.querySelector("[data-course-assistance-key]");
    if (!field) return;
    const model = overlay.querySelector("[data-course-assistance-model]")?.value;
    if (model && model !== current.model || text(field.value)) {
      settingsDirty = true;
      session.update({ ...current, model, apiKey: text(field.value) || current.apiKey });
    }
  }

  async function rememberSettings() {
    if (!settingsDirty) return true;
    const epoch = requestEpoch;
    try {
      await session.remember?.();
      if (!active || epoch !== requestEpoch) return false;
      settingsDirty = false;
      return true;
    } catch {
      if (active && epoch === requestEpoch) {
        settingsDirty = false;
        error = "Não foi possível guardar a chave neste dispositivo. Ela vale só nesta sessão.";
        render({ scrollBodyToEnd: true });
      }
      return false;
    }
  }

  function toggleSettings() {
    if (pending) return;
    syncForm();
    connectionOpen = !connectionOpen;
    error = "";
    render({
      focusSelector: connectionOpen ? "[data-course-assistance-provider]" : "[data-course-assistance-message]",
      revealSelector: connectionOpen ? ".course-assistance-connection-fields" : ".course-assistance-conversation li:last-child"
    });
    if (!connectionOpen) void rememberSettings();
  }

  function revealChange(change) {
    if (!active || pending) return;
    syncForm();
    connectionOpen = false;
    previewMode = "proposed";
    render({ revealSelector: ".course-assistance-preview" });
    const item = [...overlay.querySelectorAll("[data-rewrite]")].find(node =>
      node.querySelector("del")?.textContent === change.before);
    item?.focus({ preventScroll: true });
    if (item) {
      const body = overlay.querySelector("[data-course-assistance-body]");
      body.scrollTop += item.getBoundingClientRect().top - body.getBoundingClientRect().top;
    }
  }

  function render({ focusSelector = "", scrollBodyToEnd = false, revealSelector = "" } = {}) {
    if (!overlay || !active) return;
    const previousBody = overlay.querySelector("[data-course-assistance-body]");
    const previousScrollTop = previousBody?.scrollTop || 0;
    const config = session.read();
    const provider = PROVIDERS[config.providerId];
    const inAccount = session.connection?.(config.providerId)?.account === true;
    const keyLabel = config.providerId === "opencode-go" ? "Chave do OpenCode Go" :
      config.providerId === "vercel" ? "Chave do Vercel AI Gateway" :
      provider ? "Chave da DeepSeek" : "Chave de API";
    const busy = pending ? " disabled" : "";
    const button = (name, icon, label, extra = "") =>
      `<button type="button" class="${name === "save" ? "open-mini course-authoring-icon-action" : "icon-ghost"}" data-course-assistance-${name} aria-label="${label}" title="${label}"${extra}>` +
      renderUiIcon(icon, "course-authoring-button-icon") + "</button>";
    const targets = active.scope === "study_unit" ? active.writeTargetIds.filter(id => id !== "study_unit") : [];
    const confirming = Boolean(active.getHost && prepared && !connectionOpen);
    const controls = button("connection-toggle", "key", "Configurar IA",
      ` aria-expanded="${connectionOpen}" aria-controls="course-assistance-connection-fields"${busy}`) +
      (active.onChooseTargets && !confirming ? button("targets", "intent", "Escolher trechos",
        ` aria-pressed="${choosingTargets || Boolean(targets.length) && !active.appendOnly}"${busy}${proposal || active.appendOnly ? " disabled" : ""}`) : "") +
      (active.loadAppend && !confirming ? button("append", active.appendOnly ? "study-unit" : "add",
        active.appendOnly ? "Voltar à unidade" : "Acrescentar unidades à microssequência",
        ` aria-pressed="${Boolean(active.appendOnly)}"${busy}${proposal ? " disabled" : ""}`) : "");
    const notice = '<dialog class="course-assistance-info" id="course-assistance-info" ' +
      'aria-labelledby="course-assistance-info-title" aria-describedby="course-assistance-notice">' +
      '<header><h2 id="course-assistance-info-title">Chave e envio de dados</h2>' +
      button("close-info", "remove-state", "Fechar informações") + '</header>' +
      '<div class="study-scroll-region" id="course-assistance-notice">' +
      (inAccount ? '<p>A chave fica cifrada na conta e está disponível nos aparelhos em que você entrar. Para trocá-la, use a engrenagem do cartão Curso.</p>' :
        '<p>A chave fica salva só neste dispositivo e nesta conta.</p>') +
      '<p>A chave e a conversa passam pelo servidor do AraLearn a cada envio ao OpenCode Go. ' +
      'O servidor não grava a chave.</p>' +
      '<p>O envio ao DeepSeek é direto.</p></div></dialog>';
    const settings = '<div class="course-assistance-connection-fields" id="course-assistance-connection-fields"' +
      (connectionOpen ? ">" : " hidden>") +
      '<div class="course-assistance-field-row">' +
      `<label><span>Serviço</span><select class="study-field-control" data-course-assistance-provider${busy}>${providerOptions(config.providerId)}</select></label>` +
      button("info", "info", "Informações sobre a chave e o envio",
        ' aria-haspopup="dialog" aria-controls="course-assistance-info"') + '</div>' +
      `<label><span>Modelo</span><select class="study-field-control" data-course-assistance-model${busy || (!provider ? " disabled" : "")}>` +
      modelOptions(config.model, config.providerId) + '</select></label>' +
      '<div class="course-assistance-field-row course-assistance-secret">' +
      `<label><span>Chave de API</span><input aria-label="${keyLabel}" class="study-field-control" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="512" data-course-assistance-key` +
      ` placeholder="${config.apiKey ? "Chave configurada" : "Informe a chave"}"${busy || (!provider ? " disabled" : "")}></label>` +
      button("forget", "trash", inAccount ? "Apagar chave da conta" : "Apagar chave deste dispositivo", busy || (!config.apiKey ? " disabled" : "")) +
      button("save-settings", "ready-state", "Guardar configuração", busy || (!provider ? " disabled" : "")) +
      '</div></div>';
    const title = '<h2 id="course-assistance-title" class="visually-hidden">Assistência por IA</h2>' +
      `<p class="visually-hidden" id="course-assistance-context">${SCOPE_LABELS[active.scope]}: ${escapeHtml(active.targetTitle)}</p>`;
    overlay.classList.toggle("is-expanded", expanded);
    overlay.innerHTML = (active.getHost ? "" : '<div class="course-assistance-backdrop" data-course-assistance-close></div>') +
      '<section class="course-assistance-sheet" role="dialog" ' +
      `aria-modal="${!active.getHost}" aria-labelledby="course-assistance-title" aria-describedby="course-assistance-context">` +
      title + '<header class="course-assistance-connection study-control-bar">' +
      controls +
      (active.getHost ? button("expand", "panel", expanded ? "Dividir a tela" : "Ampliar conversa",
        ` aria-pressed="${expanded}"`) : "") +
      (active.history ? button("clear", clearArmed ? "ready-state" : "trash",
        clearArmed ? "Confirmar exclusão da conversa" : "Apagar conversa",
        busy || (!conversation.length ? " disabled" : "")) : "") +
      (confirming ? button("save", "ready-state", "Confirmar e salvar", " disabled") : "") +
      button("close", "remove-state", "Fechar") + '</header>' +
      '<div class="course-assistance-body study-scroll-region" data-course-assistance-body>' + settings +
      (connectionOpen ? "" : conversationHtml(conversation) + (prepared ? "" : proposalHtml(proposal, pending)) +
        previewHtml(prepared, active, previewMode, pending)) +
      (status ? `<p class="course-assistance-status" data-course-assistance-status tabindex="-1" role="status">${escapeHtml(status)}</p>` : "") +
      (error ? `<p class="course-assistance-error" tabindex="-1" role="alert">${escapeHtml(error)}</p>` : "") +
      '</div><form data-course-assistance-form><label class="course-assistance-message"><span class="visually-hidden">Mensagem</span>' +
      `<textarea class="study-field-control" rows="1" data-course-assistance-message maxlength="${studyModelBudget(config).messageCharacters}" ` +
      `placeholder="${active.appendOnly ? "Que unidades acrescentar?" : targets.length ? "Pergunte sobre a seleção" : prepared ? "Refine a sugestão" : "Pergunte sobre o conteúdo"}"${busy}>` +
      `${escapeHtml(messageDraft)}</textarea></label>` +
      `<button class="open-mini" type="submit" data-course-assistance-send aria-label="${pending ? "Aguarde" : "Enviar"}"${busy}>` +
      renderUiIcon(pending ? "rotate" : "arrow-up", "course-authoring-button-icon") + '</button></form></section>' + notice;
    markStudySuggestions(reading, prepared, revealChange);
    bind();
    previewReady = false;
    const previewRoot = overlay.querySelector(".course-assistance-preview");
    if (previewRoot) {
      const renderedCandidate = prepared;
      void RESOURCE_PACKAGE_REGISTRY.hydrate(previewRoot).then(() => {
        if (!overlay || overlay.querySelector(".course-assistance-preview") !== previewRoot ||
            prepared !== renderedCandidate) return;
        previewReady = previewMode === "proposed";
        const apply = previewRoot.querySelector("[data-course-assistance-apply]");
        if (apply) apply.disabled = pending || !previewReady;
        const save = overlay.querySelector("[data-course-assistance-save]");
        if (save) save.disabled = pending || !previewReady;
      }).catch(() => {
        if (!overlay || overlay.querySelector(".course-assistance-preview") !== previewRoot) return;
        previewReady = false;
        const failure = documentValue.createElement("p");
        failure.setAttribute("role", "alert");
        failure.textContent = "Uma representação não pôde ser apresentada. Descarte esta prévia e refine a proposta.";
        previewRoot.appendChild(failure);
      });
    }
    const nextBody = overlay.querySelector("[data-course-assistance-body]");
    if (nextBody) {
      nextBody.scrollTop = scrollBodyToEnd ? nextBody.scrollHeight : previousScrollTop;
      const revealTarget = revealSelector && overlay.querySelector(revealSelector);
      if (revealTarget?.getBoundingClientRect && nextBody.getBoundingClientRect) {
        const bodyBounds = nextBody.getBoundingClientRect();
        const targetBounds = revealTarget.getBoundingClientRect();
        nextBody.scrollTop += targetBounds.top - bodyBounds.top;
      }
    }
    const focusTarget = focusSelector && overlay.querySelector(focusSelector);
    const avoidKeyboard = active.getHost && focusTarget?.tagName === "TEXTAREA" &&
      windowValue?.matchMedia?.("(pointer:coarse)").matches;
    if (focusTarget && !focusTarget.disabled && !avoidKeyboard) {
      try { focusTarget.focus({ preventScroll: true }); } catch { focusTarget.focus(); }
    }
  }

  async function close({ restoreFocus = true, refresh = true, resume = true } = {}) {
    if (!active) return false;
    const trigger = active.trigger;
    const onClosed = active.onClosed;
    if (active.history && !destroyed && resume) {
      const draft = conversation.at(-1)?.role === "user" ? conversation.at(-1).message
        : overlay.querySelector("[data-course-assistance-message]")?.value || "";
      const key = active.history.key;
      suspended.delete(key);
      if (draft || prepared || proposal) {
        // As propostas só podem ser retomadas na revisão que as originou.
        suspended.set(key, {
          draft, revision: originalScope.configuration?.courseRevision,
          proposal, prepared, previousCandidate, writeTargetIds: active.writeTargetIds,
          appendOnly: active.appendOnly
        });
        if (suspended.size > 4) suspended.delete(suspended.keys().next().value);
      }
    }
    abortPending();
    markStudySuggestions(reading, null);
    reading = null;
    originalScope = null;
    previousCandidate = null;
    overlay?.remove?.();
    documentValue?.removeEventListener?.("keydown", keydown);
    overlay = null;
    active = null;
    conversation = [];
    proposal = null;
    prepared = null;
    messageDraft = "";
    status = "";
    error = "";
    connectionOpen = false;

    if (!destroyed) onClosed?.({ refresh, restoreFocus });
    if (restoreFocus) trigger?.focus?.({ preventScroll: true });
    return true;
  }

  async function sendMessage() {
    if (!active || pending) return false;
    syncForm();
    messageDraft = text(messageDraft);
    if (!messageDraft) {
      error = "Escreva uma mensagem antes de enviar.";
      render({ focusSelector: "[data-course-assistance-message]" });
      return false;
    }
    const config = session.read();
    const missingSelector = !config.providerId
      ? "[data-course-assistance-provider]"
      : !config.model
        ? "[data-course-assistance-model]"
        : !config.apiKey
          ? "[data-course-assistance-key]"
          : "";
    if (missingSelector) {
      connectionOpen = true;
      status = "";
      error = "Escolha o serviço e informe a chave antes de enviar.";
      render({
        focusSelector: missingSelector,
        revealSelector: missingSelector === "[data-course-assistance-provider]"
          ? ".course-assistance-connection-fields" : ".course-assistance-secret"
      });
      return false;
    }
    if (settingsDirty) {
      pending = true;
      const settingsEpoch = requestEpoch;
      const stored = await rememberSettings();
      if (!active || settingsEpoch !== requestEpoch) return false;
      pending = false;
      if (!stored) {
        if (active) render({ scrollBodyToEnd: true });
        return false;
      }
    }
    if (!canSend()) return false;
    connectionOpen = false;
    if (choosingTargets) {
      active.onChooseTargets(null);
      choosingTargets = false;
    }
    const userMessage = messageDraft;
    const priorConversation = conversation;
    conversation = [...conversation, { role: "user", message: userMessage }]
      .slice(-COURSE_ASSISTANCE_LIMITS.maximumConversationTurns * 2);
    messageDraft = "";
    const currentProposal = proposal;
    pending = true;
    status = "Consultando o serviço…";
    error = "";
    const epoch = ++requestEpoch;
    requestController = new AbortController();
    render({
      focusSelector: "[data-course-assistance-status]",
      scrollBodyToEnd: true
    });
    try {
      if (!active.configuration && active.loadConfiguration) {
        const configuration = await active.loadConfiguration(active.scope);
        if (!active || epoch !== requestEpoch) return false;
        if (!canSend()) throw new Error("Verifique a conexão e sincronize o curso antes de enviar.");
        active.configuration = originalScope.configuration = configuration;
      }
      const response = await requestCourseAssistanceDiscussion({
        attempt: active.attempt,
        project: active.project,
        selection: active.selection,
        configuration: active.configuration,
        scope: active.scope,
        writeTargetId: active.writeTargetId,
        writeTargetIds: active.writeTargetIds,
        message: userMessage,
        conversation: conversation.slice(0, -1),
        currentProposal,
        previousCandidate,
        appendOnly: Boolean(active.appendOnly),
        explanationOnly: active.explanationOnly,
        providerConfig: { ...session.read(), sessionId },
        runtimeConfig,
        fetchImpl,
        signal: requestController.signal
      });
      if (!active || epoch !== requestEpoch) return false;
      conversation = [...conversation, { role: "assistant", message: response.message }]
        .slice(-COURSE_ASSISTANCE_LIMITS.maximumConversationTurns * 2);
      clearArmed = false;
      proposal = response.proposal;
      prepared = response.prepared || null;
      if (prepared) previousCandidate = prepared.candidate;
      else if (!proposal) previousCandidate = null;
      previewMode = "proposed";
      status = "";
      if (active.history) {
        try {
          await active.history.write(conversation);
        } catch {
          if (active && epoch === requestEpoch) error = "A conversa ficou disponível só nesta sessão.";
        }
        if (!active || epoch !== requestEpoch) return false;
      }
      const unanswered = active.scope === "study_unit" && active.attempt &&
        !["correct", "wrong"].includes(active.attempt.feedback);
      if (active.getHost && proposal && !prepared && !unanswered) {
        pending = false;
        return await acceptProposal();
      }
      return true;
    } catch (caught) {
      if (!active || epoch !== requestEpoch) return false;
      error = publicErrorMessage(caught, "Não foi possível concluir a conversa.");
      conversation = priorConversation;
      messageDraft = userMessage;
      status = "";
      return false;
    } finally {
      if (active && epoch === requestEpoch) {
        pending = false;
        requestController = null;
        render({
          focusSelector: "[data-course-assistance-message]",
          scrollBodyToEnd: Boolean(error),
          revealSelector: error ? "" : ".course-assistance-conversation li:last-child"
        });
      }
    }
  }

  async function acceptProposal() {
    if (!active || !proposal || pending) return false;
    syncForm();
    if (!canSend()) return false;
    const acceptedProposal = proposal;
    pending = true;
    status = "Preparando e validando a prévia…";
    error = "";
    const epoch = ++requestEpoch;
    requestController = new AbortController();
    render({ focusSelector: "[data-course-assistance-status]", scrollBodyToEnd: true });
    try {
      const candidate = await prepareCourseAssistanceProposal({
        project: active.project,
        selection: active.selection,
        configuration: active.configuration,
        confirmedProposal: acceptedProposal,
        explanationOnly: active.explanationOnly,
        conversation,
        writeTargetIds: active.writeTargetIds,
        previousCandidate,
        appendOnly: Boolean(active.appendOnly),
        providerConfig: { ...session.read(), sessionId },
        runtimeConfig,
        fetchImpl,
        signal: requestController.signal
      });
      if (!active || epoch !== requestEpoch) return false;
      prepared = candidate;
      previousCandidate = candidate.candidate;
      previewMode = "proposed";
      status = "";
      return true;
    } catch (caught) {
      if (!active || epoch !== requestEpoch) return false;
      error = publicErrorMessage(
        caught,
        "Não foi possível preparar a prévia."
      );
      status = "O conteúdo original foi preservado.";
      return false;
    } finally {
      if (active && epoch === requestEpoch) {
        pending = false;
        requestController = null;
        render({ focusSelector: prepared ? "[data-course-assistance-preview=proposed]" : "[data-course-assistance-message]",
          revealSelector: prepared ? ".course-assistance-preview" : "", scrollBodyToEnd: !prepared });
      }
    }
  }

  async function applyPreview(save = false) {
    if (!active || !prepared || !previewReady || pending) return false;
    pending = true;
    const epoch = ++requestEpoch;
    const candidate = prepared;
    render();
    try {
      const gaps = assistanceRepresentationErrors({ ...active, candidate: candidate.candidate, scope: candidate.scope });
      if (gaps.length) throw new Error(gaps[0]);
      await Promise.resolve(active.onApplyDraft(candidate, { save }));
      if (!active || epoch !== requestEpoch) return false;
      return close({ resume: false, restoreFocus: !active.explanationOnly });
    } catch (caught) {
      if (!active || epoch !== requestEpoch) return false;
      error = publicErrorMessage(caught, "Não foi possível aplicar a prévia ao rascunho.");
      status = "A prévia foi preservada para conferência.";
      return false;
    } finally {
      if (active && epoch === requestEpoch) {
        pending = false;
        render({ focusSelector: "[data-course-assistance-apply]" });
      }
    }
  }

  function canSend() {
    if (windowValue?.navigator?.onLine === false || active.canSend?.() === false) {
      error = "Verifique a conexão e sincronize o curso antes de enviar.";
      render({ scrollBodyToEnd: true });
      return false;
    }
    return true;
  }

  function changeProvider(event) {
    messageDraft = overlay.querySelector("[data-course-assistance-message]").value;
    const providerId = event.target.value;
    if (session.select) session.select(providerId);
    else session.update({ providerId, model: Object.keys(PROVIDERS[providerId]?.models || {})[0] || "", apiKey: "" });
    settingsDirty = true;
    error = "";
    render({ focusSelector: "[data-course-assistance-provider]", revealSelector: ".course-assistance-connection-fields" });
  }

  function attach() {
    const host = active?.getHost?.();
    if (!host || !overlay) return;
    if (overlay.parentElement !== host) host.appendChild(overlay);
    reading = host.querySelector(active.explanationOnly ? ".study-explanation-body" : ".card-sheet-content");
    markStudySuggestions(reading, prepared, revealChange);
  }

  async function switchScope() {
    if (!active?.loadAppend || pending || proposal) return;
    syncForm();
    if (!canSend()) return;
    const epoch = ++requestEpoch;
    pending = true;
    error = "";
    render();
    try {
      const scope = active.appendOnly ? originalScope : await active.loadAppend();
      if (!active || epoch !== requestEpoch) return;
      Object.assign(active, scope);
      choosingTargets = false;
      active.onChooseTargets?.(null);
      status = "";
    } catch (caught) {
      if (active && epoch === requestEpoch) error = publicErrorMessage(caught, "Não foi possível abrir a microssequência.");
    } finally {
      if (active && epoch === requestEpoch) {
        pending = false;
        render({ focusSelector: "[data-course-assistance-message]", scrollBodyToEnd: true });
      }
    }
  }

  function keydown(event) {
    if (event.defaultPrevented || overlay?.querySelector("dialog[open]")) return;
    if (event.key === "Escape") {
      event.preventDefault?.();
      void close();
      return;
    }
    if (active?.getHost || event.key !== "Tab") return;
    const elements = focusable(overlay?.querySelector(".course-assistance-sheet"));
    if (!elements.length) return;
    const first = elements[0];
    const last = elements.at(-1);
    if (event.shiftKey && documentValue.activeElement === first) {
      event.preventDefault?.(); last.focus?.();
    } else if (!event.shiftKey && documentValue.activeElement === last) {
      event.preventDefault?.(); first.focus?.();
    }
  }

  function bind() {
    overlay.querySelectorAll?.("[data-course-assistance-close]").forEach((node) =>
      node.addEventListener("click", () => void close()));
    overlay.querySelector("[data-course-assistance-message]")?.addEventListener("input", () => {
      if (!clearArmed) return;
      clearArmed = false;
      status = "";
      syncForm();
      render({ focusSelector: "[data-course-assistance-message]" });
    });
    overlay.querySelector("[data-course-assistance-form]")?.addEventListener("submit", (event) => {
      event.preventDefault?.(); void sendMessage();
    });
    overlay.querySelector("[data-course-assistance-accept]")
      ?.addEventListener("click", () => void acceptProposal());
    overlay.querySelector("[data-course-assistance-apply]")
      ?.addEventListener("click", () => void applyPreview());
    overlay.querySelectorAll("[data-course-assistance-preview]").forEach((button) =>
      button.addEventListener("click", () => {
        syncForm();
        previewMode = button.dataset.courseAssistancePreview;
        render({ focusSelector: `[data-course-assistance-preview='${previewMode}']` });
      }));
    overlay.querySelector("[data-course-assistance-discard-preview]")?.addEventListener("click", () => {
      if (pending) return;
      syncForm();
      if (prepared?.rewrites || active?.getHost) proposal = null;
      prepared = null;
      previousCandidate = null;
      error = "";
      status = "Prévia descartada. O conteúdo original foi preservado.";
      render({ focusSelector: "[data-course-assistance-message]" });
    });
    overlay.querySelector("[data-course-assistance-provider]")
      ?.addEventListener("change", changeProvider);
    const click = (name, handler) => overlay.querySelector(`[data-course-assistance-${name}]`)
      ?.addEventListener("click", handler);
    click("discard-plan", () => {
      if (pending) return;
      syncForm();
      proposal = null;
      previousCandidate = null;
      error = "";
      status = "Proposta descartada.";
      render({ focusSelector: "[data-course-assistance-message]", scrollBodyToEnd: true });
    });
    click("connection-toggle", toggleSettings);
    const info = overlay.querySelector("#course-assistance-info");
    click("info", () => info.showModal());
    click("close-info", () => info.close());
    click("save-settings", () => {
      syncForm();
      if (!session.read().apiKey) {
        error = "Informe a chave antes de guardar.";
        render({ focusSelector: "[data-course-assistance-key]", scrollBodyToEnd: true });
      } else toggleSettings();
    });
    click("forget", async () => {
      syncForm();
      try {
        if (session.forget) await session.forget();
        else session.update({ ...session.read(), apiKey: "" });
        settingsDirty = false;
        error = "";
      } catch { error = "Não foi possível apagar a chave. Tente novamente."; }
      render({ focusSelector: "[data-course-assistance-key]" });
    });
    click("save", () => void applyPreview(true));
    click("expand", () => {
      syncForm();
      expanded = !expanded;
      render({ focusSelector: "[data-course-assistance-expand]" });
    });
    click("clear", async () => {
      if (!active?.history || pending) return;
      syncForm();
      if (!clearArmed) {
        clearArmed = true;
        status = "Toque em confirmar para apagar a conversa desta tela neste dispositivo.";
        render({ focusSelector: "[data-course-assistance-clear]", scrollBodyToEnd: true });
        return;
      }
      const epoch = ++requestEpoch;
      pending = true;
      error = "";
      status = "";
      render();
      try {
        await active.history.write([]);
        if (!active || epoch !== requestEpoch) return;
        suspended.delete(active.history.key);
        proposal = null;
        prepared = null;
        previousCandidate = null;
        conversation = [];
        sessionId = globalThis.crypto.randomUUID();
        clearArmed = false;
        error = "";
        status = "";
      } catch {
        if (active && epoch === requestEpoch) error = "Não foi possível apagar a cópia local da conversa.";
      } finally {
        if (active && epoch === requestEpoch) {
          pending = false;
          render({
            focusSelector: error ? "[data-course-assistance-clear]" : "[data-course-assistance-message]"
          });
        }
      }
    });
    click("targets", () => {
      if (pending || proposal) return;
      syncForm();
      choosingTargets = !choosingTargets;
      active.writeTargetIds = ["study_unit"];
      active.onChooseTargets(choosingTargets ? active.writeTargetIds : null);
      render({ focusSelector: "[data-course-assistance-targets]" });
    });
    click("append", () => void switchScope());
    overlay.querySelector("[data-course-assistance-message]")?.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing && !event.shiftKey &&
          (event.ctrlKey || event.metaKey || windowValue?.matchMedia?.("(pointer:fine)").matches)) {
        event.preventDefault();
        void sendMessage();
      }
    });
  }

  const handleOnline = () => {
    if (!active || pending) return;
    syncForm();
    error = "";
    status = "Conexão restabelecida. A conversa foi preservada.";
    render();
  };
  windowValue?.addEventListener?.("online", handleOnline);

  return Object.freeze({
    get opened() { return Boolean(active); },
    get docked() { return Boolean(active?.getHost); },
    get explanationOnly() { return Boolean(active?.explanationOnly); },
    get pending() { return pending; },
    attach,
    setTargets(ids) {
      if (!choosingTargets || !active || pending || proposal) return false;
      syncForm();
      active.writeTargetIds = [...ids];
      render();
      return true;
    },
    open({
      trigger = null,
      project,
      selection,
      configuration,
      scope,
      targetTitle,
      getHost, onChooseTargets, loadAppend, canSend, loadConfiguration,
      attempt = null, history = null, turns = [], explanationOnly = false, originalExplanation = null,
      writeTargetId = "",
      writeTargetIds = [],
      onApplyDraft,
      onClosed = null
    } = {}) {
      if (destroyed) throw new Error("A assistência contextual foi encerrada.");
      if (active || !project || !selection || !SCOPE_LABELS[scope] ||
          typeof onApplyDraft !== "function") return false;
      active = {
        trigger, project: structuredClone(project), selection: structuredClone(selection),
        configuration: structuredClone(configuration),
        scope, targetTitle: text(targetTitle) || SCOPE_LABELS[scope], writeTargetId,
        writeTargetIds: (() => {
          const normalized = [...new Set((Array.isArray(writeTargetIds) ? writeTargetIds : [])
            .map(text).filter(Boolean))];
          return normalized.length ? normalized : scope === "study_unit" ? ["study_unit"] : [];
        })(),
        onApplyDraft, onClosed, getHost, onChooseTargets, loadAppend, canSend, loadConfiguration,
        attempt: structuredClone(attempt), history, explanationOnly, originalExplanation
      };
      originalScope = { scope, configuration, targetTitle, writeTargetIds: active.writeTargetIds, appendOnly: false };
      sessionId = globalThis.crypto.randomUUID();
      expanded = false;
      choosingTargets = false;
      overlay = documentValue.createElement("div");
      overlay.className = "course-assistance-overlay";
      overlay.setAttribute("data-course-assistance", "");
      if (getHost) {
        overlay.classList.add("is-docked");
        attach();
      } else documentValue.body.appendChild(overlay);
      documentValue.addEventListener?.("keydown", keydown);
      const saved = history && suspended.get(history.key);
      if (history) suspended.delete(history.key);
      const current = saved && configuration && !saved.appendOnly && saved.revision === configuration.courseRevision;
      conversation = turns.slice(-COURSE_ASSISTANCE_LIMITS.maximumConversationTurns * 2);
      clearArmed = false;
      proposal = current ? saved.proposal : null;
      prepared = current ? saved.prepared : null;
      previousCandidate = current ? saved.previousCandidate : null;
      if (current) active.writeTargetIds = saved.writeTargetIds;
      previewMode = "proposed";
      messageDraft = saved?.draft || "";
      status = "";
      error = "";
      const config = session.read();
      const missingSelector = !config.providerId
        ? "[data-course-assistance-provider]"
        : !config.model
          ? "[data-course-assistance-model]"
          : !config.apiKey
            ? "[data-course-assistance-key]"
            : "";
      connectionOpen = Boolean(missingSelector);
      render({
        focusSelector: missingSelector || "[data-course-assistance-message]",
        revealSelector: missingSelector ? ".course-assistance-connection-fields" : ".course-assistance-conversation li:last-child"
      });
      return true;
    },
    handleBack() {
      if (!active) return false;
      const dialog = overlay.querySelector("dialog[open]");
      if (dialog) { dialog.close(); return true; }
      void close();
      return true;
    },
    close,
    sessionSnapshot() {
      const config = session.snapshot();
      return Object.freeze({
        ...config,
        opened: Boolean(active),
        pending,
        conversationTurnCount: conversation.length,
        hasProposal: Boolean(proposal),
        hasPreview: Boolean(prepared)
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      windowValue?.removeEventListener?.("online", handleOnline);
      documentValue?.removeEventListener?.("keydown", keydown);
      suspended.clear();
      if (ownsSession) session.destroy?.();
      void close({ restoreFocus: false });
    }
  });
}

export { MODEL_PRESETS as COURSE_ASSISTANCE_MODEL_PRESETS };
