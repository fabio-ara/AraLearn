import assert from "node:assert/strict";
import test from "node:test";
import { renderCourseDesignPanel } from "../../src/ui/CourseDesignPanel.js";
import { formatDesignValue } from "../../src/ui/courseDesignControls.js";
import { normalizeCourseDesign } from "../../src/ui/courseAuthoringViewModel.js";
import { courseDesignFixture } from "../helpers/courseDesignFixture.js";
import { COURSE_DESIGN_PARAMETER_DEFINITIONS } from "../../src/domain/courseDesignParameters.js";

const selection = { courseId: "10000000-0000-4000-8000-000000000001", moduleId: "module-1",
  lessonId: "lesson-1", microsequenceId: "micro-1", studyUnitId: "unit-1" };
const parameterId = "study_unit_content_word_target";

function parameterCard(html, id) {
  const marker = `data-parameter-id="${id}"`;
  const markerIndex = html.indexOf(marker);
  assert.notEqual(markerIndex, -1, `cartão do parâmetro ${id} não encontrado`);
  const start = html.lastIndexOf("<details", markerIndex);
  const end = html.indexOf("</details>", markerIndex);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  return html.slice(start, end + "</details>".length);
}

test("alcance explicita os cinco níveis e mantém nó corrente sem link para si", () => {
  const design = normalizeCourseDesign(courseDesignFixture(selection));
  const before = structuredClone(design);
  const html = renderCourseDesignPanel({ courseDesign: design });
  const path = html.match(/<nav aria-label="Caminho do escopo">([\s\S]*?)<\/nav>/)?.[1];
  for (const label of ["Curso", "Módulo", "Lição", "Microssequência didática", "Unidade de estudo"]) {
    assert.ok(path.includes(`<small>${label}</small>`));
  }
  assert.equal((path.match(/<a /g) || []).length, 4);
  assert.match(path, /<span aria-current="page"><small>Unidade de estudo<\/small><span>study_unit sintético<\/span>/);
  assert.doesNotMatch(path, /studyUnitId=unit-1/);
  assert.match(html, /class="course-design-scope-target"><p id="course-design-scope-title">Escopo consultado<\/p><strong>Unidade de estudo: study_unit sintético<\/strong>/);
  assert.match(html, /<\/strong><span class="course-design-context-note">As decisões são consultadas no escopo onde se aplicam\./);
  assert.deepEqual(design, before);
});

test("valor numérico configurado automaticamente permanece distinto de uma decisão fixa", () => {
  const input = courseDesignFixture(selection);
  const parameter = input.parameters.find((item) => item.parameterId === parameterId);
  parameter.effectiveAssignment = { mode: "automatic", value: 180, origin: "automatic",
    reason: "Valor configurado por calibração sintética.", sourceScope: { kind: "study_unit", ref: "unit-1" }, inherited: false };
  const design = normalizeCourseDesign(input);
  const before = structuredClone(design);
  const html = renderCourseDesignPanel({ courseDesign: design, designCategory: "editorial" });
  const card = parameterCard(html, parameterId);
  assert.match(card, /<strong>180<\/strong>/);
  assert.match(card, /class="course-design-value-origin">Decisão automática<\/small>/);
  assert.match(card, /Configuração atual:<\/strong> Automático: 180\./);
  assert.match(card, /Escolha automática · study_unit sintético\./);
  assert.doesNotMatch(card, /data-course-authoring-action="clear-design-parameter"/);
  assert.doesNotMatch(card, /data-design-values|data-design-value-owner|name="parameterValue"/);
  assert.deepEqual(design, before);
});

test("valor fixo herdado comunica origem sem criar atribuição local ao abrir", () => {
  const input = courseDesignFixture(selection);
  const parameter = input.parameters.find((item) => item.parameterId === parameterId);
  parameter.effectiveAssignment = { mode: "fixed", value: 180, origin: "author", reason: "Condição sintética.",
    sourceScope: { kind: "course", ref: selection.courseId }, inherited: true };
  const design = normalizeCourseDesign(input);
  const before = structuredClone(design);
  const html = renderCourseDesignPanel({ courseDesign: design, designCategory: "editorial" });
  const card = parameterCard(html, parameterId);
  assert.match(card, /<strong>180<\/strong>/);
  assert.match(card, /class="course-design-value-origin">Herdado de course sintético<\/small>/);
  assert.match(card, /Configuração atual:<\/strong> Fixo: 180\./);
  assert.match(card, /Herdado de course sintético · Definido pelo autor\./);
  assert.doesNotMatch(card, /Decisão automática/);
  assert.doesNotMatch(card, /data-course-authoring-action="clear-design-parameter"/);
  assert.doesNotMatch(card, /data-design-values|data-design-value-owner|name="parameterValue"/);
  assert.deepEqual(design, before);
  assert.equal(design.parameters.find((item) => item.parameterId === parameterId).localAssignment, null);
});

