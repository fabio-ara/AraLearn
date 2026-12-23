import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { courseDesignFixture } from "../helpers/courseDesignFixture.js";

const fixture = JSON.parse(fs.readFileSync(
  new URL("../fixtures/package/project-minimal.json", import.meta.url),
  "utf8"
));
const styles = [
  "/styles-tokens.css",
  "/styles-shell-baseline.css",
  "/styles.css",
  "/study-edit.css"
];

async function mountStudy(page, { savedView = "course", projectValue = fixture, unitSources = false } = {}) {
  await page.goto("/");
  await page.setContent('<!doctype html><html lang="pt-BR"><head><meta name="viewport" ' +
    'content="width=device-width,initial-scale=1">' +
    styles.map((href) => `<link rel="stylesheet" href="${href}">`).join("") +
    '</head><body><div id="study-root"></div></body></html>');
  await page.evaluate(async ({ project, savedView, configuration, unitSources }) => {
    const { createCourseStudyApplication } = await import(
      "/src/study/CourseStudyApplication.js"
    );
    const course = project.courses[0];
    const moduleValue = course.modules[0];
    const lesson = moduleValue.lessons[0];
    const microsequence = lesson.microsequences[0];
    const studyUnit = microsequence.studyUnits[0];
    let canonicalProject = structuredClone(project);
    let revision = 7;
    let navigation = {
      selectedCourseId: course.id,
      positions: {
        [course.id]: savedView === "microsequence"
          ? {
              view: "microsequence",
              entityPath: [
                course.id,
                moduleValue.id,
                lesson.id,
                microsequence.id,
                studyUnit.id
              ],
              microsequenceMode: "play"
            }
          : {
              view: "course",
              entityPath: [course.id, moduleValue.id, lesson.id, microsequence.id, studyUnit.id],
              microsequenceMode: "play"
            }
      }
    };
    const progress = { version: 1, lessons: {} };
    const repository = {
      loadProgress: () => structuredClone(progress),
      loadCourseSummaries: () => [{
        courseId: course.id,
        revision,
        ownership: "owned",
        canEdit: true,
        canDerive: false,
        moduleCount: course.modules.length,
        lessonCount: moduleValue.lessons.length,
        studyUnitCount: microsequence.studyUnits.length,
        completedStudyUnitCount: 0,
        availableOffline: true
      }],
      loadAnnotationsForPath: () => [],
      loadRuntimeStatus: () => ({}),
      loadReviewItems: () => [],
      hasMoreReviewItems: () => false,
      loadStudyNavigation: () => structuredClone(navigation),
      saveStudyNavigation: async (value) => {
        navigation = {
          ...navigation,
          selectedCourseId: value.selectedCourseId,
          positions: value.position
            ? { ...navigation.positions, [value.selectedCourseId]: value.position }
            : navigation.positions
        };
      },
      loadCourse: async () => structuredClone(canonicalProject),
      loadProject: () => structuredClone(canonicalProject),
      loadAssistanceConfiguration: async (courseId, { scope }) => {
        const result = structuredClone(configuration);
        const path = [...result.scopeContext.ancestors, result.scopeContext.current];
        const index = path.findIndex(({ kind, ref }) => kind === scope.kind && ref === scope.ref);
        if (courseId !== result.courseId || index < 0) throw new Error("Escopo da fixture ausente.");
        result.courseRevision = revision;
        result.scopeContext.current = path[index];
        result.scopeContext.ancestors = path.slice(0, index);
        if (!["study_unit", "didactic_microsequence"].includes(scope.kind)) result.targetPlanItems = null;
        return result;
      },
      refreshCourseOfflineAvailability: async () => true,
      loadStudyUnitCompositionContext: () => ({
        courseRevision: revision,
        studyUnitVersion: 3,
        didacticMicrosequenceId: microsequence.id
      }),
      ...(unitSources ? {
        loadStudyUnitCitations: async (reference) => ({
          contract: "aralearn.course-study-citations.v2",
          bibliographyStyle: "abnt-2025",
          courseId: reference.courseId,
          courseRevision: revision,
          studyUnitId: reference.studyUnitId,
          citations: [{
            linkId: "vinculo-sintetico-unidade", sourceRevision: 1, kind: "document",
            authors: [], publicationDate: null, identifier: null, language: null,
            bibliographic: (await import("/src/domain/courseSources.js")).createEmptyCourseSourceBibliographicMetadata(),
            citationMode: "manual", relation: "informed_by", roles: ["recommended_reading"],
            occurrences: [], attachments: [],
            sourceId: "fonte-sintetica-unidade",
            title: "Fonte sintética da unidade",
            citationText: "Fonte sintética citada pela unidade.",
            url: null, editionOrVersion: null, anchors: []
          }]
        })
      } : {}),
      isStudyUnitMarkedForReview: () => false,
      setStudyUnitCompleted: async () => true,
      loadCourseSummariesFromCache: () => []
    };
    const saveStructure = async ({ proposedProject }) => {
      canonicalProject = structuredClone(proposedProject);
      revision += 1;
      return { courseId: course.id, courseRevision: revision, project: canonicalProject };
    };
    const saveUnit = async ({ studyUnit: changed }) => ({
      courseId: course.id,
      courseRevision: ++revision,
      studyUnitId: changed.id,
      studyUnitVersion: 4,
      studyUnit: structuredClone(changed),
      reconciled: true,
      project: canonicalProject
    });
    globalThis.__studyApp = createCourseStudyApplication({
      root: document.querySelector("#study-root"),
      repository,
      initialProject: canonicalProject,
      onSaveManualEdit: saveUnit,
      onSaveAssistedStructure: saveStructure
    });
  }, { project: projectValue, savedView, unitSources, configuration: courseDesignFixture({
    courseId: projectValue.courses[0].id,
    moduleId: projectValue.courses[0].modules[0].id,
    lessonId: projectValue.courses[0].modules[0].lessons[0].id,
    microsequenceId: projectValue.courses[0].modules[0].lessons[0].microsequences[0].id,
    studyUnitId: projectValue.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0].id
  }, { revision: 7 }) });
}

async function capture(page, name) {
  if (process.env.ARALEARN_CAPTURE_152 !== "1") return;
  const directory = path.resolve("..", "AraLearn_private", "evidence", "152");
  fs.mkdirSync(directory, { recursive: true });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelectorAll(".screen-content").forEach((node) => {
      node.scrollTop = 0;
      node.scrollLeft = 0;
    });
  });
  await page.screenshot({ path: path.join(directory, `${name}.png`), fullPage: true });
}

