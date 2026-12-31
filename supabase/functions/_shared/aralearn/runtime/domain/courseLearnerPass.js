import { learnerPassages } from "./courseLearnerView.js";
import { isCourseContentInspectionSatisfied, normalizeCourseContentInspectionReport } from "./courseContentInspection.js";
import { normalizePedagogicalAudit, pedagogicalAuditScopes, PEDAGOGICAL_AUDIT_DIMENSIONS, requirePedagogicalAuditConsistency } from "./coursePedagogicalAudit.js";

const origins = new Set(["tela", "percurso", "pre_requisito", "sondagem", "lacuna"]);
const collectiveReason = "Conclusão de conjunto. Consulte o confronto no resumo.";
const digest = /^[0-9a-f]{64}$/u;
function invalid(message) {
  throw Object.assign(new TypeError(message), { code: "invalid_course_learner_pass" });
}

const bounded = (value, max) => typeof value === "string" && value.trim() &&
  [...value].length <= max && !/\p{Cc}/u.test(value.replace(/[\t\n\r]/gu, ""));
const normalize = text => text.normalize("NFC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("pt-BR");

function containsText(value, quote) {
  if (typeof value === "string") return normalize(value).includes(quote);
  return value && typeof value === "object" && Object.values(value).some(item => containsText(item, quote));
}

function checkReading(reading) {
  if (!reading || typeof reading !== "object" || Array.isArray(reading) ||
      Object.keys(reading).some(key => !["trecho", "interpretacao", "premissa", "origem", "posicao", "apoio"].includes(key)) ||
      !bounded(reading.trecho, 300) || !bounded(reading.interpretacao, 600) ||
      !bounded(reading.premissa, 600) || !origins.has(reading.origem) ||
      (reading.apoio !== undefined && !bounded(reading.apoio, 300)) ||
      (reading.origem === "percurso" || reading.origem === "sondagem"
        ? !Number.isSafeInteger(reading.posicao) || reading.posicao < 1 : reading.posicao !== undefined)) {
    invalid("Informe trecho, interpretação, premissa e origem. Para percurso indique a posição do ensino anterior. Para sondagem indique a posição da retomada.");
  }
  const products = [reading.trecho, reading.interpretacao, reading.premissa].map(normalize);
  if (new Set(products).size !== products.length || products.slice(1).some(value => !/\p{L}/u.test(value))) {
    invalid("Além de localizar a passagem, explique o que entendeu e qual dado ou regra usou.");
  }
}

// Uma indicação de percurso é verificável apenas se aponta para uma tela
// anterior obrigatória. A consulta facultativa tem leitura própria.
export function validateLearnerReading(reading, target, targets, view, priorView = null, declaredPrerequisites = []) {
  checkReading(reading);
  if (target.targetKind === "microsequence_explanation" &&
      (reading.origem === "percurso" || reading.origem === "sondagem")) {
    invalid("Julgue a Explicação sem usar unidades. Use tela, pre_requisito ou lacuna.");
  }
  if (view.limitations.length || !containsText(learnerPassages(view.screen), normalize(reading.trecho))) {
    invalid("Localize o trecho na tela desta leitura. Uma projeção incompleta exige verificação antes de prosseguir.");
  }
  if (reading.origem === "pre_requisito") {
    if (!reading.apoio || !Array.isArray(declaredPrerequisites) ||
        !declaredPrerequisites.some(item => typeof item === "string" && normalize(item).includes(normalize(reading.apoio)))) {
      invalid("Cite em apoio um pré-requisito declarado no mapa e compatível com o público. Se a premissa faltar, registre lacuna.");
    }
  } else if (reading.origem === "percurso" || reading.origem === "tela" && view.screen.atividade) {
    const source = reading.origem === "percurso" ? priorView : view;
    if (!reading.apoio || !source || source.limitations.length ||
        !containsText(learnerPassages(source.screen, true), normalize(reading.apoio))) {
      invalid("Em apoio cite a passagem que fornece a premissa antes da resposta, na tela ou na posição indicada.");
    }
  } else if (reading.apoio !== undefined) {
    invalid("Indique apoio ao citar o ensino anterior, o repertório do público ou a própria atividade.");
  }
  if (reading.posicao !== undefined) {
    const support = targets[reading.posicao - 1];
    if (support?.targetKind !== "study_unit" || (reading.origem === "percurso"
      ? support.ordinal >= target.ordinal : support.ordinal <= target.ordinal)) {
      invalid("A posição indicada não demonstra ensino na rota e no momento exigidos.");
    }
  }
}

function validateComparison(comparison, reading) {
  checkReading(reading);
  if (!bounded(comparison, 600) || !normalize(comparison).includes(normalize(reading.trecho)) ||
      [reading.trecho, reading.interpretacao, reading.premissa].some(text => normalize(comparison) === normalize(text))) {
    invalid("No confronto, cite o trecho da leitura e explique o que a comparação com a solução e os retornos revelou.");
  }
}

export function validateLearnerReport(report, comparison, reading, basis) {
  validateComparison(comparison, reading);
  validateReport(report, reading, basis, false);
}

function validateReport(report, reading, basis, compact) {
  report.checks = normalizePedagogicalAudit(report.checks, basis);
  requirePedagogicalAuditConsistency(report, basis);
  if (report.outcome === "consistent") {
    if (!isCourseContentInspectionSatisfied({ state: "current", report }) || reading.origem === "lacuna") {
      invalid("Uma lacuna identificada exige registrar a dificuldade e corrigir sua origem antes de concluir.");
    }
    const positive = report.checks.filter(check => check.result === "sufficient");
    if ((!compact && !positive.every(check => check.reason === collectiveReason) &&
        new Set(positive.map(check => normalize(check.reason))).size < 2) ||
        positive.some(check => check.evidence.some(quote => normalize(quote) === normalize(check.reason)))) {
      invalid(compact ? "Explique o que a evidência demonstra no confronto." :
        "Explique a relação observada em cada dimensão. Uma citação solta ou a mesma justificativa em todas não basta.");
    }
    if (reading.origem === "sondagem") {
      const unit = basis.studyUnits.find(item => item.id === basis.targetId);
      const parameter = unit?.design?.parameters?.find(item => item.parameterId === "practice_position");
      if (basis.targetKind !== "study_unit" || !unit?.content?.response ||
          !["before_explanation", "before_and_after"].includes(parameter?.value)) {
        invalid("Só uma tentativa deliberada antes da explicação admite sondagem. Confira a aplicação e onde ocorre a retomada.");
      }
    }
  }
}

const exact = (value, required, optional = []) => value && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value)) && required.every(key => Object.hasOwn(value, key)) &&
  Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const boundedEvidence = (value, count, max) => Array.isArray(value) && value.length >= 1 && value.length <= count &&
  value.every(quote => bounded(quote, max));

