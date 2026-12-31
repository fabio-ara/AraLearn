import test from "node:test";
import assert from "node:assert/strict";
import { assembleFocus, chapterReview, checkDraftProgression, composeContext, prepareFocus, singleDraft, summarizeProduction, transportMaterial } from "../../src/assist/courseAuthoringSteps.js";

const envelope = { courseId: "curso-sintetico", runId: "rodada-sintetica", revision: 4 };

const paragraph = (text, id = "content-1") => ({
  id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text }
});
const response = (id = "response-1") => ({
  id, package: "aralearn.response.choice", version: "1.0.0",
  data: { question: "Escolha inventada.", options: [{ id: "a", text: "Opção A" }, { id: "b", text: "Opção B" }] }
});

function contextFor(complemento, { analise = [1, 2, 3] } = {}) {
  return {
    proximoPasso: {
      explicacao: { proposito: "Explicação sintética" },
      vinculos: { analise, evidencias: [1] },
      foco: { cobertura: [{ posicao: 1, enunciado: "Cobertura inventada" }] }
    },
    indiceConfirmado: {
      ideias: ["Ideia inicial", "Ideia do próximo problema", "Ideia pré-requisito"],
      requisitos: ["Requisito inventado"],
      representacoes: [{ explicacao: [], unidades: [] }]
    },
    resultados: [],
    contratos: [],
    guias: [],
    componentes: [],
    tarefa: "",
    ...(complemento ? { complemento } : {})
  };
}

function baseMaterial() {
  return {
    microssequencia: "Foco sintético",
    concluir: false,
    explicacoes: [],
    unidades: [
      {
        posicao: 1,
        microssequencia: "Foco sintético",
        conteudo: { title: "Base", role: "theory", content: [paragraph("Ensino inicial.")], feedback: [], topics: [], response: null },
        aplicacaoPedagogica: {
          ideiasIntroduzidas: [1], ideiasUtilizadas: [],
          explicacoes: [{ ideia: 1, formas: ["plain_definition"] }],
          praticas: [], cobertura: [1]
        },
        fontes: [{ fonte: "Obra inventada", ancoras: ["página 1"] }],
        configuracao: { direcaoEditorial: "Preservar a base" },
        marcaDaUnidade: "base-preservada"
      },
      {
        posicao: 2,
        microssequencia: "Foco sintético",
        conteudo: {
          title: "Prática existente", role: "practice", content: [paragraph("Resolva o caso inventado.", "content-2")],
          response: response("response-2"), feedback: [paragraph("Retorno existente.", "feedback-2")], topics: ["tema-inventado"]
        },
        aplicacaoPedagogica: {
          ideiasIntroduzidas: [], ideiasUtilizadas: [1], explicacoes: [],
          praticas: [{ requisito: 1, oportunidade: "u-2", dimensoesVariadas: ["context"] }], cobertura: [1]
        },
        fontes: [{ fonte: "Obra inventada", ancoras: ["página 2"] }],
        configuracao: { direcaoEditorial: "Preservar a prática" },
        marcaDaUnidade: "pratica-preservada"
      },
      {
        posicao: 3,
        microssequencia: "Foco sintético",
        conteudo: { title: "Próximo problema", role: "theory", content: [paragraph("Ensino posterior.", "content-3")], feedback: [], topics: [], response: null },
        aplicacaoPedagogica: {
          ideiasIntroduzidas: [2], ideiasUtilizadas: [],
          explicacoes: [{ ideia: 2, formas: ["worked_example"] }],
          praticas: [], cobertura: []
        },
        fontes: [],
        configuracao: { direcaoEditorial: "Preservar o próximo problema" },
        marcaDaUnidade: "proximo-preservado"
      }
    ]
  };
}

const theoryChoice = (title, idea, { introduced = true } = {}) => ({
  title,
  role: "theory",
  content: [paragraph("Ensino novo inventado.", "new-content-1")],
  aplicacaoPedagogica: {
    ideiasIntroduzidas: introduced ? [idea] : [],
    ideiasUtilizadas: introduced ? [] : [idea],
    explicacoes: introduced ? [{ ideia: idea, formas: ["plain_definition"] }] : [],
    praticas: [],
    cobertura: []
  },
  fontes: []
});

