import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

async function mount(page, context, width) {
  await page.setViewportSize({ width, height: 850 });
  for (const [url, file, contentType] of [
    ["**/tests/gallery/study-explanation.html*", "../gallery/study-explanation.html", "text/html"],
    ["**/tests/support/studyExplanationFixture.js", "../support/studyExplanationFixture.js", "text/javascript"],
    ["**/tests/fixtures/package/project-minimal.json", "../fixtures/package/project-minimal.json", "application/json"]
  ]) await page.route(url, route => route.fulfill({ contentType, body: readFileSync(new URL(file, import.meta.url), "utf8") }));
  // Carrega o aplicativo na teoria. A primeira abertura da prática já ocorre sem rede.
  await page.goto("/tests/gallery/study-explanation.html?unit=theory&practice=gap-codes&state=offline");
  await expect.poll(() => page.evaluate(() => globalThis.__EXPLANATION_FIXTURE_READY__)).toBe(true);
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  return page.evaluate(async () => {
    document.documentElement.style.fontSize = "150%";
    const { openUnit, project } = globalThis.__explanationFixture;
    await openUnit("practice");
    const units = project.courses[0].modules[0].lessons[0].microsequences[0].studyUnits;
    return units.find(unit => unit.role === "practice").response.data.prompt;
  });
}

async function expectHelpClosed(page) {
  const help = page.getByRole("button", { name: "Explicação", exact: true });
  await expect(help).toBeVisible();
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("dialog", { name: "Explicação" })).toHaveCount(0);
  await expect(page.locator(".study-reader-screen")).not.toContainText("Conte as posições do código");
}

async function expectNoOverflow(page) {
  // A tabela pode ter rolagem própria. A página, a leitura e os controles devem caber.
  const overflow = await page.locator("html, .card-sheet-content, .card-answer-dock")
    .evaluateAll(nodes => nodes.map(node => node.scrollWidth - node.clientWidth));
  expect(Math.max(...overflow)).toBeLessThanOrEqual(1);
}

async function expectRestoredFocus(control) {
  // O Estudo reaplica o foco no quadro seguinte ao render. Só então enviamos Tab.
  await control.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  await expect(control).toBeFocused();
}

async function chooseCode(page, choice) {
  await page.keyboard.press("Enter");
  const options = page.getByRole("region", { name: "Alternativas para Código do refletor 9" }).getByRole("button");
  await expect(options).toHaveCount(3);
  await expectRestoredFocus(options.first());
  await expectNoOverflow(page);
  const labels = await options.allTextContents();
  expect([...labels].sort()).toEqual(["009", "090", "900"]);
  for (let i = 0; i < labels.indexOf("009"); i++) {
    await page.keyboard.press("Tab");
    await expect(options.nth(i + 1)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(options).toHaveCount(0);
  await expectRestoredFocus(choice);
  await expect(choice).toHaveText("009");
}

for (const width of [320, 360, 390]) {
  test(`enunciado de lacunas offline preserva zeros, escolha e equivalente com fonte a 150% em ${width}px`, async ({ page, context }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const prompt = await mount(page, context, width);
    expect(prompt).toContain("três dígitos, incluindo zeros à esquerda");
    const reading = page.locator(".card-sheet-content");
    const instruction = reading.getByText(prompt, { exact: true });
    const table = reading.getByRole("table");
    const first = table.getByRole("row").filter({ hasText: "37" }).getByRole("textbox");
    const choice = table.getByRole("button");
    const last = table.getByRole("row").filter({ hasText: "62" }).getByRole("textbox");
    const check = page.getByRole("button", { name: "Conferir resposta", exact: true });
    const dock = page.locator(".card-answer-dock");

    await expectHelpClosed(page);
    await expect(page.getByText(prompt, { exact: true })).toHaveCount(1);
    await expect(instruction).toBeInViewport({ ratio: 0.99 });
    await expect(table).toBeVisible();
    const intro = reading.getByText("Cada refletor recebe um código baseado no seu número.", { exact: true });
    await expect(intro).toBeVisible();
    const [before, enunciado, after] = await Promise.all([intro.boundingBox(), instruction.boundingBox(), table.boundingBox()]);
    expect(before.y + before.height).toBeLessThanOrEqual(enunciado.y + 1);
    expect(enunciado.y + enunciado.height).toBeLessThanOrEqual(after.y + 1);
    await expect(table.getByRole("columnheader")).toHaveText(["Refletor", "Código"]);
    await expect(table.getByRole("textbox")).toHaveCount(2);
    for (const gap of [first, choice, last]) await expect(gap).toHaveText("");
    const answers = /037|009|090|900|062|0-62|Resposta esperada|Ver resposta|Os zeros completam/u;
    await expect(page.locator(".study-reader-screen")).not.toContainText(answers);
    const accessible = await reading.ariaSnapshot();
    expect(accessible).toContain(prompt);
    expect(accessible.indexOf(prompt)).toBeLessThan(accessible.indexOf("textbox"));
    expect(accessible).not.toMatch(answers);
    await expect(page.getByRole("button", { name: "Ver resposta", exact: true })).toHaveCount(0);
    await expectNoOverflow(page);

    await check.press("Enter");
    await expect(dock.getByRole("alert")).toContainText("Complete todas as lacunas.");
    await expectRestoredFocus(first);
    await page.keyboard.insertText("37");
    await page.keyboard.press("Tab");
    await expect(choice).toBeFocused();
    await chooseCode(page, choice);
    await page.keyboard.press("Tab");
    await expect(last).toBeFocused();
    await page.keyboard.insertText("0-62");

    await check.press("Enter");
    await expect(dock).toContainText("No primeiro código, complete as três posições com zeros à esquerda.");
    await expect(dock).not.toContainText(/No segundo código|No último código/u);
    await expect(first).toHaveText("37");
    await expect(choice).toHaveText("009");
    await expect(last).toHaveText("0-62");
    await expect(page.locator(".study-reader-screen")).not.toContainText(/037|062|Resposta esperada|Os zeros completam/u);
    expect(await reading.ariaSnapshot()).not.toMatch(/037|062|Resposta esperada/u);
    await expect(instruction).toBeVisible();
    await expectHelpClosed(page);
    await expectNoOverflow(page);
    expect(await page.evaluate(() => globalThis.__explanationFixture.probe.completions)).toEqual([]);

    await first.fill("037");
    await check.press("Enter");
    await expect(dock).toHaveText("Correto.");
    await expect(first).toHaveText("037");
    await expect(choice).toHaveText("009");
    await expect(last).toHaveText("0-62");
    await expect(page.locator(".study-continue-popup-body")).toContainText("Os zeros completam a largura do código");
    await expectHelpClosed(page);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    expect(errors).toEqual([]);
  });
}
