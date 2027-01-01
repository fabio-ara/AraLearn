import { test } from "node:test";
import assert from "node:assert/strict";
import { amendDraft, chapterIssue, compareFocus, distinguishPractices, fitDraft, fitsFocus, practiceConflict, locateFinding, readPractices, checkResolution, verifyFindings } from "../../src/assist/courseAuthoringComparison.js";
import { assembleFocus, describeFocus, fitCourseContext, composeContext, transportMaterial } from "../../src/assist/courseAuthoringSteps.js";
import { COURSE_TURN_PREFIX, inferCourseTurn } from "../../src/assist/courseAuthoringProvider.js";

const evaluate = (request, value) => request.dados.antes.response.alternativas.map((previsao, i) =>
  ({ numero: i + 1, previsao, atende: typeof value === "number" ? i + 1 === value : previsao === value }));
const plan = { requisitos: [1, 2, 3].map(posicao => ({ posicao, enunciado: "Tarefa " + posicao })) };
const resource = text => ({ package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });
const practice = (posicao, requisito) => ({
  posicao, conteudo: { title: "Atendimento " + posicao, role: "practice",
    content: [{ package: "aralearn.resource.table", version: "1.0.0", data: {
      title: "Registros", columns: ["Caso", "Valor"], rows: [["Lote " + posicao, "15"]], note: "Sem escala" } }],
    response: { package: "aralearn.response.choice", version: "1.0.0", data: {
      question: "Quanto resta no lote " + posicao + "?", answerIds: ["a"],
      options: [{ id: "a", kind: "text", text: "10", feedback: "Restam dez." },
        { id: "b", kind: "text", text: "12", feedback: "Reveja a retirada." }] } },
    feedback: [resource("A retirada foi de cinco.")] },
  aplicacaoPedagogica: { praticas: [{ requisito, oportunidade: "Quantidade" },
    { requisito: 3, oportunidade: "Ler o registro" }] }
});
const makeBatch = () => ({
  microssequencia: "Estoque", concluir: true, explicacoes: [{ conteudo: { content: [resource("Foram retiradas cinco peças.")] },
    fontes: [{ fonte: 1, ancoras: ["§ 4"], ocorrencias: [{ recurso: 1, trecho: "cinco peças" }] }] }],
  unidades: [practice(1, 1), practice(2, 2)]
});
const request = batch => ({ etapa: "producao", pedido: "Estudar estoque", biblioteca: [{ numero: 1, trecho: "§ 4" }],
  proximoPasso: { operacao: "materializar_parte" }, tarefa: "Comparar", planoDoFoco: plan, loteEmEdicao: describeFocus(batch) });
const size = value => Buffer.byteLength(JSON.stringify(value));
const fits = c => fitsFocus(c, COURSE_TURN_PREFIX, 224 * 1024);

function editing() {
  const batch = makeBatch();
  batch.explicacoes[0].conteudo.content.push(resource("A entrada aparece em dobro."), resource("Confira a ficha."));
  batch.explicacoes[0].reconciliacao = [{ recurso: 1, papel: "support" }];
  batch.unidades[0] = { posicao: 1, conteudo: { title: "Comparar", role: "theory",
    content: [resource("A entrada aparece em dobro.")], topics: [] } };
  const job = { extension: { elemento: "capitulo", motivo: "Conferir a entrada." },
    comparison: { reviews: [{ checked: [0, 1].map(posicao => ({
      posicao, trecho: "aparece em dobro", motivo: "O código já foi lançado." })) }] } };
  return { material: transportMaterial(batch), job, view: request(batch) };
}

test("a revisão distingue células da mesma tabela sem renovar tentativas por uma nova citação do mesmo campo", async () => {
  const { stalled, recordUsage } = await import("../../src/assist/courseAuthoringProgress.js");
  const { material } = editing();
  const table = practice(1, 1).conteudo.content[0];
  table.data.rows = [["Corte das bobinas", "Reduzir duas voltas"], ["Revisão", "Avaliar duas voltas"]];
  material.explicacoes[0].conteudo.content.push({ ...table, id: "bobinas" });
  const job = { revision: 4 };
  const comparison = { reviews: [{ checked: ["Reduzir", "Reduzir duas", "Avaliar", "duas voltas"]
    .map(trecho => ({ posicao: 0, trecho })) }] };
  const check = async quote => {
    const { evidence, attempt } = await chapterIssue(comparison, material, quote);
    return stalled(job, "materializar_parte", ["completar", "capitulo"], attempt, evidence);
  };
  assert.equal(await check("Reduzir"), false);
  for (let i = 0; i < 4; i++) recordUsage(job, "materializar_parte", { input: 1000 });
  assert.equal(await check("Avaliar"), false);
  table.data.rows[1][1] = "Avaliar três voltas";
  assert.equal(await check("Reduzir duas"), true);
  table.data.rows[0][1] = "Reduzir duas voltas agora";
  assert.equal(await check("Reduzir"), true);
  table.data.rows[1][1] = "Avaliar duas voltas";
  assert.equal(await chapterIssue(comparison, material, "duas voltas"), undefined);
  assert.equal(await chapterIssue(comparison, material, "bobinas"), undefined);
  assert.equal(await chapterIssue(comparison, material, "um trecho ausente"), undefined);
});

test("o número da opção no arquivo e seu identificador não são passagens lidas pelo aluno", async () => {
  const unidade = practice(1, 1);
  const data = unidade.conteudo.response.data;
  data.options[0].id = "somente_escritor";
  data.answerIds = ["somente_escritor"];
  data.selectionMode = "single";
  const finding = trecho => ({ posicao: 1, trecho, motivo: "Conferir" });
  const verify = t => locateFinding([{ unidade }], finding(t));
  for (const hidden of ["somente_escritor", "answerIds", "single", "aralearn.response.choice"]) {
    assert.throws(() => verify(hidden), { code: "invalid_turn" });
  }
  for (const visible of ["Quanto resta", "10", "Restam dez."]) assert.deepEqual(verify(visible), finding(visible));
  const checked = await verifyFindings([{ unidade }], [finding("somente_escritor")], async () =>
    ({ locais: [{ posicao: 1, trecho: "Restam dez." }] }), fits);
  assert.deepEqual(checked, [finding("Restam dez.")]);
});

test("quando uma quantidade varia, a repetição de frase e valor pode indicar a chave", async () => {
  const { numericalClue } = await import("../../src/assist/courseAuthoringComparison.js");
  const unit = makeBatch().unidades[0].conteudo;
  const data = unit.response.data;
  Object.assign(data, { selectionMode: "single", selectionCriterion: "correct", answerIds: ["b"],
    options: ["Sobram 9 ingressos", "Sobram 4 ingressos", "Faltam 4 ingressos", "Sobram 7 ingressos"]
      .map((text, i) => ({ id: "abcd"[i], text })) });
  const hint = numericalClue(unit);
  assert.equal(hint.trecho, data.options[1].text);
  assert.match(hint.motivo, /frase repetida/u);
  data.options.reverse();
  assert.deepEqual(numericalClue(unit), hint);
  data.answerIds = ["c"];
  assert.equal(numericalClue(unit), undefined);
  data.answerIds = ["b"];
  data.options[0].text = "Faltam 7 ingressos";
  assert.equal(numericalClue(unit), undefined);
  data.options[0].text = "Sobram 5 ingressos";
  data.options[1].text = "Faltam 6 ingressos";
  assert.equal(numericalClue(unit), undefined);
});

test("a combinação de valores é um indício para o editor e admite contraprova", async () => {
  const { numericalClue } = await import("../../src/assist/courseAuthoringComparison.js");
  const batch = makeBatch();
  const unit = batch.unidades[0].conteudo;
  const data = unit.response.data;
  Object.assign(data, { selectionMode: "single", selectionCriterion: "correct",
    options: ["Azul 8, verde 3, soma 11", "Azul 5, verde 3, soma 8", "Azul 8, verde 2, soma 10", "Azul 2, verde 9, soma 11"]
      .map((text, i) => ({ id: "abcd"[i], text, kind: "text", feedback: "Confira as peças." })) });
  const hint = numericalClue(unit);
  assert.equal(hint.trecho, data.options[0].text);
  const context = request(transportMaterial(batch));
  context.resolucoes = { atividades: [{ posicao: 1, solucaoIndependente: { coincide: true }, indicioNumerico: hint }] };
  assert.throws(() => checkResolution(context, { acao: "gravar" }), /posição 1/u);
  checkResolution(context, { acao: "gravar", contestacoes: [
    { posicao: 1, trecho: "Quanto resta", motivo: "O aluno precisa produzir e justificar a conta antes da escolha." }] });
  const job = { extension: { elemento: "pratica", posicao: 1, motivo: "Confira." } };
  await amendDraft(context, job, transportMaterial(batch), async req => {
    assert.deepEqual(req.telas[0].indicioNumerico, hint);
    assert.match(req.tarefa, /embaralha as opções/u);
    return { recompor: true };
  }, fits);
  data.options.reverse();
  assert.deepEqual(numericalClue(unit), hint);
  data.answerIds = ["c"];
  assert.equal(numericalClue(unit), undefined);
  data.answerIds = ["a"];
  data.options[0].text = "Azul 5, verde 3, soma 8";
  assert.equal(numericalClue(unit), undefined);
  data.options.forEach((o, i) => { o.text = "Lote 4, saldo " + [4, 5, 6, 5][i]; });
  assert.equal(numericalClue(unit), undefined);
  data.options.forEach((o, i) => { o.text = ["10 e 8", "12 e 3", "5 e 5", "10 e 3"][i]; });
  assert.ok(numericalClue(unit));
  data.selectionMode = "multiple";
  assert.equal(numericalClue(unit), undefined);
});

