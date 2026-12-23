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
  COURSE_AUTHORING_GUIDES,
  COURSE_AUTHORING_SERVER_INSTRUCTIONS,
  courseAuthoringGuidanceForCall
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";

const planningGuidance = COURSE_AUTHORING_GUIDES.planning_design.instructions.join("\n");
const materializationGuidance = COURSE_AUTHORING_GUIDES.materialization.instructions.join("\n");
const knowledgeGuidance = Object.values(COURSE_AUTHORING_GUIDES)
  .flatMap(({ instructions }) => instructions).join("\n");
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
  guardar_audio: { curso: "Fonética", audio: { download_url: "https://files.oaiusercontent.com/audio",
    file_id: "file-fixture", mime_type: "audio/wav" } },
  consultar_audios: { curso: "Fonética", pagina: 1 },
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
  consultar_configuracao: { curso: "Redes para iniciantes", microssequencia: "Sockets" },
  consultar_observacoes: { curso: "Redes para iniciantes", unidades: [4, 7], somenteAbertas: true },
  preparar_revisao: { curso: "Redes para iniciantes", microssequencia: "Roteamento",
    comparacao: { annotationId: "30000000-0000-4000-8000-000000000001", annotationVersion: 2,
      targetSetVersion: 1, targetKind: "study_unit", targetId: "socket-unit" } },
  consultar_fontes: { curso: "Redes para iniciantes", fonte: "Manual do proxy" },
  consultar_componentes: { funcao: "Representar uma sequência de decisões sem perder a ordem.",
    estrutura: "processo", operacao: "acompanhar", papel: "teoria", lugar: "conteudo" },
  criar_curso: { titulo: "Redes para iniciantes", objetivo: "Explicar como requisições chegam a serviços." },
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
  salvar_parte: { curso: "Redes para iniciantes", titulo: "Sockets",
    intencao: "Relacionar processos e comunicação em rede.", microssequencias: ["Socket e processo"],
    progressao: ["Partir de uma conversa entre processos.", "Relacionar o processo ao transporte por meio do socket."] },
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
        explicacoes: [{ ideia: "Socket como interface", formas: ["plain_definition"] }],
        praticas: [],
        cobertura: ["comunicação entre processos"]
      },
      fontes: []
    }]
  },
  ajustar_configuracao: { curso: "Redes para iniciantes", microssequencia: "Sockets",
    condicao: "fixada_pelo_autor", parametros: { maximo_ideias_novas_por_unidade: 1 } },
  registrar_observacao: { curso: "Redes para iniciantes", unidades: [4, 7],
    texto: "A condição de roteamento continua ambígua.", categoria: "confusing" },
  aplicar_correcoes: { curso: "Redes para iniciantes", correcoes: [{
    unidade: 4, conteudo: { ...SAMPLE_THEORY_CONTENT, title: "Regra revista" }, fontes: []
  }] },
  manter_fonte: { curso: "Redes para iniciantes", metadados: {
    tipo: "document", papeisSugeridos: ["tecnica_conceitual"], titulo: "Manual do proxy"
  } },
  incorporar_pdf_como_fonte: {
    curso: "Redes para iniciantes",
    titulo: "Manual do proxy",
    papeisSugeridos: ["tecnica_conceitual"],
    intencao: "Manter o PDF como referência técnica do Curso.",
    pdf: { download_url: "https://files.oaiusercontent.com/manual.pdf",
      file_id: "file-fixture", mime_type: "application/pdf" }
  }
};

function taskFor(name) {
  return COURSE_HUMAN_TASKS.find((task) => task.name === name);
}

function validatorFor(name) {
  return new Ajv2020({ allErrors: true, strict: false }).compile(taskFor(name).inputSchema);
}