function modeButton(page, name) {
  return page.locator(".study-mode-actions").getByRole("button", { name });
}

function readDockGeometry(page) {
  return page.evaluate(() => {
    const dock = document.querySelector(".study-reader-footer, .study-manual-edit-dock");
    const content = document.querySelector(".card-sheet-content").getBoundingClientRect();
    const context = document.querySelector(".study-reader-context").getBoundingClientRect();
    const title = document.querySelector(".study-reader-course-title").getBoundingClientRect();
    const dockRect = dock.getBoundingClientRect();
    return { contextTop: context.top, contextBottom: context.bottom, contextHeight: context.height,
      titleLeft: title.left, titleWidth: title.width, titleCenter: title.left + title.width / 2,
      contentTop: content.top, contentBottom: content.bottom, contentWidth: content.width,
      contentLeft: content.left, dockTop: dockRect.top, dockBottom: dockRect.bottom,
      dockLeft: dockRect.left, dockWidth: dockRect.width, dockHeight: dockRect.height, viewport: innerHeight,
      buttons: [...document.querySelectorAll(".study-next-wrap .study-usual-actions > button, .study-manual-edit-dock button")]
        .map(button => { const rect = button.getBoundingClientRect();
          return { action: button.dataset.action, top: rect.top, bottom: rect.bottom, height: rect.height }; }),
      pageOverflow: document.documentElement.scrollWidth - innerWidth };
  });
}

// Entrar e sair da edição não move a área de leitura nem altera altura, largura e
// alinhamento do dock; os controles ficam na mesma linha, sem deslocamento vertical.
function expectDockGeometryPreserved(width, { viewing, editing, returned }) {
  const spread = (values) => Math.max(...values) - Math.min(...values);
  for (const [state, snapshot] of [["leitura", viewing], ["edição", editing], ["retorno", returned]]) {
    expect(snapshot.buttons.length, `${width}/${state}: controles do rodapé`).toBeGreaterThan(0);
  }
  const controls = [viewing, editing, returned].flatMap((state) => state.buttons);
  expect(spread(controls.map((button) => button.top)), `${width}: topo dos controles`).toBeLessThanOrEqual(1);
  expect(spread(controls.map((button) => button.bottom)), `${width}: base dos controles`).toBeLessThanOrEqual(1);
  expect(spread(controls.map((button) => button.height)), `${width}: altura dos controles`).toBeLessThanOrEqual(1);
  for (const [state, snapshot] of [["edição", editing], ["retorno", returned]]) {
    for (const [property, label] of [["contextTop", "topo do cabeçalho"], ["contextBottom", "base do cabeçalho"],
      ["contextHeight", "altura do cabeçalho"],
      ["titleLeft", "esquerda do título"], ["titleWidth", "largura do título"], ["titleCenter", "centro do título"],
      ["contentTop", "topo da leitura"], ["contentBottom", "base da leitura"],
      ["contentLeft", "esquerda da leitura"], ["contentWidth", "largura da leitura"],
      ["dockTop", "topo do dock"], ["dockBottom", "base do dock"], ["dockLeft", "esquerda do dock"],
      ["dockWidth", "largura do dock"], ["dockHeight", "altura do dock"]]) {
      expect(Math.abs(snapshot[property] - viewing[property]), `${width}/${state}: ${label}`).toBeLessThanOrEqual(1);
    }
    expect(snapshot.dockBottom, `${width}/${state}: dock dentro da tela`).toBeLessThanOrEqual(snapshot.viewport + 1);
    expect(snapshot.dockTop, `${width}/${state}: leitura não sobrepõe o dock`).toBeGreaterThanOrEqual(snapshot.contentBottom - 1);
    expect(snapshot.pageOverflow, `${width}/${state}: página contida`).toBeLessThanOrEqual(1);
  }
}

