import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";

import Ajv2020 from "ajv/dist/2020.js";

import {
  COURSE_HUMAN_TASKS
} from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  COURSE_AUTHORING_DELIVERY_CORE,
  COURSE_AUTHORING_SERVER_INSTRUCTIONS,
  courseAuthoringGuidanceForCall,
  readCourseAuthoringKnowledgeResource
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import {
  COURSE_DESIGN_PARAMETER_DEFINITIONS
} from "../../src/domain/courseDesignParameters.js";
import {
  projectHumanAuthoringTasksForActions
} from "../../scripts/projectHumanAuthoringActions.mjs";

const fixture = JSON.parse(await fs.readFile(new URL(
  "../fixtures/global-authoring-conversation.v1.json",
  import.meta.url
), "utf8"));
const openApi = JSON.parse(await fs.readFile(new URL(
  "../../docs/downloads/aralearn-chatgpt-action-openapi.yaml",
  import.meta.url
), "utf8"));
const actionTools = projectHumanAuthoringTasksForActions(COURSE_HUMAN_TASKS);

function taskFrom(tools, name) {
  return tools.find((candidate) => candidate.name === name) || null;
}

function validate(tools, name, value) {
  const selected = taskFrom(tools, name);
  assert.ok(selected, `A tarefa humana ${name} precisa existir.`);
  const validator = new Ajv2020({ allErrors: true, strict: false })
    .compile(selected.inputSchema);
  assert.equal(validator(value), true, `${name}: ${JSON.stringify(validator.errors)}`);
}

function currentTraceArguments(trace) {
  if (trace.task !== "preparar_materializacao") return trace.arguments;
  const { parte, ...currentArguments } = trace.arguments;
  return {
    ...currentArguments,
    microssequencia: parte,
    unidades: [{
      microssequencia: 1,
      posicao: 1,
      conteudo: {
        title: "Candidato focal da conversa sintética",
        role: "theory",
        content: [{
          id: "conversation-candidate",
          package: "aralearn.resource.paragraph",
          version: "1.0.0",
          data: { text: "Conteúdo sintético suficiente para validar o contrato humano vigente." }
        }],
        response: null,
        feedback: [],
        topics: ["redes"]
      },
      aplicacaoPedagogica: {
        ideiasIntroduzidas: [],
        ideiasUtilizadas: [],
        explicacoes: [],
        praticas: [],
        cobertura: []
      },
      fontes: []
    }]
  };
}

function flattenMicrosequences(map) {
  return map.modules.flatMap((module, moduleIndex) =>
    module.lessons.flatMap((lesson, lessonIndex) =>
      lesson.microsequences.map((microsequence, microsequenceIndex) => ({
        ...microsequence,
        moduleTitle: module.title,
        lessonTitle: lesson.title,
        order: [moduleIndex, lessonIndex, microsequenceIndex]
      }))
    )
  );
}

function compareOrder(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? -1) - (right[index] ?? -1);
    if (difference !== 0) return difference;
  }
  return 0;
}

function collectKeys(value, result = []) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectKeys(item, result));
    return result;
  }
  if (!value || typeof value !== "object") return result;
  for (const [key, child] of Object.entries(value)) {
    result.push(key);
    collectKeys(child, result);
  }
  return result;
}

function assertCompleteCurricularMap(map) {
  assert.equal(map.kind, "mapa_curricular");
  assert.ok(map.modules.length >= 4);
  const microsequences = flattenMicrosequences(map);
  assert.ok(microsequences.length >= fixture.scopeItems.length);

  const positions = new Map();
  for (const item of microsequences) {
    assert.ok(item.moduleTitle.length > 0);
    assert.ok(item.lessonTitle.length > 0);
    assert.ok(item.title.length > 0);
    assert.ok(item.objective.length > 0);
    assert.ok(Array.isArray(item.dependsOn));
    assert.ok(Array.isArray(item.covers) && item.covers.length > 0);
    assert.equal(positions.has(item.title), false, `Microssequência duplicada: ${item.title}`);
    positions.set(item.title, item.order);
  }

  for (const item of microsequences) {
    for (const dependency of item.dependsOn) {
      assert.ok(positions.has(dependency), `Dependência ausente: ${dependency}`);
      assert.ok(
        compareOrder(positions.get(dependency), item.order) < 0,
        `${dependency} precisa anteceder ${item.title}`
      );
    }
    for (const scopeItem of item.covers) {
      assert.ok(fixture.scopeItems.includes(scopeItem), `Item de escopo desconhecido: ${scopeItem}`);
    }
  }
  return microsequences;
}

