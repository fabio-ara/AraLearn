import test from "node:test";
import assert from "node:assert/strict";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import { learnerPassState, validateLearnerReading, validateLearnerReport } from "../../src/domain/courseLearnerPass.js";
import { PEDAGOGICAL_AUDIT_DIMENSIONS } from "../../src/domain/coursePedagogicalAudit.js";

const paragraph = (id, text) => ({
  id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text }
});

const contentUnit = (title, blocks, extra = {}) => ({
  title,
  content: blocks.map(([id, text]) => paragraph(id, text)),
  feedback: [],
  response: null,
  ...extra
});

const basisFor = (id, content, { unit = {}, root = {} } = {}) => ({
  targetKind: "study_unit",
  targetId: id,
  studyUnits: [{ id, content, application: { practiceApplications: [] }, ...unit }],
  microsequence: {
    title: "Foco sintético",
    explanation: { title: "Consulta", content: [paragraph("consulta", "Material facultativo sintético.")] }
  },
  planItems: [], dependencies: [], citations: [],
  ...root
});

const projected = (id, content, extra) => {
  const view = projectLearnerView(basisFor(id, content, extra));
  assert.deepEqual(view.limitations, []);
  return view;
};

const target = (ordinal, extra = {}) => ({
  ordinal,
  targetId: "alvo" + ordinal,
  targetKind: "study_unit",
  inScope: true,
  basisHash: "a".repeat(64),
  pathHash: ordinal.toString().padStart(64, "0"),
  reading: null,
  reviewed: false,
  failed: false,
  ...extra
});

const expectInvalidPass = (fn, pattern) => assert.throws(fn, error =>
  error?.code === "invalid_course_learner_pass" && (!pattern || pattern.test(error.message)));

const reportFor = evidenceQuote => ({
  outcome: "consistent",
  findings: [],
  summary: "Leitura confrontada com o retorno sintético.",
  checks: PEDAGOGICAL_AUDIT_DIMENSIONS.map((dimension, index) => ({
    dimension,
    evidence: [evidenceQuote],
    result: "sufficient",
    reason: index % 2 === 0
      ? "O trecho apresentado mostra a ordem das etapas antes da resposta."
      : "A comparação com o retorno confirma a mesma relação entre as etapas."
  }))
});

test("a leitura vem antes do confronto e o parecer só confronta com leitura e trecho citado", () => {
  const unit = contentUnit("Expedição", [["etiqueta", "A etiqueta é conferida antes do envio."]]);
  const reading = {
    trecho: "etiqueta é conferida",
    interpretacao: "A etiqueta é conferida antes do envio.",
    premissa: "A ordem indicada na tela coloca a conferência em primeiro lugar.",
    origem: "tela"
  };
  const readingFinal = {
    trecho: "envio",
    interpretacao: "O envio ocorre depois da conferência.",
    premissa: "A conferência é a etapa anterior ao envio.",
    origem: "tela"
  };
  const lido = target(1, { reading });
  const semLeitura = target(2, { targetId: "confronto" });

  const estadoLeitura = learnerPassState({ targets: [lido, semLeitura], structureComplete: true });
  assert.equal(estadoLeitura.status.etapa, "leitura");
  assert.equal(estadoLeitura.status.posicao, 2);
  assert.deepEqual([estadoLeitura.status.leituras, estadoLeitura.status.revisados], [1, 0]);

  const confronto = learnerPassState({
    targets: [lido, { ...semLeitura, reading: readingFinal }], structureComplete: true
  });
  assert.equal(confronto.status.etapa, "confronto");
  assert.equal(confronto.status.posicao, 1);

  const falha = learnerPassState({
    targets: [{ ...lido, failed: true }, { ...semLeitura, reading: readingFinal }], structureComplete: true
  });
  assert.equal(falha.status.etapa, "correcao");
  assert.equal(falha.status.posicao, 1);

  const basis = basisFor("envio", unit);
  const report = reportFor("A etiqueta é conferida antes do envio.");
  expectInvalidPass(() => validateLearnerReport(report, "A etiqueta é conferida antes do envio.", null, basis));
  expectInvalidPass(() => validateLearnerReport(
    report, "A conferência antecede o envio.", reading, basis
  ), /confronto/iu);
  assert.doesNotThrow(() => validateLearnerReport(
    report, "O confronto confirma que a 'etiqueta é conferida' antes do envio.", reading, basis
  ));
});

