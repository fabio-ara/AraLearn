import test from "node:test";
import assert from "node:assert/strict";
import { buildCourseStudyRoute, parseStudyDestination, parseCourseStudyRoute, resolveStudyDestination } from "../../src/domain/courseStudyRoute.js";

const id = "10000000-0000-4000-8000-000000000001";
const tree = () => ({ id, modules: [{ id: "M", lessons: [{ id: "L", microsequences: [
  { id: "sequência/1", explanation: { title: "Medição" }, studyUnits: [{ id: "U + ?" }] }
] }] }] });
const path = [id, "M", "L", "sequência/1", "U + ?"];

test("cada nível de Estudo mantém identidade, acentos, separadores literais e revisão", () => {
  for (let depth = 1; depth <= 5; depth++) {
    const part = path.slice(0, depth);
    const hash = buildCourseStudyRoute(part, { revision: 4 });
    assert.deepEqual(parseCourseStudyRoute(hash), part);
    const parsed = parseStudyDestination(hash);
    assert.deepEqual(resolveStudyDestination(parsed, tree(), 4), part);
    assert.equal(resolveStudyDestination(parsed, tree(), 5), null);
    assert.equal(resolveStudyDestination(parsed, { ...tree(), id: "outro" }, 4), null);
  }
});

test("um alvo de conteúdo precisa resolver para um único caminho na versão lida", () => {
  for (const [kind, depth] of [["module", 2], ["lesson", 3], ["didactic_microsequence", 4], ["microsequence_explanation", 4], ["study_unit", 5]]) {
    const target = { kind, id: path[depth - 1] };
    const parsed = parseStudyDestination(buildCourseStudyRoute([id], { target, revision: 7 }));
    const course = tree();
    assert.deepEqual(resolveStudyDestination(parsed, course, 7), path.slice(0, depth));
    if (kind === "microsequence_explanation") {
      course.modules[0].lessons[0].microsequences[0].explanation = null;
    } else course.modules.push(structuredClone(course.modules[0]));
    assert.equal(resolveStudyDestination(parsed, course, 7), null);
  }
});

test("nenhuma rota inválida ou retirada seleciona curso, tarefa ou revisão aproximada", () => {
  const route = buildCourseStudyRoute([id]);
  for (const hash of ["#/authoring/courses/" + id, "#/inventado/" + id, "#/estudo/", route + "/", route + "/%00",
    route + "/%FF", route + "/m/l/s/u/excesso", route + "?id=sem-tipo", route + "?alvo=study_unit",
    route + "?alvo=authoring_part&id=p", route + "?revisao=01", route + "?revisao=0", route + "?revisao=1&revisao=2",
    route + "?revisao=1#anchor", route + "?x=1", route + "?"]) assert.equal(parseStudyDestination(hash), null, hash);
  for (const value of [[], ["abc"], [...path, "x"], [id, ""], [id, " "], [id, "x".repeat(241)]]) {
    assert.throws(() => buildCourseStudyRoute(value));
  }
});
