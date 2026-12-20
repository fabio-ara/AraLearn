import test from "node:test";
import assert from "node:assert/strict";

import { AuthoringApiError } from
  "../../supabase/functions/_shared/aralearn-authoring/errors.js";
import { toolErrorData, projectHumanMaterializationPreflight } from
  "../../supabase/functions/_shared/aralearn-authoring/toolErrorEnvelope.js";

const TARGET_COURSE_ID = "10000000-0000-4000-8000-000000000001";
const SENTINELS = Object.freeze([
  "known.person@example.test",
  "Bearer token-that-must-not-leak",
  "Authorization: Bearer token-that-must-not-leak",
  "raw personal payload from an observation"
]);

test("preflight público preserva todas as causas e exclui bastidor arbitrário", () => {
  const blockers = Array.from({ length: 24 }, (_, index) => ({ code: "human_reference_not_found",
    message: "A ideia do repertório não foi localizada.", unit: index + 1, rawPayload: SENTINELS[3] }));
  const projected = projectHumanMaterializationPreflight(new AuthoringApiError(422,
    "human_materialization_preflight_blocked", "Resolva os bloqueios.", { secret: SENTINELS[1], preflight: {
      state: "blocked", referencia: null, completion: "complete", blockers,
      snapshot: SENTINELS[0], reconciliations: [{ private: SENTINELS[2] }]
    } }));
  assert.equal(projected.blockers.length, 24, "o cliente recebe o conjunto agregado, sem truncar em vinte causas");
  assert.equal(projected.blockers[23].unit, 24);
  assert.deepEqual(Object.keys(projected).sort(), ["blockers", "completion", "orientacao", "referencia", "state"]);
  for (const sentinel of SENTINELS) assert.equal(JSON.stringify(projected).includes(sentinel), false);
  assert.equal(projectHumanMaterializationPreflight(new AuthoringApiError(500, "internal_error", "Falha", {
    preflight: projected
  })), undefined);
});

test("bloqueios de mapa e fontes recebem recuperação sem recalibração instrucional", () => {
  for (const blocker of [
    { code: "human_materialization_map_approval_required", message: "Mapa ausente.", curriculumMapStatus: "absent" },
    { code: "incomplete_course_source_evidence", message: "Vínculo incompleto." }
  ]) {
    const original = new AuthoringApiError(422, "human_materialization_preflight_blocked",
      "Resolva as pendências.", { preflight: { state: "blocked", completion: "complete",
        referencia: null, blockers: [blocker] } });
    const error = toolErrorData(original);
    const preflight = projectHumanMaterializationPreflight(original);
    assert.equal(error.recovery.strategy, "correct_and_retry");
    assert.doesNotMatch(JSON.stringify({ error, preflight }), /aplicar_configuracao_instrucional|calibração/u);
    assert.ok(preflight.orientacao);
    if (blocker.curriculumMapStatus) assert.match(preflight.orientacao, /mapa curricular/u);
  }
});

test("envelope de erro expõe somente diagnóstico estrutural permitido", () => {
  const error = new AuthoringApiError(
    422,
    "invalid_course_contract",
    "O conteúdo não corresponde ao contrato.",
    {
      field: "content[0].data.text",
      targetCourseId: TARGET_COURSE_ID,
      value: SENTINELS[0],
      reason: SENTINELS[1],
      Authorization: SENTINELS[2],
      rawPayload: SENTINELS[3],
      errors: [{
        path: "studyUnits[0].content[0]",
        rule: "additionalProperties",
        message: SENTINELS[3],
        value: SENTINELS[0],
        reason: SENTINELS[2]
      }]
    }
  );

  const projected = toolErrorData(error, { requestId: "request-error-safe-0001" });
  const serialized = JSON.stringify(projected);

  assert.equal(projected.details.targetCourseId, TARGET_COURSE_ID);
  assert.deepEqual(projected.details.errors, [{
    path: "studyUnits[0].content[0]",
    rule: "additionalProperties"
  }]);
  assert.equal(projected.details.errorCount, 1);
  assert.equal(projected.issues[0].message, error.message);
  for (const sentinel of SENTINELS) assert.equal(serialized.includes(sentinel), false, sentinel);
});

