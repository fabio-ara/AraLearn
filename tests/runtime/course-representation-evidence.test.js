import assert from "node:assert/strict";
import test from "node:test";
import {
  PEDAGOGICAL_AUDIT_DIMENSIONS, normalizePedagogicalAudit, projectPedagogicalAudit,
  representationCommitmentIssues, requirePedagogicalAuditConsistency
} from "../../src/domain/coursePedagogicalAudit.js";
import { encodeEvidenceDescription, removedRepresentations } from "../../src/domain/courseDesignParameters.js";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import { prepareLearnerReport } from "../../src/domain/courseLearnerPass.js";
import { openHumanReadContinuation, paginateHumanReadContext } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanReadContext.js";
import { shareHumanAuditContext, shareLearnerPassDesigns } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanAuditContext.js";
import { prepareLearnerPass } from "../../supabase/functions/_shared/aralearn-authoring/courseLearnerPassTasks.js";

const PARAGRAPH = "aralearn.resource.paragraph@1.0.0";
const TABLE = "aralearn.resource.table@1.0.0";
const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const PRINCIPAL = { actorId: "revisor-sintetico" };
const DEADLINE_AT = 1_900_000_000_000;

const paragraph = (id, text) => ({ id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });

const choiceResponse = (id = "r") => ({ id, package: "aralearn.response.choice", version: "1.0.0", data: {
  question: "Qual componente foi apresentado?", selectionMode: "single", selectionCriterion: "correct",
  options: [{ id: "a", text: "Componente A" }, { id: "b", text: "Componente B" }], answerIds: ["a"] } });

const practiceApplications = (ids = ["r1"]) => ids.map(id => ({
  evidenceRequirementId: id, opportunityId: `oportunidade-${id}`,
  invariantTaskOperation: "Reconhecer o componente apresentado", variedDimensions: [] }));

function unitOf(id, position, { role = "theory", content = [], response = null, feedback = null,
  requirements = [], title = `Unidade ${position}`, topics = [], parameters = [] } = {}) {
  const blocks = feedback === null ? (response ? [paragraph(`feedback-${id}`, "O componente A aparece no enunciado.")] : [])
    : Array.isArray(feedback) ? feedback : [feedback];
  return {
    id, position,
    content: { title, position, role, topics, content, response,
      feedback: blocks },
    application: { mode: response ? "practice" : "expository", practiceApplications: response ? practiceApplications(requirements) : [] },
    design: { contract: "aralearn.study-unit-design-snapshot.v2", parameters,
      evidenceRequirementIds: [...new Set(requirements)] }
  };
}

const evidence = (id, { operation = "Reconhecer o componente apresentado", explanation = [], units = [] } = {}) => ({
  id, kind: "evidence_requirement", statement: operation,
  description: encodeEvidenceDescription("Descrever a representação obrigatória.",
    { explicacao: explanation, unidades: units })
});

function basisOf({ targetKind = "study_unit", targetId = "u1", units, planItems,
  explanationContent = [paragraph("capitulo", "O componente aparece no capítulo.")] } = {}) {
  return { targetKind, targetId,
    microsequence: { id: "ms", title: "Microssequência", goal: "Reconhecer o componente apresentado",
      explanation: { title: "Explicação", content: explanationContent } },
    planItems, studyUnits: units, dependencies: [], citations: [] };
}

const auditChecks = (result = "sufficient", quote = "O componente aparece") => PEDAGOGICAL_AUDIT_DIMENSIONS.map(dimension => ({
  dimension, result, reason: "O material da base foi examinado.", evidence: [quote] }));

const consistentReport = () => ({ summary: "Percurso conferido.", outcome: "consistent", findings: [], checks: auditChecks() });

