import { COURSE_DESIGN_PARAMETER_DEFINITIONS } from "../../src/domain/courseDesignParameters.js";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";

import Ajv2020 from "ajv/dist/2020.js";

import {
  COURSE_HUMAN_TASK_CATALOG_METADATA,
  COURSE_HUMAN_TASKS,
  courseHumanTasksForPrincipal
} from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  COURSE_ACTION_TASK_GROUPS,
  courseActionOperationDefinitions,
  courseActionOperationName,
  decodeCourseActionTaskRequest,
  encodeCourseActionTaskRequest
} from "../../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js";
import {
  COURSE_AUTHORING_SERVER_INSTRUCTIONS,
  COURSE_AUTHORING_GUIDES
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import {
  HUMAN_ACTION_FILE_FIELD,
  projectHumanAuthoringTasksForActions
} from "../../scripts/projectHumanAuthoringActions.mjs";

const openApiText = await fs.readFile(new URL(
  "../../docs/downloads/aralearn-chatgpt-action-openapi.yaml",
  import.meta.url
), "utf8");
const openApi = JSON.parse(openApiText);
const actionTools = projectHumanAuthoringTasksForActions(COURSE_HUMAN_TASKS);
const expectedActionGroups = {
  acesso_do_curso: ["consultar_acesso", "definir_visibilidade", "alterar_acesso",
    "definir_acesso_arquivos", "definir_politica_revisao"],
  estrutura_curricular: ["alterar_curso", "excluir_curso", "salvar_ramo_curricular",
    "mover_ramo_curricular", "duplicar_ramo_curricular", "remover_ramo_curricular", "reordenar_unidades"],
  desenho_instrucional: ["consultar_repertorio_instrucional", "manter_unidade_analise",
    "manter_requisito_evidencia", "vincular_repertorio_instrucional", "registrar_aplicacoes_instrucionais",
    "aplicar_configuracao_instrucional", "ajustar_orientacao", "ajustar_componentes"],
  preferencias_de_autoria: ["consultar_preferencias_autoria", "salvar_preferencias_autoria"],
  perfis_de_autoria: ["consultar_perfis", "salvar_perfil", "excluir_perfil",
    "prever_aplicacao_perfil", "aplicar_perfil"],
  observacoes_autorais: ["consultar_observacoes", "registrar_observacao", "editar_observacao", "registrar_inspecao", "decidir_observacao"]
};
const planningGuidance = COURSE_AUTHORING_GUIDES.planning_design.instructions.join("\n");
const materializationGuidance = COURSE_AUTHORING_GUIDES.materialization.instructions.join("\n");
const knowledgeGuidance = Object.values(COURSE_AUTHORING_GUIDES).flatMap(({ instructions }) => instructions).join("\n");
const golden = JSON.parse(await fs.readFile(new URL(
  "../fixtures/human-authoring-golden-prompts.v2.json",
  import.meta.url
), "utf8"));

const SAMPLE_THEORY_CONTENT = Object.freeze({
  title: "O papel do socket",
  role: "theory",
  content: Object.freeze([Object.freeze({
    id: "body",
    package: "aralearn.resource.paragraph",
    version: "1.0.0",
    data: Object.freeze({ text: "Um socket liga o processo ao transporte." })
  })]),
  response: null,
  feedback: Object.freeze([]),
  topics: Object.freeze(["socket"])
});

const samples = {
  registrar_inspecao: { referencia: "referencia-opaca-da-base-inspecionada",
    parecer: { summary: "Conteúdo e citações conferidos.", outcome: "consistent", findings: [],
      checks: ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension => ({
        dimension, result: "sufficient", reason: "A relação do socket com o processo é demonstrada.", evidence: ["socket"]
      })) } },
  decidir_observacao: { curso: "Redes para iniciantes", referencia: {
    annotationId: "30000000-0000-4000-8000-000000000001", annotationVersion: 2, targetSetVersion: 1,
    targets: [{ kind: "study_unit", id: "socket-unit", expectedBasisHash: "a".repeat(64) }]
  }, decisao: "aceitar_vigente", confirmado: true },
  consultar_preferencias_autoria: {},
  salvar_preferencias_autoria: { foco: "content", cadencia: "microsequence", pontosDeRevisao: ["explanation"] },
  consultar_acesso: { curso: "Redes para iniciantes" },
  definir_visibilidade: { curso: "Redes para iniciantes", visibilidade: "private", arquivos: "restricted", confirmado: true },
  alterar_acesso: { curso: "Redes para iniciantes", pessoa: "colega_fixture", operacao: "conceder", permitirCopia: false, confirmado: true },
  definir_acesso_arquivos: { curso: "Redes para iniciantes", fonte: "Manual do proxy", arquivos: "restricted", confirmado: true },
  definir_politica_revisao: { curso: "Redes para iniciantes", politica: "saved", confirmado: true },
  consultar_repertorio_instrucional: { curso: "Redes para iniciantes", microssequencia: "Sockets" },
  manter_unidade_analise: { curso: "Redes para iniciantes", operacao: "criar", enunciado: "Socket liga processo ao transporte." },
  manter_requisito_evidencia: { curso: "Redes para iniciantes", operacao: "criar", enunciado: "Identificar a porta do serviço no exemplo." },
  vincular_repertorio_instrucional: { curso: "Redes para iniciantes", microssequencia: "Sockets", analise: [1], evidencias: [1] },
  registrar_aplicacoes_instrucionais: { curso: "Redes para iniciantes", microssequencia: "Sockets", unidades: [{
    unidade: 1, modo: "expository", ideiasIntroduzidas: [1], ideiasUtilizadas: [], cobertura: [1],
    explicacoes: [{ ideia: 1, formas: ["plain_definition"] }], praticas: []
  }] },
  aplicar_configuracao_instrucional: { curso: "Redes para iniciantes", microssequencia: "Sockets", unidades: [{
    unidade: 1, calibracao: { parametros: { maximo_ideias_novas_por_unidade: 1 }, motivo: "A unidade introduz apenas a função do socket." }
  }] },
  ajustar_orientacao: { curso: "Redes para iniciantes", licao: "Sockets", orientacao: "Mantenha o mesmo exemplo de processo durante a lição." },
  ajustar_componentes: { curso: "Redes para iniciantes", microssequencia: "Sockets", disponibilidade: "todos", preferidos: ["aralearn.resource.paragraph@1.0.0"] },
  alterar_curso: { curso: "Redes para iniciantes", titulo: "Redes: processos e serviços" },
  excluir_curso: { curso: "Curso sintético para excluir" },
  salvar_ramo_curricular: { curso: "Redes para iniciantes", tipo: "licao", destino: { modulo: "Comunicação" }, titulo: "Portas", objetivo: "Relacionar portas e serviços." },
  mover_ramo_curricular: { curso: "Redes para iniciantes", alvo: { licao: "Portas" }, destino: { modulo: "Comunicação" }, posicao: 2 },
  duplicar_ramo_curricular: { curso: "Redes para iniciantes", alvo: { licao: "Portas" }, titulo: "Portas: retomada" },
  remover_ramo_curricular: { curso: "Redes para iniciantes", alvo: { licao: "Portas: retomada" } },
  reordenar_unidades: { curso: "Redes para iniciantes", alvo: { microssequencia: "Sockets" }, unidades: [2, 1] },
  aprovar_mapa_curricular: { referencia: "referencia-opaca-do-mapa-inspecionado" },
  editar_observacao: { curso: "Redes para iniciantes", observacao: {
    annotationId: "30000000-0000-4000-8000-000000000001", annotationVersion: 2,
    targetKind: "microsequence_explanation", targetId: "micro-sockets"
  }, texto: "Esclarecer a relação entre processo e socket." },
  salvar_explicacoes: { curso: "Redes para iniciantes", explicacoes: [{ microssequencia: "Sockets", conteudo: {
    title: "Processo, socket e transporte", content: SAMPLE_THEORY_CONTENT.content
  }, fontes: [] }] },
  retomar_correcao: { recuperacao: { courseId: "10000000-0000-4000-8000-000000000001",
    requestId: "original-attempt-1", operation: "course_observation_correction" } },
  declarar_revisao: { referencia: "referencia-opaca-da-base-inspecionada", declaracao: "revisado" },
  copiar_curso: { curso: "Redes para iniciantes", titulo: "Minha cópia" },
  comparar_cursos: { esquerda: { curso: "Redes para iniciantes" }, direita: { curso: "Minha cópia" } },
  exportar_autoria: { recorte: { curso: "Redes para iniciantes" } },
  guardar_audio: { curso: "Fonética", [HUMAN_ACTION_FILE_FIELD]: ["file-reference"] },
  consultar_audios: { curso: "Fonética", pagina: 1 },
  consultar_perfis: {},
  salvar_perfil: { nome: "Exposição e prática", automaticos: ["distribuicao_da_pratica"] },
  excluir_perfil: { perfil: "Exposição e prática" },
  prever_aplicacao_perfil: { curso: "Redes para iniciantes", perfil: "Exposição e prática" },
  aplicar_perfil: { curso: "Redes para iniciantes", perfil: "Exposição e prática", previa: "a".repeat(64) },
  retomar_curso: { titulo: "Redes para iniciantes" },
  consultar_planejamento: { curso: "Redes para iniciantes", parte: 2 },
  preparar_materializacao: { curso: "Redes para iniciantes", microssequencia: "Sockets", unidades: [{
    microssequencia: "Sockets",
    posicao: 1,
    conteudo: SAMPLE_THEORY_CONTENT,
    aplicacaoPedagogica: {
      ideiasIntroduzidas: ["Socket como interface"],
      ideiasUtilizadas: [],
      explicacoes: [{ ideia: "Socket como interface", formas: ["plain_definition"] }],
      praticas: [],
      cobertura: ["comunicação entre processos"]
    },
    fontes: []
  }] },
  consultar_configuracao: {
    curso: "Redes para iniciantes",
    microssequencia: "Sockets"
  },
  consultar_observacoes: {
    curso: "Redes para iniciantes",
    unidades: [4, 7],
    somenteAbertas: true
  },
  preparar_revisao: {
    curso: "Redes para iniciantes",
    microssequencia: "Roteamento",
    comparacao: { annotationId: "30000000-0000-4000-8000-000000000001", annotationVersion: 2,
      targetSetVersion: 1, targetKind: "study_unit", targetId: "socket-unit" }
  },
  consultar_fontes: { curso: "Redes para iniciantes", fonte: "Manual do proxy" },
  consultar_componentes: {
    funcao: "Representar uma sequência de decisões sem perder a ordem.",
    estrutura: "processo",
    operacao: "acompanhar",
    papel: "teoria",
    lugar: "conteudo"
  },
  criar_curso: {
    titulo: "Redes para iniciantes",
    objetivo: "Explicar como requisições chegam a serviços."
  },
  salvar_mapa_curricular: {
    curso: "Redes para iniciantes",
    publico: "Pessoas iniciantes em redes",
    preRequisitos: [],
    itensDeEscopo: ["comunicação entre processos"],
    modulos: [{
      titulo: "Comunicação",
      objetivo: "Explicar a comunicação entre processos.",
      licoes: [{
        titulo: "Sockets",
        objetivo: "Relacionar processo e transporte.",
        microssequencias: [{
          titulo: "Socket e processo",
          objetivo: "Explicar a função do socket.",
          explicacao: { proposito: "Relacionar processo, socket e transporte.",
            pressupostos: ["Processos executam programas."], relacoes: ["Socket liga processo e transporte."], fontesPrevistas: [] },
          dependencias: [],
          cobertura: ["comunicação entre processos"]
        }]
      }]
    }]
  },
  salvar_parte: {
    curso: "Redes para iniciantes",
    titulo: "Sockets",
    intencao: "Relacionar processos e comunicação em rede.",
    microssequencias: ["Socket e processo"],
    progressao: [
      "Partir de uma conversa entre processos.",
      "Relacionar o processo ao transporte por meio do socket."
    ]
  },
  materializar_parte: {
    curso: "Redes para iniciantes",
    microssequencia: "Sockets",
    preparationReference: `materialization-v1:${"0".repeat(64)}`,
    explicacoes: [{ microssequencia: "Sockets", conteudo: {
      title: "Processo, socket e transporte", content: SAMPLE_THEORY_CONTENT.content
    }, fontes: [] }],
    unidades: [{
      microssequencia: "Sockets",
      posicao: 1,
      conteudo: SAMPLE_THEORY_CONTENT,
      configuracao: {
    motivo: "Escolha contextual sintética deste teste.",
        parametros: {
          maximo_ideias_novas_por_unidade: 1,
          formas_de_explicacao: ["plain_definition"],
          oportunidades_distintas_por_requisito: 1,
          dimensoes_de_variacao_da_pratica: ["case_or_data"],
          alvo_palavras_conversa: 90,
          alvo_palavras_unidade: 180
        },
        direcaoEditorial: "Explique o mecanismo antes de nomear exceções."
      },
      aplicacaoPedagogica: {
        ideiasIntroduzidas: ["Socket como interface"],
        ideiasUtilizadas: [],
        explicacoes: [{
          ideia: "Socket como interface",
          formas: ["plain_definition"]
        }],
        praticas: [],
        cobertura: ["comunicação entre processos"]
      },
      fontes: []
    }]
  },
  ajustar_configuracao: {
    curso: "Redes para iniciantes",
    microssequencia: "Sockets",
    condicao: "fixada_pelo_autor",
    parametros: { maximo_ideias_novas_por_unidade: 1 }
  },
  registrar_observacao: {
    curso: "Redes para iniciantes",
    unidades: [4, 7],
    texto: "A condição de roteamento continua ambígua.",
    categoria: "confusing"
  },
  aplicar_correcoes: {
    curso: "Redes para iniciantes",
    correcoes: [{
      unidade: 4,
      conteudo: { ...SAMPLE_THEORY_CONTENT, title: "Regra revista" },
      fontes: []
    }]
  },
  manter_fonte: {
    curso: "Redes para iniciantes",
    metadados: {
      tipo: "document",
      papeisSugeridos: ["tecnica_conceitual"],
      titulo: "Manual do proxy"
    }
  },
  incorporar_pdf_como_fonte: {
    curso: "Redes para iniciantes",
    titulo: "Manual do proxy",
    papeisSugeridos: ["tecnica_conceitual"],
    intencao: "Manter o PDF como referência técnica do Curso.",
    [HUMAN_ACTION_FILE_FIELD]: ["file-reference"]
  }
};

