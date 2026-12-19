import { openPreparedHumanRead, presentPersistedHumanRead } from './coursePreparedHumanRead.js';
import { prepareHumanReadContextLiteral } from './courseHumanReadContext.js';
import { AuthoringApiError } from "./errors.js";
import {
  COURSE_AUTHORING_ALIGNMENT_GUIDANCE,
  COURSE_AUTHORING_DELIVERY_CORE,
  COURSE_AUTHORING_SHARED_REVIEW_GUIDANCE,
  EDITORIAL_REVIEW_GUIDANCE,
  PRACTICE_REVIEW_GUIDANCE,
  courseAuthoringGuidanceForCall
} from "./courseKnowledge.js";
import {
  executeTrustedCourseWrite,
  resolveHumanCourseContext
} from "./courseHumanTaskExecutor.js";
import {
  COURSE_DESIGN_BATCH_OPERATION,
  COURSE_DESIGN_OPERATION,
  COURSE_DESIGN_PARAMETER_DEFINITIONS,
  EXPLANATION_FORMS,
  PRACTICE_VARIATION_DIMENSIONS,
  normalizeCourseDesignCommand,
  normalizeCourseDesignRecovery
} from "../aralearn/runtime/domain/courseDesignParameters.js";
import {
  COURSE_SOURCE_KINDS,
  COURSE_SOURCE_RELATIONS,
  COURSE_SOURCE_ROLES,
  COURSE_BIBLIOGRAPHY_STYLES,
  createEmptyCourseSourceBibliographicMetadata,
  normalizeCourseSourceCommand,
  inspectCourseSourceEvidence,
  requireCourseSourceEvidence,
  normalizeCourseSourcePdfSourceIntent
} from "../aralearn/runtime/domain/courseSources.js";
import { listCourseSourceOccurrenceTargets } from "../aralearn/runtime/domain/courseSourceOccurrences.js";
import {
  COURSE_ANCHORED_ANNOTATION_CATEGORIES,
  normalizeCourseAnchoredAnnotationCommand,
  normalizeCourseObservationTargets,
  courseObservationTargets,
  normalizeCourseObservationCorrectionReferences,
  normalizeCourseObservationComparison
} from "../aralearn/runtime/domain/courseAnchoredAnnotations.js";
import { RESOURCE_CATALOG, RESOURCE_PACKAGE_REGISTRY } from
  "../aralearn/runtime/resources/catalog/resourceCatalog.js";
import {
  normalizeFacetText,
  RESOURCE_VOCABULARIES
} from "../aralearn/runtime/resources/catalog/vocabularies.js";
import { resolveOpenAiTemporaryPdf } from "./openAiTemporaryPdf.js";
import { resolveOpenAiTemporaryAudio } from "./openAiTemporaryAudio.js";
import { normalizeCourseMediaChange, normalizeCourseMediaCatalogItem, normalizeCourseMediaRead } from
  "../aralearn/runtime/domain/courseMedia.js";
import { materializeHumanCoursePart, HUMAN_SOURCE_ROLES, resolveHumanSourceRoles,
  resolveHumanSourceOccurrences, preflightHumanCourseMaterialization, listExistingPartStudyUnits,
  humanMaterializationRecovery, resumeHumanCoursePartMaterialization,
  discoverHumanCoursePartMaterialization } from "./courseHumanMaterialization.js";
import { completeFocalMaterialization } from "./courseFocalMaterialization.js";
import { applyHumanCourseCorrections, resumeHumanCourseObservationCorrection } from "./courseHumanCorrections.js";
import { sha256Hex } from "./security.js";
import { normalizeAuthoringProfilePreferences } from "../aralearn/runtime/domain/authoringProfiles.js";
import { AUTHORING_PROCESS_FOCUS, AUTHORING_PROCESS_CADENCE, AUTHORING_PROCESS_REVIEW_POINTS,
  AUTHORING_PROCESS_PARAMETER_DEFINITIONS, normalizeAuthoringProcessPreferences,
  resolveAuthoringProcessPreferences, createAuthoringProcessMandate } from "../aralearn/runtime/domain/authoringProcessPreferences.js";
import { openHumanReadContinuation, paginateHumanReadContext } from './courseHumanReadContext.js';
import { reusedReviewPage, rememberReviewPage, forgetReviewPage, readReviewPageStateStamp } from './courseReviewPageReuse.js';
import { shareHumanAuditContext, projectHumanAppliedParameters, humanParameterLabel } from './courseHumanAuditContext.js';
import { copyHumanCourse, compareHumanCourses, exportHumanCourse } from "./courseHumanCourseOperations.js";
import { normalizeCourseAuthoringComparison, normalizeCourseAuthoringExport } from "../aralearn/runtime/domain/courseAuthoringComparison.js";
import { canonicalAuthoringValue } from "../aralearn/runtime/domain/courseAuthoringBasis.js";
import { normalizeMicrosequenceExplanation } from "../aralearn/runtime/domain/courseExplanation.js";
import { createContentReviewReference, openContentReviewReference } from "./courseContentReviewReference.js";
import { normalizeCourseContentReview } from "../aralearn/runtime/domain/courseContentReview.js";
import { normalizeCourseContentInspection, normalizeCourseContentInspectionReport } from "../aralearn/runtime/domain/courseContentInspection.js";
import { normalizeCourseInspectionTriagePage } from "../aralearn/runtime/domain/courseInspectionTriage.js";
import { inspectionReportGuide, learnerResume, prepareLearnerPass, registerLearnerPass } from "./courseLearnerPassTasks.js";
import { normalizePedagogicalAudit, projectPedagogicalAudit, requirePedagogicalAuditConsistency,
  PEDAGOGICAL_AUDIT_DIMENSIONS, hasCurrentPedagogicalAudit } from "../aralearn/runtime/domain/coursePedagogicalAudit.js";
import { COURSE_HUMAN_ACCESS_TASK_DEFINITIONS, COURSE_HUMAN_ACCESS_TASK_HANDLERS } from "./courseHumanAccessTasks.js";
import { COURSE_HUMAN_DESIGN_TASK_DEFINITIONS, COURSE_HUMAN_DESIGN_TASK_HANDLERS,
  humanUnitApplication } from "./courseHumanDesignTasks.js";
import { COURSE_HUMAN_STRUCTURE_TASK_DEFINITIONS, COURSE_HUMAN_STRUCTURE_TASK_HANDLERS } from "./courseHumanStructureTasks.js";
import { AUTHORING_PROCESS_REFERENCE_SCHEMA, createAuthoringProcessReference, openAuthoringProcessReference } from "./courseAuthoringProcessReference.js";
import { createHumanNavigation, buildHumanNavigationEnvelope, normalizeHumanNavigationEnvelope } from "./courseHumanNavigation.js";

const encoder = new TextEncoder();
const READ_SCOPE = "authoring:read";
const WRITE_SCOPE = "authoring:write";
const MAX_RESULT_BYTES = 500 * 1024;
const MAX_CONTEXT_PAGES = 100;
const MCP_OAUTH_SECURITY_SCHEMES = Object.freeze([
  Object.freeze({ type: "oauth2", scopes: Object.freeze(["offline_access"]) })
]);
const SOURCE_ROLES_BY_HUMAN_NAME = HUMAN_SOURCE_ROLES;
const SOURCE_ROLE_HUMAN_NAMES = new Map(Object.entries(SOURCE_ROLES_BY_HUMAN_NAME)
  .map(([humanName, internalName]) => [internalName, humanName]));
// Visibilidade editorial da Fonte no Estudo. A leitura por alvo devolve o mesmo
// campo e vocabulario que a escrita aceita em `visibilidadeNoEstudo`; a escolha
// permanece distinta de `publicFileAccess`, que rege o acesso aos documentos.
const SOURCE_STUDY_VISIBILITY_BY_HUMAN_NAME = Object.freeze({
  oculta: "hidden",
  citacao: "citation",
  citacao_e_link: "citation_and_link"
});
const SOURCE_STUDY_VISIBILITY_HUMAN_NAMES = new Map(
  Object.entries(SOURCE_STUDY_VISIBILITY_BY_HUMAN_NAME)
    .map(([humanName, internalName]) => [internalName, humanName])
);

const HUMAN_REFERENCE_SCHEMA = Object.freeze({
  type: Object.freeze(["integer", "string"]), minimum: 1, maximum: 1000000,
  minLength: 1, maxLength: 300
});
const POSITION_REFERENCE_SCHEMA = Object.freeze({ type: "integer", minimum: 1, maximum: 1000000 });
const COURSE_SCHEMA = Object.freeze({
  type: "string",
  minLength: 1,
  maxLength: 300,
  description: "Nome"
});
const HUMAN_REFERENCE_LIST_SCHEMA = Object.freeze({
  type: "array",
  minItems: 1,
  maxItems: 64,
  uniqueItems: true,
  items: HUMAN_REFERENCE_SCHEMA
});
// Intenção humana explícita aceita também pelas operações de produção: mantém
// o bloqueio padrão do mapa em rascunho e dispensa transportar a referência do
// processo no caso comum autorizado. Não concede acesso nem aprova o mapa.
const AUTONOMOUS_PRODUCTION_SCHEMA = Object.freeze({
  type: "boolean",
  description: "Só a pedido expresso, sem revisão curricular. Incompatível com processo."
});
// Recuperação compartilhada dos bloqueios de mapa: distingue ausência de
// rascunho e nomeia as duas decisões humanas possíveis sem transformar
// autonomia em aprovação nem o inverso.
function curricularMapProductionBlockMessage(mapStatus) {
  return mapStatus === "absent" || mapStatus === undefined || mapStatus === null
    ? "Ainda não há mapa curricular salvo neste curso; construa e salve o mapa antes de produzir."
    : "O mapa curricular está em rascunho. Aprove a base inspecionada pela pessoa ou produza com autonomia explícita solicitada para este curso.";
}

const OBSERVATION_REFERENCE_SCHEMA = Object.freeze({ type: "object", additionalProperties: false,
  required: ["annotationId", "annotationVersion", "targetKind", "targetId"], properties: {
    annotationId: { type: "string", pattern: "^[a-f0-9-]{36}$" },
    annotationVersion: { type: "integer", minimum: 1 },
    targetKind: { type: "string", enum: ["microsequence_explanation", "study_unit"] },
    targetId: { type: "string", minLength: 1, maxLength: 240 }
  }, description: "Referência exata devolvida pela fila inspecionada; conserve identidade, alvo e versão." });
const TREATED_OBSERVATIONS_SCHEMA = Object.freeze({ type: "array", maxItems: 64,
  items: OBSERVATION_REFERENCE_SCHEMA,
  description: "Versões cujo conteúdo foi corrigido. Confirmação técnica não aprova nem remove observações; decisão humana permanece separada." });
const OBSERVATION_COMPARISON_SCHEMA = Object.freeze({ ...OBSERVATION_REFERENCE_SCHEMA,
  required: [...OBSERVATION_REFERENCE_SCHEMA.required, "targetSetVersion"],
  properties: { ...OBSERVATION_REFERENCE_SCHEMA.properties, targetSetVersion: { type: "integer", minimum: 1 } },
  description: "Referência de comparação devolvida pela fila; lê as bases anterior e vigente deste alvo." });

const OBSERVATION_DECISION_SCHEMA = Object.freeze({ type: "object", additionalProperties: false,
  required: ["annotationId", "annotationVersion", "targetSetVersion", "targets"], properties: {
    annotationId: OBSERVATION_REFERENCE_SCHEMA.properties.annotationId,
    annotationVersion: { type: "integer", minimum: 1 }, targetSetVersion: { type: "integer", minimum: 1 },
    targets: { type: "array", minItems: 1, maxItems: 64, items: { type: "object", additionalProperties: false,
      required: ["kind", "id", "expectedBasisHash"], properties: {
        kind: { type: "string", enum: ["study_unit", "microsequence_explanation"] }, id: { type: "string", maxLength: 240 },
        expectedBasisHash: { type: ["string", "null"], pattern: "^[a-f0-9]{64}$" } } } } } });

function parameterValueSchema(definition, { nullable = false } = {}) {
  const value = definition.valueSchema;
  const schema = value.type === "set" ? {
    type: "array", minItems: value.minimumItems, maxItems: value.maximumItems,
    uniqueItems: true, items: { type: "string", enum: [...value.allowedValues] }
  } : value.type === "enum" ? { type: "string", enum: [...value.allowedValues] }
    : { type: value.type, minimum: value.minimum, maximum: value.maximum };
  return nullable ? { anyOf: [schema, { type: "null" }] } : schema;
}
function parametersSchema({ nullable = false, definitions = COURSE_DESIGN_PARAMETER_DEFINITIONS } = {}) {
  return { type: "object", additionalProperties: false, minProperties: 1,
    properties: Object.fromEntries(definitions.map((definition) => [
      definition.humanField, parameterValueSchema(definition, { nullable })
    ])) };
}
const PARAMETERS_SCHEMA = Object.freeze(parametersSchema({ nullable: true }));
const PARAMETER_FIELDS = Object.freeze(COURSE_DESIGN_PARAMETER_DEFINITIONS.map(({ humanField }) => humanField));
const PARAMETER_FIELD_TO_ID = Object.freeze(Object.fromEntries(
  COURSE_DESIGN_PARAMETER_DEFINITIONS.map(({ humanField, id }) => [humanField, id])
));

const CURRICULAR_MAP_MICROSEQUENCE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["titulo", "objetivo", "dependencias", "cobertura", "explicacao"]),
  properties: Object.freeze({
    titulo: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
    objetivo: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 }),
    explicacao: { type: "object", additionalProperties: false,
      required: ["proposito", "pressupostos", "relacoes", "fontesPrevistas"],
      properties: {
        proposito: { type: "string", minLength: 1, maxLength: 2000 },
        pressupostos: { type: "array", maxItems: 64, uniqueItems: true, items: { type: "string", minLength: 1 } },
        relacoes: { type: "array", maxItems: 64, uniqueItems: true, items: { type: "string", minLength: 1 } },
        fontesPrevistas: { type: "array", maxItems: 32, uniqueItems: true, items: { type: "string", minLength: 1 },
          description: "Títulos das fontes já cadastradas, quando conhecidas." }
      } },
    dependencias: Object.freeze({
      type: "array", maxItems: 64, uniqueItems: true,
      items: Object.freeze({ type: "string", minLength: 1, maxLength: 300 })
    }),
    cobertura: Object.freeze({
      type: "array", maxItems: 64, uniqueItems: true,
      items: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 })
    })
  })
});

const MATERIALIZATION_CONFIGURATION_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false,
  description: "Opcional. Preserve as escolhas vigentes e indique só variações necessárias.",
  properties: Object.freeze({
    parametros: parametersSchema(),
    motivo: { type: "string", minLength: 1, maxLength: 1000 },
    direcaoEditorial: { type: "string", minLength: 1, maxLength: 4000 }
  })
});

const CURRICULAR_MAP_LESSON_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["titulo", "objetivo", "microssequencias"]),
  properties: Object.freeze({
    titulo: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
    objetivo: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 }),
    microssequencias: Object.freeze({
      type: "array", minItems: 1, maxItems: 64,
      items: CURRICULAR_MAP_MICROSEQUENCE_SCHEMA
    })
  })
});

const CURRICULAR_MAP_MODULE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["titulo", "objetivo", "licoes"]),
  properties: Object.freeze({
    titulo: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
    objetivo: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 }),
    licoes: Object.freeze({
      type: "array", minItems: 1, maxItems: 64,
      items: CURRICULAR_MAP_LESSON_SCHEMA
    })
  })
});

const ifThen = (when, then) => Object.freeze({ if: Object.freeze(when), then: Object.freeze(then) });

// "Ao menos um destes campos": nega a ausência conjunta, preservando o objeto
// raiz legível e sem união de asserções no próprio objeto.
const atLeastOneRequired = fields => Object.freeze({
  not: Object.freeze({ allOf: Object.freeze(fields.map(field =>
    Object.freeze({ not: Object.freeze({ required: Object.freeze([field]) }) }))) })
});

const SOURCE_SELECTOR_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["tipo"]),
  properties: Object.freeze({
    tipo: Object.freeze({
      type: "string",
      enum: Object.freeze(["paginas", "tempo", "fragmento", "trecho"])
    }),
    paginaInicial: Object.freeze({ type: "integer", minimum: 1 }),
    paginaFinal: Object.freeze({ type: "integer", minimum: 1 }),
    inicioEmMilissegundos: Object.freeze({ type: "integer", minimum: 0 }),
    fimEmMilissegundos: Object.freeze({ type: "integer", minimum: 1 }),
    fragmento: Object.freeze({ type: "string", minLength: 1, maxLength: 2048 }),
    trechoExato: Object.freeze({ type: "string", minLength: 1, maxLength: 4000 }),
    prefixo: Object.freeze({ type: ["string", "null"], maxLength: 500 }),
    sufixo: Object.freeze({ type: ["string", "null"], maxLength: 500 })
  }),
  // Variantes por implicação: o raiz conserva as propriedades e o tipo exigido,
  // sem duplicar o objeto em ramos de união.
  allOf: Object.freeze([
    ifThen({ properties: { tipo: { const: "paginas" } } }, { required: ["paginaInicial", "paginaFinal"] }),
    ifThen({ properties: { tipo: { const: "tempo" } } }, { required: ["inicioEmMilissegundos", "fimEmMilissegundos"] }),
    ifThen({ properties: { tipo: { const: "fragmento" } } }, { required: ["fragmento"] }),
    ifThen({ properties: { tipo: { const: "trecho" } } }, { required: ["trechoExato"] })
  ])
});

const SOURCE_ROLES_SCHEMA = Object.freeze({
  type: "array", maxItems: COURSE_SOURCE_ROLES.length, uniqueItems: true,
  items: Object.freeze({ type: "string", enum: Object.freeze(Object.keys(HUMAN_SOURCE_ROLES)) })
});
const READ_CONTINUATION_SCHEMA = Object.freeze({ type: 'string', maxLength: 4096,
  description: 'Repita os mesmos argumentos.' });
const SOURCE_NAMES_SCHEMA = Object.freeze({
  type: "array", maxItems: 32,
  items: Object.freeze({ oneOf: Object.freeze([
    Object.freeze({ type: "object", additionalProperties: false, required: Object.freeze(["literal"]),
      properties: Object.freeze({ literal: Object.freeze({ type: "string", minLength: 1, maxLength: 500 }) }) }),
    Object.freeze({ type: "object", additionalProperties: false, required: Object.freeze(["sobrenome"]),
      properties: Object.freeze({ sobrenome: Object.freeze({ type: "string", minLength: 1, maxLength: 240 }),
        nomes: Object.freeze({ type: ["string", "null"], maxLength: 240 }) }) })
  ]) })
});
const HUMAN_BIBLIOGRAPHIC_FIELDS = Object.freeze({
  tituloDoVeiculo: "containerTitle", editora: "publisher", localDaEditora: "publisherPlace",
  volume: "volume", fasciculo: "issue", paginas: "pages", localizacaoEletronica: "articleNumber",
  doi: "doi", isbn: "isbn", issn: "issn", dataDeAcesso: "accessedDate", genero: "genre", numero: "number"
});
const SOURCE_BIBLIOGRAPHIC_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false,
  properties: Object.freeze({
    editores: SOURCE_NAMES_SCHEMA,
    ...Object.fromEntries(Object.entries(HUMAN_BIBLIOGRAPHIC_FIELDS).map(([name, field]) => [name, Object.freeze({
      type: ["string", "null"], maxLength: ["containerTitle", "publisher"].includes(field) ? 500 : field === "accessedDate" ? 10 : 240
    })]))
  })
});
// Sem nome de folha: o autor declara o recurso e o trecho literal, e o servidor
// resolve a folha exata no registro de folhas do componente. Quando o trecho
// repetir, alvo escolhe a parte pela posição ou pelo rótulo público.
const SOURCE_OCCURRENCES_SCHEMA = Object.freeze({
  type: "array", maxItems: 16,
  items: Object.freeze({ type: "object", additionalProperties: false,
    required: Object.freeze(["lugar", "recurso", "trecho"]), properties: Object.freeze({
      lugar: Object.freeze({ type: "string", enum: Object.freeze(["conteudo", "resposta", "feedback"]) }),
      recurso: Object.freeze({ type: "integer", minimum: 1, maximum: 64 }),
      trecho: Object.freeze({ type: "string", minLength: 1, maxLength: 4000 }),
      prefixo: Object.freeze({ type: ["string", "null"], maxLength: 500 }),
      sufixo: Object.freeze({ type: ["string", "null"], maxLength: 500 }),
      alvo: HUMAN_REFERENCE_SCHEMA
    }) })
});
const SOURCE_LINK_PROPERTIES = Object.freeze({
  relacao: Object.freeze({ type: "string", enum: COURSE_SOURCE_RELATIONS }),
  papeis: Object.freeze({ ...SOURCE_ROLES_SCHEMA, minItems: 1 }),
  ancoras: Object.freeze({ type: "array", maxItems: 8, uniqueItems: true, items: HUMAN_REFERENCE_SCHEMA,
    description: "Âncora vigente por posição, localizador ou trecho." }),
  ocorrencias: Object.freeze({ ...SOURCE_OCCURRENCES_SCHEMA,
    description: "Trecho literal; o servidor localiza o campo e alvo distingue repetições." })
});
const SOURCE_LINKS_SCHEMA = Object.freeze({
  type: "array", maxItems: 32,
  items: Object.freeze({ type: "object", additionalProperties: false,
    required: Object.freeze(["fonte", "relacao", "papeis"]),
    properties: Object.freeze({ fonte: HUMAN_REFERENCE_SCHEMA, ...SOURCE_LINK_PROPERTIES }) })
});
// Variante exclusiva das correções (unidade e Explicação): aceita o seletor
// posicional `vinculo`, obtido da leitura dos vínculos atuais, para consolidar ou
// substituir sem ambiguidade. Materialização e criação continuam no schema comum.
const CORRECTION_SOURCE_LINKS_SCHEMA = Object.freeze({
  ...SOURCE_LINKS_SCHEMA,
  items: Object.freeze({ ...SOURCE_LINKS_SCHEMA.items,
    properties: Object.freeze({ ...SOURCE_LINKS_SCHEMA.items.properties,
      vinculo: Object.freeze({ type: "integer", minimum: 1, maximum: 32,
        description: "Posição atual (1-based) do vínculo no alvo, obtida ao ler os vínculos; seleciona qual vínculo preservar." }) }) })
});
const SOURCE_METADATA_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: Object.freeze({
    tipo: Object.freeze({ type: "string", enum: COURSE_SOURCE_KINDS }),
    papeisSugeridos: Object.freeze({ ...SOURCE_ROLES_SCHEMA, description: "Sugestões; os papéis de cada vínculo são explícitos." }),
    titulo: Object.freeze({ type: ["string", "null"], minLength: 1, maxLength: 300 }),
    autores: SOURCE_NAMES_SCHEMA,
    bibliografia: SOURCE_BIBLIOGRAPHIC_SCHEMA,
    modoCitacao: Object.freeze({ type: "string", enum: Object.freeze(["manual", "gerada"]) }),
    dataDePublicacao: Object.freeze({ type: ["string", "null"], maxLength: 10 }),
    identificador: Object.freeze({ type: ["string", "null"], maxLength: 240 }),
    idioma: Object.freeze({ type: ["string", "null"], maxLength: 48 }),
    citacao: Object.freeze({ type: ["string", "null"], maxLength: 2048 }),
    url: Object.freeze({ type: ["string", "null"], maxLength: 2048 }),
    edicaoOuVersao: Object.freeze({ type: ["string", "null"], maxLength: 120 }),
    disponibilidade: Object.freeze({
      type: "string", enum: Object.freeze(["aberta", "restrita", "privada", "desconhecida"])
    }),
    verificacao: Object.freeze({
      type: "string",
      enum: Object.freeze([
        "nao_verificada", "confirmada_explicitamente_pela_autoria"
      ])
    }),
    visibilidadeNoEstudo: Object.freeze({
      type: "string", enum: Object.freeze(["oculta", "citacao", "citacao_e_link"])
    })
  })
});

const COMPONENT_INSTANCE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["package", "data"]),
  properties: Object.freeze({
    id: Object.freeze({ type: "string", minLength: 1, description: "Gerado se omitido; informe ao referenciar." }),
    package: Object.freeze({ type: "string", minLength: 1, description: "Nome curto ou completo." }),
    version: Object.freeze({ type: "string", minLength: 1, description: "Versão corrente se omitida." }),
    data: Object.freeze({ type: "object" })
  })
});

const STUDY_UNIT_CONTENT_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["title", "content"]),
  properties: Object.freeze({
    title: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
    role: Object.freeze({ type: "string", enum: Object.freeze(["theory", "practice"]) }),
    content: Object.freeze({ type: "array", maxItems: 64, items: COMPONENT_INSTANCE_SCHEMA }),
    response: Object.freeze({ anyOf: Object.freeze([
      Object.freeze({ type: "null" }), COMPONENT_INSTANCE_SCHEMA
    ]) }),
    feedback: Object.freeze({ type: "array", maxItems: 64, items: COMPONENT_INSTANCE_SCHEMA }),
    topics: Object.freeze({
      type: "array", maxItems: 64, uniqueItems: true,
      items: Object.freeze({ type: "string", minLength: 1, maxLength: 300 })
    })
  }),
  allOf: Object.freeze([Object.freeze({
    if: Object.freeze({
      required: Object.freeze(["role"]),
      properties: Object.freeze({ role: Object.freeze({ const: "theory" }) })
    }),
    then: Object.freeze({
      properties: Object.freeze({
        content: Object.freeze({ minItems: 1 }),
        response: Object.freeze({ type: "null" })
      })
    })
  }), Object.freeze({
    if: { required: ["role"], properties: { role: { const: "practice" } } },
    then: { required: ["response"], properties: { response: { type: "object" } } }
  })]),
  description: "Conteúdo sem controles internos."
});

const EXPLANATION_RECONCILIATION_SCHEMA = Object.freeze({ type: "array", minItems: 1, maxItems: 512,
  description: "Sem trecho, a função abrange todo o recurso. O servidor deriva as folhas.",
  items: { type: "object", additionalProperties: false,
    required: ["recurso", "papel", "motivo", "ideias", "requisitos"],
    properties: { recurso: { type: "integer", minimum: 1, maximum: 64 },
      trecho: { type: "string", minLength: 1, maxLength: 4000,
        description: "Trecho literal e distintivo; omita para o recurso inteiro." },
      ocorrencia: { type: "integer", minimum: 1, maximum: 512,
        description: "Escolha entre os candidatos devolvidos." },
      prefixo: { type: "string", maxLength: 500, description: "Contexto literal anterior; distingue repetições." },
      sufixo: { type: "string", maxLength: 500, description: "Contexto literal posterior; distingue repetições." },
      alvo: { type: ["integer", "string"], minimum: 1, maxLength: 300,
        description: "Parte por posição ou rótulo." },
      papel: { type: "string", enum: ["introduced", "established", "revisited", "preview", "example", "support", "deferred"] },
      motivo: { type: "string", minLength: 1, maxLength: 4000 },
      ideias: { type: "array", maxItems: 64, items: HUMAN_REFERENCE_SCHEMA },
      requisitos: { type: "array", maxItems: 64, items: HUMAN_REFERENCE_SCHEMA }, destino: HUMAN_REFERENCE_SCHEMA } } });

const EXPLANATIONS_SCHEMA = Object.freeze({ type: "array", minItems: 1, maxItems: 64,
  description: "Explicação compartilhada pelas unidades da microssequência. Produzir não aprova.",
  items: { type: "object", additionalProperties: false, required: ["microssequencia", "conteudo", "fontes"],
    properties: { microssequencia: HUMAN_REFERENCE_SCHEMA,
      conteudo: { type: "object", additionalProperties: false, required: ["title", "content"],
        properties: { title: { type: "string", minLength: 1, maxLength: 300 },
          content: { type: "array", minItems: 1, maxItems: 64, items: COMPONENT_INSTANCE_SCHEMA } } },
      fontes: SOURCE_LINKS_SCHEMA, reconciliacao: EXPLANATION_RECONCILIATION_SCHEMA } } });

// Variante exclusiva de `aplicar_correcoes`: a Explicação corrigida também aceita o
// seletor posicional `vinculo`; produção, materialização e leitura seguem no schema comum.
const CORRECTION_EXPLANATIONS_SCHEMA = Object.freeze({ ...EXPLANATIONS_SCHEMA,
  items: Object.freeze({ ...EXPLANATIONS_SCHEMA.items,
    properties: Object.freeze({ ...EXPLANATIONS_SCHEMA.items.properties,
      fontes: CORRECTION_SOURCE_LINKS_SCHEMA }) }) });

// Formas de explicação de uma unidade materializada. Um cliente MCP recusou
// `explicacoes[0].ideia` como propriedade adicional no payload canônico. Cada alternativa
// passou a ser um objeto completo — `ideia`, `formas` e `formasNaoAplicaveis` declarados —
// e a escolha virou uma união de objetos completos. Nada foi afrouxado: nenhuma lista
// preenchida, forma repetida e campo estranho seguem inválidos, e as duas listas podem
// coexistir.
const EXPLANATION_FORMS_SCHEMA = Object.freeze({
  type: "array", maxItems: EXPLANATION_FORMS.length, uniqueItems: true,
  items: Object.freeze({ type: "string", enum: EXPLANATION_FORMS })
});
const EXPLANATION_UNAVAILABLE_FORMS_SCHEMA = Object.freeze({
  type: "array", maxItems: EXPLANATION_FORMS.length,
  items: Object.freeze({
    type: "object", additionalProperties: false,
    required: Object.freeze(["forma", "motivo"]),
    properties: Object.freeze({
      forma: Object.freeze({ type: "string", enum: EXPLANATION_FORMS }),
      motivo: Object.freeze({ type: "string", minLength: 1, maxLength: 240 })
    })
  })
});
const EXPLANATION_FORMS_APPLIED_SCHEMA = Object.freeze({ ...EXPLANATION_FORMS_SCHEMA, minItems: 1 });
// Sem justificativas, exige forma aplicada; com justificativas, permite as duas listas.
const EXPLANATION_NO_UNAVAILABLE_FORMS_SCHEMA = Object.freeze({
  ...EXPLANATION_UNAVAILABLE_FORMS_SCHEMA, maxItems: 0
});
const EXPLANATION_UNAVAILABLE_FORMS_REQUIRED_SCHEMA = Object.freeze({
  ...EXPLANATION_UNAVAILABLE_FORMS_SCHEMA, minItems: 1
});
// Cada alternativa declara as três propriedades, então nenhuma delas deixa `ideia` fora
// do próprio objeto.
const EXPLANATION_MATERIALIZATION_BRANCHES = Object.freeze([
  Object.freeze({
    type: "object", additionalProperties: false,
    required: Object.freeze(["ideia", "formas"]),
    properties: Object.freeze({
      ideia: HUMAN_REFERENCE_SCHEMA,
      formas: EXPLANATION_FORMS_APPLIED_SCHEMA,
      formasNaoAplicaveis: EXPLANATION_NO_UNAVAILABLE_FORMS_SCHEMA
    })
  }),
  Object.freeze({
    type: "object", additionalProperties: false,
    required: Object.freeze(["ideia", "formas", "formasNaoAplicaveis"]),
    properties: Object.freeze({
      ideia: HUMAN_REFERENCE_SCHEMA,
      formas: EXPLANATION_FORMS_SCHEMA,
      formasNaoAplicaveis: EXPLANATION_UNAVAILABLE_FORMS_REQUIRED_SCHEMA
    })
  })
]);

// Recuperação somente-leitura da materialização: consome a referência integral
// devolvida por course_write_uncertain sem payload, sem preparo e sem reaplicar.
// O modo é fechado e exclusivo com os argumentos de produção.
const MATERIALIZATION_PRODUCTION_FIELDS = Object.freeze([
  "curso", "microssequencia", "explicacoes", "concluir", "processo", "autonomo", "unidades", "revisaoDoCurso", "preparationReference"
]);
// Duas leituras fechadas da mesma tentativa: a referência exata devolvida pelo
// erro e, quando ela se perdeu, o curso e a microssequência do recorte. Nenhuma
// escreve, reaplica ou elege a tentativa mais recente.
const MATERIALIZATION_RECOVERY_SCHEMA = Object.freeze({
  oneOf: Object.freeze([
    Object.freeze({
      type: "object",
      additionalProperties: false,
      required: Object.freeze(["courseId", "requestId", "operation"]),
      description: "Objeto recovery devolvido por course_write_uncertain. Consulte a mesma tentativa; não reenvie o payload original.",
      properties: Object.freeze({
        courseId: Object.freeze({ type: "string", format: "uuid" }),
        requestId: Object.freeze({ type: "string", minLength: 8, maxLength: 128,
          pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$" }),
        operation: Object.freeze({ type: "string", const: "course_write" })
      })
    }),
    Object.freeze({
      type: "object",
      additionalProperties: false,
      required: Object.freeze(["curso"]),
      description: "Busque tentativas por curso e, se conhecida, microssequência. Sem regravar.",
      properties: Object.freeze({ curso: COURSE_SCHEMA, microssequencia: HUMAN_REFERENCE_SCHEMA,
        continuacao: READ_CONTINUATION_SCHEMA })
    })
  ])
});

const DESIGN_RECOVERY_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze(["courseId", "requestId", "operation"]),
  properties: Object.freeze({
    courseId: Object.freeze({ type: "string" }),
    requestId: Object.freeze({ type: "string", minLength: 8, maxLength: 128,
      pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$" }),
    operation: Object.freeze({ type: "string",
      pattern: "^apply_course_design_command(_batch)?_v3$" })
  })
});

const MATERIALIZATION_UNIT_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: Object.freeze([
    "conteudo", "aplicacaoPedagogica"
  ]),
  properties: Object.freeze({
    microssequencia: HUMAN_REFERENCE_SCHEMA,
    unidade: { ...HUMAN_REFERENCE_SCHEMA, description: "Para mover ou substituir, identifique a unidade. Omita ao criar." },
    posicao: Object.freeze({ type: "integer", minimum: 1, maximum: 1000000 }),
    conteudo: STUDY_UNIT_CONTENT_SCHEMA,
    configuracao: MATERIALIZATION_CONFIGURATION_SCHEMA,
    aplicacaoPedagogica: Object.freeze({
      type: "object",
      additionalProperties: false,
      required: Object.freeze([]),
      properties: Object.freeze({
        ideiasIntroduzidas: Object.freeze({
          type: "array", maxItems: 64,
          items: Object.freeze({
            oneOf: Object.freeze([
              HUMAN_REFERENCE_SCHEMA,
              Object.freeze({
                type: "object",
                additionalProperties: false,
                required: Object.freeze(["nome", "descricao"]),
                properties: Object.freeze({
                  nome: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 }),
                  descricao: Object.freeze({ type: "string", minLength: 1, maxLength: 4000 })
                })
              })
            ])
          })
        }),
        ideiasUtilizadas: Object.freeze({
          type: "array", maxItems: 64, uniqueItems: true,
          items: HUMAN_REFERENCE_SCHEMA,
          description: "Ideias estabelecidas mobilizadas sem reexplicação.",
        }),
        explicacoes: Object.freeze({
          type: "array", maxItems: 256,
          items: Object.freeze({ anyOf: EXPLANATION_MATERIALIZATION_BRANCHES })
        }),
        praticas: Object.freeze({
          type: "array", maxItems: 256,
          items: Object.freeze({
            type: "object", additionalProperties: false,
            required: Object.freeze(["requisito"]),
            properties: Object.freeze({
              requisito: Object.freeze({
                ...HUMAN_REFERENCE_SCHEMA,
                description: "Requisito persistido e vinculado antes do preparo.",
              }),
              oportunidade: Object.freeze({ type: "string", minLength: 1, maxLength: 240 }),
              dimensoesVariadas: Object.freeze({
                type: "array", maxItems: PRACTICE_VARIATION_DIMENSIONS.length,
                uniqueItems: true,
                items: Object.freeze({ type: "string", enum: PRACTICE_VARIATION_DIMENSIONS })
              })
            })
          })
        }),
        cobertura: Object.freeze({
          type: "array", maxItems: 64, uniqueItems: true,
          items: HUMAN_REFERENCE_SCHEMA,
          description: "Itens obrigatórios desenvolvidos nesta unidade.",
        })
      })
    }),
    fontes: SOURCE_LINKS_SCHEMA
  })
});

const MATERIALIZATION_INPUT_SCHEMA = Object.freeze({
  type: "array",
  maxItems: 64,
  items: MATERIALIZATION_UNIT_SCHEMA,
  description: "Só unidades novas ou alteradas em ordem final. Com concluir:true, [] usa o acumulado da parte sem regravar."
});

// O `outputSchema` MCP exige raiz `type: "object"` (spec 2025-11-25). A raiz
// reúne as propriedades comuns e o `oneOf` fica só com o discriminador exigido:
// sucesso (`result`/`deepLink`/`nextDecision`) ou falha tipada (`error` com
// code/message/retryable, mais `nextDecision`). Sem a união, o structuredContent
// de erro não conformava ao schema anunciado.
export const HUMAN_TASK_RESULT_SCHEMA = Object.freeze({
  type: "object",
  required: Object.freeze(["result", "deepLink", "nextDecision"]),
  properties: Object.freeze({
    result: Object.freeze({ type: "string" }),
    deepLink: Object.freeze({ type: ["string", "null"] }),
    links: { type: "array", items: { type: "object", required: ["relation", "target", "label", "url"],
      properties: { relation: { type: "string", enum: ["content", "observations", "sources", "planning", "parameters"] },
        target: { type: ["object", "null"] }, label: { type: "string" }, url: { type: "string" }, revision: { type: "integer" } } } },
    nextDecision: Object.freeze({ type: ["string", "null"] })
  })
});

