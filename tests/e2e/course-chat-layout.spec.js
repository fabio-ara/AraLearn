import { test, expect } from "@playwright/test";

async function openDraft(page, paused = false) {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async paused => {
    const { createCourseConversation } = await import("/src/ui/CourseConversation.js");
    const { renderHomeScreen } = await import("/src/ui/renderHomeScreen.js");
    const root = document.getElementById("app-root");
    const original = [
      "Crie um curso sobre jardins.", "```yaml", "plantas:", "  - manjericão", "  - hortelã", "```",
      "Inclua um exemplo de consulta.", "```sql", "SELECT nome FROM plantas WHERE altura < 25;",
      "-- " + "exemplo".repeat(10), "```"
    ].join("\n");
    const row = {
      id: "draft:1", thread: "t", version: 1, usage: [], draft: "", documents: [], staged: [],
      open: true, view: "course", collapsed: true,
      history: [{ role: "user", text: original, files: ["plantas.txt"] }, {
        role: "assistant", id: "p1", summary: "Horta em casa\nPlano de 3 lições\nPlanejar o curso sem produzir aulas",
        text: "Cultivo em vasos\n```txt\n  Umidade < 50%\n```\nObserve as folhas."
      }], proposal: { id: "p1", hashes: [] }
    };
    if (paused) {
      row.proposal = null;
      row.job = { id: "p1", checkpoint: "Vinculando o documento à obra", subject: "Planejando “Cultivo em vasos” · 2/3" };
    }
    if (paused === "length" || paused === "amend") {
      row.usage = [{ operation: "materializar_parte", finishReason: "length" }];
      Object.assign(row.job, {
        scope: "producao", bound: [{ number: 1, title: "Horta" }], design: { focus: "Horta" },
        teachingBasis: { target: 1, basis: { passos: ["Semear", "Regar"] } },
        progress: { halted: "Ajustar pedido", refusal: { codigo: "provider_output_incomplete" } }
      });
      if (paused === "amend") Object.assign(row.job, {
        extension: { elemento: "capitulo", motivo: "Corrigir a legenda." },
        material: { microssequencia: "Horta", unidades: [], explicacoes: [{ conteudo: { content: [{}] } }] }
      });
    }
    if (paused === "review") {
      row.usage = [{ operation: "materializar_parte", finishReason: "stop" }];
      Object.assign(row.job, {
        scope: "producao", bound: [{ number: 1, title: "Horta" }], design: { focus: "Horta" },
        extension: { elemento: "capitulo", motivo: "Rever a unidade de medida." },
        material: { microssequencia: "Horta", unidades: [], explicacoes: [{ conteudo: { content: [
          { package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Uma colher de água" } }
        ] } }] },
        comparison: { version: "horta", reviews: [{ inputs: "recorte", checked: [{ posicao: 0, trecho: "Uma colher" }] }] },
        progress: { halted: "Ajustar pedido", issues: [{ versions: ["anterior"] }] }
      });
    }
    if (paused === "transfer") {
      row.usage = [{ stage: "revisao", operation: "testar_transferencia", finishReason: "stop" }];
      Object.assign(row.job, {
        scope: "producao", bound: [{ number: 1, title: "Horta" }], design: { focus: "Horta" },
        material: { microssequencia: "Horta", unidades: [{ conteudo: { response: { package: "aralearn.response.choice" } } }] },
        progress: { halted: "Ajustar pedido", refusal: { codigo: "invalid_turn" } }
      });
    }
    const cache = { ["course.v1.conversation:" + row.id]: row };
    if (paused === "screens") {
      Object.assign(row.job, { scope: "revisao", correction: "Horta", revision: 7 });
      cache["course.v1.authoring-work:t"] = { turns: [
        { id: "outra", screenDraft: { basis: "outra" } },
        { id: "p1", screenDraft: { basis: "salva", parts: [{ answer: { mudancas: [{ campo: 7, valor: "Regue pela manhã." }] } }] } }
      ] };
      window.savedConversation = cache;
    }
    const chat = createCourseConversation({
      root, editorRoot: root, session: {},
      api: {
        authClient: { getSession: () => ({ user: { id: "a" } }) },
        requestCourseApi: async path => ({ enabled: path.endsWith("/access") }),
        getCourseCreationGeneration: async () => null
      },
      store: {
        readCachePrefix: async () => [{ value: structuredClone(row) }],
        getCache: async k => k.endsWith("selection") ? row.id : structuredClone(cache[k]),
        async updateCaches(keys, update) { Object.assign(cache, structuredClone(update(cache))); }
      },
      controller: { listCourses: async () => ({ items: [] }) },
      redraw() {
        root.innerHTML = renderHomeScreen({
          project: { contract: "aralearn.course.v1", scope: "course", courses: [] },
          progress: { version: 1, lessons: {} }, authoring: chat.model()
        });
        chat.mount();
      }
    });
    await chat.start();
  }, paused);
}