test("uma aula em rascunho exige proposta de produção e uma aula salva aceita revisão", async () => {
  const { parseCourseProposal } = await import("../../src/assist/courseAuthoring.js");
  const map = [{ id: "x", number: 1, lesson: "l", lessonNumber: 1, title: "Estoque" }];
  const request = "Termine a aula de estoque.";
  const row = { courseId: "c", documents: [], question: { request, revision: 1 },
    job: { id: "j", revision: 1, scope: "producao", material: makeBatch(), bound: map, documentIds: [],
      design: { focus: "Estoque" } } };
  const parse = (escopo, unidades) => parseCourseProposal({ texto: request, escopo, ate: "Um foco.",
    comparacao: "Mesma aula.", pedidoExpresso: request, alcance: { tipo: "focos", numeros: [1] } },
    row, { partes: [{ focos: [{ titulo: "Estoque", unidades }] }] }, map);
  assert.throws(() => parse("revisao", 0), /Ainda não há aula salva/u);
  assert.ok(parse("producao", 0).resumeDraft);
  assert.equal(parse("revisao", 2).scope, "revisao");
});

test("a comparação conserva passagens citadas e evita recortes provocados por material alheio à aula", async () => {
  const batch = makeBatch();
  batch.explicacoes[0].conteudo.content.push(resource("p".repeat(111000)));
  const view = request(batch);
  const needed = { local: "§ 4", trecho: "Cinco peças foram retiradas." };
  view.biblioteca = [{ numero: 1, trechos: [{ local: "§ 3", trecho: "r".repeat(75000) }, needed] }];
  assert.equal(fits(view), false);
  assert.ok(size(view.biblioteca) < 89000);
  let calls = 0;
  await compareFocus(view, { revision: 3 }, async req => {
    calls++;
    assert.ok(fits(req));
    assert.deepEqual(req.loteEmEdicao, view.loteEmEdicao);
    assert.deepEqual(req.biblioteca[0].trechos, [needed]);
    return { acao: "gravar" };
  }, fits, assert.fail);
  assert.equal(calls, 1);
});

test("uma emenda conjunta conserva os blocos, a classificação, os vínculos e a prática sem achado", async () => {
  const { material, job, view } = editing();
  const backup = structuredClone(material);
  const change = await amendDraft(view, job, material, async req => {
    assert.equal(req.proximoPasso.operacao, "emendar_rascunho");
    assert.deepEqual(req.telas.map(t => t.posicao), [0, 1]);
    assert.equal(JSON.stringify(req).includes("Quanto resta no lote"), false);
    return { trocas: req.telas.map(t => ({ posicao: t.posicao, campo: t.achados[0].campos[0], texto: "Confira a entrada uma única vez." })) };
  }, fits);
  assert.equal(change.acao, "compor");
  const revised = assembleFocus(material, change.argumentos);
  const original = material.explicacoes[0], next = revised.explicacoes[0];
  assert.deepEqual(next.fontes, original.fontes);
  assert.deepEqual(next.reconciliacao, original.reconciliacao);
  assert.deepEqual(next.conteudo.content.map(b => b.data.text),
    ["Foram retiradas cinco peças.", "Confira a entrada uma única vez.", "Confira a ficha."]);
  assert.equal(revised.unidades[0].conteudo.content[0].data.text, next.conteudo.content[1].data.text);
  assert.deepEqual(revised.unidades[1], material.unidades[1]);
  assert.deepEqual(material, backup);
});

test("o editor recusa um campo fora do recorte, troca duplicada e alteração da chave por caminho livre", async () => {
  const { material, job, view } = editing();
  const backup = structuredClone(material);
  const first = { posicao: 0, campo: 2, texto: "Uma entrada." };
  const run = (trocas, limit = fits) => amendDraft(view, job, material, async () => ({ trocas }), limit);
  for (const item of [first, { ...first, campo: 0 }, { ...first, campo: 99 }, { ...first, posicao: 2 },
    { ...first, posicao: 1, path: "answerIds" }, { ...first, posicao: 1, texto: "" }]) {
    await assert.rejects(run([first, item]), { code: "invalid_turn" });
  }
  await assert.rejects(run([{ ...first, posicao: 1 }]), { code: "invalid_turn" });
  const one = req => req.telas.length === 1 && req.telas[0].campos.length === 1;
  await assert.rejects(run([{ ...first, campo: 1 }], one), { code: "invalid_turn" });
  assert.equal((await run([first], one)).argumentos.explicacoes[0].conteudo.content[1].data.text, first.texto);
  assert.equal(await amendDraft(view, job, material, async () => ({ recompor: true }), fits), undefined);
  assert.deepEqual(material, backup);
});

test("retomar preserva os achados nas telas certas sem herdar aprovações, respostas ou achados fora do texto", async () => {
  const { parseCourseProposal, acceptCourseProposal } = await import("../../src/assist/courseAuthoring.js");
  const { material, job, view } = editing();
  const map = [{ id: "a", number: 1, lesson: "l", lessonNumber: 1, title: "Estoque" }];
  const checked = [...job.comparison.reviews[0].checked, { posicao: 2, trecho: "Outra mercadoria", motivo: "Inexistente." }];
  const extension = { elemento: "teoria", posicao: 1, motivo: "Revisar os totais." };
  const course = { courseId: "c", revision: 8 };
  const row = { courseId: "c", title: "Curso", objective: "Estudar", documents: [], history: [], draft: "", staged: [],
    question: { revision: 8, request: view.pedido }, job: { id: "j", revision: 8, scope: "producao", bound: map, extension,
      documentIds: [], design: { focus: "Estoque" }, material, resolutions: { exemplo: true },
      comparison: { version: "anterior", reviews: [{ checked }, { checked: [] }], reusable: [{ checked: [] }] } } };
  row.proposal = parseCourseProposal({ escopo: "producao", texto: view.pedido, comparacao: "Ajustar o rascunho.",
    ate: "Até o fim do foco", pedidoExpresso: view.pedido, alcance: { tipo: "focos", numeros: [1] } }, row, undefined, map);
  delete row.question;
  await acceptCourseProposal(row, row.proposal.id, { getCourse: async () => course });
  assert.equal(row.job.resolutions, undefined);
  assert.deepEqual(row.job.comparison, { pending: checked });
  checked.length = 0;
  await amendDraft(view, row.job, material, async req => {
    assert.deepEqual(req.telas.map(t => [t.posicao, t.achados.length]), [[1, 1], [0, 1]]);
    assert.equal(JSON.stringify(req).includes("Outra mercadoria"), false);
    return { recompor: true };
  }, fits);
});

test("um novo parecer cego só reabre pares que contêm a atividade e chega inteiro à decisão", async () => {
  const batch = makeBatch();
  batch.explicacoes[0].conteudo.content.push(...Array.from({ length: 8 }, (_, i) => resource(i + "x".repeat(37000))));
  const view = request(batch), job = { revision: 2 };
  const atividades = batch.unidades.map(u => ({ posicao: u.posicao, solucaoIndependente: { coincide: true } }));
  view.resolucoes = { atividades };
  let reads = 0, affected = 0, decisions = 0;
  const judge = async req => {
    if (!req.recorte) {
      decisions++;
      assert.deepEqual(req.resolucoes.atividades, atividades);
      if (decisions === 2) assert.deepEqual(req.atividadesEmDiscussao,
        [{ posicao: 1, conteudo: batch.unidades[0].conteudo }]);
      return { acao: "completar" };
    }
    const positions = req.recorte.partes.flatMap(p => p.unidade ? [p.unidade.posicao] : []);
    assert.deepEqual(req.resolucoes.atividades.map(a => a.posicao), positions);
    reads++;
    if (positions.includes(1)) affected++;
    else assert.equal(decisions, 0);
    return { achados: [] };
  };
  await compareFocus(view, job, judge, fits, async () => {});
  assert.ok(affected > 0 && affected < reads);
  const required = affected;
  job.comparison = { reusable: job.comparison.reviews };
  atividades[0].solucaoIndependente.coincide = false;
  reads = 0;
  await compareFocus(view, job, judge, fits, async () => {});
  assert.equal(reads, required);
  assert.equal(decisions, 2);
});