export function prepareLearnerReport(value, comparison, reading, basis) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Informe o parecer do confronto.");
  if (Object.hasOwn(value, "summary") || Object.hasOwn(value, "checks")) {
    const report = normalizeCourseContentInspectionReport(value);
    validateLearnerReport(report, comparison, reading, basis);
    report.summary = comparison + "\n" + report.summary;
    if ([...report.summary].length > 2000) invalid("Reduza o resumo e o confronto a 2.000 caracteres no total.");
    return report;
  }
  validateComparison(comparison, reading);
  if (!/\p{L}/u.test(normalize(comparison).replace(normalize(reading.trecho), ""))) {
    invalid("Explique o que o confronto revelou além de citar o trecho.");
  }
  const { outcome } = value;
  const positive = outcome === "consistent";
  const scope = pedagogicalAuditScopes(basis);
  if (!scope || !containsText(scope.visible, normalize(reading.trecho))) {
    throw Object.assign(new TypeError("Localize apenas o trecho da leitura na apresentação atual do alvo."),
      { code: "invalid_pedagogical_audit" });
  }
  const presented = [...scope.visible, ...scope.material];
  let findings = [];
  if (positive) {
    if (!exact(value, ["outcome", "verified"], ["evidence"]) || value.verified !== true ||
        (Object.hasOwn(value, "evidence") && (!boundedEvidence(value.evidence, 6, 500) ||
          !value.evidence.every(quote => containsText(presented, normalize(quote)))))) {
      invalid("Para declarar consistência, envie verified:true após conferir todos os critérios e ramos aplicáveis.");
    }
  } else if (outcome === "needs_attention" && exact(value, ["outcome", "findings"]) &&
      Array.isArray(value.findings) && value.findings.length >= 1 && value.findings.length <= 20 && value.findings.every(item =>
        exact(item, ["dimension", "reason"], ["evidence"]) && PEDAGOGICAL_AUDIT_DIMENSIONS.includes(item.dimension) &&
        bounded(item.reason, 600) && /\p{L}/u.test(item.reason) && (!Object.hasOwn(item, "evidence") ||
          boundedEvidence(item.evidence, 2, 150) && item.evidence.every(quote => containsText(presented, normalize(quote)))))) {
    findings = value.findings;
  } else {
    invalid("Registre de um a vinte achados com dimensão, problema e, se útil, trechos da base salva.");
  }
  const evidence = value.evidence ?? [reading.trecho];
  const hasPractice = basis.studyUnits.some(unit =>
    (basis.targetKind !== "study_unit" || unit.id === basis.targetId) && unit.content?.response);
  if (positive && hasPractice && !value.evidence) {
    invalid("Em evidence, cite a tarefa e o retorno da mesma prática. Para a Explicação, inclua também o ensino no capítulo.");
  }
  // A persistência exige seis dimensões. Um parecer por achados deixa
  // pendente o julgamento das demais, sem aprová-las por omissão.
  const checks = PEDAGOGICAL_AUDIT_DIMENSIONS.map(dimension => {
    const issue = findings.find(item => item.dimension === dimension);
    const inapplicable = !hasPractice && ["evidence", "feedback"].includes(dimension) && !issue;
    return { dimension, result: inapplicable ? "not_applicable" : positive ? "sufficient" : "insufficient",
      reason: inapplicable ? "O recorte do alvo não contém prática." : positive ? collectiveReason :
        issue?.reason ?? "Verificação pendente diante dos achados registrados.",
      evidence: issue?.evidence ?? evidence };
  });
  const report = { outcome, summary: comparison, checks, findings: findings.map(item =>
    `${item.dimension}: ${item.reason}${item.evidence ? " — “" + item.evidence.join("”; “") + "”" : ""}`) };
  validateReport(report, reading, basis, true);
  return report;
}

