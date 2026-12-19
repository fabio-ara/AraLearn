import { createUuid, UUID_PATTERN } from "../domain/identifiers.js";
import { publicErrorMessage } from "./publicErrorMessage.js";

const pendingKey = "course.v1.pending-create";

export function createPrivateCourseDialog({ root, controller, store, onCreated }) {
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = "course-authoring-confirm-dialog course-copy-dialog";
  dialog.setAttribute("aria-labelledby", "private-course-title");
  dialog.innerHTML = `<form class="course-copy-body">
    <h2 id="private-course-title">Criar curso privado</h2>
    <label class="course-copy-field">Título<input name="title" required maxlength="300"></label>
    <label class="course-copy-field">Objetivo<textarea name="objective" required maxlength="2000"></textarea></label>
    <p role="status">Você poderá continuar o curso pelo assistente.</p>
    <div class="course-authoring-confirm-actions">
      <button type="button">Fechar</button><button type="submit">Criar curso</button>
    </div></form>`;
  root.append(dialog);
  const form = dialog.querySelector("form");
  const status = dialog.querySelector("[role='status']");
  const submit = dialog.querySelector("[type='submit']");
  const title = form.elements.namedItem("title");
  const objective = form.elements.namedItem("objective");
  function close() {
    if (!dialog.open) return false;
    if (!submit.disabled) dialog.close();
    return true;
  }
  function display(pending) {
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
    if (!title.value.trim() || !objective.value.trim()) {
      status.textContent = "Preencha o título e o objetivo.";
      return;
    }
    submit.disabled = true;
    let command = null;
    try {
      command = await store.updateCache(pendingKey, previous => previous ?? {
        requestId: createUuid(), title: title.value.trim(), objective: objective.value.trim()
      });
      if (command.title !== title.value.trim() || command.objective !== objective.value.trim()) {
        display(command);
        return;
      }
      title.readOnly = objective.readOnly = true;
      const course = await controller.createCourse(command);
      if (!UUID_PATTERN.test(course?.courseId)) throw new Error("Aguarde a confirmação da criação.");
      await store.updateCache(pendingKey, prior => prior?.requestId === command.requestId ? null : prior);
      dialog.close();
      await onCreated(course);
    } catch (error) {
      if (command && error.status >= 400 && error.status < 500 &&
          ![408, 425, 429].includes(error.status) && error.code !== "course_write_uncertain") {
        await store.updateCache(pendingKey, prior => prior?.requestId === command.requestId ? null : prior);
        title.readOnly = objective.readOnly = false;
      } else if (command) display(command);
      status.textContent = publicErrorMessage(error, "Não foi possível confirmar a criação. Tente de novo com o mesmo pedido.");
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
