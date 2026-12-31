import { CHATGPT_AUTHORING_BUDGET } from "./courseAuthoringBudgets.js";
import { shareLearnerPassDesigns } from "./courseHumanAuditContext.js";
import { EDITORIAL_REVIEW_GUIDANCE } from "./courseKnowledge.js";
import { learnerPassState, prepareLearnerReport, validateLearnerReading } from "../aralearn/runtime/domain/courseLearnerPass.js";
import { projectLearnerView } from "../aralearn/runtime/domain/courseLearnerView.js";
import { canonicalAuthoringValue } from "../aralearn/runtime/domain/courseAuthoringBasis.js";
import { normalizeCourseContentInspection } from "../aralearn/runtime/domain/courseContentInspection.js";
import { PEDAGOGICAL_AUDIT_DIMENSIONS, projectPedagogicalAudit, representationCommitmentIssues } from "../aralearn/runtime/domain/coursePedagogicalAudit.js";
import { openHumanReadContinuation, paginateHumanReadContext, prepareHumanReadContextLiteral, encodeHumanReadContinuation, decodeHumanReadContinuation } from "./courseHumanReadContext.js";
import { presentPersistedHumanRead } from "./coursePreparedHumanRead.js";
import { sha256Hex } from "./security.js";
import { AuthoringApiError } from "./errors.js";

function readingGuide(screen, isReference) {
  const focus = isReference
    ? "Comece por esta consulta sem usar as unidades. O que se pode generalizar e em que condições? Explique com uma passagem do capítulo. Que passo ficou sem apoio?"
    : screen.atividade
      ? "Com a Explicação fechada, resolva e justifique antes de ver a resposta. Os dados permitem outra solução? Basta copiar ou inverter uma pista do título ou das opções? Distinga valor e formato se pertinente."
      : "Com a Explicação fechada, explique o que aprendeu e por quê. Onde precisou adivinhar um referente ou uma premissa? Se couber, imagine outra situação com os mesmos dados.";
  return focus + " Registre sua leitura inicial em interpretacao, inclusive a dúvida ou duas leituras que mudem a resposta. " +
    "Use registrar_inspecao com referencia (copie sem editar) e leitura. Envie trecho literal (até 300 caracteres), interpretacao e premissa (até 600 cada) e origem. " +
    (isReference
      ? "Use tela para o que o próprio capítulo ensina. "
      : "Em tela com atividade, cite a regra em apoio. Em percurso, cite o ensino em apoio e dê a posicao anterior. " +
        "Em sondagem, dê a posicao da retomada. A contagem é global e começa em 1. ") +
    "Use pre_requisito apenas para o que o mapa declara em preRequisitos e o público não contradiz. " +
    "Cite em apoio o trecho da declaração e considere suas condições. Se houver conflito, localize ensino anterior admissível ou registre lacuna. " +
    "Se faltar a premissa, use lacuna. Apoio tem até 300 caracteres.";
}

export const inspectionReportGuide = "Em parecer, envie summary não vazio, outcome (consistent, needs_attention ou human_preference_retained), " +
  "findings (até 20 pendências de 1 a 1000 caracteres) e checks. consistent exige findings vazio. " +
  "insufficient exige needs_attention, que exige pendências. Em checks, envie seis objetos com dimension, " +
  "result (sufficient, insufficient ou not_applicable), reason (1 a 1000 caracteres) e evidence (1 a 6 trechos da base de 1 a 500 caracteres cada). " +
  "Cada dimension uma vez (" + PEDAGOGICAL_AUDIT_DIMENSIONS.join(", ") + "). " +
  "Julgue sempre alignment, representation e sufficiency e, com prática, evidence e feedback. Cite a tarefa e o retorno da mesma prática nos respectivos critérios e a suficiência do capítulo nele próprio.";

const comparisonGuide = "Em registrar_inspecao, cite leitura.trecho no confronto. Compare a interpretação com a solução e cada retorno. Onde se ensinou a premissa? A fonte a sustenta? O capítulo aprofunda a teoria? Que falta faz esta frase? " +
  "Julgue os seis critérios. Em parecer use {outcome:\"consistent\",verified:true,evidence:[trechos]} ou {outcome:\"needs_attention\",findings:[{dimension,reason,evidence?}]}. " +
  "Cite tarefa e retorno da mesma prática. Na Explicação cite o capítulo. Sem prática, pode omitir evidence.";

