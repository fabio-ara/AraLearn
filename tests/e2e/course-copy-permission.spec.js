import { test, expect } from "@playwright/test";

const courseId = "e3060000-0000-4000-8000-000000000001";
const personId = "e3060000-0000-4000-8000-000000000002";
const ownerId = "e3060000-0000-4000-8000-000000000003";
const handle = "estudante.com.identificador306";

test("publicar seleciona arquivos disponíveis e permite restrição expressa", async ({ page }, testInfo) => {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async ({ courseId, ownerId }) => {
    document.body.innerHTML = '<div id="app-root"><div id="sharing-root"></div></div>';
    const { createCourseSharingDialog } = await import("/src/ui/CourseSharingDialog.js");
    const current = { courseId, revision: 1, title: "Publicação sintética", goal: "Provar a publicação.",
      ownership: "owned", canEdit: true, visibility: "private", publicFileAccess: "restricted" };
    window.visibilityRequests = [];
    window.sharingChanges = [];
    const unused = async () => { throw new Error("Fora do recorte de publicação."); };
    const controller = {
      async getCourse() { return { ...current }; },
      async listCourseAccess() { return { contract: "aralearn.course-people.v3", courseId,
        owner: { userId: ownerId, handle: "autor377", avatarObjectKey: null }, people: [] }; },
      searchCourseAccessPeople: unused,
      grantCourseAccess: unused,
      revokeCourseAccess: unused,
      async setCourseVisibility(request) {
        window.visibilityRequests.push(request);
        Object.assign(current, {
          visibility: request.visibility,
          publicFileAccess: request.publicFileAccess,
          revision: current.revision + 1
        });
        return { changed: true, courseRevision: current.revision };
      }
    };
    window.sharingDialog = createCourseSharingDialog({
      root: document.querySelector("#sharing-root"),
      controller,
      onChanged: change => window.sharingChanges.push(change.operation)
    });
    await window.sharingDialog.open(courseId);
  }, { courseId, ownerId });
  const sharing = page.getByRole("dialog", { name: "Compartilhar curso", exact: true });
  await expect(sharing).toBeVisible();
  await sharing.getByText("Acesso e cópia", { exact: true }).click();
  const visibility = sharing.getByRole("combobox", { name: "Acesso ao curso", exact: true });
  await page.setViewportSize({ width: 360, height: 360 });
  const scroller = sharing.locator(".course-sharing-body");
  await visibility.focus();
  const offset = await scroller.evaluate(node => {
    node.scrollTop = 36;
    return node.scrollTop;
  });
  expect(offset).toBeGreaterThan(0);
  const frame = await sharing.boundingBox();
  await visibility.selectOption("public");
  expect(await scroller.evaluate(node => node.scrollTop)).toBe(offset);
  expect(await sharing.boundingBox()).toEqual(frame);
  await page.setViewportSize({ width: 390, height: 844 });
  const files = sharing.getByRole("combobox", { name: "Arquivos para visitantes" });
  await expect(files).toHaveValue("available");
  await expect(sharing).toContainText(
    "As exceções de cada fonte continuam valendo. Arquivos já abertos ou baixados não podem ser recolhidos."
  );
  await page.screenshot({ path: testInfo.outputPath("publicacao-padrao-377.png") });
  const save = sharing.getByRole("button", { name: "Salvar acesso ao curso", exact: true });
  await save.click();
  const dialog = sharing.getByRole("alertdialog");
  await expect(dialog).toContainText("disponíveis a visitantes");
  await dialog.getByRole("button", { name: "Tornar público", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.visibilityRequests.length)).toBe(1);
  await expect(files).toHaveValue("available");
  await files.selectOption("restricted");
  await save.click();
  await expect(dialog).toContainText("restritos a pessoas autorizadas");
  await dialog.getByRole("button", { name: "Tornar público", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.visibilityRequests.length)).toBe(2);
  await expect(files).toHaveValue("restricted");
  expect((await page.evaluate(() => window.visibilityRequests)).map(({ visibility, publicFileAccess, confirmed }) =>
    ({ visibility, publicFileAccess, confirmed }))).toEqual([
    { visibility: "public", publicFileAccess: "available", confirmed: true },
    { visibility: "public", publicFileAccess: "restricted", confirmed: true }
  ]);
  expect(await page.evaluate(() => window.sharingChanges)).toEqual(["set_visibility", "set_visibility"]);
});

