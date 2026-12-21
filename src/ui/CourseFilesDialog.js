import { createCourseAudioPanel } from "./CourseAudioPanel.js";
import { createCourseSourcesPanel } from "./CourseSourcesPanel.js";
import { publicErrorMessage } from "./publicErrorMessage.js";
import { renderUiIcon } from "./renderUiIcons.js";

export function createCourseFilesDialog({ root, controller, onChanged }) {
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = "study-course-files";
  dialog.setAttribute("aria-labelledby", "course-files-title");
  dialog.innerHTML = `<header><h2 id="course-files-title"></h2>
    <button class="icon-ghost" type="button" title="Fechar" aria-label="Fechar">${renderUiIcon("remove-state", "account-settings-action-icon")}</button>
    </header><div></div>`;
  root.append(dialog);
  const host = dialog.querySelector("div");
  let panel = null;
  let generation = 0;
  function destroyPanel() {
    ++generation;
    panel?.destroy();
    panel = null;
    host.replaceChildren();
  }
  function close() {
    if (!dialog.open) return false;
    if (panel?.hasPendingDraft() && !globalThis.confirm("Há alterações pendentes. Fechar sem continuar a edição?")) return true;
    destroyPanel();
    dialog.close();
    return true;
  }
  dialog.querySelector("button").onclick = close;
  dialog.oncancel = event => { event.preventDefault(); close(); };
  return {
    async open(courseId, section) {
      if (dialog.open) return;
      const current = ++generation;
      dialog.querySelector("h2").textContent = section === "audio" ? "Áudio do curso" : "Fontes e arquivos";
      host.textContent = "Abrindo…";
      dialog.showModal();
      try {
        const course = await controller.getCourse(courseId);
        if (generation !== current) return;
        if (course.courseId !== courseId || course.ownership !== "owned" || !course.canEdit || course.stale) {
          throw new Error("A edição exige acesso atual de proprietário.");
        }
        const create = section === "audio" ? createCourseAudioPanel : createCourseSourcesPanel;
        panel = create({ root: host, controller, courseId, courseRevision: course.revision,
          coursePublicFileAccess: course.publicFileAccess, onCourseRevisionChange: onChanged, onClose: close });
        await panel.open();
      } catch (error) {
        if (generation === current) host.textContent = publicErrorMessage(error, "Não foi possível abrir os arquivos do curso.");
      }
    },
    handleBack: close,
    destroy() { destroyPanel(); dialog.remove(); }
  };
}