test("capítulo e unidades são conferidos separadamente e a ausência bloqueia consistência", () => {
  const requirements = [evidence("r1", { explanation: [PARAGRAPH], units: [PARAGRAPH] })];
  const units = [
    unitOf("u1", 1, { requirements: ["r1"] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse(), requirements: ["r1"] })
  ];
  const basis = basisOf({ units, planItems: requirements });
  const missing = projectPedagogicalAudit(basis);
  assert.deepEqual(missing.representationCommitmentIssues.map(issue =>
    [issue.percurso, issue.componente, issue.requirementId, issue.unidadeId, issue.posicao]),
  [["unidades", PARAGRAPH, "r1", "u2", 2]]);
  assert.equal(missing.representationCommitmentIssues[0].operacao, "Reconhecer o componente apresentado");
  assert.match(missing.instruction, /representationCommitmentIssues/u);
  assert.throws(() => requirePedagogicalAuditConsistency(consistentReport(), basis), error => {
    assert.equal(error.code, "pedagogical_audit_contradiction");
    assert.equal(error.issues[0].requirementId, "r1");
    return true;
  });
  // O capítulo presente não cobre a unidade; configuração, feedback, título e
  // texto também não substituem a instância do componente.
  const decoratedBasis = basisOf({ units: [
    unitOf("u1", 1, { requirements: ["r1"], title: PARAGRAPH, topics: [PARAGRAPH],
      parameters: [{ parameterId: "component_policy", value: PARAGRAPH }] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse(), requirements: ["r1"],
      feedback: paragraph("f2", "O componente aparece depois da tentativa.") })
  ], planItems: requirements });
  decoratedBasis.studyUnits[1].content.response.data.options[0].text = TABLE;
  assert.deepEqual(representationCommitmentIssues(decoratedBasis).map(issue => issue.percurso), ["unidades"]);
  // Presença em uma única unidade anterior satisfaz a tentativa.
  units[0].content.content = [paragraph("p1", "O componente aparece antes da resposta.")];
  assert.deepEqual(representationCommitmentIssues(basis), []);
  assert.doesNotThrow(() => requirePedagogicalAuditConsistency(consistentReport(), basis));
  // O capítulo continua avaliado à parte: unidade com o recurso não cobre o capítulo.
  const chapterMissing = basisOf({ units: [
    unitOf("u1", 1, { content: [paragraph("p1", "O componente aparece antes da resposta.")], requirements: ["r1"] })
  ], planItems: requirements, explanationContent: [] });
  assert.deepEqual(representationCommitmentIssues(chapterMissing).map(issue => issue.percurso), ["explicacao"]);
});

test("uma única unidade anterior basta, a ordem da tentativa importa e a referência é exata", () => {
  const units = [
    unitOf("u1", 1, { content: [paragraph("p1", "O componente aparece antes da resposta.")], requirements: ["r1"] }),
    unitOf("u2", 2, { requirements: ["r1"] }),
    unitOf("u3", 3, { role: "practice", response: choiceResponse("r3"), requirements: ["r1"] }),
    unitOf("u4", 4, { content: [paragraph("p4", "O componente aparece depois da tentativa.")], requirements: ["r1"] })
  ];
  const requirement = [evidence("r1", { units: [PARAGRAPH] })];
  assert.deepEqual(representationCommitmentIssues(basisOf({ units, planItems: requirement })), []);
  // A unidade posterior à tentativa não socorre a tentativa anterior.
  units[0].content.content = [];
  const missing = representationCommitmentIssues(basisOf({ units, planItems: requirement }));
  assert.deepEqual(missing.map(issue => [issue.percurso, issue.unidadeId, issue.posicao, issue.componente]),
    [["unidades", "u3", 3, PARAGRAPH]]);
  // Texto com o nome do componente, ou outro componente, não é a instância exigida.
  const wrong = basisOf({ units: [
    unitOf("u1", 1, { content: [paragraph("p1", "aralearn.resource.table@1.0.0 e tabela")], requirements: ["r1"] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse("r2"), requirements: ["r1"] })
  ], planItems: [evidence("r1", { units: [TABLE] })] });
  assert.deepEqual(representationCommitmentIssues(wrong).map(issue => issue.componente), [TABLE]);
  const wrongVersion = basisOf({ units: [
    unitOf("u1", 1, { content: [paragraph("p1", "O componente aparece antes da resposta.")], requirements: ["r1"] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse("r2"), requirements: ["r1"] })
  ], planItems: [evidence("r1", { units: ["aralearn.resource.paragraph@2.0.0"] })] });
  assert.deepEqual(representationCommitmentIssues(wrongVersion).map(issue => issue.componente),
    ["aralearn.resource.paragraph@2.0.0"]);
});