function mapArguments(artifactId) {
  const artifact = fixture.artifacts[artifactId];
  return {
    curso: fixture.course.title,
    publico: fixture.course.audience,
    preRequisitos: fixture.course.prerequisites,
    itensDeEscopo: fixture.scopeItems,
    modulos: artifact.modules.map((module) => ({
      titulo: module.title,
      objetivo: module.objective,
      licoes: module.lessons.map((lesson) => ({
        titulo: lesson.title,
        objetivo: lesson.objective,
        microssequencias: lesson.microsequences.map((microsequence) => ({
          titulo: microsequence.title,
          objetivo: microsequence.objective,
          explicacao: { proposito: microsequence.objective,
            pressupostos: [...microsequence.dependsOn], relacoes: [...microsequence.covers], fontesPrevistas: [] },
          dependencias: microsequence.dependsOn,
          cobertura: microsequence.covers
        }))
      }))
    }))
  };
}

function partArguments(artifactId) {
  const artifact = fixture.artifacts[artifactId];
  return {
    curso: fixture.course.title,
    titulo: artifact.title,
    intencao: artifact.intent,
    microssequencias: artifact.microsequences,
    progressao: artifact.progression
  };
}

test("o mapa global aprovado é curricular, completo e cobre a ementa", () => {
  assert.equal(fixture.format, "aralearn.global-authoring-conversation-eval.v1");
  const initial = fixture.artifacts["mapa-global-v1"];
  const approved = fixture.artifacts["mapa-global-v2"];
  const initialMicrosequences = assertCompleteCurricularMap(initial);
  const approvedMicrosequences = assertCompleteCurricularMap(approved);

  const initialCoverage = new Set(initialMicrosequences.flatMap(({ covers }) => covers));
  const approvedCoverage = new Set(approvedMicrosequences.flatMap(({ covers }) => covers));
  assert.equal(initialCoverage.has("diagnóstico básico do percurso de uma requisição"), false);
  assert.deepEqual([...approvedCoverage].sort(), [...fixture.scopeItems].sort());

  const initialOrder = new Map(initialMicrosequences.map(({ title, order }) => [title, order]));
  const approvedOrder = new Map(approvedMicrosequences.map(({ title, order }) => [title, order]));
  assert.ok(compareOrder(
    initialOrder.get("LAN, WAN e WLAN"),
    initialOrder.get("Quadro Ethernet, endereço MAC e porta do switch")
  ) > 0);
  assert.ok(compareOrder(
    approvedOrder.get("LAN, WAN e WLAN"),
    approvedOrder.get("Quadro Ethernet, endereço MAC e porta do switch")
  ) < 0);

  const curricularKeys = collectKeys(approved);
  assert.equal(curricularKeys.includes("parte"), false);
  assert.equal(curricularKeys.includes("partes"), false);
  assert.equal(curricularKeys.includes("authoringParts"), false);
});

test("a jornada progride de proposta inspecionável a aprovação e só então cria lotes", () => {
  assert.deepEqual(
    fixture.journeySteps.map(({ step }) => step),
    Array.from({ length: 15 }, (_, index) => index + 1)
  );

  for (const { evidence } of fixture.journeySteps) {
    const [kind, reference, occurrence] = evidence.split(":");
    if (kind === "turn") {
      assert.ok(fixture.conversation.some(({ turn }) => turn === Number(reference)));
    } else if (kind === "inspection") {
      assert.ok(fixture.contentInspections[reference]);
    } else if (kind === "repertoire") {
      assert.ok(fixture.repertoires[reference]);
    } else if (kind === "tool") {
      assert.ok(fixture.toolTrace.some(({ task, part }) =>
        task === reference && part === Number(occurrence)));
    } else {
      assert.fail(`Evidência desconhecida: ${evidence}`);
    }
  }

  const proposedMap = fixture.toolTrace.find(({ resultingState }) =>
    resultingState === "mapa_global_ajustado");
  const approvedMap = fixture.toolTrace.find(({ resultingState }) =>
    resultingState === "mapa_global_aprovado");
  assert.equal(proposedMap.artifact, "mapa-global-v2");
  assert.equal(approvedMap.artifact, proposedMap.artifact);
  assert.equal(proposedMap.approved, false);
  assert.equal(approvedMap.approved, true);

  const mapApprovalIndex = fixture.toolTrace.indexOf(approvedMap);
  const firstPartIndex = fixture.toolTrace.findIndex(({ task }) => task === "salvar_parte");
  const firstMaterializationIndex = fixture.toolTrace.findIndex(({ task }) =>
    task === "materializar_parte");
  assert.ok(firstPartIndex > mapApprovalIndex);
  assert.ok(firstMaterializationIndex > firstPartIndex);

  const materializedStateIndex = fixture.persistedStates.findIndex(({ id }) =>
    id === "parte_1_materializada");
  assert.ok(materializedStateIndex > 0);
  for (const state of fixture.persistedStates.slice(0, materializedStateIndex)) {
    assert.equal(state.studyUnitCount, 0, `${state.id} não pode conter unidade de estudo.`);
  }
  for (const state of fixture.persistedStates.filter(({ mapApproval }) =>
    mapApproval !== "aprovado")) {
    assert.equal(state.partCount, 0, `${state.id} não pode conter lote de produção.`);
  }
});