function resolveReferences(value) {
  if (Array.isArray(value)) return value.map(resolveReferences);
  if (!value || typeof value !== "object") return value;
  if (value.$ref) {
    assert.ok(value.$ref.startsWith("#/components/"), value.$ref);
    const target = value.$ref.slice(2).split("/").reduce((object, key) => object[key], openApi);
    assert.ok(target, value.$ref);
    const rest = { ...value };
    delete rest.$ref;
    return { ...resolveReferences(target), ...resolveReferences(rest) };
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, resolveReferences(entry)]));
}

function operation(name) {
  return resolveReferences(openApi.paths[`/${courseActionOperationName(name)}`]?.post);
}

function taskVariant(name) {
  return operation(name).requestBody.content["application/json"].schema.oneOf
    ?.find(({ properties }) => properties?.tarefa?.enum?.[0] === name);
}

function taskInputSchema(name) {
  return taskVariant(name)?.properties.argumentos ??
    operation(name).requestBody.content["application/json"].schema;
}

function constraints(value) {
  if (Array.isArray(value)) return value.map(constraints);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "description")
    .map(([key, entry]) => [key, constraints(entry)]));
}

function visit(value, callback, path = "$") {
  if (!value || typeof value !== "object") return;
  callback(value, path);
  if (Array.isArray(value)) value.forEach((entry, index) => visit(entry, callback, `${path}[${index}]`));
  else Object.entries(value).forEach(([key, entry]) => visit(entry, callback, `${path}.${key}`));
}

test("#357 OpenAPI preserva 56 tarefas em seis grupos e 24 operações diretas", () => {
  assert.deepEqual(COURSE_ACTION_TASK_GROUPS, expectedActionGroups);
  const groupedNames = Object.values(expectedActionGroups).flat();
  const directNames = COURSE_HUMAN_TASKS.map(({ name }) => name)
    .filter(name => !groupedNames.includes(name));
  assert.equal(COURSE_HUMAN_TASKS.length, 56);
  assert.equal(Object.keys(expectedActionGroups).length, 6);
  assert.equal(groupedNames.length, 32);
  assert.equal(new Set(groupedNames).size, 32);
  assert.equal(directNames.length, 24);
  assert.equal(Object.keys(openApi.paths).length, 30);
  assert.deepEqual(Object.keys(openApi.paths).sort(),
    [...Object.keys(expectedActionGroups), ...directNames].map(name => `/${name}`).sort());
  for (const [name, tasks] of Object.entries(expectedActionGroups)) {
    const schema = resolveReferences(openApi.paths[`/${name}`].post)
      .requestBody.content["application/json"].schema;
    assert.equal(schema.type, "object", name);
    assert.equal(schema.additionalProperties, false, name);
    assert.deepEqual([...schema.required].sort(), ["argumentos", "tarefa"], name);
    assert.deepEqual(Object.keys(schema.properties).sort(), ["argumentos", "tarefa"], name);
    assert.deepEqual(schema.properties.tarefa.enum, tasks, name);
    assert.equal(schema.oneOf.length, tasks.length, name);
    assert.deepEqual(schema.oneOf.map(branch => branch.properties.tarefa.enum), tasks.map(task => [task]), name);
    for (const branch of schema.oneOf) {
      assert.equal(branch.type, "object", name);
      assert.deepEqual(Object.keys(branch.properties).sort(), ["argumentos", "tarefa"], name);
      assert.equal(branch.properties.tarefa.type, "string", name);
    }
    for (const task of tasks) assert.equal(courseActionOperationName(task), name, task);
  }
  for (const task of directNames) assert.equal(courseActionOperationName(task), task, task);
  for (const [path, { post }] of Object.entries(openApi.paths)) {
    assert.equal(post.operationId, path.slice(1));
  }
  assert.equal(openApi.info["x-aralearn-task-catalog"], COURSE_HUMAN_TASK_CATALOG_METADATA.id);
  assert.equal(
    openApi.info["x-aralearn-task-catalog-version"],
    COURSE_HUMAN_TASK_CATALOG_METADATA.version
  );
  assert.equal(COURSE_HUMAN_TASK_CATALOG_METADATA.version, "11.12.0");
  assert.equal(
    openApi.info["x-aralearn-task-catalog-fingerprint"],
    COURSE_HUMAN_TASK_CATALOG_METADATA.hash
  );
  assert.doesNotMatch(COURSE_HUMAN_TASK_CATALOG_METADATA.hash, /pending/iu);
});

