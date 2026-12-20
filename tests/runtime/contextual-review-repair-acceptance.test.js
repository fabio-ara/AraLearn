import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";

import Ajv2020 from "ajv/dist/2020.js";

import {
  COURSE_HUMAN_TASKS
} from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  courseAuthoringGuidanceForCall
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import {
  projectHumanAuthoringTasksForActions
} from "../../scripts/projectHumanAuthoringActions.mjs";
import { encodeCourseActionTaskRequest } from
  "../../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js";

const fixture = JSON.parse(await fs.readFile(new URL(
  "../fixtures/contextual-review-repair.v1.json",
  import.meta.url
), "utf8"));
const openApi = JSON.parse(await fs.readFile(new URL(
  "../../docs/downloads/aralearn-chatgpt-action-openapi.yaml",
  import.meta.url
), "utf8"));
const actionTools = projectHumanAuthoringTasksForActions(COURSE_HUMAN_TASKS);

function validate(tools, name, value) {
  const schema = tools.find((tool) => tool.name === name).inputSchema;
  const validator = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  assert.equal(validator(value), true, `${name}: ${JSON.stringify(validator.errors)}`);
}

test("#271 fixture expande alvos anotados para o percurso pedagogicamente afetado", () => {
  assert.equal(fixture.format, "aralearn.contextual-review-repair-eval.v1");
  assert.equal(fixture.openObservations.length, 2);
  assert.equal(fixture.persistentBatchEntity, null);
  assert.deepEqual(fixture.affectedContext.map(({ relation }) => relation), [
    "prerequisite", "observed_target", "transition", "example", "practice"
  ]);
  const annotated = new Set(fixture.openObservations.map(({ targetStudyUnitId }) => (
    targetStudyUnitId
  )));
  assert.ok(fixture.affectedContext.filter(({ studyUnitId }) => !annotated.has(studyUnitId))
    .length >= 2);
  assert.equal(fixture.representationAudit.structuralValid, true);
  assert.equal(fixture.representationAudit.overallFit, "substitute");
  assert.equal(fixture.representationAudit.diversityQuota, null);
});

test("#271 guidance conduz Observações abertas até reparo contextual e reinspeção", () => {
  const inspection = courseAuthoringGuidanceForCall("consultar_observacoes");
  const registration = courseAuthoringGuidanceForCall("registrar_observacao");
  const editing = courseAuthoringGuidanceForCall("editar_observacao");
  const review = courseAuthoringGuidanceForCall("preparar_revisao");
  const decision = courseAuthoringGuidanceForCall("decidir_observacao");
  const inspectionText = inspection.instructions.join(" ");
  const reviewText = review.instructions.join(" ");
  const decisionText = decision.instructions.join(" ");
  const sourceText = courseAuthoringGuidanceForCall("consultar_fontes")
    .instructions.join(" ");
  const componentText = courseAuthoringGuidanceForCall("consultar_componentes")
    .instructions.join(" ");
  assert.equal(inspection.phase, "inspection");
  assert.equal(registration.phase, "inspection");
  assert.equal(editing.phase, "inspection");
  assert.deepEqual(registration.instructions, inspection.instructions);
  assert.deepEqual(editing.instructions, inspection.instructions);
  assert.equal(review.phase, "linguistic_didactic_review");
  assert.equal(decision.phase, "review_repair");
  assert.match(inspectionText, /cada observação uma vez.*vários alvos/iu);
  assert.match(inspectionText, /todas as páginas.*aberta ou considerada.*pendente.*decisão humana por incidência/iu);
  assert.match(inspectionText, /A correção não equivale à aprovação/iu);
  assert.match(inspectionText, /editar_observacao.*referência e a versão exata.*alteração concorrente.*reler.*conciliar/iu);
  assert.match(decisionText, /versões exatas.*confirmar persistência.*não aprova nem elimina observações/iu);
  assert.match(decisionText, /decidir_observacao.*autorização humana inequívoca.*versões e alvos apresentados/iu);
  assert.match(decisionText, /Aprovação parcial conserva as demais incidências/iu);
  assert.match(inspectionText, /progressão, pré-requisitos, transições, exemplos ou prática/iu);
  // Resposta perdida na inspeção recupera pela própria operação, com o recibo
  // conferido antes da leitura da base.
  assert.match(decisionText, /Após resposta perdida, repita registrar_inspecao com a referência e o parecer originais/u);
  assert.match(decisionText, /com recibo, a repetição devolve o parecer salvo somente se a base e o parecer continuarem vigentes/u);
  assert.match(decisionText, /sem recibo, a base lida é validada antes de registrar/u);
  assert.match(decisionText, /retomar_correcao não se aplica à inspeção/u);
  assert.match(decisionText, /Base alterada é conflito, não escrita incerta/u);
  assert.match(reviewText, /inspecionar, observar, pedir revisão.*propor reparo.*reinspecionar/iu);
  assert.match(reviewText, /não apenas os alvos anotados/iu);
  assert.match(sourceText, /referência humana, o papel efetivo.*Âncora ou trecho/iu);
  assert.match(sourceText, /Fonte e Âncora continuam contestáveis/iu);
  assert.match(componentText, /condensação evitável.*proposta concreta.*revisão/iu);
  assert.match(componentText, /não uma quota de diversidade/iu);
  assert.match(componentText, /função.*papel e lugar.*estrutura e operação/iu);
});