test("jornada por cliques mantém voltar e modos contextuais distintos", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page, { savedView: "course" });
  const homeGeometry = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    };
    return {
      topbar: box(".home-topbar"),
      productSwitch: box(".home-product-switch"),
      selector: box(".home-course-selector-card")
    };
  });
  expect(Math.abs(homeGeometry.topbar.left - homeGeometry.productSwitch.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(homeGeometry.topbar.right - homeGeometry.productSwitch.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(homeGeometry.selector.left - homeGeometry.productSwitch.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(homeGeometry.selector.right - homeGeometry.productSwitch.right)).toBeLessThanOrEqual(1);
  await capture(page, "390-home");

  await page.locator("[data-action='open-course']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Fixture Minimal");
  await expect(modeButton(page, "Visualizar")).toHaveAttribute("aria-pressed", "true");
  await expect(modeButton(page, "Editar")).toBeVisible();
  await capture(page, "390-curso");
  await modeButton(page, "Editar").click();
  await page.locator("[data-study-structure-field='title']").fill("");
  await page.locator("[data-action='save-study-structure']").click();
  await expect(page.getByRole("alert")).toContainText("Título e objetivo são obrigatórios");
  await expect(page.locator("[data-study-structure-field='title']")).toBeFocused();
  await page.locator("[data-study-structure-field='title']").fill("Fixture contextual");
  await page.locator("[data-study-structure-field='goal']").fill(
    "Validar metadados e composição pelo modo contextual."
  );
  await page.locator("[data-action='save-study-structure']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText(
    "Fixture contextual"
  );

  await page.locator("[data-action='open-module']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Módulo");
  await modeButton(page, "Editar").click();
  await expect(page.locator(".study-structure-editor")).toBeVisible();
  await page.locator("[data-study-structure-field='title']").fill("Módulo contextual");
  await page.locator("[data-action='save-study-structure']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Módulo contextual");

  await page.locator("[data-action='open-lesson']").click();
  await expect(modeButton(page, "Assistência por IA")).toBeVisible();
  await capture(page, "390-licao");
  await modeButton(page, "Assistência por IA").click();
  const lessonSelectionDock = page.locator(".study-assistance-selection-dock");
  await expect(lessonSelectionDock.getByRole("button", { name: "Abrir Edição com IA" })).toBeVisible();
  expect(await lessonSelectionDock.evaluate((dock) => ({
    dockOverflow: dock.scrollWidth - dock.clientWidth,
    actionOverflow: dock.querySelector("[data-action='start-assistance-chat']").scrollWidth -
      dock.querySelector("[data-action='start-assistance-chat']").clientWidth
  }))).toEqual({ dockOverflow: 0, actionOverflow: 0 });
  await page.locator("[data-action='start-assistance-chat']").click();
  await page.locator("[data-course-assistance]").getByRole("dialog")
    .getByRole("button", { name: "Fechar" }).click();
  await expect(modeButton(page, "Assistência por IA")).toBeFocused();
  await page.locator("[data-action='open-microsequence']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Regra central");
  await expect(modeButton(page, "Editar")).toBeVisible();
  await capture(page, "390-microssequencia");
  await modeButton(page, "Assistência por IA").click();
  await page.locator("[data-action='start-assistance-chat']").click();
  await page.locator("[data-course-assistance]").getByRole("dialog")
    .getByRole("button", { name: "Fechar" }).click();
  await expect(modeButton(page, "Assistência por IA")).toBeFocused();
  await page.locator("[data-action='open-study-unit']").first().click();
  await expect(modeButton(page, "Assistência por IA")).toBeVisible();
  const modeGeometry = await page.locator(".study-mode-button").evaluateAll((buttons) =>
    buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height, center: rect.top + rect.height / 2 };
    })
  );
  expect(new Set(modeGeometry.map(({ width }) => width)).size).toBe(1);
  expect(new Set(modeGeometry.map(({ height }) => height)).size).toBe(1);
  expect(Math.max(...modeGeometry.map(({ center }) => center)) -
    Math.min(...modeGeometry.map(({ center }) => center))).toBeLessThanOrEqual(1);
  const unitRightEdges = await page.evaluate(() => ({
    account: document.querySelector('[data-action="open-settings"]')
      .getBoundingClientRect().right,
    card: document.querySelector(".workbench-surface").getBoundingClientRect().right
  }));
  expect(Math.abs(unitRightEdges.account - unitRightEdges.card)).toBeLessThanOrEqual(1);
  await capture(page, "390-unidade-visualizar");

  const overflow = await page.evaluate(() => {
    const main = document.querySelector(".microsequence-workbench-screen > .screen-content");
    const card = document.querySelector(".study-stage");
    const content = document.querySelector(".card-sheet-content");
    return {
      mainOverflowY: getComputedStyle(main).overflowY,
      cardOverflowY: getComputedStyle(card).overflowY,
      contentOverflowY: getComputedStyle(content).overflowY,
      mainScrollable: main.scrollHeight > main.clientHeight,
      cardScrollable: card.scrollHeight > card.clientHeight
    };
  });
  expect(overflow.mainOverflowY).toBe("hidden");
  expect(overflow.cardOverflowY).toBe("hidden");
  expect(overflow.contentOverflowY).toBe("auto");
  expect(overflow.cardScrollable).toBe(false);

  await modeButton(page, "Assistência por IA").click();
  await expect(page.locator("[data-action='start-assistance-chat']")).toHaveCount(0);
  const assistanceDialog = page.locator("[data-course-assistance]").getByRole("dialog");
  await expect(assistanceDialog).toBeVisible();
  await capture(page, "390-unidade-assistencia");
  await assistanceDialog.getByRole("button", { name: "Fechar" }).click();

  await modeButton(page, "Editar").click();
  await expect(page.locator("[data-study-manual-title]")).toHaveCount(0);
  await page.locator(".study-manual-title-target").click();
  await expect(page.locator("[data-study-manual-title]")).toBeVisible();
  const editTopbar = await page.evaluate(() => {
    const bounds = (selector) => {
      const node = document.querySelector(selector);
      const rect = node.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        visible: getComputedStyle(node).visibility !== "hidden" && rect.width > 0 && rect.height > 0
      };
    };
    return {
      back: bounds("[data-action='go-back']"),
      modes: bounds(".study-mode-actions"),
      viewport: innerWidth
    };
  });
  expect(editTopbar.back.visible).toBe(true);
  expect(editTopbar.back.left).toBeGreaterThanOrEqual(0);
  expect(editTopbar.modes.right).toBeLessThanOrEqual(editTopbar.viewport);
  await capture(page, "390-unidade-editar");
  await modeButton(page, "Visualizar").click();

  await page.locator("[data-action='go-back']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Regra central");
  await expect(page.locator("[data-action='open-study-unit']").first()).toBeFocused();
  await page.locator("[data-action='go-back']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Lição");
  await expect(page.locator("[data-action='open-microsequence']")).toBeFocused();
  await page.locator("[data-action='go-back']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Módulo contextual");
  await expect(page.locator("[data-action='open-lesson']")).toBeFocused();
  await page.locator("[data-action='go-back']").click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Fixture contextual");
  await expect(page.locator("[data-action='open-module']")).toBeFocused();
  await page.locator("[data-action='go-back']").click();
  await expect(page.locator("[data-action='open-course']")).toBeFocused();

});

test("topbar cotidiana oferece Voltar e Home", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page, { savedView: "course" });
  await page.locator("[data-action='open-course']").click();
  await page.locator("[data-action='open-module']").click();

  await expect(page.locator("[data-action='go-back']")).toBeVisible();
  await expect(page.locator("[data-action='go-home']")).toBeVisible();

  await page.locator("[data-action='go-home']").click();
  await expect(page.locator("[data-action='open-course']")).toBeVisible();
});

test("topbar cotidiana não mantém ação permanente ao pai", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page, { savedView: "course" });
  await page.locator("[data-action='open-course']").click();
  await page.locator("[data-action='open-module']").click();
  await expect(page.locator("[data-action='go-up']")).toHaveCount(0);
});

test("títulos de Curso não recebem sufixo textual de propriedade", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.setContent('<!doctype html><html lang="pt-BR"><body><main id="study-root"></main></body></html>');
  await page.evaluate(async (project) => {
    const { renderHomeScreen } = await import("/src/ui/renderHomeScreen.js");
    const base = project.courses[0];
    const courses = [
      { ...structuredClone(base), id: "owned-course", title: "Curso homônimo" },
      { ...structuredClone(base), id: "shared-course", title: "Curso homônimo" },
      { ...structuredClone(base), id: "copy-course", title: "Curso homônimo" }
    ];
    document.querySelector("#study-root").innerHTML = renderHomeScreen({
      project: { ...project, courses },
      progress: { version: 1, lessons: {} },
      selectedCourseId: courses[0].id,
      editorSupport: {
        coursePermissionsById: {
          [courses[0].id]: { ownership: "owned", canEdit: true },
          [courses[1].id]: { ownership: "shared", canEdit: false, canCopy: true },
          [courses[2].id]: {
            ownership: "owned", canEdit: true, canCopy: true
          }
        }
      }
    });
  }, fixture);
  const labels = await page.locator("select[aria-label='Selecionar curso'] option")
    .allTextContents();
  expect(labels).toHaveLength(3);
  labels.forEach((label) => {
    expect(label).not.toMatch(/· (?:Seu Curso|Compartilhado com você|Sua cópia)/u);
  });
  expect(labels).toEqual([
    "Curso homônimo · opção 1",
    "Curso homônimo · opção 2",
    "Curso homônimo · opção 3"
  ]);
  expect(await page.locator("select[aria-label='Selecionar curso'] option")
    .evaluateAll((options) => options.map((option) => option.getAttribute("aria-label"))))
    .toEqual([
      "Curso homônimo, Curso próprio, opção 1",
      "Curso homônimo, Curso compartilhado, opção 2",
      "Curso homônimo, Curso próprio, opção 3"
    ]);
});