test("automático ainda não calibrado não inventa valor aplicado", () => {
  const design = normalizeCourseDesign(courseDesignFixture(selection));
  const html = renderCourseDesignPanel({ courseDesign: design, designCategory: "editorial" });
  const card = parameterCard(html, parameterId);
  assert.match(card, /<strong>Automático<\/strong>/);
  assert.match(card, /Consultando o registro desta produção/);
  assert.doesNotMatch(card, /Aplicado nesta produção:|Motivo registrado:/);
});

test("card automático mostra a intenção e conserva o aplicado divergente com acesso a desfazer", () => {
  const input = courseDesignFixture(selection);
  const formsId = "required_explanation_forms";
  const parameter = input.parameters.find(item => item.parameterId === formsId);
  const requested = ["application_condition", "limit_or_exception", "worked_example"];
  parameter.localAssignment = { mode: "automatic", value: requested,
    origin: "automatic", reason: "Orientação para a próxima produção." };
  parameter.effectiveAssignment = { ...parameter.localAssignment,
    sourceScope: { kind: "study_unit", ref: selection.studyUnitId }, inherited: false };
  const state = { courseDesign: normalizeCourseDesign(input), designCategory: "content",
    designAppliedParameters: [{ parameterId: formsId,
      value: ["application_condition", "concrete_example", "limit_or_exception"],
      origin: "automatic", reason: "Escolha registrada na produção existente.",
      sourceScope: { kind: "study_unit", ref: selection.studyUnitId } }] };
  const before = structuredClone(state);
  const card = renderCourseDesignPanel(state);
  const formsCard = parameterCard(card, formsId);
  assert.match(formsCard, /<strong>Condição de aplicação · Limite ou exceção · Exemplo resolvido<\/strong>/u);
  assert.match(formsCard, /class="course-design-value-origin">Decisão automática · Atribuição local<\/small>/u);
  assert.match(formsCard, /Configuração atual:<\/strong> Automático: Condição de aplicação · Limite ou exceção · Exemplo resolvido\./u);
  assert.match(formsCard, /Aplicado nesta produção:<\/strong> Condição de aplicação · Exemplo concreto · Limite ou exceção\./u);
  assert.match(formsCard, /Escolha registrada na produção existente\./u);
  assert.match(formsCard, /Essa escolha descreve a produção existente; o modo automático permite uma nova escolha contextual\./u);
  assert.match(formsCard, /<button type="button" data-course-authoring-action="clear-design-parameter" data-parameter-id="required_explanation_forms"[^>]*>Desfazer atribuição local<\/button>/);
  assert.match(formsCard, /aria-label="Desfazer atribuição local de [^"]+"/);
  assert.doesNotMatch(formsCard, /data-design-values|value="automatic" selected|name="parameterValue"/);
  assert.deepEqual(state, before);
});

test("desfazer atribuição local fica disponível e respeita bloqueio durante gravação", () => {
  const input = courseDesignFixture(selection);
  const parameter = input.parameters.find(item => item.parameterId === parameterId);
  parameter.localAssignment = { mode: "fixed", value: 220, origin: "author", reason: "Ajuste local sintético." };
  parameter.effectiveAssignment = { ...parameter.localAssignment,
    sourceScope: { kind: "study_unit", ref: selection.studyUnitId }, inherited: false };
  const design = normalizeCourseDesign(input);
  const enabledCard = parameterCard(
    renderCourseDesignPanel({ courseDesign: design, designCategory: "editorial" }), parameterId);
  assert.match(enabledCard, /data-course-authoring-action="clear-design-parameter"/);
  assert.doesNotMatch(enabledCard, /data-course-authoring-action="clear-design-parameter"[^>]* disabled/);
  const disabledCard = parameterCard(
    renderCourseDesignPanel({ courseDesign: design, designCategory: "editorial", designBusy: true }), parameterId);
  assert.match(disabledCard, /data-course-authoring-action="clear-design-parameter"[^>]* disabled/);
});

