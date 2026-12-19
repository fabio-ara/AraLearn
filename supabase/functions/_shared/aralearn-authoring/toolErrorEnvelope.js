import { asAuthoringApiError } from "./errors.js";
import { COURSE_AUTHORING_CALIBRATION_RECOVERY } from "./courseKnowledge.js";
import { humanMaterializationRecovery } from "./courseHumanMaterialization.js";

const ERROR_ISSUE_LIMIT = 20;
const BLOCKER_PASSAGE_LIMIT = 12;
// Alinhado ao limite do trecho declarado: a resposta devolve seletores
// diretamente utilizáveis, sem truncamento silencioso de passagens pendentes.
const BLOCKER_PASSAGE_TEXT_LIMIT = 4000;
const BLOCKER_CANDIDATE_LIMIT = 8;
const UNKNOWN_FIELD_MESSAGE = /campo desconhecido|não pertence (?:ao comando|à ferramenta)/iu;
const DIAGNOSTIC_PATH = /^[A-Za-z][A-Za-z0-9_.[\]/*-]{0,159}$/u;
const DIAGNOSTIC_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SAFE_NUMERIC_DETAIL_KEYS = new Set([
  "expectedRevision", "actualRevision", "currentRevision"
]);

function projectedPassages(value) {
  if (!Array.isArray(value) || !value.length || value.length > BLOCKER_PASSAGE_LIMIT) return undefined;
  const passages = value.map(item => typeof item === "string" && item.length > 0 &&
    item.length <= BLOCKER_PASSAGE_TEXT_LIMIT ? item : null);
  return passages.some(item => item === null) ? undefined : passages;
}

function projectedCandidates(value) {
  if (!Array.isArray(value) || !value.length || value.length > BLOCKER_CANDIDATE_LIMIT) return undefined;
  const candidates = value.map(item => typeof item === "string" && item.length > 0 &&
    item.length <= BLOCKER_PASSAGE_TEXT_LIMIT ? item : null);
  return candidates.some(item => item === null) ? undefined : candidates;
}

// The pending passages and the ambiguity candidates are the actionable part of
// a declaration failure: forwarding them removes the manual reconstruction of
// locators and the character-by-character probing from the client.
function projectedBlockers(source) {
  if (!Array.isArray(source?.blockers)) return undefined;
  const blockers = source.blockers.map(item => {
    if (!item || typeof item.code !== "string" || !/^[a-z][a-z0-9_]{0,119}$/u.test(item.code) ||
        typeof item.message !== "string" || !item.message.trim()) return null;
    const blocker = { code: item.code, message: item.message.slice(0, 1000) };
    for (const key of ["unit", "explanation", "entry"]) if (Number.isSafeInteger(item[key]) && item[key] > 0) blocker[key] = item[key];
    for (const key of ["microsequence", "idea", "requirement", "studyUnit", "component", "resourceId", "path"]) {
      if (typeof item[key] === "string" && item[key].length <= 4000) blocker[key] = item[key];
    }
    // Campos curtos e tipados do contraste solicitado/vigente; nenhum payload interno.
    for (const key of ["field", "parameter", "requested", "current", "applied"]) {
      if (typeof item[key] === "string" && item[key].length <= 320) blocker[key] = item[key];
    }
    const passages = projectedPassages(item.passages);
    if (passages) blocker.passages = passages;
    const candidates = projectedCandidates(item.candidates);
    if (candidates) blocker.candidates = candidates;
    return blocker;
  });
  if (blockers.some(item => item === null)) return undefined;
  return blockers;
}

export function projectHumanMaterializationPreflight(error) {
  if (!["human_materialization_preflight_blocked", "human_materialization_preflight_stale"].includes(error?.code)) return undefined;
  const source = error.details?.preflight;
  if (!source || !["ready", "blocked"].includes(source.state) ||
      !["complete", "partial"].includes(source.completion) ||
      !(source.referencia === null || /^materialization-v1:[a-f0-9]{64}$/u.test(source.referencia))) return undefined;
  const blockers = projectedBlockers(source);
  if (!blockers) return undefined;
  const orientacao = humanMaterializationRecovery(source);
  // Preserve every actionable blocker, but never forward arbitrary adapter
  // details, snapshots, source credentials or raw payloads in an error.
  return { state: source.state, referencia: source.referencia, completion: source.completion,
    ...(orientacao ? { orientacao } : {}), blockers };
}

export function projectExplanationReconciliationBlockers(error) {
  if (error?.code !== "invalid_explanation_reconciliation") return undefined;
  return projectedBlockers(error.details);
}

// Ocorrência que não localiza (ausente ou ambígua) devolve os candidatos da folha
// para o autor decidir sobre o trecho sem adivinhar o alvo nem reenviar às cegas.
export function projectHumanSourceOccurrenceBlockers(error) {
  if (error?.code !== "invalid_human_source_occurrence") return undefined;
  return projectedBlockers(error.details);
}

export function projectHumanWriteRecovery(error) {
  if (!["course_write_uncertain", "course_source_pdf_write_uncertain", "course_media_write_uncertain",
    "course_write_confirmed_read_pending"].includes(error?.code)) {
    return undefined;
  }
  const details = error.details;
  if (!details || typeof details !== "object" || Array.isArray(details) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(details)) ||
      typeof details.requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(details.requestId) ||
      typeof details.operation !== "string" || !/^[A-Za-z][A-Za-z0-9_.:-]{0,95}$/u.test(details.operation) ||
      Object.hasOwn(details, "targetCourseId") &&
        (typeof details.targetCourseId !== "string" || !UUID.test(details.targetCourseId))) {
    return undefined;
  }
  const structuralResume = ["alterar_curso", "salvar_ramo_curricular", "mover_ramo_curricular",
    "duplicar_ramo_curricular", "remover_ramo_curricular", "reordenar_unidades"].includes(details.operation) &&
    typeof details.retomada === "string" && details.retomada.length <= 480000 && /^[A-Za-z0-9_-]+$/u.test(details.retomada);
  return { requestId: details.requestId, operation: details.operation,
    ...(Object.hasOwn(details, "targetCourseId") ? { courseId: details.targetCourseId.toLowerCase() } : {}),
    ...(structuralResume ? { retomada: details.retomada } : {}) };
}

function publicErrorMessage(error) {
  if (UNKNOWN_FIELD_MESSAGE.test(String(error.message || ""))) {
    return "O pedido contém uma informação não reconhecida.";
  }
  return String(error.message);
}

function projectedDiagnostic(value, key) {
  if (typeof value === "number" && SAFE_NUMERIC_DETAIL_KEYS.has(key) &&
      Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value !== "string") return undefined;
  if (key === "targetCourseId") return UUID.test(value) ? value.toLowerCase() : undefined;
  if (new Set(["field", "path", "rule"]).has(key)) {
    return DIAGNOSTIC_PATH.test(value) ? value : undefined;
  }
  if (new Set(["parameterId", "studyUnitId", "requestId", "operation"]).has(key)) {
    return DIAGNOSTIC_ID.test(value) ? value : undefined;
  }
  return undefined;
}

function projectDiagnosticObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const projected = {};
  for (const key of [
    "field", "path", "rule", "parameterId", "studyUnitId", "targetCourseId", "requestId", "operation",
    ...SAFE_NUMERIC_DETAIL_KEYS
  ]) {
    const normalized = projectedDiagnostic(value[key], key);
    if (normalized !== undefined) projected[key] = normalized;
  }
  return Object.keys(projected).length ? projected : undefined;
}

function errorIssues(error, details, message) {
  const source = Array.isArray(details?.errors) && details.errors.length
    ? details.errors
    : details?.path || details?.field
      ? [details]
      : [];
  const issues = source.slice(0, ERROR_ISSUE_LIMIT).map((issue) => {
    const path = String(issue?.path || issue?.field || "");
    return {
      path,
      message,
      ...(issue?.rule == null ? {} : { rule: String(issue.rule) })
    };
  });
  if (issues.length || !new Set([400, 422]).has(error.status)) return issues;
  return [{
    path: "",
    message,
    ...(details?.rule == null ? {} : { rule: String(details.rule) })
  }];
}

function compactErrorDetails(details, message) {
  if (UNKNOWN_FIELD_MESSAGE.test(message)) return undefined;
  const projected = projectDiagnosticObject(details) || {};
  if (Array.isArray(details?.errors)) {
    const errors = details.errors
      .slice(0, ERROR_ISSUE_LIMIT)
      .map(projectDiagnosticObject)
      .filter(Boolean);
    if (errors.length) projected.errors = errors;
    projected.errorCount = details.errors.length;
    projected.truncated = details.errors.length > ERROR_ISSUE_LIMIT;
  }
  return Object.keys(projected).length ? projected : undefined;
}

function errorRecovery(error, issues, requestId) {
  if (error.status === 401) {
    return {
      strategy: "reconnect",
      retryable: true,
      requestIdMode: "same",
      steps: ["Conecte novamente a conta AraLearn.", "Repita a chamada idêntica."]
    };
  }
  if (error.status === 403) {
    return {
      strategy: "stop",
      retryable: false,
      requestIdMode: "none",
      steps: ["Explique a capacidade ausente sem simular a operação."]
    };
  }
  if (error.code === "stale_course_state") {
    return {
      strategy: "reread_and_retry",
      retryable: true,
      requestIdMode: "new",
      steps: [
        "Releia o curso e seu estado atual.",
        "Refaça somente a alteração que ainda for pertinente."
      ]
    };
  }
  if (error.code === "course_write_uncertain" && error.details?.operation === "course_ai_inspection") {
    // A inspeção recupera pela própria operação e pela MESMA identidade, então a
    // repetição idêntica é a orientação. Com recibo, o handler devolve o parecer
    // salvo somente se a base e o parecer continuarem vigentes. Sem recibo, ele lê e valida a base lida: base
    // vigente registra no máximo uma inspeção e base alterada recusa sem gravar.
    // retryable true descreve essa repetição guiada do mesmo corpo — não autoriza
    // parecer novo nem identidade nova — e requestIdMode same conserva a tentativa
    // original.
    return {
      strategy: "repeat_identical",
      retryable: true,
      requestIdMode: "same",
      steps: [
        "Repita registrar_inspecao com a mesma referência e o mesmo parecer.",
        "Com recibo da mesma tentativa, a repetição devolve o parecer salvo somente se a base e o parecer continuarem vigentes, sem duplicar a inspeção.",
        "Sem recibo, a base é lida e validada antes de registrar; base alterada recusa como conflito, não como escrita incerta, e não se retoma por retomar_correcao."
      ]
    };
  }
  if (new Set(["course_write_uncertain", "course_source_pdf_write_uncertain", "course_media_write_uncertain"]).has(error.code)) {
    return {
      strategy: "stop",
      retryable: false,
      requestIdMode: "same",
      steps: [
        "Conserve a identidade e os dados desta tentativa enquanto seu resultado estiver incerto.",
        "Consulte o recibo e o objeto salvo; uma ausência imediata não confirma que a escrita terminou sem efeito.",
        "Retome pela mesma tentativa quando houver confirmação suficiente; não reconstrua a operação com nova identidade."
      ]
    };
  }
  if (error.code === "course_source_anchor_capacity_reached") {
    // A capacidade é do acervo corrente da Fonte e a identidade da Âncora é
    // preservada: nada aqui autoriza dividir lote, fonte ou PDF, nem reciclar a
    // revisão. Reaproveitar o MESMO trecho já ancorado não consome capacidade.
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Conserve as âncoras já usadas: a capacidade é do acervo corrente da Fonte e nenhuma delas precisa ser removida.",
        "Reaproveite a âncora existente quando o mesmo trecho voltar a ser usado; revisar um localizador já usado não consome capacidade nova.",
        "Se todas as identidades forem realmente necessárias, registre o limite atingido como pendência em vez de repetir o mesmo pedido."
      ]
    };
  }
  if (error.code === "course_source_anchor_budget_exceeded") {
    // Orçamento agregado do acervo corrente: reduzir redundância entre trechos
    // de conferência, sem substituir a passagem citada nem trocar o arquivo, e
    // confirmar a leitura nova antes de repetir. Não orienta dividir lote, fonte
    // ou PDF e não reabre a revisão.
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Reduza somente a redundância entre os trechos de conferência já existentes, sem substituir a passagem citada nem trocar o PDF de origem.",
        "Confirme a leitura nova da Fonte depois da correção antes de repetir a operação.",
        "Se o orçamento continuar insuficiente, registre o limite como pendência em vez de repetir o mesmo pedido."
      ]
    };
  }
  if (error.status === 409) {
    if (error.code === "course_ai_inspection_conflict") {
      return {
        strategy: "reread_and_retry",
        retryable: true,
        requestIdMode: "new",
        steps: [
          "Leia a base vigente do alvo antes de registrar o parecer.",
          "O parecer pertence à base lida: registre-o sobre a versão atual, sem reutilizar a referência da base anterior."
        ]
      };
    }
    if (error.code === "course_ai_inspection_identity_conflict") {
      return {
        strategy: "repeat_identical",
        retryable: false,
        requestIdMode: "same",
        steps: [
          "Repita com a mesma referência e o mesmo parecer da tentativa original.",
          "Esta tentativa não aceita outro parecer: um parecer diferente pertence a uma nova inspeção da base."
        ]
      };
    }
    if (error.code === "curricular_dependency_not_produced") {
      return {
        strategy: "correct_and_retry",
        retryable: true,
        requestIdMode: "new",
        steps: [
          "Identifique, no preparo da materialização, a microssequência exigida como pré-requisito ainda sem unidade produzida.",
          "Produza essa dependência antes ou envie as duas microssequências no mesmo lote.",
          "Repita a materialização depois de corrigir o recorte."
        ]
      };
    }
    return {
      strategy: "reread_and_retry",
      retryable: true,
      requestIdMode: "new",
      steps: [
        "Releia o curso e confirme o estado que causou o conflito.",
        "Repita somente a alteração que ainda for pertinente."
      ]
    };
  }
  if (error.code === "openai_file_missing") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Use exatamente um PDF já anexado à conversa.",
        "Se o anexo ainda estiver disponível, refaça a chamada sem pedir reenvio.",
        "Só peça um novo anexo se nenhum PDF continuar disponível."
      ]
    };
  }
  if (error.code === "openai_file_count_invalid") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Escolha exatamente um dos PDFs anexados.",
        "Refaça a chamada somente para esse documento."
      ]
    };
  }
  if (error.code === "invalid_openai_file") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Reconstrua a chamada a partir do PDF já anexado.",
        "Não copie nem fabrique dados técnicos do arquivo.",
        "Não peça reenvio enquanto o anexo continuar disponível."
      ]
    };
  }
  if (error.code === "unsupported_pdf_media_type") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Informe que a incorporação aceita somente PDF.",
        "Use um único arquivo PDF em uma nova tentativa."
      ]
    };
  }
  if (error.code === "openai_file_expired") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Informe que o acesso temporário ao documento expirou.",
        "Peça um novo anexo do mesmo PDF e refaça a chamada."
      ]
    };
  }
  if (error.code === "openai_file_unavailable" ||
      error.code === "openai_file_timeout") {
    return {
      strategy: "repeat_identical",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "same",
      steps: [
        "Repita exatamente a mesma operação.",
        "Não peça um novo anexo sem uma resposta de expiração."
      ]
    };
  }
  if (error.code === "course_source_pdf_persistence_unconfirmed") {
    return {
      strategy: "repeat_identical",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "same",
      steps: [
        "Repita exatamente a mesma operação para recuperar o resultado.",
        "Não declare sucesso até o resultado confirmar que o documento foi armazenado."
      ]
    };
  }
  if (error.code === "pdf_too_large") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Envie um único PDF de até 20 MiB.",
        "Repita a operação com o novo arquivo."
      ]
    };
  }
  if (error.code === "course_source_pdf_quota_exceeded") {
    return {
      strategy: "stop",
      retryable: false,
      requestIdMode: "none",
      steps: [
        "Informe que o curso atingiu a cota de PDFs mantidos entre as fontes.",
        "Peça à pessoa que revise quais documentos precisam permanecer antes de uma nova tentativa."
      ]
    };
  }
  if (error.code === "course_source_pdf_attachment_limit") {
    return {
      strategy: "stop",
      retryable: false,
      requestIdMode: "none",
      steps: [
        "Informe que esta fonte já atingiu o limite de anexos.",
        "Peça à pessoa que decida se deve atualizar a fonte ou usar outra fonte."
      ]
    };
  }
  if (error.status === 413) {
    return {
      strategy: "split_and_retry",
      retryable: true,
      requestIdMode: "new",
      steps: [
        "Divida a composição ou a consulta do curso em um lote menor.",
        "Repita somente o lote menor."
      ]
    };
  }
  // `internal_error` é falha inesperada sem causa classificada: repetir a mesma
  // operação não é orientação segura, então fica fora da repetição automática.
  if (error.code !== "internal_error" && (error.status === 429 || error.status >= 500)) {
    return {
      strategy: "repeat_identical",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "same",
      steps: ["Repita exatamente a mesma operação."]
    };
  }
  const calibrationCodes = new Set(["human_materialization_missing_explanation_form",
    "human_materialization_existing_configuration_conflict"]);
  if (calibrationCodes.has(error.code) || error.code === "human_materialization_preflight_blocked") {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: "new",
      steps: [
        error.code === "human_materialization_preflight_blocked"
          ? "Siga a orientação de recuperação devolvida com as pendências do preparo."
          : COURSE_AUTHORING_CALIBRATION_RECOVERY,
        "Repita o preparo com o mesmo candidato e use a referência devolvida antes de materializar."
      ]
    };
  }
  if (error.status === 400 || error.status === 422) {
    return {
      strategy: "correct_and_retry",
      retryable: true,
      requestIdMode: requestId == null ? "none" : "new",
      steps: [
        "Considere todas as informações de correção devolvidas.",
        ...(error.code === "invalid_course_contract"
          ? ["Consulte os detalhes dos componentes didáticos usados nas unidades de estudo rejeitadas."]
          : []),
        "Corrija somente a menor parcela incompatível.",
        "Repita a operação corrigida antes de encerrar a tarefa."
      ]
    };
  }
  return {
    strategy: "stop",
    retryable: false,
    requestIdMode: "none",
    steps: ["Informe que não foi possível concluir e não afirme sucesso."]
  };
}

export function toolErrorData(
  error,
  { requestId = null } = {}
) {
  const normalized = asAuthoringApiError(error);
  const message = publicErrorMessage(normalized);
  const reconciliationBlockers = projectExplanationReconciliationBlockers(normalized);
  const occurrenceBlockers = projectHumanSourceOccurrenceBlockers(normalized);
  const details = { ...(compactErrorDetails(normalized.details, normalized.message) ?? {}),
    ...(reconciliationBlockers || occurrenceBlockers
      ? { blockers: reconciliationBlockers ?? occurrenceBlockers } : {}) };
  const issues = errorIssues(normalized, details, message);
  return {
    code: normalized.code,
    message,
    ...(Object.keys(details).length ? { details } : {}),
    issues,
    recovery: errorRecovery(normalized, issues, requestId)
  };
}
