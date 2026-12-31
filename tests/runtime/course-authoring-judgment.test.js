import { test } from "node:test";
import assert from "node:assert/strict";
import { confrontHeadings } from "../../src/assist/courseAuthoringDocuments.js";
import { practiceConflict, distinguishPractices } from "../../src/assist/courseAuthoringComparison.js";
import * as attempts from "../../src/assist/courseAuthoringAttempt.js";

const plan = { requisitos: [{ posicao: 1 }, { posicao: 2 }] };
function task(posicao, oportunidade = "Escolher destino") {
  return { posicao, aplicacaoPedagogica: { praticas: [{ requisito: posicao, oportunidade }] },
    conteudo: { title: "Destino " + posicao, role: "practice", content: [],
      response: { package: "aralearn.response.choice", version: "1.0.0",
        data: { question: "Em qual estação desembarcar?", answerIds: ["a"], options: [
          { id: "a", kind: "text", text: "Campo Maior", feedback: "É a primeira parada." },
          { id: "b", kind: "text", text: "Lago Alto", feedback: "É a segunda parada." }] } } } };
}

test("Uma decisão com outro vínculo continua em conflito, sem perder a cobertura exclusiva", () => {
  const unidades = [task(1), task(2)];
  const conflict = practiceConflict(unidades, plan);
  assert.deepEqual(conflict?.tarefas.map(t => t.exclusivos), [[1], [2]]);
  unidades[1].conteudo.response.data.question = "Que parada vem logo depois?";
  const next = distinguishPractices({ unidades }, plan, conflict, { distincoes: [
    { posicao: 1, trecho: "qual estação", oportunidade: "Descer" },
    { posicao: 2, trecho: "logo depois", oportunidade: "Continuar" }] });
  assert.equal(practiceConflict(next.unidades, plan), undefined);
  assert.deepEqual(next.unidades.map(t => t.aplicacaoPedagogica.praticas[0].requisito), [1, 2]);
  const single = task(1);
  single.aplicacaoPedagogica.praticas.push({ requisito: 2, oportunidade: "Escolher destino" });
  assert.equal(practiceConflict([single], plan), undefined);
});

test("Mesmas opções reordenadas com outros nomes de operação exigem comparação", () => {
  const unidades = [task(1), task(2, "Ir a uma estação")];
  unidades[1].conteudo.response.data.options.reverse();
  for (const unit of unidades) for (const option of unit.conteudo.response.data.options) delete option.kind;
  assert.ok(practiceConflict(unidades, plan));
});

test("O confronto identifica a solução por posição sem duplicar textos nem fundir opções", () => {
  const original = task(1).conteudo;
  const { antes, depois } = attempts.reviewAttempt(original);
  const n = antes.response.alternativas.indexOf("Campo Maior");
  assert.deepEqual(depois.corretas, [n + 1]);
  assert.equal(depois.comentarios[n].feedback, "É a primeira parada.");
  assert.equal(JSON.stringify(depois).includes("Campo Maior"), false);
  original.response.data.options[1].text = "Campo Maior";
  const duplicate = attempts.reviewAttempt(original);
  assert.deepEqual(duplicate.antes.response.alternativas, ["Campo Maior", "Campo Maior"]);
  assert.equal(duplicate.depois.response.data.options.length, 2);
});

test("A previsão de quem escreveu a proposta não fundamenta uma decisão de planejamento", async () => {
  const draft = { acao: "propor", escopo: "planejamento", titulo: "Rotas", texto: "Desça sempre na primeira.", objetivo: "Viajar" };
  const docs = [{ documento: 1, passagens: [{ trecho: "Em feriados o trem pula a primeira parada." }] }];
  const pergunta = "Em que parada desço nos feriados?";
  const answer = { titulo: "Rotas", objetivo: "Escolher onde descer.", texto: "Comparar os dias úteis e os feriados.",
    verificacoes: [{ trechos: [1], entrada: "É feriado.", passos: ["A primeira é ignorada."], resultado: "Segunda parada." }] };
  const grounded = await confrontHeadings(draft, pergunta, docs, () => answer);
  assert.equal(grounded.texto, answer.texto);
  assert.deepEqual(grounded.verificacoes, [{ ...answer.verificacoes[0], trechos: [docs[0].passagens[0].trecho] }]);
  await assert.rejects(confrontHeadings(draft, pergunta, docs, () => ({ ...answer,
    verificacoes: [{ ...answer.verificacoes[0], trechos: [9] }] })), /trecho/u);
});

