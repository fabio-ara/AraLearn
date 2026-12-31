import test from "node:test";
import assert from "node:assert/strict";
import { assembleFocus, fitCourseContext, prepareFocus, retainResult, summarizeProduction } from "../../src/assist/courseAuthoringSteps.js";

const envelope = { courseId: "curso", runId: "rodada", revision: 3 };
const first = { microssequencia: "Objeto e registro", unidades: [{ posicao: 1, conteudo: {}, texto: "Um documento." }] };

test("editar uma posição preserva o restante do lote e não troca de foco", () => {
  const next = assembleFocus(first, { microssequencia: first.microssequencia, unidades: [{ posicao: 2, conteudo: {}, texto: "Uma ficha." }] });
  const last = assembleFocus(next, { microssequencia: first.microssequencia,
    unidades: [{ posicao: 1, conteudo: {}, texto: "O documento." }], explicacoes: [{ conteudo: {} }], concluir: true });
  assert.equal(last.unidades[1].texto, "Uma ficha.");
  assert.equal(next.unidades[0].texto, "Um documento.");
  assert.equal(last.explicacoes[0].microssequencia, first.microssequencia);
  assert.throws(() => assembleFocus(first, { ...first, microssequencia: "Outro foco" }));
  assert.throws(() => assembleFocus(first, { ...first, unidades: [{ posicao: 3 }] }));
  assert.throws(() => assembleFocus(null, { ...first, unidades: [{ posicao: 1, conteudo: {}, texto: "ç".repeat(240000) }] }));
});

test("o preparo recebe os mesmos bytes das unidades e só admite a referência da revisão conferida", async () => {
  const lote = assembleFocus(null, first);
  const prepare = async (name, body) => {
    assert.equal(name, "preparar_materializacao");
    assert.deepEqual(body, { ...envelope, args: lote });
    return { revision: 3, context: { preflight: { state: "ready", referencia: "preparo" } } };
  };
  const result = await prepareFocus(prepare, envelope, lote);
  assert.deepEqual(result, { ...lote, preparationReference: "preparo" });
  await assert.rejects(prepareFocus(async () => ({ revision: 4 }), envelope, lote), { code: "course_revision_conflict" });
  await assert.rejects(prepareFocus(async () => ({ revision: 3,
    context: { preflight: { state: "blocked", blockers: ["representação ausente"] } } }), envelope, lote),
  e => e.details.preflight.blockers[0] === "representação ausente");
});

test("o contexto mantém o pedido integral e o último resultado, sem alterar o histórico no aparelho", () => {
  const old = "ç".repeat(1024);
  const context = { pedido: "Não troque o objetivo.", mandato: "Um foco.",
    resultados: [{ old }, { old }, { confirmado: "Atual" }], conversa: [old, old, old, "texto anterior", "agora"] };
  const smaller = fitCourseContext(context, 560);
  assert.equal(smaller.pedido, context.pedido);
  assert.equal(smaller.mandato, context.mandato);
  assert.equal(smaller.resultados.at(-1).confirmado, "Atual");
  assert.equal(context.conversa.length, 5);
  assert.ok(Buffer.byteLength(JSON.stringify(smaller)) <= 560);
  assert.throws(() => fitCourseContext({ pedido: old }, 640), { code: "assistance_input_too_large" });
});

test("uma gravação invalida a leitura do plano antigo, sem perder o diagnóstico", () => {
  const notes = [];
  retainResult(notes, "consultar_planejamento", { revision: 4 });
  retainResult(notes, "recusa", { motivo: "Falta uma premissa." });
  retainResult(notes, "consultar_planejamento", { revision: 5 });
  assert.equal(notes.length, 2);
  assert.equal(notes[0].operacao, "recusa");
  assert.equal(notes[1].resultado.revision, 5);
});

test("a releitura resolve pré-requisitos e distingue enunciados de índices", () => {
  const index = summarizeProduction({ curriculum: { modules: [{ title: "M", lessons: [{ title: "L",
    microsequences: [{ title: "P", id: "a" }, { title: "Q", id: "b", dependencyMicrosequenceIds: ["a"] }] }] }] },
    instructionalAnalysisUnits: [{ statement: "O objeto e o registro têm papéis diferentes." }] });
  assert.deepEqual(index.ordem[1].antes, ["P"]);
  assert.equal(index.ideias[0], "O objeto e o registro têm papéis diferentes.");
});