// O índice vem de um só instantâneo do servidor. reviewed exige que o
// parecer atual seja o vinculado pelo registro transacional àquela leitura.
export function learnerPassState(snapshot) {
  const targets = snapshot?.targets;
  const ids = new Set();
  if (!Array.isArray(targets) || typeof snapshot.structureComplete !== "boolean") invalid("Índice de revisão incompleto.");
  for (const [index, item] of targets.entries()) {
    const key = item.targetKind + ":" + item.targetId;
    if (ids.has(key) || !["study_unit", "microsequence_explanation"].includes(item.targetKind) ||
        !item.targetId || item.ordinal !== index + 1 || !digest.test(item.pathHash) || !digest.test(item.basisHash) ||
        [item.inScope, item.reviewed, item.failed].some(value => typeof value !== "boolean") ||
        item.reviewed && item.failed || (item.reviewed || item.failed) && !item.reading) {
      invalid("O índice de revisão contém um alvo repetido, ausente ou incompatível com a leitura.");
    }
    if (item.reading) checkReading(item.reading);
    ids.add(key);
  }
  const scope = targets.filter(item => item.inScope);
  const failed = scope.find(item => item.failed);
  const unread = scope.find(item => !item.reading);
  const pending = scope.find(item => !item.reviewed);
  const target = failed ?? unread ?? pending;
  const assembled = snapshot.structureComplete && scope.some(item => item.targetKind === "study_unit");
  const status = {
    etapa: failed ? "correcao" : unread ? "leitura" : pending ? "confronto" : assembled ? "concluida" : "montagem",
    estruturaCompleta: assembled, esperados: scope.length, leituras: scope.filter(item => item.reading).length,
    revisados: scope.filter(item => item.reviewed).length, falhas: scope.filter(item => item.failed).length,
    pendentesForaDoRecorte: targets.filter(item => !item.inScope && !item.reviewed).length,
    ...(target ? { posicao: target.ordinal } : {}), contexto: "segunda leitura no mesmo contexto"
  };
  return { status, target };
}
