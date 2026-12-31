import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { choiceResponsePackage } from "../../src/resources/packages/choice-response/index.js";
import { projectPedagogicalAudit, PEDAGOGICAL_AUDIT_DIMENSIONS } from "../../src/domain/coursePedagogicalAudit.js";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import { learnerPassState, prepareLearnerReport, validateLearnerReading, validateLearnerReport } from "../../src/domain/courseLearnerPass.js";
import { courseAuthoringGuidanceForCall, COURSE_AUTHORING_DELIVERY_CORE } from
  "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";

const paragraph = text => ({ id: "secret-para", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });
const content = { title: "Uma fila de impressão", content: [paragraph("O arquivo azul chegou antes do verde.")],
  feedback: [paragraph("Retorno confidencial.")], response: null };
const basis = unit => ({ targetKind: "study_unit", targetId: "secret-unit",
  studyUnits: [{ id: "secret-unit", content: unit, application: { practiceApplications: [] } }],
  microsequence: { title: "Impressão na escola", goal: "Objetivo interno", explanation: { title: "Consulta", content: [paragraph("Material facultativo.")] } },
  planItems: [], dependencies: [], citations: [] });
const screen = unit => projectLearnerView(basis(unit)).screen;
const reading = { trecho: "arquivo azul", interpretacao: "O arquivo verde chegou em segundo lugar.",
  premissa: "A palavra antes situa a chegada do azul em relação à do verde.", origem: "tela" };
const target = (ordinal, extra = {}) => ({ ordinal, targetId: "u" + ordinal, targetKind: "study_unit", inScope: true,
  basisHash: "a".repeat(64), pathHash: ordinal.toString().padStart(64, "0"), reading: null, reviewed: false, failed: false, ...extra });

test("a leitura cobre as representações do catálogo e recusa as desconhecidas sem exibir o original", async () => {
  const fixture = JSON.parse(await readFile(new URL("../../supabase/fixtures/catalog/aralearn-catalogo-recursos-course.json", import.meta.url)));
  const units = fixture.courses[0].modules.flatMap(m => m.lessons.flatMap(l => l.microsequences.flatMap(q => q.studyUnits)));
  assert.ok(units.length >= 68);
  for (const unit of units) {
    const view = projectLearnerView(basis(unit));
    assert.deepEqual(view.limitations, [], unit.title);
    assert.doesNotMatch(JSON.stringify(view.screen), /"(answerIds|answer|acceptedAnswers|feedback|id|targetPath|misconceptionId)":/u);
  }
  const unknown = projectLearnerView(basis({ ...content, content: [{ ...paragraph("Não exibir"), package: "missing" }] }));
  assert.ok(unknown.limitations.length);
  assert.deepEqual(unknown.screen, {});
});

test("a próxima tela não antecipa consulta, alternativa correta, respostas ocultas ou tela seguinte", () => {
  const projected = basis(content);
  projected.studyUnits.push({ id: "future", content: { title: "A solução é verde" } });
  assert.equal(projectLearnerView(projected).screen.cabecalho, projected.microsequence.title);
  assert.doesNotMatch(JSON.stringify(projectLearnerView(projected)), /secret|interno|confidencial|facultativo|solução/u);
  const gap = { id: "secret-response", package: "aralearn.response.gap", version: "1.0.0",
    data: { blanks: [{ id: "secret-azul", targetInstanceId: "secret-para", targetPath: "text:cor",
      answer: "azul", acceptedAnswers: ["royal"], feedback: "confidencial", responseMode: "text" }] } };
  const blank = screen({ ...content, response: gap });
  assert.match(blank.conteudo[0].texto, /arquivo.*…/u);
  assert.doesNotMatch(JSON.stringify(blank), /azul|royal|secret|confidencial/u);
  Object.assign(gap.data.blanks[0], { responseMode: "choice", distractors: ["amarelo"] });
  const conditional = screen({ ...content, response: gap });
  assert.deepEqual([...conditional.atividade.lacunas[0].aoAbrir].sort(), ["amarelo", "azul"]);
  assert.doesNotMatch(JSON.stringify(conditional), /royal|secret|confidencial/u);
  const ordering = screen({ ...content, response: { id: "secret-order", package: "aralearn.response.ordering", version: "3.0.0",
    data: { targets: ["azul", "verde"].map((answer, index) => ({ id: "secret" + index, answer,
      targetInstanceId: "secret-para", targetPath: "text:pos" + index })) } } });
  assert.deepEqual(ordering.atividade.ordemInicial, ["verde", "azul"]);
  assert.doesNotMatch(JSON.stringify(ordering.conteudo), /azul|verde/u);
});

