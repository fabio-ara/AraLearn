import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

import {
  courseAuthoringGuidanceForCall, SCOPE_GUIDANCE, UNIT_WRITING_GUIDANCE
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import {
  COURSE_DESIGN_PARAMETER_DEFINITIONS,
  normalizeCourseDesignParameterValue
} from "../../src/domain/courseDesignParameters.js";

const fixture = JSON.parse(await fs.readFile(new URL(
  "../fixtures/instructional-analysis-granularity.v1.json",
  import.meta.url
), "utf8"));

test("#264 entrega ao produtor a fixture semântica sintética sem criar classificador backend", () => {
  assert.equal(fixture.format, "aralearn.instructional-analysis-granularity-eval.v1");
  assert.equal(
    fixture.epistemicStatus,
    "synthetic_producer_declaration_for_model_and_human_review"
  );
  assert.equal(fixture.courseBrief.plan, undefined);
  assert.equal(fixture.regressionCases.length, 5);
  assert.equal(new Set(fixture.regressionCases.map(({ id }) => id)).size, 5);
  assert.equal(
    fixture.regressionCases.every(({ assumedPriorKnowledge }) => (
      Array.isArray(assumedPriorKnowledge) &&
      new Set(assumedPriorKnowledge).size === assumedPriorKnowledge.length
    )),
    true
  );
  assert.deepEqual(fixture.regressionCases[0].assumedPriorKnowledge, []);
  assert.ok(fixture.regressionCases[1].assumedPriorKnowledge.includes("socket"));
  assert.deepEqual(
    fixture.regressionCases.map(({ producerDeclaration }) => producerDeclaration),
    [
      "decompose_before_materialization",
      "accept_as_separately_trackable_change",
      "accept_as_separately_trackable_change",
      "accept_without_length_proxy",
      "decompose_before_materialization"
    ]
  );
  assert.deepEqual(fixture.regressionCases[4].assumedPriorKnowledge, []);
  assert.match(fixture.regressionCases[4].reason, /fundamentais.*conhecimento prévio/iu);

  const guidance = courseAuthoringGuidanceForCall("consultar_planejamento");
  assert.equal(guidance.phase, "planning_design");
  assert.ok(SCOPE_GUIDANCE.trim());
  assert.equal(guidance.instructions.filter(value => value === SCOPE_GUIDANCE).length, 1);
  const scoped = courseAuthoringGuidanceForCall("materializar_parte").instructions;
  assert.ok(UNIT_WRITING_GUIDANCE.trim());
  assert.ok(scoped.includes(UNIT_WRITING_GUIDANCE));
  assert.ok(!courseAuthoringGuidanceForCall("salvar_explicacoes").instructions.includes(UNIT_WRITING_GUIDANCE));

  const materialization = courseAuthoringGuidanceForCall("preparar_materializacao")
    .instructions.join(" ");
  assert.match(materialization, /confronte as passagens.*ideias introduzidas.*retomadas.*exemplos.*dependências/iu);
  assert.match(materialization, /A prática verifica o que já foi ensinado/iu);
  assert.match(materialization, /sondagem pode preceder o ensino se o aluno entender a tarefa/iu);
  assert.match(materialization, /Use o que as unidades anteriores ensinaram/iu);
  assert.match(materialization, /resposta verificável offline.*erro/iu);

  const definitions = new Map(
    COURSE_DESIGN_PARAMETER_DEFINITIONS.map((definition) => [definition.id, definition])
  );
  const ceiling = definitions.get("new_analysis_unit_ceiling_per_expository_study_unit");
  assert.match(ceiling.operationalization, /não usa caracteres, linhas, altura nem tempo como proxy/iu);
  assert.match(ceiling.limitations, /não mede carga cognitiva, dificuldade, aprendizagem ou qualidade/iu);
  assert.equal(normalizeCourseDesignParameterValue(ceiling.id, 3), 3);
  for (const invalid of [0, 65, 1.5, "3"]) {
    assert.throws(
      () => normalizeCourseDesignParameterValue(ceiling.id, invalid),
      (error) => error.code === "invalid_course_design_parameter_value"
    );
  }
  const variation = definitions.get("required_practice_variation_dimensions");
  assert.match(variation.operationalization, /sem tratar mudança cosmética ou reordenação como variação semântica/iu);
  assert.match(variation.limitations, /não prova transferência nem aprendizagem/iu);
  const practice = definitions.get("minimum_distinct_practice_opportunities_per_evidence_requirement");
  assert.match(practice.limitations, /não demonstra domínio, eficácia ou equivalência/iu);
});