test("dependência curricular pendente recebe recuperação própria em vez de repetição cega", () => {
  const projected = toolErrorData(new AuthoringApiError(409, "curricular_dependency_not_produced",
    "Há um pré-requisito curricular ainda sem unidade produzida fora deste lote."), {
    requestId: "request-curricular-dependency-0001"
  });
  assert.equal(projected.recovery.strategy, "correct_and_retry");
  assert.equal(projected.recovery.retryable, true);
  assert.equal(projected.recovery.requestIdMode, "new");
  assert.match(projected.recovery.steps.join(" "), /dependência antes ou envie as duas microssequências no mesmo lote/u);
  assert.doesNotMatch(projected.recovery.steps.join(" "), /lote menor/iu);
});

test("campo desconhecido não é refletido no erro público", () => {
  const unknownField = "Authorization";
  const projected = toolErrorData(new AuthoringApiError(
    422,
    "unknown_tool_argument",
    `O argumento ${unknownField} não pertence à ferramenta.`,
    { field: unknownField }
  ));
  const serialized = JSON.stringify(projected);

  assert.equal(projected.message, "O pedido contém uma informação não reconhecida.");
  assert.equal(Object.hasOwn(projected, "details"), false);
  assert.equal(serialized.includes(unknownField), false);
});

test("referência de arquivo expõe somente campo e regra seguros", () => {
  const signedUrl = "https://unexpected.example.test/private.pdf?signature=segredo";
  const fileId = "file-identidade-que-nao-pode-vazar";
  const projected = toolErrorData(new AuthoringApiError(
    422,
    "invalid_openai_file",
    "A referência temporária do PDF não está em um formato utilizável.",
    {
      path: "pdf.download_url",
      rule: "trusted_openai_file_origin",
      downloadUrl: signedUrl,
      fileId
    }
  ));
  const serialized = JSON.stringify(projected);

  assert.deepEqual(projected.details, {
    path: "pdf.download_url",
    rule: "trusted_openai_file_origin"
  });
  assert.equal(serialized.includes(signedUrl), false);
  assert.equal(serialized.includes(fileId), false);
});

test("limites de PDF recebem recuperação própria sem repetição automática", () => {
  const tooLarge = toolErrorData(new AuthoringApiError(
    413,
    "pdf_too_large",
    "Use um PDF de até 20 MiB."
  ), { requestId: "request-pdf-too-large-0001" });
  assert.equal(tooLarge.recovery.strategy, "correct_and_retry");
  assert.equal(tooLarge.recovery.requestIdMode, "new");
  assert.match(tooLarge.recovery.steps.join(" "), /PDF de até 20 MiB/iu);
  assert.doesNotMatch(tooLarge.recovery.steps.join(" "), /composição|lote menor/iu);

  for (const [code, message] of [
    ["course_source_pdf_quota_exceeded", "O Curso atingiu a cota de PDFs."],
    ["course_source_pdf_attachment_limit", "A revisão atingiu o limite de anexos."]
  ]) {
    const projected = toolErrorData(new AuthoringApiError(413, code, message), {
      requestId: `request-${code}-0001`
    });
    assert.equal(projected.recovery.strategy, "stop");
    assert.equal(projected.recovery.retryable, false);
    assert.equal(projected.recovery.requestIdMode, "none");
    assert.doesNotMatch(projected.recovery.steps.join(" "), /composição|lote menor/iu);
  }
});