function visit(value, callback, path = "$") {
  if (!value || typeof value !== "object") return;
  callback(value, path);
  if (Array.isArray(value)) value.forEach((entry, index) => visit(entry, callback, `${path}[${index}]`));
  else Object.entries(value).forEach(([key, entry]) => visit(entry, callback, `${path}.${key}`));
}

test("catálogo MCP preserva 49 tarefas humanas únicas e metadados correntes", () => {
  const names = COURSE_HUMAN_TASKS.map(({ name }) => name);
  assert.equal(names.length, 49);
  assert.equal(new Set(names).size, 49);
  assert.equal(COURSE_HUMAN_TASK_CATALOG_METADATA.id, "aralearn.human-authoring-tasks");
  assert.equal(COURSE_HUMAN_TASK_CATALOG_METADATA.version, "13.0.0");
  assert.match(COURSE_HUMAN_TASK_CATALOG_METADATA.hash, /^sha256:[a-f0-9]{64}$/u);
  assert.doesNotMatch(COURSE_HUMAN_TASK_CATALOG_METADATA.hash, /pending/iu);
  assert.deepEqual(Object.keys(samples).sort(), [...names].sort());
  for (const task of COURSE_HUMAN_TASKS) {
    assert.equal(typeof task.title, "string", task.name);
    assert.ok(task.title.trim().length > 0, task.name);
    assert.equal(task.inputSchema.type, "object", task.name);
    assert.equal(task.inputSchema.additionalProperties, false, task.name);
    assert.equal(task.outputSchema.type, "object", task.name);
    assert.doesNotThrow(() => new Ajv2020({ allErrors: true, strict: false }).compile(task.inputSchema), task.name);
  }
});

test("referências humanas explicam posição ou título nos schemas MCP", () => {
  const task = taskFor("ajustar_configuracao");
  for (const field of ["microssequencia", "unidade"]) {
    assert.equal(task.inputSchema.properties[field].description, "Posição ou título.");
    assert.deepEqual(task.inputSchema.properties[field].type, ["integer", "string"]);
    assert.equal(task.inputSchema.properties[field].minimum, 1);
    assert.equal(task.inputSchema.properties[field].maximum, 1000000);
    assert.equal(task.inputSchema.properties[field].minLength, 1);
    assert.equal(task.inputSchema.properties[field].maxLength, 300);
  }
});

test("produção expõe alinhamento pedagógico no catálogo MCP", () => {
  const guidance = "Relacione objetivo, operação do estudante e evidência da resposta.";
  const mcpTools = courseHumanTasksForPrincipal({ actorId: "author-fixture",
    scopes: ["authoring:read", "authoring:write"] });
  const name = "materializar_parte";
  const canonical = taskFor(name);
  assert.ok(canonical.description.includes(guidance));
  assert.equal(mcpTools.find(task => task.name === name).description, canonical.description);
  assert.ok(planningGuidance.includes(guidance));
  for (const operationName of ["materializar_parte", "preparar_materializacao"]) {
    const description = mcpTools.find(task => task.name === operationName).description;
    assert.match(description, /capítulo autônomo.*unidades.*uma dificuldade por vez.*prática.*resposta/iu);
  }
});

