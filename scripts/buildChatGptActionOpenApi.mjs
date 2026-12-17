import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import {
  COURSE_HUMAN_TASK_CATALOG_METADATA,
  COURSE_HUMAN_TASKS,
  HUMAN_TASK_RESULT_SCHEMA
} from "../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  COURSE_AUTHORING_SERVER_INSTRUCTIONS
} from "../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import {
  projectHumanAuthoringTasksForActions
} from "./projectHumanAuthoringActions.mjs";
import { COURSE_ACTION_TASK_GROUPS, courseActionOperationDefinitions, courseActionOperationName } from "../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageMetadata = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
const target = path.join(root, "docs", "downloads", "aralearn-chatgpt-action-openapi.yaml");
const baseUrl =
  "https://jrfkphuhcseqmratijjr.supabase.co/functions/v1/aralearn-authoring-action";
const actionTools = projectHumanAuthoringTasksForActions(COURSE_HUMAN_TASKS);
// O outputSchema anunciado é a união sucesso+erro (contrato MCP); o artefato
// OpenAPI separa as respostas, então a resposta de sucesso usa só o ramo sucesso.
const outputSchema = actionTools[0]?.outputSchema;
const resultSchema = structuredClone(HUMAN_TASK_RESULT_SCHEMA);
const blockerSchema = {
  type: "array",
  maxItems: 256,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["code", "message"],
    properties: {
      code: { type: "string" },
      message: { type: "string" },
        parameter: { type: "string" },
      unit: { type: "integer" },
      explanation: { type: "integer" },
      entry: { type: "integer" },
      microsequence: { type: "string" },
      idea: { type: "string" },
      requirement: { type: "string" },
      studyUnit: { type: "string" },
      component: { type: "string" },
      resourceId: { type: "string" },
      path: { type: "string" },
      passages: { type: "array", maxItems: 12, items: { type: "string", maxLength: 4000 } },
      candidates: { type: "array", maxItems: 8, items: { type: "string", maxLength: 4000 } }
    }
  }
};
const errorSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "nextDecision"],
  properties: {
    error: {
      type: "object",
      additionalProperties: false,
      required: ["code", "message", "retryable"],
      properties: {
        code: { type: "string", minLength: 1, maxLength: 120 },
        message: { type: "string", minLength: 1, maxLength: 1000 },
        retryable: { type: "boolean" },
        details: { type: "object", additionalProperties: false, properties: {
          preflight: { type: "object", additionalProperties: false, required: ["state", "referencia", "completion", "blockers"], properties: {
            state: { type: "string", enum: ["ready", "blocked"] },
            referencia: { type: ["string", "null"] }, completion: { type: "string", enum: ["complete", "partial"] },
            orientacao: { type: "string", minLength: 1, maxLength: 1000 },
            blockers: blockerSchema
          } },
          blockers: blockerSchema
        } },
        recovery: {
          type: "object", additionalProperties: false, required: ["requestId", "operation"],
          properties: {
            requestId: { type: "string", minLength: 8, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$" },
            operation: { type: "string", minLength: 1, maxLength: 96, pattern: "^[A-Za-z][A-Za-z0-9_.:-]{0,95}$" },
            courseId: { type: "string", format: "uuid" },
            retomada: { type: "string", minLength: 1, maxLength: 480000, pattern: "^[A-Za-z0-9_-]+$",
              description: "Referência estrutural original. Reutilize na mesma tarefa com o mesmo pedido para reconciliar a tentativa." }
          }
        }
      }
    },
    nextDecision: { type: ["string", "null"], maxLength: 1000 }
  }
};
// Local artifact budgets for the complete contextual catalog (#357), measured
// after shared-schema projection. No external ceiling for the whole artifact is
// established: the published 100,000-character limitation applies to each
// Actions request/response payload, and the OpenAPI specification only limits
// description lengths (300/700). So these two constants are this repository's
// own regression ceilings for the transported file, while the per-call body
// keeps its own guard (ACTION_PAYLOAD_MAX_CHARACTERS). Catalog 5.0.0 added
// aggregate preflight, exact-basis inspection and multialvo decisions and paged
// comparison. The candidate unit contract is now shared by
// preparar_materializacao and materializar_parte. Catalog 11.1.2 adds the
// read-only recovery object of materializar_parte together with its exclusive
// union against the production arguments. Catalog 11.2.0 makes
// `microssequencia` optional in `registrar_aplicacoes_instrucionais`, so a
// single request may declare existing units across microsequences of the same
// course. Catalog 11.3.0 declares in `registrar_inspecao` that a lost response
// is recovered with the same reference and report. Catalog 11.5.0 adds both closed
// design-recovery operations to `ajustar_configuracao` while preserving the former
// `materializar_parte` discovery form. The 11.5.0 measured baseline was
// 101751 minified / 209947 pretty-printed characters. Catalog 11.6.0 adds the
// completion of an existing part from saved content and its corresponding
// read-only preparation. Its measured baseline is 101679 minified / 209831
// pretty-printed characters. Catalog 11.9.0 adds the preparation reference and
// paged editorial reading for candidate materialization. Catalog 11.10.0 adds
// the persisted minimal continuation while retaining the complete form. The
// 11.12.0 learner pass reuses the report and splits reading from comparison.
// Short content-addressed component names keep the same regression ceilings.
// Measured baseline: 103360 minified / 211335 pretty-printed characters.
// Acceptance in the real editor remains a separate gate.
const CHATGPT_ACTION_EDITOR_CHARACTER_BUDGET = 214_600;
const CHATGPT_ACTION_ARTIFACT_CHARACTER_BUDGET = 104_000;
const STUDY_UNIT_CONTENT_REF = "#/components/schemas/HumanStudyUnitContent";