test("composeContext distingue inserção antes de prática de acréscimo e substituição", () => {
  const material = baseMaterial();
  const context = contextFor({ elemento: "teoria", motivo: "Falta pré-requisito inventado.", antesDe: 2 });
  const slot = composeContext(context, material, []);
  assert.equal(slot.key, "unidades");
  assert.equal(slot.position, 2);
  assert.equal(slot.antesDe, 2);
  assert.deepEqual(slot.teach, []);
  assert.deepEqual(slot.practice, []);
  assert.match(context.tarefa, /antes da posição existente 2 \(prática\)/u);
  assert.match(context.tarefa, /sem substituí-la/u);
  assert.match(context.tarefa, /ideia nova/u);
  assert.match(context.tarefa, /depois de uma prática/u);

  const appendContext = contextFor({ elemento: "teoria", motivo: "Ampliar o ensino inventado." });
  const appendSlot = composeContext(appendContext, material, []);
  assert.equal(appendSlot.position, 4);
  assert.equal(Object.hasOwn(appendSlot, "antesDe"), false);
  assert.doesNotMatch(appendContext.tarefa, /será inserida antes/u);

  const replaceContext = contextFor({ elemento: "pratica", motivo: "Corrigir a prática inventada.", posicao: 2 });
  const replaceSlot = composeContext(replaceContext, material, []);
  assert.equal(replaceSlot.position, 2);
  assert.equal(Object.hasOwn(replaceSlot, "antesDe"), false);
  assert.match(replaceContext.tarefa, /Crie uma prática/u);

  const reviewContext = contextFor(undefined, { analise: [1] });
  assert.deepEqual(composeContext(reviewContext, material, []), { review: true });
  assert.match(reviewContext.tarefa, /antesDe/u);
  assert.match(reviewContext.tarefa, /posicao apenas para corrigir\/substituir/u);
});

test("inserção antes da prática preserva as demais unidades, referências e usos das ideias", async () => {
  const material = baseMaterial();
  const context = contextFor({ elemento: "teoria", motivo: "Ensinar pré-requisito antes da prática inventada.", antesDe: 2 });
  const slot = composeContext(context, material, []);
  const preparedChoice = theoryChoice("Pré-requisito", 3);
  const command = singleDraft(preparedChoice, slot);
  assert.equal(command.acao, "compor");
  const [insertedArg] = command.argumentos.unidades;
  assert.equal(insertedArg.antesDe, 2);
  assert.equal(Object.hasOwn(insertedArg, "posicao"), false);
  assert.equal(insertedArg.microssequencia, undefined);

  const draft = assembleFocus(material, { microssequencia: material.microssequencia, ...command.argumentos });
  assert.deepEqual(draft.unidades.map(unit => unit.conteudo.title),
    ["Base", "Pré-requisito", "Prática existente", "Próximo problema"]);
  assert.deepEqual(draft.unidades.map(unit => unit.posicao), [1, 2, 3, 4]);
  assert.equal(draft.unidades[1].microssequencia, material.microssequencia);
  assert.equal(draft.unidades[1].aplicacaoPedagogica.ideiasIntroduzidas[0], 3);
  assert.equal(Object.hasOwn(draft.unidades[1], "antesDe"), false);
  assert.equal(material.unidades.length, 3);
  assert.deepEqual(material.unidades.map(unit => unit.posicao), [1, 2, 3]);
  assert.equal(material.unidades[0].conteudo.title, "Base");
  assert.equal(material.unidades[1].conteudo.title, "Prática existente");

  assert.deepEqual(draft.unidades[0], { ...material.unidades[0], posicao: 1 });
  assert.deepEqual(draft.unidades[2], { ...material.unidades[1], posicao: 3 });
  assert.deepEqual(draft.unidades[3], { ...material.unidades[2], posicao: 4 });
  assert.deepEqual(draft.unidades[2].aplicacaoPedagogica, material.unidades[1].aplicacaoPedagogica);
  assert.deepEqual(draft.unidades[2].fontes, material.unidades[1].fontes);
  assert.equal(draft.unidades[2].marcaDaUnidade, "pratica-preservada");
  assert.equal(draft.unidades[3].conteudo.role, "theory");
  assert.deepEqual(draft.unidades[3].aplicacaoPedagogica.ideiasIntroduzidas, [2]);
  assert.equal(JSON.stringify(draft).includes("antesDe"), false);

  const transport = transportMaterial(draft);
  assert.deepEqual(transport, draft);
  assert.equal(JSON.stringify(transport).includes("antesDe"), false);

  const sent = [];
  const prepared = await prepareFocus(async (name, body) => {
    sent.push({ name, body });
    return { revision: envelope.revision, context: { preflight: { state: "ready", referencia: "preparo-inventado" } } };
  }, envelope, draft);
  assert.equal(prepared.preparationReference, "preparo-inventado");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].name, "preparar_materializacao");
  assert.equal(JSON.stringify(sent[0]).includes("antesDe"), false);
  assert.deepEqual(sent[0].body.args.unidades.map(unit => unit.posicao), [1, 2, 3, 4]);
});