test("a conversa pausada mostra a etapa interrompida mesmo com uma gravação anterior", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await openDraft(page, true);
  await expect(page.locator(".course-turn-status")).toHaveText("Em pausa · Planejando “Cultivo em vasos” · 2/3");
  const resume = page.getByRole("button", { name: "Retomar", exact: true });
  await resume.focus();
  await expect(resume).toBeFocused();
  await expect(resume).toHaveText("");
  await page.screenshot({ scale: "css", path: testInfo.outputPath("pausa.png") });
});

test("o rascunho por tela acompanha apenas a revisão pausada e não aparece no histórico", async ({ page }) => {
  await openDraft(page, "screens");
  await expect(page.getByRole("button", { name: "Retomar", exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Mensagem de autoria" }).fill("Confira o horário.");
  await expect.poll(() => page.evaluate(() => window.savedConversation["course.v1.conversation:draft:1"].draft))
    .toBe("Confira o horário.");
  const cache = await page.evaluate(() => window.savedConversation);
  expect(JSON.stringify(cache["course.v1.conversation:draft:1"])).not.toContain("Regue pela manhã.");
  expect(cache["course.v1.authoring-work:t"].turns).toEqual([
    { id: "p1", screenDraft: { basis: "salva", parts: [{ answer: { mudancas: [{ campo: 7, valor: "Regue pela manhã." }] } }] } }
  ]);
  await expect(page.getByText("Regue pela manhã.")).toHaveCount(0);
});

test("a emenda interrompida oferece corrigir o rascunho sem pedir um novo capítulo", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await openDraft(page, "amend");
  await expect(page.locator(".course-turn-status")).toContainText("corrigir os trechos do capítulo");
  const resume = page.getByRole("button", { name: "Retomar", exact: true });
  await resume.focus();
  await expect(resume).toBeFocused();
  await expect(resume).toHaveText("");
  await expect(page.getByRole("button", { name: "Ajustar pedido" })).toHaveCount(0);
  await page.screenshot({ scale: "css", path: testInfo.outputPath("emenda.png") });
});

test("a correção de outra passagem oferece retomar no mesmo campo de ações", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await openDraft(page, "review");
  const resume = page.getByRole("button", { name: "Retomar", exact: true });
  await expect(resume).toHaveText("");
  await resume.focus();
  await expect(resume).toBeFocused();
  await expect(page.locator(".course-turn-status")).toContainText("corrigir os trechos do capítulo");
  await page.screenshot({ scale: "css", path: testInfo.outputPath("passagem.png") });
});

test("uma conferência interrompida oferece retomar as atividades do próprio rascunho", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await openDraft(page, "transfer");
  await expect(page.locator(".course-turn-status")).toContainText("conferir as atividades do rascunho");
  const resume = page.getByRole("button", { name: "Retomar", exact: true });
  await resume.focus();
  await expect(resume).toBeFocused();
  await expect(resume).toHaveText("");
  await expect(page.getByRole("button", { name: "Ajustar pedido" })).toHaveCount(0);
  await page.screenshot({ scale: "css", path: testInfo.outputPath("atividades.png") });
});