const next = {
  leitura: "Continue preparar_revisao no mesmo recorte com percurso:true, sem auditoria. Registre a leitura de cada tela antes de avançar.",
  confronto: "Use preparar_revisao no mesmo recorte com percurso:true e auditoria:true. Confira a leitura, as rotas, a intenção, as fontes e todos os retornos.",
  correcao: "Confira a falha com preparar_revisao e percurso:true. Corrija a primeira origem com aplicar_correcoes dentro do mandato e releia. Se o bloqueio persistir sem mudança útil, pare e informe a pendência.",
  montagem: "Há conteúdo por produzir. Retome o mapa e a gravação no recorte autorizado.",
  concluida: "Informe a cobertura deste recorte e as ressalvas. Confira o escopo pedido inteiro antes de encerrar. A inspeção de IA não declara revisão humana."
};
const reject = message => { throw new AuthoringApiError(422, "invalid_course_learner_pass", message); };
const changed = () => { throw new AuthoringApiError(409, "course_ai_inspection_conflict",
  "A versão ou a etapa mudou. Retome preparar_revisao com percurso:true no mesmo recorte."); };

function scopeOf(resolved) {
  const scopeKind = resolved.microsequence ? "didactic_microsequence" : resolved.lesson ? "lesson"
    : resolved.module ? "module" : resolved.part ? "authoring_part" : "course";
  const scopeId = resolved.microsequence?.id ?? resolved.lesson?.id ?? resolved.module?.id ?? resolved.part?.id ?? null;
  return { courseId: resolved.course.id, scopeKind, scopeId };
}

async function current(input, expectedRevision) {
  const snapshot = await input.adapter.getCourseLearnerPass(input);
  if (snapshot.courseId !== input.courseId || !Number.isSafeInteger(snapshot.courseRevision) ||
      expectedRevision !== undefined && snapshot.courseRevision !== expectedRevision) changed();
  const { status, target } = learnerPassState(snapshot);
  return { snapshot, status, target, nextDecision: next[status.etapa] };
}

export async function learnerResume({ adapter, principal, resolved, deadlineAt }) {
  if (!adapter.getCourseLearnerPass) return null;
  const state = await current({ adapter, principal, ...scopeOf(resolved), deadlineAt }, resolved.course.revision);
  return state.status.esperados ? state : null;
}

// Um erro ao reler a cobertura nunca deve transformar um recibo de gravação
// confirmado em indicação de que o cliente deve escrever novamente.
export async function coverageAfterWrite({ adapter, principal, courseId, deadlineAt }) {
  if (!adapter.getCourseLearnerPass) return {};
  try {
    const { status } = await current({ adapter, principal, courseId, deadlineAt, scopeKind: "course", scopeId: null });
    return { revisaoPedagogicaDoCurso: status };
  } catch {
    return { revisaoPedagogicaDoCurso: { etapa: "pendente", cobertura: "indisponivel" } };
  }
}

async function readBasis(input, target, snapshot) {
  const { targetKind, targetId } = target;
  const request = { principal: input.principal, courseId: input.courseId, targetKind, targetId, deadlineAt: input.deadlineAt };
  const read = normalizeCourseContentInspection(await input.adapter.getCourseContentInspection(request), request);
  if (read.basisHash !== target.basisHash || read.courseRevision !== snapshot.courseRevision || !read.pedagogicalBasis) changed();
  return read;
}

// A referência só sai no fim do literal. O seletor opaco não traz o ID
// autoral do alvo. Como nas demais leituras, a referência não concede acesso.
// Cada uso resolve de novo o proprietário, o escopo e a base corrente.
async function reference(input, target, phase, revision) {
  const { principal, courseId, scopeKind, scopeId } = input;
  const payload = [courseId, scopeKind, scopeId, target.pathHash, phase, revision];
  const fingerprint = await sha256Hex(canonicalAuthoringValue([principal.actorId, payload, target.basisHash,
    phase === "confronto" ? target.reading : null]));
  return "lp." + encodeHumanReadContinuation([...payload, fingerprint]);
}