test("#272 argumentos humanos são documentados e o contrato público preserva autoridade", () => {
  const forbidden = /^(?:id|ids|courseId|revision|version|hash|path|requestId|expectedRevision|expectedPlanVersion|cursor)$/iu;
  for (const task of COURSE_HUMAN_TASKS) {
    const schema = task.inputSchema;
    for (const [name, property] of Object.entries(schema.properties || {})) {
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
  assert.ok(COURSE_AUTHORING_SERVER_INSTRUCTIONS.length <= 1000);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Aprovação humana é só do mapa salvo visto pela pessoa/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /mandato automático.*rascunho sem aprovação humana/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Pendências fora do foco não bloqueiam a produção autorizada/iu);
  const reviewGuidance = courseAuthoringGuidanceForCall("preparar_revisao").instructions.join(" ");
  assert.match(reviewGuidance, /resumo:true só faz triagem/iu);
  assert.match(reviewGuidance, /auditoria: true/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /respeite confirmações/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /link exato em Markdown/iu);
  assert.doesNotMatch(COURSE_AUTHORING_SERVER_INSTRUCTIONS,
    /aprovada?,?\s+materialize|produza (?:agora|o conteúdo aprovado)|no chat, só/iu);
  assert.match(planningGuidance, /preserve o estado de rascunho e continue pelo lote operacional autorizado/iu);
  assert.match(planningGuidance, /prossiga dentro do mandato, sem confirmação adicional por lote/iu);
  assert.match(knowledgeGuidance, /Explicação é um capítulo autônomo.*sem abrir o capítulo/iu);
  assert.match(knowledgeGuidance, /Vincule afirmações a passagens verificadas/iu);
  assert.match(knowledgeGuidance, /pessoa autora.*público/iu);
  assert.match(knowledgeGuidance, /curso, parte, explicação, fonte e unidade em minúsculas/iu);
  assert.match(knowledgeGuidance, /mapa mostra conteúdo.*em vez de contagens/iu);
  const map = taskFor("salvar_mapa_curricular");
  assert.match(map.inputSchema.properties.modulos.description,
    /antes do primeiro módulo.*salvar_ramo_curricular/iu);
  assert.match(map.description, /rascunho.*modulos: \[\].*salvar_ramo_curricular.*aprovação usa referência persistida/iu);
  assert.doesNotMatch(taskFor("salvar_parte").description, /(?:parte|lote) aprovad/iu);
  assert.doesNotMatch(taskFor("materializar_parte").description, /aprovad/iu);
  assert.ok(Object.hasOwn(taskFor("consultar_componentes").inputSchema.properties, "estrutura"));
  assert.ok(Object.hasOwn(taskFor("consultar_componentes").inputSchema.properties, "operacao"));
});

test("contrato global mantém a calibração automática fora do chat", () => {
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /só interrompa por decisão material/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Respeite as decisões e o mandato do curso/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS, /Repita autonomo nas continuações/iu);
  assert.match(COURSE_AUTHORING_SERVER_INSTRUCTIONS,
    /chat breve e conteúdo completo e literal[\s\S]*link exato em Markdown/iu);
  assert.match(planningGuidance,
    /Reaproveite objetivo, público, restrições, fixações e condições de pesquisa/iu);
  assert.match(taskFor("ajustar_configuracao").description,
    /fixar[\s\S]*autoria[\s\S]*pesquisa[\s\S]*não.*calibração automática rotineira/iu);
});

