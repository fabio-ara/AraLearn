import { AuthoringApiError } from "./errors.js";
import { courseHumanTaskDefinition, executeHumanCourseTask, COURSE_HUMAN_TASK_CATALOG_VERSION } from "./courseHumanTasks.js";
import { courseAuthoringGuidanceForCall } from "./courseKnowledge.js";
import { sha256Hex } from "./security.js";

// Only these course-scoped pedagogical contracts are projected to the app.
// Account administration, declarations, approval and sharing have no route here.
const readings = ["consultar_planejamento", "consultar_configuracao", "consultar_componentes",
  "consultar_repertorio_instrucional", "consultar_fontes", "preparar_materializacao", "preparar_revisao"];
const planning = ["salvar_mapa_curricular", "salvar_ramo_curricular", "manter_fonte",
  "manter_unidade_analise", "manter_requisito_evidencia", "vincular_repertorio_instrucional"];
const production = ["salvar_parte", "materializar_parte", "salvar_explicacoes",
  "registrar_aplicacoes_instrucionais", "registrar_inspecao", "aplicar_correcoes"];
const permitted = new Set([...readings, ...planning, ...production]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const singleReceiptOperations = new Map([
  ["salvar_mapa_curricular", "save_course_curricular_map_v1"],
  ["salvar_ramo_curricular", "save_course_curricular_map_v1"],
  ["manter_unidade_analise", "apply_course_design_command_v3"],
  ["manter_requisito_evidencia", "apply_course_design_command_v3"],
  ["vincular_repertorio_instrucional", "apply_course_design_command_v3"],
  ["registrar_aplicacoes_instrucionais", "apply_course_design_command_v3"],
  ["salvar_parte", "save_course_authoring_part_v1"],
  ["materializar_parte", "materialize_course_authoring_part_v2"]
]);
function reject(message = "Operação de autoria inválida.") {
  throw new AuthoringApiError(422, "invalid_course_turn", message);
}
function changed() {
  throw new AuthoringApiError(409, "course_revision_conflict", "O curso mudou. Confira a nova versão.");
}

// O app só aceita escrita cuja conclusão possa ser provada pelo recibo exato da
// própria escrita interna. Operações com vários commits independentes ficam
// fechadas antes do efeito, sem inventar um recibo composto que não existe.
function receiptOperationFor(command, args) {
  if (singleReceiptOperations.has(command)) return singleReceiptOperations.get(command);
  if (command === "manter_fonte") {
    return args?.retirar === undefined ? "execute_course_source_bundle" : null;
  }
  if (command === "salvar_explicacoes" || command === "aplicar_correcoes") {
    return Array.isArray(args?.observacoesTratadas) && args.observacoesTratadas.length > 0
      ? "commit_course_composition_obs" : "commit_course_composition";
  }
  if (command === "registrar_inspecao") {
    return args?.leitura !== undefined ? "record_course_learner_pass" : "record_ai_inspection";
  }
  return null;
}

function methodMatchesReceipt(method, input, expected) {
  switch (method) {
    case "saveCourseCurricularMap":
    case "saveCourseCurricularMapSlice":
      return expected === "save_course_curricular_map_v1";
    case "applyCourseDesignCommand":
      return expected === "apply_course_design_command_v3";
    case "saveCourseAuthoringPart":
      return expected === "save_course_authoring_part_v1";
    case "materializeCourseAuthoringPart":
      return expected === "materialize_course_authoring_part_v2";
    case "executeCourseSourceCommand":
      return expected === "execute_course_source_bundle" && input?.command?.type === "apply_source_bundle";
    case "commitCourseComposition":
      return expected === "commit_course_composition";
    case "commitCourseObservationCorrections":
    case "confirmCourseObservationCorrection":
      return expected === "commit_course_composition_obs";
    case "recordCourseContentInspection":
      return expected === "record_ai_inspection";
    case "recordCourseLearnerPass":
      return input?.report != null
        ? expected === "record_ai_inspection" : expected === "record_course_learner_pass" && input?.reading != null;
    default:
      return false;
  }
}

function contracts(names) {
  if (!Array.isArray(names) || names.length > 8) reject();
  const guides = [];
  const operations = names.map(name => {
    if (!permitted.has(name)) reject();
    const { description, inputSchema } = courseHumanTaskDefinition(name);
    const guidance = courseAuthoringGuidanceForCall(name);
    if (guidance && !guides.some(item => item.title === guidance.title)) guides.push(guidance);
    return { name, description, inputSchema };
  });
  return { version: COURSE_HUMAN_TASK_CATALOG_VERSION, readings, planning, production, operations, guides };
}

// Resolve homonyms against just the selected ID. Even a valid opaque continuation
// from the same account must not turn into a read or write of a different course.
function courseAdapter(adapter, course, principal, liveOperation = null) {
  let snapshot = course;
  async function bindReceipt(action, receiptId) {
    const value = await adapter.rpc("course_app_work_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: course.courseId, p_run_id: liveOperation.runId,
      p_action: `${action}:${receiptId}`, p_operation_id: liveOperation.operationId,
      p_operation_hash: liveOperation.operationHash
    }, { deadlineAt: liveOperation.deadlineAt, retry: false });
    const receipt = Array.isArray(value) ? value[0] : value;
    if (receipt?.status === "busy") throw new AuthoringApiError(409, "course_busy", "Há outro trabalho neste curso.");
    if (action === "bind-observed" && receipt?.status === "observed") return receipt;
    if (action === "bind-receipt" && receipt?.status === "bound") return receipt;
    throw new AuthoringApiError(409, "course_write_uncertain",
      "A identidade natural do recibo não pôde ser registrada. Preserve o pedido e não repita a escrita.");
  }
  const result = {
    publicAppUrl: adapter.publicAppUrl,
    async rpc(name, input, options) {
      if (!["apply_course_design_command_for_actor_v3", "get_course_change_receipt_for_actor_v1"].includes(name) ||
          input.p_course_id !== course.courseId || input.p_actor_id !== principal.actorId) reject();
      if (name === "apply_course_design_command_for_actor_v3" &&
          (input.p_channel !== "application" || input.p_expected_course_revision !== course.revision)) changed();
      const proofRequest = name === "apply_course_design_command_for_actor_v3" &&
        liveOperation !== null && liveOperation.receiptOperation === "apply_course_design_command_v3";
      if (proofRequest) liveOperation.dispatched = true;
      const originalRequestId = input.p_request_id;
      let value = await adapter.rpc(name, proofRequest
        ? { ...input, p_request_id: liveOperation.operationId } : input, options);
      if (proofRequest) {
        const restore = item => item?.requestId === liveOperation.operationId
          ? { ...item, requestId: originalRequestId } : item;
        value = Array.isArray(value) ? value.map(restore) : restore(value);
      }
      return value;
    },
    listCourses: async () => ({ items: [snapshot], hasMore: false, nextCursor: null })
  };
  for (const key of [
    "getCourse", "getCourseInstructionalPlan", "getCourseCurricularMap", "getCourseDesign",
    "getCourseInstructionalRepertoire", "getCourseSources", "getCourseReviewPlan", "getCourseMedia",
    "getCourseAnchoredAnnotations", "getCourseObservationComparison", "getCourseObservationCorrection",
    "getCourseInspectionTriageOutline", "getCourseInspectionTriagePage", "getCourseContentInspection",
    "getCourseContentInspectionReceipt", "getCourseContentReview", "getCourseLearnerPass",
    "getCoursePartMaterializationReceipt", "getCourseDesignBatchReceipt", "getCourseDesignRecoveryReceipt",
    "listCourseEntities", "listCourseStudyUnits", "readPreparedHumanRead", "savePreparedHumanRead",
    "getPreparedHumanReadStamp", "saveCourseCurricularMap", "saveCourseCurricularMapSlice",
    "saveCourseAuthoringPart", "applyCourseDesignCommand", "applyCourseDesignCommandBatch",
    "executeCourseSourceCommand", "materializeCourseAuthoringPart", "commitCourseComposition",
    "commitCourseObservationCorrections", "confirmCourseObservationCorrection",
    "recordCourseContentInspection", "recordCourseLearnerPass"
  ]) {
    if (typeof adapter[key] !== "function") continue;
    result[key] = async input => {
      const id = input.courseId ?? input.state?.c ?? input.stamp?.courseId;
      if (id !== course.courseId) reject("A operação não pertence ao curso selecionado.");
      const fence = input.expectedRevision ?? input.expectedCourseRevision;
      if (fence != null && fence !== snapshot.revision) changed();
      if (liveOperation !== null && liveOperation.receiptOperation === "record_ai_inspection" &&
          key === "getCourseContentInspectionReceipt" && typeof input?.requestId === "string" &&
          !liveOperation.dispatched) {
        const value = await adapter[key](input);
        if (value != null) {
          if (!Number.isSafeInteger(value.courseRevision)) {
            throw new AuthoringApiError(503, "course_service_unavailable",
              "O recibo natural da inspeção não pôde ser verificado.");
          }
          if (!liveOperation.reusesReceipt || liveOperation.receiptRequestId !== input.requestId) {
            const observed = await bindReceipt("bind-observed", input.requestId);
            if (observed.revision !== value.courseRevision) {
              throw new AuthoringApiError(503, "course_service_unavailable",
                "O recibo natural da inspeção pertence a outra revisão.");
            }
            liveOperation.receiptRequestId = input.requestId;
            liveOperation.reusesReceipt = true;
          }
        }
        return value;
      }
      const proofRequest = liveOperation !== null &&
        methodMatchesReceipt(key, input, liveOperation.receiptOperation);
      const originalRequestId = input?.requestId;
      const naturalRequestId = proofRequest && liveOperation.receiptOperation === "record_ai_inspection" &&
        typeof originalRequestId === "string" ? originalRequestId : null;
      if (proofRequest && naturalRequestId !== null && liveOperation.receiptRequestId === null) {
        await bindReceipt("bind-receipt", naturalRequestId);
        liveOperation.receiptRequestId = naturalRequestId;
      }
      const invocation = proofRequest && naturalRequestId === null
        ? { ...input, requestId: liveOperation.operationId } : input;
      if (proofRequest) liveOperation.dispatched = true;
      let value = await adapter[key](invocation);
      if (proofRequest && value?.requestId === liveOperation.operationId) {
        value = { ...value, requestId: originalRequestId };
      }
      if (value?.courseId && value.courseId !== course.courseId) changed();
      // A source bundle can advance more than one revision. Only advance to the
      // revision of this write's validated receipt, never to an unrelated edit.
      if (["executeCourseSourceCommand", "commitCourseComposition", "recordCourseLearnerPass"].includes(key) &&
          Number.isSafeInteger(value?.courseRevision) && value.courseRevision > snapshot.revision) {
        snapshot = { ...course, revision: value.courseRevision };
      }
      if (key === "getCourse" && value?.revision !== snapshot.revision) changed();
      return value;
    };
  }
  return result;
}