if (!outputSchema || actionTools.some(({ outputSchema: candidate }) => (
  JSON.stringify(candidate) !== JSON.stringify(outputSchema)
))) {
  throw new TypeError("As tarefas humanas precisam compartilhar o contrato curto de resultado.");
}
resultSchema.properties.context = {
  type: "object",
  description: "Memória para continuar as chamadas; não reproduzir no chat salvo pedido."
};

const studyUnitContentSchema = structuredClone(actionTools
  .find(({ name }) => name === "materializar_parte")
  ?.inputSchema?.properties?.unidades?.items?.properties?.conteudo);
if (!studyUnitContentSchema) {
  throw new TypeError("A materialização perdeu o contrato de conteúdo da unidade de estudo.");
}

const designParametersSchema = structuredClone(actionTools
  .find(({ name }) => name === "materializar_parte")
  .inputSchema.properties.unidades.items.properties.configuracao.properties.parametros);
const DESIGN_PARAMETERS_REF = "#/components/schemas/HumanDesignParameters";

const humanReferenceSchema = structuredClone(actionTools
  .find(({ name }) => name === "preparar_materializacao").inputSchema.properties.microssequencia);
delete humanReferenceSchema.description;
const sourceTaskSchema = actionTools.find(({ name }) => name === "manter_fonte").inputSchema;
const sourceMetadataSchema = sourceTaskSchema.properties.metadados;
const sourceLinksSchema = actionTools.find(({ name }) => name === "materializar_parte")
  .inputSchema.properties.unidades.items.properties.fontes;