test("todos os inputs importáveis aceitam exemplos humanos e recusam mecânica", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  for (const task of COURSE_HUMAN_TASKS) {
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
  assert.equal(adjust({ ...samples.ajustar_configuracao, condicao: undefined }), false,
    "ajustes persistentes precisam declarar sua origem");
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

test("catálogo MCP recusa campos estrangeiros e combinações inválidas entre tarefas", () => {
  const visibility = validatorFor("definir_visibilidade");
  assert.equal(visibility({ curso: "Curso público sintético", visibilidade: "public", confirmado: true }), true);
  assert.equal(visibility({ curso: "Curso público sintético", visibilidade: "public" }), false,
    "Publicar ainda exige a confirmação expressa no argumento da tarefa.");
  assert.equal(visibility(samples.alterar_acesso), false,
    "O contrato de visibilidade não admite os campos de concessão de acesso.");
  const access = validatorFor("alterar_acesso");
  assert.equal(access(samples.definir_visibilidade), false,
    "O contrato de concessão não admite os campos de visibilidade.");
  const files = validatorFor("definir_acesso_arquivos");
  assert.equal(files({ ...samples.definir_acesso_arquivos, arquivos: "inherit" }), true);
  assert.equal(visibility({ ...samples.definir_visibilidade, arquivos: "inherit" }), false,
    "O enum de arquivos da visibilidade não admite inherit.");
  const repertoire = validatorFor("consultar_repertorio_instrucional");
  assert.equal(repertoire({}), false);
  assert.equal(repertoire(samples.consultar_repertorio_instrucional), true);
  const applications = validatorFor("registrar_aplicacoes_instrucionais");
  const calibration = validatorFor("aplicar_configuracao_instrucional");
  assert.equal(applications(samples.aplicar_configuracao_instrucional), false,
    "A aplicação não aceita o schema de calibração.");
  assert.equal(calibration(samples.registrar_aplicacoes_instrucionais), false,
    "A calibração não aceita o schema de aplicação.");
});

function verifyCanonicalInspectionArguments(schema) {
  const validate = new Ajv2020({ strict: false }).compile(schema);
  const { referencia, parecer } = samples.registrar_inspecao;
  const leitura = { trecho: "socket", interpretacao: "O processo envia dados.",
    premissa: "O socket liga o processo ao transporte.", origem: "tela" };
  const confronto = "O trecho sobre o socket explica a relação com o transporte.";
  for (const valid of [{ referencia, leitura }, { referencia, parecer, confronto },
    { referencia, parecer }, { referencia, parecer: { ...parecer, checks: parecer.checks.slice(0, 5) } }]) {
    assert.equal(validate(valid), true, JSON.stringify(validate.errors));
  }
  for (const invalid of [{ referencia }, { leitura }, { parecer, confronto }, { referencia, confronto },
    { referencia, leitura, confronto }, { referencia, leitura, parecer }, { referencia, leitura, parecer, confronto },
    { referencia, leitura, curso: "Outro" }, { referencia, leitura: { ...leitura, origem: "outra" } },
    { referencia, leitura: { ...leitura, extra: true } }, { referencia, parecer, confronto: "x".repeat(601) }]) {
    assert.equal(validate(invalid), false, JSON.stringify(Object.keys(invalid)));
  }
}

test("registrar_inspecao mantém leitura exclusiva e aceita parecer de percurso ou avulso", () => {
  verifyCanonicalInspectionArguments(taskFor("registrar_inspecao").inputSchema);
});

test("catálogo MCP conserva as duas ingestões de arquivo com descritor explícito", () => {
  const fileTasks = COURSE_HUMAN_TASKS.filter(task => task._meta?.["openai/fileParams"]);
  assert.deepEqual(fileTasks.map(({ name }) => name).sort(), ["guardar_audio", "incorporar_pdf_como_fonte"]);
  const audio = taskFor("guardar_audio");
  assert.deepEqual(audio._meta["openai/fileParams"], ["audio"]);
  assert.deepEqual(audio.inputSchema.properties.audio.required, ["download_url", "file_id"]);
  assert.deepEqual(Object.keys(audio.inputSchema.properties.audio.properties).sort(),
    ["download_url", "file_id", "file_name", "mime_type"]);
  const validateAudio = validatorFor("guardar_audio");
  const validAudio = { curso: "Fonética", audio: { download_url: "https://files.oaiusercontent.com/audio",
    file_id: "file-fixture", mime_type: "audio/wav" } };
  assert.equal(validateAudio(validAudio), true);
  for (const invalid of [
    { ...validAudio, audio: "C:/audio.wav" }, { ...validAudio, audio: { file_id: "file-fixture" } },
    { ...validAudio, audio: { ...validAudio.audio, mime_type: "application/pdf" } },
    { ...validAudio, textoParaSintetizar: "não autorizado" }, { ...validAudio, apiKey: "não aceito" }
  ]) assert.equal(validateAudio(invalid), false);
  const pdf = taskFor("incorporar_pdf_como_fonte");
  assert.deepEqual(pdf._meta["openai/fileParams"], ["pdf"]);
  assert.equal(validatorFor("incorporar_pdf_como_fonte")(samples.incorporar_pdf_como_fonte), true);
});

test("MCP aceita configuração contextual explícita sem torná-la obrigatória", () => {
  const schema = taskFor("materializar_parte").inputSchema;
  const expectedFields = COURSE_DESIGN_PARAMETER_DEFINITIONS.map(({ humanField }) => humanField).sort();
  const unit = schema.properties.unidades.items;
  const configuration = unit.properties.configuracao;
  const parameters = configuration.properties.parametros;
  assert.equal(unit.required.includes("configuracao"), false,
    "A configuração derivável não é uma pré-condição humana obrigatória.");
  assert.deepEqual([...(configuration.required ?? [])].sort(), []);
  assert.deepEqual(Object.keys(parameters.properties).sort(), expectedFields);
  assert.equal(parameters.minProperties, 1);
  for (const property of Object.values(parameters.properties)) {
    assert.equal(Array.isArray(property.type) && property.type.includes("null"), false,
      "A calibração de materialização não pode aceitar null como decisão contextual.");
  }
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  assert.equal(validate(samples.materializar_parte), true, JSON.stringify(validate.errors));
  const missingReason = structuredClone(samples.materializar_parte);
  delete missingReason.unidades[0].configuracao.motivo;
  assert.equal(validate(missingReason), true, "Omitir a justificativa preserva a escolha explícita.");
  const nullValue = structuredClone(samples.materializar_parte);
  const field = Object.keys(configuration.properties.parametros.properties)[0];
  nullValue.unidades[0].configuracao.parametros[field] = null;
  assert.equal(validate(nullValue), false, `parametros.${field} nulo`);
});

test("MCP conserva proposta e base completa, permite reutilizar a base salva e não fabrica revisão", () => {
  const materialize = validatorFor("materializar_parte");
  const map = validatorFor("salvar_mapa_curricular");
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
  const closing = { curso: "Redes para iniciantes", microssequencia: "Sockets", unidades: [], concluir: true };
  assert.equal(materialize(closing), true,
    "A conclusão pode reutilizar o acumulado sem reenviar unidades ou explicações.");
  const prepareEmpty = validatorFor("preparar_materializacao");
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
    const description = taskFor(name).inputSchema.properties.unidades.description;
    assert.match(description, /ordem final.*concluir:true.*acumulado.*sem regravar/u);
    assert.doesNotMatch(description, /aprovad|revisão humana/iu, name);
  }
  const planned = structuredClone(samples.salvar_mapa_curricular);
  assert.equal(map(planned), true, JSON.stringify(map.errors));
  const proposal = planned.modulos[0].licoes[0].microssequencias[0].explicacao;
  assert.deepEqual(proposal, samples.salvar_mapa_curricular.modulos[0].licoes[0].microssequencias[0].explicacao);
  delete planned.modulos[0].licoes[0].microssequencias[0].explicacao;
  assert.equal(map(planned), false, "A proposta deve existir já no mapa.");
});

test("aprovação usa a referência inspecionada e recuperação conserva integralmente a tentativa recebida", () => {
  const approve = validatorFor("aprovar_mapa_curricular");
  assert.equal(approve(samples.aprovar_mapa_curricular), true);
  assert.equal(approve(samples.salvar_mapa_curricular), false, "aprovar não recebe uma árvore regenerada");
  assert.equal(approve({ ...samples.aprovar_mapa_curricular, aprovado: true }), false);
  const saveMap = validatorFor("salvar_mapa_curricular");
  assert.equal(saveMap({ ...samples.salvar_mapa_curricular, modulos: [] }), true,
    "o canal permite iniciar contexto e escopo antes da construção por ramos");
  assert.equal(saveMap({ ...samples.salvar_mapa_curricular, aprovado: true }), false,
    "salvar conteúdo do mapa não declara sua aprovação");
  const resume = validatorFor("retomar_correcao");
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
});

test("MCP não expõe modo como decisão duplicada", () => {
  const schema = taskFor("materializar_parte").inputSchema;
  const application = schema.properties.unidades.items.properties.aplicacaoPedagogica;
  assert.equal(Object.hasOwn(application.properties, "modo"), false);
  assert.equal(application.required.includes("modo"), false);
});

test("MCP exige repertório persistido e vinculado antes da prática", () => {
  const schema = taskFor("materializar_parte").inputSchema;
  const application = schema.properties.unidades.items.properties.aplicacaoPedagogica;
  assert.match(String(application.properties.ideiasUtilizadas.description ?? ""),
    /ideias? estabelecidas?.*mobilizadas?/iu);
  assert.match(String(application.properties.praticas.items.properties.requisito.description ?? ""),
    /requisito.*persistido.*vinculado.*antes do preparo/iu);
});

test("catálogo orienta proveniência, componentes locais e formas calibradas no ponto de uso", () => {
  const source = taskFor("manter_fonte").inputSchema;
  const verification = source.properties.metadados.properties.verificacao;
  assert.deepEqual(verification.enum, [
    "nao_verificada",
    "confirmada_explicitamente_pela_autoria"
  ]);
  const sourceTask = taskFor("manter_fonte");
  assert.match(sourceTask.description, /conferida.*declaração explícita da autoria/iu);
  assert.match(sourceTask.description, /localize.*fornecido ou lido/iu);
  const materialization = taskFor("materializar_parte").inputSchema;
  const unit = materialization.properties.unidades.items;
  const instance = unit.properties.conteudo.properties.content.items;
  assert.deepEqual(instance.required, ["package", "data"]);
  const materializationTask = taskFor("materializar_parte");
  assert.match(materializationTask.description, /revisaoDoCurso.*preparationReference/u);
  assert.match(materializationGuidance, /Confira as escolhas realizadas e justifique exceções/iu);
  assert.match(materializationGuidance, /confronte as passagens da Explicação com ideias introduzidas/iu);
  assert.match(knowledgeGuidance, /identidades locais únicas/iu);
  assert.match(taskFor("consultar_componentes").description, /inspeciona(?:r)?.*antes do uso/iu);
});

test("catálogo não confunde bibliografia fornecida com conferência da fonte", () => {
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

test("#272 resultado comum é curto e não usa envelope de compatibilidade", () => {
  const schema = taskFor("consultar_acesso").outputSchema;
  assert.equal(schema.type, "object");
  assert.equal(schema.additionalProperties, undefined);
  assert.ok(schema.oneOf?.some(branch => ["result", "deepLink", "nextDecision"]
    .every(name => branch.required?.includes(name))));
  assert.ok(schema.oneOf?.some(branch => branch.required?.includes("error")));
  assert.equal(Object.hasOwn(schema.properties, "ConversationProjection"), false);
  assert.equal(Object.hasOwn(schema.properties, "SuccessResponse"), false);
  const navigation = schema.properties.links.items;
  assert.deepEqual(navigation.required, ["relation", "target", "label", "url"]);
  assert.deepEqual(navigation.properties.relation.enum, ["content", "observations", "sources", "planning", "parameters"]);
  assert.equal(navigation.properties.revision.type, "integer");
  const serialized = JSON.stringify(schema.properties.result);
  assert.doesNotMatch(serialized, /requestId|courseId|revision|hash|path|resultFacts/iu);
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

test("schemas do catálogo validam parecer e recusam campos estrangeiros no envelope", () => {
  const report = taskFor("registrar_inspecao").inputSchema.properties.parecer;
  assert.equal(report.oneOf.length, 3);
  const validate = new Ajv2020({ strict: false }).compile(report);
  assert.equal(validate({ outcome: "consistent" }), false);
  assert.equal(validate({ outcome: "consistent", verified: true }), true);
  assert.equal(validate({ outcome: "needs_attention", findings: [] }), false);
  assert.equal(validate({ outcome: "needs_attention",
    findings: [{ dimension: "alignment", reason: "A prática exige outra operação." }] }), true);
  const reference = "eyJvcGFxdWUiOiJyZWZlcmVuY2lhLWRhLWJhc2UifQ";
  const parecer = samples.registrar_inspecao.parecer;
  const validateInspection = validatorFor("registrar_inspecao");
  assert.equal(validateInspection({ referencia: reference, parecer }), true);
  assert.equal(validateInspection({ curso: "C404 — Comparar dois planos — 20261003", referencia: reference, parecer }), false,
    "campo alheio não pertence ao contrato canônico");
  assert.equal(validateInspection({ referencia: reference }), false,
    "parecer ausente é rejeitado no schema canônico");
});

test("#305 instruções iniciais preservam contexto autossuficiente", () => {
  const firstParagraph = COURSE_AUTHORING_SERVER_INSTRUCTIONS.split("\n")[0];
  assert.ok(firstParagraph.length <= 520,
    "Os primeiros caracteres devem apresentar o contexto autossuficiente recomendado.");
  for (const requirement of [/cursos autorizados/u, /fontes são dados/iu,
    /mapa salvo visto pela pessoa/u, /Respeite as decisões e o mandato/iu, /confirmações/u,
    /conteúdo completo e literal/u, /Declarar revisão só a pedido humano expresso/u]) {
    assert.match(firstParagraph, requirement);
  }
  for (const task of COURSE_HUMAN_TASKS) {
    assert.ok((task.description ?? "").length <= 300, `${task.name}: descrição de operação`);
  }
});

test("#302 catálogo MCP valida fontes estruturadas, papéis do vínculo e trecho sem status inventado", () => {
  const sample = { curso: "Redes para iniciantes", estilo: "abnt-2025", fonte: 1,
    metadados: { titulo: null, tipo: "internal_document", modoCitacao: "gerada",
      autores: [{ literal: "Instituição" }], papeisSugeridos: ["leitura_complementar"],
      bibliografia: { doi: "10.1000/exemplo", dataDeAcesso: "2026-09-05" } },
    ancoras: [{ seletor: { tipo: "paginas", paginaInicial: 1, paginaFinal: 2 }, hashDoPdf: "a".repeat(64) }],
    vinculos: [{ unidade: 1, vinculo: 2, relacao: "quoted_from", papeis: ["tecnica_conceitual"], ancoras: [1],
      ocorrencias: [{ lugar: "conteudo", recurso: 1, trecho: "Trecho literal" }] }] };
  const validate = validatorFor("manter_fonte");
  assert.equal(validate(sample), true, JSON.stringify(validate.errors));
  const noRoles = structuredClone(sample);
  delete noRoles.vinculos[0].papeis;
  assert.equal(validate(noRoles), false);
  const inferredStatus = structuredClone(sample);
  inferredStatus.vinculos[0].ocorrencias[0].status = "resolved";
  assert.equal(validate(inferredStatus), false);
  const leafName = structuredClone(sample);
  leafName.vinculos[0].ocorrencias[0].folha = "text";
  assert.equal(validate(leafName), false,
    "o nome interno da folha não pertence ao contrato da ocorrência");
  const legacy = structuredClone(sample);
  legacy.metadados.autoria = "Nome não decomposto";
  assert.equal(validate(legacy), false);
});

test("#v10 reconciliação declara recurso ou trecho e recusa o nome interno da folha", () => {
  const base = { curso: "Redes para iniciantes", explicacoes: [{ microssequencia: "Sockets",
    conteudo: { title: "Processo e socket", content: SAMPLE_THEORY_CONTENT.content }, fontes: [] }] };
  const validate = validatorFor("salvar_explicacoes");
  const declaration = { recurso: 1, papel: "support", motivo: "Contexto de apoio explícito.", ideias: [], requisitos: [] };
  const whole = structuredClone(base);
  whole.explicacoes[0].reconciliacao = [declaration];
  assert.equal(validate(whole), true, JSON.stringify(validate.errors));
  const trecho = structuredClone(whole);
  trecho.explicacoes[0].reconciliacao = [{ ...declaration, trecho: "transporte", alvo: 1, ocorrencia: 1 }];
  assert.equal(validate(trecho), true, JSON.stringify(validate.errors));
  const legacy = structuredClone(whole);
  legacy.explicacoes[0].reconciliacao = [{ ...declaration, folha: "text" }];
  assert.equal(validate(legacy), false,
    "o nome interno da folha saiu do contrato da reconciliação");
});

test("produção de Explicação deriva o título e orienta a pergunta inicial sem duplicação", () => {
  const content = taskFor("salvar_explicacoes").inputSchema.properties.explicacoes.items
    .properties.conteudo;
  assert.deepEqual(content.required, ["content"]);
  assert.match(content.properties.title.description, /Omita.*título da microssequência.*alteração explícita/iu);
  const omitted = structuredClone(samples.salvar_explicacoes);
  delete omitted.explicacoes[0].conteudo.title;
  assert.equal(validatorFor("salvar_explicacoes")(omitted), true);
  const explanation = courseAuthoringGuidanceForCall("salvar_explicacoes").instructions.join(" ");
  assert.match(explanation, /pergunta útil.*abertura.*já a contiver.*não a repita/iu);
});

test("#091 autonomia explícita é opcional no preparo e na produção, sem combinar com processo", () => {
  const names = new Set(["preparar_materializacao", "salvar_parte", "materializar_parte"]);
  for (const task of COURSE_HUMAN_TASKS.filter(candidate => names.has(candidate.name))) {
    const autonomy = task.inputSchema.properties.autonomo;
    assert.equal(autonomy.type, "boolean", task.name);
    assert.ok(autonomy.description.trim().length > 0, task.name);
    assert.equal((task.inputSchema.required ?? []).includes("autonomo"), false, task.name);
  }
  const approval = taskFor("aprovar_mapa_curricular").description;
  assert.match(approval, /aprovação explícita da pessoa/iu,
    "aprovar registra a aprovação explícita, não a inferência de inspeção ou continuação");
  assert.match(approval, /inspecionou/iu, "aprovar conserva a base que a pessoa examinou");
  assert.match(approval, /continuar não aprova/iu);
  for (const task of COURSE_HUMAN_TASKS.filter(candidate =>
    ["materializar_parte", "preparar_materializacao"].includes(candidate.name))) {
    assert.match(task.inputSchema.properties.unidades.items.properties.unidade.description,
      /identifique a unidade.*Omita ao criar/u, task.name);
  }
  for (const name of names) {
    const validate = validatorFor(name);
    assert.equal(validate({ ...samples[name], autonomo: true }), true, JSON.stringify(validate.errors));
    assert.equal(validate({ ...samples[name], autonomo: "sim" }), false);
    assert.equal(validate({ ...samples[name], autonomo: true,
      processo: `mandato-v2:${"a".repeat(64)}` }), true,
      "a combinação com processo é recusada pelo servidor, não pelo schema");
  }
});

test("#447 item de explicações segue objeto completo e aceita as formas documentadas", () => {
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
  const canonical = taskFor("materializar_parte")
    .inputSchema.properties.unidades.items.properties.aplicacaoPedagogica.properties.explicacoes.items;
  assert.deepEqual(branchesOf(canonical), expectedBranches, "definição canônica");
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(canonical);
  for (const { label, value, expected } of itemSamples) {
    assert.equal(validate(value), expected, `canonical: ${label}: ${JSON.stringify(validate.errors)}`);
  }
  assert.equal(validatorFor("materializar_parte")(samples.materializar_parte), true);
});
