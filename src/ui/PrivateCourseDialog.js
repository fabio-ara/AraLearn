import { createUuid, UUID_PATTERN } from "../domain/identifiers.js";
import { publicErrorMessage } from "./publicErrorMessage.js";

const pendingKey = "course.v1.pending-create";

function sameCreatePending(left, right) {
  return Boolean(left && right) &&
    left.requestId === right.requestId &&
    left.title === right.title &&
    left.objective === right.objective &&
    Object.hasOwn(left, "creationGeneration") === Object.hasOwn(right, "creationGeneration") &&
    left.creationGeneration === right.creationGeneration;
}

export function createPrivateCourseDialog({ root, controller, store, onCreated }) {
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = "course-authoring-confirm-dialog course-copy-dialog";
  dialog.setAttribute("aria-labelledby", "private-course-title");
  dialog.innerHTML = `<h2 id="private-course-title">Criar curso privado</h2>
  <form>
    <div class="course-copy-body">
      <div class="course-copy-field">
        <label for="private-course-name">Título</label>
        <input id="private-course-name" name="title" required maxlength="300">
      </div>
      <div class="course-copy-field">
        <label for="private-course-objective">Objetivo</label>
        <textarea id="private-course-objective" name="objective" required maxlength="2000"></textarea>
      </div>
      <div class="course-copy-feedback" aria-live="polite">
        <p role="status">Você poderá continuar o curso pelo assistente.</p>
      </div>
    </div>
    <div class="course-authoring-confirm-actions">
      <button type="button">Fechar</button><button type="submit">Criar curso</button>
    </div>
  </form>`;
  root.append(dialog);
  const form = dialog.querySelector("form");
  const status = dialog.querySelector("[role='status']");
  const submit = dialog.querySelector("[type='submit']");
  const title = form.elements.namedItem("title");
  const objective = form.elements.namedItem("objective");
  let presentedPending = null;
  function close() {
    if (!dialog.open) return false;
    if (!submit.disabled) dialog.close();
    return true;
  }
  function display(pending) {
    presentedPending = pending ?? null;
    title.readOnly = objective.readOnly = Boolean(pending);
    title.value = pending?.title ?? "";
    objective.value = pending?.objective ?? "";
    submit.textContent = pending ? "Confirmar o mesmo pedido" : "Criar curso";
    status.textContent = pending ? "A criação ainda precisa de confirmação." : "Você poderá continuar o curso pelo assistente.";
  }
  dialog.querySelector("[type='button']").onclick = close;
  dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const requestedTitle = title.value.trim();
    const requestedObjective = objective.value.trim();
    if (!requestedTitle || !requestedObjective) {
      status.textContent = "Preencha o título e o objetivo.";
      return;
    }
    submit.disabled = true;
    let command = null;
    try {
      if (presentedPending) {
        const pending = presentedPending;
        const cached = await store.getCache(pendingKey);
        if (!sameCreatePending(pending, cached)) {
          display(pending);
          status.textContent = "O pedido pendente foi removido ou substituído. Feche e reabra para conferir a criação.";
          return;
        }
        // Confirmation keeps the exact command presented in memory and its captured generation.
        command = pending;
      } else {
        const existing = await store.getCache(pendingKey);
        if (existing) {
          display(existing);
          return;
        }
        let creationGeneration;
        try {
          if (typeof controller?.getCourseCreationGeneration !== "function") {
            throw new TypeError("Consulta de autorização de criação indisponível.");
          }
          creationGeneration = await controller.getCourseCreationGeneration();
          if (creationGeneration !== null &&
              (typeof creationGeneration !== "string" || !UUID_PATTERN.test(creationGeneration))) {
            throw new TypeError("Geração de criação de curso inválida.");
          }
        } catch (error) {
          const fallback = "Não foi possível preparar a criação do curso. Nada foi enviado. Tente novamente.";
          status.textContent = publicErrorMessage(error, fallback, { conflict: fallback });
          return;
        }
        const candidate = {
          requestId: createUuid(),
          ...(creationGeneration === null ? {} : { creationGeneration }),
          title: requestedTitle,
          objective: requestedObjective
        };
        command = await store.updateCache(pendingKey, previous => previous ?? candidate);
        if (!sameCreatePending(candidate, command)) {
          display(command);
          return;
        }
      }
      title.readOnly = objective.readOnly = true;
      const course = await controller.createCourse(command);
      if (!UUID_PATTERN.test(course?.courseId)) throw new Error("Aguarde a confirmação da criação.");
      await store.updateCache(pendingKey, prior => prior?.requestId === command.requestId ? null : prior);
      dialog.close();
      await onCreated(course);
    } catch (error) {
      const statusCode = Number(error?.status);
      const staleGeneration = statusCode === 410;
      const definitiveRejection = staleGeneration || statusCode >= 400 && statusCode < 500 &&
        ![408, 425, 429].includes(statusCode) && error?.code !== "course_write_uncertain";
      if (command && definitiveRejection) {
        await store.updateCache(pendingKey, prior => prior?.requestId === command.requestId ? null : prior);
        presentedPending = null;
        title.readOnly = objective.readOnly = false;
        submit.textContent = "Criar curso";
      } else if (command) display(command);
      status.textContent = staleGeneration
        ? "O pedido anterior expirou. Revise os dados e inicie uma nova criação."
        : publicErrorMessage(error, "Não foi possível confirmar a criação. Tente de novo com o mesmo pedido.");
    } finally {
      submit.disabled = false;
    }
  };
  return {
    async open() {
      if (dialog.open) return;
      try { display(await store.getCache(pendingKey)); }
      catch {
        status.textContent = "Não foi possível conferir a criação pendente neste dispositivo.";
        submit.disabled = true;
      }
      dialog.showModal();
    },
    handleBack: close,
    destroy: () => dialog.remove()
  };
}