const HUMAN_TASK_ERROR_SCHEMA = Object.freeze({
  type: "object",
  required: Object.freeze(["error", "nextDecision"]),
  properties: Object.freeze({
    error: Object.freeze({
      type: "object",
      required: Object.freeze(["code", "message", "retryable"]),
      properties: Object.freeze({
        code: Object.freeze({ type: "string" }),
        message: Object.freeze({ type: "string" }),
        retryable: Object.freeze({ type: "boolean" })
      })
    }),
    nextDecision: Object.freeze({ type: ["string", "null"] })
  })
});
const HUMAN_TASK_OUTPUT_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ ...HUMAN_TASK_RESULT_SCHEMA.properties, ...HUMAN_TASK_ERROR_SCHEMA.properties }),
  oneOf: Object.freeze([
    Object.freeze({ required: HUMAN_TASK_RESULT_SCHEMA.required }),
    Object.freeze({ required: HUMAN_TASK_ERROR_SCHEMA.required })
  ])
});

function inputSchema(properties, required = []) {
  return Object.freeze({
    type: "object",
    additionalProperties: false,
    properties: Object.freeze(properties),
    ...(required.length ? { required: Object.freeze(required) } : {})
  });
}

const TOP_LEVEL_ARGUMENT_DESCRIPTIONS = Object.freeze({
  titulo: "Novo título.",
  objetivo: "Objetivo do curso.",
  curso: "Nome do curso.",
  publico: "Público do curso.",
  preRequisitos: "Pré-requisitos do curso.",
  itensDeEscopo: "Escopo obrigatório.",
  modulos: "Mapa curricular completo.",
  parte: "Parte: posição ou título.",
  progressao: "Progressão do lote.",
  microssequencias: "Microssequências do lote.",
  microssequencia: "Posição ou título.",
  unidade: "Posição ou título.",
  unidades: "Unidades: posições ou títulos.",
  fonte: "Fonte: posição ou título.",
  busca: "Termos da busca.",
  funcao: "Função necessária.",
  componente: "Componente a inspecionar.",
  somenteAbertas: "Filtrar só abertas.",
  intencao: "Intenção confirmada.",
  parametros: "Parâmetros.",
  automaticos: "Delegações.",
  direcaoEditorial: "Direção.",
  condicao: "Condição.",
  texto: "Texto da observação.",
  categoria: "Categoria da observação.",
  correcoes: "Conteúdos corrigidos.",
  metadados: "Dados da fonte.",
  papel: "Papel didático.",
  papeisSugeridos: "Sugestões para futuros vínculos; não atribuem um uso.",
  estilo: "Estilo das referências do curso.",
  ancoras: "Trechos da fonte.",
  vinculos: "Vínculos com unidades.",
  retirar: "Retirada solicitada.",
  pdf: "PDF temporário.",
  aplicacaoPedagogica: "Aplicação pedagógica."
});

function describeTopLevelArguments(schema) {
  const projected = structuredClone(schema);
  projected.properties = Object.fromEntries(Object.entries(projected.properties || {})
    .map(([name, definition]) => [name, {
      ...definition,
      description: definition.description || TOP_LEVEL_ARGUMENT_DESCRIPTIONS[name] ||
        `${name.replace(/([a-z])([A-Z])/gu, "$1 $2")}.`
    }]));
  return projected;
}

function annotations(readOnly, destructive = false) {
  return Object.freeze({
    readOnlyHint: readOnly,
    destructiveHint: destructive,
    openWorldHint: false
  });
}

function task(name, title, description, schema, {
  readOnly,
  destructive = false,
  file = null
} = {}) {
  return Object.freeze({
    name,
    title,
    description,
    inputSchema: Object.freeze(describeTopLevelArguments(schema)),
    outputSchema: HUMAN_TASK_OUTPUT_SCHEMA,
    annotations: annotations(readOnly, destructive),
    ...(file ? { _meta: Object.freeze({ "openai/fileParams": Object.freeze([file]) }) } : {})
  });
}

export const COURSE_HUMAN_TASKS = Object.freeze([
  ...COURSE_HUMAN_ACCESS_TASK_DEFINITIONS.map(({ name, title, description, inputSchema: schema, options }) => task(name, title, description, schema, options)),
  ...COURSE_HUMAN_DESIGN_TASK_DEFINITIONS.map(({ name, title, description, inputSchema: schema, options }) => task(name, title, description, schema, options)),
  ...COURSE_HUMAN_STRUCTURE_TASK_DEFINITIONS.map(({ name, title, description, inputSchema: schema, options }) => task(name, title, description, schema, options)),
  task("consultar_preferencias_autoria", "Consultar preferências de autoria", "Lê foco, cadência, revisão e diálogo da conta; com curso, explicita também suas condições.",
    inputSchema({ curso: COURSE_SCHEMA }), { readOnly: true }),
  task("salvar_preferencias_autoria", "Salvar preferências pessoais de autoria", "Altera os padrões da conta para novos fluxos. Campos omitidos conservam seu valor.",
    inputSchema({ foco: { type: "string", enum: AUTHORING_PROCESS_FOCUS },
      cadencia: { type: "string", enum: AUTHORING_PROCESS_CADENCE },
      pontosDeRevisao: { type: "array", maxItems: AUTHORING_PROCESS_REVIEW_POINTS.length, uniqueItems: true,
        items: { type: "string", enum: AUTHORING_PROCESS_REVIEW_POINTS } },
      parametros: parametersSchema({ definitions: AUTHORING_PROCESS_PARAMETER_DEFINITIONS }), automaticos: { type: "array", uniqueItems: true,
        maxItems: AUTHORING_PROCESS_PARAMETER_DEFINITIONS.length,
        items: { type: "string", enum: AUTHORING_PROCESS_PARAMETER_DEFINITIONS.map(item => item.humanField) } }
    }), { readOnly: false }),
  task("copiar_curso", "Copiar um curso", "Prepara cópia privada autorizada; confirme e retome com o mesmo valor devolvido.",
    inputSchema({ curso: COURSE_SCHEMA, titulo: COURSE_SCHEMA,
      confirmacao: { type: "string", maxLength: 4096, description: "Valor opaco da preparação; não editar." } }, ["curso", "titulo"]), { readOnly: false }),
  task("comparar_cursos", "Comparar cursos ou recortes", "Compara inventário, configuração e medidas; não certifica equivalência pedagógica.",
    inputSchema({ esquerda: humanCourseSelectionSchema(), direita: humanCourseSelectionSchema(), continuacao: READ_CONTINUATION_SCHEMA },
      ["esquerda", "direita"]), { readOnly: true }),
  task("exportar_autoria", "Exportar artefato e leitura autoral", "Exporta conteúdo literal e análise; leia todos os trechos.",
    inputSchema({ recorte: humanCourseSelectionSchema(), continuacao: READ_CONTINUATION_SCHEMA }, ["recorte"]), { readOnly: true }),
  task("consultar_perfis", "Consultar perfis de autoria", "Lista preferências desta conta.",
    inputSchema({}), { readOnly: true }),
  task("salvar_perfil", "Salvar um perfil de autoria", "Salva um perfil; não muda cursos existentes.",
    inputSchema({ nome: { type: "string", minLength: 1, maxLength: 120 },
      perfil: { type: "string", minLength: 1, maxLength: 120 }, parametros: parametersSchema(),
      automaticos: { type: "array", maxItems: PARAMETER_FIELDS.length, uniqueItems: true,
        items: { type: "string", enum: PARAMETER_FIELDS } }
    }, ["nome"]), { readOnly: false }),
  task("excluir_perfil", "Excluir um perfil de autoria", "Exclui perfil; preserva preferências já copiadas aos cursos.",
    inputSchema({ perfil: { type: "string", minLength: 1, maxLength: 120 } }, ["perfil"]),
    { readOnly: false, destructive: true }),
  task("prever_aplicacao_perfil", "Examinar a aplicação de um perfil", "Mostra alcance e exceções antes da cópia.",
    inputSchema({ curso: COURSE_SCHEMA, perfil: { type: "string", minLength: 1, maxLength: 120 } },
      ["curso", "perfil"]), { readOnly: true }),
  task("aplicar_perfil", "Aplicar um perfil ao curso", "Aplica a prévia; mantém exceções salvo escolha explícita e preserva conteúdo.",
    inputSchema({ curso: COURSE_SCHEMA, perfil: { type: "string", minLength: 1, maxLength: 120 },
      previa: { type: "string", pattern: "^[a-f0-9]{64}$", description: "Confirmação devolvida pela prévia examinada." },
      excecoesRemover: { type: "array", maxItems: 128, uniqueItems: true,
        items: { type: "integer", minimum: 1, maximum: 128 } }
    }, ["curso", "perfil", "previa"]), { readOnly: false }),
  task(
    "retomar_curso",
    "Retomar um curso",
    "Lista cursos ou retoma o título informado.",
    inputSchema({
      titulo: Object.freeze({ type: "string", minLength: 1, maxLength: 300, description: 'Nome do curso.' }),
      parte: HUMAN_REFERENCE_SCHEMA,
      microssequencia: HUMAN_REFERENCE_SCHEMA,
      processo: AUTHORING_PROCESS_REFERENCE_SCHEMA,
      autonomo: AUTONOMOUS_PRODUCTION_SCHEMA,
      continuacao: READ_CONTINUATION_SCHEMA
    }),
    { readOnly: true }
  ),
  task(
    "consultar_planejamento",
    "Consultar o planejamento",
    "Lê o mapa completo por continuação, ou somente o foco. resumo recupera a situação e a referência vigente sem o mapa; inspecione o conteúdo antes de aprovar.",
    inputSchema({ curso: COURSE_SCHEMA, parte: HUMAN_REFERENCE_SCHEMA, microssequencia: HUMAN_REFERENCE_SCHEMA,
      resumo: { type: "boolean", description: "Devolve somente confirmação, situação e referência vigente do mapa." },
      continuacao: READ_CONTINUATION_SCHEMA }, ["curso"]),
    { readOnly: true }
  ),
  task(
    "preparar_materializacao",
    "Preparar a materialização",
    "Conferência opcional, sem gravar. ready é estrutural. Após uma página, use curso e continuacao; a forma completa continua aceita.",
    {
      ...inputSchema({ curso: COURSE_SCHEMA, microssequencia: HUMAN_REFERENCE_SCHEMA, processo: AUTHORING_PROCESS_REFERENCE_SCHEMA,
        autonomo: AUTONOMOUS_PRODUCTION_SCHEMA,
        unidades: MATERIALIZATION_INPUT_SCHEMA,
        concluir: { type: "boolean", description: "true valida o acumulado e conclui a parte." },
        explicacoes: EXPLANATIONS_SCHEMA,
        continuacao: { type: "string", maxLength: 4096,
          description: "Token opaco; após a primeira página use somente curso e continuacao." }
      }, ["curso"]),
      anyOf: Object.freeze([
        Object.freeze({ required: Object.freeze(["unidades"]) }),
        Object.freeze({ required: Object.freeze(["continuacao"]), maxProperties: 2 })
      ])
    },
    { readOnly: true }
  ),
  task(
    "consultar_configuracao",
    "Consultar a configuração autoral",
    "Compara solicitado e aplicado. Nulo indica pendência. Vazio é escolha resolvida.",
    inputSchema({
      curso: COURSE_SCHEMA,
      modulo: HUMAN_REFERENCE_SCHEMA,
      licao: HUMAN_REFERENCE_SCHEMA,
      microssequencia: HUMAN_REFERENCE_SCHEMA,
      unidade: HUMAN_REFERENCE_SCHEMA
    }, ["curso"]),
    { readOnly: true }
  ),
  task(
    "consultar_observacoes",
    "Consultar observações",
    "Lê observações.",
    inputSchema({
      curso: COURSE_SCHEMA,
      parte: HUMAN_REFERENCE_SCHEMA,
      microssequencia: HUMAN_REFERENCE_SCHEMA,
      unidades: HUMAN_REFERENCE_LIST_SCHEMA,
      somenteAbertas: Object.freeze({ type: "boolean", default: true })
    }, ["curso"]),
    { readOnly: true }
  ),
  task(
    "preparar_revisao",
    "Preparar uma revisão coerente",
    "Use percurso:true. Registre cada leitura antes de confrontar com auditoria:true. resumo:true é só triagem.",
    inputSchema({
      curso: COURSE_SCHEMA,
      comparacao: OBSERVATION_COMPARISON_SCHEMA,
      parte: HUMAN_REFERENCE_SCHEMA,
      modulo: POSITION_REFERENCE_SCHEMA,
      licao: POSITION_REFERENCE_SCHEMA,
      microssequencia: HUMAN_REFERENCE_SCHEMA,
      unidades: HUMAN_REFERENCE_LIST_SCHEMA,
      percurso: { type: "boolean", enum: [true] },
      auditoria: Object.freeze({ type: "boolean", default: false,
        description: "Use true para leitura integral e parecer formal." }),
      resumo: Object.freeze({ type: "boolean",
        description: "Triagem não formal; para parecer, use auditoria:true." }),
      continuacao: READ_CONTINUATION_SCHEMA
    }, ["curso"]),
    { readOnly: true }
  ),
  task(
    "consultar_fontes",
    "Consultar fontes e âncoras",
    "Lê fontes e âncoras em páginas.",
    inputSchema({
      curso: COURSE_SCHEMA,
      fonte: HUMAN_REFERENCE_SCHEMA,
      busca: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
      unidade: HUMAN_REFERENCE_SCHEMA,
      explicacao: HUMAN_REFERENCE_SCHEMA,
      continuacao: READ_CONTINUATION_SCHEMA
    }, ["curso"]),
    { readOnly: true }
  ),
  task(
    "consultar_componentes",
    "Consultar componentes didáticos",
    "Inspeciona o componente antes do uso.",
    Object.freeze({
      ...inputSchema({
        busca: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
        funcao: Object.freeze({ type: "string", minLength: 1, maxLength: 500 }),
        estrutura: Object.freeze({
          type: "string", minLength: 1, maxLength: 120,
          description: "Estrutura: texto, tabela ou processo."
        }),
        operacao: Object.freeze({
          type: "string", minLength: 1, maxLength: 120,
          description: "Operação: comparar, recordar ou ordenar."
        }),
        componente: Object.freeze({
          type: "string", minLength: 1, maxLength: 240,
          description: "Componente a inspecionar."
        }),
        papel: Object.freeze({
          type: "string", enum: Object.freeze(["teoria", "pratica"]),
          description: "Papel didático."
        }),
        lugar: Object.freeze({
          type: "string", enum: Object.freeze(["conteudo", "resposta", "feedback"]),
          description: "Lugar na unidade de estudo."
        }),
        continuacao: READ_CONTINUATION_SCHEMA
      })
    }),
    { readOnly: true }
  ),
  task(
    "criar_curso",
    "Criar um curso",
    "Cria curso autorizado. Não copia.",
    inputSchema({
      titulo: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
      objetivo: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 })
    }, ["titulo", "objetivo"]),
    { readOnly: false }
  ),
  task(
    "aprovar_mapa_curricular",
    "Aprovar o mapa inspecionado",
    "Registra a aprovação explícita da pessoa sobre a base que ela inspecionou; continuar não aprova.",
    inputSchema({ referencia: Object.freeze({ type: "string", minLength: 1, maxLength: 2048 }) }, ["referencia"]),
    { readOnly: false }
  ),
  task(
    "salvar_mapa_curricular",
    "Salvar o mapa curricular",
    "Salva rascunho. Sem módulos, envie contexto, escopo e modulos: []; continue em salvar_ramo_curricular. Árvore preenchida substitui todo o mapa. Aprovação usa referência persistida.",
    inputSchema({
      curso: COURSE_SCHEMA,
      publico: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 }),
      preRequisitos: Object.freeze({
        type: "array", maxItems: 64, uniqueItems: true,
        items: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 })
      }),
      itensDeEscopo: Object.freeze({
        type: "array", minItems: 1, maxItems: 256, uniqueItems: true,
        items: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 })
      }),
      modulos: Object.freeze({
        type: "array", minItems: 0, maxItems: 64,
        description: "Árvore inteira ou [] para iniciar antes do primeiro módulo. Amplie com salvar_ramo_curricular.",
        items: CURRICULAR_MAP_MODULE_SCHEMA
      })
    }, ["curso", "publico", "preRequisitos", "itensDeEscopo", "modulos"]),
    { readOnly: false }
  ),
  task(
    "salvar_parte",
    "Salvar uma parte do planejamento",
    "No mandato, divida, reúna ou reordene lotes sem mudar o currículo. Sem revisão curricular, o mandato pode materializar mapa em rascunho sem registrar aprovação humana.",
    inputSchema({
      curso: COURSE_SCHEMA,
      parte: HUMAN_REFERENCE_SCHEMA,
      posicao: Object.freeze({ type: "integer", minimum: 1, maximum: 64 }),
      titulo: Object.freeze({ type: "string", minLength: 1, maxLength: 300 }),
      intencao: Object.freeze({ type: "string", minLength: 1, maxLength: 4000 }),
      microssequencias: Object.freeze({
        type: "array", minItems: 1, maxItems: 64,
        uniqueItems: true,
        items: Object.freeze({ type: "string", minLength: 1, maxLength: 300 })
      }),
      progressao: Object.freeze({
        type: "array", minItems: 1, maxItems: 64,
        items: Object.freeze({ type: "string", minLength: 1, maxLength: 1000 })
      }),
      processo: AUTHORING_PROCESS_REFERENCE_SCHEMA,
      autonomo: AUTONOMOUS_PRODUCTION_SCHEMA
    }, ["curso", "titulo", "intencao", "microssequencias", "progressao"]),
    { readOnly: false }
  ),
  task(
    "materializar_parte",
    "Produzir uma microssequência",
    "Grave com revisaoDoCurso do planejamento ou da retomada, ou preparationReference do preparo opcional. " + COURSE_AUTHORING_ALIGNMENT_GUIDANCE + " Com recuperacao, consulta o recibo.",
    { ...inputSchema({
      curso: COURSE_SCHEMA,
      microssequencia: { ...HUMAN_REFERENCE_SCHEMA, description: "Copie o título do planejamento, sem prefixos. O AraLearn resolve a parte." },
      explicacoes: EXPLANATIONS_SCHEMA,
      concluir: { type: "boolean", default: false },
      processo: AUTHORING_PROCESS_REFERENCE_SCHEMA,
      autonomo: AUTONOMOUS_PRODUCTION_SCHEMA,
      unidades: MATERIALIZATION_INPUT_SCHEMA,
      revisaoDoCurso: { type: "integer", minimum: 1, description: "Versão lida." },
      preparationReference: { type: "string", minLength: 1 },
      recuperacao: MATERIALIZATION_RECOVERY_SCHEMA
    }), allOf: Object.freeze([
      ifThen({ required: ["unidades"], properties: { unidades: { minItems: 1 } } },
        { anyOf: [{ required: ["revisaoDoCurso"] }, { required: ["preparationReference"] }] }),
      ifThen({ required: ["recuperacao"] }, { allOf: Object.freeze(MATERIALIZATION_PRODUCTION_FIELDS.map(field =>
        Object.freeze({ not: Object.freeze({ required: Object.freeze([field]) }) }))) }),
      ifThen({ not: { required: ["recuperacao"] } }, { required: ["curso", "unidades"] })
    ]) },
    { readOnly: false }
  ),
  task(
    "ajustar_configuracao",
    "Ajustar a configuração autoral",
    "Fixar autoria/pesquisa; lote atômico; não calibração automática rotineira",
    Object.freeze({
      ...inputSchema({
      curso: COURSE_SCHEMA,
      modulo: HUMAN_REFERENCE_SCHEMA,
      licao: HUMAN_REFERENCE_SCHEMA,
      microssequencia: HUMAN_REFERENCE_SCHEMA,
      unidade: HUMAN_REFERENCE_SCHEMA,
      condicao: Object.freeze({
        type: "string",
        enum: Object.freeze(["automatica", "fixada_pelo_autor", "pesquisa"])
      }),
      motivo: { type: "string", minLength: 1, maxLength: 1000,
        description: "Justificativa da escolha, incluindo a condição de pesquisa quando pertinente." },
      parametros: PARAMETERS_SCHEMA,
      automaticos: { type: "array", minItems: 1, maxItems: PARAMETER_FIELDS.length, uniqueItems: true,
        items: { type: "string", enum: PARAMETER_FIELDS } },
        direcaoEditorial: Object.freeze({ type: ["string", "null"], maxLength: 4000 }),
        recuperacao: DESIGN_RECOVERY_SCHEMA
      }, []),
      allOf: Object.freeze([Object.freeze({
        if: Object.freeze({ required: Object.freeze(["recuperacao"]) }),
        then: Object.freeze({ maxProperties: 1 }),
        else: Object.freeze({
          required: Object.freeze(["curso", "condicao"]),
          anyOf: Object.freeze(["parametros", "automaticos", "direcaoEditorial"].map(field =>
            Object.freeze({ required: Object.freeze([field]) })))
        })
      })])
    }),
    { readOnly: false }
  ),
  task(
    "registrar_observacao",
    "Registrar observação",
    "Acrescenta à fila da explicação ou das unidades; não aplica correção nem declara revisão.",
    { ...inputSchema({
      curso: COURSE_SCHEMA,
      unidades: HUMAN_REFERENCE_LIST_SCHEMA,
      microssequencia: HUMAN_REFERENCE_SCHEMA,
      texto: Object.freeze({ type: "string", minLength: 1, maxLength: 2000 }),
      categoria: Object.freeze({
        type: ["string", "null"], enum: Object.freeze([
          ...COURSE_ANCHORED_ANNOTATION_CATEGORIES,
          null
        ])
      })
    }, ["curso", "texto"]), allOf: Object.freeze([atLeastOneRequired(["unidades", "microssequencia"])]) },
    { readOnly: false }
  ),
  task("registrar_inspecao", "Registrar inspeção da base lida",
    "Envie a referência com leitura ou parecer. No percurso, o parecer exige confronto. A inspeção avulsa recebe só referência e parecer. Não declara revisão humana. Sem resposta, repita com a mesma referência e o mesmo parecer ou leitura, mantendo o confronto se enviado.",
    { ...inputSchema({ referencia: { type: "string", minLength: 1, maxLength: 2048,
        description: "Copie referencia da etapa concluída ou referenciaInspecao do alvo avulso." },
      leitura: { type: "object", additionalProperties: false, required: ["trecho", "interpretacao", "premissa", "origem"],
        description: "Primeira etapa do percurso. Envie só com referencia.",
        properties: { trecho: { type: "string", minLength: 1, maxLength: 300 },
          interpretacao: { type: "string", minLength: 1, maxLength: 600 },
          premissa: { type: "string", minLength: 1, maxLength: 600 },
          origem: { type: "string", enum: ["tela", "percurso", "pre_requisito", "sondagem", "lacuna"] },
          apoio: { type: "string", minLength: 1, maxLength: 300 },
          posicao: { type: "integer", minimum: 1 } } },
      confronto: { type: "string", minLength: 1, maxLength: 600,
        description: "Só com parecer do percurso. Cite o trecho da leitura e explique a comparação." },
      parecer: { type: "object", description: "Após conferir os ramos, confirme ou relate os problemas.",
        oneOf: [
          { type: "object", additionalProperties: false, required: ["outcome", "verified"], properties: {
            outcome: { type: "string", enum: ["consistent"] }, verified: { type: "boolean", enum: [true] },
            evidence: { type: "array", minItems: 1, maxItems: 6, items: { type: "string", minLength: 1, maxLength: 500 } }
          } },
          { type: "object", additionalProperties: false, required: ["outcome", "findings"], properties: {
            outcome: { type: "string", enum: ["needs_attention"] },
            findings: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", additionalProperties: false,
              required: ["dimension", "reason"], properties: {
                dimension: { type: "string", enum: PEDAGOGICAL_AUDIT_DIMENSIONS },
                reason: { type: "string", minLength: 1, maxLength: 600 },
                evidence: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", minLength: 1, maxLength: 150 } }
              } } }
          } },
          { type: "object", additionalProperties: false,
          description: "Relatório completo de inspeção avulsa ou anterior.",
          required: ["summary", "outcome", "findings", "checks"], properties: { summary: { type: "string", minLength: 1, maxLength: 2000 },
            outcome: { type: "string", enum: ["consistent", "needs_attention", "human_preference_retained"] },
            findings: { type: "array", description: "Pendências; consistent exige []. Positivos em summary/checks.reason.",
              maxItems: 20, items: { type: "string", minLength: 1, maxLength: 1000 } },
            checks: { type: "array", minItems: 5, maxItems: 6,
              description: "Seis dimensões; cinco só recuperam tentativa salva. Cite a base.",
              items: { type: "object", additionalProperties: false, required: ["dimension", "result", "reason", "evidence"],
                properties: { dimension: { type: "string", enum: PEDAGOGICAL_AUDIT_DIMENSIONS },
                  result: { type: "string", enum: ["sufficient", "insufficient", "not_applicable"] },
                  reason: { type: "string", minLength: 1, maxLength: 1000 },
                  evidence: { type: "array", minItems: 1, maxItems: 6, items: { type: "string", minLength: 1, maxLength: 500 } } } } } } }
        ] }
    }, ["referencia"]),
      // Com leitura, só cabe a referência obrigatória. A etapa da referência
      // determina no servidor se o parecer exige confronto ou é avulso.
      if: { required: ["leitura"] }, then: { maxProperties: 2 }, else: { required: ["parecer"] }
    }, { readOnly: false }),
  task("decidir_observacao", "Decidir uma observação e seus alvos",
    "Aplica a decisão humana expressa de aceitar o conteúdo vigente ou encerrar a observação sem editar. Use a referência completa da fila inspecionada; seleção parcial preserva os demais alvos. Nunca aprove por confirmação técnica de escrita.",
    inputSchema({ curso: COURSE_SCHEMA, referencia: OBSERVATION_DECISION_SCHEMA,
      decisao: { type: "string", enum: ["aceitar_vigente", "encerrar_sem_alteracao"] },
      motivo: { type: ["string", "null"], minLength: 1, maxLength: 120 }, confirmado: { type: "boolean", enum: [true] }
    }, ["curso", "referencia", "decisao", "confirmado"]), { readOnly: false }),
  task("editar_observacao", "Editar uma observação pendente",
    "Altera somente a versão inspecionada da entrada; conserva a pendência e não modifica o conteúdo do curso.",
    inputSchema({ curso: COURSE_SCHEMA, observacao: OBSERVATION_REFERENCE_SCHEMA,
      texto: { type: "string", minLength: 1, maxLength: 2000 },
      categoria: { type: ["string", "null"], enum: [...COURSE_ANCHORED_ANNOTATION_CATEGORIES, null] }
    }, ["curso", "observacao", "texto"]), { readOnly: false }),
  task(
    "salvar_explicacoes",
    "Salvar explicações",
    "Produz ou edita bases e fontes. fontes substitui a seleção anterior: releia e preserve vínculos, âncoras e ocorrências; [] remove todos. Preserva unidades existentes; salvar não declara revisão.",
    inputSchema({ curso: COURSE_SCHEMA, explicacoes: EXPLANATIONS_SCHEMA,
      observacoesTratadas: TREATED_OBSERVATIONS_SCHEMA }, ["curso", "explicacoes"]),
    { readOnly: false }
  ),
  task(
    "aplicar_correcoes",
    "Aplicar correções pedagógicas",
    "Corrige conteúdo; informa aplicação preservada ou invalidada; releia, reaplique escolhas, inspecione.",
    Object.freeze({ ...inputSchema({
      curso: COURSE_SCHEMA,
      correcoes: Object.freeze({
        type: "array", minItems: 1, maxItems: 64,
        items: Object.freeze({
          type: "object", additionalProperties: false,
          required: Object.freeze(["unidade", "conteudo"]),
          properties: Object.freeze({
            unidade: HUMAN_REFERENCE_SCHEMA,
            conteudo: STUDY_UNIT_CONTENT_SCHEMA,
            fontes: CORRECTION_SOURCE_LINKS_SCHEMA
          })
        })
      }),
      explicacoes: CORRECTION_EXPLANATIONS_SCHEMA,
      observacoesTratadas: TREATED_OBSERVATIONS_SCHEMA
    }, ["curso"]), allOf: Object.freeze([atLeastOneRequired(["correcoes", "explicacoes"])]) }),
    { readOnly: false }
  ),
  task("retomar_correcao", "Reconciliar uma correção de observações",
    "Relê o conteúdo, a fila e a tentativa original; confirma somente os efeitos persistidos. Não reescreve o conteúdo.",
    { ...inputSchema({ curso: COURSE_SCHEMA, tentativa: { type: "string", minLength: 8, maxLength: 128,
      pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$", description: "Identidade devolvida pela correção ou pelo erro; não gere outra." }
      ,recuperacao: { type: "object", additionalProperties: false, required: ["courseId", "requestId", "operation"],
        description: "Objeto recovery devolvido pelo erro da correção. Use-o integralmente para preservar o alvo mesmo após renomeação.",
        properties: { courseId: { type: "string", format: "uuid" }, requestId: { type: "string", minLength: 8, maxLength: 128,
          pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$" }, operation: { type: "string", const: "course_observation_correction" } } }
      }), allOf: Object.freeze([
        ifThen({ required: ["recuperacao"] },
          { allOf: [{ not: { required: ["curso"] } }, { not: { required: ["tentativa"] } }] }),
        ifThen({ not: { required: ["recuperacao"] } }, { required: ["curso", "tentativa"] })
      ]) }, { readOnly: false }),
  task("declarar_revisao", "Registrar ou retirar revisão expressa",
    "Use somente após a pessoa autora declarar sua inspeção. A referência vem do conteúdo salvo preparado para revisão; não deduza revisão da correção ou do estudo.",
    inputSchema({ referencia: { type: "string", minLength: 1, maxLength: 2048 },
      declaracao: { type: "string", enum: ["revisado", "retirar"] }
    }, ["referencia", "declaracao"]), { readOnly: false }),
  task(
    "manter_fonte",
    "Manter fonte e âncoras",
    "Use para fontes; só marque conferida após declaração explícita da autoria; localize apenas o fornecido ou lido. Não recebe PDF.",
    Object.freeze({
      ...inputSchema({
        curso: COURSE_SCHEMA,
        fonte: HUMAN_REFERENCE_SCHEMA,
        estilo: Object.freeze({ type: "string", enum: COURSE_BIBLIOGRAPHY_STYLES }),
        metadados: SOURCE_METADATA_SCHEMA,
        ancoras: Object.freeze({
        type: "array", minItems: 1, maxItems: 8,
        items: Object.freeze({
          type: "object", additionalProperties: false,
          required: Object.freeze(["seletor"]),
          properties: Object.freeze({
            ancora: HUMAN_REFERENCE_SCHEMA,
            seletor: SOURCE_SELECTOR_SCHEMA,
            hashDoPdf: Object.freeze({ type: ["string", "null"], pattern: "^[a-f0-9]{64}$" }),
            localizadorHumano: Object.freeze({ type: ["string", "null"], maxLength: 500 }),
            trechoDeVerificacao: Object.freeze({ type: ["string", "null"], maxLength: 2000 })
          })
        })
        }),
        vinculos: Object.freeze({
        type: "array", minItems: 1, maxItems: 64,
        items: Object.freeze({
          type: "object", additionalProperties: false,
          required: Object.freeze(["relacao", "papeis"]),
          oneOf: Object.freeze([{ required: Object.freeze(["unidade"]) }, { required: Object.freeze(["explicacao"]) }]),
          properties: Object.freeze({
            unidade: HUMAN_REFERENCE_SCHEMA,
            explicacao: HUMAN_REFERENCE_SCHEMA,
            vinculo: Object.freeze({ type: "integer", minimum: 1, maximum: 32 }),
            ...SOURCE_LINK_PROPERTIES
          })
        })
        }),
        retirar: Object.freeze({
          type: "string",
          enum: Object.freeze(["pdfs", "fonte"]),
          description: "Retire os PDFs ou a fonte inteira."
        })
      }, ["curso"]),
      allOf: Object.freeze([
        atLeastOneRequired(["metadados", "ancoras", "vinculos", "retirar", "estilo"]),
        Object.freeze({
        if: Object.freeze({ required: Object.freeze(["retirar"]) }),
        then: Object.freeze({
          required: Object.freeze(["fonte"]),
          not: Object.freeze({ anyOf: Object.freeze([
            Object.freeze({ required: Object.freeze(["metadados"]) }),
            Object.freeze({ required: Object.freeze(["ancoras"]) }),
            Object.freeze({ required: Object.freeze(["vinculos"]) }),
            Object.freeze({ required: Object.freeze(["estilo"]) })
          ]) })
        })
      })
      ])
    }),
    { readOnly: false, destructive: true }
  ),
  task(
    "incorporar_pdf_como_fonte",
    "Incorporar PDF como fonte",
    "Use para guardar PDF. Não lê.",
    Object.freeze({
      ...inputSchema({
        curso: COURSE_SCHEMA,
        fonte: Object.freeze({
          ...HUMAN_REFERENCE_SCHEMA,
          description: "Referência: fonte existente."
        }),
        titulo: Object.freeze({
          type: ["string", "null"],
          minLength: 1,
          maxLength: 300,
          description: "Nova fonte a criar."
        }),
        papeisSugeridos: SOURCE_ROLES_SCHEMA,
        intencao: Object.freeze({
          type: "string",
          minLength: 1,
          maxLength: 1000,
          description: "Motivo para manter."
        }),
        pdf: Object.freeze({
          type: "object",
          additionalProperties: false,
          description: "PDF temporário.",
          required: Object.freeze(["download_url", "file_id"]),
          properties: Object.freeze({
            download_url: Object.freeze({ type: "string", minLength: 1, maxLength: 8192 }),
            file_id: Object.freeze({ type: "string", minLength: 1, maxLength: 512 }),
            file_name: Object.freeze({ type: "string", minLength: 1, maxLength: 512 }),
            mime_type: Object.freeze({ type: "string", const: "application/pdf" })
          })
        })
      }, ["curso", "intencao", "pdf"]),
      allOf: Object.freeze([
        ifThen({ required: ["fonte"] }, { not: { required: ["titulo", "papeisSugeridos"] } }),
        ifThen({ not: { required: ["fonte"] } }, { required: ["titulo", "papeisSugeridos"] })
      ])
    }),
    { readOnly: false, file: "pdf" }
  ),
  task(
    "guardar_audio", "Guardar áudio no curso",
    "Use para guardar WAV PCM/MP3 e reutilizar no curso. Não sintetiza nem transcreve.",
    inputSchema({ curso: COURSE_SCHEMA,
      audio: { type: "object", additionalProperties: false,
        description: "Áudio WAV PCM ou MP3, até 20 MiB.", required: ["download_url", "file_id"],
        properties: {
          download_url: { type: "string", minLength: 1, maxLength: 8192 },
          file_id: { type: "string", minLength: 1, maxLength: 240 },
          file_name: { type: "string", minLength: 1, maxLength: 180 },
          mime_type: { type: "string", enum: ["audio/wav", "audio/mpeg"] }
        }
      }
    }, ["curso", "audio"]), { readOnly: false, file: "audio" }
  ),
  task(
    "consultar_audios", "Consultar áudios do curso",
    "Use para consultar áudios guardados. Não lê nem transcreve.",
    inputSchema({ curso: COURSE_SCHEMA,
      pagina: { type: "integer", minimum: 1, maximum: 100, description: "Página da biblioteca, a partir de 1." }
    }, ["curso"]), { readOnly: true }
  )
]);

export const COURSE_HUMAN_TASK_CATALOG_ID = "aralearn.human-authoring-tasks";
export const COURSE_HUMAN_TASK_CATALOG_VERSION = "11.13.0";
export const COURSE_HUMAN_TASK_CATALOG_HASH =
  "sha256:b5069443703c0c4c097029b2f29e714bcdf2d43f7a698d398538763f33fa7043";
export const COURSE_HUMAN_TASK_CATALOG_METADATA = Object.freeze({
  id: COURSE_HUMAN_TASK_CATALOG_ID,
  version: COURSE_HUMAN_TASK_CATALOG_VERSION,
  hash: COURSE_HUMAN_TASK_CATALOG_HASH
});
export const COURSE_HUMAN_TASK_CATALOG_HEADER = [
  COURSE_HUMAN_TASK_CATALOG_ID,
  `version=${COURSE_HUMAN_TASK_CATALOG_VERSION}`,
  `hash=${COURSE_HUMAN_TASK_CATALOG_HASH}`
].join("; ");

const BY_NAME = new Map(COURSE_HUMAN_TASKS.map((definition) => [definition.name, definition]));
const WRITE_NAMES = new Set(COURSE_HUMAN_TASKS
  .filter(({ annotations: value }) => value.readOnlyHint !== true)
  .map(({ name }) => name));

export function courseHumanTaskDefinition(name) {
  return BY_NAME.get(String(name || "")) || null;
}

export function courseHumanTaskIsAllowed(name, principal) {
  if (!principal?.actorId || !BY_NAME.has(name)) return false;
  const scopes = new Set(Array.isArray(principal.scopes) ? principal.scopes : []);
  return WRITE_NAMES.has(name) ? scopes.has(WRITE_SCOPE) : scopes.has(READ_SCOPE);
}

export function courseHumanTasksForPrincipal(principal) {
  return COURSE_HUMAN_TASKS.filter(({ name }) => courseHumanTaskIsAllowed(name, principal))
    .map((definition) => {
      const tool = structuredClone(definition);
      const securitySchemes = structuredClone(MCP_OAUTH_SECURITY_SCHEMES);
      return {
        ...tool,
        securitySchemes,
        _meta: {
          ...(tool._meta || {}),
          securitySchemes: structuredClone(securitySchemes)
        }
      };
    });
}

function fail(code, message, details = null, status = 422) {
  throw new AuthoringApiError(status, code, message, details);
}

function plainObject(value, label = "arguments") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_human_task_arguments", `${label} precisa ser um objeto.`);
  }
  return value;
}