test("referências humanas explicam posição ou título em MCP e OpenAPI", () => {
  const task = COURSE_HUMAN_TASKS.find(({ name }) => name === "ajustar_configuracao");
  const action = taskInputSchema("ajustar_configuracao");
  for (const field of ["microssequencia", "unidade"]) {
    assert.equal(task.inputSchema.properties[field].description, "Posição ou título.");
    assert.equal(action.properties[field].description, "Posição ou título.");
    assert.deepEqual(action.properties[field].type, ["integer", "string"]);
    assert.equal(action.properties[field].minimum, 1);
    assert.equal(action.properties[field].maximum, 1000000);
    assert.equal(action.properties[field].minLength, 1);
    assert.equal(action.properties[field].maxLength, 300);
  }
});

test("#272 metadata segue quando usar, desambiguação e hints pelo efeito real", () => {
  for (const task of COURSE_HUMAN_TASKS) {
    assert.equal(typeof task.description, "string", task.name);
    assert.ok(task.description.trim().length > 0 && task.description.length <= 300, task.name);
    assert.equal(task.annotations.openWorldHint, false, task.name);
    assert.equal(
      task.annotations.destructiveHint,
      ["manter_fonte", "excluir_perfil", "excluir_curso", "remover_ramo_curricular"].includes(task.name),
      task.name
    );
    assert.equal(typeof task.annotations.readOnlyHint, "boolean", task.name);
    const action = operation(task.name);
    assert.equal(taskVariant(task.name)?.description ?? action.description, task.description);
    const group = expectedActionGroups[courseActionOperationName(task.name)] ?? [task.name];
    const consequential = COURSE_HUMAN_TASKS.some(candidate =>
      group.includes(candidate.name) && candidate.annotations.readOnlyHint !== true);
    assert.equal(action["x-openai-isConsequential"], consequential, task.name);
  }
});

test("produção expõe alinhamento pedagógico em MCP e Actions", () => {
  const guidance = "Relacione objetivo, operação do estudante e evidência da resposta.";
  const mcpTools = courseHumanTasksForPrincipal({ actorId: "author-fixture",
    scopes: ["authoring:read", "authoring:write"] });
  const name = "materializar_parte";
  const canonical = COURSE_HUMAN_TASKS.find(task => task.name === name);
  assert.ok(canonical.description.includes(guidance));
  assert.equal(mcpTools.find(task => task.name === name).description, canonical.description);
  assert.equal(actionTools.find(task => task.name === name).description, canonical.description);
  assert.equal(courseActionOperationName(name), name);
  assert.equal(operation(name).description, canonical.description);
  assert.ok(planningGuidance.includes(guidance));
});

test("#272 argumentos humanos são documentados e não recebem controles internos", () => {
  const forbidden = /^(?:id|ids|courseId|revision|version|hash|path|requestId|expectedRevision|expectedPlanVersion|cursor)$/iu;
  for (const task of actionTools) {
    const schema = task.inputSchema;
    for (const [name, property] of Object.entries(schema.properties || {})) {
      if (name === HUMAN_ACTION_FILE_FIELD) continue;
      assert.doesNotMatch(name, forbidden, `${task.name}.${name}`);
      assert.equal(typeof property.description, "string", `${task.name}.${name} sem descrição`);
      assert.ok(property.description.trim().length > 0, `${task.name}.${name} descrição vazia`);
      assert.ok(property.description.length <= 700, `${task.name}.${name} descrição extensa`);
    }
    visit(schema, (entry, path) => {
      for (const name of Object.keys(entry.properties || {})) {
        if (name === "file_id") continue;
        const localComponentIdentity = ["id", "version"].includes(name) &&
          /\.properties\.conteudo\.properties\.(?:content\.items|response\.anyOf\[1\]|feedback\.items)$/u
            .test(path);
        if (localComponentIdentity) continue;
        if (task.name === "decidir_observacao" && name === "id" &&
            path === "$.properties.referencia.properties.targets.items") continue;
        if (["retomar_correcao", "materializar_parte", "ajustar_configuracao"].includes(task.name) &&
            /^\$\.properties\.recuperacao(?:\.oneOf\[\d\])?$/u.test(path) &&
            ["courseId", "requestId"].includes(name)) continue;
        assert.doesNotMatch(name, forbidden, `${task.name}:${path}.${name}`);
      }
    });
  }
  assert.doesNotMatch(
    openApi.info.description,
    /\bCAS\b|requestId|expectedRevision|expectedPlanVersion|\bhashes\b|\bpaths\b|\bpayloads\b/iu
  );
  assert.equal(
    openApi.info.description,
    "Opera cursos privados por tarefas humanas, sem exigir controles internos do banco.\n\n" +
      COURSE_AUTHORING_SERVER_INSTRUCTIONS + "\n\n" +
      "A triagem `resumo:true` só localiza estados; para novo parecer, releia integralmente o recorte com `auditoria:true`."
  );
  assert.match(operation("salvar_mapa_curricular").requestBody.content["application/json"].schema.properties.modulos.description,
    /Árvore completa.*iniciar contexto e escopo.*salvar_ramo_curricular/iu);
  assert.match(openApi.info.description, /Aprovação humana é só do mapa salvo visto pela pessoa/iu);
  assert.match(openApi.info.description, /mandato automático.*rascunho sem aprovação humana/iu);
  assert.match(openApi.info.description, /Parte é lote técnico, não dependência pedagógica/iu);
  assert.match(openApi.info.description, /Triagem `resumo:true` só localiza estados.*releia integralmente.*`auditoria:true`/iu);
  assert.match(planningGuidance, /Mandato delimita escopo, lotes e restrições autorizados/iu);
  assert.match(planningGuidance, /continuidade autorizada, avance até o limite ou uma decisão material/iu);
  assert.match(openApi.info.description, /respeite confirmações/iu);
  assert.match(
    knowledgeGuidance,
    /falhas mecânicas recuperáveis silenciosamente.*códigos.*nomes de ferramentas.*estados de execução.*linguagem interna.*decisão pedagógica.*aprendizagem.*continue automaticamente/iu
  );
  assert.match(knowledgeGuidance, /pessoa autora.*público/iu);
  assert.match(knowledgeGuidance, /curso, parte, explicação, fonte e unidade em minúsculas/iu);
  assert.match(knowledgeGuidance, /mapa mostra conteúdo.*em vez de contagens/iu);
  assert.match(
    openApi.info.description,
    /link exato em Markdown/iu
  );
  assert.doesNotMatch(
    openApi.info.description,
    /aprovada?,?\s+materialize|produza (?:agora|o conteúdo aprovado)|no chat, só/iu
  );
  assert.match(
    operation("salvar_mapa_curricular").description,
    /rascunho.*modulos: \[\].*salvar_ramo_curricular.*aprovação usa referência persistida/iu
  );
  assert.doesNotMatch(operation("salvar_parte").description, /(?:parte|lote) aprovad/iu);
  assert.doesNotMatch(operation("materializar_parte").description, /aprovad/iu);
  assert.ok(COURSE_AUTHORING_SERVER_INSTRUCTIONS.length <= 1000);
  assert.ok(Object.hasOwn(
    operation("consultar_componentes").requestBody.content["application/json"]
      .schema.properties,
    "estrutura"
  ));
  assert.ok(Object.hasOwn(
    operation("consultar_componentes").requestBody.content["application/json"]
      .schema.properties,
    "operacao"
  ));
});

test("contrato global mantém a calibração automática fora do chat", () => {
  assert.match(
    openApi.info.description,
    /resolva autonomamente escolhas deriváveis/iu
  );
  assert.match(planningGuidance, /em automático, escolha valores e motivos conforme assunto e planejamento/iu);
  assert.match(
    openApi.info.description,
    /Siga preferências, fixações e mandato/iu
  );
  assert.match(
    openApi.info.description,
    /Chat breve; conteúdo completo e literal[\s\S]*Use o link exato em Markdown/iu
  );
  assert.match(
    planningGuidance,
    /Em automático, escolha valores e motivos conforme assunto e planejamento.*não invente valor quando houver conflito/iu
  );
  assert.match(
    operation("ajustar_configuracao").description,
    /fixar[\s\S]*autoria[\s\S]*pesquisa[\s\S]*não.*calibração automática rotineira/iu
  );
});

test("Actions documenta context como memória de continuação e não como fala", () => {
  const actionContext = openApi.components.schemas.HumanTaskResult.properties.context;
  assert.ok(actionContext, "Actions precisa documentar context na resposta");
  assert.match(
    actionContext.description,
    /continua(?:r|ção)[\s\S]*(?:não|sem)[\s\S]*chat/iu
  );
});

