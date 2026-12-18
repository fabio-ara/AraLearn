import { isCourseContentInspectionSatisfied } from "./courseContentInspection.js";
import { normalizePedagogicalAudit, requirePedagogicalAuditConsistency } from "./coursePedagogicalAudit.js";

const origins = new Set(["tela", "percurso", "pre_requisito", "sondagem", "lacuna"]);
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
export function validateLearnerReading(reading, target, targets, view, priorView = null, audience = null) {
  checkReading(reading);
  const teaching = screen => [screen.conteudo.map(({ texto, enunciado, formula }) => [texto, enunciado, formula]),
    screen.atividade?.pergunta, screen.atividade?.enunciado];
  // Texto visível pode dar uma pista sem constituir ensino da regra.
  const visible = screen => [screen.cabecalho, screen.titulo, teaching(screen), screen.atividade?.instrucao,
    screen.atividade?.alternativas,
    screen.atividade?.ordemInicial, screen.atividade?.lacunas];
  if (view.limitations.length || !containsText(visible(view.screen), normalize(reading.trecho))) {
    invalid("Localize o trecho na tela desta leitura. Uma projeção incompleta exige verificação antes de prosseguir.");
  }
  if (reading.origem === "pre_requisito") {
    if (!reading.apoio || !containsText(audience, normalize(reading.apoio))) {
      invalid("Em apoio cite o repertório explicitamente previsto para o público do curso.");
    }
  } else if (reading.origem === "percurso" || reading.origem === "tela" && view.screen.atividade) {
    const source = reading.origem === "percurso" ? priorView : view;
    if (!reading.apoio || !source || source.limitations.length ||
        !containsText(teaching(source.screen), normalize(reading.apoio))) {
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
  if (targets.some(item => item !== target && item.reading &&
      normalize(item.reading.interpretacao) === normalize(reading.interpretacao) &&
      normalize(item.reading.premissa) === normalize(reading.premissa))) {
    invalid("Essa interpretação e a mesma premissa já foram registradas em outro alvo. Identifique a relação específica desta tela.");
  }
}

export function validateLearnerReport(report, comparison, reading, basis) {
  checkReading(reading);
  if (!bounded(comparison, 600) || !normalize(comparison).includes(normalize(reading.trecho)) ||
      [reading.trecho, reading.interpretacao, reading.premissa].some(text => normalize(comparison) === normalize(text))) {
    invalid("No confronto, cite o trecho da leitura e explique o que a comparação com a solução e os retornos revelou.");
  }
  report.checks = normalizePedagogicalAudit(report.checks, basis);
  requirePedagogicalAuditConsistency(report, basis);
  if (report.outcome === "consistent") {
    if (!isCourseContentInspectionSatisfied({ state: "current", report }) || reading.origem === "lacuna") {
      invalid("Uma lacuna identificada exige registrar a dificuldade e corrigir sua origem antes de concluir.");
    }
    const positive = report.checks.filter(check => check.result === "sufficient");
    if (new Set(positive.map(check => normalize(check.reason))).size < 2 ||
        positive.some(check => check.evidence.some(quote => normalize(quote) === normalize(check.reason)))) {
      invalid("Explique a relação observada em cada dimensão. Uma citação solta ou a mesma justificativa em todas não basta.");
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