test("após a emenda só se reutilizam pares limpos com entradas, revisão e modelo idênticos", async () => {
  const batch = makeBatch();
  batch.explicacoes[0].conteudo.content.push(...Array.from({ length: 8 }, (_, i) => resource(i + "x".repeat(37000))));
  const view = request(batch), job = { revision: 2, pair: { model: "um" } };
  let reads = 0;
  const judge = async req => {
    if (!req.recorte) return { acao: "gravar" };
    reads++;
    return { achados: [] };
  };
  await compareFocus(view, job, judge, fits, async () => {});
  const total = reads;
  const reusable = structuredClone(job.comparison.reviews);
  const run = async (meta, input = view) => {
    reads = 0;
    await compareFocus(input, { ...job, ...meta, comparison: { reusable } }, judge, fits, async () => {});
    return reads;
  };
  assert.equal(await run({}), 0);
  reusable[0].checked = [{ posicao: 0, trecho: "cinco peças", motivo: "Conferir." }];
  assert.equal(await run({}), 1);
  assert.equal(await run({ revision: 3 }), total);
  assert.equal(await run({ pair: { model: "dois" } }), total);
  assert.equal(await run({}, { ...view, pedido: "Outro problema." }), total);
  batch.unidades[1].conteudo.response.data.answerIds = ["b"];
  const changed = await run({});
  assert.ok(changed > 1 && changed < total);
});
const mutate = [
  b => { b.unidades[1].conteudo.response.data.answerIds = ["b"]; },
  b => { b.unidades[0].conteudo.content[0].data.rows[0][1] = "17"; },
  b => { b.explicacoes[0].conteudo.content[0].data.text = "Foram retiradas sete peças."; },
  b => { b.unidades[0].conteudo.content[0].data.note = "Outra nota"; },
  b => { b.unidades[1].conteudo.response.data.options[0].feedback = "Retorno alterado"; }
];

async function wire(batch) {
  let observed;
  const job = { revision: 12, pair: { providerId: "opencode-go", model: "deepseek-v4.1-flash" } };
  const send = async context => inferCourseTurn({
    config: { ...job.pair, apiKey: crypto.randomUUID() }, system: COURSE_TURN_PREFIX,
    sessionId: crypto.randomUUID(), context: fitCourseContext(context),
    requestGo: async ({ request }) => {
      observed = JSON.parse(request.messages.at(-1).content);
      return Response.json({ choices: [{ message: { content: JSON.stringify({ acao: "gravar" }) }, finish_reason: "stop" }] });
    }
  });
  await compareFocus(request(batch), job, send, fits, assert.fail);
  return observed;
}

for (const boundary of [30000, 30001]) {
  test("A mensagem da decisão conserva texto, dados e retornos com " + boundary + " bytes", async () => {
    const batch = makeBatch();
    batch.explicacoes[0].conteudo.content.push(resource(""));
    batch.explicacoes[0].conteudo.content[1].data.text = "a".repeat(boundary - size(batch));
    assert.equal(size(batch), boundary);
    const base = await wire(batch);
    assert.deepEqual(base.loteEmEdicao, batch);
    for (const change of mutate) {
      const variant = JSON.parse(JSON.stringify(batch));
      change(variant);
      const altered = await wire(variant);
      assert.deepEqual(altered.loteEmEdicao, variant);
      assert.notDeepEqual(altered.loteEmEdicao, base.loteEmEdicao);
      assert.notEqual(altered.versaoDoLote, base.versaoDoLote);
    }
  });
}

test("A comparação cruza o fim e o começo, teoria e prática distantes, e não aprova recorte", async () => {
  const batch = makeBatch();
  batch.explicacoes[0].conteudo.content.push(...Array.from({ length: 4 }, (_, i) => resource("Parte " + i + "ç".repeat(18000))));
  batch.unidades.unshift({ posicao: 1, conteudo: { title: "Bases", role: "theory", content: [resource("Condição")] } });
  batch.unidades.forEach((u, i) => { u.posicao = i + 1; });
  batch.unidades[2].conteudo.content.push(resource("S".repeat(50000)));
  const job = { revision: 14 };
  const view = request(batch);
  const calls = [];
  const send = async c => {
    assert.ok(fits(c));
    if (!c.recorte) {
      assert.equal(c.comparacao.leituras, calls.length);
      assert.deepEqual(c.comparacao.achados, [{ posicao: 1, trecho: "Condição", motivo: "Repor premissa" }]);
      assert.deepEqual(c.telasEmDiscussao, [{ unidade: batch.unidades[0] }]);
      return { acao: "completar" };
    }
    calls.push(c.recorte.partes);
    return { achados: c.recorte.partes.some(t => t.unidade?.posicao === 1)
      ? [{ posicao: 1, trecho: "Condição", motivo: "Repor premissa" }] : [] };
  };
  await assert.rejects(compareFocus(view, job, send, fits, async () => { throw Error("Fechamento"); }), /Fechamento/);
  assert.equal(calls.length, 1);
  const restored = JSON.parse(JSON.stringify(job));
  const result = await compareFocus(view, restored, send, fits, async () => {});
  assert.equal(result.acao, "completar");
  assert.ok(calls.length > 1);
  assert.ok(calls.some(w => w.some(b => b.capitulo === 1) && w.some(b => b.capitulo === 5)));
  assert.ok(calls.some(w => w.some(b => b.unidade?.posicao === 1) && w.some(b => b.unidade?.posicao === 3)));
  assert.deepEqual(calls.flat().find(b => b.capitulo === 1).fontes, batch.explicacoes[0].fontes);
  await assert.rejects(compareFocus(view, restored, async c => {
    assert.ok(c.comparacao);
    return { acao: "gravar" };
  }, fits, assert.fail), /achados/);
  const before = calls.length;
  batch.unidades[2].conteudo.response.data.answerIds = ["b"];
  await assert.rejects(compareFocus(view, restored, send, fits, async () => { throw Error("Reabriu"); }), /Reabriu/);
  assert.equal(calls.length, before + 1);
  batch.explicacoes[0].conteudo.content[0] = resource("v".repeat(200000));
  await assert.rejects(compareFocus(view, restored, assert.fail, fits, assert.fail), { code: "assistance_input_too_large" });
});

test("O conflito situa as duas decisões e os vínculos exclusivos sem inventar nova posição", () => {
  const m = makeBatch();
  const context = { proximoPasso: { operacao: "materializar_parte", explicacao: true, foco: { numero: 1, cobertura: [] },
    vinculos: { analise: [], evidencias: [1, 2, 3] } }, indiceConfirmado: { ideias: [], requisitos: plan.requisitos.map(t => t.enunciado) },
    resultados: [{ operacao: "recusa", resultado: { bloqueios: [{ code: "human_materialization_duplicate_practice" }] } }] };
  assert.deepEqual(composeContext(context, m, []), { review: true });
  const conflict = context.conflitoDePratica;
  assert.deepEqual(conflict.tarefas.map(t => [t.posicao, t.exclusivos]), [[1, [1]], [2, [2]]]);
  for (const { conteudo } of m.unidades) {
    conteudo.content[0].id = "dados";
    conteudo.response.id = "resposta";
    conteudo.feedback[0].id = "retorno";
  }
  m.unidades[1].conteudo.response.data.question = "Quantas peças faltam para chegar a vinte?";
  const changes = { distincoes: [{ posicao: 1, trecho: "Quanto resta", oportunidade: "Estimar o restante" },
    { posicao: 2, trecho: "para chegar a vinte", oportunidade: "Calcular a reposição" }] };
  const edited = distinguishPractices(m, plan, conflict, changes);
  // The two other links also make the same claim. Only a confirmed
  // comparison of this very pair settles both collisions.
  assert.equal(practiceConflict(edited.unidades, plan).oportunidade, "Quantidade");
  assert.equal(practiceConflict(edited.unidades, plan, (a, b) => a === 1 && b === 2), undefined);
  assert.deepEqual(edited.unidades.map(t => t.conteudo), m.unidades.map(t => t.conteudo));
  assert.throws(() => distinguishPractices(m, plan, conflict, { distincoes: changes.distincoes.map(d => ({ ...d, trecho: "Quanto" })) }));
  m.unidades[0].conteudo = structuredClone(m.unidades[1].conteudo);
  assert.throws(() => distinguishPractices(m, plan, conflict, changes));
});

test("O redator pode recuperar uma unidade distante sem truncar os recursos", () => {
  const m = makeBatch();
  m.unidades.push(practice(3, 3));
  const c = request(m);
  fitDraft(c, { readUnit: 1 }, { position: 3 }, ctx => ctx.loteEmEdicao.unidades.length < 3);
  assert.deepEqual(c.loteEmEdicao.unidades, [m.unidades[0], m.unidades[2]]);
  assert.equal(c.loteEmEdicao.indiceDeUnidades.length, 3);
});

test("A citação única de um recurso do capítulo resolve apenas sua própria numeração", () => {
  const part = { capitulo: 7, recurso: resource("Um único canal") };
  const item = { posicao: 7, trecho: "único canal", motivo: "Rever a quantidade" };
  assert.deepEqual(locateFinding([part], item), { ...item, posicao: 0 });
  assert.throws(() => locateFinding([part], { ...item, posicao: 8 }));
  assert.throws(() => locateFinding([part, { ...part, capitulo: 8 }], item));
  assert.throws(() => locateFinding([{ ...part, fontes: ["A frase da fonte"] }], { ...item, trecho: "frase da fonte" }));
});

