import { expect, test } from "@playwright/test";

const USER = "e3340000-0000-4000-8000-000000000001";
const DATABASE = `aralearn-course-v1-${USER}`;

test.beforeEach(async ({ page }) => {
  await page.route("**/cache-test", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Cache</title>" }));
  await page.goto("/cache-test");
});

for (const version of [1, 3, 5]) test(`IndexedDB preserva a versão incompatível ${version} e seus registros`, async ({ page }) => {
  const state = await page.evaluate(async ({ name, userId, version }) => {
    const { CourseLocalStore } = await import("/src/persistence/CourseLocalStore.js");
    function open(version) {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(name, version);
        req.onupgradeneeded = () => {
          const store = req.result.createObjectStore("course_cache", { keyPath: "key" });
          store.put({ key: "draft", value: { text: "rascunho local" } });
          store.put({ key: "pending", value: { requestId: "pendente" } });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    (await open(version)).close();
    let code = null;
    try { (await CourseLocalStore.open(indexedDB, { userId })).close(); }
    catch (error) { code = error.code; }
    const db = await open();
    const rows = await new Promise((resolve, reject) => {
      const req = db.transaction("course_cache").objectStore("course_cache").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return { version: db.version, rows, code };
  }, { name: DATABASE, userId: USER, version });
  expect(state).toEqual({ version, code: "course_local_cache_incompatible",
    rows: [{ key: "draft", value: { text: "rascunho local" } }, { key: "pending", value: { requestId: "pendente" } }] });
});

test("atualizar como visitante abre o Estudo e preserva o compartimento incompatível sem usá-lo", async ({ page }) => {
  const name = "aralearn-course-v1-visitor";
  const rows = [
    { key: "course.v1.accessible-course-ids", value: { courseIds: [USER] } },
    { key: "course.v1.list::start", value: { data: { items: [{ courseId: USER }] } } },
    { key: "course.v1.review-page", value: { items: [] } },
    { key: "course.v1.study-navigation", value: { selectedCourseId: USER } }
  ];
  await page.evaluate(({ name, rows }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onupgradeneeded = () => {
      const cache = request.result.createObjectStore("course_cache", { keyPath: "key" });
      for (const row of rows) cache.put(row);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  }), { name, rows });
  const attempts = [];
  await page.route("**/rest/v1/rpc/**", route => {
    const url = route.request().url();
    if (!url.endsWith("/list_courses_v1")) attempts.push(url);
    return route.fulfill({ json: { contract: "aralearn.course-list.v2", items: [], hasMore: false, nextCursor: null } });
  });
  await page.goto("/");
  const settings = page.getByRole("button", { name: "Configurações", exact: true });
  await expect(settings).toBeVisible();
  const notice = page.getByText(/dados de visitante.*incompatível/iu);
  await expect(notice).toBeVisible();
  await settings.click();
  await expect(notice).toBeHidden();
  await page.getByRole("button", { name: "Aparência", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tema escuro", exact: true })).toBeVisible();
  await page.reload();
  await expect(settings).toBeVisible();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(async name => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = store => new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const current = await read("course_cache");
    const preserved = await read("incompatible_visitor_cache");
    db.close();
    return { preserved, current: JSON.stringify(current) };
  }, name)).toEqual({ preserved: rows, current: expect.not.stringContaining(USER) });
  expect(await page.evaluate(() => location.hash)).not.toContain(USER);
  expect(attempts).toEqual([]);
});

test("duas abas atualizam o cache corrente sem perder gravações e recusam a versão vencida", async ({ page, context }) => {
  const peer = await context.newPage();
  await peer.route("**/cache-test", route => route.fulfill({ contentType: "text/html", body: "<title>Segunda aba</title>" }));
  await peer.goto("/cache-test");
  for (const tab of [page, peer]) await tab.evaluate(async userId => {
    const { CourseLocalStore } = await import("/src/persistence/CourseLocalStore.js");
    window.store = await CourseLocalStore.open(indexedDB, { userId });
  }, USER);
  await page.evaluate(() => window.store.putCache("queue", { version: 0, rows: [] }));
  await Promise.all([page, peer].map((tab, index) => tab.evaluate(index =>
    window.store.updateCache("queue", previous => ({ version: previous.version + 1, rows: [...previous.rows, index] })), index)));
  const conflict = await page.evaluate(async () => {
    try {
      await window.store.updateCache("queue", previous => {
        if (previous.version !== 0) throw new Error("conflito");
        return { version: 1, rows: [] };
      });
    } catch (e) { return e.message; }
    return null;
  });
  expect(conflict).toBe("conflito");
  const current = await peer.evaluate(() => window.store.getCache("queue"));
  expect(current.version).toBe(2);
  expect(current.rows.sort()).toEqual([0, 1]);
  for (const tab of [peer, page]) await tab.evaluate(() => window.store.close());
});