function exactFields(value, allowed) {
  const unknown = Object.keys(value).find((field) => !allowed.has(field));
  if (unknown) {
    fail(
      "unknown_human_task_argument",
      `O argumento ${unknown} não pertence a esta tarefa.`,
      { field: unknown }
    );
  }
}

function text(value, field, maximum, { optional = false, nullable = false } = {}) {
  if (nullable && value === null) return null;
  if (optional && value === undefined) return undefined;
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || [...normalized].length > maximum) {
    fail("invalid_human_task_argument", `${field} é inválido.`, { field });
  }
  return normalized;
}

function humanReference(value, field, { optional = false } = {}) {
  if (optional && value === undefined) return undefined;
  if (Number.isSafeInteger(value) && value >= 1 && value <= 1000000) return value;
  return text(value, field, 300);
}

function humanReferenceList(value, field, { optional = false } = {}) {
  if (optional && value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > 64) {
    fail("invalid_human_task_argument", `${field} precisa conter de 1 a 64 referências.`, { field });
  }
  const normalized = value.map((item, index) => humanReference(item, `${field}[${index}]`));
  if (new Set(normalized.map((item) => `${typeof item}:${item}`)).size !== normalized.length) {
    fail("duplicate_human_reference", `${field} não pode repetir a mesma referência.`, { field });
  }
  return normalized;
}

function safeClone(value, field, maximumBytes = 256 * 1024) {
  let result;
  try {
    result = structuredClone(value);
  } catch {
    fail("invalid_human_task_argument", `${field} precisa conter somente dados JSON.`, { field });
  }
  if (encoder.encode(JSON.stringify(result)).byteLength > maximumBytes) {
    fail("human_task_payload_too_large", `${field} excede o limite.`, { field }, 413);
  }
  return result;
}

function validateMaterializationInputArguments(name, args) {
  // Preparo e escrita publicam a mesma forma de fechamento. As combinações que
  // distinguem fechamento, parcial e nova base são validadas no contrato comum.
  if (!["preparar_materializacao", "materializar_parte"].includes(name) ||
      Object.hasOwn(args, "recuperacao") ||
      !Array.isArray(args.unidades) || args.unidades.length > 0) return;
  if (args.concluir !== true) fail("invalid_human_materialization_empty_partial",
    "Uma lista vazia só pode validar e concluir a Parte com concluir:true.");
  if (args.microssequencia === undefined) fail("human_materialization_focus_required",
    "Informe a microssequência focal para localizar a Parte cujo acumulado será concluído.");
  if (Object.hasOwn(args, "explicacoes")) fail("human_materialization_empty_complete_has_content",
    "A conclusão sem unidades novas reutiliza o conteúdo salvo e não aceita explicações.");
}

function validateMaterializationContinuationArguments(name, args) {
  if (name !== "preparar_materializacao") return;
  const hasUnits = Object.hasOwn(args, "unidades");
  const hasContinuation = Object.hasOwn(args, "continuacao");
  if (!hasUnits && !hasContinuation) {
    fail("missing_human_task_argument", "Informe unidades.", { field: "unidades" });
  }
  if (!hasUnits && hasContinuation && Object.keys(args).sort().join(",") !== "continuacao,curso") {
    fail("invalid_human_task_argument",
      "Uma continuação sem o candidato aceita somente curso e continuacao.");
  }
}

function assertTaskArguments(name, rawArguments) {
  const definition = courseHumanTaskDefinition(name);
  if (!definition) throw new AuthoringApiError(404, "unknown_human_task", "Tarefa de autoria inexistente.");
  const raw = plainObject(rawArguments ?? {});
  exactFields(raw, new Set(Object.keys(definition.inputSchema.properties || {})));
  for (const required of definition.inputSchema.required || []) {
    if (!Object.hasOwn(raw, required)) {
      fail("missing_human_task_argument", `Informe ${required}.`, { field: required });
    }
  }
  validateMaterializationContinuationArguments(name, raw);
  validateMaterializationInputArguments(name, raw);
  return safeClone(raw, "arguments", 512 * 1024);
}

function normalizeObservationComparisonReference(value) {
  exactFields(value, new Set(["annotationId", "annotationVersion", "targetKind", "targetId", "targetSetVersion"]));
  const { targetSetVersion, ...reference } = value;
  const normalized = normalizeCourseObservationCorrectionReferences([reference])[0];
  if (!Number.isSafeInteger(targetSetVersion) || targetSetVersion < 1) {
    fail("invalid_course_observation_comparison", "A versão do conjunto de alvos é inválida.");
  }
  return { ...normalized, targetSetVersion };
}

function addHumanOpportunityAliases(application) {
  if (!application || typeof application !== "object" || Array.isArray(application) ||
      !Array.isArray(application.practiceApplications)) return application;
  // opportunityId is authored case text, not a technical identity. Give it an
  // explicit human field before the generic *_id filter removes technical refs.
  return { ...application, practiceApplications: application.practiceApplications.map(practice =>
    practice && typeof practice === "object" && !Array.isArray(practice) &&
      typeof practice.opportunityId === "string"
      ? { ...practice, oportunidade: practice.opportunityId } : practice) };
}

const HUMAN_APPLICATION_FIELDS = new Set([
  "application", "aplicacao", "aplicacao_na_unidade", "design_application"
]);

function withoutTechnicalState(value) {
  if (Array.isArray(value)) return value.map(withoutTechnicalState);
  if (!value || typeof value !== "object") return value;
  // Resource IDs and paths are disciplinary content. Validate the original
  // envelope before preserving it; normalization could silently drop metadata.
  const definition = typeof value.package === "string" && typeof value.version === "string"
    ? RESOURCE_PACKAGE_REGISTRY.get(value.package, value.version) : null;
  if (definition?.manifest.slots.some(slot => RESOURCE_PACKAGE_REGISTRY.validateInstance(value, slot).valid)) {
    return structuredClone(value);
  }
  const projected = {};
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toLowerCase();
    if (HUMAN_APPLICATION_FIELDS.has(normalizedKey)) {
      projected[key] = withoutTechnicalState(addHumanOpportunityAliases(entry));
      continue;
    }
    if (normalizedKey === "inspecao_ia" && entry?.state === "current") {
      const complete = hasCurrentPedagogicalAudit(entry.report?.checks);
      projected[key] = { ...withoutTechnicalState(entry), dimensoesAtuaisCompletas: complete,
        ...(!complete ? { orientacao: "A realização da configuração ainda não foi avaliada. Isso não indica defeito no conteúdo." } : {}) };
      continue;
    }
    if (normalizedKey === "parameters" && Array.isArray(entry) && entry.every(parameter =>
      parameter && typeof parameter.parameterId === "string" && Object.hasOwn(parameter, "value"))) {
      projected[key] = withoutTechnicalState(projectHumanAppliedParameters(entry));
      continue;
    }
    if (normalizedKey === "authoring_export" || normalizedKey === "authoring_comparison") {
      projected[key] = normalizedKey === "authoring_export" ? normalizeCourseAuthoringExport(entry) : normalizeCourseAuthoringComparison(entry);
      continue;
    }
    if (normalizedKey === "referencia_observacao") {
      projected[key] = normalizeCourseObservationCorrectionReferences([entry])[0];
      continue;
    }
    if (normalizedKey === "referencias_comparacao") {
      projected[key] = entry.map(normalizeObservationComparisonReference);
      continue;
    }
    if (normalizedKey === "comparacao_de_observacao") {
      projected[key] = normalizeCourseObservationComparison(entry);
      continue;
    }
    if (normalizedKey === "referencia_decisao") {
      exactFields(entry, new Set(["annotationId", "annotationVersion", "targetSetVersion", "targets"]));
      const targets = normalizeCourseObservationTargets(entry.targets, { decision: true });
      const reference = normalizeCourseAnchoredAnnotationCommand({ type: "retarget_anchored_annotation", annotationId: entry.annotationId,
        expectedAnnotationVersion: entry.annotationVersion, expectedTargetSetVersion: entry.targetSetVersion,
        targets: targets.map(({ kind, id }) => ({ kind, id })) });
      projected[key] = { annotationId: reference.annotationId, annotationVersion: reference.expectedAnnotationVersion,
        targetSetVersion: reference.expectedTargetSetVersion, targets };
      continue;
    }
    if (normalizedKey === "correction_request_id") {
      if (typeof entry !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(entry)) {
        fail("course_service_unavailable", "A tentativa de correção não pôde ser identificada.", null, 503);
      }
      projected.tentativaDeCorrecao = entry;
      continue;
    }
    if (normalizedKey === "recuperacao" && entry !== null && typeof entry === "object" &&
        !Array.isArray(entry)) {
      // A descoberta devolve a própria referência fechada da recuperação
      // existente. Preservá-la integral evita remontar identidade a partir de
      // campos técnicos; valor sob esta chave que não seja essa referência exata é
      // defeito do produtor e falha explicitamente, nunca vira estado comum.
      if (Object.keys(entry).sort().join(",") !== "courseId,operation,requestId" ||
          !new Set(["course_write", COURSE_DESIGN_OPERATION, COURSE_DESIGN_BATCH_OPERATION])
            .has(entry.operation) || typeof entry.courseId !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
            .test(entry.courseId) ||
          typeof entry.requestId !== "string" ||
          !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(entry.requestId)) {
        fail("course_service_unavailable",
          "A referência de recuperação devolvida pela descoberta é inválida.", null, 503);
      }
      projected[key] = { courseId: entry.courseId, operation: entry.operation,
        requestId: entry.requestId };
      continue;
    }
    if (new Set(["configuracao_recuperada", "configuracao_aplicada"])
      .has(normalizedKey) && entry !== null &&
        typeof entry === "object" && !Array.isArray(entry)) {
      const batch = entry.operation === COURSE_DESIGN_BATCH_OPERATION;
      const fields = Object.keys(entry).sort().join(",");
      if (entry.status !== "confirmed" ||
          !new Set([COURSE_DESIGN_OPERATION, COURSE_DESIGN_BATCH_OPERATION])
            .has(entry.operation) ||
          fields !== (batch
            ? "changed,changes,courseId,courseRevision,operation,requestId,status"
            : "change,changed,courseId,courseRevision,operation,requestId,status") ||
          typeof entry.courseId !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
            .test(entry.courseId) ||
          typeof entry.requestId !== "string" ||
          !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(entry.requestId) ||
          !Number.isSafeInteger(entry.courseRevision) || entry.courseRevision < 1 ||
          typeof entry.changed !== "boolean" ||
          batch && (!Array.isArray(entry.changes) || entry.changes.length > 13) ||
          !batch && (entry.change !== null && (typeof entry.change !== "object" ||
            Array.isArray(entry.change)))) {
        fail("course_service_unavailable",
          "O resultado de recuperação devolvido pela tarefa é inválido.", null, 503);
      }
      // A confirmação é o resultado persistido da tentativa: conserva a
      // identidade do parâmetro e a forma exata de change/changes. Ela não é
      // recomposta a partir de outra operação para esconder uma incompatibilidade.
      projected[key] = structuredClone(entry);
      continue;
    }
    if (normalizedKey === "default_roles" || normalizedKey === "roles" && Array.isArray(entry) &&
        entry.every((role) => COURSE_SOURCE_ROLES.includes(role))) {
      projected[normalizedKey === "default_roles" ? "papeisSugeridos" : "papeis"] =
        Array.isArray(entry) ? entry.map((role) => SOURCE_ROLE_HUMAN_NAMES.get(role)) : [];
      continue;
    }
    if (normalizedKey === "study_units" && Array.isArray(entry) && entry.every(item =>
      item && typeof item === "object" && Object.hasOwn(item, "studyUnit"))) {
      projected[key] = entry.map(({ studyUnit, ...metadata }) => ({
        ...withoutTechnicalState(metadata), studyUnit: structuredClone(studyUnit)
      }));
      continue;
    }
    if (normalizedKey === "explicacoes" && Array.isArray(entry) && entry.every(item =>
      item && typeof item === "object" && Object.hasOwn(item, "conteudo"))) {
      projected[key] = entry.map(({ conteudo, ...metadata }) => ({ ...withoutTechnicalState(metadata),
        conteudo: conteudo === null ? null : normalizeMicrosequenceExplanation(conteudo) }));
      continue;
    }
    if (normalizedKey === "component_authoring_contract") {
      projected[key] = structuredClone(entry);
      continue;
    }
    if (normalizedKey === "stored_audio") {
      projected[key] = normalizeCourseMediaCatalogItem(entry);
      continue;
    }
    if (normalizedKey === "source_attachment_target") {
      exactFields(entry, new Set(["kind", "sourceId", "sourceRevision", "contentHash"]));
      if (entry.kind !== "source_attachment" || typeof entry.sourceId !== "string" ||
          !entry.sourceId.trim() || entry.sourceId !== entry.sourceId.trim() || entry.sourceId.length > 240 ||
          [...entry.sourceId].some(character => { const code = character.codePointAt(0); return code <= 31 || code >= 127 && code <= 159; }) ||
          !Number.isSafeInteger(entry.sourceRevision) || entry.sourceRevision < 1 ||
          !/^[a-f0-9]{64}$/u.test(entry.contentHash)) {
        throw new AuthoringApiError(503, "invalid_course_source_attachment", "A referência do PDF não pôde ser confirmada.");
      }
      projected[key] = structuredClone(entry);
      continue;
    }
    const segments = normalizedKey.split("_");
    const technical = new Set(["id", "ids", "revision", "version", "hash", "path"]);
    if (technical.has(segments.at(-1)) ||
        new Set([
          "request_id", "result_facts", "cursor", "cas", "payload", "payloads",
          "run", "runs", "step", "steps", "retry", "retries", "duration",
          "materialization", "materializations"
        ]).has(normalizedKey)) {
      continue;
    }
    projected[key] = withoutTechnicalState(entry);
  }
  return projected;
}

function result(message, {
  deepLink = null,
  links = [],
  nextDecision = null,
  context = undefined
} = {}) {
  const navigation = typeof deepLink === "object" && deepLink !== null
    ? buildHumanNavigationEnvelope(deepLink, links, { nextDecision }) : null;
  let destinations;
  try { destinations = normalizeHumanNavigationEnvelope({
    deepLink: navigation?.deepLink ?? deepLink, links: navigation?.links ?? links
  }); } catch {
    throw new AuthoringApiError(502, "invalid_human_task_result", "A tarefa devolveu destinos incompatíveis com o conteúdo indicado.");
  }
  const projected = {
    result: text(message, "result", 4000),
    ...destinations,
    nextDecision: navigation?.nextDecision ?? (nextDecision == null ? null : text(nextDecision, "nextDecision", 1000)),
    ...(context === undefined ? {} : { context: withoutTechnicalState(context) })
  };
  if (encoder.encode(JSON.stringify(projected)).byteLength > MAX_RESULT_BYTES) {
    fail(
      "human_task_result_too_large",
      "O recorte solicitado excede o limite; escolha uma parte, microssequência ou unidade.",
      null,
      413
    );
  }
  return projected;
}

function normalizeTaskError(error) {
  if (error instanceof AuthoringApiError) throw error;
  if (error?.name?.endsWith("Error") && typeof error?.code === "string") {
    throw new AuthoringApiError(422, error.code, error.message, error.details ?? null);
  }
  throw error;
}

// Handlers são definidos abaixo; este export já é a autoridade comum para MCP e Actions.
export async function executeHumanCourseTask({
  adapter,
  principal,
  name,
  rawArguments,
  deadlineAt = Date.now() + 40_000,
  projectionRecipient = "connected_mcp_client"
}) {
  if (!courseHumanTaskIsAllowed(name, principal)) {
    throw new AuthoringApiError(403, "insufficient_scope", "A sessão não permite usar esta tarefa.");
  }
  const args = assertTaskArguments(name, rawArguments);
  try {
    const preparedRead = await openPreparedHumanRead({ adapter, principal, name, args, deadlineAt });
    const output = preparedRead?.response ?? await HUMAN_TASK_HANDLERS[name]({
      preparedRead,
      adapter,
      principal,
      args,
      deadlineAt,
      projectionRecipient
    });
    if (!output || typeof output !== "object" || Array.isArray(output) ||
        typeof output.result !== "string" ||
        !(output.deepLink === null || typeof output.deepLink === "string") ||
        !(output.nextDecision === null || typeof output.nextDecision === "string")) {
      throw new AuthoringApiError(
        502,
        "invalid_human_task_result",
        "A tarefa devolveu um resultado inválido."
      );
    }
    return result(output.result, {
      deepLink: output.deepLink,
      links: output.links ?? [],
      nextDecision: output.nextDecision,
      ...(output.context === undefined ? {} : { context: output.context })
    });
  } catch (error) {
    return normalizeTaskError(error);
  }
}

const HUMAN_TASK_HANDLERS = Object.create(null);
Object.assign(HUMAN_TASK_HANDLERS, COURSE_HUMAN_ACCESS_TASK_HANDLERS);
Object.assign(HUMAN_TASK_HANDLERS, COURSE_HUMAN_DESIGN_TASK_HANDLERS);
Object.assign(HUMAN_TASK_HANDLERS, COURSE_HUMAN_STRUCTURE_TASK_HANDLERS);
HUMAN_TASK_HANDLERS.copiar_curso = copyHumanCourse;
HUMAN_TASK_HANDLERS.comparar_cursos = compareHumanCourses;
HUMAN_TASK_HANDLERS.exportar_autoria = exportHumanCourse;

function processPreferencesContext(value) {
  return { foco: value.focus, cadencia: value.cadence, pontosDeRevisao: value.reviewPoints,
    parametros: profileContext({ name: "Processo de autoria", preferences: value.parameters }).preferencias };
}

function compactProcessPreferencesContext(value) {
  return { foco: value.foco, cadencia: value.cadencia, pontosDeRevisao: value.pontosDeRevisao };
}

function compactAuthoringProcessContext(value) {
  return {
    preferenciasPessoais: compactProcessPreferencesContext(value.preferenciasPessoais),
    processoCorrente: compactProcessPreferencesContext(value.processoCorrente),
    ...(value.condicoesDoRecorte.direcaoEditorial.efetiva.length
      ? { direcaoEditorial: value.condicoesDoRecorte.direcaoEditorial.efetiva } : {}),
    ...(value.referenciaProcesso ? { referenciaProcesso: value.referenciaProcesso } : {}),
    conflitos: value.conflitos,
    exigeConciliacao: value.exigeConciliacao,
    preferenciasMudaram: value.preferenciasMudaram
  };
}

function autonomousCourseResolution(resolution) {
  const preferences = normalizeAuthoringProcessPreferences({
    ...resolution.currentPreferences,
    reviewPoints: []
  });
  const mandate = createAuthoringProcessMandate(resolution, preferences);
  return { ...resolution, preferences: mandate.preferences };
}

// A autonomia é uma decisão humana explícita para aquele curso e nunca convive
// com a referência de um acordo anterior na mesma chamada.
function humanAutonomyArgument(args) {
  if (args.autonomo !== undefined && typeof args.autonomo !== "boolean") {
    fail("invalid_human_task_argument", "autonomo precisa ser booleano.");
  }
  if (args.autonomo === true && args.processo !== undefined) {
    fail("invalid_human_task_argument",
      "Informe autonomia explícita numa nova produção ou reutilize a referência do processo; não envie as duas no mesmo pedido.");
  }
  return args.autonomo === true;
}

async function currentAuthoringProcessContext({
  adapter, principal, resolved, deadlineAt, processReference = null, autonomous = false
}) {
  const scope = designScope(resolved);
  const [account, courseDesign] = await Promise.all([
    adapter.getAuthoringProcessPreferences({ principal, deadlineAt }),
    adapter.getCourseDesign({ principal, courseId: resolved.course.id, scopeKind: scope.kind, scopeRef: scope.ref, deadlineAt })
  ]);
  if (autonomous && processReference !== null) {
    fail("invalid_human_task_argument",
      "Informe autonomia explícita numa nova produção ou reutilize a referência do processo; não envie as duas no mesmo pedido.");
  }
  const mandate = processReference === null ? null : openAuthoringProcessReference(processReference, principal, resolved.course.id);
  const resolution = resolveAuthoringProcessPreferences({ account, courseDesign, mandate });
  // A autonomia dispensa a referência no caso comum, mas não concilia
  // condições incompatíveis: um conflito do recorte continua bloqueando.
  const effectiveResolution = autonomous && resolution.conflicts.length === 0
    ? autonomousCourseResolution(resolution)
    : resolution;
  if (effectiveResolution.courseRevision !== resolved.course.revision) fail("course_revision_conflict", "As condições do recorte mudaram; releia antes de continuar.", null, 409);
  return { preferenciasPessoais: processPreferencesContext(account.preferences),
    processoCorrente: processPreferencesContext(effectiveResolution.preferences),
    preferenciasMudaram: effectiveResolution.personalPreferencesChanged,
    ...(!effectiveResolution.requiresReconciliation ? {
      referenciaProcesso: processReference ?? createAuthoringProcessReference(principal, effectiveResolution)
    } : {}),
    condicoesDoRecorte: projectConfiguration(courseDesign), conflitos: effectiveResolution.conflicts,
    exigeConciliacao: effectiveResolution.requiresReconciliation };
}

HUMAN_TASK_HANDLERS.consultar_preferencias_autoria = async ({ adapter, principal, args, deadlineAt }) => {
  const account = await adapter.getAuthoringProcessPreferences({ principal, deadlineAt });
  let resolution = null;
  if (args.curso !== undefined) {
    const state = await resolveHumanCourseContext({ adapter, principal, course: args.curso, deadlineAt });
    const courseDesign = await adapter.getCourseDesign({ principal, courseId: state.course.id,
      scopeKind: "course", scopeRef: state.course.id, deadlineAt });
    resolution = resolveAuthoringProcessPreferences({ account, courseDesign });
  }
  return result("Li as preferências pessoais de autoria.", { context: {
    preferenciasPessoais: processPreferencesContext(account.preferences),
    ...(resolution ? { processoCorrente: processPreferencesContext(resolution.currentPreferences),
      condicoesDoCurso: resolution.courseConditions, conflitos: resolution.conflicts,
      exigeConciliacao: resolution.requiresReconciliation } : {})
  } });
};

HUMAN_TASK_HANDLERS.salvar_preferencias_autoria = async ({ adapter, principal, args, deadlineAt }) => {
  if (!Object.keys(args).length) fail("invalid_human_task_argument", "Indique qual preferência pessoal deseja mudar.");
  const fields = new Map(AUTHORING_PROCESS_PARAMETER_DEFINITIONS.map(item => [item.humanField, item.id]));
  const parameters = args.parametros ?? {};
  if (Object.keys(parameters).some(key => !fields.has(key))) {
    fail("invalid_human_task_argument", "A preferência pessoal aceita somente parâmetros de processo e diálogo.");
  }
  const automatic = args.automaticos ?? [];
  if (automatic.some(key => Object.hasOwn(parameters, key))) fail("invalid_human_task_argument", "Escolha valor fixo ou automático para cada preferência.");
  const saved = await executeTrustedCourseWrite({
    maxCasRetries: 0,
    load: () => adapter.getAuthoringProcessPreferences({ principal, deadlineAt }),
    build: current => ({ expectedRevision: current.revision,
      preferences: normalizeAuthoringProcessPreferences({
        focus: args.foco ?? current.preferences.focus,
        cadence: args.cadencia ?? current.preferences.cadence,
        reviewPoints: args.pontosDeRevisao ?? current.preferences.reviewPoints,
        parameters: current.preferences.parameters.map(value => {
          const field = AUTHORING_PROCESS_PARAMETER_DEFINITIONS.find(item => item.id === value.parameterId).humanField;
          return Object.hasOwn(parameters, field) ? { ...value, mode: "fixed", value: parameters[field] }
            : automatic.includes(field) ? { ...value, mode: "automatic", value: null } : value;
        })
      }) }),
    commit: request => adapter.saveAuthoringProcessPreferences({ principal, ...request, deadlineAt })
  });
  return result("Salvei os padrões pessoais para novos fluxos de autoria.", {
    context: { preferenciasPessoais: processPreferencesContext(saved.preferences) }
  });
};

async function readHumanProfiles(adapter, principal, deadlineAt) {
  const result = await adapter.listAuthoringProfiles({ principal, deadlineAt });
  if (!Array.isArray(result?.profiles)) fail("course_service_unavailable", "Os perfis não puderam ser lidos.", null, 503);
  return result.profiles;
}

function namedProfile(profiles, name) {
  const normalized = text(name, "perfil", 120).normalize("NFC").toLocaleLowerCase("pt-BR");
  const matches = profiles.filter((profile) => profile.name.normalize("NFC").toLocaleLowerCase("pt-BR") === normalized);
  if (matches.length !== 1) fail(matches.length ? "ambiguous_human_reference" : "human_reference_not_found",
    matches.length ? "Mais de um perfil possui esse nome." : "O perfil não foi encontrado.", null, matches.length ? 409 : 404);
  return matches[0];
}

function profileContext(profile) {
  return { nome: profile.name, preferencias: profile.preferences.map((preference) => {
    const definition = COURSE_DESIGN_PARAMETER_DEFINITIONS.find(({ id }) => id === preference.parameterId);
    return { campo: definition.humanField, nome: definition.label, grupo: definition.groupLabel,
      unidade: definition.unitLabel, modo: preference.mode, valor: preference.value };
  }) };
}

HUMAN_TASK_HANDLERS.consultar_perfis = async ({ adapter, principal, deadlineAt }) => {
  const profiles = await readHumanProfiles(adapter, principal, deadlineAt);
  return result("Li os perfis de autoria desta conta.", { context: { perfis: profiles.map(profileContext) } });
};

HUMAN_TASK_HANDLERS.salvar_perfil = async ({ adapter, principal, args, deadlineAt }) => {
  const saved = await executeTrustedCourseWrite({
    maxCasRetries: 0,
    load: async () => args.perfil === undefined ? null :
      namedProfile(await readHumanProfiles(adapter, principal, deadlineAt), args.perfil),
    build: async (current, { newId }) => {
      let preferences = current?.preferences ?? [];
      if (args.parametros !== undefined || args.automaticos !== undefined) {
        const parameters = args.parametros === undefined ? {} : plainObject(args.parametros, "parametros");
        exactFields(parameters, new Set(PARAMETER_FIELDS));
        const automatic = args.automaticos ?? [];
        if (!Array.isArray(automatic) || automatic.some((field) => !PARAMETER_FIELDS.includes(field))) {
          fail("invalid_human_task_argument", "A delegação do perfil é inválida.");
        }
        preferences = normalizeAuthoringProfilePreferences([
          ...Object.entries(parameters).map(([field, value]) => ({
            parameterId: PARAMETER_FIELD_TO_ID[field], mode: "fixed", value
          })),
          ...automatic.map((field) => ({ parameterId: PARAMETER_FIELD_TO_ID[field], mode: "automatic", value: null }))
        ]);
      }
      return { principal, profileId: current?.profileId ?? await newId("authoring-profile"),
        expectedRevision: current?.revision ?? 0, name: text(args.nome, "nome", 120),
        preferences, deadlineAt };
    },
    commit: (request) => adapter.saveAuthoringProfile(request)
  });
  return result("Perfil salvo. Cursos existentes conservaram suas preferências.", {
    context: { perfil: profileContext(saved.profile) }
  });
};

HUMAN_TASK_HANDLERS.excluir_perfil = async ({ adapter, principal, args, deadlineAt }) => {
  await executeTrustedCourseWrite({ maxCasRetries: 0,
    load: async () => namedProfile(await readHumanProfiles(adapter, principal, deadlineAt), args.perfil),
    build: (profile) => ({ principal, profileId: profile.profileId, expectedRevision: profile.revision, deadlineAt }),
    commit: (request) => adapter.deleteAuthoringProfile(request)
  });
  return result("Perfil excluído. Cursos existentes conservaram suas preferências.");
};

async function readProfilePreview({ adapter, principal, args, deadlineAt }) {
  const resolved = await resolveHumanCourseContext({ adapter, principal, course: humanCourseTitle(args), deadlineAt });
  const profile = namedProfile(await readHumanProfiles(adapter, principal, deadlineAt), args.perfil);
  return adapter.previewCourseAuthoringProfile({ principal, courseId: resolved.course.id,
    expectedCourseRevision: resolved.course.revision, profileId: profile.profileId,
    profileRevision: profile.revision, deadlineAt });
}

const profilePreviewConfirmation = (preview) => sha256Hex(JSON.stringify(preview));

HUMAN_TASK_HANDLERS.prever_aplicacao_perfil = async (values) => {
  const preview = await readProfilePreview(values);
  return result("Examine as preferências e as exceções antes de aplicar ao curso.", { context: {
    previa: await profilePreviewConfirmation(preview), perfil: profileContext(preview.profile),
    excecoes: preview.exceptions.map((exception, index) => ({ numero: index + 1,
      parametro: COURSE_DESIGN_PARAMETER_DEFINITIONS.find(({ id }) => id === exception.parameterId).label,
      escopo: humanDesignScope(exception.scope.kind), alvo: exception.scopeLabel,
      modo: exception.assignment.mode, valor: exception.assignment.value,
      condicaoDePesquisa: exception.assignment.origin === "research_condition" })),
    conflitos: preview.conflicts,
    alcance: "Preferências correntes do curso; o conteúdo existente não será reescrito."
  } });
};

HUMAN_TASK_HANDLERS.aplicar_perfil = async (values) => {
  const { adapter, principal, args, deadlineAt } = values;
  const receipt = await executeTrustedCourseWrite({ maxCasRetries: 0,
    load: () => readProfilePreview(values),
    build: async (preview) => {
      if (await profilePreviewConfirmation(preview) !== args.previa) {
        fail("authoring_profile_preview_changed", "O curso ou perfil mudou. Examine a nova prévia antes de aplicar.", null, 409);
      }
      const indexes = args.excecoesRemover ?? [];
      if (!Array.isArray(indexes) || new Set(indexes).size !== indexes.length ||
          indexes.some((index) => !Number.isSafeInteger(index) || index < 1 || index > preview.exceptions.length)) {
        fail("invalid_human_task_argument", "A seleção de exceções não pertence à prévia.");
      }
      const exceptions = indexes.map((index) => preview.exceptions[index - 1]);
      if (exceptions.some((entry) => entry.assignment.origin === "research_condition")) {
        fail("course_design_research_condition_protected", "Uma condição de pesquisa não pode ser removida pela aplicação de perfil.", null, 409);
      }
      return { principal, courseId: preview.courseId, expectedCourseRevision: preview.courseRevision,
        profileId: preview.profile.profileId, profileRevision: preview.profile.revision,
        exceptionPolicy: { mode: indexes.length ? "remove_selected" : "preserve",
          exceptions: exceptions.map(({ parameterId, scope }) => ({ parameterId, scope })) }, deadlineAt };
    },
    commit: (request) => adapter.applyCourseAuthoringProfile(request)
  });
  return result(receipt.changed ? "Preferências copiadas para o curso. O conteúdo foi preservado." :
    "O curso já usa essas preferências; nenhuma alteração foi necessária.");
};

function humanCourseTitle(args) {
  return text(args.curso, "curso", 300);
}

function optionalReference(value, field) {
  return value === undefined ? undefined : humanReference(value, field);
}

function courseDeepLink(adapter, course, section, entries = []) {
  if (!course?.id) return null;
  const kinds = { studyUnitId: "study_unit", explanationId: "microsequence_explanation",
    didacticMicrosequenceId: "didactic_microsequence", authoringPartId: "authoring_part", moduleId: "module",
    lessonId: "lesson", topicId: "topic", sourceId: "course_source", annotationId: "anchored_annotation" };
  const selected = entries.find(([key, value]) => kinds[key] && value);
  return createHumanNavigation(adapter, { courseId: course.id, relation: section === "review" ? "observations" : section,
    target: selected ? { kind: kinds[selected[0]], id: selected[1] } : null });
}

async function loadPlan(adapter, principal, course, deadlineAt) {
  return await adapter.getCourseInstructionalPlan({
    principal,
    courseId: course.id,
    recentLimit: 20,
    deadlineAt
  });
}

function planVersion(read) {
  const value = Number(read?.planVersion ?? read?.plan?.version);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new AuthoringApiError(503, "course_service_unavailable", "O planejamento não informou versão corrente.");
  }
  return value;
}

function matchingText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/gu, " ")
    .trim();
}

function textList(value, field, {
  minimum = 0,
  maximum = 64,
  itemMaximum = 2000
} = {}) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    fail(
      "invalid_human_task_argument",
      `${field} precisa conter de ${minimum} a ${maximum} itens.`,
      { field }
    );
  }
  const items = value.map((item, index) => text(item, `${field}[${index}]`, itemMaximum));
  if (new Set(items.map(matchingText)).size !== items.length) {
    fail("duplicate_human_reference", `${field} não pode repetir o mesmo item.`, { field });
  }
  return items;
}

function uniqueTitles(items, field) {
  const seen = new Set();
  for (const [index, item] of items.entries()) {
    const title = matchingText(item.title);
    if (seen.has(title)) {
      fail(
        "duplicate_human_reference",
        `${field}[${index}].titulo repete um título no mesmo contexto.`,
        { field: `${field}[${index}].titulo` }
      );
    }
    seen.add(title);
  }
}

function normalizeCurricularMapArguments(args) {
  const audience = text(args.publico, "publico", 2000);
  const prerequisites = textList(args.preRequisitos, "preRequisitos", { maximum: 64 });
  const scopeItems = textList(args.itensDeEscopo, "itensDeEscopo", {
    minimum: 1,
    maximum: 256
  });
  if (!Array.isArray(args.modulos) || args.modulos.length > 64) {
    fail("invalid_human_task_argument", "modulos precisa conter de 0 a 64 módulos.", {
      field: "modulos"
    });
  }
  const scopeByText = new Map(scopeItems.map((statement) => [matchingText(statement), statement]));
  const microsequenceTitles = new Map();
  let microsequenceOrder = 0;
  const modules = args.modulos.map((rawModule, moduleIndex) => {
    const moduleField = `modulos[${moduleIndex}]`;
    const moduleValue = plainObject(rawModule, moduleField);
    exactFields(moduleValue, new Set(["titulo", "objetivo", "licoes"]));
    if (!Array.isArray(moduleValue.licoes) || moduleValue.licoes.length < 1 ||
        moduleValue.licoes.length > 64) {
      fail("invalid_human_task_argument", `${moduleField}.licoes precisa conter de 1 a 64 lições.`, {
        field: `${moduleField}.licoes`
      });
    }
    const lessons = moduleValue.licoes.map((rawLesson, lessonIndex) => {
      const lessonField = `${moduleField}.licoes[${lessonIndex}]`;
      const lessonValue = plainObject(rawLesson, lessonField);
      exactFields(lessonValue, new Set(["titulo", "objetivo", "microssequencias"]));
      if (!Array.isArray(lessonValue.microssequencias) ||
          lessonValue.microssequencias.length < 1 ||
          lessonValue.microssequencias.length > 64) {
        fail(
          "invalid_human_task_argument",
          `${lessonField}.microssequencias precisa conter de 1 a 64 itens.`,
          { field: `${lessonField}.microssequencias` }
        );
      }
      const microsequences = lessonValue.microssequencias.map((rawMicrosequence, index) => {
        const field = `${lessonField}.microssequencias[${index}]`;
        const item = plainObject(rawMicrosequence, field);
        exactFields(item, new Set(["titulo", "objetivo", "dependencias", "cobertura", "explicacao"]));
        const support = plainObject(item.explicacao, `${field}.explicacao`);
        exactFields(support, new Set(["proposito", "pressupostos", "relacoes", "fontesPrevistas"]));
        const title = text(item.titulo, `${field}.titulo`, 300);
        const key = matchingText(title);
        if (microsequenceTitles.has(key)) {
          fail(
            "duplicate_human_reference",
            `O título da microssequência “${title}” se repete no mapa curricular.`,
            { field: `${field}.titulo` }
          );
        }
        const dependencies = textList(item.dependencias, `${field}.dependencias`, {
          maximum: 64,
          itemMaximum: 300
        });
        const coverage = textList(item.cobertura, `${field}.cobertura`, { maximum: 64 })
          .map((statement) => {
            const canonical = scopeByText.get(matchingText(statement));
            if (!canonical) {
              fail(
                "curricular_scope_item_not_found",
                `A cobertura “${statement}” não pertence ao escopo declarado.`,
                { field: `${field}.cobertura` }
              );
            }
            return canonical;
          });
        const normalized = {
          title,
          objective: text(item.objetivo, `${field}.objetivo`, 2000),
          dependencies,
          coverage,
          explanationPlan: {
            purpose: text(support.proposito, `${field}.explicacao.proposito`, 2000),
            prerequisites: textList(support.pressupostos, "pressupostos", { maximum: 64 }),
            relations: textList(support.relacoes, "relacoes", { maximum: 64 }),
            sourceIds: textList(support.fontesPrevistas, "fontesPrevistas", { maximum: 32 })
          },
          order: microsequenceOrder
        };
        microsequenceTitles.set(key, normalized);
        microsequenceOrder += 1;
        return normalized;
      });
      uniqueTitles(microsequences, `${lessonField}.microssequencias`);
      return {
        title: text(lessonValue.titulo, `${lessonField}.titulo`, 300),
        objective: text(lessonValue.objetivo, `${lessonField}.objetivo`, 2000),
        microsequences
      };
    });
    uniqueTitles(lessons, `${moduleField}.licoes`);
    return {
      title: text(moduleValue.titulo, `${moduleField}.titulo`, 300),
      objective: text(moduleValue.objetivo, `${moduleField}.objetivo`, 2000),
      lessons
    };
  });
  uniqueTitles(modules, "modulos");

  for (const moduleValue of modules) {
    for (const lesson of moduleValue.lessons) {
      for (const microsequence of lesson.microsequences) {
        microsequence.dependencies = microsequence.dependencies.map((reference) => {
          const dependency = microsequenceTitles.get(matchingText(reference));
          if (!dependency) {
            fail(
              "curricular_dependency_not_found",
              `A dependência “${reference}” não pertence ao mapa curricular.`,
              { microsequence: microsequence.title }
            );
          }
          if (dependency.order >= microsequence.order) {
            fail(
              "curricular_dependency_out_of_order",
              `A dependência “${dependency.title}” precisa aparecer antes de “${microsequence.title}”.`,
              { microsequence: microsequence.title, dependency: dependency.title }
            );
          }
          return dependency.title;
        });
        delete microsequence.order;
      }
    }
  }
  return { approved: false, audience, prerequisites, scopeItems, modules };
}

