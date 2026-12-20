import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseStudyDestination, resolveStudyDestination, buildCourseStudyRoute } from "../../src/domain/courseStudyRoute.js";

const id = "10000000-0000-4000-8000-000000000001";
const valid = buildCourseStudyRoute([id], { revision: 7 });
const main = await readFile(new URL("../../public/main.js", import.meta.url), "utf8");
const start = main.indexOf('  let lastHash =');
const end = main.indexOf('  globalThis.addEventListener("popstate"', start);
assert.ok(start > 0 && end > start);
function harness({ pending = false, refresh = null, revision = 7, deny = false } = {}) {
  const events = [];
  const location = { hash: "", pathname: "/", search: "" };
  const history = { replaceState(_, __, path) { events.push(path); } };
  const editor = {
    hasPendingManualEdit: () => pending, handleBack: () => events.push("draft"),
    goHome: () => events.push("home"), openExplanation: () => events.push("chapter"),
    openEntityPath(path) { events.push(path); return true; }
  };
  const repository = {
    loadedCourseById: new Map([[id, { revision }]]),
    async loadCourseById(key) {
      events.push("read");
      if (deny) throw new Error("detalhe confidencial");
      return { id: key, modules: [{ id: "m", lessons: [{ id: "l", microsequences: [{ id: "s", explanation: {} }] }] }] };
    }
  };
  const environment = { location, history, editorApp: editor, repository, parseStudyDestination, resolveStudyDestination,
    studyRefresh: refresh, closeProfile() {}, destinationRoot: {}, editorRoot: {},
    renderRouteError: (_, msg) => events.push(msg || "invalid") };
  const run = new Function(...Object.keys(environment), main.slice(start, end) +
    "return { openDestination, detach() { editorApp = null; } };")(...Object.values(environment));
  return { ...run, events, navigate(hash) { location.hash = hash; return run.openDestination(); } };
}

test("a última rota vence uma atualização pendente e só ela lê o curso", async () => {
  const refresh = Promise.withResolvers();
  const app = harness({ refresh: refresh.promise });
  const one = app.navigate(valid);
  const two = app.navigate(buildCourseStudyRoute([id], { target: { kind: "microsequence_explanation", id: "s" } }));
  assert.deepEqual(app.events, []);
  refresh.resolve();
  await Promise.all([one, two]);
  assert.deepEqual(app.events, ["read", [id, "m", "l", "s"], "chapter"]);
});

test("endereço retirado e inventado não leem dados nem distinguem o destino", async () => {
  for (const hash of ["#/authoring/courses/" + id, "#/inventado/" + id]) {
    const app = harness();
    await app.navigate(hash);
    assert.deepEqual(app.events, ["invalid"]);
  }
});

test("a atualização não reabre a sessão encerrada nem impede a volta ao início", async () => {
  for (const signOut of [false, true]) {
    const refresh = Promise.withResolvers();
    const app = harness({ refresh: refresh.promise });
    const task = app.navigate(valid);
    if (signOut) app.detach();
    else await app.navigate("");
    refresh.resolve();
    await task;
    assert.deepEqual(app.events, signOut ? [] : ["home"]);
  }
});

test("perda de acesso e mudança de revisão bloqueiam o link sem mostrar outro curso", async () => {
  for (const params of [{ revision: 8 }, { deny: true }]) {
    const app = harness(params);
    await app.navigate(valid);
    assert.deepEqual(app.events, ["read", "Este conteúdo não está disponível nesta versão ou para esta conta."]);
  }
});

test("uma edição aberta mantém o destino e aciona a proteção de rascunho", async () => {
  const app = harness({ pending: true });
  await app.navigate(valid);
  assert.deepEqual(app.events, ["/", "draft"]);
});
