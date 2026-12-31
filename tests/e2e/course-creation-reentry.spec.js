import { test, expect } from "@playwright/test";

test("o rascunho que exige nova entrada conserva a proposta até confirmação explícita", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async () => {
    const { createCourseConversation } = await import("/src/ui/CourseConversation.js");
    const root = document.createElement("main");
    document.body.replaceChildren(root);
    const row = {
      id: "draft:1", thread: "t1", courseId: null, version: 1, open: true, usage: [], draft: "",
      history: [{ role: "user", text: "Planeje um curso.", files: ["ficha.txt"] },
        { role: "assistant", id: "p1", summary: "Curso de pintura" }],
      documents: [{ id: "d1", hash: "h1", name: "ficha.txt", passages: [] }], staged: [],
      proposal: { id: "p1", hashes: ["h1"] }
    };
    const key = "course.v1.conversation:" + row.id;
    const work = "course.v1.authoring-work:" + row.thread;
    const cache = { [key]: row, [work]: { files: [{ ...row.documents[0], passages: ["Pincéis"] }] } };
    const probe = window.reentry = { entered: 0, cache };
    let chat;
    const redraw = () => { root.innerHTML = chat.model()?.chatHtml || ""; };
    chat = createCourseConversation({
      root, editorRoot: root, redraw, session: {},
      api: {
        authClient: { getSession: () => ({ user: { id: "a" } }) },
        requestCourseApi: async path => ({ enabled: path.endsWith("/access") }),
        async getCourseCreationGeneration() {
          throw Object.assign(new Error(), { status: 403, code: "course_creation_session_expired" });
        }
      },
      store: {
        readCachePrefix: async () => [{ value: structuredClone(cache[key]) }],
        getCache: async k => k.endsWith("selection") ? row.id : structuredClone(cache[k]),
        async updateCaches(keys, update) { Object.assign(cache, structuredClone(update(cache))); }
      },
      controller: { listCourses: async () => ({ items: [] }) },
      onReenter: () => { probe.entered++; }
    });
    await chat.start();
  });
  const login = page.getByRole("button", { name: "Entrar novamente" });
  await expect(login).toBeVisible();
  await expect(page.getByRole("button", { name: "Criar curso privado" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Enviar mensagem" })).toBeDisabled();
  page.once("dialog", dialog => dialog.dismiss());
  await login.click();
  expect(await page.evaluate(() => window.reentry.entered)).toBe(0);
  page.once("dialog", dialog => dialog.accept());
  await login.click();
  const { entered, cache } = await page.evaluate(() => window.reentry);
  expect(entered).toBe(1);
  const saved = cache["course.v1.conversation:draft:1"];
  expect(saved.courseId).toBeNull();
  expect(saved.proposal).toEqual({ id: "p1", hashes: ["h1"] });
  expect(cache["course.v1.authoring-work:t1"].files[0].passages).toEqual(["Pincéis"]);
});
