import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { flattenCourseDocument } from "../../src/domain/courseEntities.js";
import { createEmptyCourseSourceBibliographicMetadata } from "../../src/domain/courseSources.js";
import { createConfirmedLocalUser, createLocalFixtureClient, localFixtureLedgerSummary, removeLocalUser, signInLocalUser } from "../support/localSupabaseE2e.js";

const PROJECT_URL = String(process.env.ARALEARN_SUPABASE_URL || "").replace(/\/+$/u, "");
const PUBLIC_KEY = process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY;
const ADMIN_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASSWORD = "Synthetic-context-304-A9!";
const UNIT_ID = "card-fixture-minimal-regra";
const FIXTURE_CONFIG = { projectUrl: PROJECT_URL, publishableKey: PUBLIC_KEY, adminKey: ADMIN_KEY };
const ORIGIN = `http://127.0.0.1:${process.env.ARALEARN_E2E_PORT || "4182"}`;

async function holdRealResponse(page, url) {
  let release, markReady;
  const released = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { markReady = resolve; });
  await page.route(url, async route => {
    const response = await route.fetch();
    markReady(response.status());
    await released;
    await route.fulfill({ response });
  });
  return { ready, release };
}

async function verifySheetGeometry(page, dialog, name, info, { groups = false } = {}) {
  const colors = [];
  for (const width of [360, 390, 430, 1280]) for (const mode of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(value => { document.documentElement.dataset.colorMode = value; }, mode);
    // A resposta do detalhe pode substituir o diálogo entre a resolução do
    // locator e a medição. Aguarde uma caixa do nó atual antes de conferir os limites.
    let box = null;
    await expect.poll(async () => {
      box = await dialog.boundingBox();
      return box;
    }, { message: `${name}: diálogo mensurável em ${width}px/${mode}` }).not.toBeNull();
    expect(box.x).toBeGreaterThanOrEqual(-1); expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(845);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    colors.push(await dialog.evaluate(node => getComputedStyle(node).color));
    await page.screenshot({ path: info.outputPath(`${name}-${width}-${mode}.png`), fullPage: true });
    if (groups) {
      const chooser = dialog.getByLabel("Escolher o que consultar");
      const before = await dialog.boundingBox();
      const selected = await chooser.inputValue();
      await chooser.selectOption({ label: "Perfis" });
      expect(await dialog.boundingBox()).toEqual(before);
      expect(await chooser.evaluate(node => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
      await page.screenshot({ path: info.outputPath(`${name}-groups-${width}-${mode}.png`), fullPage: true });
      await chooser.selectOption(selected);
      expect(await dialog.boundingBox()).toEqual(before);
    }
  }
  expect(colors[0]).not.toBe(colors[1]);
  for (const key of ["Shift+Tab", ...Array(24).fill("Tab")]) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.colorMode = "light"; });
}