test("a prévia e a leitura conservam os parágrafos sem revelar a lacuna", () => {
  const b = basis({ ...content, content: [paragraph("Qual chegou antes?\n\nO arquivo azul chegou primeiro.")] });
  const readingText = () => projectLearnerView(b).screen.conteudo[0].texto;
  const previewText = () => projectPedagogicalAudit(b).units[0].observation.studentContent[0].text;
  assert.equal(readingText(), b.studyUnits[0].content.content[0].data.text);
  assert.equal(previewText(), readingText());
  b.studyUnits[0].content.response = { id: "cor", package: "aralearn.response.gap", version: "1.0.0",
    data: { blanks: [{ id: "qual", targetInstanceId: "secret-para", targetPath: "text:cor",
      answer: "azul", responseMode: "text" }] } };
  assert.doesNotMatch(readingText(), /azul/u);
  assert.equal(readingText(), "Qual chegou antes?\n\nO arquivo […] chegou primeiro.");
  assert.equal(previewText(), readingText());
});

test("uma pista no cabeçalho ou no título é visível, mas não serve de regra ensinada nem bloqueia a gravação", () => {
  const b = basis({ ...content, response: { id: "cor", package: "aralearn.response.gap", version: "1.0.0",
    data: { blanks: [{ id: "qual", targetInstanceId: "secret-para", targetPath: "text:cor",
      answer: "azul", acceptedAnswers: ["anil"], responseMode: "text" }] } } });
  const hint = () => projectPedagogicalAudit(b).units[0].observation.targets[0].answerAppearsInStudentText;
  assert.equal(hint(), false);
  b.microsequence.title = "O arquivo azul chegou primeiro";
  assert.equal(hint(), true);
  const view = projectLearnerView(b);
  assert.equal(view.screen.cabecalho, b.microsequence.title);
  assert.doesNotMatch(JSON.stringify(view.screen.conteudo), /azul|anil/u);
  assert.deepEqual(projectPedagogicalAudit(b).units[0].issues, []);
  const attempt = { ...reading, trecho: "arquivo azul", apoio: "chegou antes" };
  const step = target(1);
  validateLearnerReading(attempt, step, [step], view);
  assert.throws(() => validateLearnerReading({ ...attempt, apoio: "arquivo azul" }, step, [step], view),
    { code: "invalid_course_learner_pass" });
  b.microsequence.title = "Impressão";
  b.studyUnits[0].content.title = "O arquivo anil";
  assert.equal(hint(), true);
});

test("o leitor e a revisão mostram a instrução de seleção uma vez, sem gabarito nem comentário", () => {
  for (const [selectionMode, selectionCriterion, instruction] of [
    ["multiple", "correct", "Selecione todas as alternativas corretas."],
    ["single", "best", "Selecione a melhor alternativa."],
    ["single", "correct", ""]
  ]) {
    for (const suffix of new Set(["", instruction])) {
      const data = { question: ("Que arquivo imprimir? " + suffix).trim(), selectionMode, selectionCriterion,
        options: [{ id: "um", text: "Azul", feedback: "Retorno confidencial." }, { id: "dois", text: "Verde" }],
        answerIds: ["um"] };
      const view = screen({ ...content, response: { id: "escolha", package: "aralearn.response.choice",
        version: "1.0.0", data } });
      const html = choiceResponsePackage.render(data);
      assert.equal(view.atividade.instrucao ?? "", suffix ? "" : instruction);
      if (instruction) assert.equal(html.split(instruction).length, 2);
      else assert.doesNotMatch(html, /multiple-choice-instruction/u);
      assert.doesNotMatch(JSON.stringify(view), /confidencial|answerIds|feedback/u);
    }
  }
});