test("a própria unidade conta antes da resposta; feedback não conta; requisito antigo permanece válido", () => {
  const requirement = [evidence("r1", { units: [PARAGRAPH] })];
  const ownUnit = basisOf({ units: [
    unitOf("u1", 1, { role: "practice", content: [paragraph("p1", "O componente aparece antes da resposta.")],
      response: choiceResponse(), requirements: ["r1"] })
  ], planItems: requirement });
  assert.deepEqual(representationCommitmentIssues(ownUnit), []);
  const feedbackOnly = basisOf({ units: [
    unitOf("u1", 1, { role: "practice", response: choiceResponse(), requirements: ["r1"],
      feedback: paragraph("f1", "O componente aparece apenas no retorno.") })
  ], planItems: requirement });
  assert.deepEqual(representationCommitmentIssues(feedbackOnly).map(issue => issue.percurso), ["unidades"]);
  const legacy = { id: "r1", kind: "evidence_requirement", statement: "Reconhecer o componente apresentado",
    description: "Descrição anterior sem representações." };
  assert.deepEqual(representationCommitmentIssues(basisOf({
    units: [unitOf("u1", 1, { role: "practice", response: choiceResponse(), requirements: ["r1"] })],
    planItems: [legacy]
  })), []);
  // Vínculo que aponta para requisito ausente do plano fica localizado e bloqueia consistent.
  const missingRequirement = basisOf({
    units: [unitOf("u1", 1, { role: "practice", response: choiceResponse(), requirements: ["r-ausente"] })],
    planItems: []
  });
  const issue = representationCommitmentIssues(missingRequirement)[0];
  assert.equal(issue.code, "pedagogical_representation_requirement_missing");
  assert.equal(issue.requirementId, "r-ausente");
  assert.throws(() => requirePedagogicalAuditConsistency(consistentReport(), missingRequirement),
    { code: "pedagogical_audit_contradiction" });
});

test("ausência retorna pendência sem impedir needs_attention; presença não é suficiência", () => {
  const requirement = [evidence("r1", { explanation: [PARAGRAPH], units: [PARAGRAPH] })];
  const missingBasis = basisOf({ units: [
    unitOf("u1", 1, { content: [paragraph("p1", "O componente aparece antes da resposta.")], requirements: ["r1"] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse(), requirements: ["r1"],
      feedback: paragraph("f2", "O componente aparece no retorno.") })
  ], planItems: [evidence("r1", { explanation: [TABLE], units: [PARAGRAPH] })] });
  assert.doesNotThrow(() => requirePedagogicalAuditConsistency({
    summary: "Falta o componente obrigatório do capítulo.", outcome: "needs_attention",
    findings: ["representation: O componente obrigatório não consta do capítulo."],
    checks: auditChecks("insufficient")
  }, missingBasis));
  const reading = { trecho: "componente aparece", interpretacao: "O componente aparece no material.",
    premissa: "O enunciado nomeia o componente.", origem: "tela" };
  const compact = prepareLearnerReport({
    outcome: "needs_attention", findings: [{ dimension: "representation", reason: "O componente obrigatório falta no capítulo." }]
  }, "O componente aparece no capítulo? A tentativa revelou a ausência.", reading, missingBasis);
  assert.equal(compact.checks.length, PEDAGOGICAL_AUDIT_DIMENSIONS.length);
  // Presença deixa de gerar pendência, mas não substitui o julgamento nem valida citações inventadas.
  const present = basisOf({ units: [
    unitOf("u1", 1, { content: [paragraph("p1", "O componente aparece antes da resposta.")], requirements: ["r1"] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse(), requirements: ["r1"],
      feedback: paragraph("f2", "O componente aparece no retorno.") })
  ], planItems: requirement });
  assert.deepEqual(representationCommitmentIssues(present), []);
  assert.throws(() => normalizePedagogicalAudit(auditChecks("sufficient", "passagem inexistente"), present),
    { code: "invalid_pedagogical_audit" });
  assert.throws(() => requirePedagogicalAuditConsistency({ ...consistentReport(), checks: auditChecks().slice(0, 5) }, present),
    { code: "pedagogical_audit_configuration_required" });
});