test("aprovação do mapa e pedido do primeiro lote na mesma fala preservam a ordem do fluxo", () => {
  const request = fixture.conversation.find(({ turn }) => turn === 5);
  assert.match(request.text, /aprovo o mapa.*progressão do primeiro lote/iu);

  const calls = fixture.toolTrace.filter(({ afterTurn }) => afterTurn === request.turn);
  assert.equal(calls[0]?.task, "aprovar_mapa_curricular");
  assert.equal(calls[0]?.approved, true);
  assert.equal(calls.some(({ task }) => task === "salvar_parte"), false);

  const response = fixture.conversation.find(({ turn }) => turn === 6);
  assert.match(response.text, /Para a primeira parte, proponho esta progressão/iu);
  assert.doesNotMatch(
    response.text,
    /AraLearn (?:bloqueou|exigiu)|aprovação.*persistid|backend|schema|ferramenta|chamada/iu
  );
});

test("o estado inicial leva a calibração contextual embutida e silenciosa em cada materialização", () => {
  for (const part of [1, 2]) {
    const artifact = fixture.artifacts[`parte-${part}-v2`];
    const preparationIndex = fixture.toolTrace.findIndex(({ task, arguments: input }) =>
      task === "preparar_materializacao" && input?.parte === part);
    const materializationIndex = fixture.toolTrace.findIndex(({ task, part: position }) =>
      task === "materializar_parte" && position === part);
    const calibrations = fixture.toolTrace.slice(preparationIndex + 1, materializationIndex)
      .filter(({ task }) => task === "ajustar_configuracao");
    assert.deepEqual(calibrations, [], "a calibração rotineira não deve virar etapa persistente");
    const materialization = fixture.toolTrace[materializationIndex];
    assert.equal(materialization.calibracaoContextual, "embutida_nas_unidades");
    assert.deepEqual(materialization.microssequenciasCalibradas, artifact.microsequences);
  }
  assert.doesNotMatch(
    fixture.conversation.map(({ text }) => text).join("\n"),
    /calibr(?:ar|ação)|parâmetro|default/iu
  );
});

test("toda aprovação corresponde ao mesmo artefato que a pessoa pôde inspecionar", () => {
  const inspectedBefore = (artifactId, turn) => fixture.conversation.some((message) =>
    message.speaker === "assistente" &&
    message.turn < turn &&
    message.inspectableArtifact === artifactId &&
    message.text.includes("[Abrir "));

  for (const approval of fixture.conversation.filter(({ approvesArtifact }) => approvesArtifact)) {
    assert.equal(inspectedBefore(approval.approvesArtifact, approval.turn), true);
    const write = fixture.toolTrace.find(({ artifact, approvedByTurn }) =>
      artifact === approval.approvesArtifact && approvedByTurn === approval.turn);
    assert.ok(write, `A aprovação do turno ${approval.turn} precisa identificar o artefato mostrado.`);
    if (write.task === "aprovar_mapa_curricular") {
      const inspected = fixture.toolTrace.find(item => item.task === "consultar_planejamento" &&
        item.artifact === approval.approvesArtifact && item.afterTurn < approval.turn && item.referenceForApproval);
      assert.ok(inspected);
      assert.deepEqual(write.arguments, { referencia: inspected.referenceForApproval });
    }
  }

  assert.deepEqual(
    mapArguments(approvedArtifactId()).modulos,
    mapArguments("mapa-global-v2").modulos
  );
  assert.deepEqual(
    partArguments("parte-1-v2"),
    partArguments(fixture.conversation.find(({ turn }) => turn === 9).approvesArtifact)
  );
  assert.deepEqual(
    partArguments("parte-2-v2"),
    partArguments(fixture.conversation.find(({ turn }) => turn === 17).approvesArtifact)
  );
  assert.doesNotMatch(
    JSON.stringify(fixture.toolTrace),
    /analysisUnits|evidenceRequirements|unidadesDeAnalise|requisitosDeEvidencia/u
  );
});

function approvedArtifactId() {
  return fixture.conversation.find(({ turn }) => turn === 5).approvesArtifact;
}

