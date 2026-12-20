import { createCourseCopyRequestIdentity, normalizeCourseCopyRequest, sameCourseCopyRequest } from "../domain/courseCopy.js";
import { UUID_PATTERN } from "../domain/identifiers.js";
import { renderUiIcon } from "./renderUiIcons.js";
import { publicErrorMessage } from "./publicErrorMessage.js";

const escapeHtml = value => String(value ?? "").replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function createCourseCopyDialog({ root, controller, onCopied }) {
  const documentValue = root?.ownerDocument;
  if (!documentValue || typeof controller?.copyCourse !== "function" || typeof onCopied !== "function") {
    throw new TypeError("Diálogo de cópia inválido.");
  }
  const dialog = documentValue.createElement("dialog");
  dialog.className = "course-authoring-confirm-dialog course-copy-dialog";
  dialog.setAttribute("aria-labelledby", "course-copy-title");
  dialog.setAttribute("aria-describedby", "course-copy-description");
  root.append(dialog);
  let epoch = 0;
  let opener = null;
  let state = {};
  const render = () => {
    const ready = state.source || state.pending;
    const copyActionLabel = state.busy ? "Confirmando…" : state.pending ? "Repetir pedido" : "Criar cópia";
    dialog.innerHTML = '<h2 id="course-copy-title">Copiar curso</h2>' +
      '<form data-course-copy-form><div class="course-copy-body">' +
      '<p id="course-copy-description">Uma cópia privada do curso, sem progresso ou observações.</p>' +
      '<div class="course-copy-field">' +
        '<label for="course-copy-name">Título da cópia</label>' +
        `<input id="course-copy-name" name="title" maxlength="300" required autocomplete="off"` +
        ` value="${escapeHtml(state.title)}"${!ready || state.pending || state.busy ? " disabled" : ""}></div>` +
        '<div class="course-copy-feedback" aria-live="polite">' +
        (state.loading ? '<p role="status">Conferindo o curso…</p>' : "") +
        (state.failure ? `<p role="alert">${escapeHtml(state.failure)}</p>` : "") +
        '</div></div>' +
        '<div class="course-authoring-confirm-actions">' +
        `<button type="button" data-copy-close aria-label="Cancelar" title="Cancelar"${state.busy ? " disabled" : ""}>${renderUiIcon("remove-state", "course-authoring-button-icon")}</button>` +
        (ready ? `<button type="submit" class="is-primary" aria-label="${copyActionLabel}" title="${copyActionLabel}"${state.busy ? " disabled" : ""}>` +
        `${renderUiIcon(state.pending ? "rotate" : "copy", "course-authoring-button-icon")}</button></div></form>` :
        `<button type="button" data-copy-reload aria-label="Conferir novamente" title="Conferir novamente"${state.loading ? " disabled" : ""}>${renderUiIcon("rotate", "course-authoring-button-icon")}</button></div></form>`);
  };
  const close = () => {
    if (state.busy) return;
    epoch += 1;
    dialog.close();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  const open = async sourceCourseId => {
    if (state.busy) return;
    const current = ++epoch;
    if (!dialog.open) opener = documentValue.activeElement;
    state = { sourceCourseId, loading: true, busy: false, failure: "", source: null, pending: null, title: "" };
    render();
    if (!dialog.open) dialog.showModal();
    try {
      const pending = await controller.loadPendingCourseCopy(sourceCourseId);
      if (epoch !== current) return;
      if (pending) {
        state.pending = pending;
        state.title = pending.title;
      } else {
        const source = await controller.loadCourseCopySource(sourceCourseId);
        if (epoch !== current) return;
        if (source?.courseId !== sourceCourseId || source.canCopy !== true ||
            source.offline === true || source.stale === true || !Number.isSafeInteger(source.revision)) {
          throw new TypeError("Este curso não está autorizado para cópia. Acesso de leitura não concede essa permissão.");
        }
        state.source = source;
        state.title = [...`${source.title} — cópia`].slice(0, 300).join("");
      }
    } catch (error) {
      if (epoch === current) state.failure = publicErrorMessage(error, "Não foi possível conferir a permissão para copiar.");
    } finally {
      if (epoch === current) {
        state.loading = false; render();
        (dialog.querySelector("input:not(:disabled)") || dialog.querySelector("button"))?.focus();
      }
    }
  };
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  dialog.addEventListener("click", event => {
    if (event.target.closest("[data-copy-close]")) close();
    if (event.target.closest("[data-copy-reload]")) void open(state.sourceCourseId);
  });
  dialog.addEventListener("input", event => {
    if (event.target.name === "title") state.title = event.target.value;
  });
  dialog.addEventListener("submit", event => {
    event.preventDefault();
    if (state.busy || state.loading || !state.source && !state.pending) return;
    const current = epoch;
    let pendingRequest = state.pending;
    let provisional = null;
    if (!pendingRequest) {
      try {
        provisional = normalizeCourseCopyRequest({
          sourceCourseId: state.sourceCourseId, expectedSourceRevision: state.source.revision,
          title: state.title, confirmed: true, ...createCourseCopyRequestIdentity()
        });
      } catch (error) { state.failure = publicErrorMessage(error, "Revise o título da cópia."); render(); return; }
    }
    state.busy = true; state.failure = ""; render();
    const submitRequest = request => {
      void controller.copyCourse(request).then(result => {
        state.busy = false;
        close();
        onCopied(result.course);
      }, async error => {
        const staleGeneration = Number(error?.status) === 410;
        state.failure = staleGeneration
          ? "O pedido de cópia anterior expirou. Confira o curso e inicie uma nova cópia."
          : publicErrorMessage(error, "Cópia não confirmada. Tente novamente.");
        if (staleGeneration) {
          // A stale generation request is obsolete; a new copy must be started
          // from a fresh permission/source read and a new request identity.
          state.pending = null;
          state.source = null;
        } else {
          // The controller clears only a definitive rejection. An uncertain response
          // retains its original identity across this dialog and application reloads.
          try { state.pending = await controller.loadPendingCourseCopy(request.sourceCourseId); }
          catch { state.pending = request; }
          if (!state.pending) state.source = null;
        }
        state.busy = false; render();
        dialog.querySelector(staleGeneration ? "button[data-copy-reload]" : "button[type=submit]")?.focus();
      });
    };
    if (pendingRequest) {
      void (async () => {
        const presented = pendingRequest;
        let cached;
        try { cached = await controller.loadPendingCourseCopy(presented.sourceCourseId); }
        catch { cached = null; }
        if (epoch !== current) return;
        if (!sameCourseCopyRequest(presented, cached)) {
          state.failure = "O pedido de cópia pendente foi removido ou substituído. Feche e reabra para conferir o estado atual.";
          state.busy = false; render();
          dialog.querySelector("button[type=submit]")?.focus();
          return;
        }
        submitRequest(presented);
      })();
      return;
    }
    void (async () => {
      let request;
      try {
        if (typeof controller.getCourseCreationGeneration !== "function") {
          throw new TypeError("Consulta de autorização de criação indisponível.");
        }
        const creationGeneration = await controller.getCourseCreationGeneration();
        if (creationGeneration !== null &&
            (typeof creationGeneration !== "string" || !UUID_PATTERN.test(creationGeneration))) {
          throw new TypeError("Geração de criação de curso inválida.");
        }
        request = creationGeneration === null ? provisional
          : normalizeCourseCopyRequest({ ...provisional, creationGeneration });
      } catch (error) {
        if (epoch !== current) return;
        const fallback = "Não foi possível preparar a cópia do curso. Nada foi enviado. Tente novamente.";
        state.failure = publicErrorMessage(error, fallback, { conflict: fallback });
        state.busy = false; render();
        dialog.querySelector("button[type=submit]")?.focus();
        return;
      }
      if (epoch !== current) return;
      submitRequest(request);
    })();
  });
  return { open, close, destroy() { epoch += 1; dialog.remove(); } };
}