test("pre_requisito exige declaração do mapa e recusa apoio ausente ou vindo só da tela", () => {
  const unit = contentUnit("Receita", [["massa", "A farinha é peneirada antes de entrar na massa."]]);
  const view = projected("receita", unit);
  const audience = ["Estudantes que já peneiraram ingredientes secos."];
  const reading = {
    trecho: "peneirada antes",
    interpretacao: "A peneiração precede a entrada da farinha na massa.",
    premissa: "A regra da receita exige peneirar antes de misturar.",
    origem: "pre_requisito",
    apoio: "já peneiraram ingredientes secos"
  };
  const alvo = target(1, { targetId: "receita" });

  assert.doesNotThrow(() => validateLearnerReading(reading, alvo, [alvo], view, null, audience));
  expectInvalidPass(() => validateLearnerReading(reading, alvo, [alvo], view, null, audience[0]));
  expectInvalidPass(() => validateLearnerReading(reading, alvo, [alvo], view, null, []));
  const semApoio = { ...reading };
  delete semApoio.apoio;
  expectInvalidPass(() => validateLearnerReading(semApoio, alvo, [alvo], view, null, audience));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, apoio: "farinha" }, alvo, [alvo], view, null, audience
  ));
  expectInvalidPass(() => validateLearnerReading(reading, alvo, [alvo], view, null, null));
  assert.doesNotThrow(() => validateLearnerReport(
    reportFor("A farinha é peneirada antes de entrar na massa."),
    "A regra prévia confirma que a farinha é 'peneirada antes' de entrar na massa.",
    reading,
    basisFor("receita", unit)
  ));
});

test("tela com atividade aceita apoio do ensino e recusa regra só na alternativa ou no comentário", () => {
  const activityUnit = contentUnit("Expedição", [
    ["regra", "A etiqueta é conferida antes da expedição."],
    ["lote", "O lote reúne cinco caixas."]
  ], {
    feedback: [paragraph("retorno", "Comentário posterior: a etiqueta só é liberada após a conferência.")],
    response: {
      id: "resposta-lote",
      package: "aralearn.response.gap",
      version: "1.0.0",
      data: {
        prompt: "Informe a quantidade do lote.",
        blanks: [{
          id: "lacuna-caixas",
          targetInstanceId: "lote",
          targetPath: "text:cor",
          answer: "cinco",
          distractors: ["A regra diz que a expedição vem antes da conferência."],
          responseMode: "choice"
        }]
      }
    }
  });
  const view = projected("atividade", activityUnit);
  assert.ok(view.screen.atividade);
  const projectedText = JSON.stringify(view.screen);
  assert.match(projectedText, /expedição vem antes da conferência/u);
  assert.doesNotMatch(projectedText, /Comentário posterior/u);

  const reading = {
    trecho: "etiqueta é conferida",
    interpretacao: "A conferência da etiqueta acontece antes da expedição.",
    premissa: "A tela apresenta a conferência como etapa prévia à expedição.",
    origem: "tela",
    apoio: "A etiqueta é conferida antes da expedição."
  };
  const alvo = target(1, { targetId: "atividade" });

  assert.doesNotThrow(() => validateLearnerReading(reading, alvo, [alvo], view));
  const semApoio = { ...reading };
  delete semApoio.apoio;
  expectInvalidPass(() => validateLearnerReading(semApoio, alvo, [alvo], view));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, apoio: "expedição vem antes da conferência" }, alvo, [alvo], view
  ));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, apoio: "a etiqueta só é liberada após a conferência" }, alvo, [alvo], view
  ));

  const theoryView = projected("teoria", contentUnit("Teoria", [["regra", "A etiqueta é conferida antes."]]));
  expectInvalidPass(() => validateLearnerReading(reading, alvo, [alvo], theoryView));
});