test("a cobertura inclui a consulta e distingue estrutura, leitura, confronto, falha e foco", () => {
  const done = target(1, { reading, reviewed: true });
  const support = target(2, { targetKind: "microsequence_explanation" });
  const stage = (targets, structureComplete = true) => learnerPassState({ targets, structureComplete }).status.etapa;
  assert.equal(stage([]), "montagem");
  assert.equal(stage([done], false), "montagem");
  assert.equal(stage([done, support]), "leitura");
  assert.equal(stage([done, { ...support, reading }]), "confronto");
  assert.equal(stage([done, { ...support, reading, failed: true }]), "correcao");
  assert.equal(stage([done, { ...support, reading, reviewed: true }]), "concluida");
  assert.equal(stage([done, { ...support, inScope: false }]), "concluida");
  assert.throws(() => stage([done, done]));
  assert.throws(() => stage([target(1, { reviewed: true })]));
});

test("a regra ausente, o apoio opcional e a citação isolada não sustentam conclusão", () => {
  const view = projectLearnerView(basis(content));
  const a = target(1, { targetKind: "microsequence_explanation", reading });
  const b = target(2);
  for (const bad of [{ ...reading, trecho: "confidencial" }, { ...reading, interpretacao: reading.trecho },
    { ...reading, origem: "percurso", posicao: 1, apoio: "arquivo azul" },
    { ...reading, origem: "percurso", posicao: 2, apoio: "arquivo azul" }]) {
    assert.throws(() => validateLearnerReading(bad, b, [a, b], view, view), { code: "invalid_course_learner_pass" });
  }
  const report = { outcome: "consistent", findings: [], summary: "O azul precede o verde.",
    checks: PEDAGOGICAL_AUDIT_DIMENSIONS.map(dimension => ({ dimension, evidence: ["arquivo azul"],
      result: "sufficient", reason: "A posição do azul é indicada pela palavra antes." })) };
  assert.throws(() => validateLearnerReport(report, reading.trecho, reading, basis(content)));
  assert.throws(() => validateLearnerReport(report, "O arquivo azul precede o verde.",
    { ...reading, origem: "lacuna" }, basis(content)), /lacuna/u);
  assert.throws(() => validateLearnerReport(report, "O arquivo azul precede o verde.",
    reading, basis(content)), /mesma justificativa/u);
  report.checks[0].reason = "A ordem de chegada permite identificar qual arquivo entra primeiro na fila.";
  assert.throws(() => validateLearnerReport(report, "O arquivo azul precede o verde.",
    { ...reading, origem: "sondagem", posicao: 2 }, basis(content)), /sondagem/u);
});

test("duas telas podem ensinar a mesma relação, mas cada citação precisa estar no seu alvo", () => {
  const conclusion = { ...reading, interpretacao: "O arquivo verde chegou depois do azul." };
  const previous = target(1, { reading: conclusion });
  const next = target(2);
  const view = projectLearnerView(basis({ ...content,
    content: [paragraph("Antes do verde, chegou o arquivo de cor azul.")] }));
  const check = trecho => validateLearnerReading({ ...conclusion, trecho }, next, [previous, next], view);
  assert.doesNotThrow(() => check("Antes do verde"));
  assert.throws(() => check(reading.trecho), { code: "invalid_course_learner_pass" });
});

test("a Explicação não pode tomar emprestada a premissa de uma unidade", () => {
  const b = { ...basis(content), targetKind: "microsequence_explanation", targetId: "guia" };
  const first = target(1);
  const ref = target(2, { targetKind: b.targetKind, targetId: b.targetId });
  const steps = [first, ref, target(3)];
  const view = projectLearnerView(b);
  const previous = projectLearnerView(basis(content));
  const attempt = { ...reading, trecho: "Material facultativo" };
  const check = fields => validateLearnerReading({ ...attempt, ...fields }, ref, steps, view, previous, ["Ordem de chegada"]);
  assert.throws(() => check({ origem: "percurso", posicao: 1, apoio: "arquivo azul" }), { code: "invalid_course_learner_pass" });
  assert.throws(() => check({ origem: "sondagem", posicao: 3 }), { code: "invalid_course_learner_pass" });
  check({ origem: "lacuna" });
  check({ origem: "pre_requisito", apoio: "Ordem de chegada" });
  check({ origem: "tela" });
  // A sequência prática pode continuar a ensinar com base nas unidades anteriores.
  validateLearnerReading({ ...reading, origem: "percurso", posicao: 1, apoio: "arquivo azul" },
    steps[2], steps, previous, previous);
});