test("inserção posterior aprofunda ideia já ensinada e mantém teoria legítima após prática", () => {
  const material = baseMaterial();
  const first = composeContext(contextFor({ elemento: "teoria", motivo: "Pré-requisito.", antesDe: 2 }), material, []);
  const afterFirst = assembleFocus(material, {
    microssequencia: material.microssequencia,
    ...singleDraft(theoryChoice("Pré-requisito", 3), first).argumentos
  });

  const second = composeContext(contextFor({ elemento: "teoria", motivo: "Aprofundar antes do próximo problema.", antesDe: 4 }),
    afterFirst, []);
  assert.equal(second.position, 4);
  assert.equal(second.antesDe, 4);
  const command = singleDraft(theoryChoice("Aprofundamento", 1, { introduced: false }), second);
  assert.equal(command.argumentos.unidades[0].antesDe, 4);
  const final = assembleFocus(afterFirst, { microssequencia: material.microssequencia, ...command.argumentos });
  assert.deepEqual(final.unidades.map(unit => unit.conteudo.title),
    ["Base", "Pré-requisito", "Prática existente", "Aprofundamento", "Próximo problema"]);
  assert.deepEqual(final.unidades.map(unit => unit.posicao), [1, 2, 3, 4, 5]);
  assert.deepEqual(final.unidades[3].aplicacaoPedagogica.ideiasUtilizadas, [1]);
  assert.deepEqual(final.unidades[3].aplicacaoPedagogica.ideiasIntroduzidas, []);
  assert.deepEqual(final.unidades[4], { ...material.unidades[2], posicao: 5 });
  assert.deepEqual(final.unidades[2], { ...material.unidades[1], posicao: 3 });
  assert.equal(final.unidades[3].conteudo.role, "theory");

  const third = composeContext(contextFor({ elemento: "pratica", motivo: "Prática complementar.", antesDe: 2 }), final, []);
  const practice = {
    title: "Prática inserida",
    role: "practice",
    content: [paragraph("Resolva outro caso inventado.", "practice-inserted")],
    response: response("response-inserted"),
    feedback: [paragraph("Retorno da prática inserida.", "feedback-inserted")],
    aplicacaoPedagogica: { ideiasUtilizadas: [1], praticas: [{ requisito: 1, oportunidade: "u-inserida", dimensoesVariadas: ["context"] }], cobertura: [] },
    fontes: []
  };
  const practiceCommand = singleDraft(practice, third);
  assert.equal(practiceCommand.argumentos.unidades[0].antesDe, 2);
  assert.equal(Object.hasOwn(practiceCommand.argumentos.unidades[0], "posicao"), false);
  const withPractice = assembleFocus(final, { microssequencia: final.microssequencia, ...practiceCommand.argumentos });
  assert.deepEqual(withPractice.unidades.map(unit => unit.conteudo.title),
    ["Base", "Prática inserida", "Pré-requisito", "Prática existente", "Aprofundamento", "Próximo problema"]);
  assert.deepEqual(withPractice.unidades.map(unit => unit.posicao), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(withPractice.unidades[3], { ...material.unidades[1], posicao: 4 });
});

test("posicao continua substituindo e o percurso normal permanece inalterado", () => {
  const material = baseMaterial();
  const context = contextFor({ elemento: "pratica", motivo: "Substituir a prática inventada.", posicao: 2 });
  const slot = composeContext(context, material, []);
  const replacement = {
    title: "Prática substituída",
    role: "practice",
    content: [paragraph("Novo caso inventado.", "replacement")],
    response: response("response-replacement"),
    feedback: [paragraph("Novo retorno.", "feedback-replacement")],
    aplicacaoPedagogica: { ideiasUtilizadas: [1], praticas: [{ requisito: 1, oportunidade: "u-replacement", dimensoesVariadas: ["context"] }], cobertura: [1] },
    fontes: []
  };
  const command = singleDraft(replacement, slot);
  assert.equal(command.argumentos.unidades[0].posicao, 2);
  assert.equal(Object.hasOwn(command.argumentos.unidades[0], "antesDe"), false);
  const replaced = assembleFocus(material, { microssequencia: material.microssequencia, ...command.argumentos });
  assert.equal(replaced.unidades.length, 3);
  assert.equal(replaced.unidades[1].conteudo.title, "Prática substituída");
  assert.deepEqual(replaced.unidades[0], material.unidades[0]);
  assert.deepEqual(replaced.unidades[2], material.unidades[2]);

  const appendContext = contextFor({ elemento: "teoria", motivo: "Acrescentar ao fim." });
  const appendSlot = composeContext(appendContext, material, []);
  const appended = assembleFocus(material, {
    microssequencia: material.microssequencia,
    ...singleDraft(theoryChoice("Teoria acrescentada", 3), appendSlot).argumentos
  });
  assert.deepEqual(appended.unidades.map(unit => unit.posicao), [1, 2, 3, 4]);
  assert.equal(appended.unidades[3].conteudo.title, "Teoria acrescentada");

  assert.throws(() => singleDraft(theoryChoice("Sem revisão", 3), { review: true }), { code: "invalid_turn" });
});

test("rejeita inserção inválida e impede que o marcador local escape ao servidor", async () => {
  const material = baseMaterial();
  const invalidContexts = [
    { elemento: "teoria", motivo: "x", antesDe: 0 },
    { elemento: "teoria", motivo: "x", antesDe: 1.5 },
    { elemento: "teoria", motivo: "x", antesDe: 4 },
    { elemento: "teoria", motivo: "x", posicao: 1, antesDe: 1 },
    { elemento: "capitulo", motivo: "x", antesDe: 1 }
  ];
  for (const complemento of invalidContexts) {
    assert.throws(() => composeContext(contextFor(complemento), material, []), { code: "invalid_turn" });
  }
  const slot = composeContext(contextFor({ elemento: "teoria", motivo: "x", antesDe: 2 }), material, []);
  const [validUnit] = singleDraft(theoryChoice("Tentativa", 3), slot).argumentos.unidades;
  const validArgs = { microssequencia: material.microssequencia, unidades: [validUnit] };
  assert.throws(() => assembleFocus(material, { ...validArgs,
    unidades: [{ ...validUnit, antesDe: 0 }] }), { code: "invalid_turn" });
  assert.throws(() => assembleFocus(material, { ...validArgs,
    unidades: [{ ...validUnit, antesDe: 9 }] }), { code: "invalid_turn" });
  assert.throws(() => assembleFocus(material, { ...validArgs,
    unidades: [{ ...validUnit, posicao: 2, antesDe: 2 }] }), { code: "invalid_turn" });
  assert.throws(() => assembleFocus(material, { ...validArgs,
    unidades: [{ ...validUnit, conteudo: { ...validUnit.conteudo, title: "Base" } }] }), { code: "invalid_turn" });
  assert.throws(() => assembleFocus(material, { ...validArgs,
    unidades: [{ ...validUnit, microssequencia: "Outro foco" }] }), { code: "invalid_turn" });
  assert.throws(() => assembleFocus(null, { microssequencia: material.microssequencia,
    unidades: [{ ...validUnit, antesDe: 1 }] }), { code: "invalid_turn" });

  const leaked = structuredClone(material);
  leaked.unidades[0].antesDe = 1;
  assert.throws(() => transportMaterial(leaked), { code: "invalid_turn" });
  let calls = 0;
  await assert.rejects(prepareFocus(async () => {
    calls += 1;
    return { revision: envelope.revision };
  }, envelope, leaked), { code: "invalid_turn" });
  assert.equal(calls, 0);
});

test("a origem da ideia no plano relido distingue uso anterior de introdução futura", () => {
  const context = contextFor();
  const plan = { curriculum: { modules: [{ lessons: [{ microsequences: [{ id: "a", title: "Base" }] },
    { microsequences: [{ id: "b", title: "Uso", dependencyMicrosequenceIds: ["a"] }, { id: "c", title: "Depois" }] }] }] },
    parts: [{ microsequences: [{ id: "a", studyUnitCount: 1 }, { id: "c", studyUnitCount: 1 }] }],
    instructionalAnalysisUnits: context.indiceConfirmado.ideias.map((statement, i) => ({
      id: "idea-" + i, statement, introducedAt: i === 1 ? null : { studyUnitId: "unit-" + i, didacticMicrosequenceId: i === 0 ? "a" : "c" }
    })) };
  const index = summarizeProduction(plan);
  Object.assign(context.indiceConfirmado, index);
  context.proximoPasso.foco = index.ordem[1];
  composeContext(context, null, []);
  const focus = context.planoDoFoco;
  assert.equal(focus.ideias[0].ensinadaNoFoco, 1);
  assert.deepEqual(focus.aindaSemIntroducao.map(item => item.posicao), [2, 3]);
  assert.match(context.tarefa, /ensinadaNoFoco/u);
  const material = baseMaterial();
  assert.throws(() => checkDraftProgression(null, material, focus), /ensinada no foco 1/u);
  material.unidades[0].aplicacaoPedagogica.ideiasIntroduzidas = [];
  checkDraftProgression(null, material, focus);
});

test("a troca localizada não apaga a premissa nem a substitui pela introdução da unidade seguinte", () => {
  const context = contextFor();
  const before = baseMaterial();
  composeContext(context, before, []);
  const plan = context.planoDoFoco;
  const after = structuredClone(before);
  after.unidades[0].aplicacaoPedagogica.ideiasIntroduzidas = [2];
  assert.throws(() => checkDraftProgression(before, after, plan), /perdeu o ensino/u);
  after.unidades[0].aplicacaoPedagogica.ideiasIntroduzidas = [1, 2];
  assert.throws(() => checkDraftProgression(before, after, plan), /posições 1, 3/u);
  after.unidades[0].aplicacaoPedagogica.ideiasIntroduzidas = [1];
  after.unidades[0].aplicacaoPedagogica.ideiasUtilizadas = [2];
  assert.throws(() => checkDraftProgression(before, after, plan), /antes de sua introdução/u);
  after.unidades[0].aplicacaoPedagogica.ideiasUtilizadas = [];
  after.unidades[0].conteudo.title = "Título revisto";
  checkDraftProgression(before, after, plan);
  const material = { explicacoes: [{ conteudo: { content: [paragraph("Regra")] } }] };
  const inventory = { code: "human_materialization_incomplete_analysis_inventory", idea: "Regra" };
  assert.equal(chapterReview(material, [inventory]), undefined);
  const chapter = { code: "explanation_reconciliation_required", explanation: 1 };
  assert.deepEqual(chapterReview(material, [chapter]).bloqueios, [chapter]);
  assert.deepEqual(chapterReview(material, [inventory, chapter]).bloqueios, [chapter]);
  assert.equal(chapterReview(material, [inventory, {
    code: "human_materialization_use_before_introduction", idea: "Regra"
  }]), undefined);
});

test("Aprofundar uma ideia já introduzida não repete a novidade e conserva as formas", () => {
  const material = baseMaterial();
  const context = contextFor({ elemento: "teoria", motivo: "Exemplo adicional", antesDe: 2 });
  const slot = composeContext(context, material, []);
  const entry = theoryChoice("Outro exemplo", 1);
  const forms = structuredClone(entry.aplicacaoPedagogica.explicacoes);
  const unit = singleDraft(entry, slot).argumentos.unidades[0];
  assert.deepEqual(unit.aplicacaoPedagogica.ideiasIntroduzidas, []);
  assert.deepEqual(unit.aplicacaoPedagogica.explicacoes, forms);
  const missing = theoryChoice("Sem aplicação", 1);
  delete missing.aplicacaoPedagogica;
  assert.throws(() => singleDraft(missing, slot), /aplicacaoPedagogica/);
});

test("A inserção reconhece o enunciado exato e a posição da mesma ideia", () => {
  const context = contextFor({ elemento: "teoria", motivo: "Desdobrar", antesDe: 2 });
  const slot = composeContext(context, baseMaterial(), []);
  for (const ref of ["Ideia inicial", 1]) {
    const entry = theoryChoice("Exemplo", "Ideia inicial");
    entry.aplicacaoPedagogica.explicacoes[0].ideia = ref;
    const unit = singleDraft(entry, slot).argumentos.unidades[0];
    assert.deepEqual(unit.aplicacaoPedagogica.ideiasIntroduzidas, []);
    assert.equal(unit.aplicacaoPedagogica.explicacoes[0].ideia, ref);
  }
});

test("Consultar um contrato não transforma a comparação pendente em nova redação", () => {
  const context = contextFor(null, { analise: [1, 2] });
  context.contratos = [{ name: "materializar_parte" }];
  const material = baseMaterial();
  material.unidades[2].conteudo.content = [paragraph("b".repeat(190000))];
  assert.ok(composeContext(context, material, ["materializar_parte"]).review);
  assert.deepEqual(context.contratos, [{ name: "materializar_parte" }]);
});

test("O complemento de uma inserção só recupera vínculos ausentes, sem reescrever a tela", async () => {
  const { completeInsertion } = await import("../../src/assist/courseAuthoringSteps.js");
  const context = contextFor({ elemento: "teoria", motivo: "Premissa", antesDe: 2 });
  const slot = composeContext(context, baseMaterial(), []);
  const { aplicacaoPedagogica, ...choice } = theoryChoice("Condição", 3);
  delete choice.fontes;
  const raw = structuredClone(choice);
  context.biblioteca = [{ numero: 7, locais: ["§ 4"], trechos: [{ local: "§ 4", trecho: "A obra." }] }];
  const link = { fonte: "F1", afirmacoes: ["A1"] };
  const rule = { fonte: "F1", regra: "Condição", trecho: "A obra." };
  const complete = (support, evidence = rule) => completeInsertion(choice, slot, context, async request => {
    if (request.proximoPasso.operacao === "localizar_apoios") {
      assert.deepEqual(request.fontes, [{ id: "F1", trecho: "A obra." }]);
      assert.equal(request.aula[0].id, "A1");
      return { apoios: [support] };
    }
    if (request.proximoPasso.operacao === "conferir_apoios") {
      assert.equal(request.tela.title, choice.title);
      assert.equal(request.apoios, undefined);
      return { regras: [evidence] };
    }
    assert.equal(request.proximoPasso.operacao, "vincular_insercao");
    assert.equal(request.tela.title, choice.title);
    return { aplicacaoPedagogica };
  });
  const next = await complete(link);
  assert.deepEqual(await complete(link, { ...rule, trecho: "A \nobra." }), next);
  await assert.rejects(complete(link, { ...rule, trecho: "Aobra." }), /passagem literal/);
  assert.deepEqual(choice, raw);
  assert.deepEqual(next.content, choice.content);
  assert.equal(next.fontes[0].fonte, 7);
  assert.deepEqual(next.fontes[0].ancoras, ["§ 4"]);
  assert.equal(next.fontes[0].ocorrencias[0].trecho, choice.content[0].data.text);
  for (const bad of [{ fonte: "F8", afirmacoes: ["A1"] }, { fonte: "F1", afirmacoes: ["F1"] }]) {
    await assert.rejects(complete(bad), { code: "invalid_turn" });
  }
  for (const evidence of [{ ...rule, trecho: "Não consta" }, { ...rule, fonte: null }, { ...rule, trecho: "" }]) {
    await assert.rejects(complete(link, evidence), /passagem literal/);
  }
  assert.deepEqual(singleDraft(next, slot).argumentos.unidades[0].aplicacaoPedagogica, aplicacaoPedagogica);
  await assert.rejects(completeInsertion(choice, slot, context, async () =>
    ({ aplicacaoPedagogica, title: "Outra tela" })), /aplicação compatível/);
  assert.equal(await completeInsertion(choice, {}, context, assert.fail), choice);
  const replacement = await completeInsertion({ ...choice, fontes: next.fontes },
    { key: "unidades", position: 2 }, context, async request => {
      assert.equal(request.posicao, 2);
      assert.equal(request.antesDe, undefined);
      return { aplicacaoPedagogica };
    });
  assert.deepEqual(replacement.aplicacaoPedagogica, aplicacaoPedagogica);
  assert.deepEqual(replacement.fontes, next.fontes);
  assert.deepEqual(replacement.content, choice.content);
  const bare = await completeInsertion({ ...choice, fontes: next.fontes },
    { key: "unidades", position: 2 }, context, async () => aplicacaoPedagogica);
  assert.deepEqual(bare, replacement);
  await assert.rejects(completeInsertion({ ...choice, fontes: next.fontes },
    { key: "unidades", position: 2 }, context, async () => ({ ...aplicacaoPedagogica, title: "Outra" })),
  /aplicação compatível/);
});

test("A reexplicação de base anterior conserva a forma quando o autor também declarou uso", () => {
  const context = contextFor({ elemento: "teoria", posicao: 3, motivo: "Aprofundar" });
  const slot = composeContext(context, baseMaterial(), []);
  const unit = theoryChoice("Revisão", 2);
  unit.aplicacaoPedagogica.ideiasUtilizadas = [1];
  unit.aplicacaoPedagogica.explicacoes.push({ ideia: 1, formas: ["concrete_example"] });
  const application = singleDraft(unit, slot).argumentos.unidades[0].aplicacaoPedagogica;
  assert.deepEqual(application.ideiasUtilizadas, []);
  assert.deepEqual(application.ideiasIntroduzidas, [2]);
  assert.deepEqual(application.explicacoes[1], { ideia: 1, formas: ["concrete_example"] });
});

test("uma prática não dá o resultado parcial no título nem mistura conjuntos e seus itens", () => {
  const context = contextFor({ elemento: "pratica", posicao: 2 });
  composeContext(context, baseMaterial(), []);
  assert.match(context.tarefa, /título deve identificar o caso/u);
  assert.match(context.tarefa, /mesma unidade de seleção/u);
});

test("uma reexplicação de outra lição só dispensa o uso se a dependência realmente chegar ao foco", () => {
  const run = destinos => {
    const context = contextFor({ elemento: "teoria", posicao: 3, motivo: "Comparar" }, { analise: [1, 2] });
    context.proximoPasso.foco.numero = 5;
    context.indiceConfirmado.introducoes = [{ ideia: 3, foco: 1, destinos }];
    const slot = composeContext(context, baseMaterial(), []);
    const unit = theoryChoice("Comparação", 2);
    unit.aplicacaoPedagogica.ideiasUtilizadas = [3];
    unit.aplicacaoPedagogica.explicacoes.push({ ideia: 3, formas: ["worked_example"] });
    return singleDraft(unit, slot).argumentos.unidades[0].aplicacaoPedagogica;
  };
  assert.throws(() => run([4]), { code: "invalid_turn" });
  const saved = run([4, 5]);
  assert.deepEqual(saved.ideiasUtilizadas, []);
  assert.deepEqual(saved.explicacoes[1].formas, ["worked_example"]);
});

test("a Explicação recebe seu guia e as unidades conservam o de materialização", async () => {
  const { courseAuthoringGuidanceForCall } = await import("../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js");
  const both = ["materializar_parte", "salvar_explicacoes"].map(courseAuthoringGuidanceForCall);
  const chapter = contextFor();
  delete chapter.proximoPasso.explicacao;
  chapter.guias = both;
  const material = baseMaterial();
  material.unidades = [];
  composeContext(chapter, material, []);
  assert.deepEqual(chapter.guias.map(g => g.title), ["Explicação da microssequência"]);
  assert.ok(chapter.guias[0].instructions.every(t => !t.includes("salvar_explicacoes")));
  for (const instruction of both[0].instructions.filter(t => both[1].instructions.includes(t))) {
    assert.ok(chapter.guias[0].instructions.includes(instruction));
  }
  const unit = contextFor();
  unit.guias = both;
  composeContext(unit, material, []);
  assert.deepEqual(unit.guias, [both[0]]);
});
