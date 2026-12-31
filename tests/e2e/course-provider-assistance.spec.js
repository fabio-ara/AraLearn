import { courseDesignFixture } from "../helpers/courseDesignFixture.js";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const fixture = JSON.parse(await readFile(new URL(
  "../fixtures/package/project-minimal.json",
  import.meta.url
), "utf8"));

fixture.courses[0].id = "10000000-0000-4000-8000-000000000001";
const fixtureConfiguration = courseDesignFixture({ courseId: fixture.courses[0].id,
  moduleId: "module-fixture-minimal", lessonId: "lesson-fixture-minimal",
  microsequenceId: "micro-fixture-minimal", studyUnitId: "card-fixture-minimal-regra" });

async function installHarness(page, { delayed = false, configured = true } = {}) {
  await page.route("**/main.js", (route) => route.fulfill({
    status: 200,
    contentType: "text/javascript",
    body: ""
  }));
  await page.goto("/");
  await page.evaluate(async ({ project, configuration, delayed, configured }) => {
    globalThis.__courseAssistanceConfiguration = structuredClone(configuration);
    const {
      createCourseProviderAssistance,
      createCourseProviderSession
    } = await import("/src/ui/CourseProviderAssistance.js");
    const selection = {
      courseId: "10000000-0000-4000-8000-000000000001",
      moduleId: "module-fixture-minimal",
      lessonId: "lesson-fixture-minimal",
      microsequenceId: "micro-fixture-minimal",
      studyUnitId: "card-fixture-minimal-regra",
      studyUnitIndex: 0
    };
    const original = structuredClone(project.courses[0].modules[0].lessons[0]
      .microsequences[0].studyUnits[0]);
    const candidate = structuredClone(original);
    candidate.title = "Regra central discutida";
    candidate.content[0].data.text = "Uma regra liga condições a consequências observáveis.";
    document.body.innerHTML = '<main><button id="trigger" type="button">Assistir</button>' +
      `<article id="preview" tabindex="-1">${original.content[0].data.text}</article></main>`;
    const probe = {
      calls: 0,
      discussionCalls: 0,
      generationCalls: 0,
      drafts: 0,
      current: original
    };
    const session = createCourseProviderSession();
    if (configured) {
      session.update({
        providerId: "deepseek",
        model: "deepseek-flash",
        apiKey: "stub-credential"
      });
    }
    const response = (value) => ({
      ok: true,
      status: 200,
      async json() {
        return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }] };
      }
    });
    const assistanceOptions = {
      documentValue: document,
      windowValue: window,
      session,
      runtimeConfig: {
        developmentRuntime: true,
        assistAllowedOrigins: ["https://api.deepseek.com"]
      },
      fetchImpl: async (_url, init) => {
        const request = JSON.parse(init.body);
        const prompt = JSON.parse(request.messages[1].content);
        if (prompt.indice) return response({ content: [], ...(prompt.funcaoAtual === "theory" ? {} : { response: [] }), feedback: [] });
        if (prompt.review) return response({ errors: [] });
        const generation = Boolean(prompt.confirmedProposal);
        probe.calls += 1;
        if (generation) probe.generationCalls += 1;
        else probe.discussionCalls += 1;
        if (!generation && (delayed || globalThis.__delayNextDiscussion)) {
          globalThis.__delayNextDiscussion = false;
          await new Promise((resolve) => { globalThis.__resolveCourseAssistance = resolve; });
        }
        if (!generation && globalThis.__rejectNextDiscussion) {
          globalThis.__rejectNextDiscussion = false;
          return {
            ok: true,
            status: 200,
            async json() {
              return { choices: [{ finish_reason: "stop", message: { content: "resposta sem estrutura" } }] };
            }
          };
        }
        if (!generation && globalThis.__discussOnly) {
          return response({ message: "Podemos discutir a explicação sem alterar o conteúdo.", proposal: null });
        }
        if (generation && globalThis.__rejectGeneration) {
          return response({ message: "Inválida", candidate: { ...candidate, content: [] } });
        }
        if (generation) return response({ message: "A explicação foi revisada.", candidate });
        return probe.discussionCalls === 1
          ? response({
            message: "Podemos tornar a relação causal mais explícita.",
            proposal: {
              summary: "Reescrever a explicação preservando o componente de parágrafo.",
              changes: ["Explicitar a relação entre condição e consequência."],
              scope: "study_unit",
              componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
            }
          })
          : response({
            message: "A proposta agora preserva também o exemplo atual.",
            proposal: {
              summary: "Reescrever a explicação e preservar o exemplo atual.",
              changes: [
                "Explicitar a relação entre condição e consequência.",
                "Preservar o exemplo atual."
              ],
              scope: "study_unit",
              componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
            }
          });
      }
    };
    const assistance = createCourseProviderAssistance(assistanceOptions);
    globalThis.__courseAssistanceFetch = assistanceOptions.fetchImpl;
    const preview = document.querySelector("#preview");
    const paint = (unit) => {
      probe.current = structuredClone(unit);
      preview.textContent = unit.content[0].data.text;
    };
    document.querySelector("#trigger").addEventListener("click", (event) => assistance.open({
      trigger: event.currentTarget,
      project,
      configuration,
      selection,
      scope: "study_unit",
      targetTitle: original.title,
      writeTargetId: "study_unit",
      onApplyDraft(prepared) {
        if (globalThis.__rejectApply) throw new Error("Falha de contrato simulada ao aplicar");
        probe.drafts += 1; paint(prepared.candidate);
      }
    }));
    globalThis.__courseAssistanceProbe = probe;
    globalThis.__courseAssistance = assistance;
    globalThis.__courseAssistanceSession = session;
  }, { project: fixture, configuration: fixtureConfiguration, delayed, configured });
}

