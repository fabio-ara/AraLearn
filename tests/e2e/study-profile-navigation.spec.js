import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/list_courses_v1", route => route.fulfill({ json: {
    contract: "aralearn.course-list.v2", items: [], hasMore: false, nextCursor: null
  } }));
});

async function homeLayout(page) {
  return page.locator(".screen:visible").evaluate(async screen => {
    await document.fonts.ready;
    const box = selector => {
      const { x, y, width, height } = screen.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    const text = selector => {
      const { x, y, width } = box(selector);
      const { fontFamily, fontSize, fontWeight, lineHeight, color } = getComputedStyle(screen.querySelector(selector));
      return { x, y, width, fontFamily, fontSize, fontWeight, lineHeight, color };
    };
    return {
      header: box(".home-topbar"), brand: box(".brand-title"), settings: box("[data-action=open-settings]"),
      tabs: box(".home-product-switch"), study: box(".home-product-switch > :first-child"),
      profile: box(".home-product-switch > :last-child"), card: box(".clean-card"),
      title: text(".card-title"), copy: text(".clean-card p")
    };
  });
}

for (const width of [320, 360, 390, 1280]) test(`Estudo vazio abre Perfil sem rede, sem cadastro e devolve o foco em ${width}px`, async ({ page, context }, info) => {
  await page.setViewportSize({ width, height: width === 320 ? 380 : 820 });
  await page.goto("/");
  const opener = page.getByRole("button", { name: "Perfil", exact: true });
  await expect(opener).toBeVisible();
  const mark = page.locator(".brand-mark:visible");
  await expect.poll(() => mark.evaluate(svg => svg.getBBox().width)).toBeGreaterThan(0);
  const study = await homeLayout(page);
  expect(study.tabs.width).toBe(study.header.width);
  expect(study.card.width).toBe(study.header.width);
  const calls = [];
  page.on("request", request => {
    if (["fetch", "xhr"].includes(request.resourceType())) calls.push(new URL(request.url()).pathname);
  });
  await context.setOffline(true);
  await opener.click();
  const panel = page.locator("#study-destination");
  await expect(panel.getByRole("heading", { name: "Perfil" })).toBeFocused();
  expect(await homeLayout(page)).toEqual(study);
  await expect(panel).toContainText("Você pode estudar sem preencher um perfil");
  await expect(panel.locator("input, textarea, form, select, [contenteditable], a")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("perfil-" + width + ".png"), scale: "css" });
  await expect.poll(() => mark.evaluate(svg => svg.getBBox().width)).toBeGreaterThan(0);
  await panel.getByRole("button", { name: "Estudo" }).click();
  await expect.poll(() => mark.evaluate(svg => svg.getBBox().width)).toBeGreaterThan(0);
  await expect(opener).toBeFocused();
  expect(await homeLayout(page)).toEqual(study);
  await opener.click();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(calls).toEqual([]);
  await context.setOffline(false);
});

test("Conta do visitante abre o acesso diretamente e mantém os controles ao trocar de modo", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 440 });
  await page.goto("/");
  const type = selector => page.locator(selector).evaluate(node => {
    const { fontFamily, fontSize, fontWeight, color, letterSpacing } = getComputedStyle(node);
    return { fontFamily, fontSize, fontWeight, color, letterSpacing };
  });
  const brand = await type(".home-topbar .brand-text");
  await page.getByRole("button", { name: "Configurações", exact: true }).click();
  await page.getByRole("button", { name: "Conta", exact: true }).click();
  await expect(page.getByLabel("E-mail", { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("acesso")).toBe("entrar");
  expect(await type(".auth-brand-identity > span")).toEqual(brand);
  const anchors = () => Promise.all([".auth-brand", "input[name=email]", ".auth-actions", ".auth-actions .is-primary"]
    .map(selector => page.locator(selector).boundingBox()));
  const login = await anchors();
  for (const name of ["Criar conta", "Recuperar senha"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("button", { name: "Voltar", exact: true })).toBeVisible();
    expect(await anchors()).toEqual(login);
    await page.getByRole("button", { name: "Voltar", exact: true }).click();
    expect(await anchors()).toEqual(login);
  }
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