test("uma resposta longa em pausa oferece continuar o mesmo capítulo pelo teclado", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await openDraft(page, "length");
  await expect(page.locator(".course-turn-status")).toContainText("escrever por trechos");
  const resume = page.getByRole("button", { name: "Retomar", exact: true });
  await resume.focus();
  await expect(resume).toBeFocused();
  await expect(resume).toHaveText("");
  await expect(page.getByRole("button", { name: "Ajustar pedido" })).toHaveCount(0);
  await page.screenshot({ scale: "css", path: testInfo.outputPath("trechos.png") });
});

test("conversa contém o foco, mostra código e mantém ações acessíveis no celular e no desktop", async ({ page }, testInfo) => {
  await openDraft(page);
  await expect(page.locator(".course-authoring-card-select-row option:checked"))
    .toHaveText("Rascunho 1 · Crie um curso sobre jardins.");
  const log = page.getByRole("log");
  await expect(log.locator("pre code")).toHaveCount(2);
  expect(await log.locator("pre code").first().textContent()).toBe("plantas:\n  - manjericão\n  - hortelã");
  await expect(log.locator("pre code").last()).toContainText("altura < 25;");
  await expect(log).not.toContainText("```");
  for (const [width, height, theme] of [[360, 800, "light"], [390, 530, "dark"], [1280, 900, "light"]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(value => { document.documentElement.dataset.colorMode = value; }, theme);
    await page.getByRole("textbox", { name: "Mensagem de autoria" }).focus();
    await log.evaluate(node => { node.scrollTop = node.scrollHeight; });
    for (const name of ["Criar curso privado", "Recusar", "Ver proposta completa", "Enviar mensagem"]) {
      const button = page.getByRole("button", { name, exact: true });
      await expect(button).toHaveAttribute("title", name);
      await expect(button).toHaveText("");
      await expect(button.locator("svg")).toHaveCount(1);
      const rect = await button.boundingBox();
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
    }
    const box = await page.locator(".course-composer").evaluate(el => {
      const style = getComputedStyle(el);
      return { width: parseFloat(style.outlineWidth), offset: parseFloat(style.outlineOffset) };
    });
    expect(box.width).toBeGreaterThan(0);
    expect(box.width + box.offset).toBeLessThanOrEqual(0);
    expect(await page.locator(".course-turns, .conversation-code pre, .course-composer").evaluateAll(nodes =>
      nodes.every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
    await page.screenshot({ scale: "css", path: testInfo.outputPath(`chat-${width}.png`) });
  }
  await page.getByRole("button", { name: "Ver proposta completa" }).click();
  await expect(page.getByRole("dialog").locator("pre code")).toHaveText("Umidade < 50%");
  await page.getByRole("button", { name: "Fechar proposta" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("o foco de teclado cabe nos controles de acesso, estudo e edição", async ({ page }) => {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(() => {
    document.body.innerHTML = `
      <label class="auth-field">Conta<input type="email"></label>
      <label class="field">Texto<textarea></textarea></label>
      <select aria-label="Idioma"><option>Português</option></select>
      <textarea class="study-observation-textarea" aria-label="Observação"></textarea>
      <button class="multiple-choice-option">Alternativa</button>
      <button class="token-option">Expressão</button>
      <button class="source-marker">Fonte</button>
      <div class="course-assistance-sheet"><textarea aria-label="Assistência"></textarea></div>
    `;
  });
  for (const element of await page.locator("input, textarea, select, button").all()) {
    await page.keyboard.press("Tab");
    await expect(element).toBeFocused();
    const focus = await element.evaluate(el => {
      const style = getComputedStyle(el);
      const size = parseFloat(style.outlineWidth);
      return {
        visible: size > 0 || style.boxShadow.includes("inset"),
        outside: size + parseFloat(style.outlineOffset) > 0 ||
          (style.boxShadow !== "none" && !style.boxShadow.includes("inset"))
      };
    });
    expect(focus).toEqual({ visible: true, outside: false });
  }
});