const sharedInputSchemas = {
  HumanLearnerReading: actionTools.find(({ name }) => name === "registrar_inspecao").inputSchema.properties.leitura,
  HumanInspectionReport: actionTools.find(({ name }) => name === "registrar_inspecao").inputSchema.properties.parecer,
  HumanCurricularModules: actionTools.find(({ name }) => name === "salvar_mapa_curricular").inputSchema.properties.modulos,
  HumanCurricularLessons: actionTools.find(({ name }) => name === "salvar_mapa_curricular")
    .inputSchema.properties.modulos.items.properties.licoes,
  HumanCurricularMicrosequences: actionTools.find(({ name }) => name === "salvar_mapa_curricular")
    .inputSchema.properties.modulos.items.properties.licoes.items.properties.microssequencias,
  HumanExplanations: actionTools.find(({ name }) => name === "materializar_parte").inputSchema.properties.explicacoes,
  HumanPedagogicalApplication: actionTools.find(({ name }) => name === "materializar_parte")
    .inputSchema.properties.unidades.items.properties.aplicacaoPedagogica,
  HumanCourseSelection: actionTools.find(({ name }) => name === "comparar_cursos").inputSchema.properties.esquerda,
  References: actionTools.find(({ name }) => name === "consultar_observacoes").inputSchema.properties.unidades,
  Continuation: actionTools.find(({ name }) => name === "preparar_revisao").inputSchema.properties.continuacao,
  CourseTitle: sourceTaskSchema.properties.curso,
  HumanSourceLinks: sourceLinksSchema,
  HumanSourceOccurrences: sourceLinksSchema.items.properties.ocorrencias,
  HumanSourceNames: sourceMetadataSchema.properties.autores,
  HumanSourceRoles: sourceMetadataSchema.properties.papeisSugeridos,
  HumanBibliographicText: sourceMetadataSchema.properties.bibliografia.properties.doi,
  HumanResourceInstance: studyUnitContentSchema.properties.content.items,
  HumanParameterName: actionTools.find(({ name }) => name === "salvar_perfil")
    .inputSchema.properties.automaticos.items
};
for (const [name, value] of Object.entries(sharedInputSchemas)) {
  const schema = structuredClone(value);
  delete schema.description;
  sharedInputSchemas[name] = schema;
}
function schemaKey(value) {
  if (Array.isArray(value)) return `[${value.map(schemaKey).join(",")}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${schemaKey(value[key])}`).join(",")}}`;
}
function shareReferences(value) {
  if (Array.isArray(value)) return value.map(shareReferences);
  if (!value || typeof value !== "object") return value;
  const { description, ...shape } = value;
  if (shape.minItems === 1) {
    const { minItems, ...optionalRoles } = shape;
    if (schemaKey(optionalRoles) === schemaKey(sharedInputSchemas.HumanSourceRoles)) {
      return { $ref: "#/components/schemas/HumanSourceRoles", minItems,
        ...(description ? { description } : {}) };
    }
  }
  if (schemaKey(shape) === schemaKey(humanReferenceSchema)) {
    return { $ref: "#/components/schemas/Reference", ...(description ? { description } : {}) };
  }
  for (const [name, schema] of Object.entries(sharedInputSchemas)) {
    if (schemaKey(shape) === schemaKey(schema)) {
      return { $ref: `#/components/schemas/${name}`, ...(description ? { description } : {}) };
    }
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, shareReferences(entry)]));
}

function inputSchemaWithSharedContent(tool) {
  const schema = structuredClone(tool.inputSchema);
  if (tool.name === "manter_fonte") {
    for (const field of ["relacao", "papeis", "ancoras", "ocorrencias"]) {
      schema.properties.vinculos.items.properties[field] = {
        $ref: `#/components/schemas/HumanSourceLinks/items/properties/${field}`
      };
    }
  }
  // O preparo usa o mesmo lote candidato da escrita; compartilhar as mesmas
  // referências evita repetir no artefato um contrato de unidade já publicado.
  if (tool.name === "materializar_parte" || tool.name === "preparar_materializacao") {
    schema.properties.unidades.items.properties.conteudo = {
      $ref: STUDY_UNIT_CONTENT_REF
    };
  }
  if (tool.name === "aplicar_correcoes") {
    schema.properties.correcoes.items.properties.conteudo = {
      $ref: STUDY_UNIT_CONTENT_REF
    };
  }
  if (tool.name === "materializar_parte" || tool.name === "preparar_materializacao") {
    schema.properties.unidades.items.properties.configuracao.properties.parametros = {
      $ref: DESIGN_PARAMETERS_REF
    };
  }
  if (tool.name === "salvar_perfil") {
    schema.properties.parametros = { $ref: DESIGN_PARAMETERS_REF,
      description: schema.properties.parametros.description };
  }
  if (tool.name === "ajustar_configuracao") {
    schema.properties.parametros.properties = Object.fromEntries(
      Object.entries(schema.properties.parametros.properties).map(([field, definition]) => [
        field, { anyOf: [{ $ref: `${DESIGN_PARAMETERS_REF}/properties/${field}` }, { type: "null" }],
          description: definition.description }
      ])
    );
  }
  return shareReferences(schema);
}

