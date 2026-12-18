import { RESOURCE_PACKAGE_REGISTRY } from "../resources/packages/index.js";
import { inspectBpmnSemantics } from "../resources/packages/bpmn-process/semantics.js";
import { learnerBlockText } from "./courseLearnerView.js";
import { inspectCourseAudioReadiness } from "./courseMedia.js";
import { CONTEXTUAL_STUDY_TOOLS } from "../resources/studySupport.js";
import { responseAuthoredFeedback, responseFeedbackStates, responseFeedbackMessages, responseDefaultFeedback } from "../resources/sdk/responseFeedback.js";

const LEGACY_PEDAGOGICAL_AUDIT_DIMENSIONS = Object.freeze([
  "alignment", "evidence", "representation", "feedback", "sufficiency"
]);
export const PEDAGOGICAL_AUDIT_DIMENSIONS = Object.freeze([...LEGACY_PEDAGOGICAL_AUDIT_DIMENSIONS, "configuration"]);
export function hasCurrentPedagogicalAudit(checks) {
  return Array.isArray(checks) && checks.length === PEDAGOGICAL_AUDIT_DIMENSIONS.length &&
    PEDAGOGICAL_AUDIT_DIMENSIONS.every(dimension => checks.some(check => check?.dimension === dimension));
}
const comparable = value => String(value ?? "").normalize("NFC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("pt-BR");
const folded = value => comparable(value).normalize("NFD").replace(/\p{M}/gu, "");
const explanatoryOperation = value => /\b(?:compar|calcul|justific|relacion|explic|infer|interpret|analis|transform)|\breconstru\w*\b.*\b(?:cadeia|sequencia|procedimento|processo)\b/u.test(folded(value));
const genericFeedback = value => /^(?:corret[oa]|incorret[oa]|cert[oa]|errad[oa]|resposta\s+(?:in)?correta|isso\s+mesmo|boa\s+tentativa|tente\s+novamente)[.!?…\s]*$/iu.test(comparable(value));

// Uma troca desloca pelo menos dois itens. Se dois itens só têm rótulos ou não
// têm retorno, trocá-los produz um erro sem ajuda, mesmo que outro item tenha
// boa explicação. Não se exige retorno em todos os itens. O comentário geral
// pós-acerto não é mostrado nessa tentativa; não pode encobrir esse estado.
function unexplainedOrderingError(response) {
  if (response?.package !== "aralearn.response.ordering") return null;
  const targets = response.data?.targets ?? [];
  const defaultWrong = comparable(responseDefaultFeedback(response.package, "wrong"));
  const unsupported = targets.map((target, index) => ({ target, index })).filter(({ target }) =>
    typeof target.feedback !== "string" || !target.feedback.trim() || genericFeedback(target.feedback) ||
    comparable(target.feedback) === defaultWrong);
  if (unsupported.length < 2) return null;
  const [left, right] = unsupported;
  const order = targets.map(target => target.id);
  [order[left.index], order[right.index]] = [order[right.index], order[left.index]];
  const wrongIds = [left.target.id, right.target.id];
  return { order, wrongIds, messages: responseFeedbackMessages(response.package, response.data, "wrong", { wrongIds }) };
}
const controlText = value => [...value].some(character => {
  const code = character.codePointAt(0);
  return code < 32 && ![9, 10, 13].includes(code) || code === 127;
});
const text = (instance, slot) => {
  try { return RESOURCE_PACKAGE_REGISTRY.accessibleText(instance, slot).trim(); }
  catch { return ""; }
};
const plain = value => Boolean(value) && typeof value === "object" && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

const calculationOperation = value =>
  /\b(?:calcul|somar|somando|subtra|multiplic|divid|divis|potenc|raiz|porcent|percentu)\w*/u.test(folded(value));

// O material que o aluno vê (conteúdos, resposta, feedback e passagens citadas)
// nunca se confunde com a declaração de autoria (plano, aplicação, objetivo).
function citationStrings(citations) {
  return (Array.isArray(citations) ? citations : [])
    .flatMap(citation => strings(citation?.links ?? []));
}

// Apoios/ferramentas declarados no conteúdo apresentado (ex.: calculadora).
function supportLabels(content) {
  try { return RESOURCE_PACKAGE_REGISTRY.listStudyTools(content).map(({ label }) => label).filter(Boolean); }
  catch { return []; }
}

// Apoios disponíveis no Estudo que a autoria não declarou no conteúdo. A lista
// de ferramentas contextuais vem da mesma fonte de dados da UI de Estudo.
function hostSupportLabels(content) {
  const declared = new Set((content?.content ?? []).map(instance => `${instance?.package}@${instance?.version}`));
  return CONTEXTUAL_STUDY_TOOLS.flatMap(({ package: packageId, version }) => {
    if (declared.has(`${packageId}@${version}`)) return [];
    const definition = RESOURCE_PACKAGE_REGISTRY.get(packageId, version);
    const label = definition?.manifest?.tool?.label ?? definition?.manifest?.label;
    return label ? [label] : [];
  });
}

// Folhas que o envelope guarda para avaliar: não demonstram a apresentação. Em
// lacuna por escolha os distratores podem aparecer como opções, mas isolados são
// insuficientes como prova de ensino; a projeção acessível do pacote decide o
// que aparece. Usado só no fallback de conteúdo/retorno sem projeção.
const NON_PRESENTED_KEYS = new Set(["answer", "acceptedAnswers", "distractors", "answerIds",
  "id", "targetInstanceId", "targetPath", "misconceptionId"]);

// Percorre os campos de dados descartando as folhas de avaliação.
function presentedDataStrings(value) {
  if (typeof value === "string") return value.trim() ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(presentedDataStrings);
  if (plain(value)) return Object.entries(value)
    .filter(([key]) => !NON_PRESENTED_KEYS.has(key))
    .flatMap(([, child]) => presentedDataStrings(child));
  return [];
}

// Texto que o aluno efetivamente lê numa instância: a projeção acessível do
// pacote e, sem ela, os campos de dados sem as folhas de avaliação.
function presentedInstance(instance, slot) {
  if (!plain(instance)) return [];
  const accessible = text(instance, slot);
  if (accessible) return [accessible];
  return presentedDataStrings(instance?.data ?? {});
}

// Projeção acessível estrita da resposta: sem projeção, nada é presumido
// apresentado — enums de controle (modo, critério, kind, modo de resposta) não
// podem entrar como material.
function projectedResponse(response) {
  if (!plain(response)) return [];
  const accessible = text(response, "response");
  return accessible ? [accessible] : [];
}

// Retorno autoral declarado na própria prática, com escopo e condição de exibição.
// A lista vem da mesma fonte que o renderer usa: o material apresentado e o juízo
// de feedback não divergem do que o estudante pode ler.
function authoredResponseFeedback(response) {
  return responseAuthoredFeedback(response?.package, plain(response?.data) ? response.data : {});
}

function responseReturns(response) {
  return [...new Set(authoredResponseFeedback(response).map(({ text }) => text))];
}

// A ordenação apresenta os próprios alvos como valores reordenáveis. A
// projeção semântica os oculta para evitar gabaritos, mas o renderer os mostra.
// Só recupere esses labels depois que a relação completa provar que cada
// resposta ocorre uma vez no campo e materializa um controle visível. Nenhum
// id, metadado ou valor solto de target entra no material apresentado.
function presentedOrderingLabels(studyUnit) {
  if (!plain(studyUnit) || studyUnit.response?.package !== "aralearn.response.ordering") return [];
  const targets = studyUnit.response?.data?.targets;
  if (!Array.isArray(targets) || targets.length === 0) return [];
  try {
    if (RESOURCE_PACKAGE_REGISTRY.validateStudyUnitRelations(studyUnit).length) return [];
    const instances = new Map((studyUnit.content ?? []).filter(plain).map(instance => [instance.id, instance]));
    return [...new Set(targets.map(target => {
      const instance = instances.get(target?.targetInstanceId);
      if (!plain(instance)) return "";
      const field = String(target?.targetPath ?? "").split(":", 1)[0].trim();
      return field && typeof target?.answer === "string"
        ? RESOURCE_PACKAGE_REGISTRY.practiceValueLabel(instance, field, target.answer).trim()
        : "";
    }).filter(Boolean))];
  } catch { return []; }
}

// Resposta apresentada: pergunta e itens pela projeção acessível do pacote mais
// os retornos por alternativa.
function presentedResponse(response) {
  return [...projectedResponse(response), ...responseReturns(response)];
}

// Apresentação de uma unidade: conteúdo já preparado (lacunas ainda ocultas),
// resposta e retornos.
function presentedStudyUnit(content) {
  if (!plain(content)) return [];
  let visible;
  try { visible = RESOURCE_PACKAGE_REGISTRY.prepareStudyUnitForSemantics(content); }
  catch { visible = content; }
  return [
    ...(Array.isArray(visible?.content) ? visible.content : []).flatMap(instance => presentedInstance(instance, "content")),
    ...(visible?.response ? presentedResponse(visible.response) : []),
    ...(Array.isArray(visible?.feedback) ? visible.feedback : []).flatMap(instance => presentedInstance(instance, "feedback")),
    ...presentedOrderingLabels(content)
  ];
}

// Apresentação da Explicação compartilhada: alvo próprio, mas ainda assim
// delimitado ao texto apresentado (a prosa, não o envelope dos recursos).
function presentedExplanation(explanation) {
  if (!plain(explanation)) return [];
  return ["content", "feedback"].flatMap(slot =>
    (Array.isArray(explanation[slot]) ? explanation[slot] : []).flatMap(instance => presentedInstance(instance, slot)));
}

// Escopo de evidência da leitura positiva: o texto do próprio alvo apresentado.
// Títulos identificam; plano, declaração de autoria e a Explicação compartilhada
// (alvo próprio) não demonstram a apresentação. Sem forma canônica de base,
// devolve null e a leitura antiga permanece válida.
export function pedagogicalAuditScopes(basis) {
  if (!plain(basis)) return null;
  const units = Array.isArray(basis.studyUnits) ? basis.studyUnits : null;
  const microsequence = plain(basis.microsequence) ? basis.microsequence : null;
  if (units === null && microsequence === null) return null;
  const targetKind = basis.targetKind;
  const targetId = basis.targetId;
  const explanation = microsequence?.explanation;
  const unitMaterial = unit => (plain(unit) ? presentedStudyUnit(unit.content ?? {}) : []);
  // material = o texto apresentado neste alvo (conteúdo, resposta, feedback).
  // identity = títulos do foco, da Explicação e das Unidades: identificam.
  const material = targetKind === "microsequence_explanation"
    ? [...presentedExplanation(explanation), ...(units ?? []).flatMap(unitMaterial)]
    : targetKind === "study_unit"
      ? (units ?? []).filter(unit => unit?.id === targetId).flatMap(unitMaterial)
      : [];
  const identity = [
    ...(typeof microsequence?.title === "string" ? [microsequence.title] : []),
    ...(typeof explanation?.title === "string" ? [explanation.title] : []),
    ...(units ?? []).map(unit => (unit?.content?.title ?? unit?.title ?? null)).filter(title => typeof title === "string")
  ];
  const passages = [...material, ...identity,
    ...citationStrings((basis.citations ?? []).filter(citation => citation?.targetKind === targetKind))]
    .filter(value => typeof value === "string" && value.trim()).map(comparable);
  return { material: material.map(comparable), own: passages };
}

// Dimensões que julgam o que o aluno lê exigem evidência do material do alvo;
// títulos sozinhos (identidade) não demonstram suficiência nem continuidade.
const CONTENT_JUDGMENT_DIMENSIONS = new Set(["alignment", "evidence", "representation", "feedback", "sufficiency"]);

// The server verifies contradictions it can observe. The report below is input
// for a separate semantic review, not a score or a certification of learning.
export function inspectPedagogicalEvidence({ content, practices = [], requirements = [], objective = "", heading = "" }) {
  const issues = inspectCourseAudioReadiness(content);
  const add = (code, path, message) => issues.push({ code, path, message });
  let studentContent = [];
  try {
    const visible = RESOURCE_PACKAGE_REGISTRY.prepareStudyUnitForSemantics(content);
    studentContent = (visible?.content ?? []).map(instance => ({ component: instance.package,
      text: learnerBlockText(instance) }));
    studentContent.push(...presentedOrderingLabels(content).map(value => ({
      component: content.response.package, text: value
    })));
  } catch {
    add("pedagogical_student_view_unavailable", "content", "Não foi possível reconstruir o enunciado com as respostas ocultas. Corrija os alvos antes da inspeção.");
  }
  const response = content?.response;
  const feedback = (content?.feedback ?? []).map(instance => text(instance, "feedback")).filter(Boolean);
  if (practices.length && !response) add("pedagogical_evidence_without_response", "response",
    "O requisito declarado não possui resposta observável nesta unidade.");
  practices.forEach((practice, index) => {
    if (!requirements.some(requirement => requirement.id === practice.evidenceRequirementId)) {
      add("pedagogical_requirement_missing", `practices[${index}]`, "A prática referencia um requisito ausente do plano.");
    }
  });
  const data = response?.data ?? {};
  const feedbackTexts = [...feedback, ...authoredResponseFeedback(response).map(({ text }) => text)];
  const operationTexts = practices.map(practice => practice.invariantTaskOperation).filter(Boolean);
  const requiresExplanatoryFeedback = operationTexts.some(explanatoryOperation);
  const unexplainedOrder = unexplainedOrderingError(response);
  if (requiresExplanatoryFeedback && unexplainedOrder) {
    add("pedagogical_ordering_error_unexplained", "response.data.targets",
      "Há uma ordem errada possível cujo retorno só contém rótulos, sem ajudar a compreender a relação ou o procedimento. O comentário geral após o acerto não cobre essa tentativa; confira o contraexemplo em feedbackAssessment.");
  }
  const optionFeedback = (data.options ?? []).map(option => option.feedback).filter(value => typeof value === "string");
  const genericOptionFeedback = optionFeedback.some(genericFeedback);
  const onlyGenericFeedback = feedbackTexts.length > 0 && feedbackTexts.every(genericFeedback);
  if (response && requiresExplanatoryFeedback && onlyGenericFeedback) {
    add("pedagogical_feedback_non_explanatory", "feedback",
      "A operação declarada exige relação ou procedimento; um rótulo de acerto, erro ou tentativa não explica a resposta nem ajuda a superar o erro.");
  }
  if (response && feedbackTexts.some(value =>
    /(?:^|[.!?]\s+)(?:critério de revisão\b|conteúdo salvo sem revisão autoral\b|accessibleText\b|a operação-alvo da tarefa é(?:\s|$))/iu.test(value))) {
    add("pedagogical_editorial_feedback", "feedback",
      "O retorno contém orientação editorial, mesmo que também explique a resposta. Retire o texto de bastidor e preserve a explicação do erro plausível ao estudante.");
  }
  const completeOptionFeedback = response?.package === "aralearn.response.choice" && data.options?.length > 0 &&
    data.options.every(option => typeof option.feedback === "string" && option.feedback.trim());
  if (response && !feedback.length && !completeOptionFeedback) add("pedagogical_feedback_missing", "feedback",
    "A prática precisa explicar a resposta e ajudar a superar erros, também sem conexão.");
  const options = (data.options ?? []).map(option => option.text ?? option.code ?? "");
  if (response?.package === "aralearn.response.choice" &&
      new Set(options.map(comparable)).size !== options.length) {
    add("pedagogical_duplicate_alternatives", "response.data.options", "Há alternativas visivelmente equivalentes; diferencie as decisões oferecidas.");
  }
  const targets = [];
  for (const [index, blank] of (data.blanks ?? []).entries()) {
    const instance = (content?.content ?? []).find(item => item.id === blank.targetInstanceId);
    const path = blank.targetPath.split(":", 1)[0];
    const compareAnswer = value => {
      const normalized = RESOURCE_PACKAGE_REGISTRY.normalizePracticeValue(instance, path, value);
      return ["aralearn.resource.code", "aralearn.resource.terminal_session"].includes(instance?.package)
        ? normalized : comparable(normalized);
    };
    const accepted = new Set([blank.answer, ...(blank.acceptedAnswers ?? [])].map(compareAnswer));
    if ((blank.distractors ?? []).some(value => accepted.has(compareAnswer(value)))) {
      add("pedagogical_ambiguous_gap", `response.data.blanks[${index}].distractors`,
        "Um distrator também é uma resposta aceita para esta lacuna.");
    }
    const target = instance && RESOURCE_PACKAGE_REGISTRY.practiceTargets(instance)
      .find(item => item.path === path);
    const visibleText = [heading, content.title, [data.prompt ?? "", ...studentContent.map(item => item.text)].join(" ")];
    targets.push({ label: target?.label ?? "Alvo ausente", component: instance?.package,
      path: blank.targetPath, answer: blank.answer, alternatives: [blank.answer, ...(blank.distractors ?? [])],
      answerAppearsInStudentText: [blank.answer, ...(blank.acceptedAnswers ?? [])]
        .some(answer => comparable(answer) && visibleText.some(value => comparable(value).includes(comparable(answer)))) });
  }
  return { issues, observation: {
    objective, title: content?.title ?? "", requirements: practices.map(practice => {
      const requirement = requirements.find(item => item.id === practice.evidenceRequirementId);
      return requirement ? { statement: requirement.statement, description: requirement.description ?? "",
        operation: practice.invariantTaskOperation ?? "" } : null;
    }).filter(Boolean),
    question: data.question ?? data.prompt ?? "", response: response?.package ?? null,
    selectionMode: data.selectionMode ?? null, options, correctAlternativeCount: data.answerIds?.length ?? null,
    alternatives: (data.options ?? []).map(option => ({ text: option.text ?? option.code ?? "",
      expected: (data.answerIds ?? []).includes(option.id), feedback: option.feedback ?? "" })),
    targets, studentContent, feedback, operation: operationTexts,
    feedbackAssessment: { requiresExplanatoryFeedback, genericOptionFeedback, onlyGenericFeedback,
      unexplainedOrderingError: unexplainedOrder },
    // Retorno visível por estado da prática, distinguindo o texto autoral do
    // rótulo padrão do package. É o mesmo conteúdo que o renderer exibe. Só entra
    // quando há prática: a leitura humana da auditoria tem orçamento de página e a
    // unidade de teoria não tem retorno de resposta.
    ...(response ? { feedbackStates: responseFeedbackStates(response.package, data) } : {}),
    content: (content?.content ?? []).map(instance => text(instance, "content")).filter(Boolean),
    // Início efetivo do alvo: a abertura que o aluno lê primeiro, para confrontar
    // continuidade com o contexto que só existe na Explicação compartilhada.
    inicio: studentContent[0]?.text ?? "",
    apoios: supportLabels(content),
    apoiosDoHost: hostSupportLabels(content),
    operacaoExigeCalculo: [data.question ?? data.prompt ?? "", ...operationTexts]
      .some(value => calculationOperation(String(value ?? ""))),
    review: response
      ? "É possível acertar lendo só o cabeçalho ou o título? Confira o raciocínio, as alternativas e os retornos. studentContent oculta lacunas. answerAppearsInStudentText é indício, não prova de cópia."
      : "O que o leitor já consegue entender neste ponto? Uma pergunta pode antecipar um assunto ainda por explicar."
  } };
}

function representationIssues(content, targetKind, targetId) {
  const target = `${targetKind === "study_unit" ? "Unidade" : "Explicação"} “${content?.title ?? ""}”`;
  return ["content", "feedback"].flatMap(slot => (content?.[slot] ?? []).flatMap((instance, index) => {
    if (instance.package !== "aralearn.resource.bpmn_process") return [];
    return inspectBpmnSemantics(instance.data).map(issue => ({ ...issue, targetKind, targetId,
      resourceId: instance.id, path: `${slot}[${index}].data.${issue.path}`,
      message: `${target}, ${slot === "feedback" ? "Feedback" : "Conteúdo"}, diagrama ${index + 1}: ${issue.message}` }));
  }));
}

// A focal packet is assembled by the database under the same revision/hash as
// the report. The projection makes the demanded operation and collected answer
// inspectable, without asking the model to join IDs or infer hidden feedback.
export function projectPedagogicalAudit(basis) {
  const units = basis.studyUnits.map(unit => {
    const audit = inspectPedagogicalEvidence({ content: unit.content,
      objective: basis.microsequence?.goal ?? "", heading: basis.microsequence?.title ?? "",
      practices: unit.application?.practiceApplications ?? [],
      requirements: basis.planItems.filter(item => item.kind === "evidence_requirement") });
    return { unitId: unit.id, ...audit };
  });
  // Ordem efetiva do ensino neste foco: a continuidade é julgada contra a
  // sequência real, não contra a memória do produtor.
  const percurso = basis.studyUnits.map((unit, index) => ({ unitId: unit.id,
    position: Number.isSafeInteger(unit.content?.position) ? unit.content.position : index + 1,
    title: unit.content?.title ?? "", mode: unit.application?.mode ?? unit.content?.role ?? null }));
  // Inspect only the saved target/percurso. Dependencies and citations remain
  // context; legacy-compatible materialization keeps its separate checks above.
  const representations = [
    ...(basis.targetKind === "microsequence_explanation"
      ? representationIssues(basis.microsequence?.explanation, basis.targetKind, basis.targetId) : []),
    ...basis.studyUnits.filter(unit => basis.targetKind === "microsequence_explanation" || unit.id === basis.targetId)
      .flatMap(unit => representationIssues(unit.content, "study_unit", unit.id))
  ];
  // A instrução é compartilhada pelo foco, inclusive pela consulta que acompanha as unidades.
  const practice = units.some(unit => unit.observation.response)
    ? "Na prática, confronte tarefa, operação e evidência. Em practiceApplications, oportunidade descreve o caso, invariantTaskOperation indica o alvo e variedDimensions registra a variação declarada. Julgue o que a resposta permite distinguir, inclusive nas lacunas e alternativas em conjunto. Em feedbackStates, confira cada rota e se o retorno explica o erro plausível. author indica o texto autoral e default o do componente. A condição não prova exibição. Confira operacaoExigeCalculo e os recursos disponíveis em apoios e apoiosDoHost. Na sondagem, verifique pré-requisitos e retomada posterior. "
    : "";
  return { basis, units, percurso, representationIssues: representations, instruction:
    "Faça uma leitura crítica na ordem de percurso. Compare o objetivo e o que o público sabia com o material apresentado neste alvo. Em inicio e nas transições, localize a primeira inferência que exige adivinhação. Se duas interpretações plausíveis mudam a conclusão, explique o efeito em sufficiency ou representation. Preserve perguntas exploratórias compreensíveis. " +
    "Em cada sufficient, cite uma passagem relevante que o aluno vê no alvo. Título, metadados, plano e rascunhos vazios não demonstram ensino. A consulta em basis.microsequence.explanation tem alvo próprio. Confira se ajuda a esclarecer a dúvida. Uma remissão pode orientar a consulta, mas uma regra só disponível ali ou no retorno não fundamenta uma aplicação anterior. " +
    practice +
    "Na consulta, examine evidence, feedback e configuration nas unidades da microssequência. Em configuration, compare design com o que de fato aparece no texto e na ordem do ensino, incluindo formas, oportunidades, variação e posição da prática. Julgue as escolhas automáticas no contexto, sem forçar alternância, formatos ou prática extra. Fixações e condições de pesquisa devem ser preservadas. Use not_applicable só quando o critério não se aplica. Realização relevante sem demonstração exige insufficient. " +
    "Em citations, verifique cada ocorrência com as âncoras selecionadas no mesmo vínculo. Não presuma correspondência pela ordem. Se houver só a página, confira a passagem na fonte ou registre a verificação pendente. Distinga falta de suporte de fonte ausente. Divergência ou suporte não demonstrado impedem declarar consistência. " +
    "Insuficiência exige needs_attention, pendência em findings, correção e nova inspeção. consistent exige findings vazio. Registre apenas a cobertura observada. A inspeção não comprova aprendizagem." };
}

export function requirePedagogicalAuditConsistency(report, basis) {
  if (!hasCurrentPedagogicalAudit(report.checks)) {
    throw Object.assign(new TypeError("Novos pareceres precisam avaliar também configuration: a realização observável da configuração aplicada."),
      { code: "pedagogical_audit_configuration_required" });
  }
  const audit = projectPedagogicalAudit(basis);
  const units = basis.targetKind === "study_unit" ? audit.units.filter(unit => unit.unitId === basis.targetId) : audit.units;
  if (report.outcome === "consistent" && audit.representationIssues.length) {
    throw Object.assign(new TypeError(`Há inconsistências BPMN no alvo inspecionado. ${audit.representationIssues[0].message} Consulte representationIssues na auditoria, registre as insuficiências e corrija antes de declarar consistência.`),
      { code: "pedagogical_audit_contradiction", issues: audit.representationIssues });
  }
  if (report.outcome === "consistent" && units.some(unit => unit.issues.length)) {
    throw Object.assign(new TypeError("Há contradições objetivas na prática. Registre as insuficiências e corrija antes de declarar consistência."),
      { code: "pedagogical_audit_contradiction", issues: units.flatMap(unit => unit.issues) });
  }
  if (report.outcome === "consistent" && basis.studyUnits.some(unit =>
      (basis.targetKind !== "study_unit" || unit.id === basis.targetId) && unit.application == null)) {
    throw Object.assign(new TypeError("A base de aplicação instrucional está ausente. Verifique ou reaplique as escolhas sobre o conteúdo atual antes de declarar consistência."),
      { code: "pedagogical_audit_unapplied_design" });
  }
  const hasPractice = basis.studyUnits.some(unit => (basis.targetKind !== "study_unit" || unit.id === basis.targetId) && unit.content?.response);
  if (report.checks.some(check => check.result === "not_applicable" &&
      (["alignment", "representation", "sufficiency"].includes(check.dimension) ||
        hasPractice && ["evidence", "feedback"].includes(check.dimension)))) {
    throw Object.assign(new TypeError("Alinhamento, representação e suficiência sempre precisam de julgamento; com prática, examine também evidência e feedback."),
      { code: "pedagogical_audit_not_applicable" });
  }
}

function strings(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}

export function normalizePedagogicalAudit(checks, basis = null, { allowLegacy = false } = {}) {
  const fail = message => { throw Object.assign(new TypeError(message), { code: "invalid_pedagogical_audit" }); };
  const dimensions = allowLegacy && checks?.length === LEGACY_PEDAGOGICAL_AUDIT_DIMENSIONS.length
    ? LEGACY_PEDAGOGICAL_AUDIT_DIMENSIONS : PEDAGOGICAL_AUDIT_DIMENSIONS;
  if (!Array.isArray(checks) || checks.length !== dimensions.length ||
      new Set(checks.map(check => check?.dimension)).size !== checks.length) {
    fail("A inspeção deve examinar alinhamento, evidência, representação, feedback, suficiência e realização da configuração.");
  }
  const passages = basis === null ? null : strings(basis).map(comparable);
  const scopes = basis === null ? null : pedagogicalAuditScopes(basis);
  const cites = (scope, check) => !scope.length ||
    check.evidence.some(quote => scope.some(passage => passage.includes(comparable(quote))));
  const citesOwnMaterial = check => !scopes ||
    cites(CONTENT_JUDGMENT_DIMENSIONS.has(check.dimension) && scopes.material.length
      ? scopes.material : scopes.own, check);
  return checks.map(check => {
    if (!check || typeof check !== "object" || Object.keys(check).sort().join() !== "dimension,evidence,reason,result" ||
        !dimensions.includes(check.dimension) || !["sufficient", "insufficient", "not_applicable"].includes(check.result) ||
        typeof check.reason !== "string" || !check.reason.trim() || [...check.reason].length > 1000 || controlText(check.reason) ||
        !Array.isArray(check.evidence) || check.evidence.length < 1 || check.evidence.length > 6 ||
        check.evidence.some(quote => typeof quote !== "string" || !quote.trim() || [...quote].length > 500 || controlText(quote))) {
      fail("Cada dimensão precisa de julgamento, justificativa e trechos observados na base salva.");
    }
    if (passages && check.evidence.some(quote => !passages.some(passage => passage.includes(comparable(quote))))) {
      fail(`A evidência de ${check.dimension} não foi encontrada na base inspecionada.`);
    }
    // Julgamento positivo precisa de apresentação observada: a declaração, o plano
    // e a Explicação compartilhada não substituem o material do próprio alvo.
    if (scopes && check.result === "sufficient" && !citesOwnMaterial(check)) {
      fail(`A evidência de ${check.dimension} precisa citar o material apresentado ao aluno neste alvo: o texto que ele lê (conteúdo, pergunta, alternativas, retornos). Títulos de Unidade, nome/versão de pacote, metadados de componente, o plano e a Explicação compartilhada não demonstram a apresentação, e a Explicação tem alvo próprio.`);
    }
    return structuredClone(check);
  });
}