test("a suficiência da Explicação exige um trecho do capítulo mesmo no parecer compacto", () => {
  const b = { ...basis(content), targetKind: "microsequence_explanation", targetId: "guia" };
  const attempt = { ...reading, trecho: "Material facultativo" };
  const comparison = "Material facultativo é o trecho da consulta. A ordem das cores só consta da unidade.";
  const prepare = evidence => prepareLearnerReport({ outcome: "consistent", verified: true, evidence },
    comparison, attempt, b);
  assert.throws(() => prepare(["arquivo azul"]), { code: "invalid_pedagogical_audit" });
  const issue = prepareLearnerReport({ outcome: "needs_attention",
    findings: [{ dimension: "sufficiency", reason: "Falta indicar a ordem de chegada." }] },
    comparison, { ...attempt, origem: "lacuna" }, b);
  assert.equal(issue.outcome, "needs_attention");
  b.microsequence.explanation.content = [paragraph("O arquivo azul chegou antes do verde. Foi o primeiro a chegar.")];
  const good = prepareLearnerReport({ outcome: "consistent", verified: true },
    "O arquivo azul chegou antes do verde. A ordem é explícita.", reading, b);
  assert.equal(good.outcome, "consistent");
  good.checks.find(check => check.dimension === "sufficiency").evidence = ["Retorno confidencial."];
  good.checks[0].reason = "A posição indica qual arquivo imprimir primeiro.";
  assert.throws(() => validateLearnerReport(good, good.summary, reading, b), { code: "invalid_pedagogical_audit" });
});

test("campos internos sem projeção e títulos não substituem o conteúdo apresentado", () => {
  const invalid = { ...paragraph("Dado interno"), package: "aralearn.resource.inexistente" };
  const b = { ...basis(content), targetKind: "microsequence_explanation", targetId: "guia" };
  b.microsequence.explanation.content = [invalid];
  const approve = (targetBasis, quote) => prepareLearnerReport(
    { outcome: "consistent", verified: true, evidence: [quote] },
    quote + ". A ordem está indicada no texto.",
    { ...reading, trecho: quote }, targetBasis);
  assert.throws(() => approve(b, "Dado interno"), { code: "invalid_pedagogical_audit" });
  const blank = basis({ ...content, content: [], feedback: [] });
  assert.throws(() => approve(blank, content.title), { code: "invalid_pedagogical_audit" });
  const unknown = basis({ ...content, response: { id: "r", package: "missing", version: "1.0.0", data: {} } });
  assert.throws(() => approve(unknown, "arquivo azul"), { code: "invalid_pedagogical_audit" });
  assert.equal(approve(basis(content), "arquivo azul").outcome, "consistent");
});

test("o núcleo e os guias pedem criação com revisão sem engessar o público", () => {
  for (const task of ["criar_curso", "retomar_curso", "preparar_materializacao", "materializar_parte"]) {
    const guide = courseAuthoringGuidanceForCall(task);
    assert.ok(COURSE_AUTHORING_DELIVERY_CORE.every(line => guide.instructions.includes(line)));
    assert.match(guide.instructions.join(" "), /preparar_revisao.*percurso:true/u);
  }
  for (const task of ["materializar_parte", "preparar_revisao", "registrar_inspecao", "aplicar_correcoes"]) {
    assert.match(courseAuthoringGuidanceForCall(task).instructions.join(" "), /antes de ver a resposta.*auditoria:true.*cada retorno.*revisão humana/u);
  }
});

function compactReportFixture() {
  const paragraph = text => ({ id: "secret-para", package: "aralearn.resource.paragraph",
    version: "1.0.0", data: { text } });
  const targetContent = { title: "Uma fila de impressão",
    content: [paragraph("O arquivo azul chegou antes do verde.")],
    feedback: [paragraph("Retorno confidencial.")], response: null };
  return {
    basis: {
      targetKind: "study_unit", targetId: "secret-unit",
      studyUnits: [{ id: "secret-unit", content: targetContent, application: { practiceApplications: [] } }],
      microsequence: { title: "Impressão na escola", goal: "Objetivo interno",
        explanation: { title: "Consulta", content: [paragraph("Material facultativo.")] } },
      planItems: [], dependencies: [], citations: []
    },
    reading: {
      trecho: "arquivo azul",
      interpretacao: "O arquivo verde chegou em segundo lugar.",
      premissa: "A palavra antes situa a chegada do azul em relação à do verde.",
      origem: "tela"
    },
    comparison: "O arquivo azul precede o verde na fila de impressão."
  };
}

