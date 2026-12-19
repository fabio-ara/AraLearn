import {
  AUTHORING_PROCESS_PARAMETER_DEFINITIONS,
  AUTHORING_PROCESS_PREFERENCES_CONTRACT,
  defaultAuthoringProcessPreferences,
  normalizeAuthoringProcessPreferences,
  normalizeAuthoringProcessPreferencesRead,
  normalizeAuthoringProcessPreferencesChange
} from "../domain/authoringProcessPreferences.js";
import { createUuid } from "../domain/identifiers.js";
import { renderUiIcon } from "./renderUiIcons.js";
import { publicErrorMessage } from "./publicErrorMessage.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/gu, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const reviewLabels = { curricular_map: "Mapa curricular", explanation: "Explicação", study_unit: "Unidade de estudo" };

const pause = AUTHORING_PROCESS_PARAMETER_DEFINITIONS.find(({ id }) => id === "authoring_pause_frequency");
const defaults = defaultAuthoringProcessPreferences();
const parameterDefinition = id => AUTHORING_PROCESS_PARAMETER_DEFINITIONS.find(item => item.id === id);
const pauseValue = preferences => preferences.parameters.find(({ parameterId }) => parameterId === pause.id).value ?? "";

function previousChoices(preferences) {
  const choices = [];
  if (preferences.focus !== defaults.focus) choices.push(["focus", "Foco", "Conteúdo"]);
  if (preferences.cadence !== defaults.cadence) choices.push(["cadence", "Produção",
    preferences.cadence === "batch" ? "Lote" : "Microssequência"]);
  if (!equal(preferences.reviewPoints, defaults.reviewPoints)) {
    choices.push(["reviewPoints", "Pontos de revisão", preferences.reviewPoints.map(key => reviewLabels[key]).join(", ") || "Nenhum"]);
  }
  for (const { parameterId, mode, value } of preferences.parameters) {
    if (mode !== "fixed" || parameterId === pause.id) continue;
    const definition = parameterDefinition(parameterId);
    choices.push([parameterId, definition.label, definition.optionLabels?.[value] ?? String(value)]);
  }
  return choices;
}