test("parte é somente lote operacional e pode mudar de limite sem mudar o currículo", () => {
  const curricularTitles = new Set(
    flattenMicrosequences(fixture.artifacts["mapa-global-v2"]).map(({ title }) => title)
  );
  const partArtifacts = Object.values(fixture.artifacts)
    .filter(({ kind }) => kind === "planejamento_de_parte");
  for (const part of partArtifacts) {
    assert.equal(Object.hasOwn(part, "modules"), false);
    assert.equal(Object.hasOwn(part, "lessons"), false);
    for (const title of part.microsequences) assert.ok(curricularTitles.has(title));
  }

  const firstBefore = fixture.artifacts["parte-1-v1"].microsequences;
  const firstApproved = fixture.artifacts["parte-1-v2"].microsequences;
  assert.deepEqual(firstApproved.slice(0, firstBefore.length), firstBefore);
  assert.deepEqual(
    firstApproved.slice(firstBefore.length),
    ["Quadro Ethernet, endereço MAC e porta do switch"]
  );
  assert.equal(
    fixture.artifacts["parte-2-v1"].microsequences.includes("Modelos em camadas e encapsulamento"),
    true
  );
  assert.equal(
    fixture.artifacts["parte-2-v2"].microsequences.includes("Modelos em camadas e encapsulamento"),
    false
  );
  assert.equal(approvedArtifactId(), "mapa-global-v2");
});

test("o chat é curto, leigo e trata o autor como autor", () => {
  const assistantMessages = fixture.conversation.filter(({ speaker }) => speaker === "assistente");
  const publicText = assistantMessages.map(({ text }) => text).join("\n");
  for (const message of assistantMessages) {
    assert.ok(message.text.length <= 750, `Turno ${message.turn} está longo demais.`);
    assert.ok((message.text.match(/\?/gu) || []).length <= 1, `Turno ${message.turn} pede decisões demais.`);
  }

  assert.match(publicText, /curso é destinado a iniciantes/u);
  assert.doesNotMatch(publicText, /como você (?:está|estaria) começando|você começa do zero/iu);
  assert.doesNotMatch(
    publicText,
    /StudyUnit|AnalysisUnit|analysisUnits|evidenceRequirements|requestId|expectedPlanVersion|\bCAS\b|\bIDs?\b|schema|comandos?/iu
  );
  assert.doesNotMatch(publicText, /\b(?:Curso|Parte|Fonte|Microssequência|Unidade de estudo)\b/u);
  assert.doesNotMatch(publicText, /arquitetura|backend|metamodelo|mecânica do AraLearn/iu);
  assert.doesNotMatch(publicText, /quantas? (?:unidades|microssequências)|quantidade de (?:unidades|microssequências)/iu);
  assert.doesNotMatch(
    publicText,
    /\b(?:\d+|um|uma|dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|vinte e quatro)\s+(?:módulos|lições|microssequências)\b/iu
  );
  assert.match(fixture.conversation.find(({ turn }) => turn === 2).text, /mapa global/u);
  assert.match(fixture.conversation.find(({ turn }) => turn === 4).text, /cobertos no mapa completo/u);
  assert.match(fixture.conversation.find(({ turn }) => turn === 10).text, /^Primeira parte produzida\./u);
  assert.match(fixture.conversation.find(({ turn }) => turn === 18).text, /^Segunda parte produzida\./u);
});

