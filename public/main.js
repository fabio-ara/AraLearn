import { addedSequenceSupports, addedUnitSupports, rememberStudySupports } from "../src/study/studyRepresentationGuidance.js";
import { createStudyPanelMemory } from "../src/study/studyPanelMemory.js";
import { createAssistanceFetch } from "../src/assist/courseProviderSession.js";
import { renderHomeArea, renderHomeMessage } from "../src/ui/renderHomeScreen.js";
import { createCourseFilesDialog } from "../src/ui/CourseFilesDialog.js";
import { AuthSessionStore } from "../src/persistence/AuthSessionStore.js";
import { createUuid } from "../src/domain/identifiers.js";
import { CourseLocalStore } from "../src/persistence/CourseLocalStore.js";
import { registerAraLearnServiceWorker } from "../src/runtime/registerServiceWorker.js";
import { createCourseStudyApplication } from "../src/study/CourseStudyApplication.js";
import { CourseStudyBridge } from "../src/study/CourseStudyBridge.js";
import { CourseStudyRepository } from "../src/study/CourseStudyRepository.js";
import { CourseApiClient } from "../src/supabase/CourseApiClient.js";
import { CourseController } from "../src/supabase/CourseController.js";
import { SupabaseAuthClient } from "../src/supabase/SupabaseAuthClient.js";
import { readSupabaseRuntimeConfig } from "../src/supabase/runtimeConfig.js";
import { renderAuthGate } from "../src/ui/AuthGate.js";
import { renderPersonHandleOnboarding } from "../src/ui/PersonHandleOnboarding.js";
import { renderVisitorSettings } from "../src/ui/VisitorSettings.js";
import { mountStudyDeviceSettings } from "../src/ui/StudyDeviceSettings.js";
import { mountAssistantConnectionSettings } from "../src/ui/AssistantConnectionSettings.js";
import { createStudySynchronizationPreference } from "../src/ui/studySynchronizationPreference.js";
import { createCourseSharingDialog } from "../src/ui/CourseSharingDialog.js";
import { createCourseConversation } from "../src/ui/CourseConversation.js";
import { buildCourseStudyRoute, parseStudyDestination, resolveStudyDestination } from "../src/domain/courseStudyRoute.js";
import { createCourseCopyDialog } from "../src/ui/CourseCopyDialog.js";
import { dispatchApplicationBack } from "../src/ui/applicationBackNavigation.js";
import {
  readOAuthAuthorizationRequest,
  renderOAuthAuthorizationConsent
} from "../src/ui/OAuthAuthorizationConsent.js";
import { renderUiIcon } from "../src/ui/renderUiIcons.js";
import { publicErrorMessage } from "../src/ui/publicErrorMessage.js";
import { isAmbiguousManualStudyUnitWriteFailure } from "../src/ui/manualStudyUnitEdit.js";
import { createCourseProviderSession } from
  "../src/ui/CourseProviderAssistance.js";

let authStore = null;
let courseLocalStore = null;
let repository = null;
let authenticationShutdown = null;
let activeUserId = null;
let lifecycleAbortController = null;
let localConnectionRefreshPending = false;
let courseProviderSession = null;
let pendingCompositionCleanup = null;
let authenticatedApplicationCleanup = null;
let removeLocalDataOnShutdown = false;
let returnToLoginOnShutdown = false;

function wait(milliseconds) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds));
}

function reloadAfterLocalConnectionReplacement() {
  if (localConnectionRefreshPending || authenticationShutdown) return;
  localConnectionRefreshPending = true;
  lifecycleAbortController?.abort();
  globalThis.setTimeout(() => globalThis.location.reload(), 250);
}

function watchLocalConnection(store) {
  return store.onConnectionInvalidated(() => reloadAfterLocalConnectionReplacement());
}

function quiesceAraLearnAuthenticatedInteractions() {
  const cleanupApplication = authenticatedApplicationCleanup;
  authenticatedApplicationCleanup = null;
  cleanupApplication?.();
  lifecycleAbortController?.abort();
  lifecycleAbortController = null;
  courseProviderSession?.destroy?.();
  courseProviderSession = null;
}

async function closeAraLearnLocalConnections() {
  quiesceAraLearnAuthenticatedInteractions();
  if (pendingCompositionCleanup) await pendingCompositionCleanup();
  pendingCompositionCleanup = null;
  if (repository) {
    await repository.close();
    repository = null;
  }
  courseLocalStore?.close();
  courseLocalStore = null;
  authStore?.close();
  authStore = null;
}

async function clearAraLearnLocalState({ removeSession = true, visitor = false } = {}) {
  const userId = activeUserId;
  quiesceAraLearnAuthenticatedInteractions();
  pendingCompositionCleanup = null;
  if (repository) {
    await repository.close({ flush: false });
    repository = null;
  }
  courseLocalStore?.close();
  courseLocalStore = null;
  authStore?.close();
  authStore = null;
  if (visitor) await CourseLocalStore.deleteDatabase(globalThis.indexedDB, { visitor: true });
  else if (userId) await CourseLocalStore.deleteDatabase(globalThis.indexedDB, { userId });
  if (removeSession) await AuthSessionStore.deleteDatabase(globalThis.indexedDB);
}

function renderShutdownFailure(root, error) {
  root.innerHTML = `
    <main class="auth-shell">
      <section class="auth-card" aria-live="assertive">
        <header class="auth-brand"><img src="assets/brand/aralearn-mark-monochrome.svg" alt=""><span>AraLearn</span></header>
        <p class="auth-recovery-title">A saída foi interrompida.</p>
        <p class="auth-status" data-kind="error" data-shutdown-error></p>
        <div class="auth-actions"><button class="auth-icon-button is-primary" type="button" data-shutdown-retry title="Tentar novamente" aria-label="Tentar novamente">${renderUiIcon("save", "auth-button-icon")}</button></div>
      </section>
    </main>
  `;
  root.querySelector("[data-shutdown-error]").textContent =
    error instanceof Error ? error.message : String(error);
  root.querySelector("[data-shutdown-retry]")?.addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    try {
      await repository?.flush();
      await shutDownAuthenticatedRuntime(root);
    } catch (retryError) {
      renderShutdownFailure(root, retryError);
    }
  });
}

function renderDeletedAccountCleanupFailure(root, error) {
  root.innerHTML = `
    <main class="auth-shell">
      <section class="auth-card" aria-live="assertive">
        <header class="auth-brand"><img src="assets/brand/aralearn-mark-monochrome.svg" alt=""><span>AraLearn</span></header>
        <p class="auth-recovery-title">Sua conta foi excluída.</p>
        <p>Alguns dados deste dispositivo ainda precisam ser removidos.</p>
        <p class="auth-status" data-kind="error" data-account-cleanup-error></p>
        <div class="auth-actions"><button class="auth-icon-button is-primary" type="button" data-account-cleanup-retry title="Tentar remover novamente" aria-label="Tentar remover novamente">${renderUiIcon("trash", "auth-button-icon")}</button></div>
      </section>
    </main>
  `;
  root.querySelector("[data-account-cleanup-error]").textContent =
    error instanceof Error ? error.message : String(error);
  root.querySelector("[data-account-cleanup-retry]")?.addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    try {
      await clearAraLearnLocalState();
      globalThis.location.reload();
    } catch (retryError) {
      renderDeletedAccountCleanupFailure(root, retryError);
    }
  });
}

function renderQuiescedOperationRecovery(root, {
  title = "A ação foi interrompida.",
  message = "Recarregue o AraLearn para reconstruir a sessão e continuar.",
  error = null,
  actionLabel = "Recarregar",
  action = null
} = {}) {
  root.innerHTML = `
    <main class="auth-shell">
      <section class="auth-card" role="alert">
        <header class="auth-brand"><img src="assets/brand/aralearn-mark-monochrome.svg" alt=""><span>AraLearn</span></header>
        <p class="auth-recovery-title" data-quiesced-recovery-title></p>
        <p data-quiesced-recovery-message></p>
        <p class="auth-status" data-kind="error" data-quiesced-recovery-error></p>
        <div class="auth-actions"><button class="auth-icon-button is-primary" type="button" data-quiesced-recovery-reload title="Recarregar" aria-label="Recarregar">${renderUiIcon("progress", "auth-button-icon")}</button></div>
      </section>
    </main>
  `;
  root.querySelector("[data-quiesced-recovery-title]").textContent = title;
  root.querySelector("[data-quiesced-recovery-message]").textContent = message;
  root.querySelector("[data-quiesced-recovery-error]").textContent =
    error instanceof Error ? error.message : String(error || "");
  const actionButton = root.querySelector("[data-quiesced-recovery-reload]");
  actionButton?.setAttribute("title", actionLabel);
  actionButton?.setAttribute("aria-label", actionLabel);
  actionButton?.addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    if (!action) {
      globalThis.location.reload();
      return;
    }
    try {
      await action();
    } catch (actionError) {
      renderQuiescedOperationRecovery(root, {
        title,
        message,
        error: actionError,
        actionLabel,
        action
      });
    }
  });
}

function shutDownAuthenticatedRuntime(root) {
  if (authenticationShutdown) return authenticationShutdown;
  authenticationShutdown = (async () => {
    root.setAttribute("aria-busy", "true");
    root.classList.add("is-signing-out");
    try {
      if (removeLocalDataOnShutdown) await clearAraLearnLocalState();
      else await closeAraLearnLocalConnections();
    } catch (error) {
      authenticationShutdown = null;
      root.removeAttribute("aria-busy");
      root.classList.remove("is-signing-out");
      renderShutdownFailure(root, error);
      return;
    }
    await wait(150);
    if (returnToLoginOnShutdown) {
      const url = new URL(globalThis.location.href);
      url.search = "?acesso=entrar";
      url.hash = "";
      globalThis.location.replace(url.href);
      return;
    }
    replaceWithStudy();
  })();
  return authenticationShutdown;
}

