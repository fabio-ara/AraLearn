import { test, expect } from "@playwright/test";

const courseId = "e3060000-0000-4000-8000-000000000001";
const personId = "e3060000-0000-4000-8000-000000000002";
const ownerId = "e3060000-0000-4000-8000-000000000003";
const handle = "estudante.com.identificador306";

test("publicar preserva a política de arquivos, permite alteração expressa e suspende a gestão individual", async ({ page }, testInfo) => {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async ({ courseId, ownerId }) => {
    document.body.innerHTML = '<div id="app-root"><div id="sharing-root"></div></div>';
    const { createCourseSharingDialog } = await import("/src/ui/CourseSharingDialog.js");
    const current = { courseId, revision: 1, title: "Publicação sintética", goal: "Provar a publicação.",
      ownership: "owned", canEdit: true, visibility: "private", publicFileAccess: "restricted" };
    window.visibilityRequests = [];
    window.directoryRequests = [];
    window.sharingChanges = [];
    const unused = async () => { throw new Error("Fora do recorte de publicação."); };
    const controller = {
      async getCourse() { return { ...current }; },
      async listCourseAccess() { return { contract: "aralearn.course-people.v3", courseId,
        owner: { userId: ownerId, handle: "autor377", avatarObjectKey: null }, people: [] }; },
      async listCourseAccessPeople(courseIdValue, options) {
        window.directoryRequests.push({ courseId: courseIdValue, options });
        return { people: [], nextCursor: null };
      },
      grantCourseAccess: unused,
      revokeCourseAccess: unused,
      async setCourseVisibility(request) {
        window.visibilityRequests.push(request);
        if (request.courseId !== courseId || request.confirmed !== true ||
            request.expectedRevision !== current.revision) {
          throw Object.assign(new Error("Revisão ou pedido inválido."), {
            code: "course_revision_changed",
            status: 409
          });
        }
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
  const sharing = page.getByRole("dialog", { name: "Acesso ao curso", exact: true });
  await expect(sharing).toBeVisible();
  await expect(sharing.locator("form")).toHaveCount(0);
  await expect(sharing.getByRole("alertdialog")).toHaveCount(0);
  const visibility = sharing.getByRole("radiogroup", { name: "Acesso ao curso", exact: true });
  const privateOption = visibility.getByRole("radio", { name: "Privado", exact: true });
  const publicOption = visibility.getByRole("radio", { name: "Público", exact: true });
  const files = sharing.getByRole("radiogroup", { name: "Arquivos para visitantes", exact: true });
  const restrictedOption = files.getByRole("radio", { name: "Restritos", exact: true });
  const availableOption = files.getByRole("radio", { name: "Disponíveis", exact: true });
  await expect(privateOption).toBeChecked();
  await expect(publicOption).not.toBeChecked();
  await expect(restrictedOption).toBeChecked();
  await expect(restrictedOption).toBeDisabled();
  await expect(availableOption).toBeDisabled();
  await expect(sharing.getByRole("region", { name: "Pessoas", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.directoryRequests)).toEqual([
    { courseId, options: { cursor: null, limit: 10, query: "" } }
  ]);
  await page.setViewportSize({ width: 360, height: 360 });
  const scroller = sharing.locator(".course-sharing-body");
  await publicOption.evaluate(node => node.focus({ preventScroll: true }));
  const offset = await scroller.evaluate(node => {
    node.scrollTop = 36;
    return node.scrollTop;
  });
  expect(offset).toBeGreaterThan(0);
  const frame = await sharing.boundingBox();
  await page.keyboard.press("Space");
  await expect.poll(() => page.evaluate(() => window.visibilityRequests.length)).toBe(1);
  await expect(publicOption).toBeChecked();
  const expectedScrollTop = await scroller.evaluate((node, previous) =>
    Math.max(0, Math.min(previous, node.scrollHeight - node.clientHeight)), offset);
  expect(await scroller.evaluate(node => node.scrollTop)).toBe(expectedScrollTop);
  expect(await sharing.boundingBox()).toEqual(frame);
  await expect(publicOption).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(restrictedOption).toBeChecked();
  await expect(restrictedOption).toBeEnabled();
  await expect(availableOption).toBeEnabled();
  await expect(sharing.locator(
    '[data-course-sharing-action="grant-access"], ' +
    '[data-course-sharing-action="set-copy-permission"], ' +
    '[data-course-sharing-action="revoke-access"], ' +
    "[data-course-sharing-filter]"
  )).toHaveCount(0);
  const infoButton = sharing.getByRole("button", {
    name: "Informações sobre o acesso público",
    exact: true
  });
  await expect(infoButton).toBeVisible();
  await infoButton.click();
  const publicInfo = page.getByRole("dialog", { name: "Curso público", exact: true });
  await expect(publicInfo).toBeVisible();
  await expect(publicInfo).toContainText(
    "A gestão individual fica suspensa enquanto o curso estiver público."
  );
  await expect(publicInfo).toContainText(
    "As exceções de cada fonte continuam valendo. Quem já obteve um arquivo pode manter a cópia."
  );
  await publicInfo.getByRole("button", { name: "Fechar informações", exact: true }).click();
  await expect(publicInfo).toBeHidden();
  await expect(infoButton).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("publicacao-padrao-377.png") });
  await availableOption.check();
  await expect.poll(() => page.evaluate(() => window.visibilityRequests.length)).toBe(2);
  await expect(availableOption).toBeChecked();
  await expect(restrictedOption).not.toBeChecked();
  await restrictedOption.check();
  await expect.poll(() => page.evaluate(() => window.visibilityRequests.length)).toBe(3);
  await expect(restrictedOption).toBeChecked();
  await expect(availableOption).not.toBeChecked();
  await expect(sharing.getByRole("alertdialog")).toHaveCount(0);
  const requests = await page.evaluate(() => window.visibilityRequests);
  expect(requests.map(({ visibility, publicFileAccess, confirmed, expectedRevision }) =>
    ({ visibility, publicFileAccess, confirmed, expectedRevision }))).toEqual([
    { visibility: "public", publicFileAccess: "restricted", confirmed: true, expectedRevision: 1 },
    { visibility: "public", publicFileAccess: "available", confirmed: true, expectedRevision: 2 },
    { visibility: "public", publicFileAccess: "restricted", confirmed: true, expectedRevision: 3 }
  ]);
  expect(requests.every(request => request.courseId === courseId)).toBe(true);
  expect(requests.every(request =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(request.requestId)
  )).toBe(true);
  expect(new Set(requests.map(request => request.requestId)).size).toBe(requests.length);
  expect(await page.evaluate(() => window.sharingChanges)).toEqual([
    "set_visibility",
    "set_visibility",
    "set_visibility"
  ]);
  expect(await page.evaluate(() => window.directoryRequests.length)).toBe(1);
});

for (const width of [360, 390, 430, 1280]) for (const theme of ["light", "dark"]) {
  test(`Acesso ao curso permite e revoga somente cópia com foco e alcance em ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/main.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
    await page.goto("/");
    await page.evaluate(async ({ courseId, personId, ownerId, handle, theme }) => {
      document.documentElement.dataset.colorMode = theme;
      document.body.innerHTML = '<div id="app-root"><div id="sharing-root"></div></div>';
      const { createCourseSharingDialog } = await import("/src/ui/CourseSharingDialog.js");
      let canCopy = false;
      window.copyPermissionRequests = [];
      window.copyPermissionChanges = [];
      window.directoryRequests = [];
      window.accessRevocations = 0;
      const unused = async () => { throw new Error("Operação fora da jornada de permissão de cópia."); };
      const controller = {
        async getCourse() { return { courseId, revision: 1, title: "Curso sintético de permissão",
          goal: "Provar o alcance da cópia.", ownership: "owned", canEdit: true,
          visibility: "private", publicFileAccess: "restricted" }; },
        async listCourseAccess() { return { contract: "aralearn.course-people.v3", courseId,
          owner: { userId: ownerId, handle: "autor306", avatarObjectKey: null },
          people: [{ userId: personId, handle, canCopy, avatarObjectKey: null, grantedAt: "2026-09-05T12:00:00Z" }] }; },
        async listCourseAccessPeople(courseIdValue, options) {
          window.directoryRequests.push({ courseId: courseIdValue, options });
          return { people: [], nextCursor: null };
        },
        setCourseVisibility: unused,
        async grantCourseAccess(request) {
          window.copyPermissionRequests.push(request);
          if (request.courseId !== courseId || request.userId !== personId ||
              request.handle !== handle || request.confirmed !== true ||
              typeof request.canCopy !== "boolean" ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(request.requestId)) {
            throw new TypeError("Pedido de permissão de cópia inválido.");
          }
          if (window.losePermissionResponse) {
            window.losePermissionResponse = false;
            throw Object.assign(new Error("Resposta sintética perdida."), {
              code: "network_error",
              ambiguous: true
            });
          }
          canCopy = request.canCopy;
          return { changed: true };
        },
        async revokeCourseAccess() {
          window.accessRevocations += 1;
          throw new Error("Não retirar acesso ao Estudo nesta jornada.");
        }
      };
      window.sharingDialog = createCourseSharingDialog({
        root: document.querySelector("#sharing-root"),
        controller,
        onChanged: change => window.copyPermissionChanges.push(change.operation)
      });
      await window.sharingDialog.open(courseId);
    }, { courseId, personId, ownerId, handle, theme });
    const sharing = page.getByRole("dialog", { name: "Acesso ao curso", exact: true });
    await expect(sharing).toBeVisible();
    await expect(sharing.locator("form")).toHaveCount(0);
    await expect(sharing.getByRole("alertdialog")).toHaveCount(0);
    await expect(sharing.getByRole("radiogroup", { name: "Acesso ao curso", exact: true })).toBeVisible();
    await expect(sharing.locator("[data-course-sharing-people-list]")).toBeVisible();
    expect(await page.evaluate(() => window.directoryRequests)).toEqual([
      { courseId, options: { cursor: null, limit: 10, query: "" } }
    ]);
    const control = sharing.locator(
      `[data-course-sharing-action="set-copy-permission"][data-user-id="${personId}"]`
    );
    const studyControl = sharing.locator(
      `[data-course-sharing-action="revoke-access"][data-user-id="${personId}"]`
    );
    await expect(control).toHaveAttribute("aria-pressed", "false");
    await expect(control).toHaveAttribute("aria-label", `Permitir cópia para @${handle}`);
    await expect(studyControl).toHaveAttribute("aria-checked", "true");
    await expect(studyControl).toHaveAttribute("title", "Acesso ao estudo");
    await control.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => window.copyPermissionRequests.length)).toBe(1);
    await expect(sharing.getByRole("alertdialog")).toHaveCount(0);
    await expect(control).toHaveAttribute("aria-pressed", "true");
    await expect(control).toHaveAttribute("aria-label", `Retirar cópia de @${handle}`);
    await expect(control).toBeFocused();
    await expect(studyControl).toHaveAttribute("title", "Estudo e cópia independente");
    await expect(studyControl).toHaveAttribute("aria-checked", "true");
    await expect(sharing.locator("[data-course-sharing-notice]"))
      .toContainText(`Cópia permitida para @${handle}.`);
    const stableCard = await control.boundingBox();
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
    await page.screenshot({ path: testInfo.outputPath(`people-${width}-${theme}.png`) });
    await control.tap();
    await expect.poll(() => page.evaluate(() => window.copyPermissionRequests.length)).toBe(2);
    await expect(sharing.getByRole("alertdialog")).toHaveCount(0);
    await expect(control).toHaveAttribute("aria-pressed", "false");
    await expect(control).toHaveAttribute("aria-label", `Permitir cópia para @${handle}`);
    await expect(control).toBeFocused();
    await expect(studyControl).toHaveAttribute("title", "Acesso ao estudo");
    await expect(studyControl).toHaveAttribute("aria-checked", "true");
    await expect(sharing.locator("[data-course-sharing-notice]"))
      .toContainText(`Cópia retirada de @${handle}; o acesso ao estudo foi preservado.`);
    expect(await control.boundingBox()).toEqual(stableCard);
    const requests = await page.evaluate(() => window.copyPermissionRequests);
    expect(requests.map((request) => request.canCopy)).toEqual([true, false]);
    expect(requests[0].requestId).not.toBe(requests[1].requestId);
    expect(requests.every((request) =>
      request.courseId === courseId && request.userId === personId &&
      request.handle === handle && request.confirmed === true &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(request.requestId)
    )).toBe(true);
    expect(await page.evaluate(() => window.copyPermissionChanges)).toEqual([
      "set_copy_permission",
      "set_copy_permission"
    ]);
    expect(await page.evaluate(() => window.accessRevocations)).toBe(0);
    if (width === 390 && theme === "light") {
      await page.evaluate(() => { window.losePermissionResponse = true; });
      await control.click();
      await expect.poll(() => page.evaluate(() => window.copyPermissionRequests.length)).toBe(3);
      await expect(sharing.getByRole("alertdialog")).toHaveCount(0);
      const pendingRow = sharing.locator(`[data-course-sharing-row="${personId}"]`);
      await expect(pendingRow).toHaveAttribute("aria-busy", "true");
      await expect(pendingRow).toContainText("Aguardando confirmação");
      expect(await page.evaluate(() => window.copyPermissionChanges)).toEqual([
        "set_copy_permission",
        "set_copy_permission"
      ]);
      const pending = sharing.locator("[data-course-sharing-pending]");
      await expect(pending).toBeVisible();
      await expect(pending).toContainText("Alteração pendente de confirmação");
      await expect(pending).toContainText("o mesmo pedido será reutilizado se necessário");
      const failure = sharing.getByRole("alert");
      await expect(failure).toContainText("Falha na alteração");
      await expect(failure).toContainText("Não foi possível alcançar o serviço");
      await expect(sharing.locator("[data-course-sharing-notice]")).toHaveCount(0);
      const confirmation = pending.getByRole("button", {
        name: "Confirmar por releitura",
        exact: true
      });
      await expect(confirmation).toBeVisible();
      await confirmation.click();
      await expect.poll(() => page.evaluate(() => window.copyPermissionRequests.length)).toBe(4);
      await expect(control).toHaveAttribute("aria-pressed", "true");
      await expect(control).toHaveAttribute("aria-label", `Retirar cópia de @${handle}`);
      await expect(pending).toHaveCount(0);
      await expect(failure).toHaveCount(0);
      await expect(sharing).toBeVisible();
      await expect(sharing.locator("[data-course-sharing-notice]"))
        .toContainText(`Cópia permitida para @${handle}.`);
      const recovered = await page.evaluate(() => window.copyPermissionRequests);
      expect(recovered).toHaveLength(4);
      expect(recovered[3]).toEqual(recovered[2]);
      expect(await page.evaluate(() => window.copyPermissionChanges)).toEqual([
        "set_copy_permission",
        "set_copy_permission",
        "set_copy_permission"
      ]);
    }
  });
}
