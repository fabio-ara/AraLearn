import assert from "node:assert/strict";
import test from "node:test";
import { projectAttempt } from "../../src/assist/courseAuthoringAttempt.js";
import { checkRequiredChoices } from "../../src/assist/courseAuthoringSolution.js";
import { validateStudyUnitEnvelope } from "../../src/resources/kernel/studyUnitEnvelope.js";
import { RESOURCE_PACKAGE_REGISTRY as registry } from "../../src/resources/packages/index.js";

function paragraph(id, text) {
  return { id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } };
}

function studyUnit({
  title = "Unidade sintética",
  role = "practice",
  content,
  response = null,
  feedback = []
}) {
  return { id: "unidade-sintetica", position: 1, title, role, content, response, feedback, topics: [] };
}

function assertCatalogUnit(unit) {
  const validation = validateStudyUnitEnvelope(unit, registry);
  assert.equal(validation.valid, true, validation.errors.join("\n"));
}

function choiceUnit() {
  return studyUnit({
    title: "Escolha sintética",
    content: [paragraph("contexto-escolha", "A aplicação recebe uma conexão de rede já estabelecida.")],
    response: {
      id: "resposta-escolha",
      package: "aralearn.response.choice",
      version: "1.0.0",
      data: {
        question: "Quais ações cumprem as condições descritas?",
        selectionMode: "multiple",
        selectionCriterion: "correct",
        options: [
          { id: "id-gabarito-a", text: "Manter a conexão aberta.", feedback: "COMENTARIO_A oculto.", misconceptionId: "misconcepcao-a" },
          { id: "id-gabarito-b", text: "Encerrar o processo.", feedback: "COMENTARIO_B oculto." },
          { id: "id-gabarito-c", kind: "code", language: "python", code: "return 7", feedback: "COMENTARIO_C oculto." }
        ],
        answerIds: ["id-gabarito-b", "id-gabarito-c"]
      }
    },
    feedback: [paragraph("feedback-escolha", "FEEDBACK_UNIDADE completo.")]
  });
}

function gapUnit() {
  return studyUnit({
    title: "Lacunas sintéticas",
    content: [paragraph("texto-lacuna", "A porta segura é 443 e o transporte confiável é TCP.")],
    response: {
      id: "resposta-lacuna",
      package: "aralearn.response.gap",
      version: "1.0.0",
      data: {
        prompt: "Complete a infraestrutura segura.",
        blanks: [
          {
            id: "lacuna-porta",
            targetInstanceId: "texto-lacuna",
            targetPath: "text:0",
            label: "Porta",
            responseMode: "text",
            answer: "443",
            acceptedAnswers: ["443/tcp"],
            feedback: "FEEDBACK_PORTA oculto."
          },
          {
            id: "lacuna-transporte",
            targetInstanceId: "texto-lacuna",
            targetPath: "text:1",
            label: "Transporte",
            responseMode: "choice",
            answer: "TCP",
            distractors: ["UDP"],
            feedback: "FEEDBACK_TRANSPORTE oculto."
          }
        ]
      }
    },
    feedback: [paragraph("feedback-lacuna", "FEEDBACK_LACUNA_UNIDADE completo.")]
  });
}

function orderingUnit() {
  return studyUnit({
    title: "Ordenação sintética",
    content: [paragraph(
      "texto-ordem",
      "Primeiro Preparar a amostra; depois Medir o volume; por fim Registrar o resultado."
    )],
    response: {
      id: "resposta-ordem",
      package: "aralearn.response.ordering",
      version: "3.0.0",
      data: {
        targets: [
          {
            id: "alvo-1",
            targetInstanceId: "texto-ordem",
            targetPath: "text:0",
            answer: "Preparar a amostra",
            feedback: "RETORNO_ORDENACAO_1 oculto."
          },
          {
            id: "alvo-2",
            targetInstanceId: "texto-ordem",
            targetPath: "text:1",
            answer: "Medir o volume",
            feedback: "RETORNO_ORDENACAO_2 oculto."
          },
          {
            id: "alvo-3",
            targetInstanceId: "texto-ordem",
            targetPath: "text:2",
            answer: "Registrar o resultado",
            feedback: "RETORNO_ORDENACAO_3 oculto."
          }
        ]
      }
    },
    feedback: [paragraph("feedback-ordem", "FEEDBACK_ORDENACAO_UNIDADE completo.")]
  });
}