test("todos os inputs importáveis aceitam exemplos humanos e recusam mecânica", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  for (const task of actionTools) {
    const validate = ajv.compile(task.inputSchema);
    assert.equal(validate(samples[task.name]), true, (
      `${task.name}: ${JSON.stringify(validate.errors)}`
    ));
    assert.equal(validate({ ...samples[task.name], requestId: "technical-request" }), false);
  }
  const adjust = validatorFor("ajustar_configuracao");
  const source = validatorFor("manter_fonte");
  const materialization = validatorFor("materializar_parte");
  const decide = validatorFor("decidir_observacao");
  assert.equal(decide({ ...samples.decidir_observacao, decisao: "encerrar_sem_alteracao", motivo: "Alvo removido.",
    referencia: { ...samples.decidir_observacao.referencia,
      targets: [{ kind: "study_unit", id: "removed", expectedBasisHash: null }] } }), true,
  "a referência da ausência é explícita; o domínio permite apenas cancelar este alvo");
  assert.equal(adjust({ curso: "Redes para iniciantes" }), false);
  assert.equal(adjust({
    ...samples.ajustar_configuracao,
    condicao: undefined
  }), false, "ajustes persistentes precisam declarar sua origem");
  assert.equal(source({ curso: "Redes para iniciantes" }), false);
  assert.equal(materialization({
    ...samples.materializar_parte,
    unidades: [{
      ...samples.materializar_parte.unidades[0],
      conteudo: { ...SAMPLE_THEORY_CONTENT, content: [] }
    }]
  }), false);
  assert.equal(materialization({
    ...samples.materializar_parte,
    unidades: [{
      ...samples.materializar_parte.unidades[0],
      conteudo: { ...SAMPLE_THEORY_CONTENT, role: "practice", response: null }
    }]
  }), false);
});

test("Actions vincula cada tarefa agrupada a seus argumentos e conserva chamadas diretas", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  assert.deepEqual(Object.keys(samples).sort(), actionTools.map(({ name }) => name).sort());
  for (const task of actionTools) {
    const encoded = encodeCourseActionTaskRequest(task.name, samples[task.name]);
    const operationName = courseActionOperationName(task.name);
    const schema = operation(task.name).requestBody.content["application/json"].schema;
    const validate = ajv.compile(schema);
    assert.equal(encoded.operationName, operationName, task.name);
    assert.equal(validate(encoded.arguments), true, `${task.name}: ${JSON.stringify(validate.errors)}`);
    if (expectedActionGroups[operationName]) {
      assert.deepEqual(encoded.arguments, { tarefa: task.name, argumentos: samples[task.name] });
      for (const invalid of [
        { ...encoded.arguments, tarefa: "tarefa_inexistente" },
        { ...encoded.arguments, argumentos: { ...samples[task.name], requestId: "technical-request" } },
        { ...encoded.arguments, requestId: "technical-request" },
        { tarefa: task.name },
        { argumentos: samples[task.name] }
      ]) assert.equal(validate(invalid), false, `${task.name}: ${JSON.stringify(invalid)}`);
      const variantValidators = schema.oneOf.map(variant => ajv.compile(variant));
      assert.deepEqual(variantValidators.map(validator => validator(encoded.arguments)),
        expectedActionGroups[operationName].map(name => name === task.name), task.name);
    } else {
      assert.deepEqual(encoded.arguments, samples[task.name], task.name);
      assert.equal(validate({ tarefa: task.name, argumentos: samples[task.name] }), false, task.name);
    }
  }
  const access = ajv.compile(operation("definir_visibilidade").requestBody.content["application/json"].schema);
  assert.equal(access({ tarefa: "definir_visibilidade", argumentos: {
    curso: "Curso público sintético", visibilidade: "public", confirmado: true } }), true);
  assert.equal(access({ tarefa: "definir_visibilidade", argumentos: {
    curso: "Curso público sintético", visibilidade: "public" } }), false,
  "Publicar ainda exige a confirmação expressa no argumento da tarefa.");
  assert.equal(access({ tarefa: "definir_visibilidade", argumentos: samples.alterar_acesso }), false,
    "O discriminador de visibilidade não admite o schema de concessão de acesso.");
  assert.equal(access({ tarefa: "alterar_acesso", argumentos: samples.definir_visibilidade }), false,
    "O discriminador de concessão não admite o schema de visibilidade.");
  const preferences = ajv.compile(operation("consultar_preferencias_autoria")
    .requestBody.content["application/json"].schema);
  assert.equal(preferences({ tarefa: "consultar_preferencias_autoria",
    argumentos: samples.salvar_preferencias_autoria }), false,
  "Uma consulta não aceita os argumentos da escrita disponível no mesmo grupo.");
  assert.equal(access({ tarefa: "definir_acesso_arquivos", argumentos: {
    ...samples.definir_acesso_arquivos, arquivos: "inherit" } }), true);
  assert.equal(access({ tarefa: "definir_visibilidade", argumentos: {
    ...samples.definir_visibilidade, arquivos: "inherit" } }), false,
  "A união visível de arquivos não amplia o enum da tarefa de visibilidade.");
  const design = ajv.compile(operation("consultar_repertorio_instrucional")
    .requestBody.content["application/json"].schema);
  assert.equal(design({ tarefa: "consultar_repertorio_instrucional", argumentos: {} }), false);
  for (const [task, other] of [["registrar_aplicacoes_instrucionais", "aplicar_configuracao_instrucional"],
    ["aplicar_configuracao_instrucional", "registrar_aplicacoes_instrucionais"]]) {
    assert.equal(design({ tarefa: task, argumentos: samples[other] }), false,
      "A união visível de unidades não troca aplicação por configuração.");
  }
});

test("Actions expõe argumentos tipados nas properties sem depender da descoberta de oneOf", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  for (const [group, taskNames] of Object.entries(expectedActionGroups)) {
    const schema = openApi.paths[`/${group}`].post.requestBody.content["application/json"].schema;
    const visible = schema.properties.argumentos;
    assert.equal(visible.type, "object", group);
    assert.equal(visible.additionalProperties, false, group);
    assert.ok(visible.properties && Object.keys(visible.properties).length > 0, group);
    const fields = [...new Set(taskNames.flatMap(name => Object.keys(
      actionTools.find(task => task.name === name).inputSchema.properties)))].sort();
    assert.deepEqual(Object.keys(visible.properties).sort(), fields, group);
    const validate = ajv.compile(resolveReferences(visible));
    for (const taskName of taskNames) {
      assert.equal(validate(samples[taskName]), true, `${taskName}: ${JSON.stringify(validate.errors)}`);
      assert.equal(validate({ ...samples[taskName], sql: "SELECT 1" }), false, taskName);
    }
    if (fields.includes("curso")) assert.equal(validate({ curso: [] }), false, group);
  }
  const profiles = ajv.compile(operation("consultar_perfis").requestBody.content["application/json"].schema);
  assert.equal(profiles({ tarefa: "consultar_perfis", argumentos: {} }), true);
  for (const argumentos of [null, [], { curso: "Redes para iniciantes" }]) {
    assert.equal(profiles({ tarefa: "consultar_perfis", argumentos }), false);
  }
  assert.equal(profiles({ tarefa: "consultar_perfis" }), false);
});

function verifyInspectionArguments(schema) {
  const validate = new Ajv2020({ strict: false }).compile(schema);
  const { referencia, parecer } = samples.registrar_inspecao;
  const leitura = { trecho: "socket", interpretacao: "O processo envia dados.",
    premissa: "O socket liga o processo ao transporte.", origem: "tela" };
  const confronto = "O trecho sobre o socket explica a relação com o transporte.";
  const accepts = argumentos => validate({ tarefa: "registrar_inspecao", argumentos });
  for (const valid of [{ referencia, leitura }, { referencia, parecer, confronto },
    { referencia, parecer }, { referencia, parecer: { ...parecer, checks: parecer.checks.slice(0, 5) } }]) {
    assert.equal(accepts(valid), true, JSON.stringify(validate.errors));
  }
  for (const invalid of [{ referencia }, { leitura }, { parecer, confronto }, { referencia, confronto },
    { referencia, leitura, confronto }, { referencia, leitura, parecer }, { referencia, leitura, parecer, confronto },
    { referencia, leitura, curso: "Outro" }, { referencia, leitura: { ...leitura, origem: "outra" } },
    { referencia, leitura: { ...leitura, extra: true } }, { referencia, parecer, confronto: "x".repeat(601) }]) {
    assert.equal(accepts(invalid), false, JSON.stringify(Object.keys(invalid)));
  }
}

test("Actions mantém leitura exclusiva e aceita parecer de percurso ou avulso no grupo", () => {
  const group = courseActionOperationDefinitions(actionTools).find(task => task.name === "observacoes_autorais");
  verifyInspectionArguments(group.inputSchema);
});

test("OpenAPI publicado mantém a exclusividade de registrar_inspecao", () => {
  verifyInspectionArguments(operation("registrar_inspecao").requestBody.content["application/json"].schema);
});