async function loadAllCourseEntities(adapter, principal, course, deadlineAt) {
  const items = [];
  let afterEntityType = null;
  let afterEntityId = null;
  for (let pageNumber = 0; pageNumber < MAX_CONTEXT_PAGES; pageNumber += 1) {
    const page = await adapter.listCourseEntities({
      principal,
      courseId: course.id,
      expectedRevision: course.revision,
      limit: 1000,
      afterEntityType,
      afterEntityId,
      deadlineAt
    });
    if (!Array.isArray(page?.items)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A estrutura corrente do curso é inválida."
      );
    }
    items.push(...page.items);
    if (!page.hasMore) return items;
    afterEntityType = page.nextCursor?.entityType ?? null;
    afterEntityId = page.nextCursor?.entityId ?? null;
    if (!afterEntityType || !afterEntityId) break;
  }
  throw new AuthoringApiError(
    413,
    "course_structure_too_large",
    "A estrutura do curso excede o limite; reduza o recorte antes de salvar a parte."
  );
}

function curricularMapFromPlan(planRead) {
  const plan = planRead?.plan || {};
  if (!plan.curriculum || !Array.isArray(plan.curriculum.modules) ||
      !Array.isArray(plan.declaredPrerequisites) ||
      !Array.isArray(plan.curriculumScopeItems) ||
      !new Set(["absent", "draft", "approved"]).has(plan.curriculumMapStatus)) return null;
  return {
    approval: plan.curriculumMapStatus,
    audience: plan.audience ?? "",
    prerequisites: plan.declaredPrerequisites,
    scopeItems: plan.curriculumScopeItems,
    modules: plan.curriculum.modules
  };
}

function internalIdentity(value, kind) {
  if (!value || typeof value !== "object") return null;
  return value[`${kind}Id`] ?? value.id ?? null;
}

function itemStatement(value) {
  if (typeof value === "string") return value;
  return value?.statement ?? value?.title ?? value?.name ?? "";
}

function internalMapCollections(map) {
  const modules = Array.isArray(map?.modules) ? map.modules : [];
  const scopeItems = Array.isArray(map?.scopeItems) ? map.scopeItems : [];
  const microsequences = modules.flatMap((moduleValue) =>
    (Array.isArray(moduleValue?.lessons) ? moduleValue.lessons : []).flatMap((lesson) =>
      (Array.isArray(lesson?.microsequences) ? lesson.microsequences : []).map((microsequence) => ({
        ...microsequence,
        module: moduleValue,
        lesson
      }))));
  return { modules, scopeItems, microsequences };
}

function semanticCurricularMap(map) {
  if (!map) return null;
  const { modules, scopeItems, microsequences } = internalMapCollections(map);
  const titleByMicrosequenceId = new Map(microsequences
    .map((item) => [internalIdentity(item, "microsequence"), item.title])
    .filter(([id, title]) => id && title));
  const titleByText = new Map(microsequences
    .map((item) => [matchingText(item.title), item.title]));
  const scopeById = new Map(scopeItems
    .map((item) => [internalIdentity(item, "scopeItem"), itemStatement(item)])
    .filter(([id, statement]) => id && statement));
  const scopeByText = new Map(scopeItems
    .map((item) => [matchingText(itemStatement(item)), itemStatement(item)]));
  const scopeStatementsByMicrosequenceId = new Map();
  for (const scopeItem of scopeItems) {
    for (const target of Array.isArray(scopeItem?.curriculumTargets)
      ? scopeItem.curriculumTargets
      : []) {
      for (const microsequenceId of Array.isArray(target?.didacticMicrosequenceIds)
        ? target.didacticMicrosequenceIds
        : []) {
        const statements = scopeStatementsByMicrosequenceId.get(microsequenceId) ?? [];
        statements.push(itemStatement(scopeItem));
        scopeStatementsByMicrosequenceId.set(microsequenceId, statements);
      }
    }
  }
  const referencedTitle = (reference) => {
    const value = typeof reference === "object" && reference !== null
      ? internalIdentity(reference, "microsequence") ?? reference.title
      : reference;
    return titleByMicrosequenceId.get(value) ?? titleByText.get(matchingText(value)) ?? String(value || "");
  };
  const referencedScope = (reference) => {
    const value = typeof reference === "object" && reference !== null
      ? internalIdentity(reference, "scopeItem") ?? itemStatement(reference)
      : reference;
    return scopeById.get(value) ?? scopeByText.get(matchingText(value)) ?? String(value || "");
  };
  return {
    audience: String(map.audience || ""),
    prerequisites: (Array.isArray(map.prerequisites) ? map.prerequisites : [])
      .map(itemStatement),
    scopeItems: scopeItems.map(itemStatement),
    modules: modules.map((moduleValue) => ({
      title: String(moduleValue?.title || ""),
      objective: String(moduleValue?.objective ?? moduleValue?.goal ?? ""),
      lessons: (Array.isArray(moduleValue?.lessons) ? moduleValue.lessons : []).map((lesson) => ({
        title: String(lesson?.title || ""),
        objective: String(lesson?.objective ?? lesson?.goal ?? ""),
        microsequences: (Array.isArray(lesson?.microsequences) ? lesson.microsequences : [])
          .map((microsequence) => ({
            title: String(microsequence?.title || ""),
            objective: String(microsequence?.objective ?? microsequence?.goal ?? ""),
            ...(microsequence.explanationPlan ? { explanationPlan: structuredClone(microsequence.explanationPlan) } : {}),
            dependencies: (Array.isArray(microsequence?.dependencyMicrosequenceIds)
              ? microsequence.dependencyMicrosequenceIds
              : Array.isArray(microsequence?.dependencies)
                ? microsequence.dependencies
                : Array.isArray(microsequence?.dependsOn) ? microsequence.dependsOn : [])
              .map(referencedTitle),
            coverage: (Array.isArray(microsequence?.scopeItemIds)
              ? microsequence.scopeItemIds
              : Array.isArray(microsequence?.coverage)
                ? microsequence.coverage
                : Array.isArray(microsequence?.covers)
                  ? microsequence.covers
                  : scopeStatementsByMicrosequenceId.get(
                    internalIdentity(microsequence, "microsequence")
                  ) ?? [])
              .map(referencedScope)
          }))
      }))
    }))
  };
}

function semanticMapFromInput(input) {
  return {
    audience: input.audience,
    prerequisites: input.prerequisites,
    scopeItems: input.scopeItems,
    modules: input.modules.map(({ title, objective, lessons }) => ({
      title,
      objective,
      lessons: lessons.map(({ title: lessonTitle, objective: lessonObjective, microsequences }) => ({
        title: lessonTitle,
        objective: lessonObjective,
        microsequences: microsequences.map(({ title: microTitle, objective: microObjective,
          dependencies, coverage, explanationPlan }) => ({
          title: microTitle,
          objective: microObjective,
          ...(explanationPlan ? { explanationPlan: structuredClone(explanationPlan) } : {}),
          dependencies,
          coverage
        }))
      }))
    }))
  };
}

function sameCurricularMap(currentMap, input) {
  return canonicalAuthoringValue(semanticCurricularMap(currentMap)) ===
    canonicalAuthoringValue(semanticMapFromInput(input));
}

function matchingInternalChild(items, title) {
  const matches = items.filter((item) => matchingText(item?.title) === matchingText(title));
  return matches.length === 1 ? matches[0] : null;
}

async function buildCurricularMapWrite({ state, input, newId }) {
  const currentMap = curricularMapFromPlan(state.plan);
  if (input.modules.length === 0 && internalMapCollections(currentMap).modules.length > 0) {
    fail("curricular_map_bootstrap_conflict",
      "O mapa já contém módulos. Retome o planejamento salvo e use salvar_ramo_curricular para continuar sem apagar os ramos existentes.",
      null, 409);
  }
  if (input.approved && (!currentMap || currentMap.approval === "absent" ||
      !sameCurricularMap(currentMap, input))) {
    fail(
      "curricular_map_draft_mismatch",
      "A aprovação precisa corresponder exatamente ao mapa curricular que estava disponível para inspeção.",
      null,
      409
    );
  }
  if (input.approved) {
    const covered = new Set(input.modules.flatMap(({ lessons }) =>
      lessons.flatMap(({ microsequences }) =>
        microsequences.flatMap(({ coverage }) => coverage.map(matchingText)))));
    const missing = input.scopeItems.filter((statement) => !covered.has(matchingText(statement)));
    if (missing.length) {
      fail(
        "curricular_scope_incomplete",
        "O mapa curricular não pode ser aprovado enquanto houver item obrigatório sem cobertura.",
        { missing }
      );
    }
  }
  const current = internalMapCollections(currentMap);
  const currentScopeByText = new Map(current.scopeItems
    .map((item) => [matchingText(itemStatement(item)), item]));
  const scopeItems = [];
  for (const [position, statement] of input.scopeItems.entries()) {
    const existing = currentScopeByText.get(matchingText(statement));
    scopeItems.push({
      id: internalIdentity(existing, "scopeItem") ?? await newId(`curricular-scope:${position}`),
      position,
      statement
    });
  }
  const scopeIdByText = new Map(scopeItems.map(({ id, statement }) => [matchingText(statement), id]));
  const modules = [];
  const microsequenceIdByText = new Map();
  for (const [modulePosition, definition] of input.modules.entries()) {
    const currentModule = matchingInternalChild(current.modules, definition.title);
    const moduleId = internalIdentity(currentModule, "module") ??
      await newId(`curricular-module:${modulePosition}`);
    const currentLessons = Array.isArray(currentModule?.lessons) ? currentModule.lessons : [];
    const lessons = [];
    for (const [lessonPosition, lessonDefinition] of definition.lessons.entries()) {
      const currentLesson = matchingInternalChild(currentLessons, lessonDefinition.title);
      const lessonId = internalIdentity(currentLesson, "lesson") ??
        await newId(`curricular-lesson:${modulePosition}:${lessonPosition}`);
      const currentMicrosequences = Array.isArray(currentLesson?.microsequences)
        ? currentLesson.microsequences
        : [];
      const microsequences = [];
      for (const [microsequencePosition, microsequenceDefinition] of
        lessonDefinition.microsequences.entries()) {
        const currentMicrosequence = matchingInternalChild(
          currentMicrosequences,
          microsequenceDefinition.title
        );
        const microsequenceId = internalIdentity(currentMicrosequence, "microsequence") ??
          await newId(
            `curricular-micro:${modulePosition}:${lessonPosition}:${microsequencePosition}`
          );
        microsequenceIdByText.set(matchingText(microsequenceDefinition.title), microsequenceId);
        microsequences.push({
          microsequenceId,
          position: microsequencePosition,
          title: microsequenceDefinition.title,
          objective: microsequenceDefinition.objective,
          explanationPlan: structuredClone(microsequenceDefinition.explanationPlan),
          dependencyTitles: microsequenceDefinition.dependencies,
          scopeItemIds: microsequenceDefinition.coverage.map((statement) =>
            scopeIdByText.get(matchingText(statement)))
        });
      }
      lessons.push({ lessonId, position: lessonPosition, title: lessonDefinition.title,
        objective: lessonDefinition.objective, microsequences });
    }
    modules.push({ moduleId, position: modulePosition, title: definition.title,
      objective: definition.objective, lessons });
  }
  for (const moduleValue of modules) {
    for (const lesson of moduleValue.lessons) {
      for (const microsequence of lesson.microsequences) {
        microsequence.dependencyMicrosequenceIds = microsequence.dependencyTitles.map((title) =>
          microsequenceIdByText.get(matchingText(title)));
        delete microsequence.dependencyTitles;
      }
    }
  }
  return {
    courseId: state.course.id,
    expectedCourseRevision: state.course.revision,
    expectedPlanVersion: planVersion(state.plan),
    approved: input.approved,
    curricularMap: {
      audience: input.audience,
      prerequisites: input.prerequisites,
      scopeItems,
      modules
    }
  };
}

function normalizePartMicrosequenceTitles(value) {
  return textList(value, "microssequencias", {
    minimum: 1,
    maximum: 64,
    itemMaximum: 300
  });
}

async function buildProductionPart({ state, titles, progression, title, intent, position, newId,
  allowDraftMap = false }) {
  const map = curricularMapFromPlan(state.plan);
  if (!map || map.approval === "absent" || map.approval !== "approved" && !allowDraftMap) {
    fail(
      "curricular_map_not_approved",
      curricularMapProductionBlockMessage(!map ? "absent" : map.approval),
      null,
      409
    );
  }
  const partId = state.part?.id ?? await newId("part");
  const parts = Array.isArray(state.plan?.plan?.parts) ? state.plan.plan.parts : [];
  const mapMicrosequences = internalMapCollections(map).microsequences;
  const entityIds = new Set((state.entities || [])
    .filter((row) => row?.entityType === "microsequence")
    .map((row) => row.entityId));
  const selectedIds = new Set();
  const microsequences = titles.map((microsequenceTitle, position) => {
    const matches = mapMicrosequences.filter((item) =>
      matchingText(item.title) === matchingText(microsequenceTitle));
    if (matches.length !== 1) {
      fail(
        matches.length ? "ambiguous_human_reference" : "human_reference_not_found",
        `A microssequência “${microsequenceTitle}” não corresponde a um ponto único do mapa curricular.`,
        { title: microsequenceTitle },
        matches.length ? 409 : 404
      );
    }
    const microsequenceId = internalIdentity(matches[0], "microsequence");
    if (!microsequenceId || !entityIds.has(microsequenceId)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O mapa curricular e sua estrutura persistida estão divergentes."
      );
    }
    if (selectedIds.has(microsequenceId)) {
      fail(
        "duplicate_authoring_part_microsequence",
        `A parte repete a microssequência “${microsequenceTitle}”.`,
        { title: microsequenceTitle },
        409
      );
    }
    selectedIds.add(microsequenceId);
    return { microsequenceId, position };
  });
  return {
    courseId: state.course.id,
    expectedCourseRevision: state.course.revision,
    expectedPlanVersion: planVersion(state.plan),
    part: {
      partId,
      position: position ?? state.part?.position ?? parts.length,
      title,
      intent,
      progression,
      microsequences
    }
  };
}

async function resolveTaskContext({ adapter, principal, args, deadlineAt, units = [], planReader = null,
  outlineReader = null, studyUnitReferenceIndex = false }) {
  return await resolveHumanCourseContext({
    adapter,
    principal,
    course: humanCourseTitle(args),
    module: optionalReference(args.modulo, "modulo") ?? null,
    lesson: optionalReference(args.licao, "licao") ?? null,
    part: optionalReference(args.parte, "parte") ?? null,
    microsequence: optionalReference(args.microssequencia, "microssequencia") ?? null,
    studyUnits: units,
    studyUnitReferenceIndex,
    source: optionalReference(args.fonte, "fonte") ?? null,
    planReader,
    outlineReader,
    deadlineAt
  });
}

function focusedPart(plan, resolvedPart = null) {
  if (resolvedPart) return resolvedPart;
  const parts = Array.isArray(plan?.plan?.parts) ? plan.plan.parts : [];
  return parts.at(-1) ?? null;
}

function humanCurricularMap(map, status) {
  if (!map) return { situacao: status };
  return {
    situacao: status,
    publico: map.audience,
    preRequisitos: map.prerequisites,
    modulos: map.modules.map((moduleValue, moduleIndex) => ({
      posicao: moduleIndex + 1,
      titulo: moduleValue.title,
      objetivo: moduleValue.objective,
      licoes: moduleValue.lessons.map((lesson, lessonIndex) => ({
        posicao: lessonIndex + 1,
        titulo: lesson.title,
        objetivo: lesson.objective,
        microssequencias: lesson.microsequences.map((microsequence, index) => ({
          posicao: index + 1,
          titulo: microsequence.title,
          objetivo: microsequence.objective,
          dependencias: microsequence.dependencies,
          cobertura: microsequence.coverage,
          ...(microsequence.explanationPlan ? { explicacao: {
            proposito: microsequence.explanationPlan.purpose,
            pressupostos: microsequence.explanationPlan.prerequisites,
            relacoes: microsequence.explanationPlan.relations,
            quantidadeDeFontesPrevistas: microsequence.explanationPlan.sourceIds.length,
            consultaDasFontes: "Fontes previstas orientam a produção; os vínculos do conteúdo produzido são inspecionados em Fontes."
          } } : {})
        }))
      }))
    }))
  };
}

function planConfirmationContext(plan) {
  const status = plan?.plan?.curriculumMapStatus;
  return {
    titulo: plan?.plan?.title ?? null,
    revisaoDoCurso: plan.courseRevision,
    mapaCurricular: { situacao: status === "approved" ? "aprovado" : status === "draft" ? "rascunho" : "ainda não proposto" },
    ...(plan.mapApprovalReference ? { referenciaParaAprovar: plan.mapApprovalReference } : {})
  };
}

function projectedPlanContext(plan, part) {
  const source = plan?.plan || {};
  const storedMap = curricularMapFromPlan(plan);
  const map = semanticCurricularMap(storedMap);
  const mapStatus = storedMap?.approval === "approved"
    ? "aprovado"
    : storedMap ? "rascunho" : "ainda não proposto";
  const coverageLocations = new Map((map?.scopeItems || []).map((statement) => [
    matchingText(statement),
    []
  ]));
  for (const moduleValue of map?.modules || []) {
    for (const lesson of moduleValue.lessons) {
      for (const microsequence of lesson.microsequences) {
        for (const statement of microsequence.coverage) {
          const locations = coverageLocations.get(matchingText(statement));
          if (locations) locations.push({
            modulo: moduleValue.title,
            licao: lesson.title,
            microssequencia: microsequence.title
          });
        }
      }
    }
  }
  const projectPart = (value) => ({
    posicao: Number(value.position) + 1,
    titulo: value.title,
    intencao: value.intent,
    progressao: value.progression ?? value.progress ?? [],
    microssequencias: Array.isArray(value.microsequences)
      ? value.microsequences.map((item, index) => ({
          posicao: Number(item.productionPosition ?? item.position ?? index) + 1,
          titulo: item.title ?? null
        }))
      : []
  });
  return {
    titulo: source.title ?? null,
    objetivo: source.objective ?? null,
    ...(plan?.mapApprovalReference ? { referenciaParaAprovar: plan.mapApprovalReference } : {}),
    mapaCurricular: humanCurricularMap(map, mapStatus),
    cobertura: [...coverageLocations.entries()].map(([normalizedStatement, previstaEm]) => ({
      item: map.scopeItems.find((statement) => matchingText(statement) === normalizedStatement),
      situacao: previstaEm.length ? "prevista" : "sem cobertura",
      previstaEm
    })),
    partesDeProducao: Array.isArray(source.parts) ? source.parts.map(projectPart) : [],
    parteEmFoco: part ? projectPart(part) : null
  };
}

function focusedReviewPlan(plan, part, units, microsequences = []) {
  const projected = projectedPlanContext(plan, part);
  const titles = new Set(units.map(item => item.curriculumPath?.didacticMicrosequence?.title).filter(Boolean));
  microsequences.forEach(item => titles.add(item.title));
  const modules = projected.mapaCurricular.modulos ?? [];
  const micros = modules.flatMap(module => module.licoes.flatMap(lesson => lesson.microssequencias));
  const relevant = new Set(titles);
  micros.filter(micro => titles.has(micro.titulo)).forEach(micro =>
    micro.dependencias.forEach(title => relevant.add(title)));
  return {
    titulo: projected.titulo, objetivo: projected.objetivo,
    mapaCurricular: { ...projected.mapaCurricular, modulos: modules.map(module => ({ ...module,
      licoes: module.licoes.map(lesson => ({ ...lesson,
        microssequencias: lesson.microssequencias.filter(micro => relevant.has(micro.titulo))
      })).filter(lesson => lesson.microssequencias.length)
    })).filter(module => module.licoes.length) },
    cobertura: projected.cobertura.filter(item => item.previstaEm.some(location => titles.has(location.microssequencia)))
      .map(item => ({ ...item, previstaEm: item.previstaEm.filter(location => titles.has(location.microssequencia)) })),
    parteEmFoco: projected.parteEmFoco ? { ...projected.parteEmFoco,
      microssequencias: projected.parteEmFoco.microssequencias.filter(item => titles.has(item.titulo)) } : null
  };
}
function humanCourseSelectionSchema() {
  return inputSchema({ curso: COURSE_SCHEMA, parte: HUMAN_REFERENCE_SCHEMA,
    microssequencia: HUMAN_REFERENCE_SCHEMA, unidade: HUMAN_REFERENCE_SCHEMA }, ["curso"]);
}

async function listUnitsForContext({ adapter, principal, resolved, deadlineAt, limit = 24 }) {
  const scopeKind = resolved.microsequence
    ? "didactic_microsequence"
    : resolved.part
      ? "authoring_part"
      : "course";
  const items = [];
  const seenIds = new Set();
  const seenCursors = new Set();
  let cursorStudyUnitId = null;
  for (let pageIndex = 0; pageIndex < MAX_CONTEXT_PAGES; pageIndex += 1) {
    const cursorKey = cursorStudyUnitId ?? "null";
    if (seenCursors.has(cursorKey)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A paginação de unidades repetiu o mesmo ponto."
      );
    }
    seenCursors.add(cursorKey);
    const page = await adapter.listCourseStudyUnits({
      principal,
      courseId: resolved.course.id,
      expectedRevision: resolved.course.revision,
      scopeKind,
      scopeId: resolved.microsequence?.id ?? resolved.part?.id ?? null,
      cursorStudyUnitId,
      direction: "forward",
      limit,
      maxBytes: 512 * 1024,
      inspectionVersion: 2,
      deadlineAt
    });
    if (!page || typeof page !== "object" || !Array.isArray(page.items)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A lista de unidades é inválida."
      );
    }
    for (const item of page.items) {
      const id = item?.studyUnit?.id;
      if (typeof id !== "string" || !id || seenIds.has(id)) continue;
      seenIds.add(id);
      items.push(item);
    }
    if (page.hasMore !== true) return { items, hasMore: false, nextCursor: null };
    const next = page.nextCursor?.studyUnitId;
    if (typeof next !== "string" || !next) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A lista de unidades perdeu o ponto de retomada."
      );
    }
    cursorStudyUnitId = next;
  }
  throw new AuthoringApiError(
    503,
    "course_service_unavailable",
    "A leitura de unidades excedeu o limite seguro de paginação."
  );
}

function focalMicrosequences(resolved, units = resolved.studyUnits ?? []) {
  const all = new Map();
  for (const moduleValue of resolved.plan?.plan?.curriculum?.modules ?? []) {
    for (const lesson of moduleValue.lessons ?? []) for (const value of lesson.microsequences ?? []) {
      const id = internalIdentity(value, "microsequence");
      if (id) all.set(id, { ...value, id });
    }
  }
  for (const part of resolved.plan?.plan?.parts ?? []) for (const value of part.microsequences ?? []) {
    all.set(value.id, { ...all.get(value.id), ...value });
  }
  if (resolved.microsequence) return [{ ...all.get(resolved.microsequence.id), ...resolved.microsequence }];
  const ids = resolved.studyUnits?.length
    ? new Set(units.map(value => value.curriculumPath?.didacticMicrosequence?.id).filter(Boolean))
    : resolved.part ? new Set((resolved.part.microsequences ?? []).map(value => value.id)) : null;
  return [...all.values()].filter(value => ids === null || ids.has(value.id));
}

// Curso/parte sem seleção explícita: corpos acompanham a página de unidades; explicações
// sem unidade no escopo aparecem só na primeira página. O outline já fornece o índice
// completo, então esta projeção não precisa de outra leitura nem altera os demais handlers.
function reviewPageMicrosequences({ resolved, outline, unitPage, continuation, selectedUnits }) {
  if (resolved.microsequence || selectedUnits || (!resolved.part && (resolved.module || resolved.lesson))) {
    return focalMicrosequences(resolved, unitPage.items);
  }
  const all = focalMicrosequences({ ...resolved, studyUnits: [] }, unitPage.items);
  const studyUnitIndex = outline?.plan?.studyUnits;
  if (!Array.isArray(studyUnitIndex)) {
    fail("course_service_unavailable", "O índice compacto de unidades está indisponível para projetar as explicações da página.", null, 503);
  }
  const microIds = new Set(all.map(item => item.id));
  const scopedUnitIndex = resolved.part
    ? studyUnitIndex.filter(item => item.authoringPartId === resolved.part.id)
    : studyUnitIndex;
  const unitMicroIds = new Set();
  for (const item of scopedUnitIndex) {
    const id = item?.curriculumPath?.didacticMicrosequenceId;
    if (typeof id !== "string" || !microIds.has(id)) {
      fail("course_revision_conflict", "O índice de unidades divergiu do escopo curricular; repita a consulta.", null, 409);
    }
    unitMicroIds.add(id);
  }
  const pageMicroIds = new Set(unitPage.items.map(item => item?.curriculumPath?.didacticMicrosequence?.id).filter(Boolean));
  if ([...pageMicroIds].some(id => !microIds.has(id))) {
    fail("course_revision_conflict", "A página de unidades divergiu do escopo curricular; repita a consulta.", null, 409);
  }
  const includeEmpty = continuation.p === null;
  return all.filter(item => pageMicroIds.has(item.id) || includeEmpty && !unitMicroIds.has(item.id));
}

function projectObservations(items) {
  return { items: items.map(item => ({ ...item,
    ...(item.provenance?.origin === "author" && ["open", "considered"].includes(item.state) && item.targets?.length
      ? { referenciasComparacao: item.targets.filter(target => target.state === "pending").map(target =>
        normalizeObservationComparisonReference({ annotationId: item.annotationId, annotationVersion: item.annotationVersion,
          targetSetVersion: item.targetSetVersion, targetKind: target.kind, targetId: target.id })) } : {}),
    ...(item.provenance?.origin === "author" && ["open", "considered"].includes(item.state) && item.targets?.some(target => target.state === "pending")
      ? { referenciaDecisao: { annotationId: item.annotationId, annotationVersion: item.annotationVersion,
        targetSetVersion: item.targetSetVersion, targets: item.targets.filter(target => target.state === "pending")
          .map(target => ({ kind: target.kind, id: target.id, expectedBasisHash: target.current?.hash ?? null })) } } : {}),
    ...(item.provenance?.origin === "author" && ["open", "considered"].includes(item.state) &&
        ["study_unit", "microsequence_explanation"].includes(item.target?.kind)
      ? { referenciaObservacao: normalizeCourseObservationCorrectionReferences([{
        annotationId: item.annotationId, annotationVersion: item.annotationVersion,
        targetKind: item.target.kind, targetId: item.target.id
      }])[0] } : {})
  })) };
}

async function readObservations({ adapter, principal, resolved, args, deadlineAt,
  scopeUnits = null, scopeMicrosequences = null, stateStamp = null }) {
  const selected = resolved.studyUnits ?? [];
  const micros = scopeMicrosequences ?? focalMicrosequences(resolved, scopeUnits ?? selected);
  const partUnitIds = !selected.length && !resolved.microsequence && resolved.part
    ? new Set((scopeUnits ?? (await listUnitsForContext({ adapter, principal, resolved, deadlineAt })).items)
      .map(item => item?.studyUnit?.id).filter(Boolean)) : null;
  const microIds = new Set(micros.map(value => value.id));
  const hierarchies = selected.length
    ? selected.map(({ studyUnit }) => ({ target: { kind: "study_unit", id: studyUnit.id }, includeDescendants: false }))
    : [resolved.microsequence
      ? { target: { kind: "didactic_microsequence", id: resolved.microsequence.id }, includeDescendants: true }
      : { target: { kind: "course", id: resolved.course.id }, includeDescendants: true }];
  // A microssequência e sua explicação têm alvos distintos na fila.
  if (selected.length || resolved.microsequence) hierarchies.push(...micros.map(value => ({
    target: { kind: "microsequence_explanation", id: value.id }, includeDescendants: false
  })));
  const items = [];
  let annotationSetVersion = null;
  for (const hierarchy of hierarchies) {
    let cursor = null;
    const seen = new Set();
    for (let pageIndex = 0; pageIndex < MAX_CONTEXT_PAGES; pageIndex += 1) {
      const page = await adapter.getCourseAnchoredAnnotations({ principal,
        courseId: resolved.course.id, expectedCourseRevision: resolved.course.revision, annotationSetVersion,
        query: { mode: "inbox", origins: [], channels: [],
          states: args.somenteAbertas === false ? [] : ["open", "considered"], categories: [],
          includeUncategorized: true, subjectIds: [], hierarchy, annotationId: null },
        cursor, limit: 24, deadlineAt });
      if (!Array.isArray(page?.items) || annotationSetVersion !== null && page.annotationSetVersion !== annotationSetVersion) {
        fail("course_service_unavailable", "A fila mudou ou sua leitura está incompleta; releia o recorte.", null, 503);
      }
      annotationSetVersion = page.annotationSetVersion ?? null;
      // A própria leitura de observações já resolve as duas versões independentes
      // (revisão do curso e conjunto de observações); quem pedir o carimbo recebe o
      // valor que este recorte realmente reflete, sem leitura adicional.
      if (stateStamp) stateStamp.annotationSetVersion = annotationSetVersion;
      items.push(...page.items);
      if (page.nextCursor == null && !page.hasMore) break;
      if (typeof page.nextCursor !== "string" || !page.nextCursor || seen.has(page.nextCursor) || pageIndex === MAX_CONTEXT_PAGES - 1) {
        fail("course_service_unavailable", "A paginação de observações perdeu o ponto de retomada.", null, 503);
      }
      seen.add(page.nextCursor);
      cursor = page.nextCursor;
    }
  }
  const uniqueItems = [...new Map(items.map((item, index) => [
    item.annotationId ?? item.id ?? `${index}:${JSON.stringify(item)}`, item
  ])).values()];
  const focal = partUnitIds === null ? uniqueItems : uniqueItems.filter(item => {
    if (courseObservationTargets(item).some(target => target.kind === "study_unit" && partUnitIds.has(target.id) ||
      target.kind === "microsequence_explanation" && microIds.has(target.id))) return true;
    if (item.target?.kind === "study_unit" && partUnitIds.has(item.target.id)) return true;
    if (["didactic_microsequence", "microsequence_explanation"].includes(item.target?.kind) && microIds.has(item.target.id)) return true;
    return [item.target?.currentPath, item.target?.observedPath].some(path => Array.isArray(path) && path.some(entry =>
      entry?.kind === "study_unit" && partUnitIds.has(entry.id) ||
      ["didactic_microsequence", "microsequence_explanation"].includes(entry?.kind) && microIds.has(entry.id)));
  });
  focal.sort((left, right) => String(left.createdAt ?? left.provenance?.capturedAt ?? "").localeCompare(
    String(right.createdAt ?? right.provenance?.capturedAt ?? "")) || String(left.annotationId ?? left.id).localeCompare(String(right.annotationId ?? right.id)));
  return projectObservations(focal);
}

function humanDesignOrigin(value) {
  return {
    automatic: "calibração contextual",
    author: "definida pela pessoa autora",
    research_condition: "condição de pesquisa",
    system_default: "escolha contextual pendente"
  }[value] ?? "origem não informada";
}

function humanDesignScope(value) {
  return {
    course: "curso",
    module: "módulo",
    lesson: "lição",
    didactic_microsequence: "microssequência",
    study_unit: "unidade de estudo"
  }[value] ?? null;
}

function projectConfiguration(read) {
  const definitionById = new Map((read?.definitions ?? []).map((definition) => [
    definition.id,
    definition
  ]));
  const effectivePolicy = read?.componentPolicy?.effectiveAssignment ?? null;
  const parameters = Array.isArray(read?.parameters)
    ? read.parameters.map((parameter) => ({
        nome: humanParameterLabel(parameter.parameterId, definitionById),
        campo: definitionById.get(parameter.parameterId)?.humanField,
        unidade: definitionById.get(parameter.parameterId)?.unitLabel,
        modo: parameter.effectiveAssignment?.mode,
        valorLocal: parameter.localAssignment?.value ?? null,
        valorEfetivo: parameter.effectiveAssignment?.value ?? null,
        herdado: parameter.effectiveAssignment?.inherited ?? false,
        origem: humanDesignOrigin(parameter.effectiveAssignment?.origin),
        motivo: parameter.effectiveAssignment?.reason ?? null,
        escopoDeOrigem: humanDesignScope(parameter.effectiveAssignment?.sourceScope?.kind),
        conflitos: structuredClone(parameter.conflicts ?? [])
      }))
    : [];
  return {
    natureza: "intenção solicitada, não configuração aplicada",
    escopo: read?.scopeContext?.current?.label ?? null,
    parametros: parameters,
    precisaDeCalibracaoContextual: Array.isArray(read?.parameters) &&
      read.parameters.some((parameter) =>
        parameter?.effectiveAssignment?.value === null),
    direcaoEditorial: {
      local: read?.guidance?.localAssignment?.guidance ?? null,
      efetiva: Array.isArray(read?.guidance?.effectiveAssignments)
        ? read.guidance.effectiveAssignments.map((assignment) => ({
            orientacao: assignment.guidance,
            origem: humanDesignOrigin(assignment.origin),
            motivo: assignment.reason,
            escopoDeOrigem: humanDesignScope(assignment.sourceScope?.kind)
          }))
        : []
    },
    politicaDeComponentes: effectivePolicy == null ? null : {
      politica: withoutTechnicalState(effectivePolicy.policy),
      herdada: effectivePolicy.inherited ?? false,
      origem: humanDesignOrigin(effectivePolicy.origin),
      motivo: effectivePolicy.reason ?? null,
      escopoDeOrigem: humanDesignScope(effectivePolicy.sourceScope?.kind)
    }
  };
}

// H2: a retomada sem foco é um resumo do curso, não um inventário. Declarar o
// alcance evita que a ausência na amostra seja lida como ausência no curso e
// dispare recriação de conteúdo já salvo, inclusive rascunhos.
const COURSE_RESUME_SCOPE = Object.freeze({
  resumo: "Objetivo, público disponível, processo de autoria e situação do mapa curricular.",
  naoInclui: "Unidades e explicações materializadas, inclusive em rascunho; a ausência neste resumo não indica ausência no curso.",
  comoLerConteudo: "retomar_curso com parte ou microssequência mostra a explicação planejada ou salva. Se o próximo passo depender de ensino anterior, leia as unidades pertinentes em preparar_revisao. O mapa só indica o que foi previsto."
});

HUMAN_TASK_HANDLERS.retomar_curso = async ({ adapter, principal, args, deadlineAt }) => {
  if (args.titulo === undefined) {
    exactFields(args, new Set(["titulo", "continuacao"]));
    const continuation = await openHumanReadContinuation({ args,
      course: { id: principal.actorId, revision: 0 }, task: 'retomar_curso' });
    let cursor = null;
    try {
      cursor = continuation.p === null ? null : JSON.parse(continuation.p);
      if (cursor !== null && (typeof cursor.beforeId !== 'string' || typeof cursor.beforeUpdatedAt !== 'string' ||
          Object.keys(cursor).sort().join(',') !== 'beforeId,beforeUpdatedAt')) throw Error();
    } catch { fail('invalid_read_continuation', 'A continuação da lista de cursos é inválida.'); }
    const page = await adapter.listCourses({
      principal,
      query: "",
      limit: 12,
      beforeUpdatedAt: cursor?.beforeUpdatedAt ?? null,
      beforeId: cursor?.beforeId ?? null,
      deadlineAt
    });
    if (!Array.isArray(page?.items) || page.hasMore && (!page.nextCursor ||
        typeof page.nextCursor.beforeId !== 'string' || typeof page.nextCursor.beforeUpdatedAt !== 'string' ||
        JSON.stringify(page.nextCursor) === continuation.p)) {
      fail('course_service_unavailable', 'A lista de cursos perdeu o ponto de continuação.', null, 503);
    }
    return result(
      page?.items?.length === 1
        ? "Encontrei um curso para retomar."
        : `Este trecho contém ${page?.items?.length ?? 0} cursos para retomar.`,
      {
        nextDecision: page?.items?.length > 1 ? "Qual curso você quer retomar?" : null,
        context: await paginateHumanReadContext(withoutTechnicalState({ courses: page.items }),
          { state: continuation, nextPage: page.hasMore ? JSON.stringify(page.nextCursor) : null })
      }
    );
  }
  const autonomous = humanAutonomyArgument(args);
  const titulo = text(args.titulo, "titulo", 300);
  const focusedRequest = args.parte !== undefined || args.microssequencia !== undefined;
  const resolved = await resolveHumanCourseContext({
    adapter, principal, course: titulo, part: optionalReference(args.parte, "parte") ?? null,
    microsequence: optionalReference(args.microssequencia, "microssequencia") ?? null, deadlineAt
  });
  const plan = resolved.plan ?? await loadPlan(adapter, principal, resolved.course, deadlineAt);
  const part = resolved.microsequence && !resolved.part ? null : focusedPart(plan, resolved.part);
  const focal = { ...resolved, plan, part };
  const continuation = await openHumanReadContinuation({ args, course: resolved.course, task: "retomar_curso" });
  const [process, observations, explanations] = await Promise.all([
    currentAuthoringProcessContext({ adapter, principal, resolved: focal, deadlineAt,
      processReference: args.processo ?? null, autonomous }),
    focusedRequest ? readObservations({ adapter, principal, resolved: focal, args: { somenteAbertas: true }, deadlineAt })
      : Promise.resolve({ items: [] }),
    focusedRequest ? explanationReadContext({ adapter, principal, resolved: focal,
      microsequences: focalMicrosequences(focal), deadlineAt }) : Promise.resolve([])
  ]);
  const map = curricularMapFromPlan(plan);
  const confirmation = planConfirmationContext(plan);
  const resume = await learnerResume({ adapter, principal, resolved, deadlineAt });
  const nextDecision = process.processoCorrente.foco === "content"
    ? "Continue a explicação e as fontes da microssequência no foco e na cadência vigentes."
    : process.processoCorrente.pontosDeRevisao.includes("curricular_map")
      ? focusedRequest && map && map.approval !== "approved"
        ? "Inspecione o mapa salvo e suas pendências antes da aprovação."
        : "Confira o planejamento antes de continuar."
      : focusedRequest
        ? "Continue a produção autorizada no recorte e na cadência vigentes."
        : "Escolha uma parte ou microssequência para continuar a produção autorizada.";
  const context = {
    revisaoDoCurso: resolved.course.revision,
    criteriosDeEntrega: COURSE_AUTHORING_DELIVERY_CORE,
    ...(resume ? { revisaoPedagogica: resume.status } : {}),
    ...compactAuthoringProcessContext(process),
    ...(focusedRequest
      ? focusedReviewPlan(plan, part, [], focalMicrosequences(focal))
      : { titulo: confirmation.titulo, objetivo: plan.plan?.objective || resolved.course.goal || null,
          mapaCurricular: { ...confirmation.mapaCurricular, ...(map?.audience ? { publico: map.audience } : {}) },
          alcanceDoResumo: COURSE_RESUME_SCOPE }),
    ...(focusedRequest ? { observations, explicacoes: explanations } : {})
  };
  return result(`Retomei o curso “${resolved.course.title}”.`, {
    deepLink: courseDeepLink(adapter, resolved.course, "planning",
      part?.id ? [["authoringPartId", part.id]] : []),
    nextDecision: resume?.nextDecision ?? nextDecision,
    context: await paginateHumanReadContext(withoutTechnicalState(shareHumanAuditContext(context, resolved.course)), { state: continuation })
  });
};