test("teoria conserva título e recursos inteiros na ordem, sem resposta nem comentário", () => {
  const content = [
    { id: "teoria-prosa", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Primeiro texto sintético.", languageTag: "pt-BR" } },
    {
      id: "teoria-tabela",
      package: "aralearn.resource.table",
      version: "1.0.0",
      data: { title: "Tabela", columns: ["A", "B"], rows: [["1", "2"]], note: "Nota visível." }
    }
  ];
  const unit = studyUnit({
    title: "Título preservado",
    role: "theory",
    content,
    response: null,
    feedback: [paragraph("comentario-teoria", "COMENTARIO_TEORIA_OCULTO")]
  });
  assertCatalogUnit(unit);
  const original = structuredClone(unit);
  const projected = projectAttempt(unit);

  assert.deepEqual(unit, original, "a entrada não pode ser mutada");
  assert.deepEqual(Object.keys(projected.antes), ["title", "content"]);
  assert.equal(projected.antes.title, unit.title);
  assert.deepEqual(projected.antes.content, content);
  assert.deepEqual(projected.antes.content.map(({ id }) => id), ["teoria-prosa", "teoria-tabela"]);
  assert.equal(projected.depois, null);
  assert.doesNotMatch(JSON.stringify(projected), /COMENTARIO_TEORIA_OCULTO/u);
  assert.deepEqual(JSON.parse(JSON.stringify(projected)), projected);

  original.content[0].data.text = "Mudança depois da projeção.";
  assert.equal(projected.antes.content[0].data.text, "Primeiro texto sintético.");
});

test("escolha projeta pergunta, condições e alternativas sem gabarito nem comentários", () => {
  const unit = choiceUnit();
  assertCatalogUnit(unit);
  const original = structuredClone(unit);
  const projected = projectAttempt(unit);

  assert.deepEqual(unit, original);
  assert.equal(projected.antes.title, unit.title);
  assert.deepEqual(projected.antes.content, unit.content);
  assert.deepEqual(projected.antes.response, {
    package: "aralearn.response.choice",
    version: "1.0.0",
    pergunta: unit.response.data.question,
    instrucao: "Selecione todas as alternativas corretas.",
    selecao: "multiple",
    criterio: "correct",
    alternativas: projected.antes.response.alternativas
  });
  assert.deepEqual(
    projected.antes.response.alternativas.map((value) => JSON.stringify(value)).sort(),
    [
      JSON.stringify("Manter a conexão aberta."),
      JSON.stringify("Encerrar o processo."),
      JSON.stringify({ linguagem: "python", codigo: "return 7" })
    ].sort()
  );
  const visible = JSON.stringify(projected.antes);
  assert.doesNotMatch(visible, /id-gabarito|COMENTARIO_|misconcepcao|answerIds|misconceptionId|FEEDBACK_UNIDADE|"feedback"/u);
  assert.deepEqual(projected.depois, { response: unit.response, feedback: unit.feedback });
  assert.deepEqual(JSON.parse(JSON.stringify(projected)), projected);

  const mutated = structuredClone(unit);
  mutated.response.data.answerIds = ["id-gabarito-a"];
  mutated.response.data.options.forEach((option, index) => {
    option.feedback = `COMENTARIO_MUTADO_${index}`;
    option.misconceptionId = `misconcepcao-mutada-${index}`;
  });
  mutated.feedback[0].data.text = "FEEDBACK_UNIDADE mutado.";
  const mutatedProjection = projectAttempt(mutated);

  assert.deepEqual(mutatedProjection.antes, projected.antes, "gabarito e comentários não podem alterar o antes");
  assert.notDeepEqual(mutatedProjection.depois, projected.depois);
  assert.deepEqual(mutatedProjection.depois.response, mutated.response);
  assert.deepEqual(mutatedProjection.depois.feedback, mutated.feedback);
  assert.equal(unit.response.data.answerIds.length, 2, "o depois projetado é uma cópia independente");
});

test("revisão vincula a classificação à pergunta visível pelo nome do campo", async () => {
  const unit = choiceUnit();
  const { data } = unit.response;
  assert.equal(await checkRequiredChoices(unit, assert.fail), undefined);
  data.options = data.options.filter(option => option.kind !== "code");
  data.question = "Considere as duas ações. Qual delas você marcaria?";
  const classificacao = { tipo: "integral", comando: "pergunta" };
  const resultado = await checkRequiredChoices(unit, async ctx => {
    assert.equal(ctx.pergunta, data.question);
    assert.doesNotMatch(JSON.stringify(ctx), /id-gabarito|COMENTARIO_|answerIds/u);
    return classificacao;
  });
  assert.equal(resultado.distribuicao.instrucao, data.question);
});

test("revisão rejeita classificações sem vínculo válido ou com campos conflitantes", async () => {
  const unit = choiceUnit();
  const { data } = unit.response;
  data.options = data.options.filter(option => option.kind !== "code");
  const resposta = { tipo: "conjunto", comando: "pergunta" };
  for (const reply of [
    null,
    { comando: "pergunta" },
    { tipo: "conjunto" },
    { tipo: "insuficiente", comando: "pergunta" },
    { ...resposta, instrucao: data.question },
    { ...resposta, rotulos: ["Encerrar", "Manter"] },
    { tipo: "por_caso", comando: "pergunta" }
  ]) {
    await assert.rejects(checkRequiredChoices(unit, async () => reply), { code: "invalid_turn" });
  }
  for (const trecho of [ctx => ctx.tarefa, ctx => ctx.tarefa.split(".")[0], () => "Marque outra opção."]) {
    await assert.rejects(checkRequiredChoices(unit, async ctx => ({
      tipo: "conjunto", comando: trecho(ctx)
    })), { code: "invalid_turn" });
    await assert.rejects(checkRequiredChoices(unit, async ctx => ({
      ...resposta, instrucao: trecho(ctx)
    })), { code: "invalid_turn" });
  }
  delete data.question;
  await assert.rejects(checkRequiredChoices(unit, assert.fail), { code: "invalid_turn" });
});

test("escolha expõe somente a condição de seleção realmente instruída", () => {
  const choice = ({ question, selectionMode, selectionCriterion, options, answerIds }) => studyUnit({
    title: "Condições",
    content: [paragraph("base-condicao", "Texto de apoio da escolha.")],
    response: {
      id: "resposta-condicao",
      package: "aralearn.response.choice",
      version: "1.0.0",
      data: { question, selectionMode, selectionCriterion, options, answerIds }
    }
  });
  const best = choice({
    question: "Qual alternativa resolve o problema?",
    selectionMode: "single",
    selectionCriterion: "best",
    options: [{ id: "a", text: "Primeira" }, { id: "b", text: "Segunda" }],
    answerIds: ["b"]
  });
  assertCatalogUnit(best);
  assert.equal(projectAttempt(best).antes.response.instrucao, "Selecione a melhor alternativa.");

  const repeated = choice({
    question: "Quais opções valem? Selecione todas as alternativas corretas.",
    selectionMode: "multiple",
    selectionCriterion: "correct",
    options: [{ id: "a", text: "Primeira" }, { id: "b", text: "Segunda" }, { id: "c", text: "Terceira" }],
    answerIds: ["a", "c"]
  });
  assertCatalogUnit(repeated);
  assert.equal(Object.hasOwn(projectAttempt(repeated).antes.response, "instrucao"), false);

  const single = choice({
    question: "Qual alternativa vale?",
    selectionMode: "single",
    selectionCriterion: "correct",
    options: [{ id: "a", text: "Primeira" }, { id: "b", text: "Segunda" }],
    answerIds: ["a"]
  });
  assertCatalogUnit(single);
  const projected = projectAttempt(single).antes.response;
  assert.equal(Object.hasOwn(projected, "instrucao"), false);
  assert.equal(projected.selecao, "single");
  assert.equal(projected.criterio, "correct");
});

test("lacunas mascaram as respostas no conteúdo e preservam opções sem marcação", () => {
  const unit = gapUnit();
  assertCatalogUnit(unit);
  const projected = projectAttempt(unit);

  assert.equal(
    projected.antes.content[0].data.text,
    "A porta segura é  […]  e o transporte confiável é  […] ."
  );
  assert.doesNotMatch(JSON.stringify(projected.antes), /443|FEEDBACK_PORTA|FEEDBACK_TRANSPORTE|FEEDBACK_LACUNA_UNIDADE|lacuna-porta|lacuna-transporte|acceptedAnswers|distractors|"answer"|"feedback"/u);
  const { lacunas, ...response } = projected.antes.response;
  assert.deepEqual(response, {
    package: "aralearn.response.gap",
    version: "1.0.0",
    enunciado: "Complete a infraestrutura segura."
  });
  assert.deepEqual(lacunas[0], { rotulo: "Porta", modo: "text" });
  assert.equal(lacunas[1].rotulo, "Transporte");
  assert.equal(lacunas[1].modo, "choice");
  assert.deepEqual([...lacunas[1].opcoes].sort(), ["TCP", "UDP"].sort());
  assert.deepEqual(projected.depois, { response: unit.response, feedback: unit.feedback });

  const changedKey = structuredClone(unit);
  changedKey.content[0].data.text = changedKey.content[0].data.text.replace("443", "9999");
  changedKey.response.data.blanks[0].answer = "9999";
  changedKey.response.data.blanks[0].acceptedAnswers = ["9999/tcp"];
  changedKey.response.data.blanks[0].feedback = "FEEDBACK_PORTA mutado.";
  changedKey.feedback[0].data.text = "FEEDBACK_LACUNA_UNIDADE mutado.";
  assertCatalogUnit(changedKey);
  const changedKeyProjection = projectAttempt(changedKey);
  assert.deepEqual(changedKeyProjection.antes, projected.antes, "trocar só a resposta textual não altera o antes");
  assert.notDeepEqual(changedKeyProjection.depois, projected.depois);
  assert.equal(changedKeyProjection.depois.response.data.blanks[0].answer, "9999");

  const swappedChoiceKey = structuredClone(unit);
  swappedChoiceKey.content[0].data.text = swappedChoiceKey.content[0].data.text.replace("TCP", "UDP");
  swappedChoiceKey.response.data.blanks[1].answer = "UDP";
  swappedChoiceKey.response.data.blanks[1].distractors = ["TCP"];
  assertCatalogUnit(swappedChoiceKey);
  const swappedProjection = projectAttempt(swappedChoiceKey);
  assert.deepEqual(swappedProjection.antes, projected.antes, "trocar a chave entre as mesmas opções não altera o antes");
  assert.notDeepEqual(swappedProjection.depois, projected.depois);
});

test("lacuna em campo de referência estrutural também oculta o valor no conteúdo", () => {
  const unit = studyUnit({
    title: "Mapa sintético",
    content: [{
      id: "mapa-memoria",
      package: "aralearn.resource.memory_layout",
      version: "1.0.0",
      data: {
        prompt: "Observe o intervalo do segmento.",
        addressOrder: "ascending",
        addressBase: "hexadecimal",
        segments: [
          {
            id: "segmento-codigo",
            start: "0x00400000",
            end: "0x0047FFFF",
            label: "Código",
            kind: "code",
            description: "Instruções executáveis"
          }
        ]
      }
    }],
    response: {
      id: "resposta-mapa",
      package: "aralearn.response.gap",
      version: "1.0.0",
      data: {
        blanks: [{
          id: "inicio",
          targetInstanceId: "mapa-memoria",
          targetPath: "segments[0].start",
          label: "Início",
          responseMode: "text",
          answer: "0x00400000"
        }]
      }
    }
  });
  assertCatalogUnit(unit);
  const projected = projectAttempt(unit);

  assert.equal(projected.antes.content[0].data.segments[0].start, " […] ");
  assert.equal(projected.antes.content[0].data.segments[0].end, "0x0047FFFF");
  assert.doesNotMatch(JSON.stringify(projected.antes), /0x00400000|"answer"/u);
  assert.deepEqual(projected.antes.response.lacunas, [{ rotulo: "Início", modo: "text" }]);
  assert.equal(projected.depois.response.data.blanks[0].answer, "0x00400000");
});

test("ordenação oculta alvos no conteúdo e oferece ordem neutra sem ids nem retornos", () => {
  const unit = orderingUnit();
  assertCatalogUnit(unit);
  const projected = projectAttempt(unit);
  const expectedOrder = unit.response.data.targets.map(({ answer }) => answer);

  assert.equal(
    projected.antes.content[0].data.text,
    "Primeiro  […] ; depois  […] ; por fim  […] ."
  );
  assert.doesNotMatch(JSON.stringify(projected.antes), /alvo-|RETORNO_ORDENACAO|FEEDBACK_ORDENACAO_UNIDADE|targetPath|"feedback"/u);
  assert.equal(projected.antes.response.enunciado, "Ordene as expressões nos campos indicados.");
  assert.deepEqual([...projected.antes.response.ordemInicial].sort(), [...expectedOrder].sort());
  assert.notDeepEqual(projected.antes.response.ordemInicial, expectedOrder);
  assert.deepEqual(projected.depois, { response: unit.response, feedback: unit.feedback });

  const changedMeta = structuredClone(unit);
  changedMeta.response.data.targets.forEach((target, index) => {
    target.id = `id-interno-mutado-${index}`;
    target.feedback = `RETORNO_MUTADO_${index}`;
  });
  changedMeta.feedback[0].data.text = "FEEDBACK_ORDENACAO_UNIDADE mutado.";
  assert.deepEqual(projectAttempt(changedMeta).antes, projected.antes);

  const swappedKey = structuredClone(unit);
  swappedKey.content[0].data.text = "Primeiro Medir o volume; depois Preparar a amostra; por fim Registrar o resultado.";
  swappedKey.response.data.targets[0].answer = "Medir o volume";
  swappedKey.response.data.targets[1].answer = "Preparar a amostra";
  assertCatalogUnit(swappedKey);
  const swappedProjection = projectAttempt(swappedKey);
  assert.deepEqual(swappedProjection.antes, projected.antes, "a ordem exibida não pode depender do gabarito");
  assert.notDeepEqual(swappedProjection.depois, projected.depois);
});

test("tipo fora do catálogo ou versão ausente gera pendência sem perder o depois", () => {
  const unknown = studyUnit({
    title: "Prática futura",
    content: [paragraph("conteudo-futuro", "Texto com SEGREDO_CONTEUDO.")],
    response: {
      id: "resposta-futura",
      package: "aralearn.response.classification",
      version: "1.0.0",
      data: { prompt: "Classifique.", options: ["A", "B"], answerKey: "SEGREDO_RESPOSTA" }
    },
    feedback: [paragraph("feedback-futuro", "FEEDBACK_SEGREDO completo.")]
  });
  const projectedUnknown = projectAttempt(unknown);
  assert.equal(projectedUnknown.antes.title, "Prática futura");
  assert.match(projectedUnknown.antes.pendencia, /catálogo instalado/u);
  assert.equal(Object.hasOwn(projectedUnknown.antes, "response"), false);
  assert.equal(Object.hasOwn(projectedUnknown.antes, "content"), false);
  assert.doesNotMatch(JSON.stringify(projectedUnknown.antes), /SEGREDO_RESPOSTA|SEGREDO_CONTEUDO|FEEDBACK_SEGREDO/u);
  assert.deepEqual(projectedUnknown.depois, { response: unknown.response, feedback: unknown.feedback });

  const wrongVersion = choiceUnit();
  wrongVersion.response.version = "9.0.0";
  const projectedVersion = projectAttempt(wrongVersion);
  assert.match(projectedVersion.antes.pendencia, /fora do catálogo instalado/u);
  assert.equal(Object.hasOwn(projectedVersion.antes, "response"), false);
  assert.deepEqual(projectedVersion.depois, { response: wrongVersion.response, feedback: wrongVersion.feedback });
});

test("alvo inválido de lacuna ou ordenação gera pendência e não vaza o conteúdo bruto", () => {
  const brokenGap = studyUnit({
    title: "Lacuna quebrada",
    content: [paragraph("conteudo-segredo", "O segredo é ALFA_SECRETO.")],
    response: {
      id: "resposta-quebrada",
      package: "aralearn.response.gap",
      version: "1.0.0",
      data: {
        blanks: [{
          id: "lacuna-x",
          targetInstanceId: "recurso-ausente",
          targetPath: "text",
          responseMode: "text",
          answer: "ALFA_SECRETO",
          feedback: "FEEDBACK_X"
        }]
      }
    },
    feedback: [paragraph("feedback-quebrado", "FEEDBACK_QUEBRADO")]
  });
  const projectedGap = projectAttempt(brokenGap);
  assert.match(projectedGap.antes.pendencia, /recurso ausente/u);
  assert.equal(Object.hasOwn(projectedGap.antes, "response"), false);
  assert.equal(Object.hasOwn(projectedGap.antes, "content"), false);
  assert.doesNotMatch(JSON.stringify(projectedGap.antes), /ALFA_SECRETO|FEEDBACK_X|FEEDBACK_QUEBRADO/u);
  assert.deepEqual(projectedGap.depois, { response: brokenGap.response, feedback: brokenGap.feedback });

  const duplicatedTarget = orderingUnit();
  duplicatedTarget.content[0].data.text += " Preparar a amostra novamente.";
  const projectedOrdering = projectAttempt(duplicatedTarget);
  assert.match(projectedOrdering.antes.pendencia, /ocorrência única/u);
  assert.equal(Object.hasOwn(projectedOrdering.antes, "response"), false);
  assert.equal(Object.hasOwn(projectedOrdering.antes, "content"), false);
  assert.doesNotMatch(JSON.stringify(projectedOrdering.antes), /Preparar a amostra|RETORNO_ORDENACAO/u);
  assert.deepEqual(projectedOrdering.depois, { response: duplicatedTarget.response, feedback: duplicatedTarget.feedback });
});
