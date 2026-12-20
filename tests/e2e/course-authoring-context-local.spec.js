import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { flattenCourseDocument } from "../../src/domain/courseEntities.js";
import { createEmptyCourseSourceBibliographicMetadata } from "../../src/domain/courseSources.js";
import { createConfirmedLocalUser, createLocalFixtureClient, localFixtureLedgerSummary, removeLocalUser, signInLocalUser } from "../support/localSupabaseE2e.js";

const PROJECT_URL = String(process.env.ARALEARN_SUPABASE_URL || "").replace(/\/+$/u, "");
const PUBLIC_KEY = String(process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY || "");
const ADMIN_KEY = String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "");
const PASSWORD = "Synthetic-context-304-A9!";
const UNIT_ID = "card-fixture-minimal-regra";
const SOURCE_ID = "fonte-contextual-sintetica";
const FIXTURE_CONFIG = { projectUrl: PROJECT_URL, publishableKey: PUBLIC_KEY, adminKey: ADMIN_KEY };
const ORIGIN = "http://127.0.0.1:" + (process.env.ARALEARN_E2E_PORT || "4182");

function withProjectConnectSource(source, projectUrl) {
  return source
    .replaceAll("__ARALEARN_CONNECT_SRC__", projectUrl)
    .replace(/(^|;)(\s*connect-src\s+)([^;"]*)/u, (match, separator, directive, sources) =>
      sources.split(/\s+/u).includes(projectUrl) ? match :
        separator + directive + sources.trimEnd() + " " + projectUrl);
}

async function verifySheetGeometry(page, dialog, name, info) {
  const colors = [];
  for (const width of [360, 390, 430, 1280]) for (const mode of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(value => { document.documentElement.dataset.colorMode = value; }, mode);
    let box = null;
    await expect.poll(async () => {
      box = await dialog.boundingBox();
      return box;
    }, { message: name + ": diálogo mensurável em " + width + "px/" + mode }).not.toBeNull();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(845);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    colors.push(await dialog.evaluate(node => getComputedStyle(node).color));
    await page.screenshot({ path: info.outputPath(name + "-" + width + "-" + mode + ".png"), fullPage: true });
  }
  expect(colors[0]).not.toBe(colors[1]);
  for (const key of ["Shift+Tab", ...Array(24).fill("Tab")]) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.colorMode = "light"; });
}

