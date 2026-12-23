import { RESOURCE_PACKAGE_REGISTRY } from "../resources/packages/index.js";
import { escapePackageHtml as escape } from "../resources/sdk/html.js";
import { CONTEXTUAL_STUDY_TOOLS } from "../resources/studySupport.js";
import { renderUiIcon } from "../ui/renderUiIcons.js";
import { captureRenderState, restoreRenderState } from "../ui/renderState.js";

/** Recursos acionáveis da unidade: os escolhidos na autoria mais os de apoio contextual. */
export function resolveStudyTools(studyUnit, registry = RESOURCE_PACKAGE_REGISTRY, contextual = false) {
  const authored = registry.listStudyTools(studyUnit);
  if (!contextual) return authored;
  const present = new Set(authored.map(({ instance }) => `${instance.package}@${instance.version}`));
  return [...authored, ...CONTEXTUAL_STUDY_TOOLS.filter((tool) =>
    registry.get(tool.package, tool.version)?.manifest.tool &&
    !present.has(`${tool.package}@${tool.version}`)).map((tool) => ({
    instance: { id: tool.id, package: tool.package, version: tool.version, data: structuredClone(tool.data) },
    ...structuredClone(registry.get(tool.package, tool.version).manifest.tool)
  }))];
}

export function renderStudyToolActions(studyUnit, registry = RESOURCE_PACKAGE_REGISTRY, { disabled = false, compact = false, contextual = false } = {}) {
  const tools = resolveStudyTools(studyUnit, registry, contextual);
  if (!tools.length) return "";
  const button = ({ instance, label, icon }) =>
    `<button class="icon-ghost study-tool-button" type="button" data-study-tool-id="${escape(instance.id)}"` +
    ` aria-label="${escape(label)}" title="${escape(label)}" aria-haspopup="dialog" aria-expanded="false"${disabled ? ' disabled aria-disabled="true"' : ""}>` +
    renderUiIcon(icon, "home-tab-icon") + "</button>";
  if (compact && tools.length > 1) return '<div class="study-tool-actions" role="group" aria-label="Ferramentas da unidade">' +
    '<button class="icon-ghost study-tool-button" type="button" data-study-tool-id=""' +
    ' aria-label="Ferramentas da unidade" title="Ferramentas da unidade" aria-haspopup="dialog" aria-expanded="false"' +
    (disabled ? ' disabled aria-disabled="true">' : ">") +
    renderUiIcon("panel", "home-tab-icon") + "</button></div>";
  return '<div class="study-tool-actions" role="group" aria-label="Ferramentas da unidade">' +
    tools.slice(0, 2).map(button).join("") + (tools.length > 2
      ? '<button class="icon-ghost study-tool-button" type="button" data-study-tool-id=""' +
        ' aria-label="Mais ferramentas" title="Mais ferramentas" aria-haspopup="dialog" aria-expanded="false"' +
        (disabled ? ' disabled aria-disabled="true">' : ">") +
        renderUiIcon("more", "home-tab-icon") + "</button>" : "") + "</div>";
}

export function openStudyResourceUrl(value, documentValue = globalThis.document) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new TypeError("O recurso precisa de um endereço web válido, sem credenciais.");
  }
  const anchor = documentValue.createElement("a");
  anchor.href = url.href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.click();
}

/** A ferramenta mantém sua interação no pacote; este anfitrião cuida do retorno ao card. */
let studyToolBodySequence = 0;

