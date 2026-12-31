import test from "node:test";
import assert from "node:assert/strict";
import { designBatch, designRequest, checkReusedDesign, settleDesign, confirmedIdeas, confirmedRequirements, validateDesignRepresentations } from "../../src/assist/courseAuthoringPath.js";
import { decodeEvidenceDescription, encodeEvidenceDescription } from "../../src/domain/courseDesignParameters.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../../src/resources/catalog/resourceCatalog.js";

const evidenceStep = { operacao: "manter_requisito_evidencia", foco: { titulo: "Foco sintético" } };
const ideaStep = { operacao: "manter_unidade_analise", foco: { titulo: "Foco sintético" } };
const content = RESOURCE_PACKAGE_REGISTRY.listCatalog({ slot: "content" })
  .filter(item => item.authoringEligibility === "current");
const ref = id => {
  const item = content.find(entry => entry.id === id);
  assert.ok(item, "o catálogo real precisa oferecer " + id);
  return item.id + "@" + item.version;
};
const paragraph = ref("aralearn.resource.paragraph");
const table = ref("aralearn.resource.table");
const contentOnly = ref("aralearn.resource.calculator");
const response = RESOURCE_PACKAGE_REGISTRY.listCatalog({ slot: "response" })[0];
const responseRef = response.id + "@" + response.version;
const invented = "Instrumento do cartão e fila correspondente";

test("ao reutilizar, o modelo pode reunir tarefas equivalentes e não pode ampliar o vínculo", async () => {
  const index = { ideias: ["Distância"], requisitos: ["Medir", "Medir", "Outra tarefa"],
    representacoes: [{ unidades: ["A"] }, { unidades: ["A", "B"] }] };
  const context = { indiceConfirmado: index, proximoPasso: ideaStep };
  designRequest(context, ideaStep);
  const selected = { acao: "vincular", analise: [1], evidencias: [1, 2] };
  const resolve = evidencias => checkReusedDesign(selected, context, async ({ tarefas }) => {
    assert.deepEqual(tarefas.map(item => item.posicao), [1, 2]);
    assert.deepEqual(tarefas[1].representacoes, index.representacoes[1]);
    return { analise: [1], evidencias };
  });
  assert.deepEqual(await resolve([2]), { ...selected, evidencias: [2] });
  assert.deepEqual(await resolve([1, 2]), selected);
  for (const refs of [[], [3], [1, 1]]) await assert.rejects(resolve(refs), { code: "invalid_turn" });
  const single = { ...selected, evidencias: [1] };
  assert.equal(await checkReusedDesign(single, context, assert.fail), single);
});

test("uma gravação retomada distingue homônimos pelo que já existia antes do envio", () => {
  const row = { id: "anterior", statement: "Estimar uma distância" };
  const item = { enunciado: row.statement, descricao: "Estimar uma distância usando um mapa." };
  const job = {};
  designBatch(job, ideaStep, { acao: "criar", itens: [item] }, { instructionalAnalysisUnits: [row] });
  settleDesign(job, ideaStep.operacao);
  const resumed = JSON.parse(JSON.stringify(job));
  const plan = { instructionalAnalysisUnits: [{ ...row, id: "nova" }, row] };
  const index = { ideias: [row.statement, row.statement] };
  const positions = selected => confirmedIdeas(resumed, ideaStep.foco.titulo, index, selected, plan);
  assert.deepEqual(positions([1]), [1]);
  assert.throws(() => positions([2]), /posições 1/u);
  assert.throws(() => positions([row.statement]), /posições 1/u);
  plan.instructionalAnalysisUnits[1] = { ...row, id: "desconhecida" };
  assert.throws(() => positions([1]), /enunciado salvo/u);
});

