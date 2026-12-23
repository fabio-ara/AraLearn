import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const project = JSON.parse(await readFile(new URL("../fixtures/package/project-minimal.json", import.meta.url), "utf8"));
const mainSource = await readFile(new URL("../../public/main.js", import.meta.url), "utf8");
const settingsModule = mainSource.slice(0, mainSource.indexOf('const root = document.getElementById("app-root");')) + "\nexport { renderSettings };";

async function mount(page, theme) {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/settings-geometry.js", route => route.fulfill({ contentType: "application/javascript", body: settingsModule }));
  await page.goto("/");
  await page.evaluate(async ({ project, theme }) => {
    document.documentElement.dataset.colorMode = theme;
    document.body.innerHTML = '<div id="app-root"><div id="aralearn-editor-root"><div class="app-shell"></div></div><div id="settings-root"></div></div>';
    const { renderCourseStudyScreen } = await import("/src/study/CourseStudyScreen.js");
    const { renderSettings } = await import("/settings-geometry.js");
    const { createStudyTools, renderStudyToolActions } = await import("/src/study/studyTools.js");
    window.renderFrameProbe = (view, long, reviewQueueOpen = false, editing = false) => {
      window.frameTools?.destroy();
      if (!document.querySelector(".app-shell")) document.querySelector("#aralearn-editor-root").innerHTML = '<div class="app-shell"></div>';
      const source = structuredClone(project);
      const course = source.courses[0], moduleValue = course.modules[0], lesson = moduleValue.lessons[0];
      const microsequence = lesson.microsequences[0], studyUnit = microsequence.studyUnits[0];
      const title = long ? "Título completo com palavras que ocupam várias linhas e devem permanecer disponíveis. ".repeat(3) : "Título";
      const goal = long ? "Descrição integral: conhecimento, explicação e exemplos permanecem disponíveis por rolagem. ".repeat(28) + "FIM DA DESCRIÇÃO" : "Descrição.";
      course.title = moduleValue.title = lesson.title = microsequence.title = studyUnit.title = title;
      course.goal = moduleValue.guide.goal = lesson.guide.goal = microsequence.goal = goal;
      studyUnit.content = [{ id: "paragraph", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: goal } }];
      studyUnit.response = null; studyUnit.feedback = [];
      const html = renderCourseStudyScreen({ project: source, view, course, moduleValue, lesson, microsequence, studyUnit,
        structuralEditor: { enabled: editing, editing, saving: false, label: "Curso", fields: { title, goal },
          selectedChildId: view === "course" ? moduleValue.id : view === "module" ? lesson.id : microsequence.id },
        selection: { studyUnitIndex: 0 }, progress: { version: 1, lessons: {} }, coursePermissionsById: {},
        reviewQueueOpen, reviewItems: [{ title: "Rever unidade", context: "Contexto", entityPath: [course.id,moduleValue.id,lesson.id,microsequence.id,studyUnit.id] }] });
      document.querySelector(".app-shell").innerHTML = html;
      window.frameUnit = studyUnit;
      window.openToolProbe = (longTool) => {
        window.frameTools?.destroy();
        studyUnit.content = [{ id: "calculator", package: "aralearn.resource.calculator", version: "1.0.0", data: {
          title: "Verificar o cálculo", angleUnit: "radians", initialExpression: "2+3",
          ...(longTool ? { prompt: goal.slice(0, 1900) } : {}) } }];
        const host = document.querySelector(".app-shell");
        host.querySelectorAll(".study-tool-actions").forEach(node => node.remove());
        host.insertAdjacentHTML("beforeend", renderStudyToolActions(studyUnit));
        window.frameTools = createStudyTools({ root: document.querySelector("#aralearn-editor-root"), getStudyUnit: () => studyUnit,
          getContextKey: () => "synthetic", getHost: () => ({}) });
        window.frameTools.afterRender();
        host.querySelector("[data-study-tool-id]").click();
      };
    };
    let mode = "automatic";
    window.frameSettings = renderSettings(document.querySelector("#settings-root"), { getSession: () => ({ user: { id: "synthetic" } }) }, {
      getPersonProfile: async () => ({ userId: "synthetic", handle: "sintetico", avatarObjectKey: null })
    }, { synchronizationPreference: { get: () => mode, set: value => { mode=value; }, subscribe: () => () => {} },
      previewVisitorState: async () => ({ courses: [] }), adoptVisitorState: async () => {} });
    await document.fonts.ready;
  }, { project, theme });
}