const invalidCompactReport = { code: "invalid_course_learner_pass" };

test("o parecer enxuto rejeita silêncio e só aceita consistência positiva explícita", () => {
  const { basis, reading, comparison } = compactReportFixture();

  assert.throws(() => prepareLearnerReport(
    { outcome: "consistent" }, comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "consistent", verified: false }, comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "confirmed", verified: true }, comparison, reading, basis), invalidCompactReport);

  const positive = prepareLearnerReport(
    { outcome: "consistent", verified: true }, comparison, reading, basis);
  assert.equal(positive.outcome, "consistent");
  assert.equal(positive.summary, comparison);
  assert.equal(positive.checks.length, PEDAGOGICAL_AUDIT_DIMENSIONS.length);
  assert.ok(positive.checks.every(({ result }) =>
    result === "sufficient" || result === "not_applicable"));

  const confirmed = prepareLearnerReport(
    { outcome: "consistent", verified: true, evidence: ["arquivo azul"] },
    comparison, reading, basis);
  assert.equal(confirmed.outcome, "consistent");
});

test("o parecer enxuto aceita achados negativos, rejeita hipótese errada e confere evidências", () => {
  const { basis, reading, comparison } = compactReportFixture();
  const dimension = PEDAGOGICAL_AUDIT_DIMENSIONS.find(item =>
    item !== "evidence" && item !== "feedback") ?? PEDAGOGICAL_AUDIT_DIMENSIONS[0];
  const finding = { dimension, reason: "A relação de ordem ainda não foi explicitada.",
    evidence: ["arquivo azul"] };

  const negative = prepareLearnerReport(
    { outcome: "needs_attention", findings: [finding] }, comparison, reading, basis);
  assert.equal(negative.outcome, "needs_attention");
  assert.match(negative.findings[0], /relação de ordem/u);
  assert.equal(negative.checks.find(check => check.dimension === dimension).result,
    "insufficient");

  assert.throws(() => prepareLearnerReport(
    { outcome: "needs_attention", findings: [{ ...finding, evidence: ["promessa inexistente"] }] },
    comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "needs_attention", findings: [{ ...finding, evidence: [] }] },
    comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "needs_attention", findings: [finding], verified: true },
    comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "consistent", verified: true, findings: [finding] },
    comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "consistent", verified: true, evidence: [] },
    comparison, reading, basis), invalidCompactReport);
  assert.throws(() => prepareLearnerReport(
    { outcome: "consistent", verified: true }, comparison,
    { ...reading, origem: "lacuna" }, basis), invalidCompactReport);
});

test("a leitura mantém a indentação de programas nos dois percursos", () => {
  const text = "def dobro(n):\n    return n * 2\n\nx = dobro(4)";
  const example = { ...content, content: [paragraph(text)] };
  const unit = projectLearnerView(basis(example));
  const chapter = projectLearnerView({ targetKind: "microsequence_explanation", microsequence: { explanation: example } });
  for (const view of [unit, chapter]) assert.equal(view.screen.conteudo[0].texto, text);
});

test("uma conclusão de conjunto indica a tarefa e o retorno da mesma prática sem simular seis justificativas", () => {
  const practice = (id, question, feedback) => ({ id, content: { ...content, id, role: "practice",
    content: [paragraph(question)], response: { id: "r", package: "aralearn.response.choice", version: "1.0.0",
      data: { question, selectionMode: "single", selectionCriterion: "correct", answerIds: ["a"],
        options: [{ id: "a", text: "Azul", feedback }, { id: "b", text: "Verde" }] } },
    feedback: [paragraph(feedback)] }, application: { practiceApplications: [] } });
  const b = { ...basis(content), targetKind: "microsequence_explanation", targetId: "guia",
    studyUnits: [practice("a", "Qual chegou às oito?", "O horário do azul é anterior."),
      practice("b", "Qual ocupa a impressora?", "O azul ainda está em impressão.")] };
  const trecho = "Material facultativo";
  const confronto = "Material facultativo desenvolve a relação entre a chegada e a ordem de impressão.";
  const approve = evidence => prepareLearnerReport({ outcome: "consistent", verified: true, ...(evidence && { evidence }) },
    confronto, { ...reading, trecho }, b);
  assert.throws(() => approve(), /tarefa e o retorno/u);
  assert.throws(() => approve([trecho]), /evidence/u);
  assert.throws(() => approve([trecho, "Qual chegou às oito?", "O azul ainda está em impressão."]), /mesma prática/u);
  const evidence = [trecho, "Qual chegou às oito?", "O horário do azul é anterior."];
  const report = approve(evidence);
  assert.equal(report.summary, confronto);
  assert.ok(report.checks.every(check => check.reason.includes("conjunto") && !check.reason.includes(confronto)));
  b.studyUnits[1].content.feedback = [paragraph(evidence[2])];
  assert.doesNotThrow(() => approve([trecho, "Qual ocupa a impressora?", evidence[2]]));
});