function authSessionWasRejected(error, authClient) {
  const code = String(error?.code || error?.response?.code || "").toLowerCase();
  return !authClient.getSession() || error?.status === 401 ||
    (error?.status === 400 && [
      "invalid_grant",
      "bad_jwt",
      "refresh_token_not_found",
      "refresh_token_already_used",
      "session_not_found"
    ].includes(code));
}

function renderStartupFailure(root, error) {
  const localFailure = [error, error?.cause].some((cause) =>
    cause instanceof DOMException && ["VersionError", "QuotaExceededError", "UnknownError",
      "ConstraintError", "DataCloneError", "TransactionInactiveError"].includes(cause.name) ||
    ["Error", "TypeError"].includes(cause?.name) &&
    /^(?:IndexedDB indisponível\.|Operação IndexedDB interrompida\.|Transação IndexedDB (?:abortada|falhou)\.|Não foi possível abrir (?:a sessão local\.|ou atualizar os dados locais\.)|A sessão local (?:está aberta|foi substituída)|O cache de Cursos (?:está aberto|foi substituído))/u
      .test(String(cause?.message || "")));
  const status = Number(error?.status ?? error?.response?.status);
  const code = String(error?.code || "").toLowerCase();
  const remoteFailure = error?.name === "SupabaseHttpError" || status >= 400 && status <= 599 ||
    ["request_timeout", "auth_timeout", "network_error", "fetch_failed"].includes(code) ||
    error?.name === "TypeError" && /fetch|network|load failed/iu.test(String(error?.message || ""));
  const message = localFailure
    ? "Não foi possível abrir seus cursos neste dispositivo."
    : code === "course_local_cache_incompatible"
      ? "Os dados locais são incompatíveis com esta versão. Eles ficaram preservados neste dispositivo."
    : !remoteFailure
      ? "Não foi possível abrir o aplicativo agora. Tente novamente. Os dados locais foram preservados."
      : globalThis.navigator?.onLine === false
      ? "Este dispositivo está offline. Reconecte-se e tente abrir os cursos novamente. Os dados locais foram preservados."
      : code === "request_timeout" || code === "auth_timeout"
        ? "A consulta ao serviço de cursos demorou mais que o esperado. Tente novamente. Os dados locais foram preservados."
        : "Não foi possível acessar o serviço de cursos agora. Tente novamente. Os dados locais foram preservados.";
  root.innerHTML = `
    <main class="startup-recovery-shell">
      <section class="startup-recovery-card" role="alert">
        <header class="auth-brand"><img src="assets/brand/aralearn-mark-monochrome.svg" alt=""><span>AraLearn</span></header>
        <p class="startup-recovery-message">${message}</p>
        <div class="startup-recovery-actions">
          <button class="icon-pill" type="button" data-action="reload-page" title="Tentar novamente" aria-label="Tentar novamente">${renderUiIcon("progress", "startup-recovery-icon")}</button>
          ${localFailure ? `<button class="icon-pill" type="button" data-action="reset-local-state" title="Limpar dados deste dispositivo" aria-label="Limpar dados deste dispositivo">${renderUiIcon("trash", "startup-recovery-icon")}</button>` : ""}
        </div>
      </section>
    </main>
  `;
  root.querySelector('[data-action="reload-page"]')?.addEventListener("click", () => {
    globalThis.location.reload();
  });
  root.querySelector('[data-action="reset-local-state"]')?.addEventListener("click", async (event) => {
    if (!globalThis.confirm("Limpar os dados deste dispositivo e descartar alterações offline ainda não enviadas?")) return;
    event.currentTarget.disabled = true;
    try {
      await clearAraLearnLocalState();
      globalThis.location.reload();
    } catch (clearError) {
      renderStartupFailure(root, clearError);
    }
  });
}

function renderStartupLoading(root) {
  root.innerHTML = `
    <main class="startup-loading-shell" aria-busy="true">
      <section class="startup-loading-card" role="status" aria-live="polite">
        <div class="startup-loading-panel">
          <header class="auth-brand"><img src="assets/brand/aralearn-mark-monochrome.svg" alt=""><span>AraLearn</span></header>
          <div class="startup-loading-content">
            <ol class="startup-loading-steps" aria-label="Etapas da preparação">
              <li aria-label="Dispositivo" data-startup-loading-step data-threshold="4" data-state="active"><span class="startup-loading-step-icon">${renderUiIcon("save", "startup-loading-icon")}</span></li>
              <li aria-label="Conta" data-startup-loading-step data-threshold="36" data-state="waiting"><span class="startup-loading-step-icon">${renderUiIcon("sign-in", "startup-loading-icon")}</span></li>
              <li aria-label="Cursos" data-startup-loading-step data-threshold="68" data-state="waiting"><span class="startup-loading-step-icon">${renderUiIcon("study", "startup-loading-icon")}</span></li>
            </ol>
            <div class="startup-loading-track" role="progressbar" aria-label="Progresso da abertura" aria-valuemin="0" aria-valuemax="100" aria-valuenow="4" data-startup-loading-progress><span data-startup-loading-fill style="width:4%"></span></div>
            <p class="startup-loading-percent" data-startup-loading-percent>4%</p>
          </div>
        </div>
      </section>
    </main>
  `;
}

