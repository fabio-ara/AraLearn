import assert from "node:assert/strict";
import test from "node:test";
import { acceptOutline, resolveOutline } from "../../src/assist/courseAuthoringPlanning.js";

function example() {
  const job = { request: [
    "1. Fotografia",
    "1.1 Luz natural: comparar sombras em horários diferentes e escolher a posição do motivo.",
    "1.2 Distância focal: prever o campo de visão.",
    "2. Pintura",
    "2.1 Luz natural: misturar pigmentos para sugerir a hora do dia."
  ].join("\n"), totalLessons: 3 };
  const subject = { codigo: "1.1", titulo: "Luz natural", janelas: [2],
    objetivo: "Em luz natural, comparar a extensão das sombras pela manhã e à tarde para posicionar o motivo." };
  const outline = { publico: "Iniciantes", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Fotografia", objetivo: "Compor uma foto.", licoes: [
      subject, { codigo: "1.2", titulo: "Distância focal", objetivo: "prever o campo de visão." }
    ] },
    { codigo: "2", titulo: "Pintura", objetivo: "Compor uma tela.", licoes: [
      { codigo: "2.1", titulo: "Luz natural", objetivo: "misturar pigmentos para sugerir a hora do dia." }
    ] }
  ] };
  return { job, subject, outline };
}

test("mencionar o tema no objetivo exige conferir a operação, sem recusar a paráfrase", async () => {
  const { job, subject, outline } = example();
  assert.throws(() => acceptOutline(outline, job), error => error.doubts?.length === 1);
  const steps = [];
  const plan = await resolveOutline(outline, job, {}, async request => {
    steps.push(request.proximoPasso.operacao);
    assert.equal(request.area, "Fotografia");
    assert.equal(request.codigo, "1.1");
    assert.equal(request.objetivo, subject.objetivo);
    return { compativel: true, trecho: "comparar a extensão das sombras", motivo: "Compara os horários para posicionar o motivo." };
  });
  assert.deepEqual(steps, ["conferir_objetivo"]);
  assert.equal(plan.modulos[0].licoes[0].objetivo, subject.objetivo);
  assert.deepEqual(plan.modulos[0].licoes[0].janelas, [2]);
  assert.match(plan.modulos[1].licoes[0].programa.pauta, /pigmentos/u);
});

test("a conferência exige evidência literal além do nome, inclusive com a mesma palavra na operação errada", async () => {
  const { job, subject, outline } = example();
  subject.objetivo = "Estudar luz natural para calcular a altura do prédio.";
  for (const trecho of ["luz natural", "comparar sombras", ""]) {
    await assert.rejects(resolveOutline(outline, job, {}, async () =>
      ({ compativel: true, trecho, motivo: "Mencionou o tema." })), /citação literal/u);
  }
});

test("corrige uma troca sem redistribuir as demais lições e sem aceitar uma troca certificada por engano", async () => {
  const { job, subject, outline } = example();
  const correct = subject.objetivo;
  const other = outline.modulos[1].licoes[0].objetivo;
  subject.objetivo = other;
  const before = structuredClone(outline);
  assert.throws(() => acceptOutline(outline, job, new Set([subject])), /trocado/u);
  const steps = [];
  const restored = await resolveOutline(outline, job, {}, async input => {
    steps.push(input.proximoPasso.operacao);
    assert.equal(input.area, "Fotografia");
    assert.equal(input.codigo, "1.1");
    if (input.proximoPasso.operacao === "rever_licao") {
      return { titulo: "Luz natural", objetivo: correct, janelas: [9], codigo: "2.1" };
    }
    return { compativel: true, trecho: "comparar a extensão das sombras", motivo: "Compara dois horários." };
  });
  assert.deepEqual(steps, ["rever_licao", "conferir_objetivo"]);
  assert.deepEqual(outline, before);
  const repaired = restored.modulos[0].licoes[0];
  assert.equal(repaired.objetivo, correct);
  assert.equal(repaired.programa.codigo, "1.1");
  assert.deepEqual(repaired.janelas, [2]);
  assert.equal(restored.modulos[1].licoes[0].objetivo, other);
  await assert.rejects(resolveOutline(outline, job, {}, async input =>
    input.proximoPasso.operacao === "rever_licao" ? subject :
      { compativel: true, trecho: other, motivo: "Parece correto." }), /trocado/u);
});

test("retoma uma verificação interrompida pelo ramo e conserva só os pareceres vigentes", async () => {
  const { job, subject, outline } = example();
  const { reviewCheckpoint } = await import("../../src/assist/courseAuthoringProgress.js");
  const twin = outline.modulos[1].licoes[0];
  twin.objetivo = "Usar luz natural para dimensionar a rede elétrica.";
  outline.extra = "Fora do formato de distribuição";
  subject.extra = "Não persistir";
  job.revision = 10;
  const calls = [];
  let paused = false;
  const send = async req => {
    calls.push(req.area);
    if (req.area === "Fotografia") {
      return { compativel: true, trecho: "comparar a extensão das sombras", motivo: "Posiciona o motivo." };
    }
    if (!paused) {
      paused = true;
      throw new Error("pausa");
    }
    if (req.proximoPasso.operacao === "rever_licao") {
      return { titulo: "Luz natural", objetivo: "Misturar pigmentos para representar o horário em uma tela." };
    }
    if (req.objetivo.includes("rede elétrica")) {
      return { compativel: false, trecho: "dimensionar a rede elétrica", motivo: "Trocou a operação da pintura." };
    }
    return { compativel: true, trecho: "Misturar pigmentos", motivo: "A mistura cria o efeito solicitado." };
  };
  const run = state => resolveOutline(state.distribution ?? outline, state, {}, send, {
    checkpoint: async draft => { state.distribution = draft; },
    reuse: reviewCheckpoint(state, ["mesma conversa"], async () => {})
  });
  await assert.rejects(run(job), /pausa/u);
  assert.equal(job.distribution.extra, undefined);
  assert.equal(job.distribution.modulos[0].licoes[0].extra, undefined);
  const saved = structuredClone(job);
  const restored = await run(saved);
  assert.deepEqual(calls, ["Fotografia", "Pintura", "Pintura", "Pintura", "Pintura"]);
  assert.equal(restored.modulos[0].licoes[0].objetivo, subject.objetivo);
  assert.match(restored.modulos[1].licoes[0].objetivo, /pigmentos/u);
  calls.length = 0;
  saved.revision++;
  await run(saved);
  assert.deepEqual(calls, ["Fotografia"]);
});