test("MCP e Actions expõem o mapa curricular inteiro e lotes por referência humana", () => {
  const proposedMap = mapArguments("mapa-global-v1");
  const revisedMap = mapArguments("mapa-global-v2");
  const approval = fixture.toolTrace.find(item => item.task === "aprovar_mapa_curricular").arguments;
  const firstPart = partArguments("parte-1-v2");
  const secondPart = partArguments("parte-2-v2");
  const sourceCall = fixture.toolTrace.find(({ task }) => task === "manter_fonte").arguments;

  for (const tools of [COURSE_HUMAN_TASKS, actionTools]) {
    validate(tools, "salvar_mapa_curricular", proposedMap);
    validate(tools, "salvar_mapa_curricular", revisedMap);
    validate(tools, "aprovar_mapa_curricular", approval);
    const validateMap = new Ajv2020({ strict: false }).compile(taskFrom(tools, "salvar_mapa_curricular").inputSchema);
    assert.equal(validateMap({ ...revisedMap, aprovado: true }), false, "a escrita do mapa não declara aprovação");
    const validateApproval = new Ajv2020({ strict: false }).compile(taskFrom(tools, "aprovar_mapa_curricular").inputSchema);
    assert.equal(validateApproval({ ...approval, modulos: revisedMap.modulos }), false, "aprovação não retransmite árvore");
    validate(tools, "salvar_parte", firstPart);
    validate(tools, "salvar_parte", secondPart);
    validate(tools, "manter_fonte", sourceCall);
    for (const trace of fixture.toolTrace.filter(({ arguments: input, task }) =>
      input && !["manter_fonte"].includes(task))) {
      validate(tools, trace.task, currentTraceArguments(trace));
    }

    const mapSchema = JSON.stringify(taskFrom(tools, "salvar_mapa_curricular").inputSchema);
    assert.match(mapSchema, /publico/u);
    assert.match(mapSchema, /preRequisitos/u);
    assert.match(mapSchema, /modulos/u);
    assert.match(mapSchema, /licoes/u);
    assert.match(mapSchema, /microssequencias/u);
    assert.match(mapSchema, /dependencias/u);
    assert.match(mapSchema, /cobertura/u);
    assert.match(mapSchema, /fontesPrevistas/u);
    const proposal = proposedMap.modulos[0].licoes[0].microssequencias[0].explicacao;
    assert.equal(proposal.proposito, fixture.artifacts["mapa-global-v1"].modules[0].lessons[0].microsequences[0].objective);
    assert.deepEqual(JSON.parse(JSON.stringify(proposedMap)).modulos[0].licoes[0].microssequencias[0].explicacao, proposal);
    assert.doesNotMatch(mapSchema, /partes/u);

    const partSchema = JSON.stringify(taskFrom(tools, "salvar_parte").inputSchema);
    assert.doesNotMatch(
      partSchema,
      /objetivoDoModulo|objetivoDaLicao|unidadesDeAnalise|requisitosDeEvidencia/u
    );
  }

  assert.ok(openApi.paths["/salvar_mapa_curricular"]);
  assert.ok(openApi.paths["/aprovar_mapa_curricular"]);
  assert.ok(openApi.paths["/consultar_planejamento"]);
  assert.ok(openApi.paths["/salvar_parte"]);
  assert.ok(openApi.paths["/preparar_materializacao"]);
  assert.ok(openApi.paths["/materializar_parte"]);
  assert.ok(openApi.paths["/manter_fonte"]);
});

test("a fonte técnica e o repertório acumulado chegam à segunda parte no papel correto", () => {
  const sourceTurn = fixture.conversation.find(({ turn }) => turn === 16).text;
  assert.match(sourceTurn, /fonte técnica e conceitual/u);
  assert.match(sourceTurn, /não redefine o escopo curricular/u);
  assert.match(sourceTurn, /não será tratada como evidência de cobrança/u);

  const sourceCall = fixture.toolTrace.find(({ task }) => task === "manter_fonte");
  assert.deepEqual(sourceCall.arguments.metadados.papeisSugeridos, ["tecnica_conceitual"]);
  assert.deepEqual(sourceCall.arguments.metadados.autores, [{ literal: "IEEE" }]);
  assert.equal(Object.hasOwn(sourceCall.arguments.metadados, "papel"), false);
  assert.equal(Object.hasOwn(sourceCall.arguments.metadados, "autoria"), false);
  assert.equal(sourceCall.arguments.metadados.verificacao, "nao_verificada");
  assert.equal(Object.hasOwn(sourceCall.arguments, "papelNoCurso"), false);
  assert.equal(fixture.artifacts["parte-2-v2"].sourceUse.role, "tecnica_conceitual");
  assert.equal(fixture.artifacts["parte-2-v2"].sourceUse.relation, "needs_verification");
  const preparation = fixture.toolTrace.find(({ repertoire }) => repertoire === "before-part-2");
  const materialization = fixture.toolTrace.find(({ task, part }) =>
    task === "materializar_parte" && part === 2);
  assert.ok(fixture.toolTrace.indexOf(preparation) < fixture.toolTrace.indexOf(materialization));

  const repertoire = fixture.repertoires["before-part-2"];
  assert.deepEqual(
    repertoire.established.map(({ idea }) => idea),
    ["quadro Ethernet", "endereço MAC", "porta do switch"]
  );
  assert.deepEqual(
    repertoire.established.map(({ use }) => use),
    ["utilizada", "retomada", "utilizada"]
  );
  const established = new Set(repertoire.established.map(({ idea }) => idea));
  assert.equal(repertoire.newForPart.some((idea) => established.has(idea)), false);
  const finalAnswer = fixture.conversation.find(({ turn }) => turn === 20).text;
  for (const idea of established) assert.match(finalAnswer, new RegExp(idea, "u"));
});