function updateStartupLoading(root, percent) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const progress = root.querySelector("[data-startup-loading-progress]");
  const fill = root.querySelector("[data-startup-loading-fill]");
  const label = root.querySelector("[data-startup-loading-percent]");
  if (!progress || !fill || !label) return;
  progress.setAttribute("aria-valuenow", String(value));
  fill.style.width = `${value}%`;
  label.textContent = `${value}%`;
  const steps = [...root.querySelectorAll("[data-startup-loading-step]")];
  steps.forEach((step, index) => {
    const threshold = Number(step.dataset.threshold || 0);
    const nextThreshold = Number(steps[index + 1]?.dataset.threshold || 101);
    const state = value >= 100 || value >= nextThreshold
      ? "complete"
      : value >= threshold ? "active" : "waiting";
    step.dataset.state = state;
    if (state === "active") step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
}

function renderSettings(root, authClient, controller, {
  onProfileChange = () => {},
  synchronizationPreference = null,
  previewVisitorState = null,
  adoptVisitorState = null,
  onVisitorStateAdopted = () => {},
  onQuiescedFailure = ({ error } = {}) => renderQuiescedOperationRecovery(root, { error }),
  onDeletedAccountCleanupFailure = (error) => renderDeletedAccountCleanupFailure(root, error),
  confirmValue = globalThis.confirm?.bind(globalThis) || (() => false),
  promptValue = globalThis.prompt?.bind(globalThis) || (() => null)
} = {}) {
  root.innerHTML = `
    <section class="account-settings-overlay contextual-settings" data-settings hidden aria-label="Configurações">
      <div class="account-settings-backdrop" data-settings-close></div>
      <div class="account-settings-sheet courses-home-screen" role="dialog" aria-modal="true" aria-labelledby="account-settings-title" tabindex="-1">
        <header class="account-settings-header">
          <div class="account-settings-title-row">
            <button class="icon-ghost account-settings-back" type="button" data-settings-back title="Voltar" aria-label="Voltar" hidden>${renderUiIcon("arrow-left", "account-settings-action-icon")}</button>
            <h1 class="account-settings-title" id="account-settings-title" data-settings-title>Configurações</h1>
            <button class="icon-ghost account-settings-close" type="button" data-settings-close title="Fechar" aria-label="Fechar">${renderUiIcon("remove-state", "account-settings-action-icon")}</button>
          </div>
        </header>
        <div class="account-settings-content">
          <nav class="account-settings-view account-settings-groups" data-settings-view="main" aria-label="Grupos de Configurações">
            ${[["account", "account", "Conta"], ["appearance", "theme-system", "Aparência"],
              ["device", "cloud", "Sincronização e dados deste dispositivo"],
              ["assistant", "sparkles", "Conectar assistente"], ["maintenance", "rotate", "Manutenção"]].map(([view, icon, label]) => `<button class="account-settings-subview-entry" type="button" data-settings-open-view="${view}"${view === "maintenance" ? " data-settings-maintenance hidden" : ""}>
                <span>${renderUiIcon(icon, "account-settings-action-icon")}<strong>${label}</strong></span>${renderUiIcon("arrow-right", "account-settings-action-icon")}</button>`).join("")}
          </nav>
          <section class="account-settings-view account-device-data" data-settings-view="account" hidden aria-label="Conta">
          <form class="account-profile-form" data-profile-form>
            <div class="account-profile-avatar">
              <button class="account-profile-avatar-target" type="button" data-settings-open-view="photo" title="Foto do perfil" aria-label="Abrir Foto do perfil">
                <span class="account-profile-avatar-fallback" data-profile-avatar-fallback>${renderUiIcon("account", "account-profile-avatar-icon")}</span>
                <img data-profile-avatar-image alt="" hidden>
              </button>
              <input data-profile-avatar-file type="file" accept="image/jpeg,image/png,image/webp" hidden>
            </div>
            <label for="account-profile-handle">Identificador público</label>
            <div class="account-profile-name-row">
              <input id="account-profile-handle" data-profile-handle maxlength="31" autocomplete="username" autocapitalize="none" spellcheck="false" required placeholder="@identificador">
              <button class="icon-ghost is-primary" type="submit" data-profile-save title="Salvar perfil" aria-label="Salvar perfil">${renderUiIcon("save", "account-settings-action-icon")}</button>
            </div>
          </form>
            <div class="account-device-data-actions">
              <button type="button" data-settings-signout title="Sair desta conta" aria-label="Sair desta conta">${renderUiIcon("sign-out", "account-settings-action-icon")}</button>
              <button class="is-danger" type="button" data-settings-signout-clear title="Sair e remover dados deste dispositivo" aria-label="Sair e remover dados deste dispositivo">${renderUiIcon("sign-out-clear", "account-settings-action-icon")}</button>
              <button class="is-danger" type="button" data-settings-delete-account title="Excluir conta" aria-label="Excluir conta">${renderUiIcon("trash", "account-settings-action-icon")}</button>
            </div>
          </section>
          <section class="account-settings-view" data-settings-view="appearance" hidden aria-label="Aparência">

            <div class="theme-choice" role="group" aria-label="Aparência">
              <button class="theme-choice-button" type="button" data-theme-choice="system" title="Tema do sistema" aria-label="Tema do sistema">${renderUiIcon("theme-system", "theme-choice-icon")}</button>
              <button class="theme-choice-button" type="button" data-theme-choice="light" title="Tema claro" aria-label="Tema claro">${renderUiIcon("theme-light", "theme-choice-icon")}</button>
              <button class="theme-choice-button" type="button" data-theme-choice="dark" title="Tema escuro" aria-label="Tema escuro">${renderUiIcon("theme-dark", "theme-choice-icon")}</button>
            </div>

          </section>
          <section class="account-settings-view account-device-data" data-settings-view="device" hidden aria-label="Sincronização e dados deste dispositivo">
            <div data-study-device-settings></div>
            <div class="account-device-data-actions"><button class="is-danger" type="button" data-settings-clear-device title="Remover dados deste dispositivo" aria-label="Remover dados deste dispositivo">${renderUiIcon("trash", "account-settings-action-icon")}</button></div>
          </section>
          <section class="account-settings-view" data-settings-view="assistant" hidden aria-label="Conectar assistente"><div data-assistant-connection></div></section>
          <section class="account-settings-view account-maintenance account-settings-disclosure" data-settings-view="maintenance" hidden aria-labelledby="account-maintenance-title">
            <div class="account-maintenance-heading">
              <div><h2 id="account-maintenance-title">Manutenção</h2></div>
              <button class="icon-ghost" type="button" data-maintenance-reload title="Atualizar Manutenção" aria-label="Atualizar Manutenção">${renderUiIcon("rotate", "account-settings-action-icon")}</button>
            </div>
            <p data-maintenance-status role="status" aria-live="polite"></p>
            <div data-maintenance-summary></div>
            <div class="account-maintenance-actions">
              <button type="button" data-maintenance-retention title="Executar retenção corrente" aria-label="Executar retenção corrente">${renderUiIcon("rotate", "account-settings-action-icon")}</button>
            </div>
            <div data-maintenance-inventory></div>
          </section>
          <section class="account-settings-view account-profile-photo-view" data-settings-view="photo" hidden aria-labelledby="account-settings-photo-title">
            <h2 id="account-settings-photo-title" class="visually-hidden">Foto do perfil</h2>
            <div class="account-profile-photo-preview" aria-hidden="true">
              <span data-profile-avatar-view-fallback>${renderUiIcon("account", "account-profile-avatar-icon")}</span>
              <img data-profile-avatar-view-image alt="" hidden>
            </div>
            <div class="account-profile-photo-actions">
              <button type="button" data-profile-avatar-choose title="Escolher foto" aria-label="Escolher foto">${renderUiIcon("upload", "account-settings-action-icon")}</button>
              <button class="is-danger" type="button" data-profile-avatar-remove hidden title="Remover foto" aria-label="Remover foto">${renderUiIcon("trash", "account-settings-action-icon")}</button>
            </div>
          </section>
        </div>
        <p class="account-settings-status" data-settings-status role="status" aria-live="polite"></p>
      </div>
    </section>
  `;
  const overlay = root.querySelector("[data-settings]");
  const sheet = root.querySelector(".account-settings-sheet");
  const status = root.querySelector("[data-settings-status]");
  const settingsTitle = root.querySelector("[data-settings-title]");
  settingsTitle.parentElement.dataset.sizingTitle = root.querySelector('[data-settings-view="device"]').ariaLabel;
  const settingsBack = root.querySelector("[data-settings-back]");
  const profileHandle = root.querySelector("[data-profile-handle]");
  const profileFile = root.querySelector("[data-profile-avatar-file]");
  const profileImage = root.querySelector("[data-profile-avatar-image]");
  const profileFallback = root.querySelector("[data-profile-avatar-fallback]");
  const profileViewImage = root.querySelector("[data-profile-avatar-view-image]");
  const profileViewFallback = root.querySelector("[data-profile-avatar-view-fallback]");
  const profileRemove = root.querySelector("[data-profile-avatar-remove]");
  const profileChooseButton = root.querySelector("[data-profile-avatar-choose]");
  const maintenance = root.querySelector("[data-settings-maintenance]");
  const maintenanceStatus = root.querySelector("[data-maintenance-status]");
  const maintenanceSummary = root.querySelector("[data-maintenance-summary]");
  const maintenanceInventory = root.querySelector("[data-maintenance-inventory]");
  let profile = null;
  let avatarUrl = "";
  let selectedFile = null;
  let pendingAvatarCleanupObjectKey = null;
  let pendingAvatarResolution = null;
  let profileLoading = null;
  let settingsOpener = null;
  let maintenanceState = null;
  let maintenanceLoading = false;
  let activeSettingsView = "main";
  const settingsSubviewOpeners = new Map();
  const settingsScrollPositions = new Map();
  let profileEditVersion = 0;
  let profileReadGeneration = 0;
  let savedProfileHandle = null;
  let profileSaving = false;
  let settingsDestroyed = false;
  profileHandle.addEventListener("input", () => { profileEditVersion += 1; });

  const maintenanceLabels = Object.freeze({
    avatar_owner_missing: "Avatar sem conta",
    avatar_profile_unlinked: "Avatar sem vínculo de perfil",
    pdf_course_missing: "PDF de curso ausente",
    pdf_unlinked: "PDF sem vínculo",
    pdf_object_missing: "Registro de PDF sem arquivo",
    audio_course_missing: "Áudio de curso ausente",
    audio_unlinked: "Áudio sem vínculo",
    audio_object_missing: "Registro de áudio sem arquivo"
  });
  const removableMaintenanceClasses = new Set([
    "avatar_owner_missing", "avatar_profile_unlinked", "pdf_course_missing", "pdf_unlinked",
    "audio_course_missing", "audio_unlinked"
  ]);

  const renderMaintenance = () => {
    if (!maintenanceState || maintenanceState.role !== "administrator") return;
    maintenance.hidden = false;
    const retention = maintenanceState.retention || {};
    maintenanceSummary.replaceChildren();
    const retentionCopy = root.ownerDocument.createElement("p");
    retentionCopy.textContent = retention.scheduled
      ? `Retenção automática ativa${retention.schedule ? ` (${retention.schedule})` : ""}.`
      : "A retenção automática não está agendada.";
    maintenanceSummary.append(retentionCopy);
    maintenanceInventory.replaceChildren();
    const items = Array.isArray(maintenanceState.inventory?.items)
      ? maintenanceState.inventory.items
      : [];
    if (!items.length) {
      const empty = root.ownerDocument.createElement("p");
      empty.className = "muted tiny";
      empty.textContent = "Nenhum resíduo corrente foi encontrado.";
      maintenanceInventory.append(empty);
      return;
    }
    const list = root.ownerDocument.createElement("ul");
    list.className = "account-maintenance-list";
    for (const item of items) {
      const row = root.ownerDocument.createElement("li");
      const copy = root.ownerDocument.createElement("div");
      const title = root.ownerDocument.createElement("strong");
      title.textContent = maintenanceLabels[item.classification] || "Resíduo classificado";
      const path = root.ownerDocument.createElement("code");
      path.textContent = String(item.objectPath || "");
      copy.append(title, path);
      row.append(copy);
      if (removableMaintenanceClasses.has(item.classification) && item.objectPath) {
        const remove = root.ownerDocument.createElement("button");
        remove.type = "button";
        remove.className = "icon-ghost is-danger";
        remove.dataset.maintenanceRemove = "";
        remove.dataset.classification = item.classification;
        remove.dataset.objectPath = item.objectPath;
        remove.title = "Remover resíduo revalidado";
        remove.setAttribute("aria-label", `Remover ${title.textContent}`);
        remove.innerHTML = renderUiIcon("trash", "account-settings-action-icon");
        row.append(remove);
      }
      list.append(row);
    }
    maintenanceInventory.append(list);
  };

  const loadMaintenance = async ({ announce = false } = {}) => {
    if (maintenanceLoading) return maintenanceState;
    maintenanceLoading = true;
    if (announce) maintenanceStatus.textContent = "Atualizando Manutenção…";
    try {
      maintenanceState = await controller.loadCurrentMaintenance({ limit: 100 });
      maintenanceStatus.textContent = "";
      renderMaintenance();
      return maintenanceState;
    } catch (error) {
      if (Number(error?.status || 0) === 403) {
        maintenance.hidden = true;
        maintenanceState = null;
      } else if (!maintenance.hidden) {
        maintenanceStatus.textContent = error instanceof Error
          ? error.message
          : "Não foi possível atualizar a Manutenção.";
      }
      return null;
    } finally {
      maintenanceLoading = false;
    }
  };

  const focusableSettingsControls = () => [...sheet.querySelectorAll([
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "summary",
    "a[href]",
    "[tabindex]:not([tabindex='-1'])"
  ].join(","))].filter((control) => !control.hidden && !control.closest("[hidden]") && control.getClientRects().length);

  const restoreSettingsFocus = () => {
    const documentValue = root.ownerDocument || globalThis.document;
    const currentOpener = settingsOpener && settingsOpener.isConnected !== false
      ? settingsOpener
      : [...documentValue.querySelectorAll("[data-action='open-settings']")]
        .find((candidate) => candidate.getClientRects?.().length > 0) ||
        documentValue.querySelector("[data-action='open-settings']");
    settingsOpener = null;
    currentOpener?.focus?.({ preventScroll: true });
  };

  const replaceAvatarUrl = (nextUrl) => {
    if (avatarUrl && avatarUrl !== nextUrl) globalThis.URL?.revokeObjectURL?.(avatarUrl);
    avatarUrl = nextUrl || "";
    profileImage.hidden = !avatarUrl;
    profileImage.src = avatarUrl;
    profileFallback.hidden = Boolean(avatarUrl);
    profileViewImage.hidden = !avatarUrl;
    profileViewImage.src = avatarUrl;
    profileViewFallback.hidden = Boolean(avatarUrl);
    profileRemove.hidden = !(avatarUrl || profile?.avatarObjectKey || selectedFile);
    const chooseLabel = avatarUrl ? "Substituir foto" : "Escolher foto";
    profileChooseButton.title = chooseLabel;
    profileChooseButton.ariaLabel = chooseLabel;
    onProfileChange({
      handle: profile?.handle || null,
      avatarUrl
    });
  };

  const loadProfile = async ({ force = false } = {}) => {
    if (settingsDestroyed) return null;
    if (profileLoading && !force) return profileLoading;
    const editVersion = profileEditVersion;
    const generation = ++profileReadGeneration;
    const hadDraft = savedProfileHandle === null ? editVersion > 0 : profileHandle.value !== savedProfileHandle;
    const task = (async () => {
      try {
        const nextProfile = await controller.getPersonProfile({ allowOffline: !force });
        if (settingsDestroyed || generation !== profileReadGeneration) return nextProfile;
        profile = nextProfile;
        savedProfileHandle = profile?.handle ? `@${profile.handle}` : "";
        if (!hadDraft && profileEditVersion === editVersion) profileHandle.value = savedProfileHandle;
        let nextAvatarUrl = "";
        if (profile?.avatarObjectKey) {
          try {
            const blob = await controller.loadAvatar(profile.avatarObjectKey);
            nextAvatarUrl = globalThis.URL?.createObjectURL?.(blob) || "";
          } catch {
            nextAvatarUrl = "";
          }
        }
        if (settingsDestroyed || generation !== profileReadGeneration) {
          if (nextAvatarUrl) globalThis.URL?.revokeObjectURL?.(nextAvatarUrl);
          return nextProfile;
        }
        if (!selectedFile) replaceAvatarUrl(nextAvatarUrl);
        else if (nextAvatarUrl) globalThis.URL?.revokeObjectURL?.(nextAvatarUrl);
        return profile;
      } catch (error) {
        if (!settingsDestroyed && generation === profileReadGeneration && !profileSaving && activeSettingsView === "account") {
          status.textContent = publicErrorMessage(error, "Não foi possível carregar o perfil.");
        }
        return null;
      }
    })();
    profileLoading = task;
    try {
      return await task;
    } finally {
      if (profileLoading === task) profileLoading = null;
    }
  };
  const syncTheme = () => {
    const preference = globalThis.AraLearnTheme?.getState?.().preference || "system";
    root.querySelectorAll("[data-theme-choice]").forEach((button) => {
      const selected = button.dataset.themeChoice === preference;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
      button.setAttribute("aria-label", selected ? `${button.title}, selecionado` : button.title);
    });
  };
  const showSettingsView = (view, { restoreFocus = false } = {}) => {
    const labels = { main: "Configurações", account: "Conta", appearance: "Aparência", device: "Sincronização e dados deste dispositivo",
      assistant: "Conectar assistente", photo: "Foto do perfil", maintenance: "Manutenção" };
    const nextView = Object.hasOwn(labels, view) && (view !== "maintenance" || !maintenance.hidden) ? view : "main";
    const previousView = activeSettingsView;
    const content = root.querySelector(".account-settings-content");
    settingsScrollPositions.set(previousView, content.scrollTop);
    activeSettingsView = nextView;
    root.querySelectorAll("[data-settings-view]").forEach((section) => {
      section.hidden = section.dataset.settingsView !== nextView;
    });
    settingsBack.hidden = nextView === "main";
    settingsTitle.textContent = labels[nextView];
    if (restoreFocus) {
      settingsSubviewOpeners.get(previousView)?.focus?.({ preventScroll: true });
    } else if (nextView !== "main") {
      settingsBack.focus({ preventScroll: true });
    }
    content.scrollTo?.({ top: settingsScrollPositions.get(nextView) || 0, behavior: "instant" });
  };
  const close = ({ restoreFocus = true } = {}) => {
    if (overlay.hidden) return false;
    overlay.hidden = true;
    status.textContent = "";
    showSettingsView("main");
    if (restoreFocus) restoreSettingsFocus();
    else settingsOpener = null;
    return true;
  };
  overlay.addEventListener("keydown", (event) => {
    if (overlay.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (activeSettingsView === "main") close();
      else showSettingsView(activeSettingsView === "photo" ? "account" : "main", { restoreFocus: true });
      return;
    }
    if (event.key !== "Tab") return;
    const controls = focusableSettingsControls();
    if (!controls.length) {
      event.preventDefault();
      sheet.focus({ preventScroll: true });
      return;
    }
    const documentValue = root.ownerDocument || globalThis.document;
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && (documentValue.activeElement === first ||
        !sheet.contains(documentValue.activeElement))) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!event.shiftKey && (documentValue.activeElement === last ||
        !sheet.contains(documentValue.activeElement))) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  });
  root.querySelector("[data-profile-avatar-choose]")?.addEventListener("click", () => {
    profileFile.click();
  });
  profileFile?.addEventListener("change", () => {
    selectedFile = profileFile.files?.[0] || null;
    if (!selectedFile) return;
    replaceAvatarUrl(globalThis.URL?.createObjectURL?.(selectedFile) || "");
  });
  root.querySelectorAll("[data-settings-open-view]").forEach((button) => {
    button.addEventListener("click", () => {
      settingsSubviewOpeners.set(button.dataset.settingsOpenView, button);
      showSettingsView(button.dataset.settingsOpenView);
    });
  });
  settingsBack?.addEventListener("click", () => {
    showSettingsView(activeSettingsView === "photo" ? "account" : "main", { restoreFocus: true });
  });
  const retryPendingAvatarCleanup = async () => {
    if (!pendingAvatarCleanupObjectKey) return true;
    const objectKey = pendingAvatarCleanupObjectKey;
    const removed = await controller.deleteOwnAvatar(objectKey)
      .then(() => true)
      .catch(() => false);
    if (removed && pendingAvatarCleanupObjectKey === objectKey) {
      pendingAvatarCleanupObjectKey = null;
    }
    return removed;
  };
  const resolvePendingAvatarUpload = async () => {
    if (!pendingAvatarResolution) return true;
    const pending = pendingAvatarResolution;
    const confirmedProfile = await loadProfile({ force: true });
    if (!confirmedProfile) {
      status.dataset.kind = "warning";
      status.textContent = "Ainda não foi possível confirmar se a foto enviada foi vinculada. Use Salvar novamente antes de outro envio.";
      return false;
    }
    pendingAvatarResolution = null;
    if (confirmedProfile.avatarObjectKey === pending.objectKey) {
      selectedFile = null;
      profileFile.value = "";
      if (pending.previousObjectKey && pending.previousObjectKey !== pending.objectKey) {
        pendingAvatarCleanupObjectKey = pending.previousObjectKey;
      }
    } else {
      pendingAvatarCleanupObjectKey = pending.objectKey;
    }
    return true;
  };
  root.querySelector("[data-profile-form]")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (profileSaving || settingsDestroyed) return;
    const enteredHandle = String(profileHandle.value || "");
    const submittedEditVersion = profileEditVersion;
    const handle = enteredHandle.trim().replace(/^@/u, "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/u.test(handle)) {
      status.textContent = "Use um identificador de 3 a 30 caracteres, começando e terminando com letra ou número.";
      profileHandle.focus();
      return;
    }
    const previousAvatarObjectKey = profile?.avatarObjectKey || null;
    let uploadedObjectKey = null;
    let profileUpdated = false;
    let avatarCleanupPending = false;
    profileSaving = true;
    const profileControls = ["[data-profile-save]", "[data-profile-avatar-choose]", "[data-profile-avatar-remove]", "[data-profile-avatar-file]"]
      .map(selector => root.querySelector(selector));
    profileControls.forEach(control => { control.disabled = true; });
    profileReadGeneration += 1;
    status.textContent = "Salvando perfil…";
    try {
      if (!await resolvePendingAvatarUpload()) return;
      if (!await retryPendingAvatarCleanup()) {
        status.dataset.kind = "warning";
        status.textContent = "A foto não vinculada ainda precisa ser removida. Use Salvar novamente para repetir a limpeza antes de outro envio.";
        return;
      }
      if (selectedFile) {
        uploadedObjectKey = (await controller.uploadAvatar(selectedFile)).objectKey;
      }
      profile = await controller.updatePersonProfile({
        handle,
        ...(uploadedObjectKey ? { avatarObjectKey: uploadedObjectKey } : {})
      });
      profileReadGeneration += 1;
      savedProfileHandle = profile?.handle ? `@${profile.handle}` : "";
      if (profileEditVersion === submittedEditVersion) profileHandle.value = savedProfileHandle;
      profileUpdated = true;
      selectedFile = null;
      profileFile.value = "";
      if (uploadedObjectKey && previousAvatarObjectKey &&
          previousAvatarObjectKey !== uploadedObjectKey) {
        avatarCleanupPending = !await controller.deleteOwnAvatar(previousAvatarObjectKey)
          .then(() => true)
          .catch(() => false);
        if (avatarCleanupPending) {
          pendingAvatarCleanupObjectKey = previousAvatarObjectKey;
        }
      }
      await loadProfile({ force: true });
      status.dataset.kind = avatarCleanupPending ? "warning" : "success";
      status.textContent = avatarCleanupPending
        ? "Perfil salvo; a foto anterior ainda precisa ser removida. Use Salvar novamente para repetir a limpeza."
        : "Perfil salvo.";
    } catch (error) {
      let uploadedAvatarCleanupPending = false;
      if (uploadedObjectKey && !profileUpdated) {
        const confirmedProfile = await loadProfile({ force: true });
        if (confirmedProfile?.avatarObjectKey === uploadedObjectKey) {
          selectedFile = null;
          profileFile.value = "";
          if (previousAvatarObjectKey && previousAvatarObjectKey !== uploadedObjectKey) {
            pendingAvatarCleanupObjectKey = previousAvatarObjectKey;
            avatarCleanupPending = !await retryPendingAvatarCleanup();
          }
          status.dataset.kind = avatarCleanupPending ? "warning" : "success";
          status.textContent = avatarCleanupPending
            ? "Perfil salvo; a resposta se perdeu e a foto anterior ainda precisa ser removida. Use Salvar novamente para repetir a limpeza."
            : "Perfil salvo; a confirmação anterior foi recuperada.";
          return;
        }
        if (!confirmedProfile) {
          pendingAvatarResolution = {
            objectKey: uploadedObjectKey,
            previousObjectKey: previousAvatarObjectKey
          };
          status.dataset.kind = "warning";
          status.textContent = "Não foi possível confirmar se a foto enviada foi vinculada. O objeto foi preservado; use Salvar novamente para confirmar ou limpar antes de outro envio.";
          return;
        }
        uploadedAvatarCleanupPending = !await controller.deleteOwnAvatar(uploadedObjectKey)
          .then(() => true)
          .catch(() => false);
        if (uploadedAvatarCleanupPending) pendingAvatarCleanupObjectKey = uploadedObjectKey;
      }
      if (!uploadedObjectKey || profileUpdated) await loadProfile({ force: true });
      const failureMessage = publicErrorMessage(error, "Não foi possível salvar o perfil.");
      status.dataset.kind = uploadedAvatarCleanupPending ? "warning" : "error";
      status.textContent = uploadedAvatarCleanupPending
        ? `${failureMessage} A foto enviada não foi vinculada e ainda precisa ser removida. Use Salvar novamente para repetir a limpeza antes de outro envio.`
        : failureMessage;
    } finally {
      profileSaving = false;
      if (!settingsDestroyed) profileControls.forEach(control => { control.disabled = false; });
    }
  });
  root.querySelector("[data-profile-avatar-remove]")?.addEventListener("click", async () => {
    if (selectedFile) {
      selectedFile = null;
      profileFile.value = "";
      if (profile?.avatarObjectKey) await loadProfile({ force: true });
      else replaceAvatarUrl("");
      status.textContent = "Foto não salva retirada.";
      return;
    }
    if (!profile?.avatarObjectKey ||
        !confirmValue("Remover sua foto de perfil?")) return;
    const previousAvatarObjectKey = profile.avatarObjectKey;
    status.textContent = "Removendo foto…";
    try {
      profile = await controller.updatePersonProfile({ avatarObjectKey: null });
      replaceAvatarUrl("");
      const removed = await controller.deleteOwnAvatar(previousAvatarObjectKey)
        .then(() => true)
        .catch(() => false);
      if (!removed) pendingAvatarCleanupObjectKey = previousAvatarObjectKey;
      status.dataset.kind = removed ? "success" : "warning";
      status.textContent = removed
        ? "Foto removida."
        : "A foto saiu do perfil, mas o objeto ainda precisa ser removido. Use Salvar novamente para repetir a limpeza.";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Não foi possível remover a foto.";
    }
  });
  root.querySelector("[data-settings-delete-account]")?.addEventListener("click", async (event) => {
    const confirmation = promptValue(
      "Esta ação é irreversível: exclui sua conta, cursos próprios, cópias pessoais e PDFs enviados. Digite EXCLUIR MINHA CONTA para continuar."
    );
    if (confirmation !== "EXCLUIR MINHA CONTA") return;
    event.currentTarget.disabled = true;
    status.textContent = "Excluindo conta…";
    quiesceAraLearnAuthenticatedInteractions();
    try {
      await controller.deleteMyAccount({ confirmation });
    } catch (error) {
      const deletionInProgress = error?.code === "account_deletion_in_progress";
      onQuiescedFailure({
        title: deletionInProgress
          ? "A exclusão precisa ser confirmada."
          : "Não foi possível confirmar a exclusão.",
        message: deletionInProgress
          ? "Alguns arquivos podem ter sido removidos, e a conta pode já ter sido excluída ou ainda aguardar a etapa final. Use a ação abaixo para confirmar ou concluir com a mesma sessão."
          : "A sessão foi interrompida com segurança. Recarregue o AraLearn antes de tentar novamente.",
        error,
        ...(deletionInProgress ? {
          actionLabel: "Confirmar ou concluir a exclusão",
          async action() {
            await controller.deleteMyAccount({ confirmation });
            try {
              await clearAraLearnLocalState();
              globalThis.location.reload();
            } catch (cleanupError) {
              onDeletedAccountCleanupFailure(cleanupError);
            }
          }
        } : {})
      });
      return;
    }
    status.textContent = "Conta excluída. Removendo dados deste dispositivo…";
    try {
      await clearAraLearnLocalState();
      globalThis.location.reload();
    } catch (error) {
      onDeletedAccountCleanupFailure(error);
    }
  });
  root.querySelectorAll("[data-settings-close]").forEach((button) => {
    button.addEventListener("click", close);
  });
  root.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      globalThis.AraLearnTheme?.setPreference?.(button.dataset.themeChoice);
      syncTheme();
    });
  });
  root.querySelector("[data-maintenance-reload]")?.addEventListener(
    "click",
    () => void loadMaintenance({ announce: true })
  );
  root.querySelector("[data-maintenance-retention]")?.addEventListener("click", async () => {
    if (maintenanceLoading || !confirmValue(
      "Executar agora a retenção corrente? Somente dados vencidos segundo a política instalada serão removidos."
    )) return;
    maintenanceLoading = true;
    maintenanceStatus.textContent = "Executando retenção corrente…";
    try {
      const result = await controller.executeCurrentMaintenance({
        operation: "run_retention",
        limit: 512,
        confirmed: true
      });
      maintenanceState = result.state;
      maintenanceStatus.textContent = "Retenção concluída e inventário atualizado.";
      renderMaintenance();
    } catch (error) {
      maintenanceStatus.textContent = error instanceof Error
        ? error.message
        : "Não foi possível executar a retenção.";
    } finally {
      maintenanceLoading = false;
    }
  });
  maintenanceInventory?.addEventListener("click", async (event) => {
    const button = event.target.closest?.("[data-maintenance-remove]");
    if (!button || maintenanceLoading) return;
    const classification = button.dataset.classification;
    const objectPath = button.dataset.objectPath;
    if (!confirmValue(
      `Remover o resíduo ${maintenanceLabels[classification] || "classificado"}? O AraLearn revalidará exatamente este objeto antes da remoção.`
    )) return;
    maintenanceLoading = true;
    button.disabled = true;
    maintenanceStatus.textContent = "Revalidando e removendo o resíduo…";
    try {
      const result = await controller.executeCurrentMaintenance({
        operation: "remove_orphan_object",
        classification,
        objectPath,
        confirmed: true
      });
      maintenanceState = result.state;
      maintenanceStatus.textContent = "Resíduo removido e inventário atualizado.";
      renderMaintenance();
    } catch (error) {
      maintenanceStatus.textContent = error instanceof Error
        ? error.message
        : "Não foi possível remover o resíduo.";
      button.disabled = false;
    } finally {
      maintenanceLoading = false;
    }
  });
  const localDataControls = [
    root.querySelector("[data-settings-clear-device]"),
    root.querySelector("[data-settings-signout-clear]"),
    root.querySelector("[data-settings-signout]")
  ].filter(Boolean);
  const setLocalDataControlsDisabled = (disabled) => {
    localDataControls.forEach((button) => { button.disabled = disabled; });
  };
  root.querySelector("[data-settings-clear-device]")?.addEventListener("click", async () => {
    if (!confirmValue(
      "Remover os dados desta conta neste dispositivo? Cursos salvos para uso offline, progresso ainda não sincronizado e rascunhos ou edições pendentes serão perdidos. A conta continuará conectada; os dados de outras contas e os dados já enviados ao AraLearn permanecem."
    )) return;
    setLocalDataControlsDisabled(true);
    status.textContent = "Removendo os dados desta conta neste dispositivo…";
    try {
      await clearAraLearnLocalState({ removeSession: false });
      globalThis.location.reload();
    } catch (error) {
      onQuiescedFailure({
        title: "A limpeza local foi interrompida.",
        message: "Alguns dados podem já ter sido removidos. Recarregue o AraLearn para reconstruir a sessão antes de tentar novamente.",
        error
      });
    }
  });
  root.querySelector("[data-settings-signout-clear]")?.addEventListener("click", async () => {
    if (!confirmValue(
      "Sair e remover os dados desta conta neste dispositivo? Cursos salvos para uso offline, progresso ainda não sincronizado e rascunhos ou edições pendentes serão perdidos. Os dados de outras contas permanecem."
    )) return;
    removeLocalDataOnShutdown = true;
    setLocalDataControlsDisabled(true);
    status.textContent = "Saindo e removendo os dados desta conta neste dispositivo…";
    quiesceAraLearnAuthenticatedInteractions();
    try {
      await authClient.signOut();
    } catch (error) {
      removeLocalDataOnShutdown = false;
      onQuiescedFailure({
        title: "A saída foi interrompida.",
        message: "Recarregue o AraLearn para confirmar a sessão e o estado dos dados deste dispositivo.",
        error
      });
    }
  });
  root.querySelector("[data-settings-signout]")?.addEventListener("click", async () => {
    if (!confirmValue(
      "Sair desta conta? Cursos e dados já salvos permanecerão neste dispositivo. Alterações ainda abertas e não salvas serão perdidas."
    )) return;
    setLocalDataControlsDisabled(true);
    status.textContent = "Saindo. Os dados já salvos desta conta permanecerão neste dispositivo.";
    quiesceAraLearnAuthenticatedInteractions();
    try {
      await repository?.flush();
      await authClient.signOut();
    } catch (error) {
      onQuiescedFailure({
        title: "A saída foi interrompida.",
        message: "A sessão pode continuar ativa. Recarregue o AraLearn antes de tentar novamente.",
        error
      });
    }
  });
  const deviceSettings = synchronizationPreference ? mountStudyDeviceSettings(
    root.querySelector("[data-study-device-settings]"), {
      preference: synchronizationPreference,
      async getIdentity() {
        await loadProfile();
        return profile;
      },
      previewVisitorState,
      adoptVisitorState,
      onAdopted: onVisitorStateAdopted
    }
  ) : null;
  mountAssistantConnectionSettings(root.querySelector("[data-assistant-connection]"));
  syncTheme();
  return Object.freeze({
    loadProfile,
    destroy() {
      settingsDestroyed = true;
      profileReadGeneration += 1;
      deviceSettings?.destroy();
      if (avatarUrl) globalThis.URL?.revokeObjectURL?.(avatarUrl);
    },
    open() {
      if (settingsDestroyed || !overlay.hidden) return;
      const documentValue = root.ownerDocument || globalThis.document;
      const activeElement = documentValue.activeElement;
      settingsOpener = activeElement && !overlay.contains(activeElement)
        ? activeElement
        : null;
      syncTheme();
      showSettingsView("main");
      overlay.hidden = false;
      void loadProfile();
      if (authClient.getSession?.()?.user?.app_metadata?.aralearn_role === "administrator") {
        void loadMaintenance();
      }
      root.querySelector("button[data-settings-close]")?.focus({ preventScroll: true });
    },
    close,
    handleBack() {
      if (overlay.hidden) return false;
      if (activeSettingsView !== "main") {
        showSettingsView(activeSettingsView === "photo" ? "account" : "main", { restoreFocus: true });
        return true;
      }
      close();
      return true;
    }
  });
}