test("orientação do curso mantém editor e remoção, mas não é editável em escopo derivado", () => {
  const courseDesign = normalizeCourseDesign(courseDesignFixture(selection, { scope: "course" }));
  const courseHtml = renderCourseDesignPanel({ courseDesign, designCategory: "guidance" });
  assert.match(courseHtml, /<form class="course-design-guidance-form" data-course-design-guidance>/);
  assert.match(courseHtml, /<label for="course-design-guidance">Orientação do curso \(opcional\)<\/label>/);
  assert.match(courseHtml, /<textarea id="course-design-guidance" name="guidance" maxlength="8192" rows="5"/);
  assert.match(courseHtml, />Descartar<\/button>/);
  assert.match(courseHtml, />Salvar<\/button>/);

  const withLocal = structuredClone(courseDesign);
  withLocal.guidance = { ...withLocal.guidance,
    localAssignment: { guidance: "Orientação local sintética.", origin: "author", reason: "Registro sintético." } };
  const localHtml = renderCourseDesignPanel({ courseDesign: withLocal, designCategory: "guidance" });
  assert.match(localHtml, /data-course-authoring-action="clear-design-guidance"/);
  assert.match(localHtml, />Remover orientação do curso<\/button>/);
  assert.match(localHtml, /Orientação local sintética\./);

  const unitDesign = normalizeCourseDesign(courseDesignFixture(selection));
  const unitHtml = renderCourseDesignPanel({ courseDesign: unitDesign, designCategory: "guidance" });
  assert.doesNotMatch(unitHtml, /data-course-design-guidance/);
});

function inspectionState({ applied = null, currentValue = 240, currentMode = "fixed" } = {}) {
  const input = courseDesignFixture(selection);
  const parameter = input.parameters.find(item => item.parameterId === parameterId);
  parameter.effectiveAssignment = { mode: currentMode, value: currentValue,
    origin: currentMode === "automatic" ? "automatic" : "author", reason: "Adequar o recorte ao público.",
    sourceScope: { kind: "course", ref: selection.courseId }, inherited: true };
  return { courseDesign: normalizeCourseDesign(input), designCategory: "editorial",
    designParameterId: parameterId, designAppliedParameters: applied };
}
const appliedParameter = (value = 180, reason = "Escolha feita para a primeira produção.") => ({
  parameterId, value, reason, origin: "automatic", sourceScope: { kind: "study_unit", ref: selection.studyUnitId }
});

test("inspeção separa ajuste herdado vigente do valor registrado na produção", () => {
  const state = inspectionState({ applied: [appliedParameter()] });
  const before = structuredClone(state);
  const html = renderCourseDesignPanel(state);
  const card = parameterCard(html, parameterId);
  assert.match(card, /Configuração atual:<\/strong> Fixo: 240\./u);
  assert.match(card, /Aplicado nesta produção:<\/strong> 180\./u);
  assert.match(card, /Herdado de course sintético/u);
  assert.match(card, /Motivo registrado:<\/strong> Escolha feita para a primeira produção/u);
  assert.match(card, /O valor aplicado difere da configuração atual\. Salvar um ajuste não atualiza esta produção\./u);
  assert.match(card, /Onde se aplica:<\/strong> Unidade de estudo: study_unit sintético/u);
  assert.ok(card.indexOf("O que regula:") < card.indexOf("Configuração atual:"));
  assert.ok(card.indexOf("Configuração atual:") < card.indexOf("Aplicado nesta produção:"));
  assert.ok(card.indexOf("Aplicado nesta produção:") < card.indexOf("Limites:"));
  assert.deepEqual(state, before);
});

test("automático conserva escolha histórica sem tratá-la como fixação futura", () => {
  const html = renderCourseDesignPanel(inspectionState({
    applied: [appliedParameter()], currentMode: "automatic", currentValue: 180
  }));
  const card = parameterCard(html, parameterId);
  assert.match(card, /Configuração atual:<\/strong> Automático: 180\./u);
  assert.match(card, /modo automático permite uma nova escolha contextual/u);
  assert.doesNotMatch(card, /Configuração atual:<\/strong> Fixo/u);
});

