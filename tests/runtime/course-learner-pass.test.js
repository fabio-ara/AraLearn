import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import { learnerPassState, validateLearnerReading, validateLearnerReport } from "../../src/domain/courseLearnerPass.js";
import { PEDAGOGICAL_AUDIT_DIMENSIONS } from "../../src/domain/coursePedagogicalAudit.js";
import { courseAuthoringGuidanceForCall, COURSE_AUTHORING_DELIVERY_CORE } from
  "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";

const paragraph = text => ({ id: "secret-para", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });
const content = { title: "Uma fila de impressão", content: [paragraph("O arquivo azul chegou antes do verde.")],
  feedback: [paragraph("Retorno confidencial.")], response: null };
const basis = unit => ({ targetKind: "study_unit", targetId: "secret-unit",
  studyUnits: [{ id: "secret-unit", content: unit, application: { practiceApplications: [] } }],
  microsequence: { title: "Rótulo interno", explanation: { title: "Consulta", content: [paragraph("Material facultativo.")] } },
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
    { ...reading, origem: "percurso", posicao: 2, apoio: "arquivo azul" }, reading]) {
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

test("o núcleo e os guias pedem criação com revisão sem engessar o público", () => {
  const core = COURSE_AUTHORING_DELIVERY_CORE.join(" ");
  assert.match(core, /público.*por quê.*referentes.*percurso:true/u);
  for (const task of ["criar_curso", "retomar_curso", "preparar_materializacao", "materializar_parte"]) {
    assert.match(courseAuthoringGuidanceForCall(task).instructions.join(" "), /iniciantes.*domina a técnica.*dificuldade pedida/u);
  }
  for (const task of ["materializar_parte", "preparar_revisao", "registrar_inspecao", "aplicar_correcoes"]) {
    assert.match(courseAuthoringGuidanceForCall(task).instructions.join(" "), /sem novo pedido.*antes de avançar.*todos os retornos.*mesmo contexto/u);
  }
});