export function mountAuthoringProcessPreferencesSettings(root, { client, createRequestId = createUuid } = {}) {
  let destroyed = false;
  let read = null;
  let incoming = null;
  let pending = null;
  let saving = false;
  let loading = false;
  let editVersion = 0;
  let readGeneration = 0;
  root.innerHTML = `<form class="authoring-process-settings" data-process-form>
    <p class="authoring-process-origin visually-hidden" data-process-origin>Preferências da sua conta</p>
    <p class="authoring-process-scope">Suas preferências para novos trabalhos.</p>
    <details class="authoring-process-help"><summary>Alcance das preferências</summary>
      <p>Escolhas específicas do curso têm prioridade.</p>
      <p>Cursos existentes não são alterados.</p>
    </details>
    <fieldset class="authoring-process-fields" data-process-fields disabled>
      <legend class="visually-hidden">Processo pessoal de autoria</legend>
      <div class="authoring-process-field">
        <label for="authoring-process-pause">Quando o assistente deve parar para ouvir você?</label>
        <select id="authoring-process-pause" data-process-pause>
          <option value="">Deixar o assistente decidir</option>
          ${Object.entries(pause.optionLabels).map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}
        </select>
        <p>As confirmações obrigatórias continuam valendo.</p>
      </div>
      <details data-process-previous hidden>
        <summary>Escolhas anteriores</summary>
        <div class="authoring-process-review" data-process-choices></div>
      </details>
    </fieldset>
    <section class="authoring-process-conflict" data-process-conflict hidden aria-label="Preferências salvas em outro acesso">
      <p>Preferências alteradas em outro acesso. Escolha qual manter.</p>
      <details><summary>Comparar com o que está salvo</summary><dl data-process-remote-values></dl></details>
      <button class="icon-ghost" type="button" data-process-keep-draft aria-label="Continuar com meu rascunho" title="Continuar com meu rascunho">${renderUiIcon("edit", "account-settings-action-icon")}</button>
      <button class="icon-ghost" type="button" data-process-use-saved aria-label="Usar preferências salvas" title="Usar preferências salvas">${renderUiIcon("rotate", "account-settings-action-icon")}</button>
    </section>
    <div class="authoring-process-actions" role="group" aria-label="Ações das preferências de autoria">
      <button class="icon-ghost is-primary" type="submit" data-process-save disabled title="Salvar preferências de autoria" aria-label="Salvar preferências de autoria">${renderUiIcon("save", "account-settings-action-icon")}</button>
      <button class="icon-ghost" type="button" data-process-reload title="Recarregar preferências salvas, mantendo alterações não salvas" aria-label="Recarregar preferências salvas, mantendo alterações não salvas">${renderUiIcon("rotate", "account-settings-action-icon")}</button>
      <p data-process-status role="status" aria-live="polite"></p>
    </div>

  </form>`;
  const form = root.querySelector("[data-process-form]");
  const fields = root.querySelector("[data-process-fields]");
  const saveButton = root.querySelector("[data-process-save]");
  const reloadButton = root.querySelector("[data-process-reload]");
  const status = root.querySelector("[data-process-status]");
  const conflict = root.querySelector("[data-process-conflict]");
  const origin = root.querySelector("[data-process-origin]");
  const control = selector => root.querySelector(selector);
  const rhythm = control("[data-process-pause]");
  const removals = new Set();
  const readDraft = () => {
    const next = structuredClone(read.preferences);
    for (const key of ["focus", "cadence", "reviewPoints"]) {
      if (removals.has(key)) next[key] = defaults[key];
    }
    for (const item of next.parameters) {
      const value = item.parameterId === pause.id ? rhythm.value : removals.has(item.parameterId) ? "" : undefined;
      if (value !== undefined) Object.assign(item, { mode: value ? "fixed" : "automatic", value: value || null });
    }
    return normalizeAuthoringProcessPreferences(next);
  };
  const dirty = () => { try { return Boolean(read && !equal(readDraft(), read.preferences)); } catch { return true; } };
  const applyPreferences = (preferences, keepDraft = false) => {
    if (!keepDraft) {
      rhythm.value = pauseValue(preferences);
      removals.clear();
    }
    const choices = previousChoices(preferences);
    control("[data-process-previous]").hidden = !choices.length;
    control("[data-process-choices]").innerHTML = choices.map(([id, label, value]) =>
      `<label><input type="checkbox" data-process-reset="${escapeHtml(id)}" ${removals.has(id) ? "checked" : ""}>
       <span>Voltar ao padrão de ${escapeHtml(label)} (hoje, ${escapeHtml(value)})</span></label>`).join("");
  };
  const acceptWrite = next => {
    read = next;
    pending = null;
    // Um novo ajuste feito durante o envio não faz parte do recibo anterior.
    const remaining = new Set(previousChoices(next.preferences).map(([id]) => id));
    for (const id of removals) if (!remaining.has(id)) removals.delete(id);
    applyPreferences(next.preferences, true);
  };
  const updateState = () => {
    if (destroyed) return;
    fields.disabled = !read;
    for (const reset of root.querySelectorAll("[data-process-reset]")) reset.disabled = saving || Boolean(pending);
    let valid = true;
    try { readDraft(); } catch { valid = false; }
    saveButton.disabled = saving || loading || Boolean(incoming) || !read || (!pending && (!valid || !dirty()));
    reloadButton.disabled = saving || loading || Boolean(pending);
    saveButton.title = saveButton.ariaLabel = pending ? "Confirmar gravação pendente" : "Salvar preferências de autoria";
    form.setAttribute("aria-busy", String(saving || loading));
    origin.textContent = read ? read.revision === 0 ? "Origem: padrão inicial do aplicativo · alcance pessoal" : "Origem: preferências salvas na sua conta" : "Preferências da sua conta";
    conflict.hidden = !incoming;
  };
  const showIncoming = next => {
    incoming = next;
    const p = next.preferences;
    const entries = [["Foco", p.focus === "content" ? "Conteúdo" : "Ciclo completo"],
      ["Cadência", { microsequence: "Microssequência", part: "Parte", batch: "Lote" }[p.cadence]],
      ["Pontos de revisão", p.reviewPoints.map(key => reviewLabels[key]).join(", ") || "Nenhum"],
      ...p.parameters.map(parameter => {
        const definition = AUTHORING_PROCESS_PARAMETER_DEFINITIONS.find(item => item.id === parameter.parameterId);
        return [definition.label, parameter.mode === "automatic" ? "Automática" : definition.optionLabels?.[parameter.value] || String(parameter.value)];
      })];
    control("[data-process-remote-values]").innerHTML = entries.map(([label, item]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(item)}</dd>`).join("");
  };
  const load = async () => {
    if (destroyed || loading || saving || pending) return;
    loading = true;
    const generation = ++readGeneration;
    const version = editVersion;
    const wasDirty = dirty();
    status.textContent = "Consultando preferências salvas…";
    updateState();
    try {
      const next = normalizeAuthoringProcessPreferencesRead(await client.getAuthoringProcessPreferences());
      if (destroyed || generation !== readGeneration) return;
      if (read && (wasDirty || editVersion !== version)) {
        if (next.revision !== read.revision || !equal(next.preferences, read.preferences)) showIncoming(next);
        status.textContent = "Rascunho mantido.";
      } else {
        read = next;
        incoming = null;
        applyPreferences(next.preferences);
        status.textContent = next.revision ? "Preferências salvas na conta." : "";
      }
    } catch (error) {
      if (!destroyed && generation === readGeneration) status.textContent = publicErrorMessage(error, "Não foi possível consultar as preferências. Tente atualizar.");
    } finally { if (!destroyed && generation === readGeneration) { loading = false; updateState(); } }
  };
  const onEdit = event => {
    editVersion += 1;
    const key = event.target.dataset.processReset;
    if (key) {
      if (event.target.checked) removals.add(key);
      else removals.delete(key);
    }
    status.textContent = pending ? "Salvamento não confirmado." : "Alterações ainda não salvas.";
    updateState();
  };
  const reconcilePending = async command => {
    const next = normalizeAuthoringProcessPreferencesRead(await client.getAuthoringProcessPreferences());
    if (destroyed || pending !== command) return false;
    if (next.revision <= command.expectedRevision || !equal(next.preferences, command.preferences)) return false;
    acceptWrite(next);
    status.textContent = dirty()
      ? "Preferências enviadas confirmadas pela releitura. Há alterações posteriores no rascunho."
      : "Preferências enviadas confirmadas pela releitura.";
    return true;
  };
  fields.addEventListener("input", onEdit);
  fields.addEventListener("change", onEdit);
  reloadButton.addEventListener("click", () => void load());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (saving || loading || incoming || !read) return;
    const recovering = Boolean(pending);
    if (!pending) {
      if (!form.reportValidity() || !dirty()) return;
      try { pending = { expectedRevision: read.revision, preferences: readDraft(), requestId: createRequestId() }; }
      catch (error) { status.textContent = error.message; return; }
    }
    const command = pending;
    saving = true;
    status.textContent = "Confirmando preferências…";
    updateState();
    try {
      if (recovering && await reconcilePending(command)) return;
      if (destroyed || pending !== command) return;
      const result = normalizeAuthoringProcessPreferencesChange(await client.saveAuthoringProcessPreferences(command), command);
      if (destroyed || pending !== command) return;
      acceptWrite(normalizeAuthoringProcessPreferencesRead({ contract: AUTHORING_PROCESS_PREFERENCES_CONTRACT,
        revision: result.revision, preferences: result.preferences, updatedAt: result.updatedAt }));
      status.textContent = dirty() ? "Salvo. Há novas alterações." : "Preferências salvas na conta.";
    } catch (error) {
      if (destroyed || pending !== command) return;
      const statusCode = Number(error?.status || 0);
      if (statusCode === 409 || error?.code === "course_revision_conflict" || error?.code === "PT409") {
        pending = null;
        try {
          const next = normalizeAuthoringProcessPreferencesRead(await client.getAuthoringProcessPreferences());
          if (!destroyed) showIncoming(next);
        }
        catch { /* O rascunho e a revisão anterior continuam disponíveis para nova leitura. */ }
        if (!destroyed) status.textContent = "As preferências salvas mudaram. Atualize ou compare antes de continuar.";
      } else if (statusCode >= 400 && statusCode < 500 && ![408, 429].includes(statusCode)) {
        pending = null;
        status.textContent = publicErrorMessage(error, "Não foi possível salvar as preferências.");
      } else {
        try { if (await reconcilePending(command)) return; }
        catch { /* A falha de leitura mantém a mesma tentativa e o rascunho. */ }
        if (destroyed || pending !== command) return;
        status.textContent = "Salvamento não confirmado. Tente confirmar.";
      }
    } finally { if (!destroyed) { saving = false; updateState(); } }
  });
  for (const [selector, useSaved] of [["[data-process-keep-draft]", false], ["[data-process-use-saved]", true]]) {
    control(selector).addEventListener("click", () => {
      if (!incoming || saving || loading) return;
      const keepRhythm = !useSaved && rhythm.value !== pauseValue(read.preferences);
      read = incoming;
      incoming = null;
      if (!keepRhythm) rhythm.value = pauseValue(read.preferences);
      applyPreferences(read.preferences, !useSaved);
      editVersion += 1;
      status.textContent = useSaved ? "Preferências salvas carregadas." : "Rascunho mantido. Salve para aplicar.";
      updateState();
    });
  }
  applyPreferences(defaults);
  updateState();
  return Object.freeze({
    open() { if (!read && !loading) void load(); },
    refresh: load,
    destroy() { destroyed = true; readGeneration += 1; },
    hasPendingChanges: () => Boolean(pending || dirty())
  });
}