test("trocar Visualizar e Editar preserva topbar e rolagem", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page, { savedView: "course" });
  await page.locator("[data-action='open-course']").click();
  await page.locator("[data-action='open-module']").click();
  await page.locator("[data-action='open-lesson']").click();
  await page.locator("[data-action='open-microsequence']").click();
  await page.locator("[data-action='open-study-unit']").first().click();

  const geometry = () => page.evaluate(() => {
    const rect = document.querySelector(".navigation-topbar").getBoundingClientRect();
    const scroller = document.querySelector(".screen-content");
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      scrollTop: scroller.scrollTop
    };
  });
  await page.locator(".screen-content").evaluate((node) => {
    node.scrollTop = Math.min(40, Math.max(0, node.scrollHeight - node.clientHeight));
  });
  const before = await geometry();
  await modeButton(page, "Editar").click();
  expect(await geometry()).toEqual(before);
  await modeButton(page, "Visualizar").click();
  expect(await geometry()).toEqual(before);
});

test("trocar Visualizar e Editar preserva foco no modo acionado", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page, { savedView: "course" });
  await page.locator("[data-action='open-course']").click();
  await page.locator("[data-action='open-module']").click();
  await page.locator("[data-action='open-lesson']").click();
  await page.locator("[data-action='open-microsequence']").click();
  await page.locator("[data-action='open-study-unit']").first().click();
  await modeButton(page, "Editar").click();
  await expect(modeButton(page, "Editar")).toBeFocused();
});

test("Unidade curta e longa usam a altura útil com um único scroller e dock estável", async ({ page }) => {
  const openUnit = async () => {
    await page.locator("[data-action='open-course']").click();
    await page.locator("[data-action='open-module']").click();
    await page.locator("[data-action='open-lesson']").click();
    await page.locator("[data-action='open-microsequence']").click();
    await page.locator("[data-action='open-study-unit']").first().click();
  };
  const geometry = () => page.evaluate(() => {
    const bounds = (selector) => {
      const node = document.querySelector(selector);
      const rect = node.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        overflowY: getComputedStyle(node).overflowY,
        scrollable: node.scrollHeight > node.clientHeight + 1
      };
    };
    return {
      viewport: innerHeight,
      documentFits: document.documentElement.scrollHeight <= innerHeight + 1,
      screen: bounds(".microsequence-workbench-screen"),
      main: bounds(".microsequence-generator-screen"),
      content: bounds(".card-sheet-content"),
      stage: bounds(".study-stage"),
      dock: bounds(".study-reader-footer"),
      verticalScrollers: [...document.querySelectorAll(".microsequence-workbench-screen *")]
        .filter((node) => {
          const overflow = getComputedStyle(node).overflowY;
          return ["auto", "scroll"].includes(overflow) &&
            node.scrollHeight > node.clientHeight + 1;
        })
        .map((node) => node.className)
    };
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page);
  await openUnit();
  const short = await geometry();
  expect(short.documentFits).toBe(true);
  expect(short.main.overflowY).toBe("hidden");
  expect(short.stage.overflowY).toBe("hidden");
  expect(short.dock.bottom).toBeLessThanOrEqual(short.viewport + 1);

  const longProject = structuredClone(fixture);
  const longUnit = longProject.courses[0].modules[0].lessons[0]
    .microsequences[0].studyUnits[0];
  longUnit.title = "Título extenso da Unidade ".repeat(12).slice(0, 300);
  longUnit.content[0].data.text = `Conteúdo longo. ${"Linha de leitura contínua. ".repeat(180)}`;
  await mountStudy(page, { projectValue: longProject });
  await openUnit();
  const long = await geometry();
  expect(long.documentFits).toBe(true);
  expect(long.main.scrollable).toBe(false);
  expect(long.stage.scrollable).toBe(false);
  expect(long.content.overflowY).toBe("auto");
  expect(long.content.scrollable).toBe(true);
  expect(long.verticalScrollers).toEqual(["card-sheet-content"]);
  expect(Math.abs(long.dock.top - short.dock.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(long.dock.bottom - short.dock.bottom)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 390, height: 640 });
  const compact = await geometry();
  expect(compact.documentFits).toBe(true);
  expect(compact.dock.bottom).toBeLessThanOrEqual(compact.viewport + 1);
});

test("Abrir ignora a Unidade salva, mostra os Módulos e volta ao controle de origem", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mountStudy(page, { savedView: "microsequence" });
  const open = page.locator("[data-action='open-course']");
  await expect(open).toHaveAccessibleName("Abrir Fixture Minimal");
  await expect(open).toHaveText("");
  await expect(open.locator("svg")).toHaveCount(1);
  await open.click();
  await expect(page.locator("[data-study-destination-heading]")).toContainText("Fixture Minimal");
  await expect(page.locator("[data-action='open-module']")).toBeVisible();
  await expect(page.locator(".runtime-card-title")).toHaveCount(0);
  await page.locator("[data-action='go-back']").click();
  await expect(page.locator("[data-action='open-course']")).toBeFocused();
  await capture(page, "1280-home-retorno");
});