test("Uma colisão recupera só o par inteiro e a posição absoluta sem aprovar o restante", async () => {
  const m = makeBatch();
  m.unidades.unshift({ posicao: 1, conteudo: { title: "Dados", content: [resource("x".repeat(210000))] } });
  m.unidades.forEach((u, i) => { u.posicao = i + 1; });
  for (const { conteudo } of m.unidades.slice(1)) {
    conteudo.content[0].id = "tabela";
    conteudo.response.id = "resposta";
    conteudo.feedback[0].id = "retorno";
    conteudo.response.data.selectionMode = "single";
    conteudo.response.data.selectionCriterion = "correct";
  }
  const c = request(m);
  c.conflitoDePratica = practiceConflict(m.unidades, plan);
  const job = { revision: 1 };
  let calls = 0;
  const read = async r => {
    calls++;
    if (r.proximoPasso.operacao === "conferir_marcacao") {
      assert.equal(r.marcacao, "12");
      return { corresponde: true, trecho: "12", motivo: "A conta do leitor forneceu doze." };
    }
    if (r.proximoPasso.operacao === "conferir_tarefa") {
      assert.equal(r.antes.response.answerIds, undefined);
      assert.equal(r.antes.feedback, undefined);
      assert.equal(r.requisitos.length, 1);
      return { verificacoes: [{ requisito: r.requisitos[0].posicao, exigeProducao: null, pedeProducao: null, outraAcaoAusente: null }] };
    }
    if (r.proximoPasso.operacao === "conferir_fundamento") {
      assert.equal(r.dados.antes.response.alternativas, undefined);
      assert.equal(r.resposta, "12");
      return { parecer: "responde", motivo: "A quantidade é pertinente." };
    }
    assert.equal(r.dados.antes.response.answerIds, undefined);
    return r.dados.antes.response.alternativas ? { estado: "resolvido", conferencia: { coerente: true, motivo: "Nota compatível" }, fundamento: "Contagem", testes: evaluate(r, "12"), escolhas: [String(r.dados.antes.response.alternativas.indexOf("12") + 1)] }
      : { estado: "determinado", fundamento: "Retirada" };
  };
  await readPractices(c, job, m, read, async () => {});
  assert.equal(calls, 6, JSON.stringify(c.resolucoes));
  await readPractices(c, JSON.parse(JSON.stringify(job)), m, assert.fail, assert.fail);
  assert.throws(() => checkResolution(c, { acao: "distinguir" }), /posição 2/);
  await compareFocus(c, job, async request => {
    assert.ok(fits(request));
    assert.deepEqual(request.loteEmEdicao.unidades, m.unidades.slice(1));
    return { acao: "completar", posicao: 2 };
  }, fits, assert.fail);
  m.unidades[1].conteudo.response.data.answerIds = ["b"];
  await readPractices(c, job, m, read, async () => {});
  assert.equal(calls, 10);
  assert.throws(() => checkResolution(c, { acao: "gravar" }), /posição 3/);
});

test("A leitura cega preserva o resultado ao mover uma marca e reabre quando seus dados mudam", async t => {
  const batch = makeBatch();
  const entry = batch.unidades[0];
  batch.unidades = [entry];
  const { conteudo } = entry;
  conteudo.content[0].id = "tabela";
  conteudo.content.push({ ...structuredClone(conteudo.content[0]), id: "segunda-tabela" });
  conteudo.response.id = "resposta";
  conteudo.feedback[0].id = "retorno";
  Object.assign(conteudo.response.data, { selectionMode: "single", selectionCriterion: "correct" });
  entry.fontes = [{ fonte: 1, ancoras: ["§ 4"], ocorrencias: [{ lugar: "conteudo", recurso: 1, trecho: "Valor" }] }];
  const state = {
    batch,
    job: { revision: 1, pair: { providerId: "test", model: "first" } },
    library: [{ numero: 1, trechos: [{ local: "§ 4", trecho: "Foram retiradas cinco peças." }] }]
  };
  const read = async ({ batch, job, library, conflict }, send, save = async () => {}) => {
    const context = { ...request(batch), biblioteca: library, conflitoDePratica: conflict };
    await readPractices(context, job, batch, send, save);
    return context;
  };
  const solve = async r => {
    switch (r.proximoPasso.operacao) {
      case "examinar_dados": return { estado: "determinado", fundamento: "Retirada" };
      case "conferir_fundamento": return { parecer: "responde", motivo: "A quantidade é pertinente." };
      case "conferir_marcacao": return { corresponde: true, trecho: "10", motivo: "A conta forneceu dez." };
      case "resolver_atividade": return { estado: "resolvido", conferencia: { coerente: true, motivo: "Nota compatível" }, fundamento: "Contagem",
        testes: evaluate(r, "10"), escolhas: [String(r.dados.antes.response.alternativas.indexOf("10") + 1)] };
      default: assert.fail(r.proximoPasso.operacao);
    }
  };
  const initial = await read(state, solve);
  assert.equal(initial.resolucoes.atividades[0].solucaoIndependente.coincide, true);
  for (const [label, change] of Object.entries({
    posição: s => { s.batch.unidades[0].posicao = 2; },
    texto: s => { s.batch.unidades[0].conteudo.content[0].data.note = "Outra nota"; },
    pergunta: s => { s.batch.unidades[0].conteudo.response.data.question += " Estime."; },
    alternativa: s => { s.batch.unidades[0].conteudo.response.data.options[1].text = "13"; },
    gabarito: s => { s.batch.unidades[0].conteudo.response.data.answerIds = ["b"]; },
    critério: s => { s.batch.unidades[0].conteudo.response.data.selectionCriterion = "best"; },
    fonte: s => { s.batch.unidades[0].fontes[0].fonte = 2; s.library[0].numero = 2; },
    âncora: s => { s.batch.unidades[0].fontes[0].ancoras = ["§ 5"]; s.library[0].trechos[0].local = "§ 5"; },
    trechoCitado: s => { s.library[0].trechos[0].trecho = "Foram retiradas quatro peças."; },
    modelo: s => { s.job.pair.model = "second"; },
    revisão: s => { s.job.revision++; },
    conflito: s => { s.conflict = { tarefas: [{ posicao: 1, exclusivos: [] }] }; }
  })) {
    await t.test("reabre com mudança de " + label, async () => {
      const reopened = JSON.parse(JSON.stringify(state));
      change(reopened);
      const operations = [];
      await read(reopened, async r => {
        operations.push(r.proximoPasso.operacao);
        return solve(r);
      });
      assert.ok(operations.includes("resolver_atividade"));
    });
  }
  await t.test("reutiliza ao mudar apenas o local da marca e compara a aula atualizada", async () => {
    const moved = JSON.parse(JSON.stringify(state));
    moved.batch.unidades[0].fontes[0].ocorrencias = [{ lugar: "conteudo", recurso: 2, trecho: "Caso" }];
    const context = await read(moved, assert.fail, assert.fail);
    assert.deepEqual(context.resolucoes, initial.resolucoes);
    let compared = false;
    await compareFocus(context, moved.job, async r => {
      compared = true;
      assert.equal(r.loteEmEdicao.unidades[0].fontes[0].ocorrencias[0].recurso, 2);
      assert.deepEqual(r.resolucoes, initial.resolucoes);
      return { acao: "gravar" };
    }, fits, assert.fail);
    assert.ok(compared);
  });
});

test("Quando uma correção elimina a única oportunidade, o plano volta a pedir a prática", () => {
  const draft = makeBatch();
  draft.unidades[1].aplicacaoPedagogica.praticas = [{ requisito: 3, oportunidade: "Estimar" }];
  const ctx = { proximoPasso: { operacao: "materializar_parte", explicacao: true, foco: { numero: 1, cobertura: [] },
    vinculos: { analise: [], evidencias: [1, 2, 3] } }, indiceConfirmado: { ideias: [], requisitos: plan.requisitos.map(t => t.enunciado) },
    resultados: [], contratos: [], componentes: [], guias: [] };
  const slot = composeContext(ctx, draft, []);
  assert.deepEqual(slot.practice.map(r => r.posicao), [2]);
  assert.equal(slot.review, undefined);
});

test("A relocalização retém o achado válido e recusa posição sem apoio literal", async () => {
  const parts = [{ capitulo: 5, recurso: resource("O início do texto") }, { unidade: practice(7, 1) }];
  const found = [{ posicao: 0, trecho: "início", motivo: "A" }, { posicao: 5, trecho: "A quantidade", motivo: "B" }];
  const checked = await verifyFindings(parts, found, async request => {
    assert.deepEqual(request.pendentes, found.slice(1));
    assert.equal(request.telas[1].posicao, 7);
    return { locais: [{ posicao: 7, trecho: "lote 7", motivo: "ignorar" }] };
  }, fits);
  assert.deepEqual(checked, [found[0], { posicao: 7, trecho: "lote 7", motivo: "B" }]);
  await assert.rejects(verifyFindings(parts, found, async () => ({ locais: [] }), fits));
  await assert.rejects(verifyFindings(parts, found, async () => ({ locais: [{ posicao: 0, trecho: "lote 7" }] }), fits));
});

test("Coincidência com o gabarito não dispensa o apoio do caso", () => {
  const c = request(makeBatch());
  c.resolucoes = { atividades: [{ posicao: 2, solucaoIndependente: { coincide: true }, apoio: { parecer: "fora_do_enunciado" } }] };
  assert.throws(() => checkResolution(c, { acao: "distinguir" }), /posição 2/);
  assert.throws(() => checkResolution(c, { acao: "gravar", contestacoes: [
    { posicao: 2, trecho: "lote 1", motivo: "Outro caso" }] }));
  checkResolution(c, { acao: "completar", posicao: 2 });
});