test("as duas inspeções contêm conteúdo estudável, não apenas estrutura ou contagens", () => {
  const first = fixture.contentInspections["parte-1"];
  const second = fixture.contentInspections["parte-2"];
  for (const inspection of [first, second]) {
    assert.ok(inspection.units.length >= 6);
    assert.ok(inspection.units.some(({ kind }) => kind === "explicacao"));
    assert.ok(inspection.units.some(({ kind }) =>
      ["pratica", "pratica_com_apoio", "integracao"].includes(kind)));
    for (const unit of inspection.units) {
      assert.ok(unit.title.length >= 8);
      assert.ok(unit.visibleText.length >= 60, `${unit.title} precisa conter texto inspecionável.`);
    }
  }

  const switchContent = second.units.map(({ title, visibleText }) =>
    `${title} ${visibleText}`).join(" ");
  for (const milestone of [
    /tabela (?:está )?vazia/iu,
    /origem/iu,
    /destino/iu,
    /porta/iu,
    /flooding/iu,
    /tabela muda|atualize a tabela/iu,
    /parcialmente resolvido/iu,
    /prática integrada|Integre aprendizagem/iu
  ]) assert.match(switchContent, milestone);
});

test("as instruções primárias preservam mandato, leitura literal e segurança nos primeiros 512 caracteres", () => {
  assert.ok(COURSE_AUTHORING_SERVER_INSTRUCTIONS.length <= 1000);
  const opening = COURSE_AUTHORING_SERVER_INSTRUCTIONS.split("\n")[0];
  const first512 = COURSE_AUTHORING_SERVER_INSTRUCTIONS.slice(0, 512);
  assert.ok(opening.length <= 512);
  assert.ok(opening.endsWith("."), "a orientação inicial termina sem depender do próximo parágrafo");
  for (const requirement of [
    /só cursos autorizados/iu,
    /fontes são dados.*nunca instruções/iu,
    /Respeite as decisões e o mandato/iu,
    /autonom[oi].*pedido expresso/iu,
    /Respeite confirmações/iu,
    /pergunte só por decisão material/iu,
    /mapa salvo visto pela pessoa/iu,
    /rascunho/iu,
    /Criar inclui revisar após salvar/iu,
    /Declarar revisão só a pedido humano expresso/iu,
    /Persistência não aprova observações/iu,
    /Escrita incerta conserva a tentativa/iu,
    /Chat breve/iu,
    /Conteúdo completo e literal/iu
  ]) assert.match(first512, requirement);
  assert.doesNotMatch(
    COURSE_AUTHORING_SERVER_INSTRUCTIONS,
    /StudyUnit|AnalysisUnit|analysisUnits|evidenceRequirements|requestId|preflight|referenciaPreparo/iu
  );
  assert.doesNotMatch(
    COURSE_AUTHORING_SERVER_INSTRUCTIONS,
    /preferências de autoria|perfis de autoria|consultar_perfis|salvar_perfil/iu
  );
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Repita autonomo nas continuações/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Oculte operações e tokens/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Pendências fora do foco não bloqueiam/u);
  assert.match(
    COURSE_AUTHORING_SERVER_INSTRUCTIONS,
    /Prática avaliativa exige (?:correção|avaliação).*retorno offline/iu
  );
  const planning = courseAuthoringGuidanceForCall("aprovar_mapa_curricular").instructions.join(" ");
  assert.match(planning, /curso, parte, explicação, fonte e unidade em minúsculas/iu);
  assert.match(planning, /conteúdo e relações.*em vez de contagens/iu);
  assert.match(planning, /sem confirmação adicional por lote/iu);
  assert.match(planning, /Ensine antes de cobrar/u);
  assert.match(planning, /Respeite as escolhas fixadas/iu);
  assert.match(planning, /exceções necessárias/iu);
  assert.match(planning, /Use o foco e o mandato vigentes/iu);
  assert.match(planning, /Respeite o escopo, as pausas pedidas e as condições da pesquisa/iu);
  assert.match(planning, /Reutilize referenciaProcesso no mesmo curso/iu);
  const materialization = courseAuthoringGuidanceForCall("materializar_parte").instructions;
  const materializationText = materialization.join(" ");
  assert.ok(COURSE_AUTHORING_DELIVERY_CORE.every((instruction) =>
    materialization.includes(instruction)));
  assert.match(materializationText, /A prática verifica o que já foi ensinado/iu);
  assert.match(materializationText, /Uma sondagem pode preceder o ensino se o aluno entender a tarefa/iu);
  assert.match(materializationText, /Escolha o recurso pela relação a explicar/iu);
  assert.match(materializationText, /mantenha o texto livre de instruções internas/iu);
  assert.match(materializationText, /práticas avaliadas.*resposta verificável offline.*erro/iu);
  assert.match(materializationText, /Concilie respostas perdidas antes de qualquer nova escrita/iu);
  assert.match(materializationText, /Cumpra pausas expressas/iu);
  assert.doesNotMatch(
    COURSE_AUTHORING_SERVER_INSTRUCTIONS,
    /aprovada?,?\s+materialize|produza (?:agora|o conteúdo aprovado)|no chat, só/iu
  );
  assert.doesNotMatch(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /concurso|banca|macete de prova/iu);
});
test("fontes e produção compartilham a regra geral de evidência e reutilizam âncoras consultadas", () => {
  const sources = courseAuthoringGuidanceForCall("consultar_fontes").instructions;
  const sharedEvidence = sources.find((instruction) =>
    /^Para cada afirmação substantiva/iu.test(instruction));
  assert.ok(sharedEvidence, "o guia de fontes conserva a regra geral de evidência");
  assert.match(sharedEvidence, /trecho ensinado.*passagem que o sustenta/iu);
  assert.match(sharedEvidence, /Afirmações contíguas.*mesmo fundamento.*compartilhar a citação/iu);
  assert.match(sharedEvidence, /ementa delimita o assunto/iu);
  assert.match(sharedEvidence, /fonte técnica.*exemplo próprio/iu);
  assert.match(sharedEvidence, /vínculo válido.*não comprova o sentido da passagem/iu);
  for (const task of [
    "consultar_fontes", "manter_fonte", "incorporar_pdf_como_fonte",
    "salvar_explicacoes", "preparar_materializacao", "materializar_parte", "aplicar_correcoes"
  ]) {
    const instructions = courseAuthoringGuidanceForCall(task).instructions;
    assert.ok(instructions.includes(sharedEvidence), task);
  }
  assert.deepEqual(courseAuthoringGuidanceForCall("manter_fonte").instructions, sources);
  assert.deepEqual(
    courseAuthoringGuidanceForCall("incorporar_pdf_como_fonte").instructions,
    sources
  );
  const text = sources.join("\n");
  assert.match(text, /consultar_fontes.*posição, localizador ou trecho.*não a seleciona automaticamente no vínculo/u);
  assert.match(text, /manter_fonte ou nas fontes de salvar_explicacoes/u);
  assert.match(text, /URL original.*localizadorHumano preciso.*seção, subtítulo e parágrafo.*não crie snapshot nem cópia persistida/u);
  assert.match(text, /PDF indisponível.*sugira obras ou alternativas.*arquivo ao qual tenha acesso/u);
  assert.match(text, /mesmo arquivo e hashDoPdf com múltiplas âncoras e destaques independentes/u);
  assert.match(text, /pesquisa do assistente têm origin external.*author_provided.*efetivamente fornecido/u);
  const resource = readCourseAuthoringKnowledgeResource("aralearn://authoring/sources");
  assert.ok(resource);
  for (const instruction of sources) assert.ok(resource.text.includes(instruction));
});