const groupedInputSchemas = {};
const actionOperations = courseActionOperationDefinitions(actionTools.map(tool => {
  const schema = inputSchemaWithSharedContent(tool);
  if (courseActionOperationName(tool.name) === tool.name) return { ...tool, inputSchema: schema };
  const name = `ActionArguments_${tool.name}`;
  groupedInputSchemas[name] = schema;
  return { ...tool, inputSchema: schema };
}));
// Build the visible argument fields before sharing each exact task contract.
for (const operation of actionOperations) {
  if (!Object.hasOwn(COURSE_ACTION_TASK_GROUPS, operation.name)) continue;
  for (const variant of operation.inputSchema.oneOf) {
    const taskName = variant.properties.tarefa.enum[0];
    variant.properties.argumentos = { $ref: `#/components/schemas/ActionArguments_${taskName}` };
  }
}
// Observed in the actual editor; a successful import remains a hosted gate.
if (actionOperations.length > 30) throw new Error("O editor de Actions aceita no máximo 30 operações.");
const paths = Object.fromEntries(actionOperations.map((tool) => [
  `/${tool.name}`,
  {
    post: {
      operationId: tool.name,
      summary: tool.title,
      description: tool.description,
      "x-openai-isConsequential": tool.annotations?.readOnlyHint !== true,
      requestBody: {
        required: true,
        content: { "application/json": { schema: tool.inputSchema } }
      },
      responses: {
        "200": { $ref: "#/components/responses/Success" },
        default: { $ref: "#/components/responses/Error" }
      }
    }
  }
]));

const document = {
  openapi: "3.1.0",
  info: {
    title: "AraLearn — Autoria de Cursos",
    version: packageMetadata.version,
    "x-aralearn-task-catalog": COURSE_HUMAN_TASK_CATALOG_METADATA.id,
    "x-aralearn-task-catalog-version": COURSE_HUMAN_TASK_CATALOG_METADATA.version,
    "x-aralearn-task-catalog-fingerprint": COURSE_HUMAN_TASK_CATALOG_METADATA.hash,
    description: [
      "Opera cursos privados por tarefas humanas, sem exigir controles internos do banco.",
      COURSE_AUTHORING_SERVER_INSTRUCTIONS,
      "A triagem `resumo:true` só localiza estados; para novo parecer, releia integralmente o recorte com `auditoria:true`."
    ].join("\n\n")
  },
  servers: [{ url: baseUrl }],
  security: [{ AraLearnOAuth: ["openid", "email"] }],
  paths,
  components: {
    schemas: {
      HumanTaskResult: resultSchema,
      HumanTaskError: errorSchema,
      HumanStudyUnitContent: shareReferences(studyUnitContentSchema),
      HumanDesignParameters: designParametersSchema,
      Reference: humanReferenceSchema,
      ...groupedInputSchemas,
      ...Object.fromEntries(Object.entries(sharedInputSchemas).map(([name, schema]) => [name,
        Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, shareReferences(value)]))
      ]))
    },
    responses: {
      Success: {
        description: "Resultado humano, link pertinente e uma próxima decisão.",
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/HumanTaskResult" } }
        }
      },
      Error: {
        description: "Falha pública com retomada segura quando aplicável.",
        content: {
          "application/json": { schema: { $ref: "#/components/schemas/HumanTaskError" } }
        }
      }
    },
    securitySchemes: {
      AraLearnOAuth: {
        type: "oauth2",
        flows: {
          authorizationCode: {
            authorizationUrl: `${baseUrl}/oauth/authorize`,
            tokenUrl: `${baseUrl}/oauth/token`,
            scopes: {
              openid: "Identidade AraLearn.",
              email: "Conta AraLearn."
            }
          }
        }
      }
    }
  }
};