function replaceWithStudy(hash = "") {
  const url = new URL(globalThis.location.href);
  url.searchParams.delete("acesso");
  url.hash = hash;
  history.replaceState(null, "", url.href);
  globalThis.location.reload();
}

function renderRouteError(root, message = "Este endereço é inválido.") {
  root.innerHTML = `<main class="courses-home-screen"><section class="clean-card">
    <h1 class="card-title" role="alert"></h1>
    <button class="open-mini" type="button">Ir para o início de Estudo</button></section></main>`;
  root.querySelector("h1").textContent = message;
  const home = root.querySelector("button");
  home.onclick = () => replaceWithStudy();
  home.focus();
}

async function renderApplication(root, config, authClient, { visitor = false } = {}) {
  if (location.hash && !parseStudyDestination(location.hash)) {
    renderRouteError(root);
    globalThis.addEventListener("hashchange", () => location.reload(), { once: true });
    return;
  }
  const synchronizationPreference = createStudySynchronizationPreference();
  const courseApi = new CourseApiClient({
    projectUrl: config.projectUrl,
    publishableKey: config.publishableKey,
    authClient,
    visitor
  });
  courseApi.setReadRecoveryEnabled(synchronizationPreference.get() !== "manual");
  const studyController = new CourseController({ api: courseApi, store: courseLocalStore });
  const ownerController = new CourseController({
    api: courseApi,
    store: courseLocalStore,
    ownerOnly: true
  });
  pendingCompositionCleanup = visitor ? null : () =>
    ownerController.clearPendingCourseCompositions();
  const studyBridge = new CourseStudyBridge({ controller: studyController });
  repository = new CourseStudyRepository({
    bridge: studyBridge,
    api: courseApi,
    cache: courseLocalStore,
    visitor,
    synchronizationMode: synchronizationPreference.get()
  });
  updateStartupLoading(root, 68);
  try {
    await repository.initialize();
  } catch (error) {
    if (!visitor && authSessionWasRejected(error, authClient)) {
      if (authClient.getSession()) await authClient.clearSession();
      authClient.emit("SESSION_INVALID");
      return;
    }
    throw error;
  }
  updateStartupLoading(root, 100);
  const project = repository.loadProject();
  root.innerHTML = `
    <div id="aralearn-editor-root"></div>
    <div id="study-destination" hidden></div>
    <div id="aralearn-settings-root"></div>
  `;
  const editorRoot = root.querySelector("#aralearn-editor-root");
  const destinationRoot = root.querySelector("#study-destination");
  const settingsRoot = root.querySelector("#aralearn-settings-root");
  courseProviderSession = visitor ? null : createCourseProviderSession({ store: courseLocalStore, api: courseApi });
  const studyPanelMemory = createStudyPanelMemory(courseLocalStore);
  await Promise.allSettled([courseProviderSession?.restore(), studyPanelMemory.restore()]);
  let editorApp = null;
  async function openOwnedCourse(course) {
    const hash = buildCourseStudyRoute([course.courseId]);
    history.pushState(null, "", hash);
    await openDestination();
  }
  const courseCopyDialog = visitor ? null : createCourseCopyDialog({
    root, controller: studyController, onCopied: openOwnedCourse
  });
  const courseFiles = visitor ? null : createCourseFilesDialog({
    root, controller: ownerController, onChanged: () => refreshStudy({ explicit: true }).catch(() => undefined)
  });
  const courseConversation = visitor ? null : createCourseConversation({
    root, editorRoot, api: courseApi, controller: ownerController, store: courseLocalStore,
    session: courseProviderSession, redraw: () => editorApp?.refreshCourseCard(),
    async onReenter() {
      returnToLoginOnShutdown = true;
      quiesceAraLearnAuthenticatedInteractions();
      try {
        await repository.flush();
        await authClient.signOut({ local: true });
      } catch (error) {
        renderQuiescedOperationRecovery(root, {
          title: "A saída foi interrompida.",
          message: "Recarregue o AraLearn para conferir a sessão antes de entrar novamente.",
          error
        });
      }
    },
    onChanged: () => {
      if (editorRoot.querySelector("#home-course-select")) return refreshStudy({ explicit: true });
    }
  });
  const courseSharing = visitor ? null : createCourseSharingDialog({
    root, controller: ownerController, onChanged: async () => {
      await Promise.all([refreshStudy({ explicit: true }), courseConversation?.refresh()]);
    }
  });
  let profileOpen = false;
  function closeProfile() {
    if (!profileOpen) return false;
    profileOpen = false;
    destinationRoot.hidden = true;
    destinationRoot.replaceChildren();
    editorRoot.hidden = false;
    editorRoot.querySelector('[data-action="open-profile"]')?.focus({ preventScroll: true });
    return true;
  }
  function openProfile() {
    if (editorApp.hasPendingManualEdit()) return;
    profileOpen = true;
    editorRoot.hidden = true;
    const content = renderHomeMessage("Perfil",
      "Você pode estudar sem preencher um perfil. A personalização dos cursos ainda não está disponível.",
      { focusable: true });
    destinationRoot.innerHTML = `<div class="app-shell">${renderHomeArea({ profile: true, content })}</div>`;
    destinationRoot.hidden = false;
    destinationRoot.querySelector("[data-action=open-study]").onclick = () => history.back();
    destinationRoot.querySelector("[data-action=open-settings]").onclick = () => settings.open();
    destinationRoot.querySelector("h2").focus({ preventScroll: true });
    if (history.state?.area !== "profile") history.pushState({ area: "profile" }, "", location.href);
  }
  const requestAuthentication = async ({ entityPath = null } = {}) => {
    await repository.flush();
    const url = new URL(globalThis.location.href);
    const returnPath = entityPath || editorApp?.getNavigationPosition?.()?.entityPath;
    url.hash = returnPath?.length ? buildCourseStudyRoute(returnPath) : "";
    url.searchParams.set("acesso", "entrar");
    globalThis.location.assign(url.href);
  };
  const withVisitorCache = async (operation) => {
    const cache = await CourseLocalStore.open(globalThis.indexedDB, { visitor: true });
    try { return await operation(cache); }
    finally { cache.close(); }
  };
  const settings = visitor ? renderVisitorSettings(settingsRoot, {
    onSignIn: requestAuthentication,
    async onClearDeviceData() {
      try {
        await clearAraLearnLocalState({ removeSession: false, visitor: true });
        globalThis.location.reload();
      } catch (error) {
        renderQuiescedOperationRecovery(root, {
          title: "A limpeza local foi interrompida.",
          message: "Recarregue o AraLearn para confirmar os dados sem conta deste dispositivo antes de tentar novamente.",
          error
        });
      }
    }
  }) : renderSettings(settingsRoot, authClient, ownerController, {
    synchronizationPreference,
    previewVisitorState: () => withVisitorCache((cache) => repository.previewVisitorState(cache)),
    adoptVisitorState: (options) => withVisitorCache((cache) => repository.adoptVisitorState(cache, options)),
    onVisitorStateAdopted: () => editorApp?.refreshPersonalState?.(),
    onProfileChange(profile) {
      editorApp?.setAccountProfile?.(profile);
    },
    onQuiescedFailure(details) {
      renderQuiescedOperationRecovery(root, details);
    },
    onDeletedAccountCleanupFailure(error) {
      renderDeletedAccountCleanupFailure(root, error);
    }
  });

  let studyRefresh = null;
  const refreshStudy = ({ explicit = false } = {}) => {
    if (studyRefresh) return studyRefresh;
    if (!explicit && synchronizationPreference.get() === "manual") {
      return Promise.resolve(repository.loadProject());
    }
    const task = (async () => {
      editorApp?.setSynchronizationState?.({ synchronizing: true, syncError: "" });
      try {
        await repository.flush({ explicit });
        if (!explicit && synchronizationPreference.get() === "manual") return repository.loadProject();
        if (editorApp?.hasPendingManualEdit?.()) {
          editorApp?.setSynchronizationState?.({ deferred: true });
          return repository.loadProject();
        }
        if (await editorApp?.resumePendingManualEdit?.()) return repository.loadProject();
        const nextProject = await repository.refreshCourses({ explicit });
        if (!explicit && synchronizationPreference.get() === "manual") return repository.loadProject();
        await editorApp?.replaceProject(nextProject, { explicit });
        await editorApp?.refreshPersonalState?.({ explicit });
        editorApp?.setSynchronizationState?.({ deferred: false });
        return nextProject;
      } catch (error) {
        editorApp?.setSynchronizationState?.({
          syncError: publicErrorMessage(error, "Não foi possível sincronizar. Seus dados locais foram preservados.")
        });
        throw error;
      } finally {
        studyRefresh = null;
        editorApp?.setSynchronizationState?.({ synchronizing: false });
      }
    })();
    studyRefresh = task;
    return task;
  };
  const bestEffortFlush = () => Promise.resolve(
    repository?.flush?.()
  ).catch(() => undefined);

  let pendingStudyComposition = null;
  let pendingStudyStructure = null;
  const saveStudyManualEdit = async (value) => {
    const intent = {
      courseId: value.courseId,
      expectedCourseRevision: value.expectedCourseRevision,
      expectedStudyUnitVersion: value.expectedVersion,
      didacticMicrosequenceId: value.didacticMicrosequenceId,
      studyUnit: value.studyUnit,
      origin: value.origin
    };
    const signature = JSON.stringify(intent);
    if (pendingStudyComposition?.signature !== signature) {
      pendingStudyComposition = { signature, requestId: createUuid() };
    }
    const supports = value.origin === "provider_assistance"
      ? addedUnitSupports(repository.loadProject(), value) : [];
    const result = await ownerController.commitCourseComposition({
      requestId: pendingStudyComposition.requestId,
      ...intent
    });
    pendingStudyComposition = null;
    const note = supports.length ? await rememberStudySupports({
      controller: ownerController, courseId: value.courseId, microsequenceId: value.didacticMicrosequenceId,
      revision: result.courseRevision, references: supports, requestId: createUuid
    }) : { revision: result.courseRevision };
    // The confirmed write already promoted the canonical cache. Adopt its revision
    // before the current study session asks for citations or shared support again.
    const reconciled = await repository.reconcileSavedCourse(intent.courseId, note.revision)
      .catch(() => false);
    return { ...result, courseRevision: note.revision, guidancePending: note.guidancePending,
      reconciled: result.reconciled !== false && reconciled };
  };

  const saveStudyAssistedStructure = async (value) => {
    const before = value.originalProject?.courses?.find(({ id }) => id === value.courseId);
    const after = value.proposedProject?.courses?.find(({ id }) => id === value.courseId);
    const metadataChanged = value.scope === "course" && (value.metadataChanged === true ||
      before && after && (before.title !== after.title || before.goal !== after.goal));
    const intent = {
      courseId: value.courseId,
      expectedCourseRevision: value.expectedCourseRevision,
      upserts: value.upserts,
      deletes: value.deletes,
      ...(value.insertedStudyUnitIds?.length ? { insertedStudyUnitIds: value.insertedStudyUnitIds } : {}),
      ...(metadataChanged ? { courseMetadata: {
        title: value.title ?? after?.title,
        objective: value.objective ?? after?.goal
      } } : {})
    };
    const signature = JSON.stringify(intent);
    if (pendingStudyStructure && pendingStudyStructure.signature !== signature) {
      throw new Error("Confirme a mesma edição anterior antes de salvar uma alteração diferente.");
    }
    if (!pendingStudyStructure && (intent.upserts.length || intent.deletes.length || metadataChanged)) {
      pendingStudyStructure = { signature,
        request: structuredClone({ requestId: createUuid(), ...intent }), result: null };
    }
    const pending = pendingStudyStructure;
    if (pending && !pending.result) {
      try {
        pending.result = await ownerController.commitCourseStructuralComposition(
          structuredClone(pending.request)
        );
      } catch (error) {
        if (!isAmbiguousManualStudyUnitWriteFailure(error)) pendingStudyStructure = null;
        throw error;
      }
    }
    const result = pending?.result;
    const supports = result && value.scope === "didactic_microsequence" ? addedSequenceSupports(value) : [];
    const note = supports.length ? await rememberStudySupports({
      controller: ownerController, courseId: value.courseId, microsequenceId: value.selection.microsequenceId,
      revision: result.courseRevision, references: supports, requestId: createUuid
    }) : { revision: result?.courseRevision };
    await repository.refreshCourses({ explicit: true });
    await repository.loadCourse(value.courseId);
    pendingStudyStructure = null;
    return {
      ...result,
      courseId: value.courseId,
      courseRevision: Number(note.revision || intent.expectedCourseRevision), guidancePending: note.guidancePending,
      project: repository.loadProject()
    };
  };

  editorApp = createCourseStudyApplication({
    courseConversation,
    root: editorRoot,
    repository,
    initialProject: project,
    initialHomeNotice: courseLocalStore.separatedVisitorCache
      ? "Os dados de visitante de uma versão incompatível ficaram preservados neste dispositivo. O Estudo começa sem usar esses dados."
      : "",
    visitor,
    onSaveManualEdit: visitor ? null : saveStudyManualEdit,
    onSaveExplanation: visitor ? null : async (value) => {
      const { courseId, microsequenceId, expectedRevision, explanation } = value;
      const pending = await ownerController.loadPendingMicrosequenceExplanationEdit(courseId, microsequenceId);
      if (pending && (pending.expectedRevision !== expectedRevision ||
          JSON.stringify(pending.explanation) !== JSON.stringify(explanation))) {
        throw new Error("Confirme a edição pendente antes de alterar outro trecho da explicação.");
      }
      const loaded = repository.loadedCourseById.get(courseId);
      if (!pending && (loaded?.revision !== expectedRevision || loaded.readOnly || loaded.stale)) {
        throw new Error("O curso mudou. Releia a explicação antes de salvar.");
      }
      const row = loaded?.rows?.find(item => item.entityType === "microsequence" && item.entityId === microsequenceId);
      const intent = pending ?? { courseId, microsequenceId, expectedRevision, explanation,
        expectedEntityVersion: row?.version, requestId: createUuid() };
      const confirmed = await ownerController.saveMicrosequenceExplanation(intent);
      const note = value.studySupports?.length ? await rememberStudySupports({
        controller: ownerController, courseId, microsequenceId, revision: confirmed.revision,
        references: value.studySupports, chapter: true, requestId: createUuid
      }) : { revision: confirmed.revision };
      const receipt = { ...confirmed, revision: note.revision };
      let reconciled = false;
      try {
        const fresh = await studyController.loadCourseDocument(courseId, { verifiedRevision: receipt.revision });
        if (fresh.revision === receipt.revision && !fresh.stale && !fresh.offline) {
          await repository.loadCourse(courseId, { initialResult: fresh, explicit: true });
          reconciled = true;
        }
      } catch {
        // O recibo é definitivo. A atualização da leitura continua pendente.
      }
      return { courseRevision: receipt.revision, microsequenceVersion: receipt.microsequenceVersion,
        explanation, reconciled, guidancePending: note.guidancePending, requestId: receipt.requestId };
    },
    onSaveAssistedStructure: visitor ? null : saveStudyAssistedStructure,
    studyPanelMemory,
    providerAssistanceSession: courseProviderSession,
    assistanceFetch: createAssistanceFetch(courseApi)
  });
  void courseConversation?.start();
  await editorApp.resumePendingManualEdit?.().catch((error) => {
    console.warn("O rascunho preservado poderá ser inspecionado na próxima conexão.", error);
  });
  if (!visitor) void settings.loadProfile();
  const checkStudyAccess = async () => {
    const result = await repository.checkAccess();
    if (result?.revokedCourseIds?.length) {
      await editorApp?.replaceProject(result.project || repository.loadProject());
    } else {
      editorApp?.refreshRuntimeStatus?.();
    }
  };
  const refreshOnForeground = async () => {
    await checkStudyAccess();
    await courseConversation?.refresh();
    if (synchronizationPreference.get() === "manual") return;
    return refreshVisibleApplication();
  };
  const refreshVisibleApplication = () => refreshStudy();
  let visibleRefreshTimer = null;
  const unsubscribeSynchronizationPreference = synchronizationPreference.subscribe((mode) => {
    courseApi.setReadRecoveryEnabled(mode !== "manual");
    repository.setSynchronizationMode(mode);
    editorApp?.refreshRuntimeStatus?.();
  });
  const cleanupApplication = () => {
    unsubscribeSynchronizationPreference();
    synchronizationPreference.destroy();
    settings.destroy?.();
    if (visibleRefreshTimer !== null) globalThis.clearTimeout(visibleRefreshTimer);
    visibleRefreshTimer = null;
    courseFiles?.destroy();
    courseSharing?.destroy();
    courseConversation?.destroy();
    courseCopyDialog?.destroy();
    editorApp?.destroy?.();
    editorApp = null;
  };
  authenticatedApplicationCleanup = cleanupApplication;
  const scheduleVisibleApplicationRefresh = () => {
    if (document.visibilityState === "hidden") return;
    if (visibleRefreshTimer !== null) globalThis.clearTimeout(visibleRefreshTimer);
    visibleRefreshTimer = globalThis.setTimeout(() => {
      visibleRefreshTimer = null;
      void refreshOnForeground().catch((error) => {
        console.warn("A área atual será atualizada na próxima conexão.", error);
      });
    }, 180);
  };
  editorRoot.addEventListener("aralearn:open-settings", () => settings.open());
  editorRoot.addEventListener("click", (event) => {
    const files = event.target.closest?.("[data-course-files]");
    if (files && courseFiles) return void courseFiles.open(files.dataset.courseId, files.dataset.courseFiles);
    const share = event.target.closest?.("[data-action='share-course']");
    if (share && courseSharing) return void courseSharing.open(share.dataset.courseId);
    const copyAction = event.target?.closest?.("[data-action='copy-course']");
    if (copyAction && courseCopyDialog) {
      void courseCopyDialog.open(copyAction.dataset.courseId);
      return;
    }
    const resolution = event.target?.closest?.("[data-action='resolve-study-sync-conflict']");
    if (resolution) {
      resolution.disabled = true;
      void repository.resolvePersonalStateConflict(resolution.dataset.courseId, {
        resolution: resolution.dataset.resolution,
        expectedConflictId: resolution.dataset.conflictId
      }).then(() => refreshStudy({ explicit: true })).catch((error) => {
        editorApp?.setSynchronizationState?.({ syncError: publicErrorMessage(error,
          "Não foi possível conciliar o progresso. Os dados locais foram preservados.") });
      }).finally(() => { resolution.disabled = false; });
      return;
    }
    if (!event.target?.closest?.("[data-action='synchronize-study']")) return;
    void refreshStudy({ explicit: true }).catch(() => undefined);
  });
  editorRoot.addEventListener("aralearn:open-profile", openProfile);
  editorRoot.addEventListener("aralearn:request-auth", (event) => void requestAuthentication(event.detail || {}));

  lifecycleAbortController = new AbortController();
  lifecycleAbortController.signal.addEventListener("abort", () => {
    if (authenticatedApplicationCleanup !== cleanupApplication) return;
    authenticatedApplicationCleanup = null;
    cleanupApplication();
  }, { once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void bestEffortFlush();
    else scheduleVisibleApplicationRefresh();
  }, { signal: lifecycleAbortController.signal });
  globalThis.addEventListener("focus", scheduleVisibleApplicationRefresh, {
    signal: lifecycleAbortController.signal
  });
  globalThis.addEventListener("pagehide", () => void bestEffortFlush(), {
    signal: lifecycleAbortController.signal
  });
  globalThis.addEventListener("online", () => {
    editorApp?.setOfflineStatus?.(false);
    void refreshOnForeground().catch((error) => {
      console.warn("A atualização da área atual foi adiada.", error);
    });
  }, { signal: lifecycleAbortController.signal });
  globalThis.addEventListener("offline", () => {
    editorApp?.setOfflineStatus?.(true);
  }, { signal: lifecycleAbortController.signal });
  let lastHash = "";
  let navigation = 0;
  async function openDestination() {
    const requested = location.hash;
    const turn = ++navigation;
    if (editorApp.hasPendingManualEdit()) {
      history.replaceState(null, "", location.pathname + location.search + lastHash);
      editorApp.handleBack();
      return;
    }
    closeProfile();
    destinationRoot.hidden = true;
    editorRoot.hidden = false;
    lastHash = requested;
    if (!requested) {
      editorApp.goHome();
      return;
    }
    const destination = parseStudyDestination(requested);
    if (destination) {
      try {
        if (studyRefresh) await studyRefresh;
        if (turn !== navigation || requested !== location.hash || !editorApp) return;
        const course = await repository.loadCourseById(destination.entityPath[0]);
        if (turn !== navigation || requested !== location.hash) return;
        const loadedRevision = repository.loadedCourseById.get(course.id)?.revision;
        const path = resolveStudyDestination(destination, course, loadedRevision);
        if (path && await editorApp.openEntityPath(path, { loadedRevision })) {
          if (destination.target?.kind !== "microsequence_explanation" || editorApp.openExplanation()) return;
        }
      } catch {
        // A ausência de autorização ou de uma revisão nunca seleciona outro curso.
      }
    }
    if (turn !== navigation || requested !== location.hash) return;
    editorRoot.hidden = true;
    destinationRoot.hidden = false;
    renderRouteError(destinationRoot, destination ? "Este conteúdo não está disponível nesta versão ou para esta conta." : undefined);
  }
  globalThis.addEventListener("popstate", () => {
    if (profileOpen) closeProfile();
    else if (history.state?.area === "profile") openProfile();
  }, { signal: lifecycleAbortController.signal });
  globalThis.addEventListener("hashchange", openDestination, { signal: lifecycleAbortController.signal });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !settings.handleBack() && profileOpen) history.back();
  }, { signal: lifecycleAbortController.signal });

  globalThis.AraLearnAndroid = {
    flush: bestEffortFlush,
    handleBackPress() {
      const destination = dispatchApplicationBack({
        closeOverlay: () => settings.handleBack() || courseFiles?.handleBack() || courseSharing?.handleBack() || courseConversation?.handleBack(),
        closeProfile: () => { if (!profileOpen) return false; history.back(); return true; },
        handleStudyBack: () => editorApp?.handleBack?.() === true
      });
      if (destination !== "exit") return true;
      void bestEffortFlush().then(() => globalThis.AndroidHost?.finishApp?.());
      return true;
    }
  };
  if (location.hash) await openDestination();
}