test("a confirmação exige ocorrência localizada e âncora vigente do vínculo citado", () => {
  const b = basis(content);
  const anchor = { status: "active", verificationExcerpt: "O arquivo azul chegou antes." };
  const occurrence = { slot: "content", resourceId: "secret-para", path: "text", quote: reading.trecho, prefix: null, suffix: null };
  b.citations = [{ targetKind: "study_unit", targetId: b.targetId, links: [{
    relation: "supported_by", source: { status: "active" }, anchors: [anchor], occurrences: [occurrence] }] }];
  const approve = () => prepareLearnerReport({ outcome: "consistent", verified: true },
    "O arquivo azul chegou antes do verde, conforme o horário registrado.", reading, b);
  assert.doesNotThrow(approve);
  anchor.needsReverification = true;
  assert.throws(approve, /âncoras/u);
  anchor.needsReverification = false;
  occurrence.resourceId = "outra-passagem";
  assert.throws(approve, /ocorrência/u);
});

test("a leitura composta continua localizável no confronto e só na mesma projeção", () => {
  const table = { id: "card", package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["Loja", "Lotes"], rows: [["Azul", "dois"], ["Cinza", "dois"]],
      legend: "Cada lote pesa uma tonelada.", note: "A última coluna conta lotes." } };
  const unit = { ...content, content: [table, paragraph("A loja azul abriu ontem.")] };
  const data = basis(unit);
  data.studyUnits.push({ id: "outra", content: { ...content, content: [paragraph("Da outra filial.")] } });
  const failure = { outcome: "needs_attention", findings: [{ dimension: "alignment", reason: "Falta indicar o mês." }] };
  const report = trecho => prepareLearnerReport(failure, "Falta a data em " + trecho, { ...reading, trecho }, data);
  for (const trecho of ["Azul. dois. Cinza. dois", "pesa uma tonelada.. A última", "conta lotes. A loja", "abriu ontem"]) {
    validateLearnerReading({ ...reading, trecho }, target(1), [], projectLearnerView(data));
    const result = report(trecho);
    assert.equal(result.outcome, "needs_attention");
    assert.ok(result.summary.includes(trecho));
    const expected = {
      "Azul. dois. Cinza. dois": ["azul", "dois", "cinza", "dois"],
      "pesa uma tonelada.. A última": ["pesa uma tonelada.", "a última"],
      "conta lotes. A loja": ["conta lotes.", "a loja"]
    };
    assert.deepEqual(result.checks[0].evidence, expected[trecho] ?? [trecho]);
  }
  for (const bad of ["Da outra filial", "Objetivo interno", "Retorno confidencial", "Material facultativo", "Azul. três"]) {
    assert.throws(() => report(bad), { code: "invalid_pedagogical_audit" });
  }
  table.data.note = "Outra ressalva.";
  assert.throws(() => report("pesa uma tonelada.. A última"));
});

test("o achado continua negativo quando a passagem visível atravessa código em linha", () => {
  const { basis, reading, comparison } = compactReportFixture();
  basis.studyUnits[0].content.content[0].data.text = "O arquivo `azul` chegou antes do verde.";
  const report = { outcome: "needs_attention", findings: [
    { dimension: "sufficiency", reason: "Falta identificar a ordem completa da fila." }] };
  const result = prepareLearnerReport(report, comparison, reading, basis);
  assert.equal(result.outcome, "needs_attention");
  assert.deepEqual(result.checks.find(c => c.dimension === "sufficiency").evidence, ["arquivo", "azul"]);
  assert.throws(() => prepareLearnerReport(report, comparison, { ...reading, trecho: "arquivo verde" }, basis));
  assert.throws(() => prepareLearnerReport(report, comparison, { ...reading, trecho: "Retorno confidencial." }, basis));
});