test("capacidade e orçamento de âncoras recebem recuperação própria antes do limite genérico", () => {
  const capacity = toolErrorData(new AuthoringApiError(
    409,
    "course_source_anchor_capacity_reached",
    "Esta revisão de Fonte já usa 64 identidades de Âncora, o máximo aceito. Reaproveite as âncoras existentes: revisar um localizador já usado não consome capacidade e nenhuma âncora precisa ser removida."
  ), { requestId: "request-source-anchor-0001" });
  assert.equal(capacity.recovery.strategy, "correct_and_retry");
  assert.equal(capacity.recovery.retryable, true);
  assert.equal(capacity.recovery.requestIdMode, "new");
  const capacitySteps = capacity.recovery.steps.join(" ");
  assert.match(capacitySteps, /Conserve as âncoras já usadas/u);
  assert.match(capacitySteps, /mesmo trecho/u);
  assert.match(capacitySteps, /pendência/u);
  assert.doesNotMatch(capacitySteps, /composição|lote menor|divida|dividir|recicl|duplicar/iu);

  const budget = toolErrorData(new AuthoringApiError(
    413,
    "course_source_anchor_budget_exceeded",
    "As âncoras desta revisão de Fonte somam mais de 128 KiB, o orçamento aceito. Revise os trechos de conferência redundantes; a localização das âncoras já usadas permanece."
  ), { requestId: "request-source-anchor-0002" });
  assert.equal(budget.recovery.strategy, "correct_and_retry");
  assert.equal(budget.recovery.retryable, true);
  assert.equal(budget.recovery.requestIdMode, "new");
  const budgetSteps = budget.recovery.steps.join(" ");
  assert.match(budgetSteps, /redundância/u);
  assert.match(budgetSteps, /leitura nova/u);
  assert.match(budgetSteps, /sem substituir a passagem citada/u);
  assert.match(budgetSteps, /pendência/u);
  assert.doesNotMatch(budgetSteps, /composição|lote menor|divida|dividir|recicl|duplicar/iu);

  // Sem código específico, o limite de 413 conserva a orientação genérica de lote menor.
  const generic = toolErrorData(new AuthoringApiError(
    413,
    "payload_too_large",
    "A alteração excede o limite aceito."
  ), { requestId: "request-payload-too-large-0001" });
  assert.equal(generic.recovery.strategy, "split_and_retry");
});

test("erros do transporte de PDF distinguem correção, reanexo, retry e recibo", () => {
  const cases = [
    {
      status: 422,
      code: "openai_file_missing",
      strategy: "correct_and_retry",
      requestIdMode: "new",
      expected: /mesmo anexo|novo anexo/iu
    },
    {
      status: 422,
      code: "openai_file_count_invalid",
      strategy: "correct_and_retry",
      requestIdMode: "new",
      expected: /exatamente um/iu
    },
    {
      status: 422,
      code: "invalid_openai_file",
      strategy: "correct_and_retry",
      requestIdMode: "new",
      expected: /não copie nem fabrique|não peça reenvio/iu
    },
    {
      status: 415,
      code: "unsupported_pdf_media_type",
      strategy: "correct_and_retry",
      requestIdMode: "new",
      expected: /somente PDF/iu
    },
    {
      status: 410,
      code: "openai_file_expired",
      strategy: "correct_and_retry",
      requestIdMode: "new",
      expected: /novo anexo/iu
    },
    {
      status: 502,
      code: "openai_file_unavailable",
      strategy: "repeat_identical",
      requestIdMode: "same",
      expected: /mesma operação|sem uma resposta de expiração/iu
    },
    {
      status: 408,
      code: "openai_file_timeout",
      strategy: "repeat_identical",
      requestIdMode: "same",
      expected: /mesma operação|sem uma resposta de expiração/iu
    },
    {
      status: 502,
      code: "course_source_pdf_persistence_unconfirmed",
      strategy: "repeat_identical",
      requestIdMode: "same",
      expected: /recuperar o resultado|documento foi armazenado/iu
    }
  ];

  for (const candidate of cases) {
    const projected = toolErrorData(new AuthoringApiError(
      candidate.status,
      candidate.code,
      `Falha sintética: ${candidate.code}.`
    ), { requestId: `request-${candidate.code}-0001` });
    assert.equal(projected.recovery.strategy, candidate.strategy, candidate.code);
    assert.equal(projected.recovery.retryable, true, candidate.code);
    assert.equal(projected.recovery.requestIdMode, candidate.requestIdMode, candidate.code);
    assert.match(projected.recovery.steps.join(" "), candidate.expected, candidate.code);
  }
});