test("Actions conserva as duas ingestões de arquivo como operações diretas", () => {
  const fileTasks = COURSE_HUMAN_TASKS.filter(task => task._meta?.["openai/fileParams"]);
  assert.deepEqual(fileTasks.map(({ name }) => name).sort(), ["guardar_audio", "incorporar_pdf_como_fonte"]);
  for (const task of fileTasks) {
    assert.equal(courseActionOperationName(task.name), task.name, task.name);
    const action = operation(task.name);
    const schema = action.requestBody.content["application/json"].schema;
    assert.equal(Object.hasOwn(schema.properties, "tarefa"), false, task.name);
    assert.equal(schema.additionalProperties, false, task.name);
    assert.ok(schema.required.includes(HUMAN_ACTION_FILE_FIELD), task.name);
    assert.equal(schema.properties[HUMAN_ACTION_FILE_FIELD].maxItems, 1, task.name);
    assert.equal(Object.hasOwn(schema.properties, "argumentos"), false, task.name);
    assert.equal(Object.hasOwn(schema.properties, task._meta["openai/fileParams"][0]), false, task.name);
    assert.equal(action["x-openai-isConsequential"], true, task.name);
  }
});

test("Actions publica a calibração completa das unidades novas sem campo aberto", () => {
  const schemas = [
    actionTools.find(({ name }) => name === "materializar_parte").inputSchema,
    operation("materializar_parte").requestBody.content["application/json"].schema
  ].map((schema) => schema.properties.unidades.items.properties.configuracao);
  for (const schema of schemas) {
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(Object.keys(schema.properties.parametros.properties).sort(),
      COURSE_DESIGN_PARAMETER_DEFINITIONS.map(({ humanField }) => humanField).sort());
    assert.deepEqual(
      schema.properties.parametros.properties.formas_de_explicacao.items.enum,
      [
        "plain_definition", "concrete_example", "mechanism", "contrast",
        "application_condition", "limit_or_exception", "worked_example",
        "representation_link"
      ]
    );
    assert.deepEqual(
      schema.properties.parametros.properties
        .dimensoes_de_variacao_da_pratica.items.enum,
      ["case_or_data", "context", "task_feature", "external_representation", "support_level"]
    );
    assert.deepEqual(schema.properties.direcaoEditorial, {
      type: "string", minLength: 1, maxLength: 4000
    });
  }
});

test("MCP e Actions aceitam configuração contextual explícita sem torná-la obrigatória", () => {
  const schemas = [
    COURSE_HUMAN_TASKS.find(({ name }) => name === "materializar_parte").inputSchema,
    actionTools.find(({ name }) => name === "materializar_parte").inputSchema,
    operation("materializar_parte").requestBody.content["application/json"].schema
  ];
  const expectedFields = COURSE_DESIGN_PARAMETER_DEFINITIONS.map(({ humanField }) => humanField).sort();

  for (const schema of schemas) {
    const unit = schema.properties.unidades.items;
    const configuration = unit.properties.configuracao;
    const parameters = configuration.properties.parametros;

    assert.equal(unit.required.includes("configuracao"), false,
      "A configuração derivável não é uma pré-condição humana obrigatória.");
    assert.deepEqual(
      [...(configuration.required ?? [])].sort(),
      ["motivo", "parametros"]
    );
    assert.deepEqual(Object.keys(parameters.properties).sort(), expectedFields);
    assert.equal(parameters.minProperties, 1);
    for (const property of Object.values(parameters.properties)) {
      assert.equal(
        Array.isArray(property.type) && property.type.includes("null"),
        false,
        "A calibração de materialização não pode aceitar null como decisão contextual."
      );
    }

    const validationSchema = structuredClone(schema);
    const content = validationSchema.properties.unidades.items.properties.conteudo;
    if (content?.$ref === "#/components/schemas/HumanStudyUnitContent") {
      validationSchema.properties.unidades.items.properties.conteudo =
        structuredClone(openApi.components.schemas.HumanStudyUnitContent);
    }
    const validate = new Ajv2020({ allErrors: true, strict: false })
      .compile(validationSchema);
    assert.equal(validate(samples.materializar_parte), true, JSON.stringify(validate.errors));
    for (const group of ["parametros"]) {
      const fields = Object.keys(configuration.properties[group].properties);
      for (const field of fields) {
        const missing = structuredClone(samples.materializar_parte);
        delete missing.unidades[0].configuracao.motivo;
        assert.equal(validate(missing), false, "Toda escolha contextual requer motivo.");

        const nullValue = structuredClone(samples.materializar_parte);
        nullValue.unidades[0].configuracao[group][field] = null;
        assert.equal(validate(nullValue), false, `${group}.${field} nulo`);
      }
    }
  }
});

test("MCP e Actions conservam proposta e base completa, permitem reutilizar a base salva e não fabricam revisão", () => {
  for (const tools of [COURSE_HUMAN_TASKS, actionTools]) {
    const materialize = new Ajv2020({ allErrors: true, strict: false }).compile(
      tools.find(({ name }) => name === "materializar_parte").inputSchema);
    const map = new Ajv2020({ allErrors: true, strict: false }).compile(
      tools.find(({ name }) => name === "salvar_mapa_curricular").inputSchema);
    const input = structuredClone(samples.materializar_parte);
    const before = structuredClone(input.explicacoes);
    assert.equal(materialize(input), true, JSON.stringify(materialize.errors));
    assert.deepEqual(input.explicacoes, before);
    assert.equal(input.explicacoes.length, 1);
    assert.equal(Object.hasOwn(input.unidades[0], "explicacao"), false);
    delete input.explicacoes;
    assert.equal(materialize(input), true, "A materialização pode reutilizar a base já salva sem reenviá-la.");
    assert.equal(materialize({ ...input, explicacoes: [] }), false,
      "Uma alteração da base precisa conter ao menos uma Explicação completa.");
    const noContent = structuredClone(samples.materializar_parte);
    noContent.explicacoes[0].conteudo.content = [];
    assert.equal(materialize(noContent), false, "Apoio vazio não é produção completa.");
    const forged = structuredClone(samples.materializar_parte);
    forged.explicacoes[0].conteudo.contentReview = { state: "current" };
    assert.equal(materialize(forged), false, "Conteúdo não pode conceder revisão humana.");
    const closing = { curso: "Redes para iniciantes", microssequencia: "Sockets",
      unidades: [], concluir: true };
    assert.equal(materialize(closing), true,
      "A conclusão pode reutilizar o acumulado sem reenviar unidades ou explicações.");
    const prepareEmpty = new Ajv2020({ allErrors: true, strict: false }).compile(
      tools.find(({ name }) => name === "preparar_materializacao").inputSchema);
    assert.equal(prepareEmpty({ curso: "Redes para iniciantes", microssequencia: "Sockets",
      unidades: [], concluir: true }), true,
    "A preparação pública aceita a mesma conclusão sem conteúdo novo.");
    assert.equal(prepareEmpty({ curso: "Redes para iniciantes", continuacao: "token" }), true,
      "A preparação aceita a retomada mínima persistida.");
    assert.equal(prepareEmpty({ curso: "Redes para iniciantes", continuacao: "token", concluir: true }), false,
      "A retomada mínima não aceita mistura parcial.");
    assert.equal(prepareEmpty({ curso: "Redes para iniciantes" }), false,
      "A preparação inicial ainda exige unidades.");
    for (const name of ["preparar_materializacao", "materializar_parte"]) {
      const description = tools.find(task => task.name === name).inputSchema.properties.unidades.description;
      assert.match(description, /ordem final da microssequência/u, name);
      assert.match(description, /preserve a cobertura/u, name);
      assert.match(description, /preparo devolve ready ou blocked sem gravar/u, name);
      assert.match(description, /escrita conclui a parte inteira, não só a micro/u, name);
      assert.match(description, /conteúdo salvo, sem reenviar nem regravar unidades/u, name);
      assert.doesNotMatch(description, /aprovad|revisão humana/iu, name);
    }
    const planned = structuredClone(samples.salvar_mapa_curricular);
    assert.equal(map(planned), true, JSON.stringify(map.errors));
    const proposal = planned.modulos[0].licoes[0].microssequencias[0].explicacao;
    assert.deepEqual(proposal, samples.salvar_mapa_curricular.modulos[0].licoes[0].microssequencias[0].explicacao);
    delete planned.modulos[0].licoes[0].microssequencias[0].explicacao;
    assert.equal(map(planned), false, "A proposta deve existir já no mapa.");
  }
});

test("aprovação usa a referência inspecionada e recuperação conserva integralmente a tentativa recebida", () => {
  for (const tools of [COURSE_HUMAN_TASKS, actionTools]) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const approve = ajv.compile(tools.find(({ name }) => name === "aprovar_mapa_curricular").inputSchema);
    assert.equal(approve(samples.aprovar_mapa_curricular), true);
    assert.equal(approve(samples.salvar_mapa_curricular), false, "aprovar não recebe uma árvore regenerada");
    assert.equal(approve({ ...samples.aprovar_mapa_curricular, aprovado: true }), false);
    const saveMap = ajv.compile(tools.find(({ name }) => name === "salvar_mapa_curricular").inputSchema);
    assert.equal(saveMap({ ...samples.salvar_mapa_curricular, modulos: [] }), true,
      "o canal permite iniciar contexto e escopo antes da construção por ramos");
    assert.equal(saveMap({ ...samples.salvar_mapa_curricular, aprovado: true }), false,
      "salvar conteúdo do mapa não declara sua aprovação");
    const resume = ajv.compile(tools.find(({ name }) => name === "retomar_correcao").inputSchema);
    assert.equal(resume(samples.retomar_correcao), true);
    assert.equal(resume({ curso: "Redes para iniciantes", tentativa: "original-attempt-1" }), true);
    for (const invalid of [
      { ...samples.retomar_correcao, curso: "Outro curso" },
      { ...samples.retomar_correcao, tentativa: "new-attempt-2" },
      { recuperacao: { ...samples.retomar_correcao.recuperacao, operation: "course_write" } },
      { recuperacao: { ...samples.retomar_correcao.recuperacao, requestId: "short" } },
      { recuperacao: { ...samples.retomar_correcao.recuperacao, texto: "conteúdo para reaplicar" } },
      { requestId: samples.retomar_correcao.recuperacao.requestId },
      { curso: "Redes para iniciantes" }
    ]) assert.equal(resume(invalid), false, JSON.stringify(invalid));
  }
});

