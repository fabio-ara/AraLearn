import { test, expect } from "@playwright/test";
import path from "node:path";

async function prepare(page) {
  const root = process.cwd();
  await page.route("**/main.js", route => route.fulfill({
    contentType: "application/javascript", body: ""
  }));
  for (const file of ["styles.css", "styles-shell-baseline.css", "styles-tokens.css", "study-dialogs.css"]) {
    await page.route(`**/${file}`, route => route.fulfill({
      contentType: "text/css", path: path.join(root, "public", file)
    }));
  }
  await page.route("**/tests/fixtures/package/project-minimal.json", route => route.fulfill({
    contentType: "application/json", path: path.join(root, "tests/fixtures/package/project-minimal.json")
  }));
  await page.goto("/");
}

async function expectIconOnly(locator, label, { title = label, danger = false, icons = 1 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  await expect(locator).toHaveAttribute("aria-label", label);
  await expect(locator).toHaveAttribute("title", title);
  await expect(locator).toHaveText("");
  await expect(locator.locator("svg")).toHaveCount(icons);
  await expect(locator).toBeVisible();
  const hit = await locator.evaluate(node => {
    const box = node.getBoundingClientRect();
    const center = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      height: Math.round(box.height),
      width: Math.round(box.width),
      centered: Boolean(center && center.closest("button") === node)
    };
  });
  expect(hit.height).toBeGreaterThanOrEqual(24);
  expect(hit.width).toBeGreaterThanOrEqual(24);
  expect(hit.centered).toBe(true);
  if (danger) await expect(locator).toHaveClass(/is-danger/u);
}

test("D001/O035: docks do Estudo salvam, descartam e voltam por ícone nomeado em 390", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const mount = (patch) => page.evaluate(async (manualEditorPatch) => {
    const { renderCourseStudyScreen } = await import("/src/study/CourseStudyScreen.js");
    const project = await (await fetch("/tests/fixtures/package/project-minimal.json")).json();
    const course = project.courses[0];
    const moduleValue = course.modules[0];
    const lesson = moduleValue.lessons[0];
    const microsequence = lesson.microsequences[0];
    const studyUnit = microsequence.studyUnits[0];
    document.body.innerHTML = '<main id="action-residue-root">' + renderCourseStudyScreen({
      project,
      view: "study_unit",
      selection: {
        courseId: course.id, moduleId: moduleValue.id, lessonId: lesson.id,
        microsequenceId: microsequence.id, studyUnitId: studyUnit.id, studyUnitIndex: 0
      },
      course, moduleValue, lesson, microsequence, studyUnit,
      progress: { version: 1, lessons: {} },
      coursePermissionsById: {},
      manualEditor: {
        enabled: true, editing: true, saving: false, targetId: "study_unit",
        draft: { pathValues: {} }, ...manualEditorPatch
      }
    }) + "</main>";
  }, patch);

  await mount({ discardArmed: true, error: "A gravação pode ter sido concluída." });
  await expectIconOnly(page.locator("[data-action='study-manual-discard-unknown']"),
    "Descartar rascunho com resultado incerto", { title: "Descartar rascunho" });

  await mount({ editing: false, assistance: { draft: { scope: "study_unit", summary: "Mudança preparada" } } });
  await expectIconOnly(page.locator("[data-action='save-assistance-draft']"), "Salvar proposta");
});