test("mesmo valor não certifica adequação e motivo histórico ausente não é inventado", () => {
  const html = renderCourseDesignPanel(inspectionState({ applied: [appliedParameter(240, null)] }));
  const card = parameterCard(html, parameterId);
  assert.match(card, /O valor coincide com a configuração atual/u);
  assert.match(card, /não comprova que o conteúdo a realiza adequadamente/u);
  assert.match(card, /Não há justificativa registrada para esta produção/u);
});

test("registro ausente, consulta pendente e erro não se confundem", () => {
  const missing = renderCourseDesignPanel(inspectionState());
  assert.match(missing, /Não há valor aplicado registrado/u);
  const state = inspectionState(); delete state.designAppliedParameters;
  assert.match(renderCourseDesignPanel(state), /Consultando o registro desta produção/u);
  state.designAppliedFailure = "Serviço temporariamente indisponível.";
  const failed = renderCourseDesignPanel(state);
  assert.match(failed, /Não foi possível consultar o registro desta produção/u);
  assert.match(failed, /Serviço temporariamente indisponível/u);
  assert.doesNotMatch(failed, /Não há valor aplicado registrado/u);
});

test("ancestral não herda o snapshot da unidade como configuração do curso", () => {
  const state = inspectionState({ applied: [appliedParameter()] });
  state.courseDesign = normalizeCourseDesign(courseDesignFixture(selection, { scope: "course" }));
  const html = renderCourseDesignPanel(state);
  assert.match(html, /O registro da produção pode ser consultado na unidade de estudo/u);
  assert.doesNotMatch(html, /Aplicado nesta produção:<\/strong> 180/u);
});

test("cadência restrita ao curso continua inspecionável sem editor local na unidade", () => {
  const state = inspectionState(); state.designParameterId = "authoring_part_microsequence_target";
  state.designCategory = "cadence";
  const html = renderCourseDesignPanel(state);
  const card = parameterCard(html, "authoring_part_microsequence_target");
  assert.match(card, /Configuração atual:<\/strong>/);
  assert.match(card, /Onde se aplica:<\/strong> Unidade de estudo:/);
  assert.match(card, /Não há valor aplicado registrado/u);
  assert.doesNotMatch(card, /data-design-value-owner|name="parameterValue"/);
});

test("variação requerida sem dimensão tem rótulo humano e não vira pendência nem vazio", () => {
  const variationId = "required_practice_variation_dimensions";
  const definition = COURSE_DESIGN_PARAMETER_DEFINITIONS.find((item) => item.id === variationId);
  const input = courseDesignFixture(selection);
  input.parameters.find((item) => item.parameterId === variationId).effectiveAssignment = {
    mode: "fixed", value: [], origin: "author",
    reason: "A etapa não exige dimensão de variação própria.",
    sourceScope: { kind: "study_unit", ref: selection.studyUnitId }, inherited: false
  };
  const design = normalizeCourseDesign(input);
  const before = structuredClone(design);
  const html = renderCourseDesignPanel({ courseDesign: design, designCategory: "practice",
    designParameterId: variationId, designAppliedParameters: [{ parameterId: variationId, value: [],
      origin: "automatic", reason: "A etapa não exige dimensão de variação própria.",
      sourceScope: { kind: "study_unit", ref: selection.studyUnitId } }] });
  const card = parameterCard(html, variationId);
  assert.match(card, /Configuração atual:<\/strong> Fixo: Nenhuma dimensão exigida\./u);
  assert.match(card, /Aplicado nesta produção:<\/strong> Nenhuma dimensão exigida\./u);
  assert.match(card, /Motivo registrado:<\/strong> A etapa não exige dimensão de variação própria\./u);
  assert.doesNotMatch(card, /Fixo: \./u);
  assert.doesNotMatch(card, /escolha contextual pendente/u);
  const inspector = renderCourseDesignPanel({ courseDesign: design, designCategory: "practice",
    designParameterId: variationId });
  assert.doesNotMatch(inspector, /name="parameterValue"|data-design-values|data-design-value-owner|checked/u);
  assert.deepEqual(design.parameters.find((item) => item.parameterId === variationId)
    .effectiveAssignment.value, []);
  assert.deepEqual(design, before);
  assert.equal(formatDesignValue(definition, null), "Automático · escolha contextual pendente");
  assert.equal(formatDesignValue(definition, ["external_representation", "support_level"]),
    "Representação · Nível de apoio");
});