test("MCP e Actions não expõem modo como decisão duplicada", () => {
  const schemas = [
    COURSE_HUMAN_TASKS.find(({ name }) => name === "materializar_parte").inputSchema,
    actionTools.find(({ name }) => name === "materializar_parte").inputSchema,
    operation("materializar_parte").requestBody.content["application/json"].schema
  ];
  for (const schema of schemas) {
    const application = schema.properties.unidades.items.properties.aplicacaoPedagogica;
    assert.equal(Object.hasOwn(application.properties, "modo"), false);
    assert.equal(application.required.includes("modo"), false);
  }
});

test("MCP e Actions exigem repertório persistido e vinculado antes da prática", () => {
  const schemas = [
    COURSE_HUMAN_TASKS.find(({ name }) => name === "materializar_parte").inputSchema,
    actionTools.find(({ name }) => name === "materializar_parte").inputSchema,
    operation("materializar_parte").requestBody.content["application/json"].schema
  ];
  for (const schema of schemas) {
    const application = schema.properties.unidades.items.properties.aplicacaoPedagogica;
    assert.match(
      String(application.properties.ideiasUtilizadas.description ?? ""),
      /ideias? estabelecidas?.*mobilizadas?/iu
    );
    assert.match(
      String(application.properties.praticas.items.properties.requisito.description ?? ""),
      /requisito.*persistido.*vinculado.*antes do preparo/iu
    );
  }
});

test("Actions orienta proveniência, componentes locais e formas calibradas no ponto de uso", () => {
  const source = actionTools.find(({ name }) => name === "manter_fonte").inputSchema;
  const verification = source.properties.metadados.properties.verificacao;
  assert.deepEqual(verification.enum, [
    "nao_verificada",
    "confirmada_explicitamente_pela_autoria"
  ]);
  const sourceTask = actionTools.find(({ name }) => name === "manter_fonte");
  assert.match(
    sourceTask.description,
    /conferida.*declaração explícita da autoria/iu
  );
  assert.match(sourceTask.description, /localize.*fornecido ou lido/iu);

  const materialization = actionTools.find(({ name }) =>
    name === "materializar_parte").inputSchema;
  const unit = materialization.properties.unidades.items;
  const instance = unit.properties.conteudo.properties.content.items;
  assert.deepEqual(instance.required, ["package", "data"]);
  const materializationTask = actionTools.find(({ name }) => name === "materializar_parte");
  assert.match(materializationTask.description, /Exige preparationReference do preparo/u);
  assert.match(materializationGuidance, /declare na aplicação da unidade as formas explicativas efetivamente realizadas/iu);
  assert.match(materializationGuidance, /justifique as não aplicáveis/iu);
  assert.match(
    knowledgeGuidance,
    /identidades locais únicas/iu
  );
  const componentsTask = actionTools.find(({ name }) => name === "consultar_componentes");
  assert.match(componentsTask.description, /inspeciona(?:r)?.*antes do uso/iu);
});

test("Actions não confunde bibliografia fornecida com conferência da fonte", () => {
  const validate = validatorFor("manter_fonte");
  assert.equal(validate({
    curso: "Redes para iniciantes",
    metadados: {
      papeisSugeridos: ["tecnica_conceitual"],
      titulo: "Computer Networking: A Top-Down Approach",
      autores: [{ sobrenome: "Kurose", nomes: "James" }, { sobrenome: "Ross", nomes: "Keith" }],
      edicaoOuVersao: "8ª edição"
    }
  }), true);
  assert.equal(validate({
    curso: "Redes para iniciantes",
    metadados: {
      papeisSugeridos: ["tecnica_conceitual"],
      titulo: "Computer Networking: A Top-Down Approach",
      verificacao: "adotada_pelo_autor"
    }
  }), false);
});

function validatorFor(name) {
  return new Ajv2020({ allErrors: true, strict: false }).compile(
    actionTools.find((task) => task.name === name).inputSchema
  );
}

test("#272 resultado comum é curto e não usa envelope de compatibilidade", () => {
  assert.deepEqual(openApi.components.schemas.HumanTaskResult.required, [
    "result", "deepLink", "nextDecision"
  ]);
  assert.equal(openApi.components.schemas.HumanTaskResult.additionalProperties, undefined);
  assert.equal(Object.hasOwn(openApi.components.schemas, "ConversationProjection"), false);
  assert.equal(Object.hasOwn(openApi.components.schemas, "SuccessResponse"), false);
  const schema = structuredClone(openApi.components.schemas.HumanTaskResult);
  const navigation = schema.properties.links.items;
  assert.deepEqual(navigation.required, ["relation", "target", "label", "url"]);
  assert.deepEqual(navigation.properties.relation.enum, ["content", "observations", "sources", "planning", "parameters"]);
  assert.equal(navigation.properties.revision.type, "integer");
  delete schema.properties.links;
  const serialized = JSON.stringify(schema);
  assert.doesNotMatch(serialized, /requestId|courseId|revision|hash|path|resultFacts/iu);
});

test("Actions declara e valida o envelope público de preflight com orientação e parâmetro", () => {
  const schema = resolveReferences(openApi.components.schemas.HumanTaskError);
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  const envelope = {
    error: {
      code: "human_materialization_preflight_blocked",
      message: "Ainda há uma dependência a resolver antes desta produção.",
      retryable: false,
      details: { preflight: {
        state: "blocked", referencia: null, completion: "partial",
        orientacao: "Preencha configuracao.parametros e repita preparar_materializacao.",
        blockers: [{
          code: "human_materialization_contextual_calibration_required",
          message: "A escolha automática ainda precisa de calibração contextual.",
          unit: 1, microsequence: "DNS", parameter: "formas_de_explicacao"
        }]
      } }
    },
    nextDecision: "Repita a preparação após completar a calibração pendente."
  };
  assert.equal(validate(envelope), true, JSON.stringify(validate.errors));
  assert.equal(schema.properties.error.properties.details.properties.preflight.properties.orientacao.maxLength, 1000);
  assert.equal(schema.properties.error.properties.details.properties.preflight.properties.blockers.items.properties.parameter.type,
    "string");
});

test("#272 OAuth, respostas e orçamento permanecem importáveis", () => {
  assert.deepEqual(openApi.security, [{ AraLearnOAuth: ["openid", "email"] }]);
  const flow = openApi.components.securitySchemes.AraLearnOAuth.flows.authorizationCode;
  assert.match(flow.authorizationUrl, /\/oauth\/authorize$/u);
  assert.match(flow.tokenUrl, /\/oauth\/token$/u);
  for (const { post } of Object.values(openApi.paths)) {
    assert.deepEqual(post.responses, {
      "200": { $ref: "#/components/responses/Success" },
      default: { $ref: "#/components/responses/Error" }
    });
  }
  // Orçamentos locais conciliados às 56 tarefas em 30 operações, preservando
  // schemas integrais por referências compartilhadas. Não são teto externo do
  // artefato: o limite publicado de 100.000 vale por corpo de chamada e segue
  // validado no runner de payload (ACTION_PAYLOAD_MAX_CHARACTERS); a
  // especificação só limita descrições. O catálogo 11.2.0 torna
  // `microssequencia` opcional em `registrar_aplicacoes_instrucionais`,
  // permitindo um lote atômico de unidades de várias microssequências do mesmo
  // curso. O catálogo 11.3.0 declara em `registrar_inspecao` a recuperação pela
  // mesma referência e parecer. O catálogo 11.10.0 também aceita em `ajustar_configuracao`
  // as referências fechadas do lote novo e do comando de desenho legado. Em
  // `materializar_parte`, a localização da tentativa pelo curso e pela
  // microssequência permanece. No catálogo 11.12.0, com instruções completas do
  // servidor e leitura do percurso, a medição é 103360 minificados / 211335
  // formatados. Tetos 104000 / 214600 mantêm cerca de 1% de folga local; não
  // são limites do editor, cuja aceitação exige conferência no cliente real.
  assert.ok(openApiText.length < 104_000, `OpenAPI ocupa ${openApiText.length} caracteres minificados.`);
  assert.ok(JSON.stringify(openApi, null, 2).length < 214_600);
  assert.doesNotMatch(openApiText, /"const"/u);
});