HUMAN_TASK_HANDLERS.consultar_planejamento = async ({
  adapter, principal, args, deadlineAt
}) => {
  const resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt });
  const plan = resolved.plan || await loadPlan(adapter, principal, resolved.course, deadlineAt);
  const part = resolved.microsequence && !resolved.part ? null : focusedPart(plan, resolved.part);
  const map = curricularMapFromPlan(plan);
  const mapStatus = map?.approval === "approved" ? "aprovado" : map ? "em rascunho" : "ausente";
  const continuation = await openHumanReadContinuation({ args, course: resolved.course, task: "consultar_planejamento" });
  if (args.resumo !== undefined && typeof args.resumo !== "boolean") fail("invalid_human_task_argument", "resumo precisa ser booleano.");
  const focused = args.parte !== undefined || args.microssequencia !== undefined;
  const context = args.resumo === true ? planConfirmationContext(plan) : {
    revisaoDoCurso: resolved.course.revision,
    criteriosDeEntrega: COURSE_AUTHORING_DELIVERY_CORE,
    ...(focused ? focusedReviewPlan(plan, part, [], focalMicrosequences({ ...resolved, plan, part }))
      : projectedPlanContext(plan, part))
  };
  return result(args.resumo === true ? `Consultei a situação do mapa curricular; ele está ${mapStatus}.`
    : focused ? `Li o planejamento no foco solicitado; o mapa está ${mapStatus}.`
      : `Li o mapa curricular global; ele está ${mapStatus}.`, {
    deepLink: courseDeepLink(adapter, resolved.course, "planning",
      part?.id ? [["authoringPartId", part.id]] : []),
    nextDecision: map && map.approval !== "approved"
      ? "Inspecione o mapa completo no AraLearn ou por continuação antes de aprovar ou mudar cobertura, ordem ou ênfase." : null,
    context: await paginateHumanReadContext(withoutTechnicalState(context), { state: continuation })
  });
};

// Escopo de leitura de Fontes por requisição (somente leitura): a mesma chave
// (curso, revisão, modo, fonte, alvo) atende o consumidor de fontes previstas e o de
// vínculos, sem chegar aos fluxos de escrita. Ele vale para uma materialização: o
// fragmento da mesma página entrega o material já lido e não reabre o escopo.
function sourceReadScopeKey({ courseId, revision, mode, sourceId, targetKind, targetId }) {
  return [courseId, revision, mode, sourceId ?? "", targetKind ?? "", targetId ?? ""].join("|");
}

async function explanationReadContext({ adapter, principal, resolved, microsequences, deadlineAt,
  auditoria = false, focal = false, sourceScope = null }) {
  const sourceCache = sourceScope ?? new Map();
  return await Promise.all(microsequences.map(async (microsequence) => {
    const proposal = microsequence.explanationPlan;
    const review = await readReviewContext({ adapter, principal, resolved,
      targetKind: "microsequence_explanation", targetId: microsequence.id, deadlineAt, auditoria });
    // A Explicação compartilhada não é o alvo da unidade: sai só como título e
    // referência, antes de buscar fontes previstas ou vínculos que não serão
    // entregues — nenhuma leitura descartada pode bloquear o alvo selecionado.
    if (!auditoria && focal) return { microssequencia: microsequence.title, ...review };
    const plannedSources = await Promise.all((proposal?.sourceIds ?? []).map(async (sourceId) => {
      const key = sourceReadScopeKey({ courseId: resolved.course.id, revision: resolved.course.revision,
        mode: "source", sourceId, targetKind: null, targetId: null });
      if (!sourceCache.has(key)) sourceCache.set(key, adapter.getCourseSources({
        principal, courseId: resolved.course.id, expectedRevision: resolved.course.revision,
        mode: "source", sourceId, targetKind: null, targetId: null, cursor: null, limit: 1, deadlineAt
      }));
      const read = await sourceCache.get(key);
      if (!Array.isArray(read?.items) || read.items.length !== 1) fail("course_service_unavailable", "Uma fonte prevista não pôde ser inspecionada.", null, 503);
      return withoutTechnicalState(read.items[0]);
    }));
    const citations = microsequence.explanation ? await adapter.getCourseSources({ principal,
      courseId: resolved.course.id, expectedRevision: resolved.course.revision, mode: "target", sourceId: null,
      targetKind: "microsequence_explanation", targetId: microsequence.id, cursor: null, limit: 1, deadlineAt }) : null;
    return {
      microssequencia: microsequence.title,
      proposta: proposal ? { proposito: proposal.purpose, pressupostos: proposal.prerequisites,
        relacoes: proposal.relations, fontesPrevistas: plannedSources } : null,
      conteudo: microsequence.explanation ?? null,
      ...review,
      fontes: citations ? withoutTechnicalState(await humanTargetSourceReferences({
        adapter, principal, course: resolved.course, sources: citations, deadlineAt,
        target: { kind: "microsequence_explanation", content: microsequence.explanation },
        sourceScope
      })) : null
    };
  }));
}

async function readReviewContext({ adapter, principal, resolved, targetKind, targetId, deadlineAt, auditoria = false }) {
  const read = normalizeCourseContentReview(await adapter.getCourseContentReview({ principal,
    courseId: resolved.course.id, targetKind, targetId, deadlineAt }), { courseId: resolved.course.id, targetKind, targetId });
  if (read.courseRevision !== resolved.course.revision) fail("course_revision_conflict", "O objeto mudou; releia o recorte antes da revisão.", null, 409);
  // A leitura focal usual não busca nem devolve o contexto extenso de inspeção.
  const inspection = auditoria && typeof adapter.getCourseContentInspection === "function"
    ? normalizeCourseContentInspection(await adapter.getCourseContentInspection({ principal, courseId: resolved.course.id,
      targetKind, targetId, deadlineAt }), { courseId: resolved.course.id, targetKind, targetId }) : null;
  if (inspection && inspection.courseRevision !== resolved.course.revision) fail("course_revision_conflict", "A base mudou durante a inspeção; releia o recorte.", null, 409);
  const audit = inspection?.pedagogicalBasis ? projectPedagogicalAudit(inspection.pedagogicalBasis) : null;
  return { revisao: { unregistered: "Revisão não registrada", draft: "Rascunho", current: "Revisado nesta versão",
    stale: "Revisão precisa ser atualizada" }[read.contentReview.state],
    referenciaRevisao: await createContentReviewReference({ principal, read }),
    // O estado de inspeção pertence à leitura que o consultou. Sem auditoria o
    // campo é omitido; unavailable fica só para a inspeção solicitada sem serviço.
    ...(auditoria ? { inspecaoIA: inspection ? inspection.inspection : { state: "unavailable" } } : {}),
    ...(audit ? { auditoriaPedagogica: { ...audit, units: targetKind === "study_unit"
      ? audit.units.filter(unit => unit.unitId === targetId) : audit.units } } : {}),
    ...(inspection ? { referenciaInspecao: await createContentReviewReference({ principal, read: inspection }) } : {}) };
}

async function prepareFocalTask({ adapter, principal, args, resolved, deadlineAt }) {
  if (!resolved.plan) {
    resolved.plan = await adapter.getCourseInstructionalPlan({ principal, courseId: resolved.course.id, recentLimit: 1, deadlineAt });
    if (resolved.plan?.courseRevision !== resolved.course.revision) fail("course_revision_conflict", "O planejamento mudou; releia o foco de produção.", null, 409);
  }
  let focal = completeFocalMaterialization(args, resolved);
  resolved.part = focal.part;
  if ((args.unidades ?? []).some(unit => unit.posicao === undefined)) {
    const existing = await listExistingPartStudyUnits({ adapter, principal, context: resolved, deadlineAt });
    focal = completeFocalMaterialization(args, resolved, [...existing.values()].map(value => value.item));
  }
  return focal;
}

HUMAN_TASK_HANDLERS.preparar_materializacao = async ({
  adapter, principal, args, deadlineAt, preparedRead = null
}) => {
  const autonomous = humanAutonomyArgument(args);
  const resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt });
  const continuation = await openHumanReadContinuation({ args, course: resolved.course,
    task: "preparar_materializacao" });
  const focal = await prepareFocalTask({ adapter, principal, args, resolved, deadlineAt });
  const part = focal.part;
  resolved.part = part;
  const process = await currentAuthoringProcessContext({
    adapter, principal, resolved, deadlineAt, processReference: args.processo ?? null, autonomous
  });
  const preflight = await preflightHumanCourseMaterialization({
    adapter,
    principal,
    context: resolved,
    planUnits: safeClone(focal.units, "unidades", 480 * 1024),
    explanations: safeClone(focal.explanations, "explicacoes", 480 * 1024),
    complete: args.concluir === true,
    allowDraftCurricularMap: process.processoCorrente.pontosDeRevisao.includes("curricular_map") === false,
    deadlineAt
  });
  if (process.exigeConciliacao) {
    preflight.state = "blocked";
    preflight.referencia = null;
    preflight.blockers.push({
      code: "authoring_process_conflict",
      message: "Há condições autorais incompatíveis no recorte que precisam de uma decisão antes de produzir."
    });
  }
  const ready = preflight.state === "ready";
  const closesSavedPart = args.concluir === true && Array.isArray(args.unidades) && args.unidades.length === 0;
  const editorialReviewRequired = ready && !closesSavedPart && focal.units.length > 0;
  // O preparo focal abrange uma microssequência. A ordem de envio pode
  // divergir da posição de leitura. Ordene só a projeção, nunca o candidato.
  preflight.leituraEditorial?.sort((a, b) => a.position - b.position);
  preflight.escopoDaProntidao = "estrutural";
  const recovery = ready ? null : humanMaterializationRecovery(preflight);
  const contextObject = withoutTechnicalState({
    ...(editorialReviewRequired ? { criteriosDeEntrega: [
      EDITORIAL_REVIEW_GUIDANCE,
      ...(focal.units.some(unit => unit.conteudo?.response) ? [PRACTICE_REVIEW_GUIDANCE] : [])
    ] } : {}),
    preflight,
    parte: { posicao: Number(part.position) + 1, titulo: part.title, intencao: part.intent },
    ...process
  });
  const readContext = await paginateHumanReadContext(contextObject, { state: continuation });
  const finalNextDecision = recovery ?? (editorialReviewRequired
    ? "Antes de materializar_parte, releia o conteúdo candidato desta chamada na ordem de estudo. Se depender de unidades omitidas que ainda não leu, confira-as em preparar_revisao. Se alterar o candidato, repita preparar_materializacao."
    : null);
  const nextDecision = readContext.temMais
    ? `${preparedRead
      ? "Continue preparar_materializacao com apenas curso e continuacao recebida, sem reenviar unidades"
      : "Continue a mesma preparação com os mesmos argumentos e a continuacao recebida"} até reconstituir toda a leitura editorial.${
      recovery ? ` ${recovery}` : ""
    }` : finalNextDecision;
  const message = ready
    ? closesSavedPart
      ? "As verificações estruturais do conteúdo salvo passaram para concluir a Parte; nenhuma unidade será regravada."
      : editorialReviewRequired
        ? "As verificações estruturais passaram; isso não avalia inteligibilidade nem qualidade pedagógica. Antes de gravar, releia editorialmente o conteúdo candidato desta chamada e corrija qualquer falha."
        : "As verificações estruturais passaram; isso não é um parecer pedagógico."
    : recovery ?? "Ainda há uma dependência a resolver antes desta produção.";
  if (preparedRead && readContext.fragmento) {
    return presentPersistedHumanRead({ adapter, principal, preparedRead,
      prepared: await prepareHumanReadContextLiteral(contextObject), state: continuation,
      envelope: { result: message, deepLink: null, nextDecision }, finalNextDecision, deadlineAt });
  }
  return result(message, { deepLink: null, nextDecision, context: readContext });
};

function humanAppliedReading({ present, value }) {
  if (!present) return "sem registro de valor aplicado nesta unidade";
  if (value === null) return "valor aplicado pendente (sem valor), diferente de conjunto vazio";
  if (Array.isArray(value) && value.length === 0) {
    return "conjunto vazio explicitamente aplicado (diferente de ausente)";
  }
  return "valor efetivamente aplicado na unidade";
}

function unitAppliedParameters(unit) {
  const snapshot = unit?.designSnapshot;
  if (snapshot === null || snapshot === undefined || typeof snapshot !== "object" ||
      Array.isArray(snapshot) || !Array.isArray(snapshot.parameters)) return null;
  return new Map(snapshot.parameters
    .filter((entry) => entry !== null && typeof entry === "object" && !Array.isArray(entry) &&
      typeof entry.parameterId === "string" && entry.parameterId)
    .map((entry) => [entry.parameterId, entry]));
}

// Projeta SOMENTE o snapshot aplicado da unidade; a intenção solicitada segue na
// projeção própria do leitor, sem duplicar o mesmo recorte duas vezes.
// Conserva conjunto vazio, valor nulo e ausência como estados distintos, lendo
// sourceScopeKind/sourceScopeRef como o snapshot real grava.
function humanAppliedUnitConfiguration(unit, definitionById) {
  const applied = unitAppliedParameters(unit);
  const scope = unit === null ? null : "unidade de estudo";
  if (applied === null) {
    return {
      natureza: "configuração efetivamente aplicada na unidade",
      disponivel: false,
      escopo: scope,
      aplicadoEm: null,
      parametros: [],
      leitura: unit === null
        ? "Sem unidade no recorte, o valor aplicado não é lido."
        : "Esta unidade não tem configuração aplicada registrada."
    };
  }
  const parameters = [...applied.values()].map((entry) => {
    const parameterId = entry.parameterId;
    const present = Object.hasOwn(entry, "value");
    const value = present ? entry.value : null;
    return {
      nome: humanParameterLabel(parameterId, definitionById),
      campo: definitionById.get(parameterId)?.humanField ?? parameterId,
      valorPresente: present,
      valor: value,
      origem: humanDesignOrigin(entry.origin),
      motivo: entry.reason ?? null,
      escopoDeOrigem: humanDesignScope(entry.sourceScopeKind ?? entry.sourceScope?.kind ?? null),
      leitura: humanAppliedReading({ present, value })
    };
  });
  return {
    natureza: "configuração efetivamente aplicada na unidade",
    disponivel: true,
    escopo: scope,
    aplicadoEm: typeof unit?.designSnapshot?.appliedAt === "string" ? unit.designSnapshot.appliedAt : null,
    parametros: parameters
  };
}

HUMAN_TASK_HANDLERS.consultar_configuracao = async ({
  adapter, principal, args, deadlineAt
}) => {
  const unitRefs = args.unidade === undefined
    ? []
    : [humanReference(args.unidade, "unidade")];
  const resolved = await resolveTaskContext({
    adapter, principal, args, deadlineAt, units: unitRefs
  });
  const unit = resolved.studyUnits[0] ?? null;
  const { kind: scopeKind, ref: scopeRef } = designScope(resolved);
  const configuration = await adapter.getCourseDesign({
    principal,
    courseId: resolved.course.id,
    scopeKind,
    scopeRef,
    childLimit: 32,
    childCursor: null,
    deadlineAt
  });
  const definitionById = new Map((configuration?.definitions ?? [])
    .map((definition) => [definition.id, definition]));
  const appliedConfiguration = humanAppliedUnitConfiguration(unit, definitionById);
  return result(
    unit === null
      ? "Li a configuração solicitada e a direção editorial; o valor aplicado aparece ao indicar uma unidade."
      : appliedConfiguration.disponivel
        ? "Li a configuração solicitada e o valor efetivamente aplicado nesta unidade; os dois podem divergir legitimamente."
        : "Li a configuração solicitada; esta unidade não tem configuração aplicada registrada.",
      {
        deepLink: courseDeepLink(adapter, resolved.course, "parameters",
          scopeKind === "study_unit"
            ? [["studyUnitId", scopeRef]]
            : scopeKind === "didactic_microsequence"
              ? [["didacticMicrosequenceId", scopeRef]]
              : scopeKind === "lesson" ? [["lessonId", scopeRef]]
                : scopeKind === "module" ? [["moduleId", scopeRef]] : []),
        nextDecision: unit === null
          ? "Preserve as condições vigentes. Resolva escolhas delegadas conforme o pedido, o público e o conteúdo."
          : "A intenção solicitada e o valor aplicado podem divergir legitimamente. Confira o ensino da unidade antes de mudar a configuração.",
        context: {
          configuracaoSolicitada: projectConfiguration(configuration),
          aplicacaoNaUnidade: humanUnitApplication(unit, resolved.plan?.plan),
          configuracaoAplicadaNaUnidade: appliedConfiguration
        }
      }
  );
};

HUMAN_TASK_HANDLERS.consultar_observacoes = async ({
  adapter, principal, args, deadlineAt
}) => {
  const units = humanReferenceList(args.unidades, "unidades", { optional: true }) ?? [];
  const resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt, units });
  const observations = await readObservations({ adapter, principal, resolved, args, deadlineAt });
  const count = Array.isArray(observations?.items) ? observations.items.length : 0;
  return result(`${count} ${count === 1 ? "observação encontrada" : "observações encontradas"}.`, {
    deepLink: courseDeepLink(adapter, resolved.course, "review"),
    nextDecision: count ? "Quer preparar uma revisão coerente dessas observações?" : null,
    context: { observations }
  });
};

// O resumo pertence à página lógica, antes de sua fragmentação. As posições
// apontam aos alvos já devolvidos, com suas referências, sem novas consultas.
function reviewAuditCoverage({ resolved, selected, continuation, unitPage, studyUnits, explanations }) {
  const targets = [
    ...studyUnits.map((target, index) => ({ target, tipo: "unidade", posicao: index + 1, titulo: target.studyUnit.title })),
    ...explanations.map((target, index) => ({ target, tipo: "explicacao", posicao: index + 1, titulo: target.microssequencia }))
  ];
  const summary = {
    escopo: selected ? "unidades_selecionadas" : resolved.microsequence ? "microssequencia"
      : resolved.part ? "parte" : "curso",
    paginaLogica: { temAnterior: continuation.p !== null, temProxima: unitPage.hasMore === true },
    alcance: "Somente os alvos desta página lógica; fragmentos recompõem a mesma página, sem somar alvos. Posições remetem a studyUnits ou explicacoes e às referências já devolvidas.",
    limite: selected ? "A seleção não certifica a microssequência inteira; alvos fora dela não foram contados."
      : "As contagens não são um total global; a última página não reúne as anteriores.",
    alvosLidos: targets.length, estadosObtidos: 0,
    estados: { current: 0, pending: 0, unregistered: 0, unavailable: 0 },
    atuaisComSeisDimensoes: 0, atuaisIncompletos: 0,
    resultadosComSeisDimensoes: { consistent: 0, needs_attention: 0, human_preference_retained: 0 },
    aInspecionar: [], indisponiveis: [], comRessalvas: []
  };
  for (const { target, ...reference } of targets) {
    const inspection = target.inspecaoIA;
    const state = inspection?.state ?? "unavailable";
    summary.estados[state] += 1;
    if (state === "unavailable") { summary.indisponiveis.push(reference); continue; }
    summary.estadosObtidos += 1;
    if (state !== "current") { summary.aInspecionar.push({ ...reference, estado: state }); continue; }
    if (inspection.report.outcome !== "consistent") {
      summary.comRessalvas.push({ ...reference, resultado: inspection.report.outcome });
    }
    if (!hasCurrentPedagogicalAudit(inspection.report?.checks)) {
      summary.atuaisIncompletos += 1;
      summary.aInspecionar.push({ ...reference, estado: "current", dimensoesAtuaisCompletas: false });
      continue;
    }
    summary.atuaisComSeisDimensoes += 1;
    summary.resultadosComSeisDimensoes[inspection.report.outcome] += 1;
  }
  return summary;
}

function reviewAuditNextDecision(coverage) {
  const decisions = [];
  if (coverage.paginaLogica.temAnterior) {
    decisions.push("Consolide os alcances de todas as páginas lidas e trate as pendências e ressalvas de cada uma; esta última página não resume as anteriores.");
  }
  if (coverage.aInspecionar.length) {
    decisions.push("Registre o parecer das seis dimensões, incluindo configuration, somente para os alvos aInspecionar, usando a referenciaInspecao já devolvida; registrar a inspeção não altera a base, então releia apenas se a base mudar.");
  }
  if (coverage.indisponiveis.length) decisions.push("A inspeção ficou indisponível nos alvos indicados; resolva a leitura antes de concluir a cobertura.");
  if (coverage.comRessalvas.length) decisions.push("Relate as ressalvas dos pareceres atuais e trate-as conforme o mandato; preserve os pareceres válidos enquanto a base não mudar.");
  if (!coverage.aInspecionar.length && !coverage.indisponiveis.length && !coverage.comRessalvas.length) {
    decisions.push(coverage.alvosLidos ? "Os pareceres desta página estão atuais nas seis dimensões; preserve-os enquanto a base não mudar." : "Nenhum alvo foi inspecionado nesta página.");
  }
  if (coverage.escopo === "unidades_selecionadas") decisions.push("Este resultado cobre somente a seleção e suas explicações, não a microssequência inteira.");
  decisions.push("Atualidade e resultado do parecer não certificam aprendizagem nem revisão humana.");
  return decisions.join(" ");
}

// A seleção explícita também respeita o cap da página lógica. A ordem vigente de
// resolved.studyUnits é preservada; nunca ordenamos por identificador. O cursor p
// é o último identificador da seção anterior e precisa pertencer à seleção.
const MAX_SELECTED_PAGE_ITEMS = 12;
const MAX_SELECTED_PAGE_BYTES = 65536;
const selectedStudyUnitByteLength = (item, encoder = new TextEncoder()) =>
  encoder.encode(JSON.stringify(item)).byteLength;

function selectedStudyUnitReferencePage(selected, cursorStudyUnitId) {
  let start = 0;
  if (cursorStudyUnitId !== null && cursorStudyUnitId !== undefined) {
    const index = selected.findIndex(item => item?.id === cursorStudyUnitId);
    if (index < 0) fail("human_read_context_changed",
      "A seleção mudou desde a página anterior; repita a consulta inicial.", null, 409);
    start = index + 1;
  }
  const items = selected.slice(start, start + MAX_SELECTED_PAGE_ITEMS);
  const hasMore = start + items.length < selected.length;
  return { items, hasMore,
    nextCursor: hasMore ? { studyUnitId: items.at(-1).id } : null };
}

function paginateSelectedStudyUnits(selected, cursorStudyUnitId) {
  const encoder = new TextEncoder();
  let start = 0;
  if (cursorStudyUnitId !== null && cursorStudyUnitId !== undefined) {
    const index = selected.findIndex((item) => item?.studyUnit?.id === cursorStudyUnitId);
    if (index < 0) fail("human_read_context_changed",
      "A seleção mudou desde a página anterior; repita a consulta inicial.", null, 409);
    start = index + 1;
  }
  const items = [];
  let bytes = 0;
  for (let index = start; index < selected.length; index += 1) {
    const size = selectedStudyUnitByteLength(selected[index], encoder);
    // O primeiro item entra sempre, mesmo acima de 64 KiB: a página nunca fica
    // vazia com hasMore, e o volume é recuperado por fragmentos literais.
    if (items.length && (items.length >= MAX_SELECTED_PAGE_ITEMS ||
        bytes + size > MAX_SELECTED_PAGE_BYTES)) break;
    items.push(selected[index]);
    bytes += size;
  }
  const hasMore = start + items.length < selected.length;
  return { items, hasMore,
    nextCursor: hasMore ? { studyUnitId: items.at(-1).studyUnit.id } : null };
}

// Identidade de uma página lógica reutilizável: o ator e o curso isolam o acesso, a
// revisão e a consulta isolam o recorte pedido e a página isola o cursor. A versão do
// conjunto de observações, que por contrato não pertence à revisão do curso, é
// confirmada na hora do uso.
function reviewPageIdentity({ principal, courseId, revision, continuation }) {
  return { actorId: principal?.actorId, courseId, revision, queryHash: continuation.q,
    page: continuation.p };
}

// Objeto de contexto da página lógica. O caminho completo e o reuso o reconstroem com
// as mesmas funções puras a partir das mesmas leituras, e é este objeto que o paginador
// serializa: ordem, literal, escapes Unicode, cap e hash permanecem os do contrato.
function reviewPageContext({ args, selected, resolved, continuation, unitPage, observations,
  explanations, studyUnits, reviewMicrosequences }) {
  const coverage = args.auditoria === true ? reviewAuditCoverage({ resolved, selected,
    continuation, unitPage, studyUnits, explanations }) : null;
  const contextObject = withoutTechnicalState(shareHumanAuditContext({
    ...(coverage ? { alcanceDaAuditoria: coverage } : {}),
    ...(coverage?.aInspecionar.length ? { guiaDeInspecao:
      "Após a leitura integral, use registrar_inspecao só com referencia (copie referenciaInspecao do alvo) e parecer. " +
      "O limite de summary é de 2000 caracteres. " + inspectionReportGuide } : {}),
    observations, studyUnits,
    explicacoes: explanations,
    plan: resolved.plan ? focusedReviewPlan(resolved.plan, resolved.part, unitPage.items, reviewMicrosequences) : null
  }, resolved.course));
  return { contextObject, coverage };
}

// A inspeção usa a projeção estrutural do mesmo plano, sem avaliar a base de
// revisão de todo o curso. Adaptadores antigos mantêm o leitor completo como
// compatibilidade de teste; o adapter de produção oferece a leitura focal.
function reviewPlanReader(adapter) {
  if (typeof adapter?.getCourseReviewPlan === "function") {
    return adapter.getCourseReviewPlan.bind(adapter);
  }
  return typeof adapter?.getCourseInstructionalPlan === "function"
    ? adapter.getCourseInstructionalPlan.bind(adapter) : null;
}

async function prepareInspectionTriage({ adapter, principal, args, deadlineAt }) {
  if (args.auditoria === true) fail("invalid_human_task_argument",
    "resumo:true é mutuamente exclusivo de auditoria:true; use auditoria:true para ler a base formal.");
  if (args.comparacao !== undefined) fail("invalid_human_task_argument",
    "A comparação de observação exige leitura focal; não pode ser combinada com resumo:true.");
  if (typeof adapter?.getCourseInspectionTriageOutline !== "function" ||
      typeof adapter?.getCourseInspectionTriagePage !== "function") {
    fail("course_service_unavailable", "A leitura compacta de triagem está indisponível.", null, 503);
  }
  const outlineReader = input => adapter.getCourseInspectionTriageOutline(input);
  const units = humanReferenceList(args.unidades, "unidades", { optional: true }) ?? [];
  const resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt, planReader: outlineReader,
    units, studyUnitReferenceIndex: units.length > 0 });
  const selectedUnitIds = units.length ? resolved.studyUnitReferences?.map(item => item.id) ?? [] : null;
  if (units.length > 0 && selectedUnitIds.length !== units.length) {
    fail("course_revision_conflict", "A estrutura do curso mudou; recomece a triagem.", null, 409);
  }
  if (selectedUnitIds && new Set(selectedUnitIds).size !== selectedUnitIds.length) {
    fail("duplicate_human_reference", "A seleção repete uma unidade de estudo.");
  }
  const continuation = await openHumanReadContinuation({ args, course: resolved.course, task: "preparar_revisao" });
  if (continuation.p !== null && !/^(0|[1-9][0-9]{0,17})$/u.test(continuation.p)) {
    fail("invalid_read_continuation", "A continuação da triagem não pertence a esta paginação.");
  }
  const scopeKind = resolved.microsequence ? "didactic_microsequence" : resolved.lesson ? "lesson"
    : resolved.module ? "module" : resolved.part ? "authoring_part" : "course";
  const scopeId = resolved.microsequence?.id ?? resolved.lesson?.id ?? resolved.module?.id ?? resolved.part?.id ?? null;
  const rawPage = await adapter.getCourseInspectionTriagePage({ principal, courseId: resolved.course.id,
    expectedRevision: resolved.course.revision, scopeKind, scopeId, selectedUnitIds,
    cursorOrdinal: continuation.p ?? "0", limit: 8, deadlineAt });
  const page = normalizeCourseInspectionTriagePage(rawPage, { courseId: resolved.course.id,
    expectedRevision: resolved.course.revision });
  const pageCounts = Object.fromEntries(["current", "pending", "unregistered", "unavailable"]
    .map(state => [state, page.items.filter(item => item.state === state).length]));
  const entries = page.items.map(item => ({
    alvo: { tipo: item.targetKind, titulo: item.title, indiceTriagem: item.ordinal },
    argumentosParaLeituraFormal: { curso: resolved.course.title,
      ...item.focusArguments, auditoria: true },
    estadoIA: item.state,
    dimensoesAtuaisCompletas: item.state === "current" ? item.dimensionsCurrentComplete : null,
    ...(item.state === "current" ? { resultado: item.report } : {}),
    ressalva: item.state === "current" && !item.dimensionsCurrentComplete
      ? "O registro está current, mas não cobre as seis dimensões atuais; currentness não atesta qualidade."
      : item.state !== "current" ? "Sem parecer current, não há resultado nem dimensões atuais confirmadas." : null,
    link: courseDeepLink(adapter, resolved.course, "content", [[
      item.targetKind === "study_unit" ? "studyUnitId" : "explanationId", item.targetId]])
  }));
  const context = { tipo: "triagem_de_inspecao_nao_formal", escopo: page.scope,
    alvosNestaPagina: page.items.length, totalDeAlvosNoEscopo: page.totalCount,
    estadosNestaPagina: pageCounts, alvos: entries,
    nota: "Esta triagem não é leitura formal, não fornece referência de inspeção e não pode fundamentar registrar_inspecao. Para emitir novo parecer, releia integralmente o recorte com auditoria:true." };
  return result("Consultei o estado atual da inspeção sem materializar o conteúdo da revisão.", {
    deepLink: entries[0]?.link ?? courseDeepLink(adapter, resolved.course, "review"),
    links: [courseDeepLink(adapter, resolved.course, "review"), ...entries.slice(1).map(item => item.link)].filter(Boolean),
    nextDecision: page.hasMore
      ? "Continue a triagem com a continuação recebida; a contagem de estados acima vale somente para esta página."
      : "Para formar ou atualizar parecer, faça a leitura integral do recorte com auditoria:true; a triagem não permite registrá-lo.",
    context: await paginateHumanReadContext(context, { state: continuation, nextPage: page.nextCursor })
  });
}

// O plano completo em metadados é reconstruído uma vez depois da página de unidades;
// corpos de explicação só entram para os IDs que explicaçãoReadContext efetivamente usa.
async function ensureReviewPlan({ adapter, principal, resolved, outline, explanationIds, deadlineAt }) {
  const readPlan = reviewPlanReader(adapter);
  if (!readPlan) fail("course_service_unavailable", "O leitor do planejamento está indisponível.", null, 503);
  const projected = await readPlan({ principal, courseId: resolved.course.id,
    expectedRevision: resolved.course.revision, explanationIds, recentLimit: 1, deadlineAt });
  if (projected?.courseId !== undefined && projected.courseId !== resolved.course.id ||
      projected?.courseRevision !== resolved.course.revision ||
      !projected?.plan || projected?.sourceFingerprint !== undefined &&
      !/^[0-9a-f]{64}$/u.test(projected.sourceFingerprint)) {
    fail("course_revision_conflict", "O curso ou o plano mudou durante a resolução do recorte; releia a revisão.", null, 409);
  }
  const outlinePlan = outline?.plan;
  const projectedPlan = projected.plan;
  const outlineModules = outlinePlan?.curriculum?.modules ?? [];
  const projectedModules = projectedPlan?.curriculum?.modules ?? [];
  const outlineStructure = outlineModules.map(moduleValue => ({ id: moduleValue.id,
    title: moduleValue.title, position: moduleValue.position,
    lessons: (moduleValue.lessons ?? []).map(lesson => ({ id: lesson.id, title: lesson.title,
      position: lesson.position, microsequences: (lesson.microsequences ?? []).map(item =>
        [item.id, item.title, item.position]) })) }));
  const projectedStructure = projectedModules.map(moduleValue => ({ id: moduleValue.id,
    title: moduleValue.title, position: moduleValue.position,
    lessons: (moduleValue.lessons ?? []).map(lesson => ({ id: lesson.id, title: lesson.title,
      position: lesson.position, microsequences: (lesson.microsequences ?? []).map(item =>
        [item.id, item.title, item.position]) })) }));
  if (outlinePlan?.title !== projectedPlan?.title ||
      JSON.stringify(outlineStructure) !== JSON.stringify(projectedStructure)) {
    fail("course_revision_conflict", "A hierarquia curricular divergiu do índice usado para selecionar o recorte.", null, 409);
  }
  const projectedMicros = new Map(projectedModules.flatMap(moduleValue =>
    (moduleValue.lessons ?? []).flatMap(lesson => lesson.microsequences ?? [])).map(item => [item.id, item]));
  const partStructure = parts => (parts ?? []).map(item => ({
    id: item.id,
    title: item.title,
    position: item.position,
    microsequences: (item.microsequences ?? []).map(value => [
      value.id, value.title, value.productionPosition
    ])
  }));
  const outlinePartList = outlinePlan?.parts ?? [];
  const projectedPartList = projectedPlan?.parts ?? [];
  const outlineParts = new Map(outlinePartList.map(item => [item.id, item]));
  const projectedParts = new Map(projectedPartList.map(item => [item.id, item]));
  if (outlineParts.size !== outlinePartList.length || projectedParts.size !== projectedPartList.length ||
      JSON.stringify(partStructure(outlinePartList)) !== JSON.stringify(partStructure(projectedPartList))) {
    fail("course_revision_conflict", "A estrutura das partes divergiu do índice usado para selecionar o recorte.", null, 409);
  }
  const selectedPartId = resolved.part?.id ?? null;
  const selectedMicrosequence = resolved.microsequence;
  if (resolved.part) resolved.part = projectedParts.get(resolved.part.id);
  if (resolved.module) resolved.module = (projectedPlan.curriculum?.modules ?? []).find(item => item.id === resolved.module.id);
  if (resolved.lesson) resolved.lesson = (resolved.module?.lessons ?? projectedPlan.curriculum?.modules
    ?.flatMap(item => item.lessons ?? []) ?? []).find(item => item.id === resolved.lesson.id);
  if (selectedMicrosequence) {
    const selectedPart = selectedPartId === null
      ? projectedPartList.find(item => (item.microsequences ?? [])
        .some(value => value.id === selectedMicrosequence.id))
      : resolved.part;
    const selectedPartMicrosequence = selectedPart?.microsequences?.find(item =>
      item.id === selectedMicrosequence.id) ?? null;
    const selectedFromPart = selectedPartId !== null || selectedMicrosequence.productionPosition !== undefined;
    const curriculumMicrosequence = projectedMicros.get(selectedMicrosequence.id);
    const selected = selectedFromPart
      ? selectedPartMicrosequence && curriculumMicrosequence
        ? { ...curriculumMicrosequence, ...selectedPartMicrosequence }
        : selectedPartMicrosequence ?? curriculumMicrosequence
      : curriculumMicrosequence;
    const selectedPosition = selectedFromPart
      ? selectedPartMicrosequence?.productionPosition
      : selected?.position;
    const originalPosition = selectedFromPart
      ? selectedMicrosequence.productionPosition
      : selectedMicrosequence.position;
    if (!selected || selected.title !== selectedMicrosequence.title ||
        Number(selectedPosition) !== Number(originalPosition)) {
      fail("course_revision_conflict", "A microssequência divergiu do índice usado para selecionar o recorte.", null, 409);
    }
    resolved.microsequence = selected;
  }
  resolved.plan = projected;
  return resolved.plan;
}

