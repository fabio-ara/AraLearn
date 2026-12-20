import {
  asAuthoringApiError,
  authoringErrorIsRetryable,
  AuthoringApiError
} from "./errors.js";
import { normalizeHumanNavigationEnvelope } from "./courseHumanNavigation.js";
import { createAuthoringActionOAuthHandler } from "./actionOAuthServer.js";
import {
  COURSE_HUMAN_TASK_CATALOG_HEADER,
  courseHumanTaskDefinition,
  courseHumanTaskIsAllowed,
  executeHumanCourseTask
} from "./courseHumanTasks.js";
import {
  corsHeaders,
  preflightHeaders,
  readAuthoringOAuthAuthorization,
  sha256Hex
} from "./security.js";
import { isTrustedOpenAiFileHost } from "./openAiTemporaryFile.js";
import { readActionPayload, serializeActionPayload } from "./courseActionPayload.js";
import { projectHumanWriteRecovery, projectHumanMaterializationPreflight } from "./toolErrorEnvelope.js";
import { decodeCourseActionTaskRequest, isCourseActionOperation } from "./courseActionBindings.js";

const JSON_HEADERS = Object.freeze({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-AraLearn-Authoring-Contract": COURSE_HUMAN_TASK_CATALOG_HEADER
});

export const ARALEARN_ACTION_CONTRACT_HEADER = COURSE_HUMAN_TASK_CATALOG_HEADER;

function jsonResponse(status, payload, headers = {}) {
  return new Response(serializeActionPayload(payload), {
    status,
    headers: { ...JSON_HEADERS, ...headers }
  });
}

function withAuthoringContractHeader(response) {
  const headers = new Headers(response.headers);
  headers.set("X-AraLearn-Authoring-Contract", COURSE_HUMAN_TASK_CATALOG_HEADER);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function routeFromPath(pathname) {
  const segments = String(pathname || "")
    .replace(/\/+$/u, "")
    .split("/")
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));
  const slugIndex = segments.lastIndexOf("aralearn-authoring-action");
  return slugIndex >= 0 ? segments.slice(slugIndex + 1) : segments;
}

function actionFileReference(value, fieldSchema) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AuthoringApiError(422, "invalid_openai_file", "O arquivo anexado não chegou em formato utilizável.");
  }
  const fileId = String(value.id || value.file_id || "").trim();
  const fileName = String(value.name || value.file_name || "").trim();
  const mediaType = String(value.mime_type || "").trim().toLowerCase();
  const downloadLink = String(value.download_link || value.download_url || "").trim();
  let downloadUrl;
  try {
    downloadUrl = new URL(downloadLink);
  } catch {
    downloadUrl = null;
  }
  const mimeSchema = fieldSchema.properties.mime_type;
  const mediaTypes = mimeSchema.enum ?? [mimeSchema.const];
  if (!fileId || mediaType && !mediaTypes.includes(mediaType) ||
      downloadUrl?.protocol !== "https:" ||
      !isTrustedOpenAiFileHost(downloadUrl.hostname) ||
      downloadUrl.username || downloadUrl.password || downloadUrl.hash ||
      downloadUrl.port && downloadUrl.port !== "443") {
    throw new AuthoringApiError(422, "invalid_openai_file", "A referência precisa apontar para o tipo de arquivo aceito pela tarefa.");
  }
  return {
    download_url: downloadUrl.href,
    file_id: fileId,
    ...(fileName ? { file_name: fileName } : {}),
    ...(mediaType ? { mime_type: mediaType } : {})
  };
}

function normalizeActionArguments(taskName, rawArguments) {
  const definition = courseHumanTaskDefinition(taskName);
  const fields = definition?._meta?.["openai/fileParams"];
  if (!fields) return rawArguments;
  if (fields.length !== 1) throw new TypeError("Transporte de arquivo inválido.");
  const [field] = fields;
  if (Object.hasOwn(rawArguments, field)) {
    throw new AuthoringApiError(
      422,
      "invalid_openai_file",
      "O campo do arquivo é preenchido pelo transporte do ChatGPT."
    );
  }
  const references = rawArguments.openaiFileIdRefs;
  if (!Array.isArray(references) || references.length !== 1) {
    throw new AuthoringApiError(422, "openai_file_count_invalid", "Escolha um único arquivo anexado.");
  }
  const normalized = {
    ...rawArguments,
    [field]: actionFileReference(references[0], definition.inputSchema.properties[field])
  };
  delete normalized.openaiFileIdRefs;
  return normalized;
}

function normalizedResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.result !== "string" || !value.result.trim() ||
      !(value.deepLink === null || typeof value.deepLink === "string") ||
      !(value.nextDecision === null || typeof value.nextDecision === "string") ||
      Object.keys(value).some((field) => !new Set([
        "result", "deepLink", "nextDecision", "context", "links"
      ]).has(field))) {
    throw new AuthoringApiError(502, "invalid_human_task_result", "A tarefa devolveu um resultado inválido.");
  }
  try { return { ...value, ...normalizeHumanNavigationEnvelope(value) }; }
  catch { throw new AuthoringApiError(502, "invalid_human_task_result", "A tarefa devolveu destinos incompatíveis com o conteúdo indicado."); }
}

function nextDecisionForError(error, retryable) {
  if (projectHumanMaterializationPreflight(error) ||
      error.code === "human_materialization_contextual_calibration_required") return "Resolva autonomamente tudo que já estiver determinado pelo curso e repita a verificação. Se restar uma escolha que altere o percurso de aprendizagem, consolide as pendências relacionadas, explique ao autor o que precisa ser decidido e por que isso importa, faça uma única pergunta e, após a resposta, retome a produção original.";
  if (error.code === "ambiguous_human_reference") {
    return "Informe um título completo e único ou qualifique o escopo pai aceito pela ferramenta; repetir a mesma posição não distingue objetos.";
  }
  if (error.code === "human_reference_not_found") {
    return "Confira o título ou a posição e tente novamente.";
  }
  if (error.code === "human_task_result_too_large") {
    return "Escolha um curso, uma parte, uma microssequência ou uma unidade de estudo mais específica.";
  }
  if (error.code === "action_payload_too_large") {
    return "Divida a tarefa em um conjunto menor de unidades de estudo ou correções, sem resumir nem descartar o texto.";
  }
  if (error.code === "action_response_too_large") {
    return "Consulte uma parte, microssequência ou unidade específica, ou a próxima página do recorte, preservando o texto literal.";
  }
  if (error.code === "course_source_pdf_write_uncertain") {
    return "Releia as fontes antes de decidir se ainda precisa incorporar o PDF.";
  }
  if (error.code === "course_media_write_uncertain") {
    return "Consulte os áudios do curso antes de decidir se ainda precisa guardar o arquivo.";
  }
  if (retryable) return "Refaça a mesma etapa em silêncio, sem mudar a intenção.";
  return null;
}

function publicError(error, { writeTaskStarted = false } = {}) {
  const recovery = projectHumanWriteRecovery(error);
  // A inspeção recupera repetindo a própria operação com a MESMA identidade: com
  // recibo, devolve o parecer salvo somente se a base e o parecer continuarem vigentes; sem recibo, lê e valida
  // a base antes de registrar. O campo retryable do canal permanece falso por
  // convenção das escritas incertas: ele classifica transitoriedade, não a
  // repetição guiada descrita em message/nextDecision.
  const inspectionUncertain = error.code === "course_write_uncertain" &&
    error.details?.operation === "course_ai_inspection";
  if (error.code === "course_write_confirmed_read_pending") {
    return {
      error: { code: error.code, message: error.message, retryable: false,
        ...(recovery ? { recovery } : {}) },
      nextDecision: "A escrita foi confirmada. Consulte a recuperação exata antes de decidir outra alteração; não reenvie o ajuste."
    };
  }
  if (["course_write_uncertain", "course_source_pdf_write_uncertain", "course_media_write_uncertain"].includes(error.code)) {
    const causeCode = error.details?.causeCode === "statement_timeout" ? "statement_timeout" : null;
    return {
      error: { code: error.code,
        message: inspectionUncertain
          ? "O resultado desta tentativa de inspeção ainda não foi confirmado. Preserve a mesma referência e o mesmo parecer ao repetir."
          : "O resultado desta tentativa ainda não foi confirmado. Preserve a mesma tentativa e releia o estado salvo.",
        retryable: false, ...(recovery ? { recovery } : {}),
        ...(causeCode ? { causeCode } : {}) },
      nextDecision: error.code === "course_write_uncertain"
        ? inspectionUncertain
          ? "Repita registrar_inspecao com a mesma referência e o mesmo parecer: com recibo, devolve o parecer salvo somente se a base e o parecer continuarem vigentes; sem recibo, a base é validada antes de registrar. Não use retomar_correcao; base alterada é conflito e recusa sem gravar."
          : "Retome a mesma tentativa após reler o conteúdo e suas pendências, sem reaplicar a alteração."
        : `${nextDecisionForError(error, false)}${recovery
          ? " Preserve a mesma tentativa durante a conferência, sem reaplicar a alteração." : ""}`
    };
  }
  if (writeTaskStarted && ["action_response_too_large", "human_task_result_too_large"].includes(error.code)) {
    return {
      error: {
        code: error.code,
        message: "A escrita pode ter sido concluída, mas a resposta excedeu o limite.",
        retryable: false
      },
      nextDecision: "Releia o curso antes de decidir se ainda falta alguma mudança."
    };
  }
  const retryable = authoringErrorIsRetryable(error);
  const preflight = projectHumanMaterializationPreflight(error);
  const derivableMaterialization = error.code === "human_materialization_contextual_calibration_required";
  return {
    error: {
      code: retryable
        ? "temporarily_unavailable"
        : String(error.code || "human_task_failed"),
      message: retryable
        ? "Não consegui concluir esta etapa."
        : preflight || derivableMaterialization
          ? "Ainda há uma dependência a resolver antes desta produção."
          : String(error.message || "A tarefa não pôde ser concluída.").slice(0, 1000),
      retryable,
      ...(preflight ? { details: { preflight } } : {})
    },
    nextDecision: nextDecisionForError(error, retryable)
  };
}

