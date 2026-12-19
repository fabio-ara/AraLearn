import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import { renderAuthGate } from "../../src/ui/AuthGate.js";
import {
  renderCourseStudyScreen
} from "../../src/study/CourseStudyScreen.js";

const projectFixture = JSON.parse(await readFile(
  new URL("../fixtures/package/project-minimal.json", import.meta.url), "utf8"
));

function visibleButtonText(markup) {
  return markup
    .replace(/<svg[\s\S]*?<\/svg>/gu, "")
    .replace(/<span class="(?:visually-hidden|course-authoring-visually-hidden)">[\s\S]*?<\/span>/gu, "")
    .replace(/<[^>]*>/gu, "")
    .trim();
}

function buttonMarkup(html, selector) {
  const markup = String(html).match(
    new RegExp(`<button[^>]*${selector}[^>]*>[\\s\\S]*?<\\/button>`, "u")
  )?.[0];
  assert.ok(markup, `botão ausente para ${selector}`);
  return markup;
}

function assertIconOnlyAction(markup, label, { danger = false, title = label } = {}) {
  assert.ok(markup.startsWith("<button"), markup);
  assert.match(markup, new RegExp(`aria-label="${label}"`, "u"), markup);
  assert.match(markup, new RegExp(`title="${title}"`, "u"), markup);
  assert.equal(visibleButtonText(markup), "", markup);
  assert.doesNotMatch(markup, /visually-hidden/u, markup);
  assert.equal((markup.match(/<svg/gu) || []).length, 1, markup);
  assert.equal(danger, /is-danger/u.test(markup), markup);
}

test("D001/O035: docks do Estudo salvam, descartam e voltam por ícone nomeado", () => {
  const course = projectFixture.courses[0];
  const moduleValue = course.modules[0];
  const lesson = moduleValue.lessons[0];
  const microsequence = lesson.microsequences[0];
  const studyUnit = microsequence.studyUnits[0];
  const common = {
    project: projectFixture,
    view: "study_unit",
    selection: {
      courseId: course.id,
      moduleId: moduleValue.id,
      lessonId: lesson.id,
      microsequenceId: microsequence.id,
      studyUnitId: studyUnit.id,
      studyUnitIndex: 0
    },
    course,
    moduleValue,
    lesson,
    microsequence,
    studyUnit,
    progress: { version: 1, lessons: {} },
    coursePermissionsById: {}
  };

  const discardArmed = renderCourseStudyScreen({
    ...common,
    manualEditor: {
      enabled: true,
      editing: true,
      saving: false,
      discardArmed: true,
      error: "A gravação pode ter sido concluída.",
      targetId: "study_unit",
      draft: { pathValues: { title: "Título revisado" } }
    }
  });
  assertIconOnlyAction(
    buttonMarkup(discardArmed, `data-action="study-manual-discard-unknown"`),
    "Descartar rascunho com resultado incerto", { title: "Descartar rascunho" }
  );

  const proposal = renderCourseStudyScreen({
    ...common,
    manualEditor: {
      enabled: true,
      editing: false,
      saving: false,
      targetId: "study_unit",
      draft: { pathValues: {} },
      assistance: { draft: { scope: "study_unit", summary: "Mudança preparada" } }
    }
  });
  assertIconOnlyAction(
    buttonMarkup(proposal, `data-action="save-assistance-draft"`), "Salvar proposta"
  );
  assert.doesNotMatch(proposal, /Salvando…<\/span>/u);

});

test("P001/D001: entrada de acesso permanece icon-only com nome acessível", () => {
  const root = {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => []
  };
  renderAuthGate({ root, configured: false });
  const buttons = [...root.innerHTML.matchAll(/<button\b[\s\S]*?<\/button>/gu)].map(match => match[0]);
  assert.ok(buttons.length >= 2);
  for (const markup of buttons) {
    assert.match(markup, /aria-label="[^"]+"/u, markup);
    assert.match(markup, /title="[^"]+"/u, markup);
    assert.equal(visibleButtonText(markup), "", markup);
    assert.ok((markup.match(/<svg/gu) || []).length >= 1, markup);
  }
});