test("#271 MCP e Actions preservam consulta, revisão, Observação e correção humanas", () => {
  const values = {
    consultar_observacoes: {
      curso: "Redes para iniciantes",
      microssequencia: fixture.scope.id,
      unidades: [4, 7],
      somenteAbertas: true
    },
    preparar_revisao: {
      curso: "Redes para iniciantes",
      microssequencia: fixture.scope.id,
      unidades: fixture.affectedContext.map(({ studyUnitId }) => studyUnitId)
    },
    registrar_observacao: {
      curso: "Redes para iniciantes",
      unidades: fixture.openObservations.map(({ targetStudyUnitId }) => targetStudyUnitId),
      texto: "A condição de roteamento continua ambígua.",
      categoria: "confusing"
    },
    aplicar_correcoes: {
      curso: "Redes para iniciantes",
      correcoes: fixture.affectedContext.filter(({ requiresRepair }) => requiresRepair)
        .map(({ studyUnitId }) => ({
          unidade: studyUnitId,
          conteudo: {
            title: `Reparo de ${studyUnitId}`,
            role: "theory",
            content: [{
              id: `reparo-${studyUnitId}`,
              package: "aralearn.resource.paragraph",
              version: "1.0.0",
              data: { text: "Conteúdo integral corrigido para o percurso afetado." }
            }],
            response: null,
            feedback: [],
            topics: []
          },
          fontes: []
        }))
    }
  };
  for (const [name, value] of Object.entries(values)) {
    validate(COURSE_HUMAN_TASKS, name, value);
    validate(actionTools, name, value);
  }
  assert.equal(Object.hasOwn(values.registrar_observacao, "batchId"), false);
  assert.equal(values.aplicar_correcoes.correcoes.length, 4);
});

test("#271 contratos preservam alvos múltiplos, versões e inspeção sem lote", () => {
  const observationSchema = COURSE_HUMAN_TASKS.find(({ name }) =>
    name === "registrar_observacao"
  ).inputSchema;
  const validateObservation = new Ajv2020({ strict: false }).compile(observationSchema);
  const observation = fixture.openObservations.map(({ targetStudyUnitId }) => targetStudyUnitId);
  assert.equal(validateObservation({
    curso: "Redes para iniciantes",
    unidades: observation,
    texto: "O exemplo contradiz a condição ensinada."
  }), true);
  assert.equal(validateObservation({
    curso: "Redes para iniciantes",
    unidades: [observation[0], observation[0]],
    texto: "Alvo repetido."
  }), false, "uma observação não deve duplicar o mesmo alvo");
  assert.equal(validateObservation({
    curso: "Redes para iniciantes",
    texto: "Sem alvo."
  }), false);

  const editSchema = COURSE_HUMAN_TASKS.find(({ name }) =>
    name === "editar_observacao"
  ).inputSchema;
  const validateEdit = new Ajv2020({ strict: false }).compile(editSchema);
  const observationReference = {
    annotationId: fixture.openObservations[0].annotationId,
    annotationVersion: 1,
    targetKind: "study_unit",
    targetId: observation[0]
  };
  assert.equal(validateEdit({
    curso: "Redes para iniciantes",
    observacao: observationReference,
    texto: "Texto revisto."
  }), true);
  assert.equal(validateEdit({
    curso: "Redes para iniciantes",
    observacao: { ...observationReference, annotationVersion: 0 },
    texto: "Texto revisto."
  }), false, "a edição exige versão positiva da observação");

  const inspectionSchema = COURSE_HUMAN_TASKS.find(({ name }) =>
    name === "registrar_inspecao"
  ).inputSchema;
  const validateInspection = new Ajv2020({ strict: false }).compile(inspectionSchema);
  const inspectionReport = {
    referencia: "referencia-inspecao",
    parecer: {
      outcome: "needs_attention",
      findings: [{
        dimension: "alignment",
        reason: "A condição de roteamento precisa ser ensinada antes da prática."
      }]
    }
  };
  assert.equal(validateInspection(inspectionReport), true);
  assert.equal(validateInspection({ ...inspectionReport, batchId: "lote-1" }), false,
    "a inspeção não aceita entidade de lote");
});