// A página de unidades é lida uma vez por requisição, com o cursor da continuação.
async function readReviewPageUnitPage({ adapter, principal, resolved, continuation, units, deadlineAt }) {
  let unitPage;
  if (units.length && resolved.studyUnitReferences?.length) {
    const referencePage = selectedStudyUnitReferencePage(resolved.studyUnitReferences, continuation.p);
    const scopeKind = resolved.microsequence ? "didactic_microsequence" : resolved.lesson ? "lesson"
      : resolved.module ? "module" : resolved.part ? "authoring_part" : "course";
    const scopeId = resolved.microsequence?.id ?? resolved.lesson?.id ?? resolved.module?.id ?? resolved.part?.id ?? null;
    const items = [];
    const encoder = new TextEncoder();
    let bytes = 0;
    let stoppedAtPageBoundary = false;
    for (let index = 0; index < referencePage.items.length; index += 1) {
      const reference = referencePage.items[index];
      const page = await adapter.listCourseStudyUnits({ principal, courseId: resolved.course.id,
        expectedRevision: resolved.course.revision, scopeKind, scopeId,
        anchorStudyUnitId: reference.id, cursorStudyUnitId: null, direction: "forward",
        limit: 1, maxBytes: 512 * 1024, inspectionVersion: 2, deadlineAt });
      const item = Array.isArray(page?.items) && page.items.length === 1 ? page.items[0] : null;
      const path = item?.curriculumPath;
      const sameIndexedScope = path?.module?.id === reference.curriculumPath?.moduleId &&
        path?.lesson?.id === reference.curriculumPath?.lessonId &&
        path?.didacticMicrosequence?.id === reference.curriculumPath?.didacticMicrosequenceId &&
        (item?.authoringPart?.id ?? null) === reference.authoringPartId;
      const inScope = resolved.part ? item?.authoringPart?.id === resolved.part.id
        : resolved.microsequence ? path?.didacticMicrosequence?.id === resolved.microsequence.id
          : resolved.lesson ? path?.lesson?.id === resolved.lesson.id
            : resolved.module ? path?.module?.id === resolved.module.id : true;
      if (!item || item.studyUnit?.id !== reference.id || Number(item.ordinal) !== reference.selectionOrdinal ||
          !sameIndexedScope || !inScope || page.courseRevision !== undefined &&
          Number(page.courseRevision) !== resolved.course.revision) {
        fail("human_read_context_changed", "A unidade selecionada divergiu do índice ou do escopo atual; repita a consulta.", null, 409);
      }
      const size = selectedStudyUnitByteLength(item, encoder);
      if (items.length && (items.length >= MAX_SELECTED_PAGE_ITEMS ||
          bytes + size > MAX_SELECTED_PAGE_BYTES)) {
        // Este único lookahead determina a fronteira UTF-8; o cursor fica no último
        // item incluído para que o alvo sondado seja relido como primeiro da próxima página.
        stoppedAtPageBoundary = true;
        break;
      }
      items.push(item);
      bytes += size;
      if ((items.length >= MAX_SELECTED_PAGE_ITEMS || bytes >= MAX_SELECTED_PAGE_BYTES) &&
          (index + 1 < referencePage.items.length || referencePage.hasMore)) {
        stoppedAtPageBoundary = true;
        break;
      }
    }
    resolved.studyUnits = items;
    const hasMore = stoppedAtPageBoundary || referencePage.hasMore;
    unitPage = { items, hasMore,
      nextCursor: hasMore && items.length ? { studyUnitId: items.at(-1).studyUnit.id } : null };
  } else {
    unitPage = units.length
      ? paginateSelectedStudyUnits(resolved.studyUnits, continuation.p)
    : await adapter.listCourseStudyUnits({ principal, courseId: resolved.course.id,
      expectedRevision: resolved.course.revision,
      scopeKind: resolved.microsequence ? 'didactic_microsequence' : resolved.part ? 'authoring_part' : 'course',
      scopeId: resolved.microsequence?.id ?? resolved.part?.id ?? null,
      cursorStudyUnitId: continuation.p, direction: 'forward', limit: 12, maxBytes: 65536,
      inspectionVersion: 2, deadlineAt });
  }
  if (!Array.isArray(unitPage?.items) || unitPage.hasMore &&
      (typeof unitPage.nextCursor?.studyUnitId !== 'string' ||
       !unitPage.nextCursor.studyUnitId || unitPage.nextCursor.studyUnitId === continuation.p)) {
    fail('course_service_unavailable', 'A página da revisão perdeu o ponto de continuação.', null, 503);
  }
  if (unitPage.courseRevision !== undefined && Number(unitPage.courseRevision) !== resolved.course.revision) {
    fail("course_revision_conflict", "A página de unidades pertence a outra revisão do curso.", null, 409);
  }
  return unitPage;
}

// Só o fragmento de continuação da MESMA página lógica pode servir o material de auditoria
// por alvo já lido, e só depois de três confirmações independentes:
//   1. o resumo guardado é exatamente o literal que o cliente está continuando (digest);
//   2. a estrutura da página — plano e unidades — foi RELIDA nesta requisição e os dois
//      resumos coincidem, então mudança de conteúdo continua sendo detectada mesmo quando
//      nada incrementa a revisão do curso;
//   3. a revisão corrente e a versão corrente do conjunto de observações são as do
//      materializado, o que cobre observações e o material de auditoria por alvo.
// O primeiro fragmento de uma página não tem cadeia para confirmar (o = 0): ele sempre
// recompõe. Qualquer divergência devolve null e a materialização desta mesma requisição
// segue com as leituras de estrutura já feitas.
async function reusedPreparedReviewPage({ adapter, principal, args, identity, continuation, resolved,
  unitPage, reviewMicrosequences, units, deadlineAt }) {
  if (continuation.o === 0) return null;
  const claimed = await reusedReviewPage(adapter, identity, async (entry) => {
    if (entry.digest !== continuation.h) return null;
    if (await sha256Hex(JSON.stringify(resolved.plan)) !== entry.planDigest) return null;
    if (await sha256Hex(JSON.stringify(unitPage)) !== entry.unitPageDigest) return null;
    return { annotationSetVersion: await readReviewPageStateStamp({ adapter, principal,
      courseId: continuation.c, revision: continuation.r, deadlineAt }), entry };
  });
  if (!claimed) return null;
  const { observations, explanations, studyUnits } = claimed.entry.record;
  const { contextObject, coverage } = reviewPageContext({ args, selected: units.length > 0, resolved,
    continuation, unitPage, observations, explanations, studyUnits, reviewMicrosequences });
  return await presentPreparedReviewPage({ adapter, auditoria: args.auditoria === true, resolved,
    continuation, unitPage, reviewMicrosequences, contextObject, coverage });
}

// Um único caminho de apresentação: o recorte reutilizado e o recorte recém-lido
// entregam o mesmo objeto de contexto ao mesmo paginador.
async function presentPreparedReviewPage({ adapter, principal, preparedRead = null, deadlineAt, auditoria, resolved, continuation, unitPage,
  reviewMicrosequences, contextObject, coverage }) {
  const context = await paginateHumanReadContext(contextObject, { state: continuation,
    nextPage: unitPage.hasMore ? unitPage.nextCursor.studyUnitId : null });
  const presented = result("Preparei este recorte da revisão sem aplicar mudanças.", {
    deepLink: courseDeepLink(adapter, resolved.course, "content", unitPage.items.length
      ? [["studyUnitId", unitPage.items[0].studyUnit.id]] : reviewMicrosequences.length
        ? [["explanationId", reviewMicrosequences[0].id]] : []),
    links: [courseDeepLink(adapter, resolved.course, "review")].filter(Boolean),
    // Enquanto houver continuação, a única ação segura é terminar de ler: escrever
    // entre trechos pode invalidar a continuação vinculada à revisão do curso.
    nextDecision: context.temMais
      ? auditoria
        ? "Continue lendo as continuações recebidas até o último trecho do recorte auditado; registre o parecer só depois de ler tudo."
        : "Continue lendo as continuações recebidas até o último trecho do recorte; só depois avalie a inspeção formal com auditoria: true."
      : auditoria
        ? reviewAuditNextDecision(coverage)
        : "Para a inspeção pedagógica formal, releia este recorte com auditoria: true e só então registre o parecer.",
    context
  });
  if (preparedRead && context.fragmento) {
    const { context: ignored, ...envelope } = presented;
    void ignored;
    return presentPersistedHumanRead({ adapter, principal, preparedRead, deadlineAt,
      prepared: await prepareHumanReadContextLiteral(contextObject), state: continuation,
      nextPage: unitPage.hasMore ? unitPage.nextCursor.studyUnitId : null,
      envelope, finalNextDecision: auditoria ? reviewAuditNextDecision(coverage)
        : "Para a inspeção pedagógica formal, releia este recorte com auditoria: true e só então registre o parecer." });
  }
  return presented;
}

HUMAN_TASK_HANDLERS.preparar_revisao = async ({
  adapter, principal, args, deadlineAt, preparedRead = null
}) => {
  if (args.percurso !== undefined) {
    const resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt,
      planReader: input => adapter.getCourseInspectionTriageOutline(input) });
    return await prepareLearnerPass({ adapter, principal, args, resolved, deadlineAt, result, preparedRead, project: withoutTechnicalState });
  }
  if (args.resumo === true) return await prepareInspectionTriage({ adapter, principal, args, deadlineAt });
  if (args.resumo !== undefined && typeof args.resumo !== "boolean") {
    fail("invalid_human_task_argument", "resumo precisa ser booleano.");
  }
  const units = humanReferenceList(args.unidades, "unidades", { optional: true }) ?? [];
  const planReader = reviewPlanReader(adapter);
  let outlineRead = null;
  const outlineReader = typeof adapter?.getCourseInspectionTriageOutline === "function"
    ? input => outlineRead ??= adapter.getCourseInspectionTriageOutline(input) : null;
  const resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt, units, planReader,
    outlineReader, studyUnitReferenceIndex: units.length > 0 });
  const continuation = await openHumanReadContinuation({ args, course: resolved.course, task: 'preparar_revisao' });
  if (args.comparacao !== undefined) {
    const reference = normalizeObservationComparisonReference(args.comparacao);
    const comparison = normalizeCourseObservationComparison(await adapter.getCourseObservationComparison({ principal,
      courseId: resolved.course.id, annotationId: reference.annotationId, targetKind: reference.targetKind,
      targetId: reference.targetId, expectedAnnotationVersion: reference.annotationVersion,
      expectedTargetSetVersion: reference.targetSetVersion, deadlineAt }));
    if (comparison.courseId !== resolved.course.id || comparison.annotationId !== reference.annotationId ||
        comparison.annotationVersion !== reference.annotationVersion || comparison.targetSetVersion !== reference.targetSetVersion ||
        comparison.target.kind !== reference.targetKind || comparison.target.id !== reference.targetId) {
      fail("course_service_unavailable", "A comparação retornou outra observação ou outro alvo.", null, 503);
    }
    if (comparison.courseRevision !== resolved.course.revision) {
      fail("course_revision_conflict", "O curso mudou; releia a comparação.", null, 409);
    }
    return result("Comparei a base anterior com o conteúdo vigente deste alvo.", {
      deepLink: courseDeepLink(adapter, resolved.course, "content", [[
        reference.targetKind === "study_unit" ? "studyUnitId" : "explanationId", reference.targetId]]),
      links: [courseDeepLink(adapter, resolved.course, "review")].filter(Boolean),
      context: await paginateHumanReadContext({ comparacaoDeObservacao: comparison }, { state: continuation })
    });
  }
  let outline = resolved.plan;
  if (!outline && outlineReader) outline = await outlineReader({ principal, courseId: resolved.course.id,
    expectedRevision: resolved.course.revision, deadlineAt });
  if (outline?.courseId !== undefined && (outline.courseId !== resolved.course.id ||
      Number(outline.courseRevision) !== resolved.course.revision)) {
    fail("course_revision_conflict", "O índice estrutural pertence a outra revisão do curso.", null, 409);
  }
  if (!outline) outline = resolved.plan;
  if (!outline) fail("course_service_unavailable", "O índice compacto do curso está indisponível.", null, 503);
  resolved.plan = outline;
  const unitPage = await readReviewPageUnitPage({ adapter, principal, resolved, continuation, units, deadlineAt });
  const outlineMicrosequences = reviewPageMicrosequences({ resolved, outline, unitPage, continuation,
    selectedUnits: units.length > 0 });
  const explanationIds = units.length > 0 && args.auditoria !== true
    ? [] : outlineMicrosequences.map(item => item.id);
  await ensureReviewPlan({ adapter, principal, resolved, outline, explanationIds, deadlineAt });
  const reviewMicrosequences = reviewPageMicrosequences({ resolved, outline, unitPage, continuation,
    selectedUnits: units.length > 0 });
  if (JSON.stringify(reviewMicrosequences.map(item => item.id)) !==
      JSON.stringify(outlineMicrosequences.map(item => item.id))) {
    fail("course_revision_conflict", "A seleção curricular mudou durante a leitura do plano.", null, 409);
  }
  const identity = reviewPageIdentity({ principal, courseId: resolved.course.id,
    revision: resolved.course.revision, continuation });
  // Reuso e materialização compartilham a resolução acima. O fragmento confirma a
  // projeção estrutural e a página por digest, sem reavaliar a revisão global de cada
  // microssequência; o material de observações, inspeção e Fontes fica por página.
  const reused = preparedRead ? null : await reusedPreparedReviewPage({ adapter, principal, args, identity, continuation,
    resolved, unitPage, reviewMicrosequences, units, deadlineAt });
  if (reused) return reused;
  // O recorte é guardado com a versão do conjunto de observações que ele mesmo leu: o
  // carimbo é exato, não uma leitura extra nem uma estimativa.
  const stateStamp = { annotationSetVersion: null };
  const observations = await readObservations({
    adapter,
    principal,
    resolved: { ...resolved, studyUnits: unitPage.items },
    args: { ...args, somenteAbertas: true },
    deadlineAt,
    scopeUnits: unitPage.items,
    scopeMicrosequences: reviewMicrosequences,
    stateStamp
  });
  const auditoria = args.auditoria === true;
  // Uma única leitura de Fontes por materialização: o mesmo escopo atende as fontes
  // previstas e os vínculos da Explicação. O fragmento da mesma página reaproveita o
  // material já lido; uma nova materialização abre um escopo novo.
  const sourceScope = new Map();
  const explanations = await explanationReadContext({ adapter, principal, resolved, microsequences: reviewMicrosequences,
    deadlineAt, auditoria, focal: units.length > 0, sourceScope });
  const studyUnits = await Promise.all(unitPage.items.map(async unit => ({ ...unit,
    ...await readReviewContext({ adapter, principal, resolved, targetKind: "study_unit",
      targetId: unit.studyUnit.id, deadlineAt, auditoria })
  })));
  const { contextObject, coverage } = reviewPageContext({ args, selected: units.length > 0, resolved,
    continuation, unitPage, observations, explanations, studyUnits, reviewMicrosequences });
  const page = await presentPreparedReviewPage({ adapter, principal, preparedRead, deadlineAt, auditoria, resolved, continuation, unitPage,
    reviewMicrosequences, contextObject, coverage });
  // Só a página que precisou de fragmento se beneficia do reuso, e o que fica guardado é o
  // material de auditoria por alvo. Plano e página de unidades ficam como resumo e são
  // conferidos contra a releitura de cada requisição.
  const pageRecord = { observations, explanations, studyUnits };
  if (stateStamp.annotationSetVersion === null || (page.context?.fragmento?.total ?? 0) <= 0) {
    forgetReviewPage(adapter, identity);
  } else {
    rememberReviewPage(adapter, identity, { annotationSetVersion: stateStamp.annotationSetVersion,
      characters: JSON.stringify(pageRecord).length,
      digest: await sha256Hex(JSON.stringify(contextObject)),
      planDigest: await sha256Hex(JSON.stringify(resolved.plan)),
      unitPageDigest: await sha256Hex(JSON.stringify(unitPage)),
      record: pageRecord });
  }
  return page;
};

async function resolveHumanSourceContentTarget({ adapter, principal, resolved, deadlineAt, requireExplanation = false }) {
  if (!resolved.microsequence) {
    const unit = resolved.studyUnits[0];
    return unit ? { kind: "study_unit", id: unit.studyUnit.id,
      version: Number(unit.version ?? unit.studyUnit.version ?? 1), content: unit.studyUnit } : null;
  }
  const microsequenceId = internalIdentity(resolved.microsequence, "microsequence");
  const entities = await loadAllCourseEntities(adapter, principal, resolved.course, deadlineAt);
  const entity = entities.find(item => item.entityType === "microsequence" && item.entityId === microsequenceId);
  if (!entity) throw new AuthoringApiError(404, "human_reference_not_found", "A microssequência não foi localizada no conteúdo corrente.");
  if (!Number.isSafeInteger(entity.version) || entity.version < 1) {
    throw new AuthoringApiError(503, "course_service_unavailable", "A versão da microssequência é inválida.");
  }
  if (requireExplanation && !entity.content?.explanation) {
    throw new AuthoringApiError(422, "explanation_not_materialized", "Produza a explicação antes de atribuir suas fontes de conteúdo.");
  }
  return { kind: "microsequence_explanation", id: microsequenceId,
    version: entity.version, content: entity.content?.explanation ?? null };
}

// O auditor recebe o registro de folhas do alvo lido: sem ele, a evidência é apenas
// estrutural; com ele, uma ocorrência que não localiza impede alegar `located`.
async function humanTargetSourceReferences({ adapter, principal, course, sources, deadlineAt,
  target = null, sourceScope = null }) {
  const details = sourceScope ?? new Map();
  const targets = target
    ? listCourseSourceOccurrenceTargets(target.content, { targetKind: target.kind }) : null;
  const readSource = (sourceId) => {
    const key = sourceReadScopeKey({ courseId: course.id, revision: course.revision,
      mode: "source", sourceId, targetKind: null, targetId: null });
    // O escopo guarda sempre Promise<VIEW>, igual ao consumidor de fontes previstas; a
    // descompactação valida depois do await, para o mesmo item atender os dois caminhos.
    if (!details.has(key)) details.set(key, adapter.getCourseSources({ principal, courseId: course.id,
      expectedRevision: course.revision, mode: "source", sourceId,
      targetKind: null, targetId: null, cursor: null, limit: 1, deadlineAt }));
    return details.get(key);
  };
  const unwrapSource = (view, sourceId) => {
    if (!Array.isArray(view?.items) || view.items.length > 1 || view.nextCursor != null ||
        view.items.length === 1 && view.items[0].sourceId !== sourceId) {
      fail("course_service_unavailable", "A Fonte do vínculo não pôde ser identificada.", null, 503);
    }
    return view.items[0] ?? null;
  };
  return { ...sources, items: await Promise.all(sources.items.map(async (item) => ({
    ...item, sourceLinks: await Promise.all(item.sourceLinks.map(async (link, index) => {
      const source = unwrapSource(await readSource(link.sourceId), link.sourceId);
      return { ...link, posicao: index + 1, evidencia: inspectCourseSourceEvidence(link, source, { targets }),
        fonte: source ? { localizada: true, titulo: source.title, citacao: source.citationText,
          status: source.status, ...(source.url ? { url: source.url } : {}),
          ...(SOURCE_STUDY_VISIBILITY_HUMAN_NAMES.has(source.studyVisibility)
            ? { visibilidadeNoEstudo: SOURCE_STUDY_VISIBILITY_HUMAN_NAMES.get(source.studyVisibility) }
            : {}) } : { localizada: false },
        anchors: link.anchors.map((reference) => {
          const position = source?.anchors?.findIndex(anchor => anchor.anchorId === reference.anchorId) ?? -1;
          if (position < 0) return { localizada: false };
          const anchor = source.anchors[position];
          return { localizada: true, posicao: position + 1, status: anchor.status,
            humanLocator: anchor.humanLocator, verificationExcerpt: anchor.verificationExcerpt,
            seletor: humanSourceSelector(anchor.selector), needsReverification: anchor.needsReverification };
        }) };
    }))
  }))) };
}

HUMAN_TASK_HANDLERS.consultar_fontes = async ({
  adapter, principal, args, deadlineAt
}) => {
  const units = args.unidade === undefined
    ? []
    : [humanReference(args.unidade, "unidade")];
  if (args.unidade !== undefined && args.explicacao !== undefined) {
    fail("invalid_human_task_argument", "Escolha a unidade ou a explicação da microssequência para consultar fontes.");
  }
  const resolved = await resolveTaskContext({ adapter, principal,
    args: { ...args, microssequencia: args.explicacao }, deadlineAt, units });
  const continuation = await openHumanReadContinuation({ args, course: resolved.course, task: 'consultar_fontes' });
  const target = await resolveHumanSourceContentTarget({ adapter, principal, resolved, deadlineAt });
  const mode = resolved.source ? "source" : target ? "target" : "catalog";
  const sources = await adapter.getCourseSources({
    principal,
    courseId: resolved.course.id,
    expectedRevision: resolved.course.revision,
    mode,
    sourceId: resolved.source?.sourceId ?? null,
    targetKind: target?.kind ?? null,
    targetId: target?.id ?? null,
    cursor: continuation.p,
    limit: mode === "catalog" ? 24 : 1,
    deadlineAt
  });
  if (!Array.isArray(sources?.items)) fail('course_service_unavailable', 'A página de fontes é inválida.', null, 503);
  const readableSources = mode === "target"
    ? await humanTargetSourceReferences({ adapter, principal, course: resolved.course, sources, deadlineAt,
      target })
    : mode === "source" ? { ...sources, items: sources.items.map(source => {
      const { anchors, ...rest } = source;
      return { ...rest, anchors: (anchors ?? []).map((anchor, index) => {
        const { selector, ...anchorRest } = anchor;
        return { ...anchorRest, posicao: index + 1, seletor: humanSourceSelector(selector) };
      }) };
    }) } : sources;
  const context = args.busca === undefined
    ? readableSources
    : {
        ...readableSources,
        items: readableSources.items.filter((item) => JSON.stringify(item)
          .toLocaleLowerCase("pt-BR")
          .includes(text(args.busca, "busca", 300).toLocaleLowerCase("pt-BR")))
      };
  if (sources?.nextCursor != null && (typeof sources.nextCursor !== 'string' ||
      !sources.nextCursor || sources.nextCursor === continuation.p)) {
    fail('course_service_unavailable', 'A página de fontes perdeu o ponto de continuação.', null, 503);
  }
  const readContext = await paginateHumanReadContext(withoutTechnicalState({ sources: context }),
    { state: continuation, nextPage: sources?.nextCursor ?? null });
  // H3: uma página vazia com continuação não conclui a busca. A orientação precisa
  // mandar seguir a paginação, sem deixar «Confira as fontes indicadas.» sugerir
  // que a lista terminou quando ela ainda tem trechos por ler.
  const buscaSemItens = args.busca !== undefined && context.items?.length === 0;
  const buscaContinua = buscaSemItens && readContext.temMais === true;
  return result(buscaSemItens
    ? buscaContinua
      ? 'Nenhuma fonte corresponde à busca neste trecho; a busca ainda não terminou.'
      : 'Nenhuma fonte corresponde à busca neste trecho.'
    : "Li as fontes e âncoras deste trecho.", {
    deepLink: target ? courseDeepLink(adapter, resolved.course, "content",
      [[target.kind === "study_unit" ? "studyUnitId" : "explanationId", target.id]])
      : courseDeepLink(adapter, resolved.course, "sources", resolved.source ? [["sourceId", resolved.source.sourceId]] : []),
    nextDecision: buscaContinua
      ? 'Continue a mesma busca com a continuação recebida; uma página sem itens não conclui a consulta.'
      : null,
    context: readContext
  });
};

function componentLookupText(value) {
  return String(value || "").replace(/\s+/gu, " ").trim().toLocaleLowerCase("pt-BR");
}

const COMPONENT_SLOT_LABEL = Object.freeze({
  content: "conteudo",
  response: "resposta",
  feedback: "feedback"
});
// Rótulos resolvidos pelo consumidor da instância: o lugar de resposta aceita
// nome curto, nome completo ou rótulo do catálogo, sem ambiguidade entre eles.
const COMPONENT_LABELS_BY_ID = new Map(
  RESOURCE_PACKAGE_REGISTRY.listCatalog().map(({ id, label }) => [id, label])
);

function humanComponentSlots(slots) {
  return (Array.isArray(slots) ? slots : []).map((slot) => COMPONENT_SLOT_LABEL[slot] || slot);
}

function humanComponentReferences(references) {
  return (Array.isArray(references) ? references : [])
    .map((reference) => COMPONENT_LABELS_BY_ID.get(reference) || reference);
}

function componentSearchProjection(catalog) {
  return {
    coverage: catalog.coverage,
    total: Number.isSafeInteger(catalog.total) ? catalog.total : catalog.candidates.length,
    candidates: catalog.candidates.map(({ packageId, version, ...candidate }) => {
      const profile = RESOURCE_CATALOG.getProfile(packageId, version);
      return {
        referencia: `${packageId}@${version}`,
        label: candidate.label,
        finalidade: profile?.purpose ?? null,
        ferramenta: profile?.tool?.label ?? null,
        fit: candidate.fit,
        useWhen: [...(candidate.useWhen || [])],
        avoidWhen: [...(candidate.avoidWhen || [])],
        compatibilidadeDeResposta: humanComponentReferences(candidate.responseCompatibility)
      };
    })
  };
}

// A orientação de descoberta acompanha só o primeiro trecho lógico da busca.
// Ela não vai à descrição compartilhada (o catálogo de tarefas tem orçamento
// próprio e a operação de Actions limita a descrição a 300 caracteres) nem se
// repete na resposta de contrato, que já traz finalidade, contrato e decisão.
function componentConsultationGuidance() {
  const orientacao = courseAuthoringGuidanceForCall("consultar_componentes");
  return orientacao ? { orientacao } : {};
}

function selectedComponentCandidate(reference, candidates) {
  const normalized = componentLookupText(reference);
  const direct = String(reference).trim().match(/^(.+)@(\d+\.\d+\.\d+)$/u);
  if (direct) return { packageId: direct[1], version: direct[2] };
  return candidates.find((candidate) => [candidate.packageId, candidate.label]
    .some((value) => componentLookupText(value) === normalized)) ?? null;
}

const COMPONENT_STUDY_UNIT_ROLE = Object.freeze({
  teoria: "theory",
  pratica: "practice"
});
const COMPONENT_SLOT = Object.freeze({
  conteudo: "content",
  resposta: "response",
  feedback: "feedback"
});

function componentFilter(value, field, mapping) {
  if (value === undefined) return "";
  const humanValue = text(value, field, 20);
  const normalized = mapping[humanValue];
  if (!normalized) {
    fail("invalid_human_task_argument", `${field} é inválido.`, { field });
  }
  return normalized;
}

function componentVocabularyFilter(value, field, records) {
  if (value === undefined) return [];
  const requested = normalizeFacetText(text(value, field, 120));
  const matches = records.filter((record) => [record.label, ...(record.aliases || [])]
    .some((candidate) => normalizeFacetText(candidate) === requested));
  if (matches.length !== 1) {
    fail(
      "invalid_human_task_argument",
      `${field} não corresponde a um termo humano inequívoco do catálogo.`,
      { field }
    );
  }
  return [matches[0].id];
}

HUMAN_TASK_HANDLERS.consultar_componentes = async ({ args }) => {
  const continuation = await openHumanReadContinuation({
    args,
    course: { id: RESOURCE_CATALOG.catalogVersion, revision: "components-v1" },
    task: "consultar_componentes"
  });
  let cursor = 0;
  if (continuation.p !== null) {
    try { cursor = JSON.parse(continuation.p); } catch { cursor = NaN; }
    if (!Number.isSafeInteger(cursor) || cursor < 0) {
      fail("invalid_read_continuation", "A continuação da descoberta é inválida. Repita a consulta inicial.");
    }
  }
  const query = [args.busca, args.funcao, args.componente]
    .filter((value) => value !== undefined)
    .map((value, index) => text(value, `consulta[${index}]`, 500))
    .join(" ");
  const catalog = RESOURCE_CATALOG.search({
    query,
    limit: 8,
    cursor,
    studyUnitRole: componentFilter(
      args.papel,
      "papel",
      COMPONENT_STUDY_UNIT_ROLE
    ),
    slot: componentFilter(args.lugar, "lugar", COMPONENT_SLOT),
    structureIds: componentVocabularyFilter(
      args.estrutura,
      "estrutura",
      RESOURCE_VOCABULARIES.structures
    ),
    taskOperationIds: componentVocabularyFilter(
      args.operacao,
      "operacao",
      RESOURCE_VOCABULARIES.taskOperations
    )
  });
  if (args.componente !== undefined) {
    const selected = selectedComponentCandidate(args.componente, catalog.candidates);
    const inspected = selected
      ? RESOURCE_CATALOG.contracts([selected]).items[0]
      : null;
    if (inspected?.status === "ok") {
      const definition = inspected.definition;
      const { example, ...contrato } = definition.contract;
      return result("Li os detalhes de uso do componente escolhido.", {
        nextDecision: "Este contrato descreve uma instância. Ao produzir a unidade, o conteúdo precisa de título, função didática, recursos, resposta quando aplicável, feedback e tópicos. Uma prática exige resposta avaliável e feedback explicativo local; o retorno das alternativas não substitui esse feedback.",
        context: {
          componentAuthoringContract: {
            referencia: `${definition.package}@${definition.version}`,
            rotulo: definition.manifest.label,
            finalidade: definition.manifest.purpose,
            slots: humanComponentSlots(definition.manifest.slots),
            ...(definition.manifest.tool ? { ferramenta: structuredClone(definition.manifest.tool) } : {}),
            compatibilidadeDeResposta: humanComponentReferences(definition.manifest.responseCompatibility),
            limitacoes: definition.manifest.limitations,
            contrato,
            schema: definition.schema,
            ...(Object.hasOwn(definition, "practiceTargets")
              ? { practiceTargets: definition.practiceTargets }
              : {}),
            modeloDeInstancia: {
              package: definition.package.replace(/^aralearn\.(resource|response)\./u, ""),
              data: example
            }
          }
        }
      });
    }
  }
  const context = await paginateHumanReadContext(withoutTechnicalState({
    ...(continuation.p === null
      ? componentConsultationGuidance()
      : {}),
    components: componentSearchProjection(catalog)
  }), {
    state: continuation,
    nextPage: catalog.nextCursor == null ? null : JSON.stringify(catalog.nextCursor)
  });
  return result("Encontrei representações candidatas para a função instrucional.", {
    nextDecision: catalog.hasMore
      ? `A consulta encontrou ${catalog.total} representações; este trecho mostra ${catalog.candidates.length}. Continue com os mesmos filtros e a continuação antes de concluir a escolha.`
      : "Qual representação cumpre melhor a função desta unidade?",
    context
  });
};

HUMAN_TASK_HANDLERS.criar_curso = async ({ adapter, principal, args, deadlineAt }) => {
  const title = text(args.titulo, "titulo", 300);
  const objective = text(args.objetivo, "objetivo", 2000);
  const receipt = await executeTrustedCourseWrite({
    load: async () => ({ title, objective }),
    build: async (state) => state,
    commit: async ({ requestId, ...value }) => await adapter.createCourse({
      principal,
      ...value,
      requestId,
      deadlineAt
    })
  });
  const course = {
    id: receipt.courseId ?? receipt.course?.courseId,
    title: receipt.title ?? receipt.course?.title ?? title,
    deepLink: receipt.deepLink ?? null
  };
  return result(`Criei o curso privado “${course.title}”.`, {
    deepLink: courseDeepLink(adapter, course, "planning"),
    nextDecision: "Ao planejar, preserve a dúvida que motivou o pedido, se houver. Pergunte só se faltar uma decisão que mude o curso.",
    context: { curso: { titulo: course.title, objetivo: objective }, criteriosDeEntrega: COURSE_AUTHORING_DELIVERY_CORE }
  });
};

HUMAN_TASK_HANDLERS.aprovar_mapa_curricular = async ({ adapter, principal, args, deadlineAt }) => {
  const receipt = await adapter.approveCourseCurricularMap({ principal, reference: args.referencia, deadlineAt });
  return result(receipt.idempotent ? "Recuperei a aprovação da mesma base inspecionada." : "Aprovei o mapa inspecionado.", {
    deepLink: courseDeepLink(adapter, { id: receipt.courseId }, "planning"), nextDecision: "Continue no foco e na cadência acordados.",
    context: { revisaoDoCurso: receipt.courseRevision, mapa: "aprovado", referencia: args.referencia }
  });
};

HUMAN_TASK_HANDLERS.salvar_explicacoes = async ({ adapter, principal, args, deadlineAt }) => {
  const response = await applyHumanCourseCorrections({ adapter, principal, course: args.curso,
    explanations: args.explicacoes,
    observations: normalizeCourseObservationCorrectionReferences(args.observacoesTratadas ?? []), deadlineAt });
  return { ...response,
    result: "Salvei as explicações e suas fontes. As unidades existentes foram preservadas; a revisão autoral é uma declaração separada.",
    nextDecision: "Convide a ler e marcar a revisão das explicações pelos links retornados. Se a pessoa pedir para avançar, produza o próximo passo autorizado e informe que as bases ainda sem marca permanecem pendentes de revisão. " + COURSE_AUTHORING_SHARED_REVIEW_GUIDANCE };
};

HUMAN_TASK_HANDLERS.salvar_mapa_curricular = async ({
  adapter, principal, args, deadlineAt
}) => {
  const course = humanCourseTitle(args);
  const input = normalizeCurricularMapArguments(args);
  let savedCourse = null;
  await executeTrustedCourseWrite({
    load: async () => {
      const resolved = await resolveHumanCourseContext({
        adapter, principal, course, deadlineAt
      });
      const plan = resolved.plan || await loadPlan(
        adapter,
        principal,
        resolved.course,
        deadlineAt
      );
      savedCourse = {
        ...resolved.course,
        revision: Number(plan.courseRevision)
      };
      const resolvedInput = structuredClone(input);
      const sources = new Map();
      for (const microsequence of resolvedInput.modules.flatMap((moduleValue) =>
        moduleValue.lessons.flatMap((lesson) => lesson.microsequences))) {
        microsequence.explanationPlan.sourceIds = await Promise.all(microsequence.explanationPlan.sourceIds.map(async (source) => {
          if (!sources.has(source)) sources.set(source, resolveHumanCourseContext({ adapter, principal, course, source, deadlineAt }));
          return (await sources.get(source)).source.sourceId;
        }));
      }
      return { ...resolved, course: savedCourse, plan, resolvedInput };
    },
    build: async (state, { newId }) => await buildCurricularMapWrite({ state, input: state.resolvedInput, newId }),
    commit: async ({ requestId, ...value }) => await adapter.saveCourseCurricularMap({
      principal, ...value, requestId, deadlineAt
    })
  });
  const persisted = await loadPlan(adapter, principal, savedCourse, deadlineAt);
  const startingMap = input.modules.length === 0;
  return result(startingMap
    ? "Salvei o público, os pré-requisitos e o escopo. O rascunho ainda precisa dos ramos curriculares."
    : "Salvei o mapa curricular como rascunho para inspeção.", {
    deepLink: courseDeepLink(adapter, savedCourse, "planning"),
    nextDecision: startingMap
      ? "Continue com salvar_ramo_curricular: módulos, lições e microssequências em ordem de dependência, preservando detalhes e cobertura. Ao concluir, consulte o planejamento completo para inspeção."
      : "Inspecione a cobertura, a ordem e a ênfase; a aprovação usa a referência desta versão salva.",
    context: planConfirmationContext(persisted)
  });
};

HUMAN_TASK_HANDLERS.salvar_parte = async ({ adapter, principal, args, deadlineAt }) => {
  const autonomous = humanAutonomyArgument(args);
  const course = humanCourseTitle(args);
  const partReference = optionalReference(args.parte, "parte");
  const title = text(args.titulo, "titulo", 300);
  const intent = text(args.intencao, "intencao", 4000);
  if (args.posicao != null && (!Number.isSafeInteger(args.posicao) || args.posicao < 1 || args.posicao > 64)) {
    fail("invalid_authoring_part_position", "A posição do lote deve estar entre 1 e 64.");
  }
  const titles = normalizePartMicrosequenceTitles(args.microssequencias);
  const progression = textList(args.progressao, "progressao", {
    minimum: 1,
    maximum: 64,
    itemMaximum: 1000
  });
  let savedPartId = null;
  let savedCourse = null;
  let process = null;
  let allowDraftMap = false;
  const receipt = await executeTrustedCourseWrite({
    load: async () => {
      const resolved = await resolveHumanCourseContext({
        adapter, principal, course, part: partReference ?? null, deadlineAt
      });
      savedCourse = resolved.course;
      const plan = resolved.plan || await loadPlan(
        adapter,
        principal,
        resolved.course,
        deadlineAt
      );
      const currentCourse = {
        ...resolved.course,
        revision: Number(plan.courseRevision)
      };
      process = await currentAuthoringProcessContext({
        adapter,
        principal,
        resolved: { ...resolved, course: currentCourse, plan },
        deadlineAt,
        processReference: args.processo ?? null,
        autonomous
      });
      if (process.exigeConciliacao) {
        fail("authoring_process_conflict", "Resolva as condições conflitantes do recorte antes de produzir.", null, 409);
      }
      return {
        ...resolved,
        course: currentCourse,
        plan,
        process,
        entities: await loadAllCourseEntities(
          adapter,
          principal,
          currentCourse,
          deadlineAt
        )
      };
    },
    build: async (state, { newId }) => {
      allowDraftMap = state.process?.processoCorrente?.pontosDeRevisao?.includes("curricular_map") === false;
      const built = await buildProductionPart({
        state, titles, progression, title, intent, position: args.posicao == null ? null : args.posicao - 1, newId,
        allowDraftMap
      });
      savedPartId = built.part.partId;
      return built;
    },
    commit: async ({ requestId, ...value }) => await adapter.saveCourseAuthoringPart({
      principal, ...value, requestId, allowDraftMap, deadlineAt
    })
  });
  return result(partReference === undefined
    ? `Preparei a parte de produção: ${title}.`
    : `Atualizei a parte de produção: ${title}.`, {
    deepLink: courseDeepLink(adapter, savedCourse, "planning", [["authoringPartId", savedPartId]]),
    nextDecision: "A parte está pronta para leitura focal e produção.",
    context: {
      revisaoDoCurso: receipt.courseRevision,
      parte: { titulo: title, intencao: intent, microssequencias: titles, progressao: progression },
      changed: receipt.changed !== false,
      ...(process || {})
    }
  });
};