test("o desenho disponível de outra sessão pode ser vinculado sem recriar o repertório", async () => {
  const { focusDecision } = await import("../../src/assist/courseAuthoringSteps.js");
  const index = { ideias: ["Base", "Outro uso"], introducoes: [{ ideia: 1 }], requisitos: ["Praticar outro uso"] };
  const context = { indiceConfirmado: index };
  designRequest(context, ideaStep);
  assert.deepEqual(context.indiceConfirmado.ideias[1], { posicao: 2, enunciado: "Outro uso" });
  assert.equal(index.ideias[1], "Outro uso");
  const reuse = { acao: "vincular", analise: [2], evidencias: [1] };
  assert.deepEqual(focusDecision(designBatch({}, ideaStep, reuse), ideaStep), {
    acao: "operar", operacao: "vincular_repertorio_instrucional",
    argumentos: { microssequencia: ideaStep.foco.titulo, analise: [2], evidencias: [1] }
  });
  const queued = { sequence: { name: ideaStep.operacao, focus: ideaStep.foco.titulo, items: [{ enunciado: "Em curso" }] } };
  assert.throws(() => designBatch(queued, ideaStep, reuse), { code: "invalid_turn" });
});

test("uma autorização longa distribui o desenho pelos focos sem atribuir tudo ao primeiro", () => {
  const permitted = [ideaStep.foco.titulo, "Etapa posterior", "Outra lição"];
  for (const step of [ideaStep, evidenceStep]) {
    const context = { componentes: [], alvosConfirmados: permitted, alcanceAceito: { tipo: "curso" } };
    designRequest(context, step);
    assert.deepEqual(context.alvosConfirmados, [step.foco.titulo]);
    assert.deepEqual(context.outrosFocosDoPedido, permitted.slice(1));
    assert.equal(context.alcanceAceito, undefined);
    assert.equal(permitted.length, 3);
  }
});

function item(enunciado, representacoes = { explicacao: [paragraph], unidades: [] }) {
  return { enunciado, descricao: "Descrever a evidência observável com dados sintéticos.", representacoes };
}

function guidance(error) {
  assert.equal(error.code, "invalid_turn");
  assert.match(error.message, /Corrija somente representacoes/u);
  assert.match(error.message, /enunciado e descrição/u);
  assert.match(error.message, /não invente nomes nem substituições fora do catálogo/u);
  return true;
}

test("designBatch rejeita representação inventada em qualquer item antes de gravar a fila", () => {
  const job = {};
  const answer = { itens: [item("Primeiro requisito sintético"),
    item("Segundo requisito sintético", { explicacao: [], unidades: [invented] })] };
  assert.throws(() => designBatch(job, evidenceStep, answer), error => {
    assert.match(error.message, /Instrumento do cartão e fila correspondente/u);
    return guidance(error);
  });
  assert.equal(job.sequence, undefined);
  assert.equal(answer.itens[1].representacoes.unidades[0], invented);
});

test("a verificação usa o contrato real e somente referências de conteúdo do catálogo", () => {
  const representacoes = { explicacao: [paragraph], unidades: [table] };
  const encoded = encodeEvidenceDescription("", representacoes);
  assert.deepEqual(decodeEvidenceDescription(encoded).representacoes, representacoes);
  validateDesignRepresentations({ representacoes });
  validateDesignRepresentations({ representacoes: { explicacao: [], unidades: [contentOnly] } });
  assert.equal(encodeEvidenceDescription("Descrição simples.", undefined), "Descrição simples.");
  const job = {};
  assert.throws(() => designBatch(job, evidenceStep,
    { itens: [{ enunciado: "Sem representação", descricao: "Descrição simples." }] }), guidance);
  assert.equal(job.sequence, undefined);
  validateDesignRepresentations({ operacao: "editar", descricao: "Outra descrição." });

  const invalid = [invented, responseRef, "aralearn.resource.paragraph", "aralearn.resource.paragraph@9.9.9"];
  for (const ref of invalid) {
    const fresh = {};
    assert.throws(() => designBatch(fresh, evidenceStep,
      { itens: [item("Requisito com referência inválida", { explicacao: [], unidades: [ref] })] }), guidance);
    assert.equal(fresh.sequence, undefined);
  }
  for (const representacoes of [null, [], { desconhecido: [paragraph] }, { explicacao: paragraph },
    { explicacao: [paragraph, paragraph] }, { explicacao: [41] }]) {
    assert.throws(() => validateDesignRepresentations({ representacoes }), guidance);
  }
  assert.throws(() => encodeEvidenceDescription("", { unidades: [table, table] }));
});