test("#271 Fontes, componentes e parâmetro seguinte permanecem casos focais", () => {
  const values = {
    consultar_fontes: {
      curso: "Redes para iniciantes",
      fonte: fixture.sources[1].citationText,
      unidade: fixture.initialInspection.targetStudyUnitId
    },
    consultar_componentes: {
      busca: "fluxo",
      funcao: "Preservar a sequência condição, escolha e encaminhamento.",
      componente: fixture.representationAudit.componentRef
    },
    ajustar_configuracao: {
      curso: "Redes para iniciantes",
      microssequencia: fixture.parameterChange.scope.ref,
      condicao: "fixada_pelo_autor",
      parametros: {
        oportunidades_distintas_por_requisito: fixture.parameterChange.effectiveValue
      }
    }
  };
  for (const [name, value] of Object.entries(values)) {
    validate(COURSE_HUMAN_TASKS, name, value);
    validate(actionTools, name, value);
  }
  assert.equal(fixture.sources[0].factualSupport, false);
  assert.equal(fixture.sources.every(({ contestable }) => contestable), true);
  assert.equal(fixture.parameterChange.appliesTo, "next_generation_or_revision");
});

test("orientação de planejamento preserva conceitos novos e relações em recorte amplo", () => {
  const planning = courseAuthoringGuidanceForCall("consultar_planejamento")
    .instructions.join(" ");
  const materialization = courseAuthoringGuidanceForCall("preparar_materializacao")
    .instructions.join(" ");

  assert.match(planning, /Conte cada ideia ou relação ainda desconhecida/iu);
  assert.match(planning, /inclusive as que um único título reúne/iu);
  assert.match(planning, /Respeite o teto por unidade/iu);
  assert.match(planning, /Quando duas noções novas precisam ser relacionadas.*ensinar também a relação/iu);
  assert.match(planning, /Confira o que o aluno já pode usar/iu);
  assert.match(materialization, /Use o que as unidades anteriores ensinaram/iu);
  assert.match(materialization, /Se surgir outra dificuldade, desenvolva-a na próxima unidade/iu);
  assert.match(materialization, /A prática verifica o que já foi ensinado/iu);
});

test("#271 OpenAPI usa somente as tarefas humanas e o resultado curto", () => {
  for (const name of [
    "consultar_observacoes", "preparar_revisao", "registrar_observacao",
    "aplicar_correcoes", "consultar_fontes", "consultar_componentes",
    "ajustar_configuracao"
  ]) {
    const wire = encodeCourseActionTaskRequest(name, {});
    const operation = openApi.paths[`/${wire.operationName}`]?.post;
    assert.ok(operation, name);
    assert.equal(operation.operationId, wire.operationName);
    if (wire.operationName !== name) {
      const schema = operation.requestBody.content["application/json"].schema;
      assert.ok(schema.properties.tarefa.enum.includes(name));
      assert.ok(schema.oneOf.some(branch => branch.properties.tarefa.enum.includes(name)));
    }
  }
  assert.deepEqual(openApi.components.schemas.HumanTaskResult.required, [
    "result", "deepLink", "nextDecision"
  ]);
  assert.ok(fixture.coordination.proposal.length < 120);
  assert.equal((fixture.coordination.nextDecision.match(/\?/gu) || []).length, 1);
});