async function box(page, selector) {
  return page.locator(selector).first().evaluate(node => {
    const rect = node.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
}
function sameBox(actual, expected, label) {
  for (const key of ["x", "y", "width", "height"]) expect(Math.abs(actual[key] - expected[key]), `${label} ${key}`).toBeLessThanOrEqual(1);
}

for (const width of [360, 390, 430, 1280]) for (const theme of ["light", "dark"]) {
  test(`frames e tipografia independem de texto em ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await mount(page, theme);
    await page.evaluate(() => window.renderFrameProbe("course", false));
    const anchors = {
      back: await box(page, '[data-action="go-back"]'),
      sync: await box(page, '.study-runtime-status-control'),
      menu: await box(page, '[data-action="open-settings"]')
    };
    for (const [view, selector] of [["courses", ".home-course-selector-card"], ["course", ".navigation-list-card"],
      ["module", ".navigation-list-card"], ["lesson", ".navigation-list-card"], ["study", ".runtime-card-sheet"]]) {
      await page.evaluate(view => window.renderFrameProbe(view, false), view);
      const short = await box(page, selector);
      const shell = await box(page, ".app-shell");
      expect(shell.width).toBe(Math.min(width, 430));
      const summary = view !== "courses" && view !== "study" ? await box(page, ".entity-summary-card") : null;
      await page.evaluate(view => window.renderFrameProbe(view, true), view);
      sameBox(await box(page, selector), short, view);
      if (summary) {
        sameBox(await box(page, '[data-action="go-back"]'), anchors.back, view);
        sameBox(await box(page, ".study-runtime-status-control"), anchors.sync, view);
        sameBox(await box(page, '[data-action="open-settings"]'), anchors.menu, view);
      }
      if (summary) sameBox(await box(page, ".entity-summary-card"), summary, `${view} summary`);
      if (summary) {
        await page.evaluate(view => window.renderFrameProbe(view, true, false, true), view);
        const card = page.locator(".navigation-list-card").first();
        const frame = await card.boundingBox();
        const action = await card.locator(".navigation-actions .open-mini").boundingBox();
        expect(Math.abs(action.x + action.width - (frame.x + frame.width - 13))).toBeLessThanOrEqual(1);
        expect(Math.abs(action.y + action.height - (frame.y + frame.height - 11))).toBeLessThanOrEqual(1);
        await page.evaluate(view => window.renderFrameProbe(view, true), view);
        const layout = await page.evaluate(() => {
          const card = document.querySelector(".navigation-list-card");
          const scroller = card?.querySelector(".navigation-main");
          const summaryCard = document.querySelector(".entity-summary-card");
          const summaryScroller = summaryCard?.querySelector(".entity-summary-main");
          return {
            cardHeight: card?.getBoundingClientRect().height || 0,
            scrollerOverflow: scroller ? getComputedStyle(scroller).overflowY : "",
            scrollerOverscroll: scroller ? getComputedStyle(scroller).overscrollBehaviorY : "",
            titleInsideScroller: scroller?.contains(card.querySelector(".card-title")) ?? true,
            footerInsideScroller: scroller
              ? scroller.contains(card.querySelector(".navigation-actions")) ||
                scroller.contains(card.querySelector(".progress-meta"))
              : true,
            summaryOverflow: summaryScroller ? getComputedStyle(summaryScroller).overflowY : "",
            summaryOverscroll: summaryScroller ? getComputedStyle(summaryScroller).overscrollBehaviorY : "",
            summaryTitleInside: summaryScroller?.contains(summaryCard.querySelector(".card-title")) ?? true
          };
        });
        expect(layout.cardHeight, view + ": altura do cartão").toBeGreaterThanOrEqual(220);
        expect(layout.cardHeight, view + ": altura do cartão").toBeLessThanOrEqual(240);
        expect(layout.scrollerOverflow, view).toBe("auto");
        expect(layout.scrollerOverscroll, view).toBe("auto");
        expect(layout.titleInsideScroller, view).toBe(false);
        expect(layout.footerInsideScroller, view).toBe(false);
        expect(layout.summaryOverflow, view + ": resumo").toBe("auto");
        expect(layout.summaryOverscroll, view + ": resumo").toBe("auto");
        expect(layout.summaryTitleInside, view + ": resumo").toBe(false);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      const scroll = page.locator(view === "courses" ? ".home-course-preview-copy" : view === "study" ? ".card-sheet-content" : ".navigation-main").first();
      const cardOffsets = async () => page.evaluate(() => {
        const card = document.querySelector(".navigation-list-card");
        if (!card) return null;
        const cardRect = card.getBoundingClientRect();
        const title = card.querySelector(".card-title").getBoundingClientRect();
        const action = card.querySelector(".navigation-actions .open-mini").getBoundingClientRect();
        const scroller = card.querySelector(".navigation-main");
        return {
          titleTop: title.top - cardRect.top,
          actionBottom: action.bottom - cardRect.top,
          scrollTop: scroller.scrollTop
        };
      });
      const beforeScroll = summary ? await cardOffsets() : null;
      await scroll.focus(); await page.keyboard.press("End");
      await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
      await expect(scroll).toContainText("FIM DA DESCRIÇÃO");
      if (summary) {
        const afterScroll = await cardOffsets();
        expect(afterScroll.scrollTop).toBeGreaterThan(0);
        expect(Math.abs(afterScroll.titleTop - beforeScroll.titleTop)).toBeLessThanOrEqual(1);
        expect(Math.abs(afterScroll.actionBottom - beforeScroll.actionBottom)).toBeLessThanOrEqual(1);
        const summaryScroller = page.locator(".entity-summary-main").first();
        const summaryBefore = await page.evaluate(() => {
          const card = document.querySelector(".entity-summary-card");
          const scroller = card.querySelector(".entity-summary-main");
          const title = card.querySelector(".card-title").getBoundingClientRect();
          return {
            titleTop: title.top - card.getBoundingClientRect().top,
            scrollable: scroller.scrollHeight > scroller.clientHeight + 1
          };
        });
        expect(summaryBefore.scrollable, view + ": resumo rolável").toBe(true);
        await summaryScroller.focus();
        await page.keyboard.press("End");
        await expect.poll(() => summaryScroller.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
        const summaryAfter = await page.locator(".entity-summary-card").evaluate(card => {
          const title = card.querySelector(".card-title").getBoundingClientRect();
          return title.top - card.getBoundingClientRect().top;
        });
        expect(Math.abs(summaryAfter - summaryBefore.titleTop)).toBeLessThanOrEqual(1);
      }
      if (view === "courses") {
        await page.evaluate(() => window.renderFrameProbe("courses", true, true));
        sameBox(await box(page, selector), short, "Rever não desloca curso");
        await page.screenshot({ path: testInfo.outputPath(`home-long-${width}-${theme}.png`) });
      }
    }
    await page.evaluate(() => { window.renderFrameProbe("courses", true); window.openToolProbe(false); });
    await expect(page.locator("#study-tool-title")).toHaveText("Calculadora");
    const tool = await box(page, ".study-tools-panel");
    expect(await page.locator("#study-tool-title").evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeLessThanOrEqual(17);
    await page.getByRole("textbox", { name: "Expressão" }).press("Enter");
    await expect(page.locator("[data-calculator-output]")).toHaveText("5");
    // v7 separa o rótulo acessível do valor anunciado no próprio resultado.
    await expect(page.locator(".package-calculator").getByRole("status", { name: "Resultado aproximado", exact: true })).toHaveText("5");
    await page.getByRole("button", { name: "Funções e precisão", exact: true }).click();
    sameBox(await box(page, ".study-tools-panel"), tool, "Ajuda não altera ferramenta");
    await expect(page.locator(".package-calculator-limits")).not.toContainText(/256|128|32 níveis|10¹²/u);
    await page.screenshot({ path: testInfo.outputPath(`calculator-${width}-${theme}.png`) });
    await page.getByRole("button", { name: "Fechar ferramenta" }).click();
    await page.evaluate(() => window.openToolProbe(true));
    await expect(page.locator("[data-calculator-input]")).toBeVisible();
    sameBox(await box(page, ".study-tools-panel"), tool, "Texto da ferramenta");
    await page.getByRole("button", { name: "Fechar ferramenta" }).click();
    await page.evaluate(() => window.frameSettings.open());
    await expect(page.locator("[data-settings-status]")).toBeEmpty();
    await page.getByRole("button", { name: "Sincronização e dados deste dispositivo", exact: true }).click();
    await expect(page.locator('[data-settings-view="device"]')).toBeVisible();
    const settings = await box(page, ".account-settings-sheet");
    expect(await page.locator("#study-sync-title").evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeLessThanOrEqual(17);
    await expect(page.locator(".study-sync-explanation")).not.toHaveAttribute("open", "");
    await page.getByText("Como sincroniza", { exact: true }).click();
    await expect(page.locator(".study-sync-explanation")).toContainText("Na Autoria, as alterações são sincronizadas ao salvar");
    sameBox(await box(page, ".account-settings-sheet"), settings, "Ajuda de sincronização");
    await page.getByText("Progresso sem conta", { exact: true }).click();
    sameBox(await box(page, ".account-settings-sheet"), settings, "Adoção revelada");
    const disclosureAlignment = await page.locator(".study-device-settings details").evaluateAll(nodes => nodes.map(node => {
      const summary = node.querySelector("summary");
      const text = document.createRange();
      text.selectNodeContents(summary);
      const body = node.querySelector("p");
      return { offset: body.getBoundingClientRect().left - text.getBoundingClientRect().left,
        inset: text.getBoundingClientRect().left - node.getBoundingClientRect().left,
        overflow: node.scrollWidth - node.clientWidth };
    }));
    for (const result of disclosureAlignment) {
      expect(Math.abs(result.offset)).toBeLessThanOrEqual(1);
      expect(result.inset).toBeGreaterThanOrEqual(12);
      expect(result.overflow).toBeLessThanOrEqual(1);
    }

    await page.screenshot({ path: testInfo.outputPath(`settings-${width}-${theme}.png`) });
  });
}

test("cabeçalhos reais mantêm âncoras com scrollbar de desktop e modo edição", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 958, height: 844 }, isMobile: false, hasTouch: false });
  const page = await context.newPage();
  try {
    for (const theme of ["light", "dark"]) {
      await mount(page, theme);
      await page.evaluate(() => window.renderFrameProbe("course", true, false, true));
      const selectors = ['[data-action="go-back"]', '.study-runtime-status-control', '[data-action="open-settings"]'];
      const study = await Promise.all(selectors.map(selector => box(page, selector)));
      await page.evaluate(() => window.renderFrameProbe("course", false, false, false));
      const reading = await Promise.all(selectors.map(selector => box(page, selector)));
      reading.forEach((bounds, index) => sameBox(bounds, study[index], "leitura e edição"));
    }
  } finally { await context.close(); }
});