test("percurso exige apoio da tela anterior e posição anterior, e o confronto precisa citar o trecho", () => {
  const anterior = projected("anterior", contentUnit("Pesagem", [
    ["massa", "A balança mede a massa antes da mistura."]
  ]));
  const atualUnit = contentUnit("Mistura", [["processo", "A mistura ocorre após a pesagem."]]);
  const atual = projected("atual", atualUnit);
  const alvoAtual = target(2, { targetId: "atual" });
  const alvoAnterior = target(1, { targetId: "anterior" });
  const reading = {
    trecho: "após a pesagem",
    interpretacao: "A mistura entra depois da pesagem.",
    premissa: "A balança fornece a massa antes de ocorrer a mistura.",
    origem: "percurso",
    posicao: 1,
    apoio: "A balança mede a massa"
  };

  assert.doesNotThrow(() => validateLearnerReading(
    reading, alvoAtual, [alvoAnterior, alvoAtual], atual, anterior
  ));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, apoio: "A mistura ocorre após a pesagem." },
    alvoAtual, [alvoAnterior, alvoAtual], atual, anterior
  ));
  expectInvalidPass(() => validateLearnerReading(
    reading, alvoAtual, [alvoAnterior, alvoAtual], atual,
    { screen: {}, limitations: ["Projeção parcial."] }
  ));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, posicao: 2 }, alvoAtual, [alvoAnterior, alvoAtual], atual, anterior
  ));
  const alvoExplicacao = target(1, { targetId: "explica", targetKind: "microsequence_explanation" });
  expectInvalidPass(() => validateLearnerReading(
    reading, alvoAtual, [alvoExplicacao, alvoAtual], atual, anterior
  ));
  const semApoio = { ...reading };
  delete semApoio.apoio;
  expectInvalidPass(() => validateLearnerReading(
    semApoio, alvoAtual, [alvoAnterior, alvoAtual], atual, anterior
  ));
  const retomado = { ...alvoAnterior, reading: { trecho: "massa", interpretacao: reading.interpretacao,
    premissa: reading.premissa, origem: "tela" } };
  assert.doesNotThrow(() => validateLearnerReading(
    reading, alvoAtual, [retomado, alvoAtual], atual, anterior
  ));

  const basisAtual = basisFor("atual", atualUnit);
  const report = reportFor("A mistura ocorre após a pesagem.");
  expectInvalidPass(() => validateLearnerReport(
    report, "A mistura depende da balança.", reading, basisAtual
  ), /confronto/iu);
  expectInvalidPass(() => validateLearnerReport(
    report, reading.trecho, reading, basisAtual
  ), /confronto/iu);
  assert.doesNotThrow(() => validateLearnerReport(
    report,
    "O retorno confirma que a mistura acontece 'após a pesagem', como indica a balança.",
    reading,
    basisAtual
  ));
});

test("sondagem exige tentativa configurada antes da explicação e retomada posterior", () => {
  const unitContent = contentUnit("Sondagem", [
    ["planta", "A planta do circuito elétrico."],
    ["tensao", "A tensão é de doze volts."]
  ], {
    feedback: [paragraph("retorno-sondagem", "Retome a relação entre tensão e corrente.")],
    response: {
      id: "resposta-tensao",
      package: "aralearn.response.gap",
      version: "1.0.0",
      data: {
        prompt: "Qual é a tensão indicada?",
        blanks: [{
          id: "lacuna-tensao",
          targetInstanceId: "tensao",
          targetPath: "text:cor",
          answer: "doze",
          distractors: ["vinte"],
          responseMode: "choice"
        }]
      }
    }
  });
  const design = value => ({
    design: { parameters: [{ parameterId: "practice_position", value }] }
  });
  const before = { parameters: [{ parameterId: "practice_position", value: "before_explanation" }] };
  const basisSonda = basisFor("sonda", unitContent, { unit: { design: before } });
  const viewSonda = projectLearnerView(basisSonda);
  assert.deepEqual(viewSonda.limitations, []);
  assert.ok(viewSonda.screen.atividade);

  const alvoSonda = target(1, { targetId: "sonda" });
  const retomada = target(2, { targetId: "retomada" });
  const reading = {
    trecho: "planta do circuito",
    interpretacao: "A tensão será estudada depois desta tentativa inicial.",
    premissa: "A planta antecipa a medição que a explicação retomará.",
    origem: "sondagem",
    posicao: 2
  };

  assert.doesNotThrow(() => validateLearnerReading(
    reading, alvoSonda, [alvoSonda, retomada], viewSonda
  ));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, posicao: 1 }, alvoSonda, [alvoSonda, retomada], viewSonda
  ));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, posicao: 3 }, alvoSonda, [alvoSonda, retomada], viewSonda
  ));
  const retomadaExplicacao = target(2, { targetId: "exp", targetKind: "microsequence_explanation" });
  expectInvalidPass(() => validateLearnerReading(
    reading, alvoSonda, [alvoSonda, retomadaExplicacao], viewSonda
  ));
  const semPosicao = { ...reading };
  delete semPosicao.posicao;
  expectInvalidPass(() => validateLearnerReading(
    semPosicao, alvoSonda, [alvoSonda, retomada], viewSonda
  ));
  expectInvalidPass(() => validateLearnerReading(
    { ...reading, apoio: "A planta do circuito elétrico." }, alvoSonda, [alvoSonda, retomada], viewSonda
  ));

  const evidence = "A planta do circuito elétrico.";
  const sondagem = () => {
    const result = reportFor(evidence);
    result.checks.find(check => check.dimension === "feedback").evidence = ["Retome a relação entre tensão e corrente."];
    return result;
  };
  const comparison = "A tentativa inicial parte da 'planta do circuito' e será retomada na explicação seguinte.";
  assert.doesNotThrow(() => validateLearnerReport(
    sondagem(), comparison, reading, basisSonda
  ));
  const basisDepois = basisFor("sonda", unitContent, { unit: design("before_and_after") });
  assert.doesNotThrow(() => validateLearnerReport(
    sondagem(), comparison, reading, basisDepois
  ));

  expectInvalidPass(() => validateLearnerReport(
    sondagem(), comparison, reading, basisFor("sonda", unitContent)
  ), /sondagem/iu);
  expectInvalidPass(() => validateLearnerReport(
    sondagem(), comparison, reading,
    basisFor("sonda", unitContent, { unit: { design: { parameters: [] } } })
  ), /sondagem/iu);
  expectInvalidPass(() => validateLearnerReport(
    sondagem(), comparison, reading,
    basisFor("sonda", unitContent, { unit: design("after_explanation") })
  ), /sondagem/iu);

  const semResposta = contentUnit("Sondagem", [["planta", evidence]], {
    feedback: [paragraph("retorno-sondagem", "Retome a relação entre tensão e corrente.")]
  });
  expectInvalidPass(() => validateLearnerReport(
    reportFor(evidence), comparison, reading,
    basisFor("sonda", semResposta, { unit: { design: before } })
  ), /sondagem/iu);
  assert.throws(() => validateLearnerReport(
    sondagem(), comparison, reading,
    basisFor("sonda", unitContent, {
      unit: { design: before }, root: { targetKind: "microsequence_explanation" }
    })
  ), error => error.code === "invalid_pedagogical_audit" && /própria Explicação|capítulo/iu.test(error.message));
});