test.describe("fontes, parâmetros e edição manual no curso local real", () => {
  test.skip(process.env.ARALEARN_E2E_REAL_SUPABASE !== "1", "Exige stack local explícita.");
  test.setTimeout(180000);
  test("fontes, parâmetros e edição manual preservam proveniência e revisão no curso real", async ({ browser }, info) => {
    expect(PROJECT_URL).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u);
    const email = "context304-" + Date.now() + "-" + process.pid + "@aralearn.test";
    let user, client, courseId, context;
    try {
      const createdUser = await createConfirmedLocalUser(FIXTURE_CONFIG, { email, password: PASSWORD, marker: "course-authoring-context-local-304" });
      expect(createdUser.response.ok).toBe(true);
      user = createdUser.payload;
      const session = await signInLocalUser(FIXTURE_CONFIG, { email, password: PASSWORD });
      expect(session.response.ok).toBe(true);
      client = await createLocalFixtureClient(FIXTURE_CONFIG, { ownerId: user.id, accessToken: session.payload.access_token, origin: ORIGIN });
      await client.updatePersonProfile({ handle: "context-" + user.id.slice(0, 8) });
      courseId = (await client.createCourse({ title: "Contexto autoral — ensaio sintético atual",
        objective: "Conferir fontes, parâmetros e edição manual no contrato corrente.", requestId: crypto.randomUUID() })).courseId;
      const revision = async () => (await client.getCourse(courseId)).revision;
      const fixture = JSON.parse(await readFile(new URL("../fixtures/package/project-minimal.json", import.meta.url), "utf8"));
      fixture.courses[0].id = courseId;
      const units = fixture.courses[0].modules[0].lessons[0].microsequences[0].studyUnits;
      const citedText = "Trecho final exclusivo para conferir o vínculo contextual.";
      units[0].content[0].data.text = Array.from({ length: 10 }, (_, index) =>
        "Trecho " + (index + 1) + ": a conjunção exige que as duas proposições sejam verdadeiras. Esta sequência sintética permite verificar o retorno ao trecho em edição."
      ).concat([citedText]).join("\n\n");
      const resourceId = units[0].content[0].id;
      await client.requestCourseApi("/v1/courses/" + courseId + "/composition", { method: "POST", body: {
        expectedRevision: await revision(), requestId: crypto.randomUUID(), upserts: flattenCourseDocument(fixture).rows,
        deletes: [], sourceAttributionApplications: units.map(unit => ({ studyUnitId: unit.id, sourceLinks: [] })) } });
      await client.mutateCourseSources({ courseId, expectedRevision: await revision(), requestId: crypto.randomUUID(), sourceCommand: {
        type: "save_source", sourceId: SOURCE_ID, expectedSourceRevision: 0, source: {
          kind: "internal_document", title: "Documento de consulta sintético", defaultRoles: [], authors: [], publicationDate: null,
          identifier: null, language: "pt-BR", citationMode: "manual", citationText: null,
          bibliographic: createEmptyCourseSourceBibliographicMetadata(), url: null, editionOrVersion: null,
          origin: "author_provided", availability: "unknown", verificationStatus: "unverified", studyVisibility: "hidden"
        } } });
      await client.mutateCourseDesign({ courseId, expectedRevision: await revision(),
        designCommand: { type: "set_parameter", parameterId: "study_unit_content_word_target",
          scope: { kind: "study_unit", ref: UNIT_ID }, value: 320, origin: "author",
          reason: "Exceção de uma edição anterior." } });
      const readSource = async options => {
        for (let attempt = 0; ; attempt += 1) {
          try { return await client.loadCourseSources(courseId, { ...options, expectedRevision: await revision() }); }
          catch (error) { if (error.status !== 409 || attempt >= 2) throw error; }
        }
      };
      const targetRead = async () => (await readSource({ mode: "target", targetKind: "study_unit", targetId: UNIT_ID })).items[0];
      const designRead = (kind = "course", ref = courseId) => client.loadCourseDesign(courseId, { scope: { kind, ref } });
      const unitParameter = design => design.parameters.find(entry => entry.parameterId === "study_unit_content_word_target");
      const saveSourceChanges = async (page, action) => {
        const saved = page.waitForResponse(response => response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/functions/v1/aralearn-course-api/v1/courses/" + courseId + "/sources/changes");
        await action();
        const response = await saved;
        expect(response.status()).toBe(200);
        expect(await response.json()).toMatchObject({ ok: true, data: {
          courseRevision: response.request().postDataJSON().expectedCourseRevision + 1
        } });
      };
      context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block",
        permissions: ["local-network-access"] });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route(url => url.origin === ORIGIN && url.pathname === "/", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: withProjectConnectSource(await response.text(), PROJECT_URL) });
      });
      await page.route("**/runtime-config.js", route => route.fulfill({ contentType: "text/javascript", body:
        "globalThis.__ARALEARN_ENV__=Object.freeze(" + JSON.stringify({ supabaseUrl: PROJECT_URL,
          supabasePublishableKey: PUBLIC_KEY, developmentRuntime: true }) + ");" }));
      await page.goto("/?acesso=entrar");
      await page.getByLabel("E-mail").fill(email);
      await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page.getByRole("button", { name: "Configurações" })).toBeVisible();
      await page.getByRole("combobox", { name: "Selecionar curso", exact: true }).selectOption(courseId);
      await page.getByRole("button", { name: "Ações deste curso", exact: true }).click();
      await page.getByRole("menuitem", { name: "Fontes e arquivos", exact: true }).click();
      const filesDialog = page.getByRole("dialog", { name: "Fontes e arquivos", exact: true });
      await expect(filesDialog).toBeVisible();
      const sourceSheet = filesDialog.locator("[data-source-detail-dialog]");
      await filesDialog.locator('.course-source-card a[data-source-action="open-source"][data-source-id="' + SOURCE_ID + '"]').click();
      await expect(sourceSheet).toBeVisible();
      await expect(sourceSheet.locator(".course-source-display-title")).toHaveText("Obra · Documento de consulta sintético");
      await verifySheetGeometry(page, filesDialog, "fontes-contexto", info);
      await sourceSheet.getByRole("button", { name: "Editar fonte", exact: true }).click();
      const sourceForm = filesDialog.locator('[data-source-form="source"]');
      await expect(sourceForm).toBeVisible();
      await sourceForm.getByLabel("Título, quando conhecido", { exact: true }).fill("Documento de consulta revisado");
      await sourceForm.getByLabel("Referência escrita pelo autor", { exact: true })
        .fill("Documento de consulta revisado. Referência sintética do ensaio.");
      const access = sourceForm.locator('[data-source-section="access"]');
      if (!await access.evaluate(section => section.open)) await access.locator("summary").click();
      await access.locator('select[name="studyVisibility"]').selectOption("citation");
      await saveSourceChanges(page, () => sourceForm.getByRole("button", { name: "Salvar fonte", exact: true }).click());
      await expect(sourceSheet.locator(".course-source-display-title")).toHaveText("Obra · Documento de consulta revisado");
      await expect(sourceSheet.locator(".course-source-current .source-formatted-reference")).toContainText("Referência sintética do ensaio.");
      const sourceDetail = (await readSource({ mode: "source", sourceId: SOURCE_ID })).items[0];
      expect(sourceDetail).toMatchObject({ title: "Documento de consulta revisado", citationMode: "manual",
        studyVisibility: "citation", citationText: "Documento de consulta revisado. Referência sintética do ensaio." });
      const anchorsDetails = sourceSheet.locator('details[data-source-disclosure="anchors"]');
      if (!await anchorsDetails.evaluate(node => node.open)) await anchorsDetails.locator(":scope > summary").click();
      await expect(anchorsDetails).toHaveAttribute("open", "");
      await anchorsDetails.getByRole("button", { name: "Adicionar âncora", exact: true }).click();
      const anchorForm = sourceSheet.locator('[data-source-form="anchor"]');
      await anchorForm.getByLabel("Página inicial", { exact: true }).fill("1");
      await anchorForm.getByLabel("Página final", { exact: true }).fill("1");
      await anchorForm.getByLabel("Localizador para pessoas", { exact: true }).fill("Seção sintética de consulta");
      await anchorForm.getByLabel("Trecho para conferência", { exact: true }).fill("Passagem sintética do ensaio local.");
      await saveSourceChanges(page, () => anchorForm.getByRole("button", { name: "Salvar âncora", exact: true }).click());
      await expect(sourceSheet.locator('[data-source-form="anchor"]')).toHaveCount(0);
      let sourceWithAnchor;
      await expect.poll(async () => {
        sourceWithAnchor = (await readSource({ mode: "source", sourceId: SOURCE_ID })).items[0];
        return sourceWithAnchor.anchors.length;
      }).toBe(1);
      expect(sourceWithAnchor.anchors[0]).toMatchObject({ humanLocator: "Seção sintética de consulta",
        selector: { kind: "page_range", startPage: 1, endPage: 1 } });
      await expect(sourceSheet).toContainText("Seção sintética de consulta · Página 1");
      await sourceSheet.getByRole("button", { name: "Voltar ao catálogo", exact: true }).click();
      await expect(sourceSheet).toBeHidden();
      await filesDialog.getByRole("button", { name: "Fechar", exact: true }).click();
      await expect(filesDialog).toBeHidden();

      const revisionBeforeLink = await revision();
      const target = await targetRead();
      const linked = await client.mutateCourseSources({ courseId, expectedRevision: revisionBeforeLink, requestId: crypto.randomUUID(), sourceCommand: {
        type: "set_target_sources", targetKind: "study_unit", targetId: UNIT_ID,
        expectedTargetVersion: target.targetVersion,
        sourceLinks: [{ linkId: "vinculo-contextual-sintetico", sourceId: SOURCE_ID, relation: "adapted_from",
          roles: ["technical_conceptual"], anchors: [{ anchorId: sourceWithAnchor.anchors[0].anchorId }],
          occurrences: [{ occurrenceId: "ocorrencia-contextual-sintetica", slot: "content",
            resourceId, path: "text", quote: citedText, prefix: null, suffix: null }] }]
      } });
      expect(linked).toMatchObject({ courseId, changed: true, courseRevision: revisionBeforeLink + 1,
        change: { type: "set_target_sources", subjectId: UNIT_ID } });
      const persistedTarget = await targetRead();
      expect(persistedTarget.sourceLinks).toHaveLength(1);
      expect(persistedTarget.sourceLinks[0]).toMatchObject({ linkId: "vinculo-contextual-sintetico", sourceId: SOURCE_ID,
        relation: "adapted_from", roles: ["technical_conceptual"],
        anchors: [{ anchorId: sourceWithAnchor.anchors[0].anchorId }] });
      expect(persistedTarget.sourceLinks[0].occurrences).toHaveLength(1);
      expect(persistedTarget.sourceLinks[0].occurrences[0]).toMatchObject({ occurrenceId: "ocorrencia-contextual-sintetica",
        slot: "content", resourceId, path: "text", quote: citedText, prefix: null, suffix: null });

      const designBeforeEdit = await designRead("study_unit", UNIT_ID);
      expect(unitParameter(designBeforeEdit)).toMatchObject({
        parameterId: "study_unit_content_word_target",
        localAssignment: { mode: "fixed", value: 320, origin: "author" },
        effectiveAssignment: { mode: "fixed", value: 320, inherited: false }
      });
      const courseBeforeEdit = await designRead();
      expect(courseBeforeEdit.parameters).toHaveLength(12);
      await client.mutateCourseDesign({ courseId, expectedRevision: await revision(), designCommand: {
        type: "set_parameter", parameterId: "authoring_chat_interaction", scope: { kind: "course", ref: courseId },
        value: "debate", origin: "author", reason: "Preferência do curso preservada durante a edição manual." } });
      const designWithInheritance = await designRead("study_unit", UNIT_ID);
      expect(unitParameter(designWithInheritance).effectiveAssignment.value).toBe(320);
      expect(designWithInheritance.parameters.find(entry => entry.parameterId === "authoring_chat_interaction").effectiveAssignment)
        .toMatchObject({ mode: "fixed", value: "debate", inherited: true });

      const revisionBeforeSave = await revision();
      const textBeforeSave = (await client.getCourseEntities(courseId, { revision: revisionBeforeSave })).items
        .find(item => item.entityType === "study_unit" && item.entityId === UNIT_ID).content.content[0].data.text;
      expect(textBeforeSave).toBe(units[0].content[0].data.text);
      const compositionRequests = [];
      page.on("request", request => {
        if (request.method() === "POST" &&
            new URL(request.url()).pathname === "/functions/v1/aralearn-course-api/v1/courses/" + courseId + "/composition") {
          compositionRequests.push(request.postDataJSON());
        }
      });
      await page.goto("/#/estudo/" + courseId + "/module-fixture-minimal/lesson-fixture-minimal/micro-fixture-minimal/" + UNIT_ID);
      await expect(page.locator(".runtime-card-title")).toHaveText("Regra central");
      await expect(page.getByRole("button", { name: "Referência 1", exact: true })).toBeVisible();
      const modes = page.locator(".study-mode-actions");
      await modes.getByRole("button", { name: "Editar", exact: true }).click();
      await page.locator('[data-study-manual-target="study_unit"]').click();
      const titleField = page.locator("[data-study-manual-title]");
      await expect(titleField).toHaveText("Regra central");
      await titleField.fill("Rascunho contextual preservado");
      await page.getByRole("button", { name: "Salvar edição", exact: true }).click();
      await expect(page.getByText("Edição salva.", { exact: true })).toBeAttached();
      expect(compositionRequests).toHaveLength(1);
      expect(compositionRequests[0]).toMatchObject({ expectedRevision: revisionBeforeSave, applicationOrigin: "manual",
        upserts: [{ entityType: "study_unit", entityId: UNIT_ID }] });
      expect(compositionRequests[0].sourceAttributionApplications).toEqual([{
        studyUnitId: UNIT_ID, sourceLinks: persistedTarget.sourceLinks
      }]);
      await expect.poll(revision).toBe(revisionBeforeSave + 1);
      await expect(page.locator(".runtime-card-title")).toHaveText("Rascunho contextual preservado");
      expect((await targetRead()).sourceLinks).toEqual(persistedTarget.sourceLinks);
      const designAfter = await designRead("study_unit", UNIT_ID);
      expect(unitParameter(designAfter).localAssignment).toMatchObject({ mode: "fixed", value: 320, origin: "author" });
      expect(unitParameter(designAfter).effectiveAssignment).toMatchObject({ value: 320, inherited: false });
      expect((await client.getCourseEntities(courseId, { revision: await revision() })).items
        .find(item => item.entityType === "study_unit" && item.entityId === UNIT_ID).content.content[0].data.text)
        .toBe(units[0].content[0].data.text);

      await page.reload();
      await expect(page.locator(".runtime-card-title")).toHaveText("Rascunho contextual preservado");
      await expect(page.getByRole("button", { name: "Referência 1", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Referência 1", exact: true }).click();
      const unitSources = page.getByRole("dialog", { name: "Fontes da unidade", exact: true });
      const unitReferences = unitSources.getByRole("region", { name: "Referências desta unidade", exact: true });
      await expect(unitReferences).toContainText("Documento de consulta revisado");
      await expect(unitReferences).toContainText("Referência sintética do ensaio.");
      await page.screenshot({ path: info.outputPath("contexto-revisado-390.png"), fullPage: true });
      expect(errors).toEqual([]);
    } finally {
      await context?.close().catch(() => {});
      if (courseId) {
        const removed = await client.maintainCourse({ courseId, operation: "delete_owned_course", confirmed: true, requestId: crypto.randomUUID() });
        expect(removed.fileCleanupPending).toBe(false);
      }
      if (user) {
        const deleted = await removeLocalUser(FIXTURE_CONFIG, user.id);
        expect([200, 204, 404]).toContain(deleted.response.status);
      }
      await info.attach("local-fixture-cleanup", { contentType: "application/json", body: JSON.stringify({
        courseId, userId: user?.id, ledger: await localFixtureLedgerSummary(FIXTURE_CONFIG)
      }) });
    }
  });
});