test("A matriz só aponta um caso dispensável com segmentos literais distintos e alinhados", async () => {
  const { optionalDecisions } = await import("../../src/assist/courseAuthoringSolution.js");
  const labels = ["Caso 1", "Caso 2"];
  const rows = [["vermelho", "verde"], ["amarelo", "verde"], ["amarelo", "amarelo"]];
  const options = rows.map(row => "Caso 1 " + row[0] + " e Caso 2 " + row[1]);
  assert.deepEqual(optionalDecisions(options, 0, labels, rows), ["Caso 2"]);
  assert.equal(optionalDecisions(options, 0, labels.toReversed(), rows), undefined);
  assert.equal(optionalDecisions(options, 0, labels, rows.toReversed()), undefined);
  assert.equal(optionalDecisions([...options, "Caso 1 vermelho e Caso 2 amarelo"], 0, labels,
    [...rows, ["vermelho", "amarelo"]]), undefined);
});

test("O resolvedor recupera texto exato de uma alternativa única sem adivinhar paráfrase", async () => {
  const { solveChoice } = await import("../../src/assist/courseAuthoringSolution.js");
  const { transportMaterial } = await import("../../src/assist/courseAuthoringSteps.js");
  const unit = transportMaterial(makeBatch()).unidades[0].conteudo;
  unit.response.data.selectionMode = "single";
  unit.response.data.selectionCriterion = "correct";
  unit.response.data.options[0].text = "Dez unidades.";
  const answer = text => solveChoice(unit, [], async r => ({ testes: evaluate(r, text), estado: "resolvido", conferencia: { coerente: true, motivo: "Nota compatível" }, fundamento: "Contagem", escolhas: [text] }));
  assert.equal((await answer("Dez unidades.")).coincide, true);
  await assert.rejects(answer("Dez"), /posições/);
  unit.response.data.options[1].text = "Dez unidades.";
  assert.equal((await answer("Dez unidades.")).estado, "ambiguo");
});

test("O título é uma passagem da Explicação e uma contestação fundamentada reabre os recortes pertinentes", async () => {
  const batch = makeBatch();
  const chapter = batch.explicacoes[0].conteudo;
  chapter.title = "Quantidade inicial";
  chapter.content.push(...Array.from({ length: 6 }, () => resource("a".repeat(39000))));
  const context = request(batch);
  const job = { revision: 3 };
  const reviewed = [], reopened = [];
  const objection = "O título se refere à quantidade anterior à retirada.";
  await compareFocus(context, job, async c => {
    if (!c.recorte) return { acao: "pendencia", texto: objection };
    const first = c.recorte.partes.some(b => b.capitulo === 1);
    if (first) reviewed.push(c.recorte);
    return { achados: first ? [{ posicao: 0, trecho: "retiradas", motivo: "O título afirma que a retirada já ocorreu." }] : [] };
  }, fits, async () => {});
  await compareFocus(context, JSON.parse(JSON.stringify(job)), async c => {
    if (!c.recorte) return { acao: "gravar" };
    assert.equal(c.contestacao, objection);
    reopened.push(c.recorte);
    return { achados: [] };
  }, fits, async () => {});
  assert.ok(reviewed.length);
  assert.deepEqual(reopened, reviewed);
});

test("Biblioteca extensa preserva a passagem citada e o título no julgamento em recortes", async () => {
  const batch = makeBatch();
  const chapter = batch.explicacoes[0].conteudo;
  chapter.title = "Lotes iniciais";
  chapter.content.push(...Array.from({ length: 6 }, () => resource("a".repeat(39000))));
  const view = request(batch);
  view.biblioteca = [{ numero: 1, trechos: [{ local: "§ 3", trecho: "b".repeat(190000) },
    { local: "§ 4", trecho: "Cinco peças saíram." }] }];
  const title = { posicao: 0, trecho: "Lotes iniciais", motivo: "Título a conferir" };
  await compareFocus(view, {}, async c => {
    assert.ok(fits(c));
    assert.equal(c.biblioteca[0].trechos.at(-1).trecho, "Cinco peças saíram.");
    if (c.recorte) {
      if (c.recorte.partes.some(item => item.capitulo)) {
        assert.ok(JSON.stringify(c.recorte).includes(chapter.title));
        return { achados: [title] };
      }
      return { achados: [] };
    }
    assert.deepEqual(c.comparacao.achados, [title]);
    return { acao: "completar" };
  }, fits, async () => {});
  view.biblioteca[0].trechos[1].trecho = "x".repeat(190000);
  await assert.rejects(compareFocus(view, {}, assert.fail, fits, assert.fail), { code: "assistance_input_too_large" });
});

test("O resolvedor diferencia posição numérica e literal idêntico em outra alternativa", async () => {
  const { solveChoice } = await import("../../src/assist/courseAuthoringSolution.js");
  const { transportMaterial } = await import("../../src/assist/courseAuthoringSteps.js");
  const unit = transportMaterial(makeBatch()).unidades[0].conteudo;
  Object.assign(unit.response.data, { selectionMode: "single", selectionCriterion: "correct" });
  unit.response.data.options[0].text = "2";
  const answer = n => solveChoice(unit, [], async r => ({ testes: evaluate(r, n), estado: "resolvido", conferencia: { coerente: true, motivo: "Nota compatível" }, fundamento: "Total", escolhas: [n] }));
  assert.equal((await answer(2)).coincide, false);
  assert.equal((await answer("2")).coincide, true);
});

test("Reconhecer uma razão não demonstra formulação própria nem outra ação exclusiva", async () => {
  const { checkExclusiveTasks } = await import("../../src/assist/courseAuthoringSolution.js");
  const { transportMaterial } = await import("../../src/assist/courseAuthoringSteps.js");
  const unit = transportMaterial(makeBatch()).unidades[0].conteudo;
  unit.response.data.selectionMode = "single";
  unit.response.data.selectionCriterion = "correct";
  const requisitos = [{ posicao: 1, enunciado: "Justifique o pedido e distinga previsão de medição." }];
  const run = (pedeProducao, outraAcaoAusente) => checkExclusiveTasks(unit, requisitos,
    async () => ({ verificacoes: [{ requisito: 1, exigeProducao: "justifique", pedeProducao, outraAcaoAusente }] }));
  const [gap] = await run("Justifique sua previsão", "distinga previsão de medição");
  assert.ok(gap.faltaFormulacao && gap.faltaOutraAcao);
  unit.content.push({ ...resource("Antes de escolher, justifique sua previsão."), id: "frase" });
  const [ok] = await run("Justifique sua previsão", "outra ação inventada pelo leitor");
  assert.equal(ok.faltaFormulacao, false);
  assert.equal(ok.faltaOutraAcao, false);
});

test("Localizar um item do programa não muda o ensino nem converte a posição da ideia em cobertura", async () => {
  const { refineDraft } = await import("../../src/assist/courseAuthoringRepairCatalog.js");
  const entry = { conteudo: { title: "Medidas", role: "theory", content: [resource("O instrumento mede comprimentos.")] },
    aplicacaoPedagogica: { ideiasIntroduzidas: [2], cobertura: [2, 12] } };
  const unit = structuredClone(entry);
  const args = { unidades: [unit] };
  const plan = { cobertura: [{ posicao: 12, enunciado: "Medidas" }, { posicao: 15, enunciado: "Instrumentos" }] };
  await assert.rejects(refineDraft(args, {}, plan, async () => ({ cobertura: [2] })), /posições/);
  await assert.rejects(refineDraft(args, {}, plan, async () => ({ cobertura: [15] })), /perdeu/);
  await refineDraft(args, {}, plan, async input => {
    assert.equal(input.proximoPasso.operacao, "conferir_cobertura");
    assert.deepEqual(input.itens, plan.cobertura);
    return { cobertura: [12, 15] };
  });
  entry.aplicacaoPedagogica.cobertura = [12, 15];
  assert.deepEqual(unit, entry);
  await refineDraft(args, {}, plan, assert.fail);
});

test("O rascunho repara somente a descrição longa antes de enviar o lote para materialização", async () => {
  const { refineDraft } = await import("../../src/assist/courseAuthoringRepairCatalog.js");
  const item = { conteudo: { title: "Distância", content: [resource("Compare as leituras.")] },
    aplicacaoPedagogica: { praticas: [{ requisito: 9, oportunidade: "🧭".repeat(240) },
      { requisito: 7, oportunidade: "M".repeat(241), dimensoesVariadas: ["context"] }] } };
  const copy = structuredClone(item);
  const refine = send => refineDraft({ unidades: [item] }, null, {}, send);
  await assert.rejects(refine(async () => ({ requisito: 9, oportunidade: "Troca indevida" })), /só oportunidade/);
  assert.deepEqual(item, copy);
  const oportunidade = "Compare as duas leituras de distância na volta.";
  await refine(async q => {
    assert.equal(q.oportunidade.length, 241);
    return { oportunidade };
  });
  copy.aplicacaoPedagogica.praticas[1].oportunidade = oportunidade;
  assert.deepEqual(item, copy);
  await refine(assert.fail);
});