export async function prepareLearnerPass({ adapter, principal, args, resolved, deadlineAt, result, project, preparedRead }) {
  if (args.percurso !== true || args.unidades !== undefined || args.comparacao !== undefined ||
      args.resumo !== undefined || args.auditoria !== undefined && typeof args.auditoria !== "boolean") {
    reject("Use percurso:true no curso, módulo, lição, parte ou microssequência, sem triagem, comparação ou lista de unidades.");
  }
  const input = { adapter, principal, ...scopeOf(resolved), deadlineAt };
  const { target, status, snapshot, nextDecision } = await current(input, resolved.course.revision);
  const state = await openHumanReadContinuation({ course: resolved.course, args, task: "preparar_revisao",
    queryContext: { etapa: status.etapa, alvo: target?.pathHash ?? null } });
  if (state.p !== null) changed();
  const context = { revisaoPedagogica: status };
  if (!target || status.etapa === "confronto" && !args.auditoria) {
    return result(!target && status.etapa === "concluida"
      ? "A segunda leitura e a inspeção de IA cobrem todo o recorte salvo."
      : "A revisão do recorte continua pendente.", { context, nextDecision });
  }
  if (status.etapa === "leitura" && args.auditoria) reject(next.leitura);
  const { pedagogicalBasis: basis, inspection } = await readBasis(input, target, snapshot);
  let decision;
  if (status.etapa === "leitura") {
    const { screen, limitations } = projectLearnerView(basis);
    context.tela = screen;
    if (typeof basis.audience === "string" && basis.audience.trim()) context.publico = basis.audience;
    if (basis.declaredPrerequisites?.length) context.preRequisitos = basis.declaredPrerequisites;
    context.consultaFacultativa = target.targetKind === "microsequence_explanation";
    if (limitations.length) context.limitacoes = limitations;
    decision = limitations.length ? "A apresentação não pôde ser reproduzida integralmente. Mantenha a revisão pendente e informe o limite."
      : readingGuide(screen, context.consultaFacultativa);
  } else if (status.etapa === "correcao") {
    context.falha = { leitura: target.reading, parecer: inspection.report, alvo: target.targetKind === "study_unit"
      ? basis.studyUnits.find(unit => unit.id === target.targetId)?.content?.title : basis.microsequence.title };
    decision = "Repare a primeira causa dentro do mandato. Preserve decisões humanas e o que já se entendia. Confira na fonte se a revisão preserva os referentes, as hipóteses e os limites da conclusão. Releia títulos e retomadas. Alguma abreviação mudou o sentido? Deixe o parecer fora da aula. Preserve as explicações e os limites necessários. Reteste o caso, uma variação que mude a resposta e o que já funcionava. Confira os retornos e reinicie o percurso. Não repita a mesma inspeção sem progresso.";
  } else {
    context.leitura = target.reading;
    if (target.reading.origem === "sondagem") {
      const later = snapshot.targets[target.reading.posicao - 1];
      const laterBasis = (await readBasis(input, later, snapshot)).pedagogicalBasis;
      const view = projectLearnerView(laterBasis);
      // A mesma base já lida para a retomada também confere os compromissos
      // representacionais do percurso posterior, sem consulta adicional.
      const pending = representationCommitmentIssues(laterBasis);
      context.retomada = pending.length ? { ...view, pendenciasDeRepresentacao: pending } : view;
    }
    context.auditoriaPedagogica = projectPedagogicalAudit(basis);
    // The public projection removes internal IDs. Preserve equality within
    // this single audit even for requirements with identical statements.
    const requirements = basis.planItems.filter(item => item.kind === "evidence_requirement");
    for (const [index, unit] of context.auditoriaPedagogica.units.entries()) {
      const practices = basis.studyUnits[index].application?.practiceApplications ?? [];
      const positions = practices.map(p => requirements.findIndex(item => item.id === p.evidenceRequirementId) + 1).filter(Boolean);
      unit.observation.requirements.forEach((task, i) => { task.requisito = positions[i]; });
    }
    context.alvo = target.targetKind === "study_unit" ? { unidade: basis.studyUnits.findIndex(unit => unit.id === target.targetId) + 1 }
      : { consulta: true };
    decision = EDITORIAL_REVIEW_GUIDANCE + " " + comparisonGuide;
    if (target.reading.origem === "pre_requisito") decision += " O público confirma a premissa? Se contradiz o mapa, registre a lacuna.";
  }
  const literal = shareLearnerPassDesigns(project(context));
  if (preparedRead && (preparedRead.stamp.revision !== snapshot.courseRevision ||
      preparedRead.stamp.courseId !== snapshot.courseId)) changed();
  // The app assembles the entire review before sending it to the model.
  // Avoid a round trip per MCP fragment when it fits the same result limit,
  // reserving one context window for guidance, the reference and envelope.
  const inline = principal.authenticationKind === "application" && preparedRead && args.continuacao === undefined &&
    new TextEncoder().encode(JSON.stringify(literal)).byteLength <=
      CHATGPT_AUTHORING_BUDGET.resultBytes - CHATGPT_AUTHORING_BUDGET.contextBytes;
  const page = inline ? { ...literal, continuacao: null, temMais: false }
    : await paginateHumanReadContext(literal, { state });
  const message = status.etapa === "leitura" ? "Abri a tela salva antes da resposta." :
    status.etapa === "correcao" ? "Há uma dificuldade registrada." : "Abri a leitura registrada e a base de confronto.";
  const instruction = page.temMais ? "Reúna todos os fragmentos na ordem com continuacao antes de registrar." : decision;
  const finalReference = !context.limitacoes && status.etapa !== "correcao" && (!page.temMais || preparedRead)
    ? await reference(input, target, status.etapa, snapshot.courseRevision) : null;
  if (page.fragmento && preparedRead) {
    return presentPersistedHumanRead({ adapter, principal, preparedRead, deadlineAt, state,
      prepared: await prepareHumanReadContextLiteral(literal), envelope: result(message, { nextDecision: instruction }),
      finalNextDecision: decision, finalReference });
  }
  if (finalReference) page.referencia = finalReference;
  return result(message, { context: page, nextDecision: instruction });
}