HUMAN_TASK_HANDLERS.materializar_parte = async ({
  adapter, principal, args, deadlineAt
}) => {
  if (args.recuperacao !== undefined) {
    // Modo somente-leitura: a referência exata devolvida pelo erro é fechada, e
    // sem ela o curso e a microssequência localizam a tentativa perdida. Nenhum
    // argumento de produção acompanha as duas leituras.
    exactFields(args, new Set(["recuperacao"]));
    const pedido = args.recuperacao;
    if (pedido !== null && typeof pedido === "object" && !Array.isArray(pedido) &&
        Object.keys(pedido).sort().join(",") === "courseId,operation,requestId") {
      return resumeHumanCoursePartMaterialization({ adapter, principal, recuperacao: pedido, deadlineAt });
    }
    if (pedido === null || typeof pedido !== "object" || Array.isArray(pedido) ||
        !Object.hasOwn(pedido, "curso")) {
      fail("invalid_materialization_recovery",
        "Use a recuperação exata devolvida pela materialização deste curso, ou o curso e a microssequência para localizar a tentativa.");
    }
    exactFields(pedido, new Set(["curso", "microssequencia", "continuacao"]));
    // A continuação é opaca e devolvida por esta mesma leitura; um valor de
    // outra forma não vira recorte silencioso.
    const continuacao = pedido.continuacao === undefined ? null :
      typeof pedido.continuacao === "string" && pedido.continuacao.length > 0 &&
        pedido.continuacao.length <= 4096 ? pedido.continuacao : false;
    if (continuacao === false) {
      fail("invalid_materialization_recovery", "A continuação da descoberta é inválida.");
    }
    const discoveryContext = await resolveTaskContext({ adapter, principal,
      args: { curso: pedido.curso, microssequencia: pedido.microssequencia }, deadlineAt });
    // Sem microssequência a resolução não lê o planejamento; a identidade das
    // Partes devolvidas depende dele, então a leitura acontece sempre.
    if (discoveryContext.plan === null || discoveryContext.plan === undefined) {
      discoveryContext.plan = await adapter.getCourseInstructionalPlan({ principal,
        courseId: discoveryContext.course.id, recentLimit: 1, deadlineAt });
      if (discoveryContext.plan?.courseRevision !== discoveryContext.course.revision) {
        fail("course_revision_conflict", "O planejamento mudou; releia o foco de produção.", null, 409);
      }
    }
    const parts = Array.isArray(discoveryContext.plan?.plan?.parts)
      ? discoveryContext.plan.plan.parts : [];
    const microsequence = pedido.microssequencia === undefined ? null : discoveryContext.microsequence;
    const part = microsequence === null ? null : parts.find(item =>
      (item?.microsequences ?? []).some(micro => micro?.id === microsequence.id)) ?? null;
    const discovery = await discoverHumanCoursePartMaterialization({ adapter, principal,
      courseId: discoveryContext.course.id, authoringPartId: part?.id ?? null,
      microsequence, parts, cursor: continuacao, deadlineAt });
    return result(discovery.result, { deepLink: discovery.navigation,
      nextDecision: discovery.nextDecision, context: discovery.context });
  }
  for (const field of ["curso", "unidades"]) {
    if (!Object.hasOwn(args, field)) fail("missing_human_task_argument", `Informe ${field}.`, { field });
  }
  const autonomous = humanAutonomyArgument(args);
  const course = humanCourseTitle(args);
  let resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt });
  let focal = await prepareFocalTask({ adapter, principal, args, resolved, deadlineAt });
  resolved.part = focal.part;
  let process = await currentAuthoringProcessContext({ adapter, principal, resolved, deadlineAt,
    processReference: args.processo ?? null, autonomous });
  if (process.exigeConciliacao) fail("authoring_process_conflict", "Resolva as condições conflitantes do recorte antes de produzir.", null, 409);
  let allowDraft = process.processoCorrente.pontosDeRevisao.includes("curricular_map") === false;
  let preparationValidatedBeforeDerivedPart = false;
  // A revisão lida protege a gravação direta inclusive entre resolução e escrita.
  let expectedPreparationCourseRevision = args.revisaoDoCurso ?? null;
  if (Object.hasOwn(args, "revisaoDoCurso") && (!Number.isSafeInteger(args.revisaoDoCurso) ||
      args.revisaoDoCurso < 1 || args.revisaoDoCurso !== resolved.course.revision)) {
    fail("human_materialization_preflight_stale",
      "A versão do curso mudou. Retome o foco e confira o conteúdo salvo antes de gravar.", null, 409);
  }
  if (Object.hasOwn(args, "preparationReference") &&
      (typeof args.preparationReference !== "string" || !args.preparationReference.trim())) {
    fail("invalid_human_task_argument", "A referência do preparo precisa ser válida.");
  }
  if (focal.part.id === null) {
    // Agrupamento técnico derivado do mapa em rascunho: persiste a Parte com a
    // autonomia que o processo validado autoriza e relê antes de materializar.
    // Mapa aprovado dispensa autonomia; só o rascunho exige o mandato autorizado.
    const mapaAprovado = resolved.plan?.plan?.curriculumMapStatus === "approved";
    if (!allowDraft && !mapaAprovado) fail("curricular_map_not_approved",
      curricularMapProductionBlockMessage(resolved.plan?.plan?.curriculumMapStatus), null, 409);
    if (focal.units.length > 0) {
      const prepared = await preflightHumanCourseMaterialization({ adapter, principal, context: resolved,
        planUnits: safeClone(focal.units, "unidades", 480 * 1024),
        explanations: safeClone(focal.explanations, "explicacoes", 480 * 1024),
        complete: args.concluir === true, allowDraftCurricularMap: allowDraft, deadlineAt });
      if (prepared.state === "ready" && expectedPreparationCourseRevision === null && !args.preparationReference) {
        fail("human_materialization_preparation_required",
          "Informe revisaoDoCurso da retomada ou a referência de preparar_materializacao.");
      }
      if (prepared.state !== "ready" || (args.preparationReference && prepared.referencia !== args.preparationReference)) {
        fail("human_materialization_preflight_stale",
          "A preparação não corresponde à base e às unidades atuais; prepare novamente antes de criar a Parte técnica.",
          { preflight: prepared }, 409);
      }
      preparationValidatedBeforeDerivedPart = true;
    }
    const savedPart = await adapter.saveCourseAuthoringPart({
      principal,
      courseId: resolved.course.id,
      requestId: ("parte-tecnica-" + String(focal.microsequence.id).replace(/[^A-Za-z0-9._:-]/gu, "-") +
        "-" + resolved.course.revision).slice(0, 128),
      expectedCourseRevision: resolved.course.revision,
      expectedPlanVersion: planVersion(resolved.plan),
      allowDraftMap: allowDraft && !mapaAprovado,
      part: { partId: null, position: focal.part.position, title: focal.part.title,
        intent: focal.part.intent, progression: focal.part.progression,
        microsequences: focal.part.microsequences.map((item, index) => ({ microsequenceId: item.id, position: index })) },
      deadlineAt
    });
    expectedPreparationCourseRevision = savedPart.courseRevision;
    resolved = await resolveTaskContext({ adapter, principal, args, deadlineAt });
    focal = await prepareFocalTask({ adapter, principal, args, resolved, deadlineAt });
    if (focal.part.id === null) throw new AuthoringApiError(503, "course_service_unavailable",
      "A Parte derivada não pôde ser relida antes da materialização.");
    if (expectedPreparationCourseRevision !== resolved.course.revision ||
        savedPart.planVersion !== planVersion(resolved.plan)) {
      fail("human_materialization_preflight_stale",
        "A base mudou depois da criação da Parte técnica; prepare novamente antes de gravar unidades.", null, 409);
    }
    resolved.part = focal.part;
    process = await currentAuthoringProcessContext({ adapter, principal, resolved, deadlineAt,
      processReference: args.processo ?? null, autonomous });
    if (process.exigeConciliacao) fail("authoring_process_conflict", "Resolva as condições conflitantes do recorte antes de produzir.", null, 409);
    allowDraft = process.processoCorrente.pontosDeRevisao.includes("curricular_map") === false;
  }
  const part = Number(focal.part.position) + 1;
  const output = await materializeHumanCoursePart({ adapter, principal, course, part,
    complete: args.concluir === true,
    allowDraftCurricularMap: allowDraft,
    units: safeClone(focal.units, "unidades", 480 * 1024),
    explanations: safeClone(focal.explanations, "explicacoes", 480 * 1024),
    preparationReference: args.preparationReference,
    preparationValidatedBeforeDerivedPart,
    expectedPreparationCourseRevision, deadlineAt });
  return { ...output, context: { ...output.context, ...process },
    nextDecision: output.nextDecision + " " + (process.processoCorrente.pontosDeRevisao.includes("study_unit")
      ? "Convide a ler e marcar a revisão das unidades. Consulte as marcas já feitas no app; um pedido para avançar autoriza o próximo passo do mandato, deixando o conteúdo anterior sem marca pendente de revisão."
      : process.processoCorrente.foco === "content"
      ? "Continue as explicações e fontes no recorte autorizado, seguindo a cadência vigente."
      : "Continue o ciclo autorizado na cadência vigente, respeitando os pontos de revisão e as condições do recorte.") };
};

HUMAN_TASK_HANDLERS.aplicar_correcoes = async ({
  adapter, principal, args, deadlineAt
}) => await applyHumanCourseCorrections({
  adapter,
  principal,
  course: humanCourseTitle(args),
  corrections: args.correcoes === undefined ? [] : safeClone(args.correcoes, "correcoes", 480 * 1024),
  explanations: args.explicacoes === undefined ? [] : safeClone(args.explicacoes, "explicacoes", 480 * 1024),
  observations: normalizeCourseObservationCorrectionReferences(args.observacoesTratadas ?? []),
  allowSourceLinkSelector: true,
  deadlineAt
});

HUMAN_TASK_HANDLERS.retomar_correcao = async ({ adapter, principal, args, deadlineAt }) => {
  if (args.recuperacao !== undefined) {
    const value = args.recuperacao;
    if (args.curso !== undefined || args.tentativa !== undefined || !value || typeof value !== "object" ||
        Object.keys(value).sort().join(",") !== "courseId,operation,requestId" || value.operation !== "course_observation_correction" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(value.courseId) ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(value.requestId)) {
      fail("invalid_observation_recovery", "Use a recuperação exata devolvida pela correção deste curso.");
    }
    return resumeHumanCourseObservationCorrection({ adapter, principal, courseId: value.courseId,
      requestId: value.requestId, deadlineAt });
  }
  if (typeof args.tentativa !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(args.tentativa)) {
    fail("invalid_observation_recovery", "Conserve a identidade da tentativa original.");
  }
  const resolved = await resolveHumanCourseContext({ adapter, principal, course: args.curso, deadlineAt });
  return resumeHumanCourseObservationCorrection({ adapter, principal, courseId: resolved.course.id,
    requestId: args.tentativa, deadlineAt });
};

HUMAN_TASK_HANDLERS.declarar_revisao = async ({ adapter, principal, args, deadlineAt }) => {
  if (!["revisado", "retirar"].includes(args.declaracao)) fail("invalid_human_task_argument", "Informe a declaração expressa da pessoa autora.");
  const reference = openContentReviewReference(args.referencia, principal, "human_review");
  const { courseId, targetKind, targetId, basisHash, requestId } = reference;
  const reviewed = args.declaracao === "revisado";
  const read = async () => normalizeCourseContentReview(await adapter.getCourseContentReview({ principal,
    courseId, targetKind, targetId, deadlineAt }), { courseId, targetKind, targetId });
  const before = await read();
  if (before.basisHash !== basisHash) fail("course_content_review_conflict", "O conteúdo salvo mudou; inspecione a base atual antes de declarar revisão.", null, 409);
  let saved;
  try {
    saved = await adapter.setCourseContentReview({ principal, courseId, targetKind, targetId,
      expectedBasisHash: basisHash, reviewed, requestId, deadlineAt });
  } catch (error) {
    if (Number(error?.status) >= 400 && Number(error.status) < 500 && ![408, 425, 429].includes(Number(error.status))) throw error;
    const current = await read().catch(() => null);
    if (!current || current.basisHash !== basisHash || reviewed !== (current.contentReview.state === "current")) {
      throw new AuthoringApiError(409, "course_write_uncertain", "A declaração ainda precisa ser reconciliada pela mesma referência.",
        { requestId, targetCourseId: courseId, operation: "course_content_review" });
    }
    saved = current;
  }
  return result(reviewed ? "Registrei a declaração expressa de revisão desta base salva." : "Retirei a declaração de revisão deste objeto.", {
    deepLink: courseDeepLink(adapter, { id: courseId }, "content", targetKind === "study_unit"
      ? [["studyUnitId", targetId]] : [["explanationId", targetId]]),
    context: { revisao: saved.contentReview.state, referencia: args.referencia }
  });
};

HUMAN_TASK_HANDLERS.registrar_inspecao = async ({ adapter, principal, args, deadlineAt }) => {
  if (args.leitura !== undefined || args.confronto !== undefined || args.referencia?.startsWith?.("lp.")) {
    return await registerLearnerPass({ adapter, principal, args, deadlineAt, result });
  }
  const { courseId, targetKind, targetId, basisHash, requestId } =
    openContentReviewReference(args.referencia, principal, "ai_inspection");
  const report = normalizeCourseContentInspectionReport(args.parecer);
  const recover = async () => adapter.getCourseContentInspectionReceipt({ principal, courseId, targetKind, targetId,
    expectedBasisHash: basisHash, report, requestId, deadlineAt });
  const recovered = await recover();
  const response = (saved, message) => result(message, {
    deepLink: createHumanNavigation(adapter, { courseId, relation: "content", target: { kind: targetKind, id: targetId } }),
    context: { inspecaoIA: saved.inspection, referenciaInspecao: args.referencia }
  });
  if (recovered) return response(recovered, "Recuperei o parecer da mesma tentativa; ele não reavalia a base atual.");
  if (!hasCurrentPedagogicalAudit(report.checks)) fail("pedagogical_audit_configuration_required",
    "Novos pareceres precisam avaliar também configuration: a realização observável da configuração aplicada.");
  const read = async () => normalizeCourseContentInspection(await adapter.getCourseContentInspection({
    principal, courseId, targetKind, targetId, deadlineAt }), { courseId, targetKind, targetId });
  const before = await read();
  if (before.basisHash !== basisHash) fail("course_ai_inspection_conflict",
    "O conteúdo mudou; leia e inspecione a base atual antes de registrar o parecer.", null, 409);
  if (!before.pedagogicalBasis) fail("course_ai_inspection_unavailable",
    "A base pedagógica da inspeção não está disponível. Atualize o serviço antes de registrar o parecer.", null, 503);
  report.checks = normalizePedagogicalAudit(report.checks, before.pedagogicalBasis);
  requirePedagogicalAuditConsistency(report, before.pedagogicalBasis);
  let saved;
  try {
    saved = await adapter.recordCourseContentInspection({ principal, courseId, targetKind, targetId,
      expectedBasisHash: basisHash, report, requestId, deadlineAt });
  } catch (error) {
    if (Number(error?.status) >= 400 && Number(error.status) < 500 && ![408, 425, 429].includes(Number(error.status))) throw error;
    const receipt = await recover().catch(() => null);
    if (receipt) return response(receipt, "Recuperei o parecer da mesma tentativa; ele não reavalia a base atual.");
    const current = await read().catch(() => null);
    if (!current || current.basisHash !== basisHash || current.inspection.state !== "current" ||
        canonicalAuthoringValue(current.inspection.report) !== canonicalAuthoringValue(report)) {
      throw new AuthoringApiError(409, "course_write_uncertain",
        "Repita registrar_inspecao com a mesma referência e o mesmo parecer: com recibo, ele devolve o parecer salvo sem reavaliar a base; sem recibo, a base é validada antes de registrar, e base alterada recusa sem gravar.",
        { requestId, targetCourseId: courseId, operation: "course_ai_inspection" });
    }
    saved = current;
  }
  return response(saved, report.outcome === "needs_attention"
    ? "Registrei os pontos de atenção. Confira o parecer, corrija as insuficiências confirmadas e registre nova inspeção."
    : "Registrei o parecer de IA sobre a base lida.");
};

HUMAN_TASK_HANDLERS.decidir_observacao = async ({ adapter, principal, args, deadlineAt }) => {
  if (args.confirmado !== true || !["aceitar_vigente", "encerrar_sem_alteracao"].includes(args.decisao)) {
    fail("human_observation_decision_required", "Registre somente a decisão expressa da pessoa autora sobre os alvos inspecionados.");
  }
  const reference = plainObject(args.referencia, "referencia");
  exactFields(reference, new Set(["annotationId", "annotationVersion", "targetSetVersion", "targets"]));
  const command = normalizeCourseAnchoredAnnotationCommand({ type: "decide_anchored_annotation",
    annotationId: reference.annotationId, expectedAnnotationVersion: reference.annotationVersion,
    expectedTargetSetVersion: reference.targetSetVersion, targets: reference.targets,
    decision: args.decisao === "aceitar_vigente" ? "approve" : "cancel", reason: args.motivo ?? null });
  const resolved = await resolveHumanCourseContext({ adapter, principal, course: humanCourseTitle(args), deadlineAt });
  await executeTrustedCourseWrite({ maxCasRetries: 0,
    load: async () => resolved,
    build: () => ({ courseId: resolved.course.id, expectedCourseRevision: null, command }),
    commit: request => adapter.executeCourseAnchoredAnnotationCommand({ principal, ...request, deadlineAt })
  });
  return result(args.decisao === "aceitar_vigente" ? "Registrei a aceitação dos alvos inspecionados." :
    "Encerrei os alvos selecionados com o motivo informado.", {
    deepLink: createHumanNavigation(adapter, { courseId: resolved.course.id, relation: "observations",
      target: { kind: "anchored_annotation", id: reference.annotationId } }),
    context: { decisao: args.decisao, alvosDecididos: reference.targets.length }
  });
};

function designScope(resolved) {
  const unitId = resolved.studyUnits?.[0]?.studyUnit?.id ?? null;
  return unitId
    ? { kind: "study_unit", ref: unitId }
    : resolved.microsequence
    ? { kind: "didactic_microsequence", ref: resolved.microsequence.id }
    : resolved.lesson ? { kind: "lesson", ref: resolved.lesson.id }
    : resolved.module ? { kind: "module", ref: resolved.module.id }
    : { kind: "course", ref: resolved.course.id };
}

async function applyDesignCommandBatch({
  adapter, principal, course, module = null, lesson = null, microsequence, studyUnit, commands, deadlineAt
}) {
  return await executeTrustedCourseWrite({
    operation: COURSE_DESIGN_BATCH_OPERATION,
    maxCasRetries: 0,
    load: async () => await resolveHumanCourseContext({
      adapter,
      principal,
      course, module, lesson,
      microsequence: microsequence ?? null,
      studyUnits: studyUnit == null ? [] : [studyUnit],
      deadlineAt
    }),
    build: async (resolved) => ({
      courseId: resolved.course.id,
      expectedCourseRevision: resolved.course.revision,
      commands: commands.map(command => ({
        ...command,
        scope: designScope(resolved)
      }))
    }),
    commit: async request => await adapter.applyCourseDesignCommandBatch({
      principal, ...request, deadlineAt
    }),
    reconcile: async ({ request }) => {
      const receipt = await adapter.getCourseDesignBatchReceipt({
        principal,
        courseId: request.courseId,
        requestId: request.requestId,
        deadlineAt
      });
      if (receipt.status !== "confirmed") return { status: receipt.status };
      const current = await adapter.getCourseInstructionalPlan({
        principal,
        courseId: request.courseId,
        recentLimit: 1,
        deadlineAt
      });
      if (current.courseId != null && current.courseId !== request.courseId ||
          !Number.isSafeInteger(current.courseRevision) ||
          current.courseRevision < receipt.result.courseRevision) {
        return { status: "pending" };
      }
      return { status: "confirmed", result: receipt.result };
    }
  });
}

HUMAN_TASK_HANDLERS.ajustar_configuracao = async ({
  adapter, principal, args, deadlineAt
}) => {
  if (args.recuperacao !== undefined) {
    exactFields(args, new Set(["recuperacao"]));
    const recuperacao = normalizeCourseDesignRecovery(args.recuperacao);
    const receipt = await adapter.getCourseDesignRecoveryReceipt({
      principal,
      courseId: recuperacao.courseId,
      requestId: recuperacao.requestId,
      operation: recuperacao.operation,
      deadlineAt
    });
    if (receipt.status === "confirmed") {
      const batch = recuperacao.operation === COURSE_DESIGN_BATCH_OPERATION;
      return result(batch
        ? "Recuperei o lote de configuração já salvo; nenhuma escrita foi repetida."
        : "Recuperei o ajuste de configuração já salvo; nenhuma escrita foi repetida.", {
        deepLink: null,
        nextDecision: "Releia a configuração aplicada antes de propor outra alteração.",
        context: {
          configuracaoRecuperada: {
            status: receipt.status,
            courseId: receipt.result.courseId,
            requestId: receipt.result.requestId,
            operation: recuperacao.operation,
            courseRevision: receipt.result.courseRevision,
            changed: receipt.result.changed,
            ...(batch ? { changes: receipt.result.changes } : { change: receipt.result.change })
          }
        }
      });
    }
    throw new AuthoringApiError(
      409,
      "course_write_uncertain",
      receipt.status === "expired"
        ? "O recibo desta tentativa expirou; preserve o estado salvo e não reaplique o lote."
        : "O recibo desta tentativa ainda não está disponível; releia o estado salvo sem reaplicar o lote.",
      {
        requestId: recuperacao.requestId,
        targetCourseId: recuperacao.courseId,
        operation: recuperacao.operation
      }
    );
  }
  const course = humanCourseTitle(args);
  const module = optionalReference(args.modulo, "modulo") ?? null;
  const lesson = optionalReference(args.licao, "licao") ?? null;
  const microsequence = optionalReference(args.microssequencia, "microssequencia");
  const studyUnit = optionalReference(args.unidade, "unidade");
  const origin = {
    automatica: "automatic",
    fixada_pelo_autor: "author",
    pesquisa: "research_condition"
  }[args.condicao];
  if (!origin) {
    fail("invalid_human_task_argument", "condicao é inválida.", { field: "condicao" });
  }
  const reason = text(args.motivo, "motivo", 1000, { optional: true });
  if (microsequence !== undefined && studyUnit !== undefined) {
    fail(
      "ambiguous_human_scope",
      "Informe microssequência ou unidade de estudo, não os dois escopos ao mesmo tempo.",
      null,
      409
    );
  }
  const parameters = args.parametros === undefined ? null : plainObject(args.parametros, "parametros");
  const automaticFields = args.automaticos === undefined ? [] : args.automaticos;
  if (!Array.isArray(automaticFields) || automaticFields.some((field) => !PARAMETER_FIELDS.includes(field)) ||
      new Set(automaticFields).size !== automaticFields.length) {
    fail("invalid_human_task_argument", "A seleção de parâmetros automáticos é inválida.");
  }
  if (!parameters && !automaticFields.length && args.direcaoEditorial === undefined) {
    fail("missing_human_task_argument", "Informe parâmetros, delegação automática e/ou direção editorial.");
  }
  if (origin === "automatic" && parameters && Object.values(parameters).some((value) => value !== null)) {
    fail("invalid_human_task_argument", "Para delegar sem valor, use automaticos. Escolhas automáticas são registradas durante a materialização.");
  }
  const guidance = args.direcaoEditorial === undefined
    ? undefined
    : args.direcaoEditorial === null
      ? null
      : text(args.direcaoEditorial, "direcaoEditorial", 4000);
  const preflightState = await resolveHumanCourseContext({
    adapter,
    principal,
    course, module, lesson,
    microsequence: microsequence ?? null,
    studyUnits: studyUnit == null ? [] : [studyUnit],
    deadlineAt
  });
  const knownComponentRefs = RESOURCE_PACKAGE_REGISTRY.listCatalog()
    .map(({ id, version }) => `${id}@${version}`);
  const commands = [];
  if (parameters) {
    exactFields(parameters, new Set(Object.keys(PARAMETER_FIELD_TO_ID)));
    if (!Object.keys(parameters).length) {
      fail("missing_human_task_argument", "Informe ao menos um parâmetro pedagógico.");
    }
    for (const [field, value] of Object.entries(parameters)) {
      const parameterId = PARAMETER_FIELD_TO_ID[field];
      if (!COURSE_DESIGN_PARAMETER_DEFINITIONS.some(({ id }) => id === parameterId)) {
        fail("invalid_human_task_argument", `${field} não pertence ao catálogo pedagógico.`);
      }
      commands.push(normalizeCourseDesignCommand(value === null
          ? { type: "clear_parameter", scope: designScope(preflightState), parameterId }
          : {
              type: "set_parameter",
              scope: designScope(preflightState),
              parameterId,
              value: safeClone(value, field, 16 * 1024),
              origin,
              reason: reason ?? (origin === "automatic"
                ? "Valor calibrado automaticamente para o contexto corrente."
                : origin === "research_condition"
                  ? "Condição de pesquisa fixada explicitamente."
                  : "Condição fixada explicitamente pela pessoa autora.")
            }, { knownComponentRefs }));
    }
  }
  for (const field of automaticFields) {
    if (parameters && Object.hasOwn(parameters, field)) {
      fail("invalid_human_task_argument", "Um parâmetro não pode ser fixado e delegado no mesmo pedido.");
    }
    commands.push(normalizeCourseDesignCommand({ type: "delegate_parameter",
      scope: designScope(preflightState), parameterId: PARAMETER_FIELD_TO_ID[field],
      reason: reason ?? "A pessoa autora delegou a escolha ao contexto de produção." }));
  }
  if (guidance !== undefined) {
    commands.push(normalizeCourseDesignCommand(guidance === null
      ? { type: "clear_guidance", scope: designScope(preflightState) }
      : {
          type: "set_guidance",
          scope: designScope(preflightState),
          guidance,
          origin,
          reason: reason ?? (origin === "automatic"
            ? "Direção editorial calibrada automaticamente para o contexto corrente."
            : origin === "research_condition"
              ? "Direção editorial fixada como condição de pesquisa."
            : "Direção editorial fixada explicitamente pela pessoa autora.")
        }, { knownComponentRefs }));
  }
  const preservedOrigins = new Set();
  let applicableCommands = commands;
  if (origin === "automatic") {
    const currentScope = designScope(preflightState);
    const currentDesign = await adapter.getCourseDesign({
      principal,
      courseId: preflightState.course.id,
      scopeKind: currentScope.kind,
      scopeRef: currentScope.ref,
      childLimit: 1,
      childCursor: null,
      deadlineAt
    });
    const fixedOrigins = new Set(["author", "research_condition"]);
    const protectedParameterOrigins = new Map((currentDesign?.parameters ?? [])
      .filter((parameter) => parameter?.effectiveAssignment?.mode === "fixed" &&
        fixedOrigins.has(parameter?.effectiveAssignment?.origin))
      .map((parameter) => [
        parameter.parameterId,
        parameter.effectiveAssignment.origin
      ]));
    const protectedGuidanceOrigin = (currentDesign?.guidance?.effectiveAssignments ?? [])
      .map((assignment) => assignment?.origin)
      .find((currentOrigin) => fixedOrigins.has(currentOrigin)) ?? null;
    applicableCommands = commands.filter((command) => {
      if (["set_parameter", "clear_parameter"].includes(command.type) &&
          protectedParameterOrigins.has(command.parameterId)) {
        preservedOrigins.add(protectedParameterOrigins.get(command.parameterId));
        return false;
      }
      if (["set_guidance", "clear_guidance"].includes(command.type) &&
          protectedGuidanceOrigin) {
        preservedOrigins.add(protectedGuidanceOrigin);
        return false;
      }
      return true;
    });
  }
  const applied = applicableCommands.length
    ? await applyDesignCommandBatch({
      adapter,
      principal,
      course, module, lesson,
      microsequence,
      studyUnit,
      deadlineAt,
      commands: applicableCommands
    })
    : null;
  // Os comandos de desenho alteram parâmetros e orientação, não a identidade
  // nem o recorte dos objetos resolvidos antes do lote. Reutilizar esse contexto
  // evita uma releitura dispensável depois do commit; a revisão é atualizada
  // pelo recibo real para a leitura do desenho e para o link de retorno.
  const resolved = applied
    ? { ...preflightState, course: { ...preflightState.course, revision: applied.courseRevision } }
    : preflightState;
  try {
    const configuration = await adapter.getCourseDesign({
      principal,
      courseId: resolved.course.id,
      scopeKind: designScope(resolved).kind,
      scopeRef: designScope(resolved).ref,
      childLimit: 32,
      childCursor: null,
      deadlineAt
    });
    const preservedCondition = preservedOrigins.has("research_condition")
      ? "a condição de pesquisa"
      : preservedOrigins.has("author")
        ? "a condição fixada pela pessoa autora"
        : null;
    const automatic = origin === "automatic";
    return result(preservedCondition
      ? applicableCommands.length
        ? `Mantive ${preservedCondition} e atualizei os demais ajustes.`
        : `Mantive ${preservedCondition}; a calibração automática não a substituiu.`
      : "Atualizei a configuração autoral e reli os valores efetivos.", {
      deepLink: automatic
        ? null
        : courseDeepLink(adapter, resolved.course, "parameters",
          resolved.studyUnits?.[0]
            ? [["studyUnitId", resolved.studyUnits[0].studyUnit.id]]
            : resolved.microsequence
              ? [["didacticMicrosequenceId", resolved.microsequence.id]]
              : resolved.lesson ? [["lessonId", resolved.lesson.id]]
              : resolved.module ? [["moduleId", resolved.module.id]] : []),
      nextDecision: automatic ? null : "A intenção orienta futuras produções; aplicar ao conteúdo existente é uma alteração autoral própria.",
      context: {
        configuracao: projectConfiguration(configuration),
        ...(applied ? { configuracaoAplicada: {
          status: "confirmed",
          courseId: applied.courseId,
          requestId: applied.requestId,
          operation: COURSE_DESIGN_BATCH_OPERATION,
          courseRevision: applied.courseRevision,
          changed: applied.changed,
          changes: applied.changes
        } } : {})
      }
    });
  } catch (error) {
    if (!applied) throw error;
    throw new AuthoringApiError(
      409,
      "course_write_confirmed_read_pending",
      "A configuração foi confirmada e está salva, mas a releitura ou a preparação da resposta ainda não pôde ser concluída. Consulte a recuperação exata; não reenvie o ajuste.",
      {
        requestId: applied.requestId,
        targetCourseId: applied.courseId,
        operation: COURSE_DESIGN_BATCH_OPERATION
      }
    );
  }
};

HUMAN_TASK_HANDLERS.registrar_observacao = async ({
  adapter, principal, args, deadlineAt
}) => {
  const course = humanCourseTitle(args);
  const units = humanReferenceList(args.unidades, "unidades", { optional: true }) ?? [];
  if (!units.length && args.microssequencia === undefined) fail("invalid_human_task_argument", "Escolha a explicação e/ou as unidades da observação.");
  const rawText = text(args.texto, "texto", 2000);
  const capturedAt = new Date().toISOString();
  const category = args.categoria === undefined || args.categoria === null
    ? null
    : text(args.categoria, "categoria", 120);
  if (category !== null && !COURSE_ANCHORED_ANNOTATION_CATEGORIES.includes(category)) {
    fail("invalid_human_task_argument", "categoria não pertence às observações.", {
      field: "categoria"
    });
  }
  let savedCourse = null;
  await executeTrustedCourseWrite({
    load: async () => {
      const resolved = await resolveHumanCourseContext({
        adapter, principal, course, studyUnits: args.microssequencia === undefined ? units : [],
        microsequence: optionalReference(args.microssequencia, "microssequencia") ?? null, deadlineAt
      });
      if (args.microssequencia !== undefined && units.length) {
        const selected = await resolveHumanCourseContext({ adapter, principal, course, studyUnits: units, deadlineAt });
        if (selected.course.revision !== resolved.course.revision) fail("course_revision_conflict",
          "O curso mudou durante a seleção dos alvos; releia o recorte.", null, 409);
        resolved.studyUnits = selected.studyUnits;
      }
      savedCourse = resolved.course;
      return resolved;
    },
    build: async (resolved, { newId }) => ({
      courseId: resolved.course.id,
      expectedCourseRevision: resolved.course.revision,
      commands: [normalizeCourseAnchoredAnnotationCommand({
          type: "create_anchored_annotation",
          annotationId: await newId("observation:0"),
          target: resolved.microsequence ? { kind: "microsequence_explanation", id: resolved.microsequence.id }
            : { kind: "study_unit", id: resolved.studyUnits[0].studyUnit.id },
          targets: [...(resolved.microsequence ? [{ kind: "microsequence_explanation", id: resolved.microsequence.id }] : []),
            ...resolved.studyUnits.map(unit => ({ kind: "study_unit", id: unit.studyUnit.id }))],
          rawText,
          category,
          capturedAt,
          briefSummary: null
        })]
    }),
    commit: async ({ requestId, courseId, ...value }) =>
      await adapter.createCourseAnchoredAnnotations({
        principal, courseId, ...value, requestId, deadlineAt
      })
  });
  return result(
    "Registrei uma observação com todos os alvos selecionados.",
    {
      deepLink: courseDeepLink(adapter, savedCourse, "review"),
      nextDecision: "Quer registrar outra observação ou preparar a revisão das abertas?",
      context: { observationCount: 1, targetCount: units.length + (args.microssequencia !== undefined ? 1 : 0) }
    }
  );
};

HUMAN_TASK_HANDLERS.editar_observacao = async ({ adapter, principal, args, deadlineAt }) => {
  const reference = normalizeCourseObservationCorrectionReferences([args.observacao])[0];
  const rawText = text(args.texto, "texto", 2000);
  const resolved = await resolveHumanCourseContext({ adapter, principal, course: humanCourseTitle(args), deadlineAt });
  const read = async () => {
    const course = await adapter.getCourse({ principal, courseId: resolved.course.id, includeOutline: false, deadlineAt });
    if (course.courseId !== resolved.course.id || !Number.isSafeInteger(course.revision) || course.revision < 1) {
      fail("course_service_unavailable", "A revisão corrente do curso não pôde ser confirmada.", null, 503);
    }
    const page = await adapter.getCourseAnchoredAnnotations({ principal, courseId: resolved.course.id,
      expectedCourseRevision: course.revision, annotationSetVersion: null, cursor: null, limit: 1, deadlineAt,
      query: { mode: "detail", origins: ["author"], channels: [], states: ["open", "considered"], categories: [],
        includeUncategorized: true, subjectIds: [], hierarchy: null, annotationId: reference.annotationId } });
    const item = page?.items?.[0];
    if (!Array.isArray(page?.items) || page.items.length !== 1 || item.annotationId !== reference.annotationId ||
        item.provenance?.origin !== "author" || !["open", "considered"].includes(item.state) ||
        !courseObservationTargets(item).some(target => target.state === "pending" &&
          target.kind === reference.targetKind && target.id === reference.targetId)) {
      fail("course_observation_version_conflict", "A observação não está mais pendente neste objeto; releia a fila.", null, 409);
    }
    return item;
  };
  const original = await read();
  if (original.annotationVersion !== reference.annotationVersion) fail("course_observation_version_conflict", "A observação mudou; inspecione a nova versão antes de editá-la.", null, 409);
  const category = args.categoria === undefined ? original.category ?? null : args.categoria;
  const command = normalizeCourseAnchoredAnnotationCommand({ type: "revise_anchored_annotation",
    annotationId: reference.annotationId, expectedAnnotationVersion: reference.annotationVersion,
    rawText, category, briefSummary: original.briefSummary ?? null });
  if (original.rawText !== rawText || (original.category ?? null) !== category) await executeTrustedCourseWrite({
    operation: "edit_authoring_observation", maxCasRetries: 0, load: () => read(),
    build: () => ({ courseId: resolved.course.id, expectedCourseRevision: null, command }),
    commit: request => adapter.executeCourseAnchoredAnnotationCommand({ principal, ...request, deadlineAt }),
    reconcile: async () => {
      const current = await read();
      return current.annotationVersion === reference.annotationVersion + 1 && current.rawText === rawText &&
        (current.category ?? null) === category ? { status: "confirmed", result: current } : { status: "pending" };
    }
  });
  const current = await read();
  return result("Atualizei a entrada e confirmei que ela continua pendente.", {
    deepLink: createHumanNavigation(adapter, { courseId: resolved.course.id, relation: "observations",
      target: { kind: "anchored_annotation", id: reference.annotationId } }), context: {
    observations: projectObservations([current])
  } });
};