test("designBatch preserva a fila, avança somente após confirmação e mantém consultas disponíveis", () => {
  const job = {};
  const first = item("Primeiro requisito sintético");
  const second = item("Segundo requisito sintético", { explicacao: [table], unidades: [paragraph] });
  const answer = { itens: [first, second] };
  const queuedFirst = structuredClone(first);
  assert.deepEqual(designBatch(job, evidenceStep, answer), first);
  answer.itens[0].enunciado = "Alteração externa";
  assert.equal(job.sequence.items[0].enunciado, "Primeiro requisito sintético");
  const context = { componentes: [{ lugares: ["content"] }, { lugares: ["response"] }] };
  assert.deepEqual(designRequest(context, evidenceStep, job.sequence, false), queuedFirst);
  assert.equal(context.componentes.length, 1);
  assert.equal(designRequest(context, evidenceStep, job.sequence, true), undefined);
  assert.equal(context.tarefa.includes("Preserve a competência e a descrição"), true);

  const query = { acao: "operar", operacao: "consultar_componentes", argumentos: {} };
  assert.equal(designBatch(job, evidenceStep, query), query);
  assert.equal(job.sequence.items[0].enunciado, "Primeiro requisito sintético");
  const before = structuredClone(job.sequence);
  assert.throws(() => designBatch(job, evidenceStep, { itens: [item("Outro lote")] }),
    /Cada novo item precisa de enunciado próprio e descrição/u);
  assert.deepEqual(job.sequence, before);
  settleDesign(job, "operar");
  assert.deepEqual(job.sequence, before);
  settleDesign(job, evidenceStep.operacao);
  assert.deepEqual(job.sequence.items, [second]);
  settleDesign(job, evidenceStep.operacao);
  assert.equal(job.sequence, undefined);
  const resumed = JSON.parse(JSON.stringify(job));
  const focus = evidenceStep.foco.titulo;
  const index = { requisitos: ["Outra lição", queuedFirst.enunciado, second.enunciado] };
  assert.deepEqual(confirmedRequirements(resumed, focus, index), [2, 3]);
  assert.throws(() => confirmedRequirements(resumed, focus, index, [1, 3]), /posições 2/u);
  assert.deepEqual(confirmedRequirements(resumed, focus, index, [2, second.enunciado]), [2, 3]);
  assert.deepEqual(confirmedRequirements(resumed, "Outro foco", index, []), []);
  assert.throws(() => confirmedRequirements(resumed, focus, { requisitos: [second.enunciado] }), /enunciado salvo/u);

  const ideaJob = {};
  const idea = { enunciado: "Uma relação ensinável", descricao: "Uma descrição sintética." };
  assert.deepEqual(designBatch(ideaJob, ideaStep, { itens: [idea] }), idea);
  settleDesign(ideaJob, ideaStep.operacao);
  const restored = structuredClone(ideaJob);
  const repertoire = { ideias: ["Um pré-requisito", idea.enunciado] };
  assert.deepEqual(confirmedIdeas(restored, focus, repertoire), [2]);
  assert.throws(() => confirmedIdeas(restored, focus, repertoire, [1]), /posições 2 em indiceConfirmado.ideias/u);
  assert.deepEqual(confirmedIdeas(restored, focus, repertoire, [1, 2]), [2]);
  assert.deepEqual(confirmedIdeas(restored, "Outra parte", repertoire, []), []);
  assert.throws(() => confirmedIdeas(restored, focus, { ideias: [idea.enunciado, idea.enunciado] }), /enunciado salvo/u);
  assert.throws(() => designBatch({}, ideaStep, { itens: [{ ...idea, representacoes: {} }] }),
    /enunciado próprio e descrição/u);
  assert.throws(() => designBatch({}, evidenceStep, { itens: [first, { ...first }] }),
    /enunciado próprio e descrição/u);
});

