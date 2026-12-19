import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { dispatchApplicationBack } from "../../src/ui/applicationBackNavigation.js";

test("Voltar fecha primeiro o diálogo, depois o Perfil e o Estudo, antes de sair", () => {
  for (const [index, expected] of ["overlay", "profile", "study", "exit"].entries()) {
    const visited = [];
    const handler = i => () => { visited.push(i); return i === index; };
    assert.equal(dispatchApplicationBack({ closeOverlay: handler(0), closeProfile: handler(1),
      handleStudyBack: handler(2) }), expected);
    assert.deepEqual(visited, [0, 1, 2].slice(0, index + 1));
  }
  assert.equal(dispatchApplicationBack(), "exit");
});

test("Estudo não converte ausência de histórico em subida hierárquica", async () => {
  const source = await readFile(new URL(
    "../../src/study/CourseStudyApplication.js",
    import.meta.url
  ), "utf8");
  const goBackStart = source.indexOf("  function goBack()");
  assert.ok(goBackStart >= 0);
  const goBack = source.slice(goBackStart).match(
    /^[ ]{2}function goBack\(\) \{[\s\S]*?^[ ]{2}\}\r?$/mu
  )?.[0] || "";
  assert.ok(goBack);
  assert.match(goBack, /const previous = state\.navigationHistory\.pop\(\)/u);
  assert.match(goBack, /if \(previous\) return restoreNavigationSnapshot\(previous\);\s*return false;/u);
  assert.doesNotMatch(goBack, /goUp\(/u);
});

test("entrada nova pela Home abre o Curso sem salto implícito para uma Unidade", async () => {
  const source = await readFile(new URL(
    "../../src/study/CourseStudyApplication.js",
    import.meta.url
  ), "utf8");
  const start = source.indexOf("  async function openCourse(");
  const end = source.indexOf("  async function selectHomeCourse(", start);
  assert.ok(start >= 0 && end > start);
  const openCourse = source.slice(start, end);
  assert.match(openCourse, /const selection = selectionForCourse\(state\.project, courseId\);/u);
  assert.match(openCourse, /state\.view = "course";/u);
  assert.doesNotMatch(openCourse, /saved|firstIncomplete/u);
});