test("contexto compartilhado preserva as pendências e continua paginando em fragmentos", async () => {
  const longText = "O componente aparece antes da resposta. " + "Material sintético. ".repeat(1200);
  const requirement = [evidence("r1", { explanation: [TABLE], units: [TABLE] })];
  const units = [
    unitOf("u1", 1, { content: [paragraph("p1", longText)], requirements: ["r1"] }),
    unitOf("u2", 2, { role: "practice", response: choiceResponse(), requirements: ["r1"] })
  ];
  const basis = basisOf({ units, planItems: requirement });
  const audit = projectPedagogicalAudit(basis);
  assert.equal(audit.representationCommitmentIssues.length, 2);
  const course = { id: "curso-sintetico", revision: 3 };
  const shared = shareHumanAuditContext({
    studyUnits: [{ auditoriaPedagogica: audit }],
    explicacoes: [{ auditoriaPedagogica: { ...audit, basis: { ...audit.basis, targetKind: "microsequence_explanation" } } }]
  }, course);
  assert.equal(shared.auditoriasPedagogicas.length, 1);
  assert.deepEqual(shared.studyUnits[0].auditoriaPedagogica.representationCommitmentIssues.map(issue => issue.percurso),
    ["explicacao", "unidades"]);
  const packed = shareLearnerPassDesigns({ auditoriaPedagogica: audit });
  assert.deepEqual(packed.auditoriaPedagogica.representationCommitmentIssues.map(issue => issue.percurso),
    ["explicacao", "unidades"]);
  const args = { curso: "Curso sintético" };
  let state = await openHumanReadContinuation({ args, course, task: "preparar_revisao" });
  let page = await paginateHumanReadContext(shared, { state });
  let literal = "";
  const fragments = [];
  for (let index = 0; index < 40; index += 1) {
    if (page.fragmento) {
      fragments.push(page.fragmento.texto);
      literal += page.fragmento.texto;
    }
    if (!page.temMais) break;
    state = await openHumanReadContinuation({ args: { ...args, continuacao: page.continuacao }, course, task: "preparar_revisao" });
    page = await paginateHumanReadContext(shared, { state });
    assert.ok(fragments.length < 40, "a paginação precisa terminar");
  }
  assert.ok(fragments.length > 1);
  const reparsed = JSON.parse(literal);
  assert.deepEqual(reparsed.studyUnits[0].auditoriaPedagogica.representationCommitmentIssues.map(issue => issue.componente),
    [TABLE, TABLE]);
  // A leitura cega não expõe o plano, o compromisso nem a auditoria.
  const view = projectLearnerView(basis);
  assert.doesNotMatch(JSON.stringify(view), /representationCommitmentIssues|planItems|evidenceRequirementId|auditoriaPedagogica/u);
});