export function createAuthoringActionHandler({
  adapter,
  allowedOrigins = new Set(),
  actionBaseUrl,
  publicAppUrl
}) {
  if (!adapter) throw new TypeError("A Action exige um adaptador de Curso.");
  if (!(allowedOrigins instanceof Set) || allowedOrigins.size === 0 || allowedOrigins.has("*")) {
    throw new TypeError("A Action exige origens exatas.");
  }
  const handleOAuth = createAuthoringActionOAuthHandler({ adapter, actionBaseUrl, publicAppUrl });

  return async function handleAction(request) {
    let cors = { Vary: "Origin" };
    let writeTaskStarted = false;
    try {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            ...preflightHeaders(request, allowedOrigins),
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "X-AraLearn-Authoring-Contract": COURSE_HUMAN_TASK_CATALOG_HEADER
          }
        });
      }
      cors = corsHeaders(request, allowedOrigins);
      const route = routeFromPath(new URL(request.url).pathname);
      if (route[0] === "oauth") {
        return withAuthoringContractHeader(await handleOAuth(request, route, cors));
      }
      if (request.method !== "POST") {
        throw new AuthoringApiError(405, "method_not_allowed", "A Action aceita somente POST.");
      }
      const operationName = route.length === 1 ? route[0] : "";
      if (!isCourseActionOperation(operationName)) throw new AuthoringApiError(404, "unknown_human_task", "Operação de autoria inexistente.");
      const authentication = readAuthoringOAuthAuthorization(request);
      const deadlineAt = Date.now() + 40_000;
      const binding = decodeCourseActionTaskRequest(operationName, await readActionPayload(request));
      const taskName = binding.taskName;
      const task = courseHumanTaskDefinition(taskName);
      const rawArguments = normalizeActionArguments(taskName, binding.arguments);
      const principal = await adapter.resolveActionPrincipal(
        await sha256Hex(authentication.credential),
        { deadlineAt }
      );
      if (!courseHumanTaskIsAllowed(taskName, principal)) {
        throw new AuthoringApiError(403, "insufficient_scope", "A conta conectada não permite esta tarefa.");
      }
      writeTaskStarted = task.annotations?.readOnlyHint !== true;
      const result = normalizedResult(await executeHumanCourseTask({
        adapter,
        principal,
        name: taskName,
        rawArguments,
        deadlineAt,
        projectionRecipient: "connected_actions_gpt"
      }));
      return jsonResponse(200, result, cors);
    } catch (error) {
      const normalized = asAuthoringApiError(error);
      const headers = { ...cors };
      if (normalized.status === 401) headers["WWW-Authenticate"] = "Bearer";
      if (normalized.status === 429) headers["Retry-After"] = "60";
      if (normalized.status === 405) headers.Allow = "POST, OPTIONS";
      return jsonResponse(
        normalized.status,
        publicError(normalized, { writeTaskStarted }),
        headers
      );
    }
  };
}