test("falha interna não se transforma em repetição automática", () => {
  const projected = toolErrorData(new AuthoringApiError(
    500,
    "internal_error",
    "A operação de autoria não pôde ser concluída."
  ), { requestId: "request-internal-error-0001" });

  assert.equal(projected.code, "internal_error");
  assert.equal(projected.recovery.strategy, "stop");
  assert.equal(projected.recovery.retryable, false);
  assert.equal(projected.recovery.requestIdMode, "none");
});

test("confirmação incerta de PDF exige releitura sem nova incorporação", () => {
  const projected = toolErrorData(new AuthoringApiError(
    409,
    "course_source_pdf_write_uncertain",
    "A escrita pode ter sido concluída."
  ), { requestId: "request-pdf-write-uncertain-0001" });

  assert.equal(projected.recovery.strategy, "stop");
  assert.equal(projected.recovery.retryable, false);
  assert.equal(projected.recovery.requestIdMode, "same");
  assert.match(projected.recovery.steps.join(" "), /identidade|objeto salvo/iu);
});

test("escrita incerta mantém identidade e não se transforma em repetição com novo pedido", () => {
  const projected = toolErrorData(new AuthoringApiError(409, "course_write_uncertain", "A escrita aguarda reconciliação.", {
    requestId: "uncertain-attempt-01", operation: "curricular_map_slice", targetCourseId: TARGET_COURSE_ID,
    privatePayload: "não projetar"
  }));
  assert.equal(projected.recovery.strategy, "stop");
  assert.equal(projected.recovery.requestIdMode, "same");
  assert.deepEqual(projected.details, { requestId: "uncertain-attempt-01", operation: "curricular_map_slice", targetCourseId: TARGET_COURSE_ID });
});

test("escrita incerta de inspeção declara a repetição da mesma referência e parecer", () => {
  const projected = toolErrorData(new AuthoringApiError(409, "course_write_uncertain",
    "Repita registrar_inspecao com a mesma referência e o mesmo parecer.", {
      requestId: "uncertain-inspection-01", operation: "course_ai_inspection", targetCourseId: TARGET_COURSE_ID
    }));
  assert.equal(projected.recovery.strategy, "repeat_identical");
  assert.equal(projected.recovery.requestIdMode, "same");
  assert.match(projected.recovery.steps.join(" "), /registrar_inspecao com a mesma referência e o mesmo parecer/u);
  // A repetição guiada é idêntica e conserva a identidade; a orientação declara as
  // duas condições, porque o resultado depende de o recibo existir.
  assert.equal(projected.recovery.retryable, true);
  assert.match(projected.recovery.steps.join(" "), /Com recibo da mesma tentativa, a repetição devolve o parecer salvo somente se a base e o parecer continuarem vigentes/u);
  assert.match(projected.recovery.steps.join(" "), /Sem recibo, a base é lida e validada antes de registrar/u);
  assert.deepEqual(projected.details, { requestId: "uncertain-inspection-01", operation: "course_ai_inspection", targetCourseId: TARGET_COURSE_ID });
});

test("conflito de base e identidade divergente da inspeção têm orientações distintas", () => {
  const base = toolErrorData(new AuthoringApiError(409, "course_ai_inspection_conflict",
    "O conteúdo mudou; leia e inspecione a base atual antes de registrar o parecer."));
  assert.equal(base.recovery.strategy, "reread_and_retry");
  assert.equal(base.recovery.requestIdMode, "new");
  assert.match(base.recovery.steps.join(" "), /base vigente/u);

  const identity = toolErrorData(new AuthoringApiError(409, "course_ai_inspection_identity_conflict",
    "Esta tentativa de inspeção pertence ao parecer original."));
  assert.equal(identity.recovery.strategy, "repeat_identical");
  assert.equal(identity.recovery.requestIdMode, "same");
  assert.match(identity.recovery.steps.join(" "), /mesmo parecer da tentativa original/u);
  assert.doesNotMatch(identity.recovery.steps.join(" "), /nova referência|retomar_correcao/u);
});