test("minichat refina, prepara prévia comparável e aplica somente por escolha explícita", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await installHarness(page);
  await page.locator("#trigger").click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Unidade: Regra central/u))
    .toHaveClass(/visually-hidden/u);
  const initialHeight = (await dialog.boundingBox()).height;
  await dialog.getByRole("button", { name: "Configurar IA" }).click();
  expect((await dialog.boundingBox()).height).toBe(initialHeight);
  const connectionLayout = await dialog.evaluate((sheet) => {
    const body = sheet.querySelector(".course-assistance-body").getBoundingClientRect();
    const controls = [
      ...sheet.querySelectorAll(".course-assistance-connection-fields label")
    ].map((node) => {
      const bounds = node.getBoundingClientRect();
      return {
        top: bounds.top,
        bottom: bounds.bottom,
        within: bounds.top >= body.top && bounds.bottom <= body.bottom
      };
    });
    return { body: { top: body.top, bottom: body.bottom }, controls };
  });
  expect(connectionLayout.controls).toEqual(connectionLayout.controls.map((control) => ({
    ...control,
    within: true
  })));
  await dialog.getByRole("button", { name: "Configurar IA" }).click();
  await dialog.getByLabel("Mensagem").fill("Explique e proponha uma revisão.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByRole("heading", { name: "Proposta" })).toBeVisible();
  await expect(dialog.getByText("Reescrever a explicação", { exact: false })).toBeVisible();
  expect((await dialog.boundingBox()).height).toBe(initialHeight);
  await expect(dialog.getByLabel("Mensagem")).toBeFocused();
  expect(await dialog.evaluate((sheet) => {
    const composer = sheet.querySelector("form").getBoundingClientRect();
    const bounds = sheet.getBoundingClientRect();
    return composer.bottom <= bounds.bottom && composer.top >= bounds.top;
  })).toBe(true);
  await expect(page.locator("#preview")).toContainText("conjunção");
  expect(await page.evaluate(() => globalThis.__courseAssistanceProbe.drafts)).toBe(0);

  await page.evaluate(() => { globalThis.__delayNextDiscussion = true; });
  await dialog.getByLabel("Mensagem").fill("Preserve também o exemplo atual.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByRole("heading", { name: "Proposta" })).toBeVisible();
  await expect(dialog.getByText("Reescrever a explicação preservando", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Preparar prévia" })).toBeDisabled();
  await expect(page.locator("#preview")).toContainText("conjunção");
  await page.evaluate(() => globalThis.__resolveCourseAssistance?.());
  await expect(dialog.getByText("Preservar o exemplo atual.", { exact: true })).toBeVisible();

  await page.evaluate(() => { globalThis.__rejectNextDiscussion = true; });
  await dialog.getByLabel("Mensagem").fill("Dê outra justificativa.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText("Não foi possível concluir a conversa.");
  await expect(dialog.getByRole("alert")).not.toContainText(/formato estruturado|endpoint/iu);
  await expect(dialog.getByText("Reescrever a explicação e preservar", { exact: false })).toBeVisible();
  await expect(page.locator("#preview")).toContainText("conjunção");

  await dialog.getByRole("button", { name: "Preparar prévia" }).click();
  const preview = dialog.getByRole("region", { name: "Prévia da alteração" });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("consequências observáveis");
  expect((await dialog.boundingBox()).height).toBe(initialHeight);
  const screenshotPath = testInfo.outputPath("minichat-previa-390.png");
  await page.screenshot({ path: screenshotPath });
  await testInfo.attach("minichat-previa-390.png", { path: screenshotPath, contentType: "image/png" });
  await expect(page.locator("#preview")).toContainText("conjunção");
  expect(await page.evaluate(() => globalThis.__courseAssistanceProbe.drafts)).toBe(0);
  await preview.getByRole("button", { name: "Original", exact: true }).click();
  await expect(preview).toContainText("conjunção");
  await preview.getByRole("button", { name: "Prévia", exact: true }).click();
  await expect(preview).toContainText("consequências observáveis");
  await page.evaluate(() => { globalThis.__rejectApply = true; });
  await preview.getByRole("button", { name: "Aplicar ao rascunho" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Não foi possível aplicar");
  await expect(page.locator("#preview")).toContainText("conjunção");
  await page.evaluate(() => { globalThis.__rejectApply = false; });
  await preview.getByRole("button", { name: "Aplicar ao rascunho" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#preview")).toContainText("consequências observáveis");
  expect(await page.evaluate(() => ({
    calls: globalThis.__courseAssistanceProbe.calls,
    discussions: globalThis.__courseAssistanceProbe.discussionCalls,
    generations: globalThis.__courseAssistanceProbe.generationCalls,
    drafts: globalThis.__courseAssistanceProbe.drafts
  }))).toEqual({ calls: 4, discussions: 3, generations: 1, drafts: 1 });
});

test("debate não cria proposta e prévia descartada ou inválida preserva original", async ({ page }) => {
  await installHarness(page);
  await page.locator("#trigger").click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  await page.evaluate(() => { globalThis.__discussOnly = true; });
  await dialog.getByLabel("Mensagem").fill("Explique sem alterar.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByText("Podemos discutir a explicação sem alterar o conteúdo.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Preparar prévia" })).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__courseAssistanceProbe.generationCalls)).toBe(0);
  await page.evaluate(() => { globalThis.__discussOnly = false; });
  await dialog.getByLabel("Mensagem").fill("Agora proponha uma revisão.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await dialog.getByRole("button", { name: "Preparar prévia" }).click();
  await dialog.getByRole("button", { name: "Descartar prévia" }).click();
  await expect(dialog.getByRole("region", { name: "Prévia da alteração" })).toHaveCount(0);
  await expect(page.locator("#preview")).toContainText("conjunção");
  await page.evaluate(() => { globalThis.__rejectGeneration = true; });
  await dialog.getByRole("button", { name: "Preparar prévia" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Aplicar ao rascunho" })).toHaveCount(0);
  await expect(page.locator("#preview")).toContainText("conjunção");
  expect(await page.evaluate(() => globalThis.__courseAssistanceProbe.drafts)).toBe(0);
});

test("rascunho de assistência conserva revisão original, bloqueia refresh e mantém conteúdo em conflito", async ({ page }, testInfo) => {
  await installHarness(page);
  await page.evaluate(async (project) => {
    const { createCourseStudyApplication } = await import("/src/study/CourseStudyApplication.js");
    globalThis.fetch = globalThis.__courseAssistanceFetch;
    globalThis.__ARALEARN_ENV__ = { assistAllowedOrigins: ["https://api.deepseek.com"] };
    document.body.innerHTML = '<main id="study-proof"></main>';
    const course = project.courses[0];
    const moduleValue = course.modules[0];
    const lesson = moduleValue.lessons[0];
    const microsequence = lesson.microsequences[0];
    const unit = microsequence.studyUnits[0];
    const state = { revision: 1, version: 1, ownership: "owned", writes: [], refreshes: 0 };
    const repository = {
      loadAssistanceConfiguration: async () => structuredClone(globalThis.__courseAssistanceConfiguration),
      loadProgress: () => ({ version: 1, lessons: {} }), loadStudyNavigation: () => null,
      loadCourseSummaries: () => [{ courseId: course.id, title: course.title, revision: state.revision,
        ownership: state.ownership, canEdit: state.ownership === "owned", canObserve: true }],
      loadStudyUnitCompositionContext: () => ({ courseRevision: state.revision,
        studyUnitVersion: state.version, didacticMicrosequenceId: microsequence.id }),
      loadRuntimeStatus: () => ({}), loadReviewItems: () => [], hasMoreReviewItems: () => false,
      loadAnnotationsForPath: () => [], isStudyUnitMarkedForReview: () => false,
      loadProject: () => structuredClone(project), loadCourse: async () => structuredClone(project),
      refreshPersonalState: async () => { state.refreshes += 1; return structuredClone(project); }
    };
    const app = createCourseStudyApplication({
      root: document.querySelector("main"), repository,
      initialProject: project, providerAssistanceSession: globalThis.__courseAssistanceSession,
      onSaveManualEdit: async (value) => {
        state.writes.push(value);
        if (state.unknown) throw Object.assign(new Error("Falha de rede simulada"), { code: "NETWORK_ERROR" });
        throw Object.assign(new Error("Conflito de revisão"), { status: 409 });
      }
    });
    await app.openEntityPath([course.id, moduleValue.id, lesson.id, microsequence.id, unit.id]);
    globalThis.__assistanceStudyProof = { app, state };
  }, fixture);
  await page.evaluate(() => { globalThis.__courseAssistanceConfiguration.courseRevision = 2; });
  await page.getByRole("button", { name: "Assistência por IA", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Assistência por IA" })).toHaveCount(0);
  await expect(page.locator("#study-proof")).toContainText("Sincronize e reabra a assistência");
  expect(await page.evaluate(() => globalThis.__courseAssistanceProbe.calls)).toBe(0);
  const mismatchScreenshot = testInfo.outputPath("minichat-configuracao-divergente.png");
  await page.screenshot({ path: mismatchScreenshot });
  await testInfo.attach("minichat-configuracao-divergente.png", { path: mismatchScreenshot, contentType: "image/png" });
  await page.evaluate(() => { globalThis.__courseAssistanceConfiguration.courseRevision = 1; });
  await page.getByRole("button", { name: "Assistência por IA", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  await dialog.getByLabel("Mensagem").fill("Proponha uma revisão da explicação.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByRole("button", { name: "Aplicar ao rascunho" })).toBeVisible();
  await page.evaluate(() => {
    globalThis.__assistanceStudyProof.state.revision = 2;
    globalThis.__assistanceStudyProof.state.version = 2;
  });
  expect(await page.evaluate(() => globalThis.__assistanceStudyProof.app.refreshPersonalState())).toBe(false);
  await dialog.getByRole("button", { name: "Aplicar ao rascunho" }).click();
  expect(await page.evaluate(() => globalThis.__assistanceStudyProof.app.hasPendingManualEdit())).toBe(true);
  expect(await page.evaluate(() => globalThis.__assistanceStudyProof.app.refreshPersonalState())).toBe(false);
  await page.getByRole("button", { name: "Salvar proposta" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator("#study-proof")).toContainText("consequências observáveis");
  expect(await page.evaluate(() => globalThis.__assistanceStudyProof.state.writes.map((value) => ({
    revision: value.expectedCourseRevision, version: value.expectedVersion
  })))).toEqual([{ revision: 1, version: 1 }]);
  await page.evaluate(() => { globalThis.__assistanceStudyProof.state.unknown = true; });
  await page.getByRole("button", { name: "Salvar proposta" }).click();
  await expect(page.getByRole("button", { name: "Descartar rascunho", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Descartar rascunho", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("não desfaz uma gravação no curso");
  await expect(page.locator("#study-proof")).toContainText("consequências observáveis");
  await page.evaluate(() => { globalThis.__assistanceStudyProof.state.ownership = "shared"; });
  await page.getByRole("button", { name: "Salvar proposta" }).click();
  expect(await page.evaluate(() => globalThis.__assistanceStudyProof.state.writes.length)).toBe(2);
  await page.getByRole("button", { name: "Confirmar descarte local sem confirmação da gravação" }).click();
  await expect(page.locator("#study-proof")).toContainText("conjunção");
  expect(await page.evaluate(() => globalThis.__assistanceStudyProof.state.refreshes)).toBe(0);
});

test("Escape restaura foco, preserva configuração e limpa a conversa", async ({ page }) => {
  await installHarness(page);
  await page.locator("#trigger").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#trigger")).toBeFocused();
  const snapshot = await page.evaluate(() => globalThis.__courseAssistance.sessionSnapshot());
  expect(snapshot.hasCredential).toBe(true);
  expect(snapshot.conversationTurnCount).toBe(0);
  const destroyed = await page.evaluate(() => {
    globalThis.__courseAssistanceSession.destroy();
    return globalThis.__courseAssistance.sessionSnapshot();
  });
  expect(destroyed.hasCredential).toBe(false);
});

test("configuração ausente preserva a mensagem e revela o primeiro campo necessário", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await installHarness(page, { configured: false });
  await page.locator("#trigger").click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  const connection = dialog.locator(".course-assistance-connection");
  const initialHeight = (await dialog.boundingBox()).height;

  await expect(connection.getByRole("button", {
    name: "Configurar IA"
  })).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.locator("[data-course-assistance-provider]"))
    .toBeFocused();
  const info = dialog.getByRole("button", { name: "Informações sobre a chave e o envio" });
  await info.press("Enter");
  const details = page.getByRole("dialog", { name: "Chave e envio de dados" });
  await expect(details).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(info).toBeFocused();
  await dialog.getByRole("button", { name: "Configurar IA" }).click();
  await expect(connection.getByRole("button", {
    name: "Configurar IA"
  })).toHaveAttribute("aria-expanded", "false");

  const draft = "Explique o problema antes de sugerir qualquer mudança.";
  await dialog.getByLabel("Mensagem").fill(draft);
  await dialog.getByRole("button", { name: "Enviar" }).click();

  await expect(connection.getByRole("button", {
    name: "Configurar IA"
  })).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.locator("[data-course-assistance-provider]"))
    .toBeFocused();
  await expect(dialog.getByLabel("Mensagem")).toHaveValue(draft);
  await expect(dialog.getByRole("alert")).toContainText("Escolha o serviço");
  expect((await dialog.boundingBox()).height).toBe(initialHeight);
  expect(await page.evaluate(() => ({
    calls: globalThis.__courseAssistanceProbe.calls,
    turns: globalThis.__courseAssistance.sessionSnapshot().conversationTurnCount
  }))).toEqual({ calls: 0, turns: 0 });
});

test("trocar provider ajusta modelos, apaga a chave anterior e não expõe endpoint", async ({ page }) => {
  await installHarness(page);
  await page.locator("#trigger").click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  await dialog.getByRole("button", { name: "Configurar IA" }).click();
  await dialog.locator("[data-course-assistance-provider]").selectOption("opencode-go");
  await expect(dialog.getByLabel("Modelo")).toHaveValue("deepseek-v4.1-flash");
  await dialog.getByLabel("Chave do OpenCode Go").fill("opencode-stub");
  await dialog.locator("[data-course-assistance-provider]").selectOption("deepseek");
  await expect(dialog.getByLabel("Modelo")).toHaveValue("deepseek-flash");
  await expect(dialog.getByLabel("Chave da DeepSeek")).toHaveValue("");
  await expect(dialog.getByText(/endpoint|relay|servidor local/iu)).toHaveCount(0);
  await expect(dialog.getByText("Privacidade e envio", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => globalThis.__courseAssistance.sessionSnapshot())).toMatchObject({
    providerId: "deepseek",
    model: "deepseek-flash",
    hasCredential: false,
    conversationTurnCount: 0
  });
});

test("resposta tardia depois de fechar não reabre conversa nem produz rascunho", async ({ page }) => {
  await installHarness(page, { delayed: true });
  await page.locator("#trigger").click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  await dialog.getByLabel("Mensagem").fill("Prepare uma mudança.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await page.keyboard.press("Escape");
  await page.evaluate(() => globalThis.__resolveCourseAssistance?.());
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => ({
    snapshot: globalThis.__courseAssistance.sessionSnapshot(),
    drafts: globalThis.__courseAssistanceProbe.drafts
  }))).toEqual({
    snapshot: expect.objectContaining({
      opened: false,
      conversationTurnCount: 0,
      hasProposal: false
    }),
    drafts: 0
  });
});

const mountStudyChat = async ({ project, unitConfig, microConfig, userId, navigation }) => {
  const { createStudyPanelMemory } = await import("/src/study/studyPanelMemory.js");
  const { CourseLocalStore } = await import("/src/persistence/CourseLocalStore.js");
  const store = userId ? await CourseLocalStore.open(indexedDB, { userId }) : null;
  const studyPanelMemory = createStudyPanelMemory(store);
  await studyPanelMemory.restore();
  const { createCourseStudyApplication } = await import("/src/study/CourseStudyApplication.js");
  const { createCourseProviderSession } = await import("/src/ui/CourseProviderAssistance.js");
  globalThis.__explanationFixture?.app?.destroy?.();
  document.body.innerHTML = '<main id="study-proof"></main>';
  const course = project.courses[0];
  const mod = course.modules[0];
  const lesson = mod.lessons[0];
  const micro = lesson.microsequences[0];
  const unit = micro.studyUnits[0];
  if (navigation) {
    unit.feedback = [];
    micro.explanation = { title: "As duas condições", content: [{ ...unit.content[0], id: "explicacao-p",
      data: { text: "A inscrição exige duas condições." } }] };
  }
  const state = { writes: [], requests: [], offline: false, revision: 1, store };
  globalThis.__studyChat = state;
  const session = createCourseProviderSession();
  session.update({ providerId: "deepseek", model: "deepseek-flash", apiKey: "test-only" });
  globalThis.__ARALEARN_ENV__ = { assistAllowedOrigins: ["https://api.deepseek.com"] };
  const repository = {
    loadAssistanceConfiguration: async (_, { scope }) => {
      const config = structuredClone(scope.kind === "study_unit" ? unitConfig : microConfig);
      config.scopeContext.current.ref = scope.ref;
      config.courseRevision = state.revision;
      return config;
    },
    setStudyUnitCompleted: async () => {},
    loadProgress: () => ({ version: 1, lessons: {} }), loadStudyNavigation: () => null,
    loadCourseSummaries: () => [{ courseId: course.id, title: course.title, revision: state.revision,
      ownership: "owned", canEdit: true, canObserve: true }],
    loadStudyUnitCompositionContext: () => ({ courseRevision: state.revision, studyUnitVersion: 1, didacticMicrosequenceId: micro.id }),
    loadRuntimeStatus: () => ({ offline: state.offline }), loadReviewItems: () => [], hasMoreReviewItems: () => false,
    loadAnnotationsForPath: () => [], isStudyUnitMarkedForReview: () => false,
    loadProject: () => structuredClone(project), loadCourse: async () => structuredClone(project)
  };
  const app = createCourseStudyApplication({
    root: document.querySelector("main"), repository, initialProject: project, studyPanelMemory,
    providerAssistanceSession: session,
    assistanceFetch: async (_, { body }) => {
      const prompt = JSON.parse(JSON.parse(body).messages[1].content);
      if (prompt.indice || prompt.review) return Response.json({ choices: [{ finish_reason: "stop",
        message: { content: JSON.stringify(prompt.indice ? { content: [], response: [], feedback: [] } : { errors: [] }) } }] });
      state.requests.push(prompt);
      if (prompt.message?.includes("demora")) {
        await new Promise(resolve => { state.release = resolve; });
      }
      const response = prompt.explanationOnly && prompt.message.startsWith("Revise")
        ? { message: "Detalhei as condições.", proposal: null, rewrites: [
            { id: "explicacao-p", before: "duas condições", after: "as duas condições ao mesmo tempo" }
          ] }
        : prompt.appendOnly ? prompt.confirmedProposal
        ? { message: "Exemplo pronto.", newStudyUnits: [{
            ...unit, id: "exemplo", title: "Um novo exemplo",
            content: [{ ...unit.content[0], id: "outro", data: { text: "Compare os dois casos." } }], feedback: []
          }] }
        : { message: "Posso incluir um exemplo.", proposal: { summary: "Praticar mais.",
            changes: ["Incluir um exemplo."], scope: "didactic_microsequence", componentNeeds: [] } }
        : prompt.message.startsWith("Explique") ? { message: "Sim. Ambas as proposições precisam ser verdadeiras.", proposal: null }
        : { message: "A condição fica mais precisa.", proposal: null, rewrites: [{
          id: unit.content[0].id, before: "só é verdadeira quando",
          after: prompt.previousCandidate ? "é verdadeira exatamente quando" : "é verdadeira se, e somente se,"
        }] };
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(response) } }] });
    },
    onSaveExplanation: async value => {
      state.writes.push(value);
      return { explanation: value.explanation, courseRevision: ++state.revision, reconciled: true, requestId: "synthetic" };
    },
    onSaveManualEdit: async value => {
      state.writes.push(value);
      return { studyUnit: value.studyUnit, courseRevision: ++state.revision, version: 2 };
    },
    onSaveAssistedStructure: async value => {
      state.writes.push(value);
      return { project: value.proposedProject, courseRevision: ++state.revision };
    }
  });
  state.sync = value => app.setSynchronizationState(value);
  state.back = () => app.handleBack();
  await app.openEntityPath([course.id, mod.id, lesson.id, micro.id, unit.id]);
};

async function openStudyChat(page, width = 390, height = 844, options = {}) {
  await page.setViewportSize({ width, height });
  await page.route("**/main.js", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(mountStudyChat, {
    ...options, project: fixture, unitConfig: fixtureConfiguration,
    microConfig: courseDesignFixture({
      courseId: fixture.courses[0].id, moduleId: "module-fixture-minimal",
      lessonId: "lesson-fixture-minimal", microsequenceId: "micro-fixture-minimal"
    }, { scope: "didactic_microsequence" })
  });
  await page.getByRole("button", { name: "Assistência por IA", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Assistência por IA" });
  await expect(dialog).toBeVisible();
  await expect(page.locator(".runtime-card-rendered-content > [data-course-assistance]")).toHaveCount(1);
  return dialog;
}

async function sendChat(dialog, message) {
  await dialog.getByLabel("Mensagem").fill(message);
  await dialog.getByRole("button", { name: "Enviar" }).click();
}

for (const [width, height] of [[320, 640], [360, 740], [390, 844], [430, 932], [1280, 844]]) {
  test(`conversa no cartão conserva moldura e controles em ${width}px`, async ({ page }) => {
    const dialog = await openStudyChat(page, width, height);
    const geometry = () => dialog.evaluate(sheet => {
      const rect = node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      };
      return {
        reading: rect(document.querySelector(".card-sheet-content")), frame: rect(sheet),
        bar: rect(sheet.querySelector("header")), message: rect(sheet.querySelector("textarea")),
        send: rect(sheet.querySelector("[data-course-assistance-send]")),
        close: rect(sheet.querySelector("[data-course-assistance-close]")),
        overflow: [sheet, sheet.querySelector("header"), sheet.querySelector("form"), sheet.querySelector(".course-assistance-body")]
          .map(n => Math.max(0, n.scrollWidth - n.clientWidth))
      };
    });
    const base = await geometry();
    expect(base.overflow).toEqual([0, 0, 0, 0]);
    expect(base.message[3]).toBe(44);
    expect(base.send.slice(2)).toEqual([44, 44]);
    expect(base.close.slice(2)).toEqual([44, 44]);
    const settings = dialog.getByRole("button", { name: "Configurar IA" });
    await settings.click();
    const fields = () => dialog.locator(".course-assistance-connection-fields").evaluate(root =>
      [...root.querySelectorAll("select, input, button")].map(node =>
        [node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight]));
    const initialFields = await fields();
    expect(initialFields.every(([, , , h]) => h === 44)).toBe(true);
    await dialog.getByLabel("Serviço").selectOption("opencode-go");
    const notice = page.getByText(/A chave e a conversa passam/u);
    await expect(notice).toBeHidden();
    const info = dialog.getByRole("button", { name: "Informações sobre a chave e o envio" });
    await expect(info).toHaveAttribute("aria-haspopup", "dialog");
    await expect(info).toHaveCSS("width", "44px");
    await dialog.getByLabel("Chave do OpenCode Go").fill("chave-ficticia");
    await dialog.getByLabel("Mensagem").fill("Dúvida em andamento");
    await info.click();
    const details = page.getByRole("dialog", { name: "Chave e envio de dados" });
    await expect(details).toBeVisible();
    await expect(details).toContainText("só neste dispositivo e nesta conta");
    await expect(notice).toBeVisible();
    await expect(details).toContainText("OpenCode Go");
    await expect(details).toContainText("não grava a chave");
    await expect(details).toContainText("O envio ao DeepSeek é direto.");
    await details.getByRole("button", { name: "Fechar informações" }).click();
    await expect(notice).toBeHidden();
    await expect(info).toBeFocused();
    await expect(dialog.getByLabel("Chave do OpenCode Go")).toHaveValue("chave-ficticia");
    await expect(dialog.getByLabel("Mensagem")).toHaveValue("Dúvida em andamento");
    expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(0);
    expect(await fields()).toEqual(initialFields);
    expect(await geometry()).toEqual(base);
    await dialog.getByLabel("Serviço").selectOption("deepseek");
    await dialog.getByLabel("Chave da DeepSeek").fill("test-only");
    await settings.click();
    const message = dialog.getByLabel("Mensagem");
    await message.fill("texto ".repeat(400));
    expect(await message.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    expect(await geometry()).toEqual(base);
    await sendChat(dialog, "Explique " + "mais ".repeat(220));
    await expect(dialog.getByText(/Ambas as proposições/u)).toBeVisible();
    expect(await geometry()).toEqual(base);
    await page.evaluate(() => { globalThis.__studyChat.offline = true; });
    await sendChat(dialog, "Revise.");
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(await geometry()).toEqual(base);
    await page.evaluate(() => { globalThis.__studyChat.offline = false; });
    await sendChat(dialog, "Revise.");
    await expect(dialog.locator("[data-rewrite]")).toBeVisible();
    expect(await geometry()).toEqual(base);
    const toggle = page.locator("[data-action=study-provider-assistance]");
    await toggle.click();
    await expect(dialog).toHaveCount(0);
    expect((await page.locator(".card-sheet-content").boundingBox()).height).toBeGreaterThan(base.reading[3]);
    await toggle.click();
    await expect(dialog).toBeVisible();
    await page.locator("[data-study-suggestion]").click();
    await expect(dialog.locator("ins")).toHaveText("é verdadeira se, e somente se,");
    expect(await geometry()).toEqual(base);
    await sendChat(dialog, "Mais curto.");
    await expect(dialog.locator("ins")).toHaveText("é verdadeira exatamente quando");
    await expect.poll(() => page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(3);
    expect(await page.evaluate(() => globalThis.__studyChat.writes.length)).toBe(0);
    await dialog.getByRole("button", { name: "Confirmar e salvar" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".card-sheet-content")).toContainText("é verdadeira exatamente quando");
    expect(await page.evaluate(() => globalThis.__studyChat.writes.length)).toBe(1);
  });
}

test("descarte limpa a marca e libera outro modo sem repetir o pedido", async ({ page }) => {
  const dialog = await openStudyChat(page, 360, 740);
  await page.evaluate(() => { document.documentElement.dataset.colorMode = "dark"; });
  await sendChat(dialog, "Revise.");
  await expect(page.locator("[data-study-suggestion]")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Original", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Confirmar e salvar" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Descartar prévia" }).click();
  await expect(page.locator("[data-study-suggestion]")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Preparar prévia" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Acrescentar unidades à microssequência" }).click();
  await sendChat(dialog, "Acrescente mais um exemplo.");
  await dialog.getByRole("button", { name: "Descartar prévia" }).click();
  await dialog.getByRole("button", { name: "Voltar à unidade" }).click();
  await expect(dialog.getByRole("button", { name: "Escolher trechos" })).toBeEnabled();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => [globalThis.__studyChat.requests.length, globalThis.__studyChat.writes.length]))
    .toEqual([3, 0]);
});

test("a conversa mantém a mensagem e aguarda a sincronização antes de consumir a cota", async ({ page }) => {
  const dialog = await openStudyChat(page);
  await page.evaluate(() => globalThis.__studyChat.sync({ synchronizing: true }));
  await sendChat(dialog, "Explique esta regra.");
  await expect(dialog.getByRole("alert")).toContainText("sincronize");
  await expect(dialog.getByLabel("Mensagem")).toHaveValue("Explique esta regra.");
  expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(0);
  await page.evaluate(() => globalThis.__studyChat.sync({ synchronizing: false }));
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByText(/Ambas as proposições/u)).toBeVisible();
  expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(1);
});

test("texto longo e área útil reduzida conservam o envio e a rolagem independente", async ({ page }) => {
  const dialog = await openStudyChat(page, 360, 740);
  await dialog.getByLabel("Mensagem").fill("O que muda? ".repeat(150));
  await page.setViewportSize({ width: 360, height: 414 });
  const send = dialog.getByRole("button", { name: "Enviar" });
  await expect(send).toBeInViewport({ ratio: 1 });
  const position = await send.boundingBox();
  await send.click();
  await expect(dialog.locator("ins")).toBeVisible();
  expect(await send.boundingBox()).toEqual(position);
  await dialog.getByRole("button", { name: "Configurar IA" }).click();
  await expect(dialog.getByLabel("Serviço")).toBeInViewport();
  const info = dialog.getByRole("button", { name: "Informações sobre a chave e o envio" });
  await info.click();
  await expect(page.getByRole("dialog", { name: "Chave e envio de dados" })).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => globalThis.__studyChat.back());
  await expect(info).toBeFocused();
  await dialog.getByLabel("Chave da DeepSeek").scrollIntoViewIfNeeded();
  await expect(dialog.getByLabel("Chave da DeepSeek")).toBeInViewport();
  expect(await send.boundingBox()).toEqual(position);
});

test("escolha de trecho restringe a edição e a adição de unidade só cria a linha nova", async ({ page }) => {
  const dialog = await openStudyChat(page);
  const targets = dialog.getByRole("button", { name: "Escolher trechos" });
  await targets.click();
  const target = page.locator("[data-resource-target-id]").first();
  await target.click();
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await sendChat(dialog, "Explique o trecho.");
  expect(await page.evaluate(() => globalThis.__studyChat.requests[0].writeTarget.selectedIds))
    .toEqual(["card-fixture-minimal-regra-content"]);
  await dialog.getByRole("button", { name: "Acrescentar unidades à microssequência" }).click();
  await expect(dialog.getByRole("button", { name: "Voltar à unidade" })).toBeVisible();
  await sendChat(dialog, "Acrescente uma unidade com exemplo.");
  await expect(dialog.getByRole("button", { name: "Preparar prévia" })).toHaveCount(0);
  await expect(dialog.getByText("Um novo exemplo")).toBeVisible();
  await dialog.getByRole("button", { name: "Confirmar e salvar" }).click();
  await expect(dialog).toHaveCount(0);
  const writes = await page.evaluate(() => globalThis.__studyChat.writes);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ scope: "didactic_microsequence", expectedCourseRevision: 1, deletes: [] });
  expect(writes[0].upserts.map(item => item.entityId)).toEqual(["exemplo"]);
  await expect(page.getByLabel("Unidade de estudo 1 de 3")).toBeVisible();
});

test("chaves cifradas ficam separadas por conta e serviço no banco local e podem ser apagadas", async ({ page }) => {
  await page.route("**/main.js", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { CourseLocalStore } = await import("/src/persistence/CourseLocalStore.js");
    const { createCourseProviderSession } = await import("/src/assist/courseProviderSession.js");
    const accounts = [crypto.randomUUID(), crypto.randomUUID()];
    const open = async (userId) => {
      const store = await CourseLocalStore.open(indexedDB, { userId });
      const session = createCourseProviderSession({ store });
      await session.restore();
      return { session, store };
    };
    const first = await open(accounts[0]);
    for (const [id, key] of [["deepseek", "fake-direct"], ["opencode-go", "fake-go"]]) {
      first.session.update({ providerId: id, apiKey: key });
      await first.session.remember();
    }
    const stored = await first.store.getCache("study.assistance.connections.v1");
    first.session.destroy();
    first.store.close();
    const other = await open(accounts[1]);
    const resumed = await open(accounts[0]);
    const recovered = resumed.session.read().apiKey === "fake-go" &&
      resumed.session.select("deepseek").apiKey === "fake-direct";
    await resumed.session.forget();
    resumed.store.close();
    const final = await open(accounts[0]);
    return {
      isolated: !other.session.snapshot().hasCredential,
      recoverable: recovered,
      removed: final.session.read().apiKey === "fake-go" && !final.session.select("deepseek").apiKey,
      encrypted: !JSON.stringify(stored).includes("fake-") && !stored.deepseek.key.extractable &&
        stored.deepseek.data instanceof ArrayBuffer
    };
  });
  expect(result).toEqual({ isolated: true, recoverable: true, removed: true, encrypted: true });
});

test("a barra permanece, a conversa acompanha a unidade e a Explicação tem conversa própria", async ({ page }) => {
  const chat = await openStudyChat(page, 390, 844, { navigation: true, userId: crypto.randomUUID() });
  const footer = page.locator(".study-reader-footer");
  const launcher = page.locator("[data-action=study-provider-assistance]");
  const originalBar = await footer.boundingBox();
  await expect(footer.getByRole("button")).toHaveCount(6);
  await sendChat(chat, "Explique a primeira regra.");
  await expect(chat.locator(".is-assistant")).toHaveCount(1);
  await launcher.click();
  await expect(chat).toHaveCount(0);
  expect(await footer.boundingBox()).toEqual(originalBar);
  await launcher.click();
  await expect(chat.getByText("Explique a primeira regra.")).toBeVisible();
  await footer.locator("[data-action=open-explanation]").click();
  const sheet = page.locator(".study-explanation-panel");
  const ai = sheet.locator("[data-explanation-assistance]");
  await expect(sheet).toBeVisible();
  await expect(chat).toHaveCount(0);
  const frame = await sheet.boundingBox();
  await ai.click();
  await expect(sheet.locator("[data-course-assistance]")).toBeVisible();
  await expect(chat.locator("li")).toHaveCount(0);
  await chat.getByRole("button", { name: "Configurar IA" }).click();
  const info = chat.getByRole("button", { name: "Informações sobre a chave e o envio" });
  await info.click();
  await expect(page.getByRole("dialog", { name: "Chave e envio de dados" })).toBeVisible();
  await page.evaluate(() => globalThis.__studyChat.back());
  await expect(info).toBeFocused();
  await chat.getByRole("button", { name: "Configurar IA" }).click();
  await sendChat(chat, "Explique o exemplo da inscrição.");
  await expect(chat.locator(".is-assistant")).toHaveCount(1);
  expect(await sheet.boundingBox()).toEqual(frame);
  await ai.click();
  await expect(chat).toHaveCount(0);
  await ai.click();
  await expect(chat.getByText("Explique o exemplo da inscrição.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chat).toHaveCount(0);
  await expect(ai).toBeFocused();
  await sheet.locator("[data-close-explanation]").click();
  await launcher.click();
  await expect(chat.getByText("Explique a primeira regra.")).toBeVisible();
  await footer.locator("[data-action=next-study-unit]").click();
  await expect(page.getByLabel("Unidade de estudo 2 de 2")).toBeVisible();
  await expect(chat).toBeVisible();
  await expect(chat.locator("li")).toHaveCount(0);
  await sendChat(chat, "Explique a segunda unidade.");
  await expect(chat.locator(".is-assistant")).toHaveCount(1);
  await footer.locator("[data-action=open-explanation]").click();
  await ai.click();
  await expect(chat.getByText("Explique o exemplo da inscrição.")).toBeVisible();
  await expect(chat.locator(".is-user")).toHaveCount(1);
  await sheet.locator("[data-close-explanation]").click();
  await launcher.click();
  await expect(chat.getByText("Explique a segunda unidade.")).toBeVisible();
  await footer.locator("[data-action=previous-study-unit]").click();
  await expect(page.getByLabel("Unidade de estudo 1 de 2")).toBeVisible();
  await expect(chat.getByText("Explique a primeira regra.")).toBeVisible();
  await sendChat(chat, "Explique de novo.");
  await expect(chat.locator(".is-assistant")).toHaveCount(2);
  const prompts = await page.evaluate(() => globalThis.__studyChat.requests);
  expect(prompts.map(p => p.conversation.length)).toEqual([0, 0, 0, 2]);
  expect(prompts[1].explanationOnly).toBe(true);
  expect(prompts[3].conversation[0].message).toBe("Explique a primeira regra.");
  expect(JSON.stringify(prompts[3])).not.toContain("Explique o exemplo da inscrição.");
});

test("conversas locais sobrevivem à reabertura, ficam isoladas por conta e podem ser apagadas", async ({ page }) => {
  const userId = crypto.randomUUID();
  const open = id => openStudyChat(page, 360, 740, { navigation: true, userId: id });
  const dialog = await open(userId);
  await sendChat(dialog, "Explique a persistência.");
  await expect(dialog.locator(".is-assistant")).toHaveCount(1);
  await open(crypto.randomUUID());
  await expect(dialog.locator(".is-user")).toHaveCount(0);
  await open(userId);
  await expect(dialog.getByText("Explique a persistência.")).toBeVisible();
  await dialog.getByRole("button", { name: "Apagar conversa" }).click();
  await dialog.getByRole("button", { name: "Confirmar exclusão da conversa" }).click();
  await expect(dialog.getByLabel("Mensagem")).toBeEnabled();
  await open(userId);
  await expect(dialog.locator(".is-user")).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(0);
});

test("falha ao apagar histórico mantém a conversa visível e permite tentar de novo", async ({ page }) => {
  const userId = crypto.randomUUID();
  const dialog = await openStudyChat(page, 360, 740, { navigation: true, userId });
  await sendChat(dialog, "Explique a persistência.");
  await expect(dialog.locator(".is-assistant")).toHaveCount(1);
  await page.evaluate(() => {
    const state = globalThis.__studyChat;
    const putCache = state.store.putCache.bind(state.store);
    state.failHistoryClear = true;
    state.store.putCache = async (key, value) => {
      if (state.failHistoryClear && key.startsWith("study.discussion.v1.") && value === null) {
        throw new Error("Falha simulada ao apagar o histórico");
      }
      return putCache(key, value);
    };
  });
  await dialog.getByRole("button", { name: "Apagar conversa" }).click();
  await dialog.getByRole("button", { name: "Confirmar exclusão da conversa" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Não foi possível apagar");
  await expect(dialog.getByText("Explique a persistência.")).toBeVisible();
  await expect(dialog.locator(".is-assistant")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Confirmar exclusão da conversa" })).toBeEnabled();
  await page.evaluate(() => { globalThis.__studyChat.failHistoryClear = false; });
  await dialog.getByRole("button", { name: "Confirmar exclusão da conversa" }).click();
  await expect(dialog.locator(".is-user")).toHaveCount(0);
  await expect(dialog.locator(".is-assistant")).toHaveCount(0);
  await expect(dialog.getByLabel("Mensagem")).toBeEnabled();
  await openStudyChat(page, 360, 740, { navigation: true, userId });
  await expect(dialog.locator(".is-user")).toHaveCount(0);
});

test("fechar durante a gravação do histórico preserva a nova prévia ao reabrir", async ({ page }) => {
  const userId = crypto.randomUUID();
  const dialog = await openStudyChat(page, 390, 844, { navigation: true, userId });
  await page.evaluate(() => {
    const state = globalThis.__studyChat;
    const putCache = state.store.putCache.bind(state.store);
    state.store.putCache = async (key, value) => {
      if (state.delayHistoryWrite && key.startsWith("study.discussion.v1.") &&
          Array.isArray(value) && value.length) {
        state.delayHistoryWrite = false;
        await new Promise((resolve) => { state.releaseHistoryWrite = resolve; });
      }
      return putCache(key, value);
    };
    state.delayHistoryWrite = true;
  });
  await sendChat(dialog, "Revise.");
  await expect.poll(() => page.evaluate(() => typeof globalThis.__studyChat.releaseHistoryWrite))
    .toBe("function");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.evaluate(() => globalThis.__studyChat.releaseHistoryWrite());
  await page.getByRole("button", { name: "Assistência por IA", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Prévia da alteração" })).toBeVisible();
  await expect(dialog.locator("[data-rewrite]")).toContainText("é verdadeira se, e somente se,");
});

test("calculadora encaixada reassume o observador de tamanho após novo render", async ({ page }) => {
  await openStudyChat(page, 360, 740, { navigation: true });
  const button = page.locator(".study-reader-footer [data-study-tool-id]");
  await button.click();
  await expect(page.locator("[data-calculator-input]")).toBeVisible();
  const before = await page.evaluate(() => {
    const overlay = document.querySelector(".study-tools-overlay.is-docked");
    const host = overlay?.parentElement;
    const panel = overlay?.querySelector(".study-tools-panel");
    globalThis.__oldToolHost = host;
    return { connected: Boolean(host), maxHeight: panel?.style.maxHeight || "" };
  });
  expect(before.connected).toBe(true);
  await page.evaluate(() => globalThis.__studyChat.sync({ synchronizing: true }));
  await expect.poll(() => page.evaluate(() => !globalThis.__oldToolHost?.isConnected)).toBe(true);
  const previous = await page.evaluate(() => {
    const overlay = document.querySelector(".study-tools-overlay.is-docked");
    const host = overlay?.parentElement;
    const panel = overlay?.querySelector(".study-tools-panel");
    if (!host || !panel || host === globalThis.__oldToolHost) return null;
    const result = { available: host.clientHeight, maxHeight: panel.style.maxHeight };
    const nextHeight = result.available > 260 ? result.available - 120 : result.available + 100;
    host.style.flex = `0 0 ${nextHeight}px`;
    host.style.height = `${nextHeight}px`;
    host.style.minHeight = "0";
    return result;
  });
  expect(previous).not.toBeNull();
  await expect.poll(async () => page.evaluate((old) => {
    const overlay = document.querySelector(".study-tools-overlay.is-docked");
    const host = overlay?.parentElement;
    const panel = overlay?.querySelector(".study-tools-panel");
    if (!panel || !host) return false;
    const available = host.clientHeight;
    const minimumReading = Math.min(120, Math.max(68, Math.round(available * 0.19)));
    const expected = Math.min(available, Math.max(120, available - minimumReading - 10)) + "px";
    return available !== old.available && panel.style.maxHeight === expected &&
      panel.style.maxHeight !== old.maxHeight;
  }, previous)).toBe(true);
});

test("a leitura do histórico não exige rede e a reconexão valida o curso antes do envio", async ({ page }) => {
  const chat = await openStudyChat(page, 390, 844, { navigation: true, userId: crypto.randomUUID() });
  const launcher = page.locator("[data-action=study-provider-assistance]");
  await sendChat(chat, "Explique a primeira regra.");
  await expect(chat.locator(".is-assistant")).toHaveCount(1);
  await launcher.click();
  await page.evaluate(() => { globalThis.__studyChat.offline = true; });
  await launcher.click();
  await expect(chat.getByText("Explique a primeira regra.")).toBeVisible();
  await sendChat(chat, "Explique em detalhe.");
  await expect(chat.getByRole("alert")).toContainText("sincronize");
  expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(1);
  await page.evaluate(() => {
    globalThis.__studyChat.offline = false;
    globalThis.__studyChat.revision = 2;
  });
  await chat.getByRole("button", { name: "Enviar" }).click();
  await expect(chat.getByRole("alert")).toContainText("Sincronize e reabra");
  expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(1);
  await page.evaluate(() => { globalThis.__studyChat.revision = 1; });
  await chat.getByRole("button", { name: "Enviar" }).click();
  await expect(chat.locator(".is-assistant")).toHaveCount(2);
  expect(await page.evaluate(() => globalThis.__studyChat.requests[1].conversation.length)).toBe(2);
});

test("a resposta atrasada não aparece em outra unidade nem substitui a pergunta em andamento", async ({ page }) => {
  const chat = await openStudyChat(page, 390, 844, { navigation: true });
  await sendChat(chat, "Explique com demora.");
  await expect.poll(() => page.evaluate(() => !!globalThis.__studyChat.release)).toBe(true);
  await page.locator("[data-action=next-study-unit]").click();
  await expect(page.getByLabel("Unidade de estudo 2 de 2")).toBeVisible();
  await expect(chat.getByLabel("Mensagem")).toBeEnabled();
  await page.evaluate(() => globalThis.__studyChat.release());
  await expect(chat.locator("li")).toHaveCount(0);
  await page.locator("[data-action=previous-study-unit]").click();
  await expect(chat.getByLabel("Mensagem")).toHaveValue("Explique com demora.");
  await expect(chat.locator(".is-assistant")).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__studyChat.requests.length)).toBe(1);
});

test("a calculadora alterna pelo próprio botão e retoma a conta entre unidade, explicação e nova sessão", async ({ page }) => {
  const userId = crypto.randomUUID();
  const chat = await openStudyChat(page, 360, 740, { navigation: true, userId });
  const button = page.locator(".study-reader-footer [data-study-tool-id]");
  const input = page.locator("[data-calculator-input]");
  const output = page.locator("[data-calculator-output]");
  const frame = await button.boundingBox();
  await button.click();
  await expect(chat).toHaveCount(0);
  await expect(input).toBeVisible();
  await expect(page.locator("[data-close-study-tool], [data-calculator-dock-toggle], [data-calculator-dock-reopen]")).toHaveCount(0);
  await input.fill("10/3"); await input.press("Enter");
  await expect(output).toContainText("333");
  await button.click();
  await expect(page.locator(".study-tools-overlay")).toHaveCount(0);
  expect(await button.boundingBox()).toEqual(frame);
  await page.locator("[data-action=next-study-unit]").click();
  await expect(page.getByLabel("Unidade de estudo 2 de 2")).toBeVisible();
  await page.locator("[data-action=open-explanation]").click();
  const sheet = page.locator(".study-explanation-panel");
  const explainButton = sheet.locator("[data-study-tool-id]");
  await explainButton.click();
  await expect(input).toHaveValue("10/3");
  await expect(output).toContainText("333");
  await sheet.getByRole("button", { name: "Multiplicar" }).click();
  await sheet.getByRole("button", { name: "3", exact: true }).click();
  await sheet.getByRole("button", { name: "Calcular", exact: true }).click();
  await expect(output).toHaveText("10");
  await sheet.locator("[data-explanation-assistance]").click();
  await expect(chat).toBeVisible();
  await expect(input).toHaveCount(0);
  await explainButton.click();
  await expect(chat).toHaveCount(0);
  await expect(output).toHaveText("10");
  await explainButton.click();
  await expect(input).toHaveCount(0);
  await openStudyChat(page, 360, 740, { navigation: true, userId });
  await button.click();
  await expect(output).toHaveText("10");
  await page.getByRole("button", { name: "Limpar", exact: true }).click();
  await button.click();
  await button.click();
  await expect(input).toHaveValue("");
  await expect(output).toBeEmpty();
});

test("a reescrita na Explicação altera apenas o parágrafo confirmado e respeita a revisão", async ({ page }) => {
  const chat = await openStudyChat(page, 390, 844, { navigation: true });
  await page.locator("[data-action=open-explanation]").click();
  const sheet = page.locator(".study-explanation-panel");
  await sheet.locator("[data-explanation-assistance]").click();
  await sendChat(chat, "Revise a inscrição.");
  await expect(sheet.locator("[data-study-suggestion]")).toHaveText("duas condições");
  await sheet.locator("[data-study-suggestion]").click();
  await expect(chat.locator("ins")).toContainText("ao mesmo tempo");
  expect(await page.evaluate(() => globalThis.__studyChat.writes.length)).toBe(0);
  await chat.getByRole("button", { name: "Confirmar e salvar" }).click();
  await expect(chat).toHaveCount(0);
  await expect(sheet.locator(".study-explanation-body")).toContainText("ao mesmo tempo");
  const writes = await page.evaluate(() => globalThis.__studyChat.writes);
  expect(writes).toHaveLength(1);
  expect(writes[0].expectedRevision).toBe(1);
  expect(writes[0].explanation.content[0].id).toBe("explicacao-p");
  await sheet.locator("[data-close-explanation]").click();
  await expect(page.locator(".card-sheet-content")).not.toContainText("ao mesmo tempo");
});