test("a segunda leitura da premissa distingue exposição, obra e regra criada para a atividade", async () => {
  const { teachingRepair } = await import("../../src/assist/courseAuthoringComparison.js");
  const proposal = { elemento: "teoria", posicao: 1, motivo: "Corrija o significado da contagem." };
  const source = "A separação é feita pela cor da ficha.";
  const passage = "Ao separar as quatro fichas o total original muda.";
  const exercise = "A ficha amarela vale três pontos em qualquer lote.";
  const context = { biblioteca: [{ trechos: [{ trecho: source }] }] };
  const theory = { role: "theory", content: [resource(passage)] };
  const material = { unidades: [{ posicao: 1, conteudo: theory },
    { posicao: 2, conteudo: { role: "practice", content: [resource(exercise)] } }] };
  const backup = structuredClone(material);
  const check = (answer, omit = false) => teachingRepair(proposal, context, material, async query => {
    assert.deepEqual(query.teoriaEmEdicao, omit ? undefined : theory);
    if (query.proximoPasso.operacao === "verificar_base") {
      assert.equal(query.atividades, undefined);
      return { tipo: "sem_base" };
    }
    assert.equal(query.proximoPasso.operacao, "examinar_premissa");
    assert.deepEqual(query.atividades, material.unidades.slice(1));
    assert.deepEqual(query.fontes, [source]);
    return answer;
  }, query => !omit || !query.teoriaEmEdicao);
  const editorial = { decisao: "ensino", tipo: "editorial", trecho: passage, motivo: "A separação não muda o lote." };
  const grounded = { ...editorial, tipo: "fundamentada", trecho: source };
  assert.equal(await check(editorial), proposal);
  assert.equal(await check(grounded), proposal);
  assert.equal(await check(grounded, true), proposal);
  await assert.rejects(check(editorial, true), /Confira a regra/);
  for (const invalid of [
    { ...editorial, trecho: exercise }, { ...editorial, trecho: source }, { ...editorial, motivo: "" },
    { ...grounded, trecho: exercise }, { ...grounded, trecho: passage }, { decisao: "ensino" }, { decisao: "pendencia" }
  ]) await assert.rejects(check(invalid), /Confira a regra/);
  const reason = "A pontuação não foi estabelecida.";
  assert.deepEqual(await check({ decisao: "pratica", posicao: 2, trecho: exercise, motivo: reason }),
    { elemento: "pratica", posicao: 2, motivo: reason });
  assert.deepEqual(material, backup);
});

test("Uma convenção da atividade não vira regra geral na correção da teoria", async () => {
  const { teachingRepair } = await import("../../src/assist/courseAuthoringComparison.js");
  const proposal = { elemento: "teoria", posicao: 1, motivo: "Ensinar a que setor corresponde o selo." };
  const text = "O selo redondo indica o depósito.";
  const context = { biblioteca: [{ trechos: [{ trecho: "A forma identifica o setor." }] }] };
  const material = { unidades: [{ posicao: 1, conteudo: { role: "theory" } },
    { posicao: 2, conteudo: { role: "practice", content: [resource(text)] } }] };
  const check = (...answers) => teachingRepair(proposal, context, material, async q => {
    if (q.proximoPasso.operacao === "verificar_base") assert.equal(q.atividades, undefined);
    return answers.shift();
  }, () => true);
  const absent = { tipo: "sem_base" };
  const found = { decisao: "pratica", posicao: 2, trecho: text, motivo: "Retirar a regra inventada" };
  assert.deepEqual(await check(absent, found), { elemento: "pratica", posicao: 2, motivo: found.motivo });
  await assert.rejects(check(absent, { ...found, posicao: 1 }), /Confira a regra/);
  await assert.rejects(check(absent, { ...found, trecho: "Outra tela" }), /Confira a regra/);
  const supplied = { tipo: "fundamentada", trecho: text };
  await assert.rejects(check(supplied), /Confira a regra/);
  context.biblioteca[0].trechos.push({ trecho: text });
  assert.equal(await check(supplied), proposal);
  assert.equal(await check({ tipo: "editorial" }), proposal);
  assert.equal(await teachingRepair(proposal, context, material, assert.fail, () => false), proposal);
});

test("a citação incompatível é esclarecida isoladamente e não desloca as demais críticas", async () => {
  const parts = [{ capitulo: 2, recurso: resource("O início do texto") }, { unidade: practice(7, 1) }];
  const found = [{ posicao: 1, trecho: "inicio", motivo: "A" }, { posicao: 5, trecho: "lote", motivo: "B" }];
  const send = async request => {
    if (request.proximoPasso.operacao === "localizar_achados") {
      return { locais: [{ posicao: 0, trecho: "início" }, { posicao: 6, trecho: "lote 7" }] };
    }
    assert.equal(request.achado.motivo, "B");
    assert.equal(request.tentativa.posicao, 6);
    return { posicao: 7, trecho: "lote 7", motivo: "ignorar" };
  };
  assert.deepEqual(await verifyFindings(parts, found, send, fits), [
    { posicao: 0, trecho: "início", motivo: "A" }, { posicao: 7, trecho: "lote 7", motivo: "B" }]);
  await assert.rejects(verifyFindings(parts, found, async r => r.achado
    ? { posicao: 7, trecho: "lote 7", pendencia: "Não sustenta." } : send(r), fits));
});

test("um leitor sem marcação única continua em desacordo até haver correção ou contraprova", async () => {
  const { solveChoice } = await import("../../src/assist/courseAuthoringSolution.js");
  const { transportMaterial } = await import("../../src/assist/courseAuthoringSteps.js");
  const unit = transportMaterial(makeBatch()).unidades[0].conteudo;
  unit.response.data.selectionMode = "single";
  unit.response.data.selectionCriterion = "correct";
  const run = escolhas => solveChoice(unit, [], async () => ({
    estado: "resolvido", conferencia: { coerente: true, motivo: "Nota compatível" }, fundamento: "Duas respostas atendem ao critério.", escolhas }));
  for (const choices of [[], [1, 2]]) {
    const answer = await run(choices);
    assert.equal(answer.estado, "inconclusivo");
    assert.equal(answer.coincide, undefined);
    assert.equal(answer.marcacoes.length, choices.length);
    const context = { resolucoes: { atividades: [{ posicao: 1, solucaoIndependente: answer }] } };
    assert.throws(() => checkResolution(context, { acao: "gravar" },
      { unidades: [{ posicao: 1, conteudo: unit }] }), /resolução independente/);
  }
  await assert.rejects(run([1, 1]), /posições/);
  await assert.rejects(run([99]), /posições/);
  unit.response.data.selectionMode = "multiple";
  assert.equal((await run([1, 2])).estado, "resolvido");
});

test("o leitor do rascunho usa as identidades e versões que a materialização vai receber", async () => {
  const { transportMaterial } = await import("../../src/assist/courseAuthoringSteps.js");
  const { projectAttempt } = await import("../../src/assist/courseAuthoringAttempt.js");
  const { completeHumanContent } = await import("../../supabase/functions/_shared/aralearn-authoring/courseFocalMaterialization.js");
  const batch = makeBatch();
  const entry = batch.unidades[0].conteudo;
  delete entry.response.version;
  delete entry.feedback[0].version;
  entry.content[0].package = "table";
  entry.feedback[0].id = "content-1";
  const original = structuredClone(batch);
  for (const name of ["aralearn.response.choice", "choice", "choice@1.0.0"]) {
    entry.response.package = name;
    const projected = transportMaterial(batch).unidades[0].conteudo;
    const expected = completeHumanContent({ ...entry, response: { ...entry.response, package: "choice" } });
    assert.deepEqual(projected.response, expected.response);
    assert.deepEqual(projected.content, expected.content);
    assert.deepEqual(projected.feedback, expected.feedback);
    const { antes } = projectAttempt(projected);
    assert.equal(antes.response.pergunta, "Quanto resta no lote 1?");
    assert.doesNotMatch(JSON.stringify(antes), /answerIds|Restam dez/u);
  }
  entry.response.package = "aralearn.response.choice";
  assert.deepEqual(batch, original);
  entry.response.version = "99.0.0";
  assert.throws(() => transportMaterial(batch), { code: "invalid_turn" });
  entry.response.package = "aralearn.response.choice@1.0.0";
  assert.throws(() => transportMaterial(batch), { code: "invalid_turn" });
});

test("uma posição para corrigir a prática não designa a teoria da mesma oportunidade", async () => {
  const { teachingRepair } = await import("../../src/assist/courseAuthoringComparison.js");
  const theory = { posicao: 1, conteudo: { role: "theory" },
    aplicacaoPedagogica: { ideiasIntroduzidas: [1, 2] } };
  const material = { unidades: [theory, practice(2, 1)] };
  const request = { elemento: "pratica", motivo: "Aplicar a distinção em dados novos." };
  const ask = q => teachingRepair(q, {}, material, assert.fail, assert.fail);
  await assert.rejects(ask({ ...request, posicao: 1 }), /posição 1.*teoria.*2/u);
  await assert.rejects(ask({ ...request, posicao: 2, elemento: "teoria" }), /posição 2.*prática.*1/u);
  for (const q of [request, { ...request, antesDe: 2 }, { ...request, posicao: 2 },
    { ...request, elemento: "teoria", posicao: 1 }, { ...request, elemento: "capitulo", posicao: 1 }]) {
    assert.equal(await ask(q), q);
  }
  assert.deepEqual(theory.aplicacaoPedagogica.ideiasIntroduzidas, [1, 2]);
});