for (const width of [360, 390, 430, 1280]) for (const theme of ["light", "dark"]) {
  test(`Compartilhar permite e revoga somente cópia com foco e alcance em ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.install();
    await page.route("**/main.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
    await page.goto("/");
    await page.evaluate(async ({ courseId, personId, ownerId, handle, theme }) => {
      document.documentElement.dataset.colorMode = theme;
      document.body.innerHTML = '<div id="app-root"><div id="sharing-root"></div></div>';
      const { createCourseSharingDialog } = await import("/src/ui/CourseSharingDialog.js");
      let canCopy = false;
      window.copyPermissionRequests = [];
      const unused = async () => { throw new Error("Operação fora da jornada de permissão de cópia."); };
      const controller = {
        async getCourse() { return { courseId, revision: 1, title: "Curso sintético de permissão",
          goal: "Provar o alcance da cópia.", ownership: "owned", canEdit: true,
          visibility: "public", publicFileAccess: "restricted" }; },
        async listCourseAccess() { return { contract: "aralearn.course-people.v3", courseId,
          owner: { userId: ownerId, handle: "autor306", avatarObjectKey: null },
          people: [{ userId: personId, handle, canCopy, avatarObjectKey: null, grantedAt: "2026-09-05T12:00:00Z" }] }; },
        searchCourseAccessPeople: unused,
        setCourseVisibility: unused,
        async grantCourseAccess(request) {
          window.copyPermissionRequests.push(request);
          canCopy = request.canCopy;
          if (window.losePermissionResponse) {
            window.losePermissionResponse = false;
            throw Object.assign(new Error("Resposta sintética perdida."), {
              code: "network_error",
              ambiguous: true
            });
          }
          return { changed: true };
        },
        async revokeCourseAccess() { throw new Error("Não retirar acesso ao Estudo nesta jornada."); }
      };
      window.sharingDialog = createCourseSharingDialog({
        root: document.querySelector("#sharing-root"),
        controller,
        onChanged: () => {}
      });
      await window.sharingDialog.open(courseId);
    }, { courseId, personId, ownerId, handle, theme });
    const sharing = page.getByRole("dialog", { name: "Compartilhar curso", exact: true });
    await expect(sharing).toBeVisible();
    const control = sharing.locator(
      `[data-course-sharing-action="set-copy-permission"][data-user-id="${personId}"]`
    );
    await expect(sharing.locator("[data-course-sharing-settings]")).not.toHaveAttribute("open", "");
    await expect(sharing.locator("[data-course-sharing-visibility-form]")).not.toBeVisible();
    await expect(control).toHaveAttribute("aria-pressed", "false");
    await control.focus();
    await page.keyboard.press("Enter");
    const dialog = sharing.getByRole("alertdialog");
    await expect(dialog).toContainText("curso privado independente");
    await expect(dialog).toContainText("Cópias já criadas permanecem");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(control).toBeFocused();
    expect(await page.evaluate(() => window.copyPermissionRequests)).toEqual([]);
    await control.tap();
    await dialog.getByRole("button", { name: "Permitir cópia", exact: true }).tap();
    await expect(control).toHaveAttribute("aria-pressed", "true");
    await expect(control).toBeFocused();
    await expect(sharing.getByText("Estudo e cópia independente", { exact: true })).toBeVisible();
    const stableCard = await control.boundingBox();
    await page.clock.fastForward(3501);
    await expect(sharing.locator(".course-sharing-transient-feedback")).toHaveCount(0);
    await expect(control).toBeFocused();
    expect(await control.boundingBox()).toEqual(stableCard);
    await control.tap();
    await expect(dialog).toContainText("continuará com acesso ao Estudo");
    await expect(dialog).toContainText("Cópias independentes já criadas e seus arquivos permanecem");
    await page.screenshot({ path: testInfo.outputPath(`people-${width}-${theme}.png`) });
    const geometry = await sharing.evaluate((element) => {
      const row = element.querySelector('[data-course-sharing-action="set-copy-permission"]')
        .closest(".course-sharing-person");
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        rowOverflow: row.scrollWidth - row.clientWidth,
        buttons: [...row.querySelectorAll("button")].map((button) => ({
          width: button.getBoundingClientRect().width,
          height: button.getBoundingClientRect().height
        }))
      };
    });
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    expect(geometry.rowOverflow).toBeLessThanOrEqual(1);
    for (const box of geometry.buttons) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await dialog.getByRole("button", { name: "Revogar permissão de cópia", exact: true }).tap();
    await expect(control).toHaveAttribute("aria-pressed", "false");
    await expect(control).toBeFocused();
    const requests = await page.evaluate(() => window.copyPermissionRequests);
    expect(requests.map((request) => request.canCopy)).toEqual([true, false]);
    expect(requests[0].requestId).not.toBe(requests[1].requestId);
    expect(requests.every((request) =>
      request.courseId === courseId && request.userId === personId &&
      request.handle === handle && request.confirmed
    )).toBe(true);
    if (width === 390 && theme === "light") {
      await page.evaluate(() => { window.losePermissionResponse = true; });
      await control.click();
      await dialog.getByRole("button", { name: "Permitir cópia", exact: true }).click();
      await expect(control).toHaveAttribute("aria-label", `Confirmar permissão de cópia de @${handle}`);
      await expect(sharing.locator(".course-sharing-feedback-explanation")).toContainText("mesmo pedido");
      await expect(sharing.getByRole("alert")).toContainText("confirmar a mesma operação");
      const recovery = sharing.getByRole("button", {
        name: "Encerrar recuperação da permissão de cópia",
        exact: true
      });
      await expect(recovery).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sharing).toBeVisible();
      await control.click();
      await dialog.getByRole("button", { name: "Permitir cópia", exact: true }).click();
      await expect(control).toHaveAttribute("aria-pressed", "true");
      const recovered = await page.evaluate(() => window.copyPermissionRequests);
      expect(recovered).toHaveLength(4);
      expect(recovered[3]).toEqual(recovered[2]);
      await expect(recovery).toHaveCount(0);
      await sharing.getByRole("button", { name: "Fechar aviso", exact: true }).click();
      await expect(sharing.locator(".course-sharing-transient-feedback")).toHaveCount(0);
      await expect(control).toBeFocused();
    }
  });
}