test("avisos da Home preservam dimensões e entram no fluxo sem sobrepor o Curso", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page);
  const geometry = await page.evaluate(async (project) => {
    const { renderHomeScreen } = await import("/src/ui/renderHomeScreen.js");
    const course = project.courses[0];
    const root = document.querySelector("#study-root");
    const input = {
      project,
      progress: { version: 1, lessons: {} },
      selectedCourseId: course.id,
      editorSupport: {
        coursePermissionsById: {
          [course.id]: { ownership: "owned", canEdit: true, availableOffline: true }
        }
      }
    };
    const bounds = () => {
      const card = document.querySelector(".home-course-selector-card").getBoundingClientRect();
      const preview = document.querySelector(".home-course-selector-preview").getBoundingClientRect();
      return {
        card: [card.top, card.left, card.width, card.height],
        preview: [preview.top, preview.left, preview.width, preview.height]
      };
    };
    root.innerHTML = renderHomeScreen(input);
    const before = bounds();
    root.innerHTML = renderHomeScreen({
      ...input,
      homeNotice: "Seu acesso ao Curso selecionado foi encerrado."
    });
    const after = bounds();
    const feedback = document.querySelector(".study-home-feedback-layer").getBoundingClientRect();
    return {
      before,
      after,
      feedbackBottom: feedback.bottom,
      feedbackPosition: getComputedStyle(
        document.querySelector(".study-home-feedback-layer")
      ).position
    };
  }, fixture);

  for (const key of ["card", "preview"]) {
    expect(geometry.after[key].slice(1)).toEqual(geometry.before[key].slice(1));
    expect(geometry.after[key][0]).toBeGreaterThan(geometry.before[key][0]);
  }
  expect(geometry.after.preview[0] - geometry.after.card[0])
    .toBe(geometry.before.preview[0] - geometry.before.card[0]);
  expect(geometry.feedbackBottom).toBeLessThanOrEqual(geometry.after.card[0]);
  expect(geometry.feedbackPosition).not.toBe("fixed");
  expect(geometry.feedbackPosition).not.toBe("absolute");
  await expect(page.getByText("Seu acesso ao Curso selecionado foi encerrado."))
    .toBeVisible();
});