test("confronto e retomada reutilizam a base sem consulta extra; a leitura cega consulta só o alvo", async () => {
  const basisSonda = basisOf({ targetId: "u1", units: [
    unitOf("u1", 1, { role: "practice", content: [paragraph("p1", "O componente aparece antes da tentativa.")],
      response: choiceResponse("r1"), requirements: ["r1"] })
  ], planItems: [evidence("r1", { explanation: [PARAGRAPH], units: [PARAGRAPH] })] });
  const basisRetomada = basisOf({ targetId: "u2", units: [
    unitOf("u2", 1, { role: "practice", response: choiceResponse("r2"), requirements: ["r1"] })
  ], planItems: [evidence("r1", { explanation: [PARAGRAPH], units: [TABLE] })] });
  basisRetomada.microsequence.id = "ms-retomada";
  const course = { id: COURSE_ID, revision: 5 };
  const resolved = { course, microsequence: { id: "ms" } };
  const result = (message, payload) => ({ message, ...payload });
  const baseTarget = (ordinal, targetId, basisHash, pathHash) => ({
    ordinal, targetKind: "study_unit", targetId, inScope: true, basisHash, pathHash,
    reading: { trecho: "componente", interpretacao: "O componente aparece na tela.", premissa: "O enunciado mostra o componente.",
      origem: "tela" }, reviewed: false, failed: false
  });
  const readingSonda = { trecho: "componente", interpretacao: "O componente aparece antes da tentativa.",
    premissa: "O enunciado mostra o componente.", origem: "sondagem", posicao: 2 };
  function harness(sondaReading) {
    const targets = [
      { ...baseTarget(1, "u1", "1".repeat(64), "a".repeat(64)), reading: sondaReading },
      baseTarget(2, "u2", "2".repeat(64), "b".repeat(64))
    ];
    const snapshot = { courseId: COURSE_ID, courseRevision: 5, structureComplete: true, targets };
    const calls = [];
    const adapter = {
      async getCourseLearnerPass() { return structuredClone(snapshot); },
      async getCourseContentInspection(request) {
        calls.push({ targetKind: request.targetKind, targetId: request.targetId });
        const target = targets.find(item => item.targetId === request.targetId);
        const basis = target.targetId === "u1" ? basisSonda : basisRetomada;
        return { contract: "aralearn.course-ai-inspection.v1", courseId: COURSE_ID, courseRevision: 5,
          targetKind: request.targetKind, targetId: request.targetId, basisHash: target.basisHash,
          inspection: { state: "unregistered", basisHash: target.basisHash }, pedagogicalBasis: structuredClone(basis) };
      },
      async recordCourseLearnerPass() { throw new Error("A preparação não deve gravar."); }
    };
    return { adapter, calls, snapshot };
  }
  async function collect(adapter, args) {
    let page = await prepareLearnerPass({ adapter, principal: PRINCIPAL, args, resolved, deadlineAt: DEADLINE_AT,
      result, project: value => value });
    let literal = "";
    for (let index = 0; index < 30; index += 1) {
      if (page.context?.fragmento) literal += page.context.fragmento.texto;
      if (!page.context?.temMais) break;
      page = await prepareLearnerPass({ adapter, principal: PRINCIPAL, args: { ...args, continuacao: page.context.continuacao },
        resolved, deadlineAt: DEADLINE_AT, result, project: value => value });
    }
    return literal ? JSON.parse(literal) : page.context;
  }
  // Leitura cega: somente a base do alvo, sem auditoria nem retomada.
  const blind = harness(null);
  const blindArgs = { curso: "Curso sintético", percurso: true };
  const firstBlind = await prepareLearnerPass({ adapter: blind.adapter, principal: PRINCIPAL, args: blindArgs,
    resolved, deadlineAt: DEADLINE_AT, result, project: value => value });
  assert.deepEqual(blind.calls, [{ targetKind: "study_unit", targetId: "u1" }]);
  const blindContext = firstBlind.context?.fragmento
    ? await collect(blind.adapter, blindArgs) : firstBlind.context;
  assert.equal(Object.hasOwn(blindContext, "auditoriaPedagogica"), false);
  assert.equal(Object.hasOwn(blindContext, "retomada"), false);
  assert.doesNotMatch(JSON.stringify(blindContext), /representationCommitmentIssues/u);
  // Confronto com sondagem: confere alvo e retomada na mesma chamada, sem consulta extra.
  const confronto = harness(readingSonda);
  const confrontoArgs = { curso: "Curso sintético", percurso: true, auditoria: true };
  const first = await prepareLearnerPass({ adapter: confronto.adapter, principal: PRINCIPAL, args: confrontoArgs,
    resolved, deadlineAt: DEADLINE_AT, result, project: value => value });
  assert.deepEqual(confronto.calls, [{ targetKind: "study_unit", targetId: "u1" },
    { targetKind: "study_unit", targetId: "u2" }]);
  const context = first.context?.fragmento ? await collect(confronto.adapter, confrontoArgs) : first.context;
  assert.equal(context.auditoriaPedagogica.representationCommitmentIssues.length, 0);
  assert.deepEqual(context.retomada.pendenciasDeRepresentacao.map(issue => [issue.percurso, issue.componente]),
    [["unidades", TABLE]]);
  assert.deepEqual(context.leitura, readingSonda);
});

test("uma lacuna inicial não encobre a perda em outra tentativa ou em outro requisito", () => {
  const req = id => ({ id, unidades: [TABLE], operacao: "Ler os valores" });
  const table = { id: "dados", package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["Dia"], rows: [["segunda"]] } };
  const attempt = (id, links) => ({ id, practices: practiceApplications(links),
    content: { content: [], response: choiceResponse(id) } });
  const example = id => ({ id, content: { content: [table] } });
  const before = [attempt("u1", ["r1"]), example("u2"), attempt("u3", ["r1", "r2"]), example("u4")];
  const after = structuredClone(before);
  after[1].content.content = [];
  const gaps = ids => removedRepresentations(ids.map(req), "unidades", before, after);
  assert.equal(gaps(["r1"]).length, 1, "a segunda oportunidade de r1 estava coberta");
  assert.equal(gaps(["r1", "r2"]).length, 2, "operações de mesmo nome não misturam vínculos");
  assert.deepEqual(gaps(["sem-vinculo"]), [], "não se deduz uma tentativa da posição ou do texto");
  after[2].content.content = [table];
  assert.deepEqual(gaps(["r1", "r2"]), [], "a lacuna antiga de r1 não veta um lote válido");
});