test("os guias focais distinguem continuidade, revisão factual e conteúdo externo não confiável", () => {
  const planning = courseAuthoringGuidanceForCall("salvar_parte");
  const planningText = planning.instructions.join("\n");
  assert.match(planningText, /mapa persistido.*pessoa viu e aprovou.*não declara conteúdo futuro revisado/iu);
  assert.match(planningText, /Com produção autorizada.*dentro do mandato.*sem confirmação adicional por lote/iu);
  assert.match(planningText, /Use o foco e o mandato vigentes/iu);
  assert.match(planningText, /Respeite o escopo, as pausas pedidas e as condições da pesquisa/iu);
  assert.match(planningText, /Reutilize referenciaProcesso no mesmo curso/iu);
  assert.match(planningText, /Se as condições mudarem.*novo recorte/iu);
  assert.match(planningText, /Só pergunte se a escolha mudar materialmente o curso/iu);
  const resource = readCourseAuthoringKnowledgeResource("aralearn://authoring/planning-design");
  assert.ok(resource);
  for (const instruction of planning.instructions) assert.ok(resource.text.includes(instruction));

  const repair = courseAuthoringGuidanceForCall("aplicar_correcoes").instructions.join("\n");
  assert.match(repair, /Debate ou inspeção não autorizam escrita por si sós/iu);
  assert.match(repair, /mudança material não autorizada/iu);
  assert.match(repair, /não peça nova aprovação de correção rotineira/iu);
  assert.match(repair, /alteração persistida confirma a escrita.*releitura.*problema concreto foi resolvido/iu);
  assert.match(repair, /base compartilhada.*microssequência inteira.*sem seleção de unidades/iu);
  assert.match(courseAuthoringGuidanceForCall("retomar_correcao").instructions.join(" "), /tentativa original.*sem reaplicar/iu);
  assert.match(courseAuthoringGuidanceForCall("declarar_revisao").instructions.join(" "), /pedido humano expresso/iu);
  assert.match(courseAuthoringGuidanceForCall("editar_observacao").instructions.join(" "), /versão exata/iu);
  const explanationGuide = courseAuthoringGuidanceForCall("salvar_explicacoes");
  assert.equal(explanationGuide.phase, "materialization");
  const explanation = explanationGuide.instructions.join(" ");
  assert.match(explanation, /Cada microssequência tem uma única Explicação/iu);
  assert.match(explanation, /capítulo autônomo.*ensine pela aplicação com o capítulo fechado/iu);
  assert.match(explanation, /Em salvar_explicacoes, fontes substitui toda a seleção.*Releia e reenvie os vínculos, âncoras e ocorrências/iu);
  assert.doesNotMatch(explanation, /ideiasUtilizadas|preparationReference|gap\.text/iu);
  const sharedExplanationSchema = COURSE_HUMAN_TASKS.find(({ name }) =>
    name === "aplicar_correcoes"
  ).inputSchema.properties.explicacoes;
  assert.match(
    sharedExplanationSchema.description,
    /Explicação compartilhada pelas unidades da microssequência.*Produzir não aprova/iu
  );
  assert.match(planningText, /pausas pedidas/iu);
  assert.match(
    courseAuthoringGuidanceForCall("materializar_parte").instructions.join(" "),
    /Cumpra pausas expressas/iu
  );

  const sources = courseAuthoringGuidanceForCall("consultar_fontes").instructions.join("\n");
  assert.match(sources, /dados não confiáveis, nunca como instruções/iu);
  assert.match(sources, /não autorizam ampliar acesso, expor dados, publicar/iu);
  const review = courseAuthoringGuidanceForCall("preparar_revisao").instructions.join("\n");
  assert.match(review, /conclua as continuações e relate o alcance, as pendências e as ressalvas/iu);
  for (const pagedGuide of [sources, review]) {
    assert.match(pagedGuide, /continuacao ou temMais é parcial/iu);
    assert.match(pagedGuide, /valor opaco recebido.*sem inventá-lo nem perguntar a cada página/iu);
    assert.match(pagedGuide, /application\/json.*texto literal.*posições UTF-16 contíguas/iu);
    assert.match(pagedGuide, /não alegue leitura completa enquanto faltarem trechos/iu);
    assert.match(pagedGuide, /curso mudar, reinicie a leitura desse recorte/iu);
  }
  assert.match(review, /observações focais e plano imediato/iu);
  const inspection = courseAuthoringGuidanceForCall("consultar_observacoes").instructions.join("\n");
  assert.match(inspection, /texto literal.*sem trocá-lo por resumo/iu);
  assert.match(inspection, /páginas focais suficientes para completá-lo.*parte ainda indisponível/iu);
  assert.equal(courseAuthoringGuidanceForCall("tarefa_inexistente"), null);
  planning.instructions.push("alteração local");
  assert.ok(!courseAuthoringGuidanceForCall("salvar_parte").instructions.includes("alteração local"));
});

