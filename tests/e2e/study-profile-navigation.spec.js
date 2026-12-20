import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/list_courses_v1", route => route.fulfill({ json: {
    contract: "aralearn.course-list.v2", items: [], hasMore: false, nextCursor: null
  } }));
});

for (const width of [360, 1280]) test(`Estudo vazio abre Perfil sem rede, sem cadastro e devolve o foco em ${width}px`, async ({ page, context }, info) => {
  await page.setViewportSize({ width, height: 820 });
  await page.goto("/");
  const opener = page.getByRole("button", { name: "Perfil", exact: true });
  await expect(opener).toBeVisible();
  const mark = page.locator(".brand-mark:visible");
  await expect.poll(() => mark.evaluate(svg => svg.getBBox().width)).toBeGreaterThan(0);
  const calls = [];
  page.on("request", request => {
    if (["fetch", "xhr"].includes(request.resourceType())) calls.push(new URL(request.url()).pathname);
  });
  await context.setOffline(true);
  await opener.click();
  const panel = page.locator("#study-destination");
  await expect(panel.getByRole("heading", { name: "Perfil" })).toBeFocused();
  await expect(panel).toContainText("Você pode estudar sem preencher um perfil");
  await expect(panel.locator("input, textarea, form, select, [contenteditable], a")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("perfil-" + width + ".png"), scale: "css" });
  await expect.poll(() => mark.evaluate(svg => svg.getBBox().width)).toBeGreaterThan(0);
  await panel.getByRole("button", { name: "Estudo" }).click();
  await expect.poll(() => mark.evaluate(svg => svg.getBBox().width)).toBeGreaterThan(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(calls).toEqual([]);
  await context.setOffline(false);
});

test("login voluntário permite voltar ao Estudo sem uma sessão", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await page.goto("/?acesso=entrar");
  await expect(page.getByRole("textbox", { name: "E-mail" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("acesso.png"), scale: "css" });
  await page.getByRole("button", { name: "Voltar ao estudo" }).click();
  await expect(page.locator("[data-action=open-profile]")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});

test("o shell trata destinos retirados e desconhecidos do mesmo modo antes e depois de abrir", async ({ page }) => {
  const messages = [];
  for (const hash of ["#/authoring/courses/sintetico", "#/inventado"]) {
    await page.goto("/");
    await expect(page.locator("[data-action=open-profile]")).toBeVisible();
    await page.evaluate(value => { location.hash = value; }, hash);
    await expect(page.locator("body")).toContainText("Este endereço é inválido.");
    messages.push(await page.locator("body").innerText());
    await page.reload();
    await expect(page.locator("body")).toContainText("Este endereço é inválido.");
    messages.push(await page.locator("body").innerText());
  }
  expect(new Set(messages).size).toBe(1);
});