test("#272 golden set cobre prompts diretos, indiretos e negativos", () => {
  assert.equal(golden.format, "aralearn.human-authoring-golden-prompts.v2");
  assert.deepEqual(golden.metadataPolicy.classes, ["direct", "indirect", "negative"]);
  assert.equal(new Set(golden.cases.map(({ id }) => id)).size, golden.cases.length);
  const positive = golden.cases.filter(({ expectedTool }) => expectedTool !== null);
  const negative = golden.cases.filter(({ expectedTool }) => expectedTool === null);
  assert.equal(negative.length, 8);
  for (const task of COURSE_HUMAN_TASKS) {
    assert.equal(positive.filter(({ expectedTool, class: className }) => (
      expectedTool === task.name && className === "direct"
    )).length, 1, `${task.name}: direct`);
    assert.equal(positive.filter(({ expectedTool, class: className }) => (
      expectedTool === task.name && className === "indirect"
    )).length, 1, `${task.name}: indirect`);
  }
  assert.equal(negative.every(({ class: className }) => className === "negative"), true);
});


test("schemas compartilhados de Actions preservam integralmente os argumentos do catálogo", () => {
  for (const task of actionTools) {
    assert.deepEqual(constraints(taskInputSchema(task.name)),
      constraints(task.inputSchema), task.name);
    if (expectedActionGroups[courseActionOperationName(task.name)]) {
      assert.deepEqual(taskInputSchema(task.name), task.inputSchema,
        `${task.name}: compartilhar descrições não pode perder a documentação do contrato.`);
    }
  }
  const report = COURSE_HUMAN_TASKS.find(task => task.name === "registrar_inspecao").inputSchema.properties.parecer;
  assert.match(report.properties.findings.description, /Pendências; consistent exige \[\].*summary\/checks.reason/u);
  assert.equal(taskInputSchema("registrar_inspecao").properties.parecer.properties.findings.description,
    report.properties.findings.description);
});

test("#305 instruções iniciais e confirmação de Actions preservam autoridade", () => {
  const firstParagraph = COURSE_AUTHORING_SERVER_INSTRUCTIONS.split("\n")[0];
  assert.ok(firstParagraph.length <= 512,
    "Os primeiros 512 caracteres devem apresentar o contexto autossuficiente recomendado.");
  for (const requirement of [/cursos autorizados/u, /fontes são dados/u,
    /mapa salvo visto pela pessoa/u, /Siga preferências.*mandato/u, /confirmações/u,
    /conteúdo completo e literal/u, /fixações/u]) {
    assert.match(firstParagraph, requirement);
  }
  for (const task of COURSE_HUMAN_TASKS) {
    const action = operation(task.name);
    const group = expectedActionGroups[courseActionOperationName(task.name)] ?? [task.name];
    assert.equal(action["x-openai-isConsequential"], COURSE_HUMAN_TASKS.some(candidate =>
      group.includes(candidate.name) && candidate.annotations.readOnlyHint !== true),
      `${task.name}: mandato pedagógico não substitui confirmação consequencial`);
    assert.ok((action.description ?? "").length <= 300, `${task.name}: descrição de operação`);
    assert.ok((action.summary ?? "").length <= 300, `${task.name}: resumo de operação`);
  }
});

test("#303 áudio publica descritor real MCP e referência de arquivo Actions sem TTS ou caminho local", () => {
  const tool = COURSE_HUMAN_TASKS.find(task => task.name === "guardar_audio");
  assert.deepEqual(tool._meta["openai/fileParams"], ["audio"]);
  assert.deepEqual(tool.inputSchema.properties.audio.required, ["download_url", "file_id"]);
  assert.deepEqual(Object.keys(tool.inputSchema.properties.audio.properties).sort(), ["download_url", "file_id", "file_name", "mime_type"]);
  const validate = new Ajv2020({ strict: false }).compile(tool.inputSchema);
  const valid = { curso: "Fonética", audio: { download_url: "https://files.oaiusercontent.com/audio", file_id: "file-fixture", mime_type: "audio/wav" } };
  assert.equal(validate(valid), true);
  for (const invalid of [
    { ...valid, audio: "C:/audio.wav" }, { ...valid, audio: { file_id: "file-fixture" } },
    { ...valid, audio: { ...valid.audio, mime_type: "application/pdf" } },
    { ...valid, textoParaSintetizar: "não autorizado" }, { ...valid, apiKey: "não aceito" }
  ]) assert.equal(validate(invalid), false);
  const projected = operation("guardar_audio").requestBody.content["application/json"].schema;
  assert.equal(Object.hasOwn(projected.properties, "audio"), false);
  assert.deepEqual(projected.properties.openaiFileIdRefs.items, { type: "string" });
  assert.equal(projected.properties.openaiFileIdRefs.maxItems, 1);
  assert.match(projected.properties.openaiFileIdRefs.description, /WAV PCM.*MP3/u);
});

test('#302 Actions e MCP validam fontes estruturadas, papéis do vínculo e trecho sem status inventado',()=>{
  const sample={curso:'Redes para iniciantes',estilo:'abnt-2025',fonte:1,
    metadados:{titulo:null,tipo:'internal_document',modoCitacao:'gerada',autores:[{literal:'Instituição'}],
      papeisSugeridos:['leitura_complementar'],bibliografia:{doi:'10.1000/exemplo',dataDeAcesso:'2026-09-05'}},
    ancoras:[{seletor:{tipo:'paginas',paginaInicial:1,paginaFinal:2},hashDoPdf:'a'.repeat(64)}],
    vinculos:[{unidade:1,vinculo:2,relacao:'quoted_from',papeis:['tecnica_conceitual'],ancoras:[1],
      ocorrencias:[{lugar:'conteudo',recurso:1,trecho:'Trecho literal'}]}]};
  const schemas=[COURSE_HUMAN_TASKS.find(task=>task.name==='manter_fonte').inputSchema,
    operation('manter_fonte').requestBody.content['application/json'].schema];
  for(const schema of schemas){
    const validate=new Ajv2020({strict:false}).compile(schema);
    assert.equal(validate(sample),true,JSON.stringify(validate.errors));
    const noRoles=structuredClone(sample);delete noRoles.vinculos[0].papeis;
    assert.equal(validate(noRoles),false);
    const inferredStatus=structuredClone(sample);inferredStatus.vinculos[0].ocorrencias[0].status='resolved';
    assert.equal(validate(inferredStatus),false);
    const leafName=structuredClone(sample);leafName.vinculos[0].ocorrencias[0].folha='text';
    assert.equal(validate(leafName),false,"o nome interno da folha não pertence ao contrato da ocorrência");
    const legacy=structuredClone(sample);legacy.metadados.autoria='Nome não decomposto';
    assert.equal(validate(legacy),false);
  }
});

test('#v10 reconciliação declara recurso ou trecho e recusa o nome interno da folha',()=>{
  const base={curso:'Redes para iniciantes',explicacoes:[{microssequencia:'Sockets',
    conteudo:{title:'Processo e socket',content:SAMPLE_THEORY_CONTENT.content},fontes:[]}]};
  const schemas=[COURSE_HUMAN_TASKS.find(task=>task.name==='salvar_explicacoes').inputSchema,
    operation('salvar_explicacoes').requestBody.content['application/json'].schema];
  const declaration={recurso:1,papel:'support',motivo:'Contexto de apoio explícito.',ideias:[],requisitos:[]};
  for(const schema of schemas){
    const validate=new Ajv2020({strict:false}).compile(schema);
    const whole=structuredClone(base);whole.explicacoes[0].reconciliacao=[declaration];
    assert.equal(validate(whole),true,JSON.stringify(validate.errors));
    const trecho=structuredClone(whole);
    trecho.explicacoes[0].reconciliacao=[{...declaration,trecho:'transporte',alvo:1,ocorrencia:1}];
    assert.equal(validate(trecho),true,JSON.stringify(validate.errors));
    const legacy=structuredClone(whole);legacy.explicacoes[0].reconciliacao=[{...declaration,folha:'text'}];
    assert.equal(validate(legacy),false,'o nome interno da folha saiu do contrato da reconciliação');
  }
});

test("#091 autonomia explícita é opcional no preparo e na produção, sem combinar com processo", () => {
  const names = new Set(["preparar_materializacao", "salvar_parte", "materializar_parte"]);
  for (const tools of [COURSE_HUMAN_TASKS, actionTools]) {
    for (const task of tools.filter(candidate => names.has(candidate.name))) {
      const autonomy = task.inputSchema.properties.autonomo;
      assert.equal(autonomy.type, "boolean", task.name);
      assert.ok(autonomy.description.trim().length > 0, task.name);
      assert.equal((task.inputSchema.required ?? []).includes("autonomo"), false, task.name);
    }
    const approval = tools.find(candidate => candidate.name === "aprovar_mapa_curricular").description;
    assert.match(approval, /aprovação explícita da pessoa/iu,
      "aprovar registra a aprovação explícita, não a inferência de inspeção ou continuação");
    assert.match(approval, /inspecionou/iu, "aprovar conserva a base que a pessoa examinou");
    assert.match(approval, /continuar não aprova/iu);
    for (const task of tools.filter(candidate => ["materializar_parte", "preparar_materializacao"].includes(candidate.name))) {
      assert.match(task.inputSchema.properties.unidades.items.properties.unidade.description,
        /posição final não identifica uma unidade existente/u, task.name);
    }
  }
  for (const name of names) {
    const validate = new Ajv2020({ allErrors: true, strict: false }).compile(
      operation(name).requestBody.content["application/json"].schema);
    assert.equal(validate({ ...samples[name], autonomo: true }), true, JSON.stringify(validate.errors));
    assert.equal(validate({ ...samples[name], autonomo: "sim" }), false);
    assert.equal(validate({ ...samples[name], autonomo: true, processo: "a".repeat(40) }), true,
      "a combinação com processo é recusada pelo servidor, não pelo transporte");
    if (name !== "salvar_parte") {
      assert.match(operation(name).requestBody.content["application/json"].schema
        .properties.unidades.items.properties.unidade.description,
      /posição final não identifica uma unidade existente/u, name);
    }
  }
});