test("a edição de um item da fila só altera representacoes e a recusa mantém a fila intacta", () => {
  const job = {};
  const first = item("Primeiro requisito sintético");
  const second = item("Segundo requisito sintético");
  designBatch(job, evidenceStep, { itens: [first, second] });
  const before = structuredClone(job.sequence);
  const bad = { ...first, representacoes: { explicacao: [], unidades: [invented] } };
  assert.throws(() => designBatch(job, evidenceStep, bad), guidance);
  assert.deepEqual(job.sequence, before);
  const changed = { ...first, descricao: "Outra descrição sintética." };
  assert.throws(() => designBatch(job, evidenceStep, changed), guidance);
  assert.deepEqual(job.sequence, before);

  const corrected = { ...first, representacoes: { explicacao: [table], unidades: [paragraph] } };
  assert.equal(designBatch(job, evidenceStep, corrected), corrected);
  assert.deepEqual(job.sequence.items, [corrected, second]);
  const foreign = { acao: "operar", operacao: evidenceStep.operacao,
    argumentos: { operacao: "criar", ...item("Requisito de outro assunto") } };
  assert.throws(() => designBatch(job, evidenceStep, foreign), /item da fila aguardando aplicação/u);
  assert.deepEqual(job.sequence.items, [corrected, second]);

  let commands = 0;
  assert.throws(() => {
    validateDesignRepresentations({ ...corrected, representacoes: { unidades: [responseRef] } }, corrected);
    commands++;
  }, guidance);
  assert.equal(commands, 0);
  assert.deepEqual(job.sequence.items, [corrected, second]);
  const command = { acao: "operar", operacao: evidenceStep.operacao,
    argumentos: { operacao: "criar", ...corrected } };
  assert.equal(designBatch(job, evidenceStep, command), command);
  assert.deepEqual(job.sequence.items, [corrected, second]);
});

test("a correção da modalidade conserva a competência e a exigência das duas rotas", async () => {
  const { refineRepresentations } = await import("../../src/assist/courseAuthoringPath.js");
  const item = { enunciado: "Interpretar o mapa", descricao: "Localizar duas cidades.",
    representacoes: { unidades: ["mapa livre"] } };
  const ref = "aralearn.resource.table@1.0.0";
  const representacoes = { explicacao: [ref], unidades: [ref] };
  const context = { componentes: [{ referencia: ref }], proximoPasso: {}, pedido: "Comparar na tabela" };
  await assert.rejects(refineRepresentations({ itens: [item] }, context,
    async () => ({ representacoes, descricao: "Outra tarefa" })));
  const before = structuredClone(item);
  await refineRepresentations({ itens: [item] }, context, async () => ({ representacoes }));
  assert.deepEqual(item, { ...before, representacoes });
});

test("respeita a divisão explícita sem limitar a extensão em pedidos abertos", async () => {
  const { checkRequestedDivision } = await import("../../src/assist/courseAuthoringScope.js");
  const modules = [{ licoes: [{ microssequencias: [{}, {}] }] }];
  assert.throws(() => checkRequestedDivision("Uma lição com uma microssequência.", modules), /divisão|fixa/);
  checkRequestedDivision("Se convier, uma lição com uma microssequência.", modules);
  checkRequestedDivision("Pelo menos uma microssequência por lição.", modules);
  checkRequestedDivision("Quantas forem necessárias.", modules);
  modules[0].licoes.push({ microssequencias: [{}] });
  assert.throws(() => checkRequestedDivision("Duas lições, cada uma com uma microssequência.", modules), /fixa/);
  modules[0].licoes[1].microssequencias.push({});
  checkRequestedDivision("Duas microssequências por lição.", modules);
});

test("a criação exige ao menos uma representação, até para prosa", () => {
  const empty = item("Ler a instrução", { explicacao: [], unidades: [] });
  assert.throws(() => designBatch({}, evidenceStep, { itens: [empty] }), /inclusive quando é apenas prosa/);
  assert.equal(designBatch({}, evidenceStep, { itens: [item("Ler")] }).enunciado, "Ler");
});

test("a resposta de outra etapa durante a criação das ideias não inicia lote e recebe a forma exigida", () => {
  const job = {};
  for (const answer of [{ modulos: [{ titulo: "Outro passo" }] }, { operar: { itens: [] } }]) {
    assert.throws(() => designBatch(job, ideaStep, answer), /itens.*enunciado,descricao/u);
    assert.equal(job.sequence, undefined);
  }
  const inspect = { acao: "guia" };
  assert.equal(designBatch(job, ideaStep, inspect), inspect);
  const single = { enunciado: "Distinguir duas grandezas", descricao: "A medida de cada uma." };
  assert.equal(designBatch(job, ideaStep, single), single);
});