async function start(root) {
  authStore = await AuthSessionStore.open(globalThis.indexedDB);
  watchLocalConnection(authStore);
  const oauthAuthorizationRequest = readOAuthAuthorizationRequest();
  const config = readSupabaseRuntimeConfig();
  if (!config.configured) {
    renderAuthGate({ root, configured: false });
    return;
  }
  const authClient = new SupabaseAuthClient({
    projectUrl: config.projectUrl,
    publishableKey: config.publishableKey,
    sessionStore: authStore
  });
  authClient.onAuthStateChange((event) => {
    if (["SIGNED_OUT_REMOTE", "SESSION_INVALID", "SIGNED_OUT"].includes(event)) {
      void shutDownAuthenticatedRuntime(root);
    }
  });
  const session = await authClient.initialize();
  const returnToStudy = () => replaceWithStudy(parseStudyDestination(location.hash) ? location.hash : "");
  const cancelLogin = async () => {
    const destination = parseStudyDestination(location.hash);
    if (destination) {
      const api = new CourseApiClient({ projectUrl: config.projectUrl,
        publishableKey: config.publishableKey, authClient, visitor: true });
      try {
        const course = await api.getCourse(destination.entityPath[0]);
        if (course?.courseId === destination.entityPath[0] && course.visibility === "public") {
          return replaceWithStudy(buildCourseStudyRoute(destination.entityPath, destination));
        }
      } catch {
        // Sem confirmação pública, volte ao início sem conservar o destino.
      }
    }
    replaceWithStudy();
  };
  if (!session && authClient.sessionInvalidated) {
    await shutDownAuthenticatedRuntime(root);
    return;
  }
  if (!session || authClient.recoveryMode) {
    const loginRequested = new URL(globalThis.location.href).searchParams.get("acesso") === "entrar";
    if (authClient.recoveryMode || oauthAuthorizationRequest.authorizationId || loginRequested) {
      renderAuthGate({ root, authClient, configured: true,
        onAuthenticated: returnToStudy,
        onCancel: oauthAuthorizationRequest.authorizationId ? null : cancelLogin });
      return;
    }
    renderStartupLoading(root);
    courseLocalStore = await CourseLocalStore.open(globalThis.indexedDB, { visitor: true });
    watchLocalConnection(courseLocalStore);
    await renderApplication(root, config, authClient, { visitor: true });
    return;
  }
  if (!session.user?.id) {
    await authClient.clearSession();
    renderAuthGate({ root, authClient, configured: true, onCancel: cancelLogin });
    return;
  }
  activeUserId = session.user.id;
  renderStartupLoading(root);
  updateStartupLoading(root, 36);
  courseLocalStore = await CourseLocalStore.open(globalThis.indexedDB, { userId: activeUserId });
  watchLocalConnection(courseLocalStore);
  const profileController = new CourseController({
    api: new CourseApiClient({ projectUrl: config.projectUrl, publishableKey: config.publishableKey, authClient }),
    store: courseLocalStore
  });
  const profile = await profileController.getPersonProfile();
  if (!profile?.handle) {
    renderPersonHandleOnboarding({ root, controller: profileController,
      onComplete: returnToStudy,
      onSignOut: () => authClient.signOut() });
    return;
  }
  if (oauthAuthorizationRequest.authorizationId) {
    await renderOAuthAuthorizationConsent({
      root,
      authClient,
      authorizationId: oauthAuthorizationRequest.authorizationId
    });
    return;
  }
  if (new URL(globalThis.location.href).searchParams.has("acesso")) {
    const url = new URL(globalThis.location.href);
    url.searchParams.delete("acesso");
    globalThis.history.replaceState(globalThis.history.state, "", url.href);
  }
  await renderApplication(root, config, authClient);
}

const root = document.getElementById("app-root");
if (!root) throw new Error("Elemento raiz não encontrado.");

registerAraLearnServiceWorker().catch((error) => {
  console.warn("O shell offline não pôde ser registrado.", error);
});

start(root).catch((error) => {
  console.error("Falha fatal ao iniciar a UI do AraLearn.", error);
  if (localConnectionRefreshPending || authenticationShutdown) return;
  renderStartupFailure(root, error);
});