test("um total registrado admite duas histórias e a lacuna assumida impede parecer positivo", () => {
  const text = "O boletim informa o total de 14 acessos no dia.";
  const content = contentUnit("Visitantes", [["linha", text]], {
    feedback: [paragraph("resposta", "Neste exemplo, cada pessoa acessou uma única vez.")]
  });
  const id = "acessos";
  const view = projected(id, content);
  const first = target(1, { targetId: id });
  const reading = {
    trecho: "14 acessos", origem: "lacuna",
    interpretacao: "Uma pessoa poderia acessar 14 vezes ou 14 pessoas poderiam acessar uma vez cada.",
    premissa: "Para contar 14 pessoas eu teria de saber que cada uma acessou uma única vez."
  };
  const report = reportFor(text);
  for (const check of report.checks) {
    check.reason = "sufficiency" === check.dimension
      ? "A relação de um acesso por visitante precisa estar no enunciado para sustentar essa resposta."
      : "O boletim conta acessos e a interpretação precisa explicar como se passa dos acessos aos visitantes.";
  }
  assert.doesNotMatch(JSON.stringify(view.screen), /única vez/u);
  assert.doesNotThrow(() => validateLearnerReading(reading, first, [first], view));
  expectInvalidPass(() => validateLearnerReport(report,
    "Os 14 acessos não informam quantas pessoas distintas entraram.", reading, basisFor(id, content)), /lacuna/iu);

  const fixed = contentUnit("Visitantes", [["linha", text], ["limite", "Cada visitante acessou uma única vez."]]);
  const revised = { ...reading, origem: "tela", trecho: "Cada visitante acessou uma única vez.",
    premissa: "Cada visitante gerou um só acesso.", interpretacao: "Houve 14 visitantes." };
  assert.doesNotThrow(() => validateLearnerReading(revised, first, [first], projected(id, fixed)));
  report.checks.find(c => c.dimension === "sufficiency").evidence = [text, revised.trecho];
  assert.doesNotThrow(() => validateLearnerReport(report,
    "Cada visitante acessou uma única vez. Os 14 acessos correspondem a 14 visitantes.",
    revised, basisFor(id, fixed)));
});