test.describe("folhas contextuais com curso local real", () => {
  test.skip(process.env.ARALEARN_E2E_REAL_SUPABASE !== "1", "Exige stack local explícita.");
  test.setTimeout(180000);
  test("fontes e parâmetros conservam edição e reconciliam a revisão antes de salvar", async ({ browser }, info) => {
    expect(PROJECT_URL).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u);
    const email = `context304-${Date.now()}-${process.pid}@aralearn.test`;
    let user, client, courseId, context;
    const heldResponses = [];
    try {
      const createdUser = await createConfirmedLocalUser(FIXTURE_CONFIG, { email, password: PASSWORD, marker: "course-authoring-context-local-304" });
      expect(createdUser.response.ok).toBe(true);
      user = createdUser.payload;
      const session = await signInLocalUser(FIXTURE_CONFIG, { email, password: PASSWORD });
      expect(session.response.ok).toBe(true);
      client = await createLocalFixtureClient(FIXTURE_CONFIG, { ownerId: user.id, accessToken: session.payload.access_token, origin: ORIGIN });
      await client.updatePersonProfile({ handle: `context-${user.id.slice(0, 8)}` });
      courseId = (await client.createCourse({ title: "Contexto de autoria — ensaio sintético",
        objective: "Conferir a preservação de edição durante consulta contextual.", requestId: crypto.randomUUID() })).courseId;
      const revision = async () => (await client.getCourse(courseId)).revision;
      const fixture = JSON.parse(await readFile(new URL("../fixtures/package/project-minimal.json", import.meta.url), "utf8"));
      fixture.courses[0].id = courseId;
      const units = fixture.courses[0].modules[0].lessons[0].microsequences[0].studyUnits;
      units[0].content[0].data.text = Array.from({ length: 10 }, (_, index) => `Trecho ${index + 1}: a conjunção exige que as duas proposições sejam verdadeiras. Esta sequência sintética permite verificar o retorno ao trecho em edição.`).join("\n\n");
      await client.requestCourseApi(`/v1/courses/${courseId}/composition`, { method: "POST", body: {
        expectedRevision: await revision(), requestId: crypto.randomUUID(), upserts: flattenCourseDocument(fixture).rows,
        deletes: [], sourceAttributionApplications: units.map(unit => ({ studyUnitId: unit.id, sourceLinks: [] })) } });
      await client.mutateCourseSources({ courseId, expectedRevision: await revision(), requestId: crypto.randomUUID(), sourceCommand: {
        type: "save_source", sourceId: "fonte-contextual-sintetica", expectedSourceRevision: 0, source: {
          kind: "internal_document", title: "Documento de consulta sintético", defaultRoles: [], authors: [], publicationDate: null,
          identifier: null, language: "pt-BR", citationMode: "manual", citationText: null,
          bibliographic: createEmptyCourseSourceBibliographicMetadata(), url: null, editionOrVersion: null,
          origin: "author_provided", availability: "unknown", verificationStatus: "unverified", studyVisibility: "hidden"
        } } });
      await client.mutateCourseSources({ courseId, expectedRevision: await revision(), requestId: crypto.randomUUID(), sourceCommand: {
        type: "save_anchor", anchorId: "passagem-contextual-sintetica", sourceId: "fonte-contextual-sintetica",
        sourceRevision: 1, expectedAnchorRevision: 0, selector: { kind: "page_range", startPage: 1, endPage: 1 },
        contentHash: null, humanLocator: "Seção sintética de consulta", verificationExcerpt: null
      } });
      await client.mutateCourseDesign({ courseId, expectedRevision: await revision(),
        designCommand: { type: "set_parameter", parameterId: "study_unit_content_word_target",
          scope: { kind: "study_unit", ref: UNIT_ID }, value: 320, origin: "author",
          reason: "Exceção de uma edição anterior." } });
      context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", permissions: ["local-network-access"] });
      const page = await context.newPage(); page.setDefaultTimeout(15000);
      const errors = []; page.on("pageerror", error => errors.push(error.message));
      const sourceReads = [];
      page.on("request", request => {
        const url = new URL(request.url());
        if (url.pathname.endsWith("/sources") && url.searchParams.get("mode") === "source") {
          sourceReads.push({ sourceId: url.searchParams.get("sourceId"), targetKind: url.searchParams.get("targetKind"), targetId: url.searchParams.get("targetId") });
        }
      });
      const origin = `http://127.0.0.1:${process.env.ARALEARN_E2E_PORT || "4182"}`;
      await page.route(url => url.origin === origin && url.pathname === "/", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace("connect-src 'self' ", `connect-src 'self' ${PROJECT_URL} `) });
      });
      await page.route("**/runtime-config.js", route => route.fulfill({ contentType: "text/javascript", body:
        `globalThis.__ARALEARN_ENV__=Object.freeze(${JSON.stringify({ supabaseUrl: PROJECT_URL, supabasePublishableKey: PUBLIC_KEY, developmentRuntime: true })});` }));
      await page.goto("/?acesso=entrar");
      await page.getByLabel("E-mail").fill(email); await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page.getByRole("button", { name: "Configurações" })).toBeVisible();
      const route = `/#/authoring/courses/${courseId}?section=content&studyUnitId=${UNIT_ID}`;
      await page.goto(route);
      await page.getByRole("button", { name: "Editar", exact: true }).click();
      const title = page.getByRole("textbox", { name: "Título da unidade de estudo" });
      await title.fill("Rascunho contextual preservado");
      const sources = page.locator("[data-inspection-edit-sources]");
      await sources.click();
      const sourceDialog = page.getByRole("dialog");
      await expect(sourceDialog).toBeVisible();
      await expect(page.locator(".course-authoring-layout")).toHaveAttribute("inert", "");
      await sourceDialog.getByRole("button", { name: "Adicionar fonte", exact: true }).click();
      await sourceDialog.getByRole("button", { name: "Vincular fonte: Documento de consulta sintético", exact: true }).click();
      const citedText = units[0].content[0].data.text;
      const selection = sourceDialog.getByRole("textbox", { name: "Selecione o trecho", exact: true });
      await expect(selection).toBeFocused();
      await expect(sourceDialog.getByRole("button", { name: "Salvar fontes", exact: true })).toBeDisabled();
      await expect(selection).toHaveValue(citedText);
      await selection.focus();
      await selection.press("ControlOrMeta+A");
      expect(await selection.evaluate(node => node.value.slice(node.selectionStart, node.selectionEnd)))
        .toBe(citedText);
      await sourceDialog.getByRole("button", { name: "Vincular trecho selecionado", exact: true }).click();
      await sourceDialog.getByLabel(/Seção sintética de consulta/u).check();
      await expect(sourceDialog.getByText("Trecho localizado", { exact: true })).toBeVisible();
      await expect(sourceDialog.getByRole("button", { name: "Salvar fontes", exact: true })).toBeEnabled();
      await verifySheetGeometry(page, sourceDialog, "sources-context", info);
      await sourceDialog.locator('.course-source-target-link [data-source-action="open-source"]').click();
      await expect(sourceDialog.locator(".course-source-display-title")).toHaveText("Obra · Documento de consulta sintético");
      // Antes de salvar, a fonte é consultada pela autoria no catálogo; o vínculo
      // ainda local não pode filtrar a leitura como se estivesse no servidor.
      expect(sourceReads.at(-1)).toEqual({ sourceId: "fonte-contextual-sintetica", targetKind: null, targetId: null });
      await sourceDialog.getByRole("button", { name: "Voltar ao catálogo" }).click();
      await sourceDialog.getByRole("button", { name: "Salvar fontes", exact: true }).click();
      await expect(sourceDialog).toHaveCount(0);
      await expect(title).toHaveText("Rascunho contextual preservado");
      await expect(sources).toBeFocused();
      const afterSource = await revision();
      const attribution = await client.loadCourseSources(courseId, { expectedRevision: afterSource, mode: "target",
        targetKind: "study_unit", targetId: UNIT_ID, limit: 1 });
      expect(attribution.items[0].sourceLinks.map(link => link.sourceId)).toEqual(["fonte-contextual-sintetica"]);
      expect(attribution.items[0].sourceLinks[0].occurrences).toHaveLength(1);
      expect(attribution.items[0].sourceLinks[0].occurrences[0]).toMatchObject({
        slot: "content", resourceId: units[0].content[0].id, path: "text", quote: citedText, prefix: null, suffix: null
      });
      expect(attribution.items[0].sourceLinks[0].anchors).toEqual([
        { anchorId: "passagem-contextual-sintetica" }
      ]);
      await sources.click();
      await sourceDialog.locator('.course-source-target-link [data-source-action="open-source"]').click();
      await expect(sourceDialog.locator(".course-source-display-title")).toHaveText("Obra · Documento de consulta sintético");
      expect(sourceReads.at(-1)).toEqual({ sourceId: "fonte-contextual-sintetica", targetKind: "study_unit", targetId: UNIT_ID });
      await sourceDialog.getByRole("button", { name: "Voltar ao catálogo" }).click();
      await sourceDialog.getByRole("button", { name: "Fechar", exact: true }).click();
      await expect(sourceDialog).toHaveCount(0);
      await expect(sources).toBeFocused();
      await expect(title).toHaveText("Rascunho contextual preservado");
      const profilesResponse = await holdRealResponse(page,
        url => url.origin === PROJECT_URL && url.pathname.endsWith('/v1/authoring-profiles'));
      const appliedResponse = await holdRealResponse(page,
        url => url.origin === PROJECT_URL && url.pathname.endsWith(`/v1/courses/${courseId}/research`));
      heldResponses.push(profilesResponse, appliedResponse);
      const parameters = page.locator("[data-inspection-open-parameters]");
      await parameters.click();
      const dialog = page.getByRole("dialog", { name: "Controle do curso", exact: true });
      await expect(dialog).toBeVisible();
      const chooser = dialog.getByLabel("Escolher o que consultar");
      const categoryMenu = dialog.locator('.course-design-category-menu');
      await chooser.selectOption({ label: "Leitura e estilo" });
      await chooser.focus();
      const sheetBeforeResponses = await dialog.boundingBox();
      expect(await profilesResponse.ready).toBe(200);
      expect(await appliedResponse.ready).toBe(200);
      // As respostas são locais reais; somente a entrega ao navegador é
      // controlada para exercitar a atualização com o grupo já selecionado.
      const menuBeforeProfiles = await categoryMenu.elementHandle();
      profilesResponse.release();
      await expect.poll(() => menuBeforeProfiles.evaluate(node => node.isConnected)).toBe(false);
      await expect(chooser).toHaveValue('editorial');
      await expect(chooser).toBeFocused();
      const menuBeforeApplied = await categoryMenu.elementHandle();
      appliedResponse.release();
      await expect.poll(() => menuBeforeApplied.evaluate(node => node.isConnected)).toBe(false);
      await expect(chooser).toHaveValue('editorial');
      await expect(chooser).toBeFocused();
      expect(await dialog.boundingBox()).toEqual(sheetBeforeResponses);
      await page.screenshot({ path: info.outputPath('parameters-late-responses-menu-open.png'), fullPage: true });
      await verifySheetGeometry(page, dialog, "parameters-context", info, { groups: true });
      const parameter = dialog.locator('.course-design-parameter[data-parameter-id="study_unit_content_word_target"]');
      await parameter.locator("summary").first().click();
      await expect(parameter).toContainText("320");
      await parameter.getByRole("button", { name: /Desfazer atribuição local/ }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Desfazer atribuição local" }).click();
      await expect.poll(revision).toBe(afterSource + 1);
      await expect(dialog.getByText("Atribuição local removida.")).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Fechar controle do curso" })).toBeEnabled();
      await page.screenshot({ path: info.outputPath("parameters-context-390.png"), fullPage: true });
      await dialog.getByRole("button", { name: "Fechar controle do curso" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(title).toHaveText("Rascunho contextual preservado");
      await expect(parameters).toBeFocused();
      expect(new URL(page.url()).hash).toBe(route.slice(1));
      await expect(page.locator(".course-authoring-layout")).not.toHaveAttribute("inert", "");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await page.getByRole("button", { name: "Salvar edição", exact: true }).click();
      await expect(title).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Rascunho contextual preservado", exact: true })).toBeVisible();
      expect(await revision()).toBe(afterSource + 2);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Rascunho contextual preservado", exact: true })).toBeVisible();
      expect(errors).toEqual([]);
      await page.screenshot({ path: info.outputPath("context-return-390.png"), fullPage: true });
    } finally {
      for (const response of heldResponses) response.release();
      await context?.close().catch(() => {});
      if (courseId) {
        const removed = await client.maintainCourse({ courseId, operation: "delete_owned_course", confirmed: true, requestId: crypto.randomUUID() });
        expect(removed.fileCleanupPending).toBe(false);
      }
      if (user) {
        const deleted = await removeLocalUser(FIXTURE_CONFIG, user.id);
        expect([200, 204, 404]).toContain(deleted.response.status);
      }
      await info.attach('local-fixture-cleanup', { contentType: 'application/json', body: JSON.stringify({
        courseId, userId: user?.id, ledger: await localFixtureLedgerSummary(FIXTURE_CONFIG)
      }) });
    }
  });
});