test("níveis e cards compartilham tipografia e a Unidade preserva a descrição inteira", async ({ page }) => {
  const longProject = structuredClone(fixture);
  const marker = "MARCADOR-FINAL-DA-DESCRIÇÃO";
  const microsequence = longProject.courses[0].modules[0].lessons[0].microsequences[0];
  const unit = longProject.courses[0].modules[0].lessons[0]
    .microsequences[0].studyUnits[0];
  unit.content[0].data.text = `${"Descrição integral da Unidade. ".repeat(32)}${marker}`;
  const longDescription = unit.content[0].data.text;
  microsequence.goal = longDescription;
  await page.setViewportSize({ width: 390, height: 844 });
  await mountStudy(page, { projectValue: longProject });

  for (const step of [
    ["Curso", "Módulos", "open-course"],
    ["Módulo", "Lições", "open-module"],
    ["Lição", "Microssequências didáticas", "open-lesson"],
    ["Microssequência", "Unidades de estudo", "open-microsequence"]
  ]) {
    await page.locator(`[data-action='${step[2]}']`).first().click();
    await expect(page.locator(".entity-level-heading")).toHaveText(step[0]);
    const sectionHeading = page.getByRole("heading", { name: step[1], exact: true });
    await expect(sectionHeading).toBeVisible();
    const geometry = await page.evaluate((childHeading) => {
      const level = document.querySelector(".entity-level-heading");
      const child = [...document.querySelectorAll(".section-heading")]
        .find((node) => node.textContent.trim() === childHeading);
      const parentTitle = document.querySelector(".entity-summary-card .card-title");
      const parentDescription = document.querySelector(".entity-summary-card .card-subtitle");
      const childTitle = document.querySelector(".navigation-list-card .card-title");
      const childDescription = document.querySelector(".navigation-list-card .card-subtitle");
      const card = document.querySelector(".navigation-list-card");
      const scroller = card.querySelector(".navigation-main");
      const summaryScroller = document.querySelector(".entity-summary-main");
      const parentTitleRect = parentTitle.getBoundingClientRect();
      const parentDescriptionRect = parentDescription.getBoundingClientRect();
      return {
        textAlignment: [getComputedStyle(level).textAlign, getComputedStyle(child).textAlign],
        titleSize: [getComputedStyle(parentTitle).fontSize, getComputedStyle(childTitle).fontSize],
        titleWeights: [parentTitle, childTitle].map(node => getComputedStyle(node).fontWeight),
        bodyWeights: [parentDescription, childDescription].map(node => getComputedStyle(node).fontWeight),
        bodyLeading: [parentDescription, childDescription].map(node => getComputedStyle(node).lineHeight),
        descriptionSize: [
          getComputedStyle(parentDescription).fontSize,
          getComputedStyle(childDescription).fontSize
        ],
        titleDescriptionGap: parentDescriptionRect.top - parentTitleRect.bottom,
        cardHeight: card.getBoundingClientRect().height,
        scrollerOverflow: getComputedStyle(scroller).overflowY,
        scrollerOverscroll: getComputedStyle(scroller).overscrollBehaviorY,
        titleOutsideScroller: !scroller.contains(childTitle),
        footerOutsideScroller: !scroller.contains(card.querySelector(".navigation-actions")) &&
          !scroller.contains(card.querySelector(".progress-meta")),
        summaryOverflow: getComputedStyle(summaryScroller).overflowY,
        summaryOverscroll: getComputedStyle(summaryScroller).overscrollBehaviorY,
        summaryTitleOutside: !summaryScroller.contains(parentTitle)
      };
    }, step[1]);
    expect(geometry.textAlignment, step[0]).toEqual(["center", "center"]);
    expect(new Set(geometry.titleSize).size, step[0]).toBe(1);
    expect(new Set(geometry.descriptionSize).size, step[0]).toBe(1);
    expect(geometry.titleWeights, step[0]).toEqual(["600", "600"]);
    expect(geometry.bodyWeights, step[0]).toEqual(["400", "400"]);
    expect(new Set(geometry.bodyLeading).size, step[0]).toBe(1);
    expect(geometry.titleDescriptionGap, step[0]).toBeGreaterThanOrEqual(8);
    expect(geometry.cardHeight, step[0]).toBeGreaterThanOrEqual(220);
    expect(geometry.cardHeight, step[0]).toBeLessThanOrEqual(240);
    expect(geometry.scrollerOverflow, step[0]).toBe("auto");
    expect(geometry.scrollerOverscroll, step[0]).toBe("auto");
    expect(geometry.titleOutsideScroller, step[0]).toBe(true);
    expect(geometry.footerOutsideScroller, step[0]).toBe(true);
    expect(geometry.summaryOverflow, step[0]).toBe("auto");
    expect(geometry.summaryOverscroll, step[0]).toBe("auto");
    expect(geometry.summaryTitleOutside, step[0]).toBe(true);
  }

  const unitCard = page.locator(".navigation-list-card").first();
  await expect(unitCard).toContainText(marker);
  const readCardOffsets = (locator) => locator.evaluate(card => {
    const scroller = card.querySelector(".navigation-main, .entity-summary-main");
    const cardRect = card.getBoundingClientRect();
    const title = card.querySelector(".card-title").getBoundingClientRect();
    const action = card.querySelector(".navigation-actions .open-mini")?.getBoundingClientRect();
    return {
      titleTop: title.top - cardRect.top,
      actionBottom: action ? action.bottom - cardRect.top : null,
      scrollable: scroller.scrollHeight > scroller.clientHeight + 1
    };
  });
  const cardBefore = await readCardOffsets(unitCard);
  expect(cardBefore.scrollable, "descrição longa da Unidade").toBe(true);
  const unitScroller = unitCard.locator(".navigation-main");
  await unitScroller.focus();
  await page.keyboard.press("End");
  await expect.poll(() => unitScroller.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  const cardAfter = await readCardOffsets(unitCard);
  expect(Math.abs(cardAfter.titleTop - cardBefore.titleTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(cardAfter.actionBottom - cardBefore.actionBottom)).toBeLessThanOrEqual(1);
  expect(await unitCard.locator(".card-subtitle").evaluate((node) => ({
    overflow: getComputedStyle(node).overflow,
    scrollFits: node.scrollHeight <= node.clientHeight + 1
  }))).toEqual({ overflow: "visible", scrollFits: true });

  const summaryCard = page.locator(".entity-summary-card");
  const summaryBefore = await readCardOffsets(summaryCard);
  expect(summaryBefore.scrollable, "descrição longa do resumo").toBe(true);
  const summaryScroller = summaryCard.locator(".entity-summary-main");
  await summaryScroller.focus();
  await page.keyboard.press("End");
  await expect.poll(() => summaryScroller.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  const summaryAfter = await readCardOffsets(summaryCard);
  expect(Math.abs(summaryAfter.titleTop - summaryBefore.titleTop)).toBeLessThanOrEqual(1);
});

test("Home e toolbar preservam responsividade, tema e alvos de toque", async ({ page }, testInfo) => {
  for (const [width, colorScheme] of [[360, "light"], [390, "dark"], [430, "light"], [1280, "dark"]]) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 800 });
    await mountStudy(page, { savedView: "course" });
    await page.evaluate((mode) => {
      document.documentElement.dataset.colorMode = mode;
    }, colorScheme);
    const home = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const top = rect(".home-topbar");
      const product = rect(".home-product-switch");
      const card = rect(".home-course-selector-card");
      return {
        edges: [top.left, top.right, product.left, product.right, card.left, card.right],
        scrollWidth: document.documentElement.scrollWidth,
        viewport: innerWidth
      };
    });
    expect(new Set(home.edges.map((value) => Math.round(value))).size).toBe(2);
    expect(home.scrollWidth).toBeLessThanOrEqual(home.viewport);

    await page.locator("[data-action='open-course']").click();
    await page.locator("[data-action='open-module']").click();
    await page.locator("[data-action='open-lesson']").click();
    const assertTopbarFits = async (label) => {
      const topbar = await page.evaluate(() => {
      const bar = document.querySelector(".navigation-topbar").getBoundingClientRect();
      const heading = document.querySelector(".topbar-heading").getBoundingClientRect();
      const actions = document.querySelector(".lesson-top-actions").getBoundingClientRect();
      const back = document.querySelector("[data-action='go-back']").getBoundingClientRect();
      const home = document.querySelector("[data-action='go-home']").getBoundingClientRect();
      const sync = document.querySelector(".study-runtime-status-control").getBoundingClientRect();
      const account = document.querySelector("[data-action='open-settings']").getBoundingClientRect();
      const buttons = [...document.querySelectorAll(".study-mode-button")]
        .map((button) => button.getBoundingClientRect());
      const controls = [back, home, sync, account, ...buttons];
      return {
        barFits: bar.left >= 0 && bar.right <= innerWidth,
        controlsFit: controls.every(({ left, right }) =>
          left >= 0 && right <= innerWidth),
        documentFits: document.documentElement.scrollWidth <= innerWidth,
        overlap: Math.max(0, heading.right - actions.left),
        buttonWidths: controls.map(({ width: value }) => Math.round(value)),
        buttonHeights: controls.map(({ height: value }) => Math.round(value))
      };
      });
      expect(topbar.barFits, label).toBe(true);
      expect(topbar.controlsFit, label).toBe(true);
      expect(topbar.documentFits, label).toBe(true);
      expect(topbar.overlap, label).toBe(0);
      expect(new Set(topbar.buttonWidths).size, label).toBe(1);
      expect(new Set(topbar.buttonHeights).size, label).toBe(1);
      expect(topbar.buttonWidths[0], label).toBe(44);
      expect(topbar.buttonHeights[0], label).toBe(44);
    };
    await assertTopbarFits("Lição");
    await page.locator("[data-action='open-microsequence']").click();
    await assertTopbarFits("Microssequência");
    await page.locator("[data-action='open-study-unit']").first().click();
    await assertTopbarFits("Unidade");
    const runtimeDock = await page.evaluate(() => {
      const dock = document.querySelector(".study-next-wrap").getBoundingClientRect();
      const next = document.querySelector(".study-continue-btn").getBoundingClientRect();
      const nextStyle = getComputedStyle(document.querySelector(".study-continue-btn"));
      const controls = [...document.querySelectorAll(".study-next-wrap .study-usual-actions > button")];
      const buttons = controls.map((button) => button.getBoundingClientRect());
      return {
        display: nextStyle.display,
        tap: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tap")),
        fitsDock: next.left >= dock.left && next.right <= dock.right + 1,
        fitsViewport: next.left >= 0 && next.right <= innerWidth,
        singleLine: next.height <= 48,
        documentFits: document.documentElement.scrollWidth <= innerWidth,
        actions: controls.map(button => button.dataset.action),
        buttonWidths: buttons.map(({ width: value }) => Math.round(value)),
        buttonHeights: buttons.map(({ height: value }) => Math.round(value))
      };
    });
    expect(runtimeDock.display, `Runtime ${width}px`).toBe("flex");
    expect(runtimeDock.fitsDock, `Runtime ${width}px`).toBe(true);
    expect(runtimeDock.fitsViewport, `Runtime ${width}px`).toBe(true);
    expect(runtimeDock.singleLine, `Runtime ${width}px`).toBe(true);
    expect(runtimeDock.documentFits, `Runtime ${width}px`).toBe(true);
    expect(runtimeDock.actions, `Runtime ${width}px`).toEqual([
      "open-explanation", "open-observation", "toggle-review", "previous-study-unit", "next-study-unit"
    ]);
    // O leitor é icon-only: os cinco controles usam o alvo padrão de toque, sem largura
    // extra herdada do rótulo visível que a Explicação chegou a exibir.
    expect(runtimeDock.tap, `Runtime ${width}px · alvo padrão`).toBe(44);
    runtimeDock.buttonWidths.forEach((controlWidth, index) => {
      expect(Math.abs(controlWidth - runtimeDock.tap), `Runtime ${width}px · ${runtimeDock.actions[index]} largura`).toBeLessThanOrEqual(1);
    });
    runtimeDock.buttonHeights.forEach((controlHeight, index) => {
      expect(Math.abs(controlHeight - runtimeDock.tap), `Runtime ${width}px · ${runtimeDock.actions[index]} altura`).toBeLessThanOrEqual(1);
    });
    const explanationControl = page.locator("[data-action='open-explanation']");
    await expect(explanationControl).toHaveAccessibleName("Explicação");
    // O leitor é icon-only: o controle não tem texto visível e conserva o próprio ícone,
    // mantendo nome acessível e dica por title.
    await expect(explanationControl).toHaveText("");
    await expect(explanationControl.locator("svg")).toHaveCount(1);
    await expect(explanationControl).toHaveAttribute("title", "Explicação");
    await explanationControl.focus();
    await expect(explanationControl).toBeFocused();
    // Geometria preservada ao entrar e sair da edição: a área de leitura e o rodapé
    // mantêm altura, largura e alinhamento no mesmo viewport.
    const viewing = await readDockGeometry(page);
    if (width === 360) await page.screenshot({ path: testInfo.outputPath("study-dock-leitura-360.png") });
    await page.locator("[data-action='study-manual-edit']").click();
    await expect(page.locator(".study-manual-edit-dock")).toBeVisible();
    const editing = await readDockGeometry(page);
    if (width === 360) await page.screenshot({ path: testInfo.outputPath("study-dock-edicao-360.png") });
    await page.locator("[data-action='study-manual-cancel']").click();
    await expect(page.locator(".study-reader-footer")).toBeVisible();
    const returned = await readDockGeometry(page);
    if (width === 360) await page.screenshot({ path: testInfo.outputPath("study-dock-retorno-360.png") });
    expectDockGeometryPreserved(width, { viewing, editing, returned });
  }
});