export async function courseConversation({ adapter, principal, command, body, deadlineAt }) {
  if (!principal?.actorId || principal.authenticationKind !== "application" ||
      !principal.scopes?.includes("authoring:write") || !principal.scopes.includes("authoring:read")) {
    throw new AuthoringApiError(403, "insufficient_scope", "Entre na conta titular para continuar.");
  }
  if (command === "guides") return contracts(body.operations);
  if (command === "consultar_componentes" && body.courseId == null) {
    const { result, nextDecision, context } = await executeHumanCourseTask({
      adapter, principal, name: command, rawArguments: body.args, deadlineAt
    });
    return { result, nextDecision, context };
  }
  const { courseId, runId, revision, operationId } = body;
  if (!uuid.test(courseId)) reject();
  const work = async (action, params = {}) => {
    if (!uuid.test(runId)) reject();
    const value = await adapter.rpc("course_app_work_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_run_id: runId, p_action: action, ...params
    }, { deadlineAt, retry: false });
    const receipt = Array.isArray(value) ? value[0] : value;
    if (receipt?.status === "busy") throw new AuthoringApiError(409, "course_busy", "Há outro trabalho neste curso.");
    return receipt;
  };
  if (command === "acquire" || command === "release") return work(command);
  if (command === "abandon") {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).sort().join(",") !== "confirmed,courseId,operationId,runId" ||
        body.confirmed !== true || !uuid.test(courseId) || !uuid.test(runId) || !uuid.test(operationId)) {
      reject("Confirme explicitamente o abandono da tentativa identificada.");
    }
    const receipt = await work("abandon:confirmed", { p_operation_id: operationId });
    if (receipt?.status === "confirmed") {
      return { status: "confirmed", revision: receipt.revision, abandoned: false };
    }
    if (receipt?.status === "abandoned") {
      return { status: "abandoned", operationId, baseRevision: receipt.baseRevision ?? null };
    }
    throw new AuthoringApiError(409, "course_write_conflict",
      "A tentativa não corresponde à operação ativa deste curso.");
  }
  if (["text", "texts", "save-text"].includes(command)) {
    const put = command === "save-text";
    if (put && (await work("acquire"))?.status !== "held") changed();
    const name = put ? "put_course_source_private_text_for_actor_v1" :
      command === "text" ? "get_course_source_private_text_for_actor_v1" : "list_course_source_private_texts_for_actor_v1";
    const result = await adapter.rpc(name, {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_course_revision: revision,
      p_source_id: body.sourceId, p_expected_source_revision: body.sourceRevision, p_channel: "application",
      ...(command === "texts" ? { p_after_content_hash: body.cursor ?? null } : { p_content_hash: body.hash }),
      ...(put ? { p_content: body.content } : {})
    }, { deadlineAt, retry: !put, responseLimitBytes: 2 * 1024 * 1024 });
    return Array.isArray(result) ? result[0] : result;
  }
  if (!permitted.has(command)) reject();
  const read = () => adapter.getCourse({ principal, courseId, includeOutline: false, deadlineAt });
  const course = await read();
  if (course?.courseId !== courseId || !Number.isSafeInteger(course.revision)) changed();
  const args = body.args;
  if (!args || typeof args !== "object" || Array.isArray(args) || args.recuperacao != null ||
      args.retirar != null || args.operacao === "remover" || args.observacoesTratadas != null ||
      args.metadados?.verificacao === "confirmada_explicitamente_pela_autoria" ||
      (args.curso !== undefined && args.curso !== course.title)) reject();
  const writing = !readings.includes(command);
  let identity;
  let receiptOperation;
  if (writing) {
    if (!uuid.test(operationId) || !Number.isSafeInteger(revision) ||
        !["planejamento", "producao", "revisao"].includes(body.scope) ||
        (body.scope === "planejamento" && production.includes(command))) reject();
    receiptOperation = receiptOperationFor(command, args);
    if (receiptOperation === null) {
      throw new AuthoringApiError(409, "course_write_recovery_unavailable",
        "Esta etapa não possui uma confirmação exata para retomada e não foi iniciada. Preserve o pedido e escolha uma etapa com recibo próprio.");
    }
    identity = { p_operation_id: operationId, p_operation_hash: await sha256Hex(
      JSON.stringify([courseId, revision, command, args, body.scope])) };
    const receipt = await work(`begin:${receiptOperation}`, { ...identity, p_revision: revision });
    if (receipt?.status === "confirmed") {
      if (receipt.revision !== course.revision) changed();
      return { revision: receipt.revision, recovered: true };
    }
    if (receipt?.status === "stale") changed();
    if (receipt?.status === "conflict" || receipt?.status === "abandoned" || receipt?.status === "cancelled") {
      throw new AuthoringApiError(409, "course_write_conflict",
        "A tentativa não corresponde à operação salva. Preserve o pedido e inicie outra tentativa.");
    }
    if (receipt?.status !== "started") throw new AuthoringApiError(409, "course_write_uncertain",
      "Confira o material salvo antes de prosseguir. A operação anterior não foi repetida.");
  }
  if (course.revision !== revision) changed();
  const parameters = { ...args };
  const schema = courseHumanTaskDefinition(command).inputSchema.properties;
  if (schema.curso) parameters.curso = course.title;
  if (schema.autonomo && !parameters.continuacao) {
    delete parameters.processo;
    parameters.autonomo = true;
  }
  const liveOperation = writing ? {
    operationId, receiptOperation, runId, operationHash: identity.p_operation_hash,
    deadlineAt, dispatched: false, receiptRequestId: null, reusesReceipt: false
  } : null;
  let output;
  try {
    output = await executeHumanCourseTask({
      adapter: courseAdapter(adapter, course, principal, liveOperation),
      principal, name: command, rawArguments: parameters, deadlineAt
    });
  } catch (error) {
    const ambiguous = new Set([
      "course_write_uncertain", "course_source_pdf_write_uncertain", "course_media_write_uncertain",
      "course_busy", "course_write_conflict"
    ]);
    // The domain reports an unresolved human reference as 404. It rejected
    // the arguments before dispatch. An arbitrary transport 404 provides no
    // such evidence. The database still checks for an effect before release.
    const rejectedReference = error?.status === 404 && error.code === "human_reference_not_found";
    if (liveOperation !== null && (rejectedReference || [400, 409, 413, 422].includes(error?.status)) &&
        !ambiguous.has(error?.code)) {
      let cancellation;
      try {
        cancellation = await work("cancel:validation", identity);
      } catch {
        throw new AuthoringApiError(409, "course_write_uncertain",
          "A recusa de validação não pôde ser registrada. Preserve o pedido e não repita a escrita.");
      }
      if (cancellation?.status === "confirmed") {
        const latest = await read();
        if (latest?.courseId !== courseId || latest.revision !== cancellation.revision) changed();
        return { revision: cancellation.revision, recovered: true };
      }
      if (cancellation?.status === "cancelled") throw error;
      throw new AuthoringApiError(409, "course_write_uncertain",
        "A recusa de validação não pôde ser liberada com segurança. Preserve o pedido e não repita a escrita.");
    }
    throw error;
  }
  const current = writing ? await read() : course;
  if (current.courseId !== courseId || !Number.isSafeInteger(current.revision) ||
      current.revision < revision) changed();
  const { result, nextDecision, context } = output;
  if (writing) {
    if (!liveOperation.dispatched) {
      // O domínio só devolveu um replay idempotente, sem despachar escrita.
      // A revisão precisa continuar idêntica à base para encerrar a tentativa.
      if (current.revision !== revision) changed();
      let closed;
      try {
        closed = await work("cancel:validation", identity);
      } catch {
        throw new AuthoringApiError(409, "course_write_uncertain",
          "O replay sem nova escrita não pôde ser encerrado com segurança. Preserve o pedido e não repita a escrita.");
      }
      if (closed?.status === "confirmed") {
        if (closed.revision !== current.revision) changed();
      } else if (closed?.status !== "cancelled" || closed.operationId !== operationId) {
        throw new AuthoringApiError(409, "course_write_uncertain",
          "O replay sem nova escrita não pôde ser encerrado com segurança. Preserve o pedido e não repita a escrita.");
      }
    } else {
      const receipt = await work("confirm", { ...identity, p_revision: current.revision });
      if (receipt?.status === "confirmed") {
        if (receipt.revision !== current.revision) changed();
      } else if (receipt?.status === "uncertain") {
        throw new AuthoringApiError(409, "course_write_uncertain",
          "A operação gravou um efeito sem recibo exato confirmável. Preserve o pedido e não repita a escrita.");
      } else {
        changed();
      }
    }
  }
  return { revision: current.revision, result, nextDecision, context };
}