function openReference(value) {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("lp.")) reject("Use a referência do fim da leitura do percurso.");
  const parts = decodeHumanReadContinuation(value.slice(3));
  if (!Array.isArray(parts) || parts.length !== 7) changed();
  const [courseId, scopeKind, scopeId, pathHash, phase, revision] = parts;
  if (!Number.isSafeInteger(revision) || revision < 0) changed();
  if (typeof courseId !== "string" || !/^[0-9a-f-]{36}$/u.test(courseId) ||
      !["course", "module", "lesson", "authoring_part", "didactic_microsequence"].includes(scopeKind) ||
      (scopeKind === "course" ? scopeId !== null : typeof scopeId !== "string" || !scopeId || scopeId.length > 300) ||
      !["leitura", "confronto"].includes(phase) || !/^[0-9a-f]{64}$/u.test(pathHash)) changed();
  return { courseId, scopeKind, scopeId, pathHash, phase, revision };
}

export async function registerLearnerPass({ adapter, principal, args, deadlineAt, result }) {
  const { phase, pathHash, revision, ...scope } = openReference(args.referencia);
  const reading = phase === "leitura";
  if (reading ? !args.leitura || args.parecer !== undefined || args.confronto !== undefined
    : args.leitura !== undefined || !args.parecer || !args.confronto) {
    reject("Registre somente leitura na primeira etapa. Na segunda envie parecer e confronto juntos.");
  }
  const input = { adapter, principal, ...scope, deadlineAt };
  const before = await current(input);
  const { snapshot } = before;
  const target = snapshot.targets.find(item => item.inScope && item.pathHash === pathHash);
  if (!target || args.referencia !== await reference(input, target, phase, revision)) changed();
  const { targetKind, targetId, basisHash } = target;
  const write = { principal, courseId: scope.courseId, targetKind, targetId, pathHash,
    expectedRevision: snapshot.courseRevision, deadlineAt };
  if (reading) {
    if (target.reading) {
      if (canonicalAuthoringValue(target.reading) !== canonicalAuthoringValue(args.leitura)) changed();
      return registered(before, true);
    }
    if (revision !== snapshot.courseRevision || before.target !== target || before.status.etapa !== phase) changed();
    const { pedagogicalBasis: basis } = await readBasis(input, target, snapshot);
    const prior = targetKind === "study_unit" && args.leitura.origem === "percurso" && Number.isSafeInteger(args.leitura.posicao)
      && args.leitura.posicao < target.ordinal ? snapshot.targets[args.leitura.posicao - 1] : null;
    const priorView = prior?.targetKind === "study_unit"
      ? projectLearnerView((await readBasis(input, prior, snapshot)).pedagogicalBasis) : null;
    validateLearnerReading(args.leitura, target, snapshot.targets, projectLearnerView(basis), priorView, basis.declaredPrerequisites);
    const saved = await adapter.recordCourseLearnerPass({ ...write, basisHash, reading: args.leitura });
    return registered(await current(input), saved.idempotent);
  }
  if (!target.reading) changed();
  const { pedagogicalBasis: basis } = await readBasis(input, target, snapshot);
  const report = prepareLearnerReport(args.parecer, args.confronto, target.reading, basis);
  const hash = await sha256Hex(args.referencia);
  const requestId = [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16),
    "8" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
  const request = { ...write, expectedBasisHash: basisHash, report, requestId };
  const receipt = await adapter.getCourseContentInspectionReceipt(request);
  if (receipt) {
    return registered(receipt.courseRevision > snapshot.courseRevision ? await current(input) : before, true);
  }
  if (revision !== snapshot.courseRevision || before.target !== target || before.status.etapa !== phase) changed();
  if (target.reading.origem === "sondagem" && report.outcome === "consistent") {
    const later = snapshot.targets[target.reading.posicao - 1];
    const view = projectLearnerView((await readBasis(input, later, snapshot)).pedagogicalBasis);
    if (!view.screen.conteudo?.length || view.limitations.length) reject("A sondagem exige uma retomada com ensino visível.");
  }
  const saved = await adapter.recordCourseLearnerPass({ ...request, basisHash });
  return registered(await current(input), saved.idempotent);

  function registered(state, replay) {
    return result(replay ? "Recuperei o registro sem duplicá-lo." :
      reading ? "Registrei a leitura antes do confronto." : "Registrei o parecer de IA e conferi a cobertura.",
    { context: { ...(reading ? { leituraRegistrada: true } : { parecerRegistrado: true }),
      revisaoPedagogica: state.status }, nextDecision: state.nextDecision });
  }
}