// O rodapé estreito passa a duas linhas quando os seis alvos de 44px e os vãos de
// 4px não cabem na coluna de leitura: 6*44 + 5*4 = 284, e a coluna mede viewport - 46
// (274 em 320). A última largura que quebra é 329; 330 já cabe em uma linha. A edição
// precisa reservar o mesmo footprint para a área de leitura não mudar de altura.
for (const width of [320, 329, 330]) test(`rodapé e edição preservam a geometria da leitura em ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 800 });
  await mountStudy(page, { savedView: "course" });
  for (const action of ["open-course", "open-module", "open-lesson", "open-microsequence"]) {
    await page.locator(`[data-action='${action}']`).click();
  }
  await page.locator("[data-action='open-study-unit']").first().click();
  const tap = await page.evaluate(() => Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--tap")
  ));
  const viewing = await readDockGeometry(page);
  await page.screenshot({ path: testInfo.outputPath(`study-dock-leitura-${width}.png`) });
  expect(viewing.dockHeight >= 2 * tap ? 2 : 1, `${width}: linhas do rodapé de leitura`)
    .toBe(width <= 329 ? 2 : 1);
  await page.locator("[data-action='study-manual-edit']").click();
  await expect(page.locator(".study-manual-edit-dock")).toBeVisible();
  const editing = await readDockGeometry(page);
  await page.screenshot({ path: testInfo.outputPath(`study-dock-edicao-${width}.png`) });
  await page.locator("[data-action='study-manual-cancel']").click();
  await expect(page.locator(".study-reader-footer")).toBeVisible();
  const returned = await readDockGeometry(page);
  await page.screenshot({ path: testInfo.outputPath(`study-dock-retorno-${width}.png`) });
  expectDockGeometryPreserved(width, { viewing, editing, returned });
});

// O controle "Fontes da unidade" chega com a leitura assíncrona das citações e não
// aparece durante a edição. O cabeçalho precisa manter a altura nos dois casos para a
// área de leitura não se deslocar ao entrar e sair da edição — com fontes e sem fontes.
for (const width of [320, 360, 1100]) for (const unitSources of [false, true]) test(
  `cabeçalho ${unitSources ? "com" : "sem"} fontes preserva a geometria em ${width}px`,
  async ({ page }, testInfo) => {
    const label = unitSources ? "fontes" : "sem-fontes";
    await page.setViewportSize({ width, height: 900 });
    await mountStudy(page, { savedView: "course", unitSources });
    for (const action of ["open-course", "open-module", "open-lesson", "open-microsequence"]) {
      await page.locator(`[data-action='${action}']`).click();
    }
    await page.locator("[data-action='open-study-unit']").first().click();
    const sources = page.locator("[data-action='open-unit-sources']");
    if (unitSources) {
      // A citação chega depois da primeira abertura: só medir com o controle presente.
      await expect(sources).toBeVisible();
    } else {
      await expect(sources).toHaveCount(0);
    }
    const viewing = await readDockGeometry(page);
    await page.screenshot({ path: testInfo.outputPath(`header-leitura-${width}-${label}.png`) });
    await page.locator("[data-action='study-manual-edit']").click();
    await expect(page.locator(".study-manual-edit-dock")).toBeVisible();
    await expect(sources).toHaveCount(0);
    const editing = await readDockGeometry(page);
    await page.screenshot({ path: testInfo.outputPath(`header-edicao-${width}-${label}.png`) });
    await page.locator("[data-action='study-manual-cancel']").click();
    await expect(page.locator(".study-reader-footer")).toBeVisible();
    const returned = await readDockGeometry(page);
    await page.screenshot({ path: testInfo.outputPath(`header-retorno-${width}-${label}.png`) });
    expectDockGeometryPreserved(width, { viewing, editing, returned });
    if (unitSources) {
      // Abrir e fechar Fontes continua correto e devolve a mesma geometria de leitura.
      await expect(sources).toBeVisible();
      await sources.click();
      const closeSources = page.getByRole("button", { name: "Fechar fontes" });
      await expect(closeSources).toBeVisible();
      await closeSources.click();
      await expect(closeSources).toBeHidden();
      const afterClose = await readDockGeometry(page);
      for (const [property, labelText] of [["contextTop", "topo do cabeçalho"], ["contextHeight", "altura do cabeçalho"],
        ["contentTop", "topo da leitura"], ["dockTop", "topo do dock"], ["dockHeight", "altura do dock"]]) {
        expect(Math.abs(afterClose[property] - viewing[property]), `${width}: ${labelText} após fechar Fontes`)
          .toBeLessThanOrEqual(1);
      }
    }
  });

for (const width of [390, 430]) test(`modos de estudo centralizados com assistência distinta em ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 850 }); await mountStudy(page);
  for (const action of ["open-course", "open-module", "open-lesson", "open-microsequence", "open-study-unit"]) {
    await page.locator(`[data-action=${action}]`).first().click();
    const modes = page.locator(".study-mode-actions");
    if (await modes.count()) {
      const alignment = await modes.evaluate(n => { const a = n.getBoundingClientRect(); const b = n.parentElement.getBoundingClientRect(); return Math.abs(a.x + a.width / 2 - b.x - b.width / 2); });
      expect(alignment).toBeLessThanOrEqual(1);
      await expect(modes.getByRole("button", { name: "Visualizar", exact: true })).toBeVisible();
    }
  }
  const assist = await modeButton(page, "Assistência por IA").locator("svg").innerHTML();
  const observations = await page.locator("[data-action=open-observation] svg").innerHTML();
  expect(assist).not.toBe(observations);
  await page.screenshot({ path: info.outputPath(`study-modes-${width}.png`) });
});