test("a revisão distingue substituir de exceder o número de perguntas acordado", async () => {
  const { teachingRepair } = await import("../../src/assist/courseAuthoringComparison.js");
  const context = { pedido: "Duas perguntas bastam.", mandato: "Duas práticas e um exemplo." };
  const material = makeBatch();
  const extension = { elemento: "pratica", motivo: "Incluir outro caso." };
  const ask = (change, reply, scope = context, draft = material) => teachingRepair(change, scope, draft, async q => {
    assert.equal(q.proximoPasso.operacao, "conferir_extensao");
    assert.deepEqual(q.praticas.map(u => u.posicao), [1, 2]);
    assert.doesNotMatch(JSON.stringify(q), /answerIds|feedback|Restam dez/u);
    return reply;
  }, fits);
  for (const trecho of [context.pedido, context.mandato]) {
    for (const change of [extension, { ...extension, antesDe: 2 }]) {
      await assert.rejects(ask(change, { excede: true, trecho }), /1, 2.*posicao/u);
    }
  }
  for (const bad of [null, {}, { excede: "false" }, { excede: true, trecho: "Duas aulas" }, { excede: true, trecho: "" }]) {
    await assert.rejects(ask(extension, bad), { code: "invalid_turn" });
  }
  assert.equal(await ask(extension, { excede: false }, { pedido: "Uma lição com uma escolha por situação." }), extension);
  const swap = { ...extension, posicao: 1 };
  assert.equal(await teachingRepair(swap, context, material, assert.fail, fits), swap);
  assert.equal(await teachingRepair(extension, context, { unidades: [] }, assert.fail, fits), extension);
});

test("uma marca bibliográfica que distingue opções exige relocalização sem retirar o vínculo", async () => {
  const { prepareFocus, sourceChoices, replaceOccurrences } = await import("../../src/assist/courseAuthoringSteps.js");
  const ready = async () => ({ revision: 1, context: { preflight: { state: "ready", referencia: "ok" } } });
  const prepare = batch => prepareFocus(ready, { revision: 1 }, batch);
  const batch = makeBatch(), entry = batch.unidades[1];
  Object.assign(entry.conteudo.response.data, { selectionMode: "single", selectionCriterion: "correct" });
  const link = { fonte: 2, ancoras: ["p. 4"], ocorrencias: [] };
  const mark = trecho => ({ lugar: "resposta", recurso: 1, trecho });
  entry.fontes = [link];
  for (const option of ["10", "12"]) {
    link.ocorrencias = [mark(option)];
    const before = structuredClone(batch);
    let faults;
    await assert.rejects(prepare(batch), error => {
      faults = error.details.preflight.blockers;
      return faults[0].unit === 2 && faults[0].code === "choice_citation_cue";
    });
    const { localCitationFaults } = await import("../../src/assist/courseAuthoringSteps.js");
    assert.deepEqual(await localCitationFaults(batch), faults);
    const repair = await sourceChoices(batch, faults);
    assert.equal(repair.choices.some(c => ["10", "12"].includes(c.trecho)), false);
    const note = repair.choices.find(c => c.trecho === "Restam dez.");
    const fixed = replaceOccurrences(batch, repair, [[note.numero]]);
    assert.deepEqual(batch, before);
    assert.deepEqual(fixed.unidades[1].conteudo, entry.conteudo);
    assert.deepEqual(fixed.unidades[1].fontes, [{ ...link, ocorrencias: [mark(note.trecho)] }]);
    assert.deepEqual(await localCitationFaults(fixed), []);
    assert.equal((await prepare(fixed)).preparationReference, "ok");
  }
  for (const refs of [["10", "12"], ["Quanto resta"], ["Restam dez."]]) {
    link.ocorrencias = refs.map(mark);
    assert.equal((await prepare(batch)).preparationReference, "ok");
  }
});

test("o plano exige o recurso na rota certa, até a primeira prática, antes da gravação", async () => {
  const { representationRepair, requireRepresentations, transportMaterial } =
    await import("../../src/assist/courseAuthoringSteps.js");
  const table = "aralearn.resource.table@1.0.0";
  const paragraph = "aralearn.resource.paragraph@1.0.0";
  const spec = { posicao: 9, enunciado: "Comparar", representacoes: { explicacao: [paragraph], unidades: [table] } };
  const plan = { requisitos: [spec] };
  const batch = makeBatch();
  const target = batch.unidades[0];
  target.aplicacaoPedagogica.praticas[0].requisito = "Comparar";
  const [grid] = target.conteudo.content;
  target.conteudo.content = [resource("Consulte a tabela.")];
  target.conteudo.feedback = [grid];
  const check = () => representationRepair(transportMaterial(batch), plan);
  const pending = check();
  assert.equal(pending.elemento, "pratica");
  assert.equal(pending.posicao, 1);
  assert.deepEqual(pending.recursosPendentes, [{ requisito: 9, recursos: [table] }]);
  const before = structuredClone(batch);
  assert.throws(() => requireRepresentations(batch, pending), /aralearn.resource.table/u);
  assert.deepEqual(batch, before);
  target.conteudo.content.push({ ...grid, package: "table", version: undefined });
  assert.doesNotThrow(() => requireRepresentations(batch, pending));
  assert.equal(check(), undefined);
  target.aplicacaoPedagogica.praticas[0].requisito = 9;
  spec.representacoes.explicacao.push(table);
  const chapter = check();
  assert.equal(chapter.elemento, "capitulo");
  assert.throws(() => requireRepresentations(batch, chapter), /aralearn.resource.table/u);
  batch.explicacoes[0].conteudo.content.push(grid);
  assert.doesNotThrow(() => requireRepresentations(batch, chapter));
  assert.equal(check(), undefined);
  target.conteudo.content.pop();
  batch.unidades.unshift({ posicao: 1, conteudo: { role: "theory", content: [grid] } });
  batch.unidades.forEach((u, i) => { u.posicao = i + 1; });
  assert.equal(check(), undefined);
  spec.representacoes.unidades = ["aralearn.resource.table@2.0.0"];
  assert.equal(check().posicao, 2);
});

test("uma única pergunta acordada limita o desdobramento em requisitos antes da primeira gravação", async () => {
  const { checkQuestionScope } = await import("../../src/assist/courseAuthoringComparison.js");
  const context = { pedido: "Uma pergunta simples basta.", mandato: "Aplicar a regra do dia." };
  const choice = { itens: [{ enunciado: "Explicar" }, { enunciado: "Decidir" }] };
  const ask = answer => checkQuestionScope(choice, context, async q => {
    assert.equal(q.pedido, context.pedido);
    assert.equal(q.mandato, context.mandato);
    assert.equal(q.itens, undefined);
    return answer;
  });
  await assert.rejects(ask({ total: 1, trecho: context.pedido }), /um único requisito/u);
  await assert.rejects(ask({ total: 1, trecho: "uma pergunta" }), /literal/u);
  await ask({ total: null });
  context.pedido = "Duas perguntas, uma por situação.";
  await ask({ total: 2, trecho: context.pedido });
  await checkQuestionScope({ itens: [choice.itens[0]] }, context, assert.fail);
  await checkQuestionScope({ acao: "guia" }, context, assert.fail);
});

test("a prática recebe as representações ainda não usadas e a substituição não alterna duas omissões", async () => {
  const { representationRepair, requireRepresentations, describeRepresentations, transportMaterial } =
    await import("../../src/assist/courseAuthoringSteps.js");
  const table = "aralearn.resource.table@1.0.0";
  const text = "aralearn.resource.paragraph@1.0.0";
  const spec = { posicao: 1, enunciado: "Ler um registro", representacoes: { unidades: [table, text] } };
  const plan = { requisitos: [spec] };
  const draft = makeBatch();
  const context = { tarefa: "Escrever." };
  describeRepresentations(context, { practice: [spec], position: 1 }, draft);
  assert.deepEqual(context.recursosPendentes, [{ requisito: 1, recursos: [table, text] }]);
  const repair = representationRepair(transportMaterial(draft), plan);
  const entry = draft.unidades[0].conteudo;
  const [grid] = entry.content;
  entry.content = [resource("Observe o registro.")];
  assert.throws(() => requireRepresentations(draft, repair), /table/u);
  entry.content.push(grid);
  requireRepresentations(draft, repair);
  const other = { tarefa: "Escrever." };
  describeRepresentations(other, { practice: [spec], position: 2 }, draft);
  assert.equal(other.recursosPendentes, undefined);
  assert.equal(representationRepair(transportMaterial(draft), plan), undefined);
});