export function createStudyTools({ root, getStudyUnit, getContextKey, getHost,
  canOpen = () => true, onOpen = () => {}, registry = RESOURCE_PACKAGE_REGISTRY,
  contextual = false, docked = false,
  getOverlayHost = () => root.querySelector(".app-shell"),
  getBackground = () => root.querySelector(".app-shell > .screen"),
  getReturnControl = (toolId) => [...root.querySelectorAll("[data-study-tool-id]")]
    .find((node) => node.dataset.studyToolId === toolId) }) {
  let overlay = null;
  let cleanup = null;
  let interactionAbort = null;
  let contextKey = "";
  let unitKey = "";
  let returnState = null;
  let returnId = null;
  let epoch = 0;
  let activeToolId = "";
  let dockObserver = null;
  let headerLabel = "";
  let headerCompact = false;
  let calculatorMode = false;
  let bodyId = "";

  const isCalculator = (tool) => tool?.instance?.package === "aralearn.resource.calculator";
  function findTool(toolId) {
    if (!toolId) return null;
    return resolveStudyTools(getStudyUnit(), registry, contextual)
      .find(({ instance }) => instance.id === toolId) || null;
  }

  function syncTriggers() {
    root.querySelectorAll("[data-study-tool-id]").forEach((button) => {
      const id = button.dataset.studyToolId;
      const expanded = Boolean(overlay) && (activeToolId === ""
        ? id === ""
        : id === "" ? returnId === "" : activeToolId === id);
      button.setAttribute("aria-expanded", String(expanded));
    });
  }

  /**
   * O apoio encaixado participa do layout da leitura. Ferramentas genéricas ficam com
   * até metade da área. A calculadora reserva seis fileiras de controles e uma faixa
   * de leitura rolável independente, mesmo em quadros curtos.
   */
  function fitDock() {
    const panel = overlay?.querySelector(".study-tools-panel");
    const host = overlay?.parentElement;
    if (!panel || !host) return;
    const available = host.clientHeight;
    if (!available) return;
    if (docked && calculatorMode) {
      // Altura fixa escolhida pelo quadro: os três modos (numérico, científico e
      // ajuda) compartilham a mesma caixa e o limite se adapta à tela curta.
      const minimumReading = Math.min(120, Math.max(68, Math.round(available * 0.19)));
      const maxAllowed = Math.min(available, Math.max(120, available - minimumReading - 10));
      panel.style.height = "";
      panel.style.maxHeight = `${maxAllowed}px`;
      return;
    }
    panel.style.maxHeight = "";
    const value = `${Math.max(0, Math.round(available / 2))}px`;
    if (panel.style.height !== value) panel.style.height = value;
  }

  function watchDock() {
    dockObserver?.disconnect();
    dockObserver = null;
    if (!docked || !overlay) return;
    fitDock();
    const host = overlay.parentElement;
    if (host && typeof globalThis.ResizeObserver === "function") {
      dockObserver = new globalThis.ResizeObserver(() => fitDock());
      dockObserver.observe(host);
    }
  }

  function disposeInteraction() {
    interactionAbort?.abort();
    interactionAbort = null;
    if (typeof cleanup === "function") cleanup();
    cleanup = null;
  }

  function inertScreen(inert) {
    const screen = getBackground();
    if (!screen) return;
    screen.inert = inert;
    if (inert) screen.setAttribute("aria-hidden", "true");
    else screen.removeAttribute("aria-hidden");
  }

  function headerHtml(label, compact) {
    const title = `<h2 id="study-tool-title"${compact ? ' class="visually-hidden"' : ""}>${escape(label)}</h2>`;
    if (compact) return title;
    const closeButton = `<button type="button" class="icon-ghost" data-close-study-tool` +
      ' aria-label="Fechar ferramenta" title="Fechar ferramenta">' + renderUiIcon("remove-state", "home-tab-icon") + "</button>";
    return title + closeButton;
  }

  function bindHeader() {
    if (!overlay) return;
    overlay.querySelector("[data-close-study-tool]")?.addEventListener("click", () => close());
  }

  function setToolHeader(label, compact) {
    if (!overlay) return;
    const header = overlay.querySelector("[data-study-tool-header]");
    if (!header) return;
    if (headerLabel === label && headerCompact === compact) return;
    headerLabel = label;
    headerCompact = compact;
    header.className = `editor-head${compact ? " is-calculator-bar" : ""}`;
    header.innerHTML = headerHtml(label, compact);
    bindHeader();
  }

  function close({ restore = true } = {}) {
    if (!overlay) return false;
    ++epoch;
    disposeInteraction();
    dockObserver?.disconnect();
    dockObserver = null;
    calculatorMode = false;
    headerLabel = "";
    headerCompact = false;
    overlay.remove();
    overlay = null;
    syncTriggers();
    root.ownerDocument.removeEventListener("keydown", handleKeyDown, true);
    inertScreen(false);
    if (restore) {
      // O apoio encaixado participa do layout e não captura a rolagem: preserva a posição
      // atual do estudante em vez de restaurar o estado capturado na abertura.
      if (!docked) restoreRenderState(root, returnState, { restoreFocus: false, restorePageScroll: true });
      const button = getReturnControl(returnId, contextKey);
      button?.focus({ preventScroll: true });
    }
    return true;
  }

  function showError(message) {
    const error = overlay?.querySelector("[data-study-tool-error]");
    if (!error) return;
    error.textContent = message;
    error.hidden = !message;
  }

  function handleKeyDown(event) {
    if (!overlay) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
    // Encaixado não prende o foco: o estudante alterna por teclado entre apoio e material.
    if (docked || event.key !== "Tab") return;
    const focusable = [...overlay.querySelectorAll("button, a[href], input, select, textarea, [tabindex='0']")]
      .filter((node) => !node.disabled && !node.closest("[hidden]") && node.getClientRects().length);
    const index = focusable.indexOf(root.ownerDocument.activeElement);
    if (!focusable.length) return;
    if (event.shiftKey && index <= 0) { event.preventDefault(); focusable.at(-1).focus(); }
    else if (!event.shiftKey && (index < 0 || index === focusable.length - 1)) {
      event.preventDefault(); focusable[0].focus();
    }
  }

  async function showTool(toolId) {
    if (!overlay) return;
    const ownEpoch = ++epoch;
    disposeInteraction();
    activeToolId = toolId;
    const tools = resolveStudyTools(getStudyUnit(), registry, contextual);
    const tool = tools.find(({ instance }) => instance.id === toolId);
    const body = overlay.querySelector(".study-tool-body");
    const panel = overlay.querySelector(".study-tools-panel");
    if (!body || !panel) return;
    if (!toolId) {
      calculatorMode = false;
      panel.classList.remove("is-calculator-panel");
      setToolHeader("Ferramentas", false);
      body.hidden = false;
      body.innerHTML = '<ul class="study-tool-menu">' + tools.map(({ instance, label, icon }) =>
        `<li><button type="button" data-open-study-tool="${escape(instance.id)}">` +
        renderUiIcon(icon, "home-tab-icon") + `<span>${escape(label)}</span>` +
        (instance.data?.title ? `<small>${escape(instance.data.title)}</small>` : "") + "</button></li>")
        .join("") + "</ul>";
      body.querySelectorAll("[data-open-study-tool]").forEach((button) =>
        button.addEventListener("click", () => void showTool(button.dataset.openStudyTool)));
      if (docked) fitDock();
      syncTriggers();
      return;
    }
    if (!tool) { close(); return; }
    const compactCalculator = docked && isCalculator(tool);
    calculatorMode = compactCalculator;
    panel.classList.toggle("is-calculator-panel", compactCalculator);
    syncTriggers();
    setToolHeader(tool.label, compactCalculator);
    body.hidden = false;
    body.innerHTML = '<p role="status">Preparando ferramenta…</p>';
    if (docked) fitDock();
    try {
      interactionAbort = new AbortController();
      const host = await getHost(tool.instance, { signal: interactionAbort.signal });
      if (epoch !== ownEpoch || !overlay) return;
      body.innerHTML = registry.renderInstance(tool.instance, "content", {
        studyUnit: getStudyUnit(), canRevealAnswers: host.canRevealAnswers === true,
        toolOpened: true, ...(compactCalculator ? { toolDocked: true } : {})
      }) + '<p class="study-tool-error" data-study-tool-error role="alert" hidden></p>';
      cleanup = registry.bindToolInteraction(tool.instance, body, {
        ...host, onError: showError
      });
      if (docked) fitDock();
      if (compactCalculator) body.querySelector("[data-calculator-input]")?.focus({ preventScroll: true });
    } catch (error) {
      if (epoch !== ownEpoch || !overlay) return;
      body.innerHTML = '<p class="study-tool-error" data-study-tool-error role="alert"></p>' +
        '<button class="course-authoring-icon-action" type="button" data-retry-study-tool aria-label="Tentar novamente" title="Tentar novamente">' +
        renderUiIcon("rotate", "course-authoring-button-icon") + '</button>';
      showError(error?.message || "Não foi possível abrir esta ferramenta.");
      body.querySelector("[data-retry-study-tool]").addEventListener("click", () => void showTool(toolId));
      if (docked) fitDock();
    }
  }

  function open(button) {
    if (!canOpen() || !getStudyUnit(button)) return false;
    const openerId = button.dataset.studyToolId;
    const sameTrigger = Boolean(overlay && activeToolId) &&
      (openerId === activeToolId || (calculatorMode && openerId === returnId));
    if (docked && sameTrigger) {
      if (calculatorMode) { close(); return true; }
      overlay.querySelector("[data-calculator-input]")?.focus({ preventScroll: true });
      return true;
    }
    onOpen();
    close({ restore: false });
    returnState = captureRenderState(root);
    returnId = openerId;
    contextKey = getContextKey();
    unitKey = JSON.stringify(getStudyUnit());
    const initialTool = findTool(returnId);
    const initialCalculator = docked && isCalculator(initialTool);
    calculatorMode = initialCalculator;
    headerLabel = "";
    headerCompact = false;
    bodyId = `study-tool-body-${++studyToolBodySequence}`;
    overlay = root.ownerDocument.createElement("section");
    // Encaixado entra no fluxo do anfitrião; modal é uma camada sobre a tela.
    overlay.className = docked
      ? "study-tools-overlay is-docked"
      : "editor-overlay study-tools-overlay";
    overlay.innerHTML = '<article class="editor-sheet study-tools-panel" role="dialog" tabindex="-1"' +
      (docked ? "" : ' aria-modal="true"') +
      ' aria-labelledby="study-tool-title"><header class="editor-head" data-study-tool-header></header>' +
      `<div class="editor-body study-tool-body" id="${escape(bodyId)}"></div></article>`;
    getOverlayHost().append(overlay);
    overlay.querySelector(".study-tools-panel")?.classList.toggle("is-calculator-panel", initialCalculator);
    setToolHeader(initialTool?.label || (returnId ? "Ferramenta" : "Ferramentas"), initialCalculator);
    // Encaixado divide o espaço com a leitura; modal isola a tela.
    if (docked) watchDock();
    else inertScreen(true);
    if (!docked) overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
    root.ownerDocument.addEventListener("keydown", handleKeyDown, true);
    (overlay.querySelector("[data-close-study-tool]") || overlay.querySelector(".study-tools-panel"))?.focus?.({ preventScroll: true });
    void showTool(returnId);
    syncTriggers();
    return true;
  }

  return Object.freeze({
    isOpen: () => Boolean(overlay),
    close,
    beforeRender() { overlay?.remove(); },
    afterRender() {
      root.querySelectorAll("[data-study-tool-id]").forEach((button) =>
        button.addEventListener("click", () => open(button)));
      if (!overlay) return;
      if (!canOpen() || contextKey !== getContextKey() || unitKey !== JSON.stringify(getStudyUnit())) {
        close({ restore: false }); return;
      }
      getOverlayHost()?.append(overlay);
      syncTriggers();
      if (docked) watchDock();
      else inertScreen(true);
    },
    refresh() { if (overlay) void showTool(activeToolId); },
    destroy() { close({ restore: false }); }
  });
}