function sourceDocument(publicValue, previous = null, origin = "external") {
  const value = plainObject(publicValue, "metadados");
  exactFields(value, new Set(Object.keys(SOURCE_METADATA_SCHEMA.properties)));
  const availability = Object.freeze({
    aberta: "open_access",
    restrita: "restricted",
    privada: "private",
    desconhecida: "unknown"
  });
  const verification = Object.freeze({
    nao_verificada: "unverified",
    confirmada_explicitamente_pela_autoria: "author_verified"
  });
  const names = (items) => {
    if (!Array.isArray(items)) fail("invalid_human_task_argument", "Informe os nomes em uma lista.");
    return items.map((item) => {
      plainObject(item, "nome");
      exactFields(item, new Set(["literal", "sobrenome", "nomes"]));
      if (Object.hasOwn(item, "literal")) {
        if (Object.hasOwn(item, "sobrenome") || Object.hasOwn(item, "nomes")) {
          fail("invalid_human_task_argument", "Use nome literal ou componentes fornecidos, sem combiná-los.");
        }
        return { literal: item.literal };
      }
      return { family: item.sobrenome, given: item.nomes ?? null };
    });
  };
  const bibliographic = { ...createEmptyCourseSourceBibliographicMetadata(), ...previous?.bibliographic };
  if (value.bibliografia !== undefined) {
    const fields = plainObject(value.bibliografia, "bibliografia");
    exactFields(fields, new Set(Object.keys(SOURCE_BIBLIOGRAPHIC_SCHEMA.properties)));
    for (const [human, canonical] of Object.entries(HUMAN_BIBLIOGRAPHIC_FIELDS)) {
      if (Object.hasOwn(fields, human)) bibliographic[canonical] = fields[human];
    }
    if (Object.hasOwn(fields, "editores")) bibliographic.editors = names(fields.editores);
  }
  const mapped = (mapping, field, fallback) => {
    if (value[field] === undefined) return fallback;
    if (!Object.hasOwn(mapping, value[field])) fail("invalid_human_task_argument", `metadados.${field} é inválido.`);
    return mapping[value[field]];
  };
  return {
    kind: value.tipo ?? previous?.kind ?? "document",
    defaultRoles: value.papeisSugeridos === undefined ? previous?.defaultRoles ?? []
      : resolveHumanSourceRoles(value.papeisSugeridos, { allowEmpty: true }),
    title: value.titulo === undefined ? previous?.title ?? null : value.titulo,
    authors: value.autores === undefined ? previous?.authors ?? [] : names(value.autores),
    bibliographic,
    citationMode: mapped({ manual: "manual", gerada: "generated" }, "modoCitacao", previous?.citationMode ?? "manual"),
    publicationDate: value.dataDePublicacao === undefined
      ? previous?.publicationDate ?? null
      : value.dataDePublicacao,
    identifier: value.identificador === undefined ? previous?.identifier ?? null : value.identificador,
    language: value.idioma === undefined ? previous?.language ?? null : value.idioma,
    citationText: value.citacao === undefined ? previous?.citationText ?? null : value.citacao,
    url: value.url === undefined ? previous?.url ?? null : value.url,
    editionOrVersion: value.edicaoOuVersao === undefined
      ? previous?.editionOrVersion ?? null
      : value.edicaoOuVersao,
    origin: previous?.origin ?? origin,
    availability: mapped(availability, "disponibilidade", previous?.availability ?? "unknown"),
    verificationStatus: mapped(verification, "verificacao", previous?.verificationStatus ?? "unverified"),
    studyVisibility: mapped(SOURCE_STUDY_VISIBILITY_BY_HUMAN_NAME, "visibilidadeNoEstudo",
      previous?.studyVisibility ?? "hidden")
  };
}

// Os limites coincidem com o normalizador do comando de Âncora: uma âncora fora
// de faixa é recusada na validação prévia, sem chegar a gravar a Fonte.
function sourceSelectorInteger(value, field, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    fail("invalid_human_task_argument", `${field} é inválido.`, { field });
  }
  return value;
}

function sourceSelector(publicValue) {
  const value = plainObject(publicValue, "seletor");
  exactFields(value, new Set([
    "tipo", "paginaInicial", "paginaFinal", "inicioEmMilissegundos",
    "fimEmMilissegundos", "fragmento", "trechoExato", "prefixo", "sufixo"
  ]));
  const type = text(value.tipo, "seletor.tipo", 40);
  if (type === "paginas") {
    const startPage = sourceSelectorInteger(value.paginaInicial, "seletor.paginaInicial", 1, 1000000);
    return {
      kind: "page_range",
      startPage,
      endPage: sourceSelectorInteger(value.paginaFinal, "seletor.paginaFinal", startPage, 1000000)
    };
  }
  if (type === "tempo") {
    const startMilliseconds = sourceSelectorInteger(
      value.inicioEmMilissegundos, "seletor.inicioEmMilissegundos", 0, 2147483647
    );
    return {
      kind: "time_range",
      startMilliseconds,
      endMilliseconds: sourceSelectorInteger(value.fimEmMilissegundos, "seletor.fimEmMilissegundos",
        startMilliseconds + 1, 2147483647)
    };
  }
  if (type === "fragmento") {
    return { kind: "uri_fragment", fragment: text(value.fragmento, "fragmento", 2048) };
  }
  if (type !== "trecho") {
    fail("invalid_human_task_argument", "O tipo de âncora é inválido.");
  }
  return {
    kind: "text_quote",
    exact: text(value.trechoExato, "trechoExato", 4000),
    prefix: value.prefixo ?? null,
    suffix: value.sufixo ?? null
  };
}

// H1: confere o pedido humano de manter_fonte antes de qualquer mutação. Fecha o
// formato inválido (o histórico relatou uma Fonte criada antes de a Âncora
// inválida ser recusada), mas os passos seguem sendo comandos separados: a
// validade semântica que depende do estado (referência de âncora, trecho literal,
// alvo inexistente, evidência) ainda é apurada na escrita. Numa fonte nova, uma
// falha posterior deixa a Fonte criada; o cliente relê o estado antes de repetir e
// a tentativa incerta é reconciliada pela mesma identidade, sem duplicar.
function validateHumanSourceRequest({ metadata, anchors, bindings, hasAnchors, hasBindings, creatingSource }) {
  if (metadata !== undefined) sourceDocument(metadata, null);
  if (!Array.isArray(anchors) || anchors.length > 8 || hasAnchors && anchors.length === 0) {
    fail("invalid_human_task_argument", "Informe de uma a oito âncoras.");
  }
  anchors.forEach((raw, index) => {
    const anchor = plainObject(raw, `ancoras[${index}]`);
    exactFields(anchor, new Set(["ancora", "seletor", "localizadorHumano", "trechoDeVerificacao", "hashDoPdf"]));
    sourceSelector(anchor.seletor);
    if (anchor.ancora === undefined) return;
    // Uma fonte nova ainda não tem âncoras: a referência nunca resolveria e só
    // falharia depois da criação. Recusar aqui evita a gravação parcial.
    if (creatingSource) {
      fail("invalid_human_task_argument",
        "Uma fonte nova ainda não tem âncoras; descreva cada âncora pelo seletor.", { field: `ancoras[${index}].ancora` });
    }
    humanReference(anchor.ancora, `ancoras[${index}].ancora`);
  });
  if (!Array.isArray(bindings) || bindings.length > 64 || hasBindings && bindings.length === 0) {
    fail("invalid_human_task_argument", "Informe de um a 64 vínculos por chamada.");
  }
  bindings.forEach((raw, index) => {
    const binding = plainObject(raw, `vinculos[${index}]`);
    exactFields(binding, new Set(["unidade", "explicacao", "vinculo", "relacao", "papeis", "ancoras", "ocorrencias"]));
    if ((binding.unidade === undefined) === (binding.explicacao === undefined)) {
      fail("invalid_human_task_argument", "Cada vínculo deve escolher uma unidade ou a explicação de uma microssequência.");
    }
    if (binding.explicacao !== undefined && Array.isArray(binding.ocorrencias) &&
        binding.ocorrencias.some((item) => item?.lugar !== "conteudo")) {
      fail("invalid_human_source_occurrence", "As ocorrências da explicação usam somente o conteúdo.");
    }
    if (binding.ancoras !== undefined && (!Array.isArray(binding.ancoras) || binding.ancoras.length > 8)) {
      fail("invalid_human_task_argument", "Informe até oito âncoras do vínculo.");
    }
    if (binding.vinculo !== undefined && (!Number.isSafeInteger(binding.vinculo) || binding.vinculo < 1)) {
      fail("invalid_human_reference", "Informe a posição do vínculo a partir de 1.");
    }
    text(binding.relacao, "vinculos.relacao", 80);
    resolveHumanSourceRoles(binding.papeis);
  });
}

// Devolve a Âncora no mesmo vocabulário aceito pela escrita, para que a leitura
// possa ser reutilizada em manter_fonte. Espécies sem forma humana equivalente
// permanecem sem projeção em vez de expor o vocabulário interno.
function humanSourceSelector(selector) {
  if (selector === null || typeof selector !== "object" || Array.isArray(selector)) return null;
  if (selector.kind === "page_range") {
    return { tipo: "paginas", paginaInicial: selector.startPage ?? null,
      paginaFinal: selector.endPage ?? null };
  }
  if (selector.kind === "time_range") {
    return { tipo: "tempo", inicioEmMilissegundos: selector.startMilliseconds ?? null,
      fimEmMilissegundos: selector.endMilliseconds ?? null };
  }
  if (selector.kind === "uri_fragment") {
    return { tipo: "fragmento", fragmento: selector.fragment ?? null };
  }
  if (selector.kind === "text_quote") {
    return { tipo: "trecho", trechoExato: selector.exact ?? null, prefixo: selector.prefix ?? null,
      sufixo: selector.suffix ?? null };
  }
  return null;
}

async function detailedSource(adapter, principal, resolved, deadlineAt) {
  if (!resolved.source) return null;
  const read = await adapter.getCourseSources({
    principal,
    courseId: resolved.course.id,
    expectedRevision: resolved.course.revision,
    mode: "source",
    sourceId: resolved.source.sourceId,
    targetKind: null,
    targetId: null,
    cursor: null,
    limit: 1,
    deadlineAt
  });
  return read.items?.[0] ?? resolved.source;
}

async function executeSourceWrite({
  adapter,
  principal,
  course,
  source = null,
  internalSourceId = null,
  deadlineAt,
  build
}) {
  return await executeTrustedCourseWrite({
    load: async () => {
      const resolved = await resolveHumanCourseContext({
        adapter,
        principal,
        course,
        source: internalSourceId === null ? source : null,
        internalSourceId,
        deadlineAt
      });
      return { ...resolved, sourceDetail: await detailedSource(
        adapter, principal, resolved, deadlineAt
      ) };
    },
    build: async (state, identities) => ({
      courseId: state.course.id,
      expectedCourseRevision: state.course.revision,
      command: normalizeCourseSourceCommand(await build(state, identities))
    }),
    commit: async ({ requestId, courseId, ...value }) => await adapter.executeCourseSourceCommand({
      principal, courseId, ...value, requestId, deadlineAt
    })
  });
}

function matchAnchor(anchors, reference) {
  if (Number.isSafeInteger(reference)) return anchors[reference - 1] ?? null;
  const wanted = String(reference || "").trim().toLocaleLowerCase("pt-BR");
  const matches = anchors.filter((anchor) => [
    anchor.humanLocator, anchor.verificationExcerpt
  ].some((value) => String(value || "").toLocaleLowerCase("pt-BR") === wanted));
  if (matches.length > 1) {
    throw new AuthoringApiError(409, "ambiguous_human_reference", "A âncora é ambígua.");
  }
  return matches[0] ?? null;
}

// H1: monta o pacote transacional de manter_fonte. Toda a resolução semântica
// (referência de âncora, alvo, ocorrências e evidência) acontece antes do commit,
// de modo que uma falha não deixe metadados, âncoras, vínculos ou estilo parciais.
const SOURCE_DOCUMENT_FIELDS = Object.freeze(["kind", "defaultRoles", "title", "authors", "publicationDate",
  "identifier", "language", "citationMode", "bibliographic", "citationText", "url", "editionOrVersion",
  "origin", "availability", "verificationStatus", "studyVisibility"]);

function sourceDocumentKey(value) {
  // Comparação canônica: a ordem das chaves de objetos aninhados (JSONB) não muda o
  // significado, mas a ordem de arrays permanece significativa.
  return canonicalAuthoringValue(SOURCE_DOCUMENT_FIELDS.map((field) => value?.[field] ?? null));
}

function humanAnchorKey(value) {
  // O seletor é objeto aninhado; a leitura preserva a ordem do JSONB e a comparação
  // precisa ser invariante a ela sem reordenar arrays.
  return canonicalAuthoringValue([value?.selector ?? null, value?.contentHash ?? null,
    value?.humanLocator ?? null, value?.verificationExcerpt ?? null]);
}

function humanLinkKey(value) {
  return JSON.stringify([value?.sourceId ?? null, value?.relation ?? null,
    [...(value?.roles ?? [])].sort(),
    (value?.anchors ?? []).map((anchor) => anchor?.anchorId ?? null).sort(),
    (value?.occurrences ?? []).map((occurrence) => [occurrence?.slot ?? null, occurrence?.resourceId ?? null,
      occurrence?.path ?? null, occurrence?.quote ?? null, occurrence?.prefix ?? null, occurrence?.suffix ?? null])
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))]);
}

// Reúne o catálogo inteiro para reconciliar identidades equivalentes antes de
// criar. O catálogo é paginado; o mesmo ponto de continuação nunca se repete.
async function readHumanSourceCatalog({ adapter, principal, course, deadlineAt }) {
  const items = [];
  const seen = new Set();
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const key = cursor ?? "null";
    if (seen.has(key)) fail("course_service_unavailable", "A paginação de Fontes repetiu o mesmo ponto.", null, 503);
    seen.add(key);
    const read = await adapter.getCourseSources({ principal, courseId: course.id,
      expectedRevision: course.revision, mode: "catalog", sourceId: null, targetKind: null,
      targetId: null, cursor, limit: 24, deadlineAt });
    if (!Array.isArray(read?.items)) fail("course_service_unavailable", "O catálogo de Fontes é inválido.", null, 503);
    items.push(...read.items);
    if (read.nextCursor == null) return items;
    cursor = read.nextCursor;
  }
  // Atingir o limite com continuação pendente é catálogo PARCIAL: recusa
  // recuperável sem devolver um recorte incompleto como se fosse completo.
  fail("course_service_unavailable", "O catálogo de Fontes excedeu o limite seguro de leitura.", null, 503);
}

function singleEquivalent(items, matches, message) {
  const found = items.filter(matches);
  if (found.length > 1) throw new AuthoringApiError(409, "ambiguous_human_reference", message);
  return found[0] ?? null;
}

// H1: monta o pacote transacional de manter_fonte. Toda a resolução semântica
// (referência de âncora, alvo, ocorrências e evidência) acontece antes do commit.
// A identidade de uma nova Fonte é reconciliada com a ficha normalizada
// equivalente antes de qualquer escrita: repetir a mesma manutenção externa reusa
// Fonte/âncora/vínculo existentes em vez de duplicar, e mais de uma equivalente
// recusa (409) sem gravar. Homônimos com URL/DOI distintos permanecem possíveis.
async function buildHumanSourceBundle({ adapter, principal, args, course, metadata, anchors, bindings,
  sourceReference, state, newId, deadlineAt }) {
  const resolvedCourse = state.resolved.course;
  const commands = [];
  if (args.estilo !== undefined) commands.push({ type: "set_bibliography_style", style: args.estilo });
  const creating = metadata !== undefined && sourceReference === undefined;
  let existingDetail = state.sourceDetail;
  let sourceId = state.resolved.source?.sourceId ?? null;
  let expectedSourceRevision = Number(existingDetail?.revision ?? state.resolved.source?.revision ?? 0);
  if (creating) {
    const requested = sourceDocument(metadata, null);
    const catalog = await readHumanSourceCatalog({ adapter, principal, course: resolvedCourse, deadlineAt });
    const equivalent = singleEquivalent(catalog.filter((source) => source.status === "active"),
      (source) => sourceDocumentKey(source) === sourceDocumentKey(requested),
      "Mais de uma Fonte equivalente já existe; escolha a Fonte existente antes de repetir.");
    if (equivalent) {
      sourceId = equivalent.sourceId;
      expectedSourceRevision = Number(equivalent.revision ?? 1);
      existingDetail = await detailedSource(adapter, principal,
        { course: resolvedCourse, source: equivalent }, deadlineAt) ?? equivalent;
    }
  }
  sourceId = sourceId ?? await newId("source");
  if (metadata !== undefined) {
    commands.push({ type: "save_source", sourceId, expectedSourceRevision,
      source: sourceDocument(metadata, existingDetail) });
  }
  const workingAnchors = (existingDetail?.anchors ?? []).map((anchor) => ({ ...anchor }));
  for (let index = 0; index < anchors.length; index += 1) {
    const anchor = plainObject(anchors[index], `ancoras[${index}]`);
    const selector = sourceSelector(anchor.seletor);
    const contentHash = anchor.hashDoPdf === undefined ? null : anchor.hashDoPdf;
    const humanLocator = anchor.localizadorHumano ?? null;
    const verificationExcerpt = anchor.trechoDeVerificacao ?? null;
    let existing;
    if (anchor.ancora !== undefined) {
      existing = matchAnchor(existingDetail?.anchors ?? [], humanReference(anchor.ancora, `ancoras[${index}].ancora`));
      if (!existing) throw new AuthoringApiError(404, "human_reference_not_found", "A âncora não foi localizada.");
    } else {
      existing = singleEquivalent((existingDetail?.anchors ?? []).filter((value) => value.status !== "retired"),
        (value) => humanAnchorKey(value) === humanAnchorKey({ selector, contentHash, humanLocator, verificationExcerpt }),
        "Mais de uma âncora equivalente já existe nesta Fonte; releia antes de repetir.");
    }
    const anchorId = existing?.anchorId ?? await newId(`anchor:${index}`);
    const resolvedHash = anchor.hashDoPdf === undefined ? existing?.contentHash ?? null : contentHash;
    commands.push({ type: "save_anchor", anchorId, sourceId, sourceRevision: null,
      expectedAnchorRevision: Number(existing?.revision ?? 0), selector, contentHash: resolvedHash,
      humanLocator, verificationExcerpt });
    const projected = { anchorId, revision: Number(existing?.revision ?? 0) + 1, sourceId,
      status: "active", selector, contentHash: resolvedHash, humanLocator, verificationExcerpt };
    const at = workingAnchors.findIndex((value) => value.anchorId === anchorId);
    if (at >= 0) workingAnchors[at] = projected; else workingAnchors.push(projected);
  }
  // Vínculos de um mesmo alvo são acumulados e emitidos num único
  // set_target_sources: a última iteração não pode sobrescrever o vínculo da
  // primeira nem reaproveitar o snapshot original lido em cada passo.
  const stagedTargets = new Map();
  for (let index = 0; index < bindings.length; index += 1) {
    const binding = plainObject(bindings[index], `vinculos[${index}]`);
    const isExplanation = binding.explicacao !== undefined;
    const targetReference = humanReference(isExplanation ? binding.explicacao : binding.unidade, `vinculos[${index}].alvo`);
    const targetResolved = await resolveHumanCourseContext({ adapter, principal, course,
      microsequence: isExplanation ? targetReference : null,
      studyUnits: isExplanation ? [] : [targetReference], deadlineAt });
    const target = await resolveHumanSourceContentTarget({ adapter, principal, resolved: targetResolved,
      deadlineAt, requireExplanation: isExplanation });
    const targetKey = `${target.kind}\0${target.id}`;
    let staged = stagedTargets.get(targetKey);
    if (!staged) {
      const targetRead = await adapter.getCourseSources({ principal, courseId: resolvedCourse.id,
        expectedRevision: resolvedCourse.revision, mode: "target", sourceId: null, targetKind: target.kind,
        targetId: target.id, cursor: null, limit: 1, deadlineAt });
      const currentAttribution = Array.isArray(targetRead?.items) && targetRead.items.length === 1
        ? targetRead.items[0] : null;
      const currentLinks = currentAttribution?.sourceLinks ?? [];
      staged = { target, expectedTargetVersion: target.version, currentLinks, links: [...currentLinks] };
      stagedTargets.set(targetKey, staged);
    }
    const selectedAnchors = (binding.ancoras ?? []).map((reference) => {
      const matched = matchAnchor(workingAnchors, reference);
      if (!matched) throw new AuthoringApiError(404, "human_reference_not_found", "A âncora não foi localizada.");
      return { anchorId: matched.anchorId };
    });
    const occurrences = binding.ocorrencias === undefined ? null :
      await resolveHumanSourceOccurrences({ requested: binding.ocorrencias, content: target.content,
        options: { targetKind: target.kind }, newId, identityPrefix: `source-link:${index}` });
    const candidate = {
      linkId: await newId(`source-link:${index}`),
      sourceId,
      relation: text(binding.relacao, "vinculos.relacao", 80),
      roles: resolveHumanSourceRoles(binding.papeis),
      anchors: binding.ancoras === undefined ? [] : selectedAnchors,
      occurrences: occurrences ?? []
    };
    let existing;
    let reconcile = false;
    if (binding.vinculo !== undefined) {
      existing = staged.currentLinks[binding.vinculo - 1];
      if (!existing || existing.sourceId !== sourceId) {
        throw new AuthoringApiError(404, "human_reference_not_found", "O vínculo desta fonte não foi localizado.");
      }
    } else {
      existing = singleEquivalent(staged.links.filter((link) => link.sourceId === sourceId),
        (link) => humanLinkKey(link) === humanLinkKey(candidate),
        "Mais de um vínculo equivalente já existe neste alvo; releia antes de repetir.");
      reconcile = existing !== null;
    }
    const requestedLink = reconcile
      ? { ...existing }
      : { linkId: existing?.linkId ?? candidate.linkId, sourceId, relation: candidate.relation,
          roles: candidate.roles,
          anchors: binding.ancoras === undefined ? existing?.anchors ?? [] : candidate.anchors,
          occurrences: binding.ocorrencias === undefined ? existing?.occurrences ?? [] : candidate.occurrences };
    requireCourseSourceEvidence(requestedLink, { status: existingDetail?.status ?? "active",
      anchors: workingAnchors, attachments: existingDetail?.attachments ?? [] });
    // Reconciliar substitui o vínculo existente; criar acrescenta. Nunca
    // duplicar o mesmo linkId.
    staged.links = existing
      ? staged.links.map((link) => link.linkId === existing.linkId ? requestedLink : link)
      : [...staged.links, requestedLink];
  }
  for (const staged of stagedTargets.values()) {
    commands.push({ type: "set_target_sources", targetKind: staged.target.kind, targetId: staged.target.id,
      expectedTargetVersion: staged.expectedTargetVersion, sourceLinks: staged.links });
  }
  return { type: "apply_source_bundle", commands };
}

HUMAN_TASK_HANDLERS.manter_fonte = async ({ adapter, principal, args, deadlineAt }) => {
  const course = humanCourseTitle(args);
  const sourceReference = optionalReference(args.fonte, "fonte");
  const withdrawal = args.retirar === undefined ? null : text(args.retirar, "retirar", 16);
  if (withdrawal !== null && !new Set(["pdfs", "fonte"]).has(withdrawal)) {
    fail("invalid_human_task_argument", "retirar precisa ser pdfs ou fonte.", { field: "retirar" });
  }
  if (withdrawal !== null) {
    if (sourceReference === undefined) {
      fail("missing_human_task_argument", "Informe fonte para realizar a retirada.", { field: "fonte" });
    }
    if (args.metadados !== undefined || args.ancoras !== undefined || args.vinculos !== undefined || args.estilo !== undefined) {
      fail(
        "invalid_human_task_arguments",
        "A retirada não pode ser combinada com outras mudanças da fonte.",
        { field: "retirar" }
      );
    }
    const initial = await resolveHumanCourseContext({
      adapter, principal, course, source: sourceReference, deadlineAt
    });
    const initialDetail = await detailedSource(adapter, principal, initial, deadlineAt);
    const attachments = Array.isArray(initialDetail?.attachments)
      ? initialDetail.attachments
      : [];
    for (const attachment of attachments) {
      await executeSourceWrite({
        adapter,
        principal,
        course,
        internalSourceId: initial.source.sourceId,
        deadlineAt,
        build: async (state) => ({
          type: "remove_pdf",
          sourceId: state.source.sourceId,
          expectedSourceRevision: Number(state.sourceDetail?.revision ?? state.source.revision),
          contentHash: attachment.contentHash
        })
      });
    }
    if (typeof adapter.resumeCourseSourcePdfDeletes !== "function") {
      throw new AuthoringApiError(
        503,
        "course_storage_unavailable",
        "O Storage não permitiu concluir a retirada dos PDFs."
      );
    }
    const resumed = await adapter.resumeCourseSourcePdfDeletes({
      principal,
      courseId: initial.course.id,
      sourceId: initial.source.sourceId,
      deadlineAt
    });
    if (withdrawal === "fonte") {
      await executeSourceWrite({
        adapter,
        principal,
        course,
        internalSourceId: initial.source.sourceId,
        deadlineAt,
        build: async (state) => ({
          type: "retire_source",
          sourceId: state.source.sourceId,
          expectedSourceRevision: Number(state.sourceDetail?.revision ?? state.source.revision)
        })
      });
    }
    const title = initial.source.title;
    const message = withdrawal === "fonte"
      ? `Retirei a fonte “${title}” e seus PDFs ativos.`
      : attachments.length || Number(resumed?.deleted ?? 0) > 0
        ? `Retirei os PDFs ativos da fonte “${title}”.`
        : `A fonte “${title}” não tinha PDFs ativos.`;
    return result(message, {
      deepLink: courseDeepLink(adapter, initial.course, "sources"),
      nextDecision: "Quer consultar as fontes restantes?",
      context: { source: { title, status: withdrawal === "fonte" ? "retired" : initial.source.status } }
    });
  }
  if (args.metadados === undefined && args.ancoras === undefined && args.vinculos === undefined && args.estilo === undefined) {
    fail("missing_human_task_argument", "Informe metadados, ancoras, vinculos, estilo ou retirar.");
  }
  const metadata = args.metadados === undefined ? undefined : safeClone(args.metadados, "metadados", 32 * 1024);
  const anchors = args.ancoras === undefined ? [] : safeClone(args.ancoras, "ancoras", 64 * 1024);
  const bindings = args.vinculos === undefined ? [] : safeClone(args.vinculos, "vinculos", 128 * 1024);
  // Valida o pedido antes de qualquer escrita: formato inválido de âncora, vínculo
  // ou metadado não chega a montar o pacote.
  validateHumanSourceRequest({ metadata, anchors, bindings,
    hasAnchors: args.ancoras !== undefined, hasBindings: args.vinculos !== undefined,
    creatingSource: metadata !== undefined && args.fonte === undefined });
  if (anchors.length && sourceReference === undefined && metadata === undefined) {
    fail("missing_human_task_argument", "Informe fonte para manter âncoras.");
  }
  if (bindings.length && sourceReference === undefined && metadata === undefined) {
    fail("missing_human_task_argument", "Informe fonte para vincular proveniência.");
  }
  // H1: estilo, metadados, âncoras e vínculos aplicados num único pacote
  // transacional. Toda a resolução semântica acontece antes do commit, então uma
  // falha não deixa gravação parcial; a resposta perdida repete a mesma tentativa.
  let savedSourceId = null;
  await executeTrustedCourseWrite({
    operation: "execute_course_source_bundle",
    load: async () => {
      const resolved = await resolveHumanCourseContext({ adapter, principal, course,
        source: sourceReference ?? null, deadlineAt });
      return { resolved, sourceDetail: await detailedSource(adapter, principal, resolved, deadlineAt) };
    },
    build: async (state, { newId }) => {
      const bundle = await buildHumanSourceBundle({
        adapter, principal, args, course, metadata, anchors, bindings, sourceReference, state, newId, deadlineAt
      });
      savedSourceId = bundle.commands.find((command) => command.type === "save_source")?.sourceId
        ?? state.resolved.source?.sourceId ?? null;
      return {
        courseId: state.resolved.course.id,
        expectedCourseRevision: state.resolved.course.revision,
        command: normalizeCourseSourceCommand(bundle)
      };
    },
    commit: async ({ requestId, courseId, ...value }) => await adapter.executeCourseSourceCommand({
      principal, courseId, ...value, requestId, deadlineAt
    })
  });
  const resolved = await resolveHumanCourseContext({
    adapter,
    principal,
    course,
    source: savedSourceId === null ? sourceReference ?? null : null,
    internalSourceId: savedSourceId,
    deadlineAt
  });
  const styleOnly = args.metadados === undefined && args.ancoras === undefined && args.vinculos === undefined;
  return result(styleOnly ? "Atualizei o estilo das referências do curso." : "Atualizei a fonte, suas âncoras e vínculos solicitados.", {
    deepLink: courseDeepLink(adapter, resolved.course, "sources"),
    nextDecision: "Quer revisar esta fonte no contexto de uma unidade?",
    context: styleOnly ? { bibliographyStyle: args.estilo } : { source: resolved.source ?? { title: sourceReference } }
  });
};

HUMAN_TASK_HANDLERS.incorporar_pdf_como_fonte = async ({
  adapter, principal, args, deadlineAt, projectionRecipient
}) => {
  const hasSourceReference = args.fonte !== undefined;
  const hasNewSourceTitle = args.titulo !== undefined;
  if (hasSourceReference === hasNewSourceTitle ||
      hasSourceReference && args.papeisSugeridos !== undefined) {
    fail(
      "invalid_human_task_arguments",
      "Informe exatamente um destino para o PDF: fonte existente ou título da nova fonte.",
      { fields: ["fonte", "titulo"] }
    );
  }
  const course = humanCourseTitle(args);
  const sourceReference = optionalReference(args.fonte, "fonte");
  const newSourceTitle = sourceReference === undefined
    ? args.titulo === null ? null : text(args.titulo, "titulo", 300)
    : undefined;
  text(args.intencao, "intencao", 1000);
  const pdf = plainObject(args.pdf, "pdf");
  exactFields(pdf, new Set(["file_id", "file_name", "mime_type", "download_url"]));
  const descriptor = {
    file_id: text(pdf.file_id, "pdf.file_id", 512),
    ...(pdf.file_name === undefined ? {} : { file_name: text(pdf.file_name, "pdf.file_name", 512) }),
    ...(pdf.mime_type === undefined ? {} : { mime_type: text(pdf.mime_type, "pdf.mime_type", 80) })
  };
  Object.defineProperty(descriptor, "download_url", {
    value: text(pdf.download_url, "pdf.download_url", 8192),
    enumerable: true,
    configurable: false,
    writable: false
  });
  let ingestedSourceId = null;
  const receipt = await executeTrustedCourseWrite({
    load: async () => await resolveHumanCourseContext({
      adapter, principal, course, source: sourceReference ?? null, deadlineAt
    }),
    build: async (state, { newId }) => {
      ingestedSourceId = sourceReference === undefined
        ? await newId("pdf-source")
        : state.source.sourceId;
      const sourceIntent = sourceReference === undefined
        ? {
            mode: "save",
            sourceId: ingestedSourceId,
            expectedSourceRevision: 0,
            source: sourceDocument({
              titulo: newSourceTitle,
              papeisSugeridos: args.papeisSugeridos,
              tipo: "document",
              disponibilidade: "desconhecida",
              verificacao: "nao_verificada",
              visibilidadeNoEstudo: "oculta"
            }, null, "author_provided")
          }
        : {
            mode: "existing",
            sourceId: state.source.sourceId,
            sourceRevision: Number(state.source.revision)
          };
      return {
        courseId: state.course.id,
        expectedCourseRevision: state.course.revision,
        sourceIntent: normalizeCourseSourcePdfSourceIntent(sourceIntent),
        pdf: descriptor
      };
    },
    commit: async (value) => {
      if (typeof adapter?.ingestCourseSourcePdf !== "function") {
        throw new AuthoringApiError(
          503,
          "course_source_pdf_ingestion_unavailable",
          "O AraLearn não conseguiu receber este documento agora."
        );
      }
      const ingestion = {
        principal,
        courseId: value.courseId,
        expectedCourseRevision: value.expectedCourseRevision,
        requestId: value.requestId,
        sourceIntent: value.sourceIntent,
        fileIdentity: {
          fileId: descriptor.file_id,
          fileName: descriptor.file_name ?? null,
          mediaType: descriptor.mime_type ?? null
        },
        deadlineAt
      };
      let saved = typeof adapter?.getCourseSourcePdfIngestionReceipt === "function"
        ? await adapter.getCourseSourcePdfIngestionReceipt(ingestion)
        : null;
      if (saved === null) {
        const bytes = await resolveOpenAiTemporaryPdf({
          descriptor,
          fetchImpl: adapter.fetchImpl ?? globalThis.fetch,
          deadlineAt
        });
        saved = await adapter.ingestCourseSourcePdf({
          ...ingestion,
          bytes,
          mediaType: "application/pdf"
        });
      }
      return saved;
    }
  });
  const resolved = await resolveHumanCourseContext({
    adapter,
    principal,
    course,
    internalSourceId: receipt?.source?.sourceId ?? ingestedSourceId,
    deadlineAt
  });
  return result("Mantive o PDF entre as fontes do curso.", {
    deepLink: courseDeepLink(adapter, resolved.course, "sources"),
    nextDecision: "Quer criar ou revisar âncoras verificáveis deste PDF?",
    context: {
      source: resolved.source,
      stored: receipt?.stored !== false,
      recipient: projectionRecipient === "connected_mcp_client" ? "connected_client" : "action"
    }
  });
};

HUMAN_TASK_HANDLERS.guardar_audio = async ({ adapter, principal, args, deadlineAt }) => {
  const course = humanCourseTitle(args);
  const descriptor = plainObject(args.audio, "audio");
  exactFields(descriptor, new Set(["file_id", "file_name", "mime_type", "download_url"]));
  let received = null;
  let resolvedCourse;
  const receipt = await executeTrustedCourseWrite({
    load: async () => {
      const state = await resolveHumanCourseContext({ adapter, principal, course, deadlineAt });
      resolvedCourse = state.course;
      return state;
    },
    build: async (state) => ({ courseId: state.course.id, expectedCourseRevision: state.course.revision }),
    commit: async (value) => {
      if (typeof adapter?.ingestCourseAudio !== "function") {
        throw new AuthoringApiError(503, "course_media_unavailable", "Não foi possível guardar o áudio agora.");
      }
      // Retry da escrita mantém os mesmos bytes mesmo que o acesso temporário expire.
      received ??= await resolveOpenAiTemporaryAudio({ descriptor, fetchImpl: adapter.fetchImpl, deadlineAt });
      const raw = await adapter.ingestCourseAudio({ ...value, ...received, principal, deadlineAt });
      let saved;
      try { saved = normalizeCourseMediaChange(raw); } catch {
        throw new AuthoringApiError(409, "course_media_write_uncertain", "Não foi possível confirmar o áudio guardado. Consulte a biblioteca antes de repetir.");
      }
      if (saved.operation !== "ingest_audio" || saved.courseId !== value.courseId ||
          saved.courseRevision !== value.expectedCourseRevision + Number(saved.changed) ||
          saved.requestId !== value.requestId || saved.media.byteSize !== received.bytes.length ||
          saved.media.mediaType !== received.mediaType ||
          saved.media.contentHash !== await sha256Hex(received.bytes)) {
        throw new AuthoringApiError(409, "course_media_write_uncertain", "Não foi possível confirmar o áudio guardado. Consulte a biblioteca antes de repetir.");
      }
      return saved;
    }
  });
  return result("Guardei o áudio na biblioteca do curso.", {
    deepLink: courseDeepLink(adapter, resolvedCourse, "content"),
    nextDecision: "Use o arquivo no pacote de áudio com uma alternativa textual apropriada.",
    context: { storedAudio: { ...receipt.media, fileName: receipt.fileName } }
  });
};

HUMAN_TASK_HANDLERS.consultar_audios = async ({ adapter, principal, args, deadlineAt }) => {
  const pageNumber = args.pagina ?? 1;
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 100) {
    fail("invalid_human_task_argument", "A página precisa estar entre 1 e 100.");
  }
  const { course } = await resolveHumanCourseContext({ adapter, principal, course: humanCourseTitle(args), deadlineAt });
  if (typeof adapter?.getCourseMedia !== "function") {
    throw new AuthoringApiError(503, "course_media_unavailable", "Não foi possível consultar a biblioteca de áudio.");
  }
  let cursor = null;
  let page;
  const seen = new Set();
  for (let index = 1; index <= pageNumber; index++) {
    const raw = await adapter.getCourseMedia({ principal, courseId: course.id,
      expectedRevision: course.revision, mode: "catalog", cursor, limit: 20, deadlineAt });
    try { page = normalizeCourseMediaRead(raw); } catch {
      throw new AuthoringApiError(503, "course_media_unavailable", "Não foi possível ler a biblioteca de áudio.");
    }
    if (page.courseId !== course.id || page.courseRevision !== course.revision || page.mode !== "catalog" ||
        page.nextCursor !== null && seen.has(page.nextCursor)) {
      throw new AuthoringApiError(409, "stale_course_state", "A biblioteca mudou. Consulte a página novamente.");
    }
    if (index < pageNumber && page.nextCursor === null) fail("human_reference_not_found", "Esta página não existe na biblioteca.", null, 404);
    cursor = page.nextCursor;
    seen.add(cursor);
  }
  return result(page.items.length ? "Consultei os arquivos de áudio do curso." : "Este curso ainda não tem arquivos de áudio.", {
    deepLink: courseDeepLink(adapter, course, "content"),
    nextDecision: page.nextCursor ? `Consulte a página ${pageNumber + 1} ou use um destes áudios.` : "Use um arquivo no pacote de áudio ou guarde uma nova gravação.",
    context: { pagina: pageNumber, temMais: page.nextCursor !== null,
      audios: page.items.map(item => ({ storedAudio: item })) }
  });
};