test("a mesma extensão recusada não volta à votação depois de reabrir a sessão", async () => {
  const { teachingRepair } = await import("../../src/assist/courseAuthoringComparison.js");
  const job = { pair: "modelo 1", revision: 4 };
  const material = makeBatch();
  const context = { pedido: "Bastam duas perguntas.", proximoPasso: { foco: { titulo: "A corrente" } } };
  const more = { elemento: "pratica", motivo: "Incluir outro caso." };
  const allow = async () => ({ excede: false });
  const deny = async () => ({ excede: true, trecho: context.pedido });
  const use = (state, send, scope = context, draft = material) =>
    teachingRepair(more, scope, draft, send, fits, state);
  await assert.rejects(use(job, deny), /excede o combinado/);
  const restored = JSON.parse(JSON.stringify(job));
  await assert.rejects(use(restored, assert.fail), /Bastam duas perguntas/);
  for (const change of [{ pair: "modelo 2" }, { revision: 5 }]) {
    assert.equal(await use({ ...restored, ...change }, allow), more);
  }
  for (const change of [{ pedido: "Decida quantas forem úteis." }, { mandato: "Mais um caso" },
    { proximoPasso: { foco: { titulo: "A tensão" } } }]) {
    assert.equal(await use({ ...restored }, allow, { ...context, ...change }), more);
  }
  const shorter = structuredClone(material);
  shorter.unidades.pop();
  assert.equal(await use({ ...restored }, allow, context, shorter), more);
  const unrelated = {};
  await assert.rejects(use(unrelated, async () => ({ excede: true, trecho: "Não citado" })), /Confira no pedido/);
  assert.equal(await use(unrelated, allow), more);
  await assert.rejects(use(unrelated, deny), /excede o combinado/);
});

test("a mesma tentativa com outro título ou comentário não comprova outra operação", async () => {
  const { refineDraft } = await import("../../src/assist/courseAuthoringRepairCatalog.js");
  const first = practice(1, 1);
  Object.assign(first.conteudo.response.data, { selectionMode: "single", selectionCriterion: "correct" });
  const next = structuredClone(first);
  next.posicao = 2;
  next.aplicacaoPedagogica.praticas[0].requisito = 2;
  next.conteudo.response.data.options.reverse();
  next.conteudo.feedback[0].data.text = "Explique o resultado.";
  const run = () => refineDraft({ unidades: [next] }, { unidades: [first] }, plan, assert.fail);
  await assert.rejects(run(), /mesma tentativa/u);
  next.conteudo.title = "Outro atendimento";
  next.conteudo.response.data.options[0].feedback = "Outro motivo.";
  await assert.rejects(run(), /mesma tentativa/u);
  next.conteudo.content[0].data.rows[0][1] = "17";
  await run();
  next.conteudo.content[0].data.rows[0][1] = "15";
  next.conteudo.response.data.question = "Qual valor muda se a retirada for cancelada?";
  await run();
  next.posicao = 1;
  next.conteudo.response.data.question = first.conteudo.response.data.question;
  await run();
});

test("uma variação de prática desconhecida volta só ao vínculo, preservando decisões válidas", async () => {
  const { repairBindings } = await import("../../src/assist/courseAuthoringRepairCatalog.js");
  const practice = { requisito: 3, oportunidade: "Escolher o trajeto", dimensoesVariadas: ["case_or_data", "validar"] };
  const entry = { posicao: 1, conteudo: { title: "Mapa", content: [resource("Dois acessos ao pátio.")] },
    aplicacaoPedagogica: { praticas: [practice] } };
  const material = { unidades: [entry] };
  const faults = [{ code: "invalid_human_materialization", unit: 1 }];
  const adjust = adicionais => repairBindings(material, {}, faults, async input => {
    assert.deepEqual(input.preservadas, ["case_or_data"]);
    assert(!JSON.stringify(input).includes("validar"));
    assert.deepEqual(input.opcoes[0], { numero: 1, nome: "context" });
    return { adicionais, motivo: "O mapa mostra um pátio em vez de uma rua." };
  });
  for (const invalid of [["validar"], [1, 1], [7], ["1"]]) {
    await assert.rejects(adjust(invalid), { code: "invalid_turn" });
  }
  const changed = await adjust([1]);
  assert.deepEqual(practice.dimensoesVariadas, ["case_or_data", "validar"]);
  assert.deepEqual(changed.material.unidades[0].conteudo, entry.conteudo);
  assert.deepEqual(changed.material.unidades[0].aplicacaoPedagogica.praticas[0].dimensoesVariadas, ["case_or_data", "context"]);
  assert.equal(await repairBindings(changed.material, {}, faults, assert.fail), undefined);
});

test("uma ideia anterior exige prova na tela da unidade, nunca no comentário ou no próprio plano", async () => {
  const { repairBindings } = await import("../../src/assist/courseAuthoringRepairCatalog.js");
  const entry = { posicao: 1, conteudo: { title: "Mapa", content: [resource("Veja a direção da seta.")],
    feedback: [resource("A trilha adota a convenção regional.")] }, aplicacaoPedagogica: { ideiasUtilizadas: [5] } };
  const material = { unidades: [entry] };
  const idea = { posicao: 3, enunciado: "Identificar o sentido da via", ensinadaNoFoco: 1 };
  const plan = { ideias: [idea] };
  const faults = [{ code: "human_materialization_incomplete_analysis_inventory", idea: idea.enunciado }];
  const pick = (trecho, unidade = 1) => repairBindings(material, plan, faults, async () => ({ trecho, unidade }));
  await assert.rejects(pick("A trilha adota a convenção regional."), { code: "invalid_turn" });
  await assert.rejects(pick(idea.enunciado), { code: "invalid_turn" });
  await assert.rejects(pick("Veja a direção da seta.", 4), { code: "invalid_turn" });
  const result = await pick("Veja a direção da seta.");
  assert.deepEqual(result.material.unidades[0].aplicacaoPedagogica.ideiasUtilizadas, [5, 3]);
  assert.deepEqual(entry.aplicacaoPedagogica.ideiasUtilizadas, [5]);
  assert.equal(await repairBindings(result.material, plan, faults, assert.fail), undefined);
  delete idea.ensinadaNoFoco;
  assert.equal(await repairBindings(material, plan, faults, assert.fail), undefined);
});

test("O acerto da resposta não resolve um conflito entre a legenda e o recurso", async () => {
  const { solveChoice } = await import("../../src/assist/courseAuthoringSolution.js");
  const { transportMaterial } = await import("../../src/assist/courseAuthoringSteps.js");
  const unit = transportMaterial(makeBatch()).unidades[0].conteudo;
  const data = unit.content[0].data;
  data.legend = "O valor inicial do lote 1 é 17.";
  const motivo = "A legenda indica 17, a linha mostra 15.";
  const query = conferencia => solveChoice(unit, [], async request => {
    assert.match(request.tarefa, /conferencia/);
    assert.doesNotMatch(JSON.stringify(request), /answerIds|Restam dez/);
    return { estado: "resolvido", testes: evaluate(request, "10"), escolhas: ["10"], fundamento: "15 menos 5", conferencia };
  });
  const conflict = await query({ coerente: false, motivo });
  assert.equal(conflict.estado, "ambiguo");
  assert.notEqual(conflict.coincide, true);
  assert.match(conflict.fundamento, /17.*15/);
  for (const omitted of [null, { coerente: "false", motivo }, { coerente: true, motivo: "" }]) {
    await assert.rejects(query(omitted), /legenda/);
  }
  data.legend = "O valor inicial do lote 1 é 15.";
  assert.equal((await query({ coerente: true, motivo: "A legenda e a linha indicam 15." })).coincide, true);
  delete data.legend;
  delete data.note;
  assert.equal((await solveChoice(unit, [], async request => {
    assert.doesNotMatch(request.tarefa, /conferencia/);
    return { estado: "resolvido", testes: evaluate(request, "10"), escolhas: ["10"], fundamento: "15 menos 5" };
  })).coincide, true);
});

test("A retomada do capítulo não é um vínculo da unidade quando o repertório é diferente", async () => {
  const { repairBindings } = await import("../../src/assist/courseAuthoringRepairCatalog.js");
  const p = { ideias: [{ posicao: 7, enunciado: "Subtrair" }, { posicao: 2, enunciado: "Contar" }],
    retomadas: [{ posicao: 1, enunciado: "Estoque" }] };
  const batch = makeBatch();
  const orig = batch.unidades[0].aplicacaoPedagogica;
  orig.ideiasUtilizadas = ["Estoque", 2];
  const run = value => repairBindings(batch, p, [], async request => {
    assert.deepEqual(request.opcoes, [p.ideias[0]]);
    assert.deepEqual(request.preservadas, [2]);
    return { ideias: value, motivo: "Subtrai a retirada do estoque contado." };
  });
  for (const attempt of [[1], [2], ["7"], [7, 7]]) await assert.rejects(run(attempt), /usos adicionais/);
  const { material } = await run([7]);
  assert.deepEqual(material.unidades[0].aplicacaoPedagogica.ideiasUtilizadas, [2, 7]);
  assert.deepEqual(orig.ideiasUtilizadas, ["Estoque", 2]);
  assert.equal(await repairBindings(material, p, [], assert.fail), undefined);
  material.unidades[0].aplicacaoPedagogica.ideiasUtilizadas = orig.ideiasUtilizadas;
  assert.deepEqual(material, batch);
  p.ideias.push({ posicao: 1, enunciado: "Estoque", ensinadaNoFoco: 1 });
  assert.equal(await repairBindings(batch, p, [], assert.fail), undefined);
});