test("A posição pode ter outra falha, mas outra citação do mesmo campo não dá tentativas", async () => {
  const { repairLocation, stalled } = await import("../../src/assist/courseAuthoringProgress.js");
  const unit = task(1).conteudo;
  const job = { revision: 3 };
  const check = quote => stalled(job, "compor", ["pratica", 1], unit, repairLocation(unit, quote));
  assert.equal(await check("Campo Maior"), false);
  assert.equal(await check("primeira parada"), false);
  assert.equal(await check("segunda parada"), true);
  assert.equal(repairLocation(unit, "trecho que não existe"), undefined);
});

test("Uma resposta truncada é refeita por telas e os campos de cada parte continuam exclusivos", async () => {
  const { proposeScreenEdits } = await import("../../src/assist/courseAuthoringInspection.js");
  const request = { tarefa: "Rever.", telasEditaveis: [3, 7, 12].map(campo => ({ campos: [{ campo }] })) };
  const receive = wrong => async ({ telasEditaveis }) => {
    if (telasEditaveis.length > 1) throw Object.assign(new Error(), { code: "provider_output_incomplete" });
    return { mudancas: [{ campo: wrong ? 7 : telasEditaveis[0].campos[0].campo, valor: "Atual" }] };
  };
  const result = await proposeScreenEdits(request, receive(false));
  assert.deepEqual(result.mudancas.map(o => o.campo), [3, 7, 12]);
  await assert.rejects(proposeScreenEdits(request, receive(true)), { code: "invalid_turn" });
  await assert.rejects(proposeScreenEdits(request, () => { throw Error("cancelado"); }), /cancelado/);
});

test("O título orienta a extensão em programas e pedidos expressos, mas não cria outra premissa", async () => {
  const docs = [{ passagens: [{ trecho: "## Relevo e erosão\nCompare as altitudes." }] }];
  const { planningEvidence } = await import("../../src/assist/courseAuthoringDocuments.js");
  const evidence = planningEvidence(docs);
  const draft = { acao: "propor", escopo: "planejamento", titulo: "Leitura", objetivo: "Ler", texto: "Erosão" };
  const run = async (pedido, programa, visible) => {
    await confrontHeadings({ ...draft, programa }, pedido, evidence, ({ passagens }) => {
      assert.equal(JSON.stringify(passagens).includes("erosão"), visible);
      assert.ok(JSON.stringify(passagens).includes("Compare as altitudes."));
      return { ...draft, roteiro: [{ pedido, pergunta: "Quais são as altitudes?" }], verificacoes: [], lacuna: "Qual é a altura?" };
    });
  };
  await run("Comparar altitudes", undefined, false);
  await run("Estudar erosão", undefined, true);
  await run("Todo o índice", "Todo o índice", true);
  assert.equal(evidence[0].passagens[0].trecho[0].cabecalho, "## Relevo e erosão");
});

test("O índice da unidade separa prosa e representações com versão no nome ou em campo próprio", async () => {
  const { unitContext } = await import("../../src/assist/courseAuthoringPath.js");
  const content = [
    { package: "aralearn.resource.paragraph@1.0.0", data: { text: "Veja o quadro seguinte." } },
    { package: "aralearn.resource.table@1.0.0", data: { columns: ["Destino"], rows: [["Estação"]] } }
  ];
  const context = {};
  await unitContext(context, { material: { explicacoes: [{ conteudo: { content } }] } }, {});
  const resources = context.loteEmEdicao.representacoes;
  assert.equal(resources.length, 1);
  assert.equal(resources[0].package, "aralearn.resource.table");
  assert.equal(resources[0].version, "1.0.0");
  assert.equal(content[1].package, "aralearn.resource.table@1.0.0");
});