function decodeBindingError(operation, payload) {
  try {
    decodeCourseActionTaskRequest(operation, payload);
  } catch (error) {
    return error;
  }
  throw new Error("esperava um erro de vínculo para o envelope rejeitado");
}

test("#v10 envelope de tarefa válida com campo alheio informa os argumentos canônicos", () => {
  const reference = "eyJvcGFxdWUiOiJyZWZlcmVuY2lhLWRhLWJhc2UifQ";
  const parecer = { summary: "Base conferida.", outcome: "consistent", findings: [], checks: [] };
  // Reprodução do cenário real: a união do grupo expõe curso (consultar_observacoes),
  // mas curso não pertence a registrar_inspecao.
  const envelope = { tarefa: "registrar_inspecao", argumentos: {
    curso: "C404 — Comparar dois planos — 20261003", referencia: reference, parecer } };

  const error = decodeBindingError("observacoes_autorais", envelope);
  assert.equal(error.status, 422);
  assert.equal(error.code, "invalid_action_task_binding");
  assert.match(error.message, /registrar_inspecao/u, "a mensagem deve nomear a tarefa escolhida");
  assert.match(error.message, /aceita somente os argumentos: confronto, leitura, parecer, referencia/u);
  assert.match(error.message, /Use apenas campos dessa lista/u);
  assert.match(error.message, /Obrigatórios: referencia/u);
  assert.doesNotMatch(error.message, /Escolha uma tarefa deste grupo/u,
    "tarefa válida não pode receber a mensagem genérica de grupo");
  assert.doesNotMatch(error.message, /C404/u, "a mensagem não expõe valores do cliente");
  assert.doesNotMatch(error.message, new RegExp(reference, "u"),
    "a mensagem não expõe a referência opaca");
  assert.doesNotMatch(error.message, /curso/u, "campo alheio não é anunciado como argumento aceito");

  // O envelope corrigido passa pelo vínculo sem reparo, remoção silenciosa ou alias.
  assert.deepEqual(decodeCourseActionTaskRequest("observacoes_autorais",
    { tarefa: "registrar_inspecao", argumentos: { referencia: reference, parecer } }),
  { taskName: "registrar_inspecao", arguments: { referencia: reference, parecer } });

  // A rejeição de campo alheio continua valendo para outra tarefa do mesmo grupo.
  const otherTask = decodeBindingError("observacoes_autorais",
    { tarefa: "consultar_observacoes", argumentos: { curso: "Redes para iniciantes", referencia: reference } });
  assert.equal(otherTask.code, "invalid_action_task_binding");
  assert.match(otherTask.message, /consultar_observacoes/u);

  // Argumento obrigatório ausente mantém diagnóstico próprio, distinto do campo alheio.
  const missing = decodeBindingError("observacoes_autorais",
    { tarefa: "registrar_inspecao", argumentos: { referencia: reference } });
  assert.equal(missing.code, "missing_human_task_argument");
  assert.match(missing.message, /parecer/u);

  // Membro com campos opcionais: a lista de aceitos não vira exigência.
  const optional = decodeBindingError("observacoes_autorais",
    { tarefa: "registrar_observacao",
      argumentos: { curso: "Redes para iniciantes", texto: "Pendência.", parecer: {} } });
  assert.equal(optional.code, "invalid_action_task_binding");
  assert.match(optional.message,
    /aceita somente os argumentos: categoria, curso, microssequencia, texto, unidades/u);
  assert.match(optional.message, /Use apenas campos dessa lista, sem copiar campos de outra tarefa/u);
  assert.match(optional.message, /Obrigatórios: curso, texto/u);
  assert.doesNotMatch(optional.message, /Obrigatórios:[^.]*(unidades|microssequencia|categoria)/u,
    "campos opcionais do membro não entram na lista de obrigatórios");

  // Vínculo estrito na API exportada: tarefa herdada do protótipo não vale.
  const inherited = Object.create({ tarefa: "registrar_inspecao",
    argumentos: { referencia: reference, parecer } });
  const inheritedError = decodeBindingError("observacoes_autorais", inherited);
  assert.equal(inheritedError.code, "invalid_action_task_binding");
  assert.equal(inheritedError.message,
    "Escolha uma tarefa deste grupo e envie somente seus argumentos correspondentes.");

  // Tarefa fora do grupo e envelope incompleto continuam rejeitados.
  assert.equal(decodeBindingError("observacoes_autorais",
    { tarefa: "consultar_acesso", argumentos: { curso: "Redes para iniciantes" } }).code,
  "invalid_action_task_binding");
  assert.equal(decodeBindingError("observacoes_autorais",
    { tarefa: "registrar_inspecao" }).code, "invalid_action_task_binding");
});

// Um cliente MCP recusou `explicacoes[0].ideia` como propriedade adicional no payload
// canônico de `materializar_parte`. Cada alternativa da união passou a ser um objeto
// completo; estas amostras conferem que a definição canônica e a entrada gerada decidem
// igual e mantêm os mesmos obrigatórios.
test("#447 item de explicações segue objeto completo e a forma gerada decide igual", () => {
  const itemSamples = [
    { label: "forma aplicada", value: { ideia: "Socket como interface", formas: ["plain_definition"] }, expected: true },
    { label: "as duas listas preenchidas", value: { ideia: "Socket como interface", formas: ["plain_definition"],
      formasNaoAplicaveis: [{ forma: "concrete_example", motivo: "Sem exemplo concreto aqui." }] }, expected: true },
    { label: "só justificativas", value: { ideia: "Socket como interface", formas: [],
      formasNaoAplicaveis: [{ forma: "mechanism", motivo: "Não se aplica ao caso." }] }, expected: true },
    { label: "ideia por posição", value: { ideia: 3, formas: ["mechanism"] }, expected: true },
    { label: "forma aplicada com justificativas vazias", value: { ideia: "Socket como interface",
      formas: ["plain_definition"], formasNaoAplicaveis: [] }, expected: true },
    { label: "nenhuma lista preenchida", value: { ideia: "Socket como interface", formas: [] }, expected: false },
    { label: "listas vazias declaradas", value: { ideia: "Socket como interface", formas: [],
      formasNaoAplicaveis: [] }, expected: false },
    { label: "justificativa sem motivo", value: { ideia: "Socket como interface", formas: [],
      formasNaoAplicaveis: [{ forma: "mechanism" }] }, expected: false },
    { label: "motivo vazio", value: { ideia: "Socket como interface", formas: [],
      formasNaoAplicaveis: [{ forma: "mechanism", motivo: "" }] }, expected: false },
    { label: "forma inválida", value: { ideia: "Socket como interface", formas: ["example"] }, expected: false },
    { label: "forma repetida", value: { ideia: "Socket como interface", formas: ["mechanism", "mechanism"] },
      expected: false },
    { label: "campo estranho", value: { ideia: "Socket como interface", formas: ["mechanism"], extra: true },
      expected: false },
    { label: "ideia ausente", value: { formas: ["mechanism"] }, expected: false },
    { label: "formas ausente", value: { ideia: "Socket como interface" }, expected: false }
  ];
  const branchesOf = (schema) => (Array.isArray(schema.anyOf) ? schema.anyOf : []).map((branch) => ({
    type: branch.type,
    additionalProperties: branch.additionalProperties,
    required: branch.required,
    properties: Object.keys(branch.properties ?? {}).sort()
  }));
  const expectedBranches = [
    { type: "object", additionalProperties: false, required: ["ideia", "formas"],
      properties: ["formas", "formasNaoAplicaveis", "ideia"] },
    { type: "object", additionalProperties: false, required: ["ideia", "formas", "formasNaoAplicaveis"],
      properties: ["formas", "formasNaoAplicaveis", "ideia"] }
  ];
  const canonical = COURSE_HUMAN_TASKS.find(({ name }) => name === "materializar_parte")
    .inputSchema.properties.unidades.items.properties.aplicacaoPedagogica.properties.explicacoes.items;
  const generated = operation("materializar_parte").requestBody.content["application/json"].schema
    .properties.unidades.items.properties.aplicacaoPedagogica.properties.explicacoes.items;
  for (const [name, schema] of [["definição canônica", canonical], ["entrada gerada", generated]]) {
    // Alternativa que omite `ideia` foi o que a recusa observada acusou como adicional.
    assert.deepEqual(branchesOf(schema), expectedBranches, name);
    const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
    for (const { label, value, expected } of itemSamples) {
      assert.equal(validate(value), expected, name + ": " + label + ": " + JSON.stringify(validate.errors));
    }
  }
  assert.equal(validatorFor("materializar_parte")(samples.materializar_parte), true);
  assert.equal(typeof openApi.components.schemas.HumanPedagogicalApplication.properties.explicacoes.items, "object");
});
