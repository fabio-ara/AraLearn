import { test, expect } from "@playwright/test";

const sourceCourseId = "e3060000-0000-4000-8000-000000000001";

test("criação privada reserva o cabeçalho e as ações enquanto os campos rolam", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 380 });
  await page.route("**/main.js", route => route.fulfill({ body: "", contentType: "application/javascript" }));
  await page.goto("/");
  await page.evaluate(async () => {
    const { createPrivateCourseDialog } = await import("/src/ui/PrivateCourseDialog.js");
    const root = document.querySelector("#app-root");
    document.documentElement.style.setProperty("--safe-top", "32px");
    document.documentElement.style.setProperty("--safe-left", "16px");
    document.documentElement.style.setProperty("--safe-bottom-tappable", "28px");
    await createPrivateCourseDialog({ root, store: { getCache: async () => null } }).open();
  });
  const dialog = page.getByRole("dialog", { name: "Criar curso privado" });
  const title = dialog.getByRole("heading");
  const actions = dialog.locator(".course-authoring-confirm-actions");
  const frame = () => Promise.all([dialog.boundingBox(), title.boundingBox(), actions.boundingBox()]);
  const before = await frame();
  expect(before[0].x).toBe(16);
  expect(before[0].width).toBe(288);
  expect(before[0].y).toBeGreaterThanOrEqual(32);
  expect(before[0].y + before[0].height).toBeLessThanOrEqual(352);
  const body = dialog.locator(".course-copy-body");
  const fields = await body.boundingBox();
  expect(fields.y).toBeGreaterThanOrEqual(before[1].y + before[1].height);
  expect(fields.height).toBeGreaterThan(100);
  expect(fields.y + fields.height).toBeLessThanOrEqual(before[2].y);
  await dialog.getByLabel("Objetivo").fill("Um objetivo longo. ".repeat(60));
  await body.evaluate(node => { node.scrollTop = node.scrollHeight; });
  expect(await body.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect(await frame()).toEqual(before);
  for (const button of await actions.getByRole("button").all()) {
    await expect(button).toBeInViewport();
    expect(await button.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await dialog.getByRole("button", { name: "Fechar" }).click();
  await expect(dialog).toBeHidden();
});

test("cópia mantém quadro e ações entre carregamento, recusa e repetição da mesma operação", async ({ page }, testInfo) => {
  for (const width of [360, 390, 430, 1280]) for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
    await page.goto("/");
    await page.evaluate(async ({ sourceCourseId, theme }) => {
      document.documentElement.dataset.colorMode = theme;
      document.body.innerHTML = '<div id="app-root"><button id="open-copy">Copiar curso</button><div id="copy-root"></div></div>';
      const { createCourseCopyDialog } = await import("/src/ui/CourseCopyDialog.js");
      let pending = null;
      window.copyProbe = { requests: [], copied: [], denied: false, loseReply: true };
      const controller = {
        async getCourseCreationGeneration() { return null; },
        async loadPendingCourseCopy() { return pending; },
        async loadCourseCopySource() {
          if (window.copyProbe.denied) throw Object.assign(new Error("Sem permissão."), { status: 403 });
          return { courseId: sourceCourseId, revision: 4, title: "Curso sintético", canCopy: true };
        },
        async copyCourse(request) {
          window.copyProbe.requests.push(structuredClone(request));
          pending = structuredClone(request);
          if (window.copyProbe.loseReply) {
            window.copyProbe.loseReply = false;
            throw Object.assign(new Error("Resposta perdida."), { code: "network_error" });
          }
          pending = null;
          return { course: { courseId: request.destinationCourseId, revision: 1, title: request.title } };
        }
      };
      window.copyDialog = createCourseCopyDialog({ root: document.querySelector("#copy-root"), controller,
        onCopied: course => window.copyProbe.copied.push(course) });
      document.querySelector("#open-copy").onclick = () => window.copyDialog.open(sourceCourseId);
    }, { sourceCourseId, theme });
    await page.getByRole("button", { name: "Copiar curso", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Copiar curso", exact: true });
    const title = dialog.getByRole("textbox", { name: "Título da cópia" });
    await expect(title).toHaveValue("Curso sintético — cópia");
    await expect(title).toBeFocused();
    const geometry = () => dialog.evaluate(element => ({
      frame: element.getBoundingClientRect().toJSON(),
      actions: [...element.querySelectorAll(".course-authoring-confirm-actions button")].map(button => button.getBoundingClientRect().toJSON()),
      field: element.querySelector("input").getBoundingClientRect().toJSON()
    }));
    const initial = await geometry();
    expect(initial.frame.height).toBe(430);
    expect(Math.abs(initial.frame.x + initial.frame.width / 2 - width / 2)).toBeLessThanOrEqual(1);
    expect(844 - initial.frame.bottom).toBe(8);
    expect(initial.actions[0].y).toBe(initial.actions[1].y);
    expect(initial.actions[1].height).toBe(44);
    expect(initial.actions[1].width).toBe(44);
    await expect(dialog.locator(".course-authoring-confirm-actions button").first()).toHaveText("");
    await expect(dialog.locator(".course-authoring-confirm-actions button").last()).toHaveText("");
    expect(initial.frame.bottom - initial.actions[1].bottom).toBe(17);
    await title.fill("Cópia própria com título extenso " + "teste ".repeat(40));
    expect(await geometry()).toEqual(initial);
    await dialog.getByRole("button", { name: "Criar cópia", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Repetir pedido" })).toBeFocused();
    await expect(title).toBeDisabled();
    expect(await geometry()).toEqual(initial);
    await page.screenshot({ path: testInfo.outputPath(`copy-pending-${width}-${theme}.png`) });
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Copiar curso", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Copiar curso", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Repetir pedido" })).toBeVisible();
    expect(await geometry()).toEqual(initial);
    await dialog.getByRole("button", { name: "Repetir pedido" }).click();
    await expect(dialog).not.toBeVisible();
    const probe = await page.evaluate(() => window.copyProbe);
    expect(probe.requests).toHaveLength(2);
    expect(probe.requests[0]).toEqual(probe.requests[1]);
    expect(probe.requests[0]).toMatchObject({ sourceCourseId, expectedSourceRevision: 4, confirmed: true });
    expect(probe.copied).toHaveLength(1);
    await page.evaluate(() => { window.copyProbe.denied = true; });
    await page.getByRole("button", { name: "Copiar curso", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("permissão");
    await expect(title).toBeDisabled();
    expect(await geometry()).toEqual(initial);
    await expect(dialog.getByRole("button", { name: "Criar cópia" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});