test("A posição escolhida sozinha não esconde que duas alternativas satisfazem o critério", async () => {
  const { solveChoice } = await import("../../src/assist/courseAuthoringSolution.js");
  const unit = task(1).conteudo;
  Object.assign(unit.response.data, { selectionMode: "single", selectionCriterion: "correct" });
  const reply = { estado: "resolvido", fundamento: "As duas servem.", escolhas: ["Campo Maior"],
    testes: [1, 2].map(numero => ({ numero, atende: true, previsao: "Há conexão." })) };
  const result = await solveChoice(unit, [], () => reply);
  assert.equal(result.estado, "inconclusivo");
  assert.equal(result.marcacoes.length, 2);
  await assert.rejects(solveChoice(unit, [], () => ({ ...reply, testes: reply.testes.slice(0, 1) })), /cada alternativa/);
});

test("A revisão compara o mesmo registro em quadros distantes e conserva a fonte literal", async () => {
  const { reviewPayload, tableReview, checkTables } = await import("../../src/assist/courseAuthoringInspection.js");
  const table = value => ({ package: "aralearn.resource.table", data: {
    columns: ["Ponto", "Destino"], rows: [["Largo", value]] } });
  const content = [table("Museu"), { data: { text: "Na volta." } }, table("Escola")];
  const original = { tarefa: "Compare.", proximoPasso: { operacao: "registrar_inspecao" },
    guias: [{ instructions: ["Verificar."] }, { instructions: ["Verificar.", "Verificar a exceção."] }],
    leituraAtual: { alvo: { consulta: true }, auditoriaPedagogica: { basis: {
      microsequence: { explanation: { content } }, citations: [{ links: [{ source: { title: "Mapa" } }] }]
    } } } };
  const before = structuredClone(original);
  const view = tableReview(reviewPayload(original));
  assert.deepEqual(original, before);
  assert.deepEqual(view.leituraAtual, before.leituraAtual);
  assert.deepEqual(view.guias.flatMap(g => g.instructions), ["Verificar.", "Verificar a exceção."]);
  assert.equal(view.linhasParaComparar.length, 1);
  const cruzamentos = [{ grupo: 1, previsao: "O destino mudou.", confere: false }];
  assert.throws(() => checkTables(view, { cruzamentos, parecer: { outcome: "consistent" } }));
  assert.doesNotThrow(() => checkTables(view, { cruzamentos, parecer: { outcome: "needs_attention" } }));
});

test("na substituição de uma prática sobreposta a operação em risco é decidida sem a chave", async () => {
  const { reviewExtension } = await import("../../src/assist/courseAuthoringComparison.js");
  const context = { proximoPasso: { foco: {} }, planoDoFoco: {
    requisitos: [{ posicao: 1, enunciado: "Prever" }, { posicao: 2, enunciado: "Corrigir" }] } };
  const choice = { acao: "completar", elemento: "pratica", posicao: 2, motivo: "Faltou comparar." };
  const material = { unidades: [1, 2].map(posicao => ({ posicao, conteudo: { role: "practice", content: [],
    response: { data: { question: "Qual a solução?", answerIds: ["a"], options: [{ text: "Azul", feedback: "Sim" }] } } },
    aplicacaoPedagogica: { praticas: [{ requisito: 1 }, { requisito: 2 }] } })) };
  const review = requisito => reviewExtension(choice, context, material, async query => {
    assert(!/answerIds|feedback|oportunidade/u.test(JSON.stringify(query.tarefas)));
    return { decisao: "corrigir", requisito, posicao: 2, motivo: "Preserve a escolha da correção." };
  }, () => true);
  assert.equal((await review(2)).requisito, 2);
  await assert.rejects(review(3));
  material.unidades[1].aplicacaoPedagogica.praticas.shift();
  assert.equal((await reviewExtension(choice, context, material, () => assert.fail("vínculo único"))).requisito, 2);
});
