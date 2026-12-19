import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { mergeCourseAuthoringParts } from "../../src/domain/courseAuthoringParts.js";
import { createConfirmedLocalUser, createLocalFixtureClient, removeLocalUser, signInLocalUser } from "../support/localSupabaseE2e.js";

const ENABLED = process.env.ARALEARN_E2E_REAL_SUPABASE === "1";
const URL = String(process.env.ARALEARN_SUPABASE_URL || "").replace(/\/+$/u, "");
const PUBLIC_KEY = String(process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY || "");
const ADMIN_KEY = String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "");
const ORIGIN = "http://127.0.0.1:" + (process.env.ARALEARN_E2E_PORT || "4182");
const PASSWORD = "Synthetic-parts-304-A9!";
const FIXTURE_CONFIG = { projectUrl: URL, publishableKey: PUBLIC_KEY, adminKey: ADMIN_KEY };
const COURSE_TITLE = "Lotes sintéticos304";

function withProjectConnectSource(source, projectUrl) {
  return source
    .replaceAll("__ARALEARN_CONNECT_SRC__", projectUrl)
    .replace(/(^|;)(\s*connect-src\s+)([^;"]*)/u, (match, separator, directive, sources) =>
      sources.split(/\s+/u).includes(projectUrl) ? match :
        separator + directive + sources.trimEnd() + " " + projectUrl);
}

test("lotes locais dividem, reordenam e reúnem pelo contrato preservando mapa e unidades no Estudo", async ({ browser }, info) => {
  test.skip(!ENABLED, "Exige Supabase local explícito e migration304 aplicada.");
  test.setTimeout(180000);
  expect(URL).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u);
  expect(PUBLIC_KEY).not.toBe("");
  expect(ADMIN_KEY).not.toBe("");
  let user, client, courseId, context, page, primaryError, cleanupError;
  try {
    const email = "parts304-" + Date.now() + "-" + process.pid + "@aralearn.test";
    const createdUser = await createConfirmedLocalUser(FIXTURE_CONFIG, { email, password: PASSWORD, marker: "course-parts-local-304" });
    expect(createdUser.response.ok).toBe(true);
    user = createdUser.payload;
    const session = await signInLocalUser(FIXTURE_CONFIG, { email, password: PASSWORD });
    expect(session.response.ok).toBe(true);
    client = await createLocalFixtureClient(FIXTURE_CONFIG, { ownerId: user.id, accessToken: session.payload.access_token, origin: ORIGIN });
    await client.updatePersonProfile({ handle: "parts-" + user.id.slice(0, 8) });
    courseId = (await client.createCourse({ title: COURSE_TITLE,
      objective: "Reorganizar grupos sem mudar o currículo.", requestId: crypto.randomUUID() })).courseId;
    const adapter = new CourseSupabaseAdapter({ supabaseUrl: URL, serverApiKey: ADMIN_KEY, publishableKey: PUBLIC_KEY, publicAppUrl: ORIGIN,
      fetchImpl: async (url, init) => {
        const response = await fetch(url, init);
        if (!response.ok) await info.attach("fixture-database-error.txt", { body: await response.clone().text(), contentType: "text/plain" });
        return response;
      } });
    const scopeId = crypto.randomUUID();
    const micros = ["Primeiro", "Segundo", "Terceiro", "Quarto"];
    const mapRequest = { principal: { actorId: user.id }, courseId, requestId: crypto.randomUUID(),
      expectedCourseRevision: 1, expectedPlanVersion: 1, approved: false, curricularMap: {
        audience: "Pessoas iniciantes.", prerequisites: [], scopeItems: [{ id: scopeId, position: 0, statement: "Relacionar quatro casos." }],
        modules: [{ moduleId: "parts-module", position: 0, title: "Módulo estável", objective: "Relacionar os casos.",
          lessons: [{ lessonId: "parts-lesson", position: 0, title: "Lição estável", objective: "Percorrer os casos.",
            microsequences: micros.map((title, position) => ({ microsequenceId: "parts-micro-" + position, position,
              title, objective: "Desenvolver " + title.toLowerCase() + " caso.", dependencyMicrosequenceIds: [], scopeItemIds: [scopeId],
              explanationPlan: { purpose: "Explicar o " + title.toLowerCase() + " caso antes de compará-lo aos demais.",
                prerequisites: [], relations: ["Comparar os quatro casos do percurso."], sourceIds: [] } })) }] }]
      } };
    const preparedMap = await adapter.saveCourseCurricularMap(mapRequest);
    const inspectedMap = await adapter.getCourseCurricularMap({ principal: { actorId: user.id }, courseId });
    expect(inspectedMap.courseRevision).toBe(preparedMap.courseRevision);
    expect(inspectedMap.planVersion).toBe(preparedMap.planVersion);
    expect(inspectedMap.map.modules[0].lessons[0].microsequences).toHaveLength(micros.length);
    await adapter.approveCourseCurricularMap({ principal: { actorId: user.id }, courseId, reference: inspectedMap.mapApprovalReference });
    const revision = async () => (await client.getCourse(courseId)).revision;
    await client.requestCourseApi("/v1/courses/" + courseId + "/composition", { method: "POST", body: {
      expectedRevision: await revision(), requestId: crypto.randomUUID(), deletes: [],
      upserts: micros.map((title, index) => ({ entityType: "study_unit", entityId: "parts-unit-" + index,
        parentType: "microsequence", parentId: "parts-micro-" + index, position: 1,
        content: { title: "Unidade " + title.toLowerCase(), role: "theory",
          content: [{ id: "parts-text-" + index, package: "aralearn.resource.paragraph", version: "1.0.0",
            data: { text: "Conteúdo literal do " + title.toLowerCase() + " caso." } }],
          response: null, feedback: [], topics: [] } })),
      sourceAttributionApplications: micros.map((_, index) => ({ studyUnitId: "parts-unit-" + index, sourceLinks: [] }))
    } });
    const planning = () => client.loadAuthoringPlan(courseId);
    for (const [title, indices] of [["Lote inicial", [0, 1, 2]], ["Lote final", [3]]]) {
      const snapshot = await planning();
      await client.saveCourseAuthoringPart({ courseId, expectedCourseRevision: snapshot.courseRevision,
        expectedPlanVersion: snapshot.plan.version, requestId: crypto.randomUUID(), part: {
          partId: null, position: snapshot.plan.parts.length, title, intent: "Intenção de " + title + ".",
          progression: ["Progressão de " + title + "."],
          microsequences: indices.map((index, position) => ({ microsequenceId: "parts-micro-" + index, position })) } });
    }
    const before = await planning();
    expect(before.plan.parts.map(item => item.title)).toEqual(["Lote inicial", "Lote final"]);
    const initialPart = before.plan.parts[0];
    const finalPart = before.plan.parts[1];
    expect(initialPart.microsequences.map(item => item.id)).toEqual(["parts-micro-0", "parts-micro-1", "parts-micro-2"]);
    expect(finalPart.microsequences.map(item => item.id)).toEqual(["parts-micro-3"]);
    const entities = async () => (await client.getCourseEntities(courseId, { revision: await revision(), ownerOnly: true, limit: 50 })).items;
    const originalEntities = await entities();
    expect(originalEntities.length).toBe(10);
    await writeFile(info.outputPath("fixture-identities.json"), JSON.stringify({ courseId, ownerId: user.id }, null, 2));

    let snapshot = await planning();
    const split = await client.saveCourseAuthoringPart({ courseId, expectedCourseRevision: snapshot.courseRevision,
      expectedPlanVersion: snapshot.plan.version, requestId: crypto.randomUUID(), part: {
        partId: null, position: 1, title: "Lote intermediário", intent: "Intenção de Lote intermediário.",
        progression: ["Progressão de Lote intermediário."],
        microsequences: ["parts-micro-1", "parts-micro-2"].map((microsequenceId, position) => ({ microsequenceId, position })) } });
    expect(split).toMatchObject({ contract: "aralearn.course-authoring-part-change.v1", courseId, changed: true,
      courseRevision: snapshot.courseRevision + 1, planVersion: snapshot.plan.version + 1 });
    const middleId = split.authoringPartId;
    snapshot = await planning();
    expect(snapshot.plan.parts.map(item => item.title)).toEqual(["Lote inicial", "Lote intermediário", "Lote final"]);
    expect(snapshot.plan.parts.map(item => item.microsequences.map(micro => micro.id))).toEqual([
      ["parts-micro-0"], ["parts-micro-1", "parts-micro-2"], ["parts-micro-3"]
    ]);
    const [initialId, orderedMiddleId, finalId] = snapshot.plan.parts.map(item => item.id);
    expect(orderedMiddleId).toBe(middleId);
    const partPayload = part => ({
      partId: part.id, position: part.position, title: part.title, intent: part.intent,
      progression: [...part.progression],
      microsequences: part.microsequences.map((micro, position) => ({ microsequenceId: micro.id, position }))
    });
    const middlePart = snapshot.plan.parts[1];
    const reordered = await client.saveCourseAuthoringPart({ courseId, expectedCourseRevision: snapshot.courseRevision,
      expectedPlanVersion: snapshot.plan.version, requestId: crypto.randomUUID(),
      part: { ...partPayload(middlePart), position: 0 } });
    expect(reordered).toMatchObject({ changed: true, authoringPartId: middleId,
      courseRevision: snapshot.courseRevision + 1, planVersion: snapshot.plan.version + 1 });
    snapshot = await planning();
    expect(snapshot.plan.parts.map(item => item.id)).toEqual([middleId, initialId, finalId]);
    const mergedPart = mergeCourseAuthoringParts(snapshot.plan.parts);
    expect(mergedPart.partId).toBe(middleId);
    const merged = await client.saveCourseAuthoringPart({ courseId, expectedCourseRevision: snapshot.courseRevision,
      expectedPlanVersion: snapshot.plan.version, requestId: crypto.randomUUID(),
      part: { ...mergedPart, title: "Lote reunido" } });
    expect(merged).toMatchObject({ changed: true, authoringPartId: middleId,
      courseRevision: snapshot.courseRevision + 1, planVersion: snapshot.plan.version + 1 });
    snapshot = await planning();
    expect(snapshot.plan.parts).toHaveLength(1);
    expect(snapshot.plan.parts[0]).toMatchObject({ id: middleId, title: "Lote reunido" });
    expect(snapshot.plan.parts[0].microsequences.map(item => item.id)).toEqual([
      "parts-micro-1", "parts-micro-2", "parts-micro-0", "parts-micro-3"
    ]);
    expect(snapshot.plan.curriculum).toEqual(before.plan.curriculum);
    expect(await entities()).toEqual(originalEntities);

    context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block",
      permissions: ["local-network-access"] });
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(requestUrl => requestUrl.origin === ORIGIN && requestUrl.pathname === "/", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: withProjectConnectSource(await response.text(), URL) });
    });
    await page.route("**/runtime-config.js", route => route.fulfill({ status: 200, contentType: "text/javascript",
      body: "globalThis.__ARALEARN_ENV__=Object.freeze(" + JSON.stringify({ supabaseUrl: URL, supabasePublishableKey: PUBLIC_KEY, developmentRuntime: true }) + ");" }));
    await page.goto("/?acesso=entrar");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Configurações" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Selecionar curso", exact: true })).toHaveValue(courseId);
    const preview = page.locator(".home-course-selector-preview");
    await expect(preview).toContainText(COURSE_TITLE);
    await preview.getByRole("button", { name: "Abrir " + COURSE_TITLE, exact: true }).click();
    await expect(page.locator(".navigation-list article h3").first()).toHaveText("Módulo estável");
    await page.getByRole("button", { name: "Abrir módulo" }).first().click();
    await expect(page.locator("[data-study-destination-heading]")).toHaveText("Módulo estável");
    await page.getByRole("button", { name: "Abrir lição" }).first().click();
    await expect(page.locator("[data-study-destination-heading]")).toHaveText("Lição estável");
    const secondMicro = page.locator(".navigation-list article").filter({ hasText: "Segundo" });
    await expect(secondMicro.getByRole("heading", { name: "Segundo", exact: true })).toBeVisible();
    await secondMicro.getByRole("button", { name: "Abrir microssequência didática", exact: true }).click();
    await expect(page.locator("[data-study-destination-heading]")).toHaveText("Segundo");
    await page.getByRole("button", { name: "Abrir unidade de estudo", exact: true }).click();
    await expect(page.getByText("Conteúdo literal do segundo caso.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("estudo-lotes-390.png"), fullPage: true });
    await page.getByRole("button", { name: "Voltar" }).click();
    await expect(page.locator("[data-study-destination-heading]")).toHaveText("Segundo");
    await expect(page.locator("[data-action='open-study-unit']").first()).toBeFocused();
    await page.reload();
    await expect(page.locator(".home-course-selector-preview")).toContainText(COURSE_TITLE);
    expect(errors).toEqual([]);
  } catch (error) {
    primaryError = error;
    if (page && !page.isClosed()) {
      await info.attach("ui-failure.html", { body: await page.content(), contentType: "text/html" });
      await page.screenshot({ path: info.outputPath("ui-failure.png") });
    }
  } finally {
    await context?.close();
    let removed = !courseId;
    if (courseId && client) try {
      const result = await client.maintainCourse({ courseId, operation: "delete_owned_course", confirmed: true, requestId: crypto.randomUUID() });
      expect(result.fileCleanupPending).toBe(false);
      removed = true;
    } catch (error) { cleanupError = error; }
    if (removed && user) {
      const deleted = await removeLocalUser(FIXTURE_CONFIG, user.id);
      expect([200, 204, 404]).toContain(deleted.response.status);
    }
  }
  if (primaryError) throw primaryError;
  if (cleanupError) throw cleanupError;
});