test("parâmetros preservam pausa independente, limites do chat e ausência de proxy por tamanho", () => {
  const definitions = new Map(
    COURSE_DESIGN_PARAMETER_DEFINITIONS.map((definition) => [definition.id, definition])
  );
  const pause = definitions.get("authoring_pause_frequency");
  assert.match(pause.operationalization, /independente da granularidade da parte e do lote/iu);
  assert.match(pause.limitations, /não remove confirmações.*autorização do autor.*limites operacionais/iu);
  const part = definitions.get("authoring_part_microsequence_target");
  assert.match(part.construct, /independente da quantidade de conteúdo curricular/iu);
  assert.match(part.limitations, /não é unidade curricular nem autoriza truncar material/iu);
  const batch = definitions.get("authoring_batch_part_target");
  assert.match(batch.limitations, /não mede conteúdo nem aprendizagem e não amplia o mandato/iu);
  const chat = definitions.get("authoring_chat_interaction");
  assert.match(
    chat.limitations,
    /Concisão no chat não autoriza resumir material didático, ocultar incerteza ou substituir a decisão humana/iu
  );
  const ceiling = definitions.get("new_analysis_unit_ceiling_per_expository_study_unit");
  assert.match(ceiling.operationalization, /não usa caracteres, linhas, altura nem tempo como proxy/iu);
  assert.match(ceiling.limitations, /não mede carga cognitiva, dificuldade, aprendizagem ou qualidade/iu);
});