test.describe("opções compactas da lacuna", () => {
  test.use({ isMobile: false, hasTouch: true, viewport: { width: 430, height: 900 } });

  test("clique mantido preserva a geometria e preenche a lacuna com opções quase ocupando a linha", async ({ page }, info) => {
    const projectValue = structuredClone(fixture);
    const unit = projectValue.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0];
    unit.title = "Prática: programa, interface e kernel";
    unit.role = "practice";
    unit.content = [{ id: "gap-body", package: "aralearn.resource.paragraph", version: "1.0.0", data: {
      text: "O editor executa no espaço de usuário; uma interface leva a solicitação; o kernel coordena o armazenamento."
    } }];
    unit.response = { id: "gap-response", package: "aralearn.response.gap", version: "1.0.0", data: {
      blanks: [
        { id: "space", answer: "espaço de usuário", distractors: ["bootloader", "firmware"] },
        { id: "interface", answer: "interface", distractors: ["acesso irrestrito"] },
        { id: "kernel", answer: "kernel", distractors: ["editor"] }
      ].map(blank => ({ ...blank, targetInstanceId: "gap-body", targetPath: "text", responseMode: "choice" }))
    } };
    unit.feedback = [];
    await mountStudy(page, { savedView: "microsequence", projectValue });
    for (const action of ["open-course", "open-module", "open-lesson", "open-microsequence", "open-study-unit"]) {
      await page.locator(`[data-action='${action}']`).first().click();
    }
    await page.evaluate(() => { document.documentElement.dataset.colorMode = "dark"; });
    const gaps = page.locator("[data-action='text-gap-open-choice']");
    for (const [index, value] of [[1, "acesso irrestrito"], [2, "kernel"]]) {
      await gaps.nth(index).click();
      await page.locator(`[data-text-gap-value='${value}']`).click();
    }
    await gaps.first().click();
    const row = page.locator(".token-options");
    const rowWidths = await row.evaluate(node => ({
      available: node.clientWidth,
      occupied: [...node.children].reduce((sum, option) => sum + option.getBoundingClientRect().width, 0) +
        (node.children.length - 1) * parseFloat(getComputedStyle(node).columnGap)
    }));
    // Exercise a real narrow viewport: no fixture override repairs the product's layout.
    await page.setViewportSize({ width: Math.round(430 - rowWidths.available + rowWidths.occupied + 8), height: 900 });
    const geometry = () => row.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      return {
        x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
        clientWidth: node.clientWidth, clientHeight: node.clientHeight,
        scrollWidth: node.scrollWidth, scrollHeight: node.scrollHeight,
        options: [...node.children].map(option => {
          const rect = option.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        })
      };
    });
    const before = await geometry();
    expect(new Set(before.options.map(({ y }) => y)).size).toBe(1);
    for (const option of before.options) {
      expect(option.width).toBeGreaterThanOrEqual(44);
      expect(option.height).toBeGreaterThanOrEqual(44);
    }
    const appearance = await page.evaluate(() => {
      const label = document.querySelector(".token-option-label");
      const filled = document.querySelector("[data-action='text-gap-open-choice'][data-complete-blank-index='2']");
      const properties = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "borderWidth", "borderStyle", "borderRadius", "backgroundColor", "padding"];
      const styles = node => Object.fromEntries(properties.map(property => [property, getComputedStyle(node)[property]]));
      return {
        label: styles(label),
        filled: styles(filled),
        labelClass: label.className,
        labelHeight: label.getBoundingClientRect().height,
        filledHeight: filled.getBoundingClientRect().height
      };
    });
    for (const property of ["fontFamily", "fontSize", "fontWeight", "lineHeight"]) {
      expect(appearance.label[property]).toBe(appearance.filled[property]);
    }
    expect(appearance.labelClass).not.toMatch(/runtime-text-gap-blank/u);
    expect(appearance.labelHeight).toBeLessThan(44);
    expect(appearance.filledHeight).toBeLessThan(44);
    const occupied = before.options.reduce((sum, option) => sum + option.width, 0) + 8;
    expect(before.clientWidth - occupied).toBeGreaterThanOrEqual(0);
    expect(before.clientWidth - occupied).toBeLessThanOrEqual(12);
    const choice = page.locator("[data-text-gap-value='espaço de usuário']");
    const box = await choice.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    let pressed;
    try {
      // A human press lasts beyond the old 50ms transform transition.
      await page.waitForTimeout(150);
      pressed = await geometry();
      await page.screenshot({ path: info.outputPath("gap-option-pressed.png") });
    } finally {
      await page.mouse.up();
    }
    expect(pressed).toEqual(before);
    await expect(gaps.first()).toHaveText("espaço de usuário");
    await expect(gaps.nth(1)).toHaveText("acesso irrestrito");
    await expect(gaps.nth(2)).toHaveText("kernel");
    await expect(row).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("gap-option-filled.png") });
    await gaps.nth(1).click();
    await gaps.nth(1).click();
    await page.locator("[data-text-gap-value='interface']").click();
    await page.locator("[data-action='next-study-unit']").click();
    await expect(page.locator(".runtime-card-title")).toHaveText("Complete");
  });
});