// Intern identical schema fragments added by the contextual tasks. Constraints
// and local descriptions survive; this changes transport repetition only.
const repeated = new Map();
function collectSchemas(value) {
  if (!value || typeof value !== "object") return;
  if (!Array.isArray(value) && (typeof value.type === "string" || Array.isArray(value.type) || value.anyOf || value.oneOf || value.$ref)) {
    const shape = { ...value }; delete shape.description;
    const key = schemaKey(shape);
    const found = repeated.get(key) ?? { count: 0, shape, descriptions: new Set(),
      name: `S${createHash("sha256").update(key).digest("hex").slice(0, 10)}` };
    found.count++; found.descriptions.add(value.description); repeated.set(key, found);
  }
  Object.values(value).forEach(collectSchemas);
}
collectSchemas(document.paths);
collectSchemas(document.components.schemas);
for (const [key, value] of repeated) {
  // A description is shared only when every occurrence has the same one,
  // including unannotated occurrences. Keep only fragments that save bytes.
  if (value.descriptions.size === 1 && typeof [...value.descriptions][0] === "string") {
    value.shape.description = [...value.descriptions][0];
  }
  // O orçamento é medido na projeção indentada que o editor recebe. Comparar
  // custos minificados subestimava a repetição e mantinha fragmentos grandes
  // inline; a troca continua sendo só de transporte, sem perder construto.
  const shapeLength = JSON.stringify(value.shape, null, 2).length;
  const referenceLength = JSON.stringify({ $ref: `#/components/schemas/${value.name}` }, null, 2).length;
  const definitionLength = shapeLength + JSON.stringify(value.name, null, 2).length + 1;
  if (value.count * (shapeLength - referenceLength) <= definitionLength) repeated.delete(key);
}
function internSchemas(value, root = false) {
  if (Array.isArray(value)) return value.map(item => internSchemas(item));
  if (!value || typeof value !== "object") return value;
  const { description, ...shape } = value;
  const entry = root ? null : repeated.get(schemaKey(shape));
  if (entry) return { $ref: `#/components/schemas/${entry.name}`,
    ...(description && description !== entry.shape.description ? { description } : {}) };
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, internSchemas(item)]));
}
for (const path of Object.values(document.paths)) {
  const input = path.post.requestBody.content["application/json"];
  input.schema = internSchemas(input.schema, true);
}
for (const [name, schema] of Object.entries(document.components.schemas)) document.components.schemas[name] = internSchemas(schema, true);
for (const entry of repeated.values()) document.components.schemas[entry.name] = internSchemas(entry.shape, true);
// A shared parent can make a child definition redundant; omit only generated
// definitions with no references after interning, never a capability or field.
let removed;
do {
  removed = false;
  const all = JSON.stringify(document);
  for (const entry of repeated.values()) if (Object.hasOwn(document.components.schemas, entry.name) &&
      !all.includes(`"$ref":"#/components/schemas/${entry.name}"`)) {
    delete document.components.schemas[entry.name]; removed = true;
  }
} while (removed);
// Sharing a parent can reduce a generated child's use to one. Inline those
// single-use fragments after factoring so the final document does not pay for
// both a reference and a definition that no longer remove any repetition.
function inlineReference(value, reference, definition) {
  if (Array.isArray(value)) return value.map(item => inlineReference(item, reference, definition));
  if (!value || typeof value !== "object") return value;
  if (value.$ref === reference) {
    const { $ref: ignored, ...siblings } = value;
    void ignored;
    return { ...structuredClone(definition), ...siblings };
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inlineReference(item, reference, definition)]));
}
do {
  removed = false;
  for (const entry of repeated.values()) {
    const definition = document.components.schemas[entry.name];
    if (!definition) continue;
    const reference = `#/components/schemas/${entry.name}`;
    const occurrences = JSON.stringify(document).split(`"$ref":"${reference}"`).length - 1;
    if (occurrences !== 1) continue;
    document.paths = inlineReference(document.paths, reference, definition);
    document.components.schemas = inlineReference(document.components.schemas, reference, definition);
    delete document.components.schemas[entry.name];
    removed = true;
  }
} while (removed);
const editorProjectionLength = JSON.stringify(document, null, 2).length;
if (process.argv.includes("--measure")) {
  console.log(JSON.stringify({ taskCount: actionTools.length, operationCount: actionOperations.length,
    minified: JSON.stringify(document).length, editor: editorProjectionLength,
    paths: Object.entries(document.paths).map(([name, value]) => ({ name, size: JSON.stringify(value, null, 2).length }))
      .sort((a, b) => b.size - a.size).slice(0, 10),
    schemas: Object.entries(document.components.schemas).map(([name, value]) => ({ name, size: JSON.stringify(value, null, 2).length }))
      .sort((a, b) => b.size - a.size).slice(0, 10) }, null, 2));
}
if (editorProjectionLength >= CHATGPT_ACTION_EDITOR_CHARACTER_BUDGET) {
  throw new Error(
    `O OpenAPI de Actions ocupa ${editorProjectionLength} caracteres no editor; ` +
    `o orçamento é menor que ${CHATGPT_ACTION_EDITOR_CHARACTER_BUDGET}.`
  );
}
const output = `${JSON.stringify(document)}\n`;
if (output.length >= CHATGPT_ACTION_ARTIFACT_CHARACTER_BUDGET) {
  throw new Error(`O catálogo minificado ocupa ${output.length} caracteres; orçamento local ${CHATGPT_ACTION_ARTIFACT_CHARACTER_BUDGET}.`);
}
if (process.argv.includes("--check")) {
  const current = await fs.readFile(target, "utf8").catch(() => "");
  if (current.replaceAll("\r\n", "\n") !== output) {
    throw new Error("O OpenAPI de Actions precisa ser regenerado.");
  }
} else {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, output, "utf8");
}
