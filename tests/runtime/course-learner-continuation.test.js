import test from "node:test";
import assert from "node:assert/strict";
import { shareHumanAuditContext, shareLearnerPassDesigns } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanAuditContext.js";
import { openPreparedHumanRead } from "../../supabase/functions/_shared/aralearn-authoring/coursePreparedHumanRead.js";
import {
  prepareLearnerPass,
  registerLearnerPass
} from "../../supabase/functions/_shared/aralearn-authoring/courseLearnerPassTasks.js";

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const MICROSEQUENCE_ID = "microssequencia-sintetica";
const TARGET_ID = "unidade-sintetica-1";
const BASIS_HASH = "b".repeat(64);
const PATH_HASH = "1".padStart(64, "0");
const INITIAL_REVISION = 7;
const PRINCIPAL = { actorId: "revisor-sintetico" };
const DEADLINE_AT = 1_900_000_000_000;

const SENTENCES = [
  "A revisão pedagógica acompanha uma tela longa em português do Brasil, com explicações claras, exemplos concretos e perguntas de acompanhamento.",
  "Cada trecho preserva a acentuação, a pontuação e a ordem das ideias para que a pessoa leitora compreenda a passagem sem perder o encadeamento.",
  "Quando a professora propõe uma situação-problema, os estudantes descrevem o que observam, comparam hipóteses e justificam suas conclusões com evidências.",
  "A turma retoma a leitura, registra dúvidas e relaciona a nova informação ao conhecimento construído nas aulas anteriores.",
  "Ao final, a síntese destaca os critérios de análise, as escolhas possíveis e as consequências observadas em cada exemplo."
];
const LONG_PARAGRAPHS = [
  "O arquivo azul chegou antes do verde na fila de impressão.",
  ...Array.from({ length: 160 }, (_, index) =>
    `${SENTENCES[index % SENTENCES.length]} Registro sintético ${index + 1}.`)
];
const LONG_TEXT = LONG_PARAGRAPHS.join(" ");

const paragraph = (text, index = 0) => ({
  id: `paragrafo-sintetico-${index}`,
  package: "aralearn.resource.paragraph",
  version: "1.0.0",
  data: { text }
});

const syntheticBasis = () => ({
  targetKind: "study_unit",
  targetId: TARGET_ID,
  studyUnits: [{
    id: TARGET_ID,
    content: {
      title: "Uma fila de impressão em português",
      content: LONG_PARAGRAPHS.map(paragraph),
      feedback: [paragraph("Retorno confidencial sintético fora da tela.", "feedback")],
      response: null
    },
    application: { practiceApplications: [] }
  }],
  microsequence: {
    title: "A fila do laboratório", goal: "Objetivo interno sintético",
    explanation: {
      title: "Consulta",
      content: [paragraph("Material facultativo sintético.", "facultativo")]
    }
  },
  planItems: [],
  dependencies: [],
  citations: []
});

const clone = value => JSON.parse(JSON.stringify(value));
const result = (message, payload) => ({ message, ...payload });
const project = context => context;

const reading = {
  trecho: "arquivo azul",
  interpretacao: "O arquivo verde chegou em segundo lugar.",
  premissa: "A palavra antes situa a chegada do azul em relação à do verde.",
  origem: "tela"
};

function createHarness(basis = syntheticBasis()) {
  let revision = INITIAL_REVISION;
  const snapshot = {
    courseId: COURSE_ID,
    courseRevision: revision,
    structureComplete: true,
    targets: [{
      ordinal: 1,
      targetId: TARGET_ID,
      targetKind: "study_unit",
      inScope: true,
      basisHash: BASIS_HASH,
      pathHash: PATH_HASH,
      reading: null,
      reviewed: false,
      failed: false
    }]
  };
  const calls = {
    getCourseLearnerPass: [],
    getCourseContentInspection: [],
    recordCourseLearnerPass: []
  };
  const adapter = {
    async getCourseLearnerPass(input) {
      calls.getCourseLearnerPass.push(clone(input));
      return clone(snapshot);
    },
    async getCourseContentInspection(request) {
      calls.getCourseContentInspection.push(clone(request));
      return {
        contract: "aralearn.course-ai-inspection.v1",
        courseId: COURSE_ID,
        courseRevision: revision,
        targetKind: request.targetKind,
        targetId: request.targetId,
        basisHash: BASIS_HASH,
        inspection: { state: "unregistered", basisHash: BASIS_HASH },
        pedagogicalBasis: basis
      };
    },
    async recordCourseLearnerPass(write) {
      calls.recordCourseLearnerPass.push(clone(write));
      const target = snapshot.targets.find(item => item.pathHash === write.pathHash);
      if (!target) throw new Error("Alvo ausente no adaptador sintético.");
      if (write.reading === undefined) {
        throw new Error("O roteiro sintético esperava somente o registro da leitura.");
      }
      if (target.reading) return { idempotent: true };
      target.reading = clone(write.reading);
      return { idempotent: false };
    }
  };
  return {
    adapter,
    snapshot,
    calls,
    resolved() {
      return {
        course: { id: COURSE_ID, revision },
        microsequence: { id: MICROSEQUENCE_ID }
      };
    },
    changeRevision(nextRevision) {
      revision = nextRevision;
      snapshot.courseRevision = nextRevision;
    }
  };
}

function prepareArgs(harness, args) {
  return {
    adapter: harness.adapter,
    principal: PRINCIPAL,
    args,
    resolved: harness.resolved(),
    deadlineAt: DEADLINE_AT,
    result,
    project
  };
}

test("a primeira leitura distingue exposição, atividade e consulta em páginas sem antecipar a solução", async () => {
  const read = async (basis) => {
    const harness = createHarness(basis);
    harness.snapshot.targets[0].targetKind = basis.targetKind;
    const pages = await prepareLongScreen(harness);
    const page = pages.at(-1);
    for (const previous of pages.slice(0, -1)) {
      assert.equal(Object.hasOwn(previous.context, "referencia"), false);
      assert.doesNotMatch(previous.nextDecision, /registrar_inspecao/u);
    }
    const accumulated = pages.map(item => item.context.fragmento.texto).join("");
    assert.equal(accumulated.length, page.context.fragmento.total);
    const literal = JSON.parse(accumulated);
    assert.equal(literal.revisaoPedagogica.etapa, "leitura");
    assert.match(page.context.referencia, /^lp\./u);
    assert.match(page.nextDecision, /registrar_inspecao/u);
    assert.ok(page.nextDecision.length <= 1000);
    assert.doesNotMatch(page.nextDecision, /outcome|checks/u);
    assert.equal(harness.calls.recordCourseLearnerPass.length, 0);
    return { page, literal, text: accumulated };
  };

  const theory = await read(syntheticBasis());
  assert.equal(theory.literal.tela.atividade, undefined);
  assert.equal(theory.literal.consultaFacultativa, false);

  const practiceBasis = syntheticBasis();
  practiceBasis.studyUnits[0].content.response = { id: "resposta", package: "aralearn.response.choice", version: "1.0.0",
    data: { question: "Quantos documentos chegaram ao todo?", selectionMode: "single", selectionCriterion: "correct",
      options: [{ id: "a", text: "Dois" }, { id: "b", text: "Três" }], answerIds: ["b"] } };
  const practice = await read(practiceBasis);
  assert.ok(practice.literal.tela.atividade);
  assert.equal(practice.literal.consultaFacultativa, false);
  assert.doesNotMatch(practice.text, /answerIds|confidencial/u);

  const supportBasis = syntheticBasis();
  supportBasis.targetKind = "microsequence_explanation";
  supportBasis.declaredPrerequisites = ["Identificar a ordem de chegada."];
  supportBasis.audience = "O público conhece a ordem de chegada e desconhece o conceito de fila de impressão.";
  supportBasis.microsequence.explanation.content = LONG_PARAGRAPHS.map(
    (text, index) => paragraph(text, `consulta-${index}`)
  );
  const support = await read(supportBasis);
  assert.equal(support.literal.consultaFacultativa, true);
  assert.equal(support.literal.publico, supportBasis.audience);
  assert.deepEqual(support.literal.preRequisitos, supportBasis.declaredPrerequisites);
  assert.doesNotMatch(JSON.stringify(support.literal.tela), /desconhece/u);
  assert.equal(support.literal.tela.atividade, undefined);
  assert.equal(support.literal.tela.cabecalho, undefined);
  assert.doesNotMatch(support.page.nextDecision, /posicao|sondagem/u);
  assert.match(support.page.nextDecision, /pre_requisito.*lacuna/u);

  assert.equal(
    new Set([theory.page.nextDecision, practice.page.nextDecision, support.page.nextDecision]).size,
    3
  );
});

test("o confronto paginado reutiliza o literal e só a última página libera o registro", async () => {
  const audience = "A turma já interpreta a ordem de chegada, mas ainda desconhece o conceito de fila de impressão.";
  const basis = { ...syntheticBasis(), audience };
  basis.studyUnits[0].design = { contract: "aralearn.study-unit-design-snapshot.v2",
    parameters: [{ nome: "Carga", value: 2, reason: "💧 e\u0301 ".repeat(3000), origin: "automatic" }] };
  basis.studyUnits.push({ ...basis.studyUnits[0], id: "outra" });
  const harness = createHarness(basis);
  harness.snapshot.targets[0].reading = { ...reading, origem: "pre_requisito", apoio: "A turma já interpreta a ordem de chegada" };
  const args = { curso: "Impressão", percurso: true, auditoria: true };
  const preparedRead = { task: "preparar_revisao", stamp: { courseId: COURSE_ID, revision: INITIAL_REVISION } };
  let saved;
  let revision = INITIAL_REVISION;
  Object.assign(harness.adapter, {
    async getPreparedHumanReadStamp() { assert.fail("Não repita a preparação"); },
    async savePreparedHumanRead(input) {
      saved = input;
      return { readId: input.readId, digest: input.digest, total: input.chunks.join("").length };
    },
    async readPreparedHumanRead({ principal, readId, state }) {
      assert.equal(principal, PRINCIPAL);
      assert.equal(readId, saved.readId);
      const text = saved.chunks.join("");
      return { readId, courseId: COURSE_ID, revision, digest: saved.digest,
        queryHash: saved.state.q, page: null, nextPage: null, envelope: saved.envelope,
        finalNextDecision: saved.finalNextDecision, start: state.o, text: text.slice(state.o, state.o + 24_000), total: text.length };
    }
  });
  let page = await prepareLearnerPass({ ...prepareArgs(harness, args), preparedRead });
  let literal = "";
  while (page.context.temMais) {
    assert.doesNotMatch(JSON.stringify(page), /__aralearn|lp\.|"referencia"/u);
    literal += page.context.fragmento.texto;
    const input = { adapter: harness.adapter, principal: PRINCIPAL, name: preparedRead.task,
      args: { ...args, continuacao: page.context.continuacao } };
    if (literal.length === page.context.fragmento.texto.length) {
      revision++;
      await assert.rejects(openPreparedHumanRead(input), { code: "human_read_context_changed" });
      revision--;
    }
    const resumed = await openPreparedHumanRead(input);
    assert.deepEqual(await openPreparedHumanRead(input), resumed);
    page = resumed.response;
  }
  assert.equal(literal + page.context.fragmento.texto, saved.chunks.join(""));
  const audit = JSON.parse(saved.chunks.join("")).auditoriaPedagogica;
  assert.equal(audit.basis.audience, audience);
  assert.deepEqual(audit.configuracoesDoConfronto.D1, basis.studyUnits[0].design);
  assert.deepEqual(audit.basis.studyUnits.map(unit => unit.design.usarConfiguracao), ["D1", "D1"]);
  assert.match(page.context.referencia, /^lp\./u);
  assert.match(page.nextDecision, /confronto.*parecer/u);
  assert.ok(page.nextDecision.length <= 1000);
  assert.equal(harness.calls.getCourseLearnerPass.length, 1);
  assert.equal(harness.calls.getCourseContentInspection.length, 1);
  const app = { ...prepareArgs(harness, args), principal: { ...PRINCIPAL, authenticationKind: "application" } };
  const direct = await prepareLearnerPass({ ...app, preparedRead });
  assert.equal(direct.context.temMais, false);
  assert.equal(direct.context.continuacao, null);
  assert.equal(direct.context.referencia, page.context.referencia);
  assert.deepEqual(JSON.parse(JSON.stringify(direct.context.auditoriaPedagogica)), audit);
  basis.studyUnits[0].design.parameters[0].reason = "í".repeat(270_000);
  const oversized = await prepareLearnerPass({ ...app, preparedRead });
  assert.equal(oversized.context.temMais, true);
  assert.equal(oversized.context.referencia, undefined);
  await assert.rejects(prepareLearnerPass({ ...app,
    preparedRead: { ...preparedRead, stamp: { ...preparedRead.stamp, revision: INITIAL_REVISION + 1 } }
  }), { code: "course_ai_inspection_conflict" });
  await assert.rejects(prepareLearnerPass({ ...prepareArgs(harness, args),
    preparedRead: { ...preparedRead, stamp: { ...preparedRead.stamp, revision: INITIAL_REVISION + 1 } }
  }), { code: "course_ai_inspection_conflict" });
});

function registerArgs(harness, args) {
  return {
    adapter: harness.adapter,
    principal: PRINCIPAL,
    args,
    deadlineAt: DEADLINE_AT,
    result
  };
}

async function prepareLongScreen(harness) {
  const initial = await prepareLearnerPass(prepareArgs(harness, { percurso: true }));
  assert.equal(initial.message, "Abri a tela salva antes da resposta.");
  assert.equal(initial.context.temMais, true);
  assert.equal(Object.hasOwn(initial.context, "referencia"), false);
  assert.equal(typeof initial.context.continuacao, "string");
  assert.ok(initial.context.continuacao.length > 0);

  // Repetir a consulta inicial e a mesma continuação devolve os mesmos bytes.
  const repeatedInitial = await prepareLearnerPass(prepareArgs(harness, { percurso: true }));
  assert.deepEqual(repeatedInitial, initial);

  const secondArgs = { percurso: true, continuacao: initial.context.continuacao };
  const second = await prepareLearnerPass(prepareArgs(harness, secondArgs));
  const repeatedSecond = await prepareLearnerPass(prepareArgs(harness, secondArgs));
  assert.deepEqual(repeatedSecond, second);

  const pages = [initial, second];
  let current = second;
  while (current.context.temMais) {
    assert.equal(typeof current.context.continuacao, "string");
    assert.ok(current.context.continuacao.length > 0);
    current = await prepareLearnerPass(prepareArgs(harness, {
      percurso: true,
      continuacao: current.context.continuacao
    }));
    pages.push(current);
  }
  return pages;
}

test("a tela longa em pt-BR continua em fragmentos e só publica a referência no último", async () => {
  const harness = createHarness();
  const pages = await prepareLongScreen(harness);

  assert.ok(pages.length >= 3, "a tela sintética precisa exercitar mais de uma continuação");
  assert.equal(harness.calls.recordCourseLearnerPass.length, 0);

  let expectedStart = 0;
  let expectedTotal = null;
  const fragments = [];
  for (const [index, page] of pages.entries()) {
    const fragment = page.context.fragmento;
    assert.equal(fragment.formato, "application/json");
    assert.equal(fragment.inicio, expectedStart);
    assert.ok(fragment.fim > fragment.inicio);
    assert.equal(fragment.texto.length, fragment.fim - fragment.inicio);
    assert.equal(typeof fragment.texto, "string");
    if (expectedTotal === null) expectedTotal = fragment.total;
    assert.equal(fragment.total, expectedTotal);
    expectedStart = fragment.fim;
    fragments.push(fragment.texto);

    const isLast = index === pages.length - 1;
    if (isLast) {
      assert.equal(page.context.temMais, false);
      assert.equal(page.context.continuacao, null);
      assert.match(page.context.referencia, /^lp\./u);
      assert.match(page.nextDecision, /registrar_inspecao/u);
    } else {
      assert.equal(page.context.temMais, true);
      assert.equal(Object.hasOwn(page.context, "referencia"), false);
      assert.equal(typeof page.context.continuacao, "string");
      assert.match(page.nextDecision, /Reúna todos os fragmentos/u);
    }
  }
  assert.equal(expectedStart, expectedTotal);

  const reconstructedText = fragments.join("");
  assert.equal(reconstructedText.length, expectedTotal);
  const reconstructed = JSON.parse(reconstructedText);
  assert.equal(reconstructed.revisaoPedagogica.etapa, "leitura");
  assert.equal(reconstructed.tela.conteudo.map(item => item.texto).join(" "), LONG_TEXT);
  assert.match(reconstructed.tela.conteudo[0].texto, /arquivo azul/u);
  assert.doesNotMatch(reconstructedText, /Retorno confidencial/u);
  assert.equal(reconstructed.tela.cabecalho, "A fila do laboratório");
  assert.doesNotMatch(reconstructedText, /Objetivo interno|Material facultativo/u);
});

test("o conflito de revisão antes do envio não grava e a retomada preserva uma única escrita", async () => {
  const harness = createHarness();
  const pages = await prepareLongScreen(harness);
  const oldReference = pages.at(-1).context.referencia;
  assert.match(oldReference, /^lp\./u);

  harness.changeRevision(INITIAL_REVISION + 1);
  await assert.rejects(
    () => registerLearnerPass(registerArgs(harness, {
      referencia: oldReference,
      leitura: clone(reading)
    })),
    error => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "course_ai_inspection_conflict");
      return true;
    }
  );
  assert.equal(harness.calls.recordCourseLearnerPass.length, 0);
  assert.equal(harness.snapshot.targets[0].reading, null);

  // Retomada com a revisão nova: prepara outra vez toda a tela e recebe nova referência.
  const retakenPages = await prepareLongScreen(harness);
  const newReference = retakenPages.at(-1).context.referencia;
  assert.match(newReference, /^lp\./u);
  assert.notEqual(newReference, oldReference);
  assert.equal(harness.calls.recordCourseLearnerPass.length, 0);

  const registered = await registerLearnerPass(registerArgs(harness, {
    referencia: newReference,
    leitura: clone(reading)
  }));
  assert.equal(registered.message, "Registrei a leitura antes do confronto.");
  assert.equal(registered.context.leituraRegistrada, true);
  assert.equal(registered.context.revisaoPedagogica.etapa, "confronto");
  assert.equal(harness.calls.recordCourseLearnerPass.length, 1);
  assert.deepEqual(harness.snapshot.targets[0].reading, reading);

  const replayed = await registerLearnerPass(registerArgs(harness, {
    referencia: newReference,
    leitura: clone(reading)
  }));
  assert.equal(replayed.message, "Recuperei o registro sem duplicá-lo.");
  assert.equal(replayed.context.leituraRegistrada, true);
  assert.equal(replayed.context.revisaoPedagogica.etapa, "confronto");
  assert.equal(harness.calls.recordCourseLearnerPass.length, 1);
  assert.deepEqual(harness.snapshot.targets[0].reading, reading);

  // Retomar a revisão depois da leitura salva segue para o confronto com auditoria.
  const resumed = await prepareLearnerPass(prepareArgs(harness, { percurso: true }));
  assert.equal(resumed.context.revisaoPedagogica.etapa, "confronto");
  assert.equal(Object.hasOwn(resumed.context, "tela"), false);
  assert.match(resumed.nextDecision, /auditoria:true/u);
  assert.equal(harness.calls.recordCourseLearnerPass.length, 1);
});

test("só configurações completas e idênticas do mesmo confronto se repetem por referência", () => {
  const design = { contract: "aralearn.study-unit-design-snapshot.v2",
    parameters: [{ nome: "Repetição", value: 3, origin: "automatic", reason: LONG_TEXT, sourceScopeKind: "study_unit" }] };
  const variants = [{}, { value: 4 }, { origin: "explicit" }, { reason: "Ênfase 💧" }, { sourceScopeKind: "course" }, {}];
  const studyUnits = variants.map((changes, i) => ({
    content: [i % 2 ? paragraph("Água 💧") : { package: "aralearn.resource.table", data: { design } }],
    design: { ...design, parameters: [{ ...design.parameters[0], ...changes }] }
  }));
  const audit = { basis: { studyUnits, citations: [{ title: "Medição" }] }, units: [{ observation: { design } }] };
  const context = { leitura: reading, auditoriaPedagogica: audit };
  const original = JSON.stringify(context);
  assert.equal(shareHumanAuditContext(context, { id: COURSE_ID, revision: 1 }), context);
  const packed = shareLearnerPassDesigns(context);
  assert.equal(shareLearnerPassDesigns(packed), packed);
  assert.equal(JSON.stringify(context), original);
  const a = clone(packed).auditoriaPedagogica;
  assert.deepEqual(a.configuracoesDoConfronto, { D1: design });
  assert.match(a.leituraDasConfiguracoes, /design\.usarConfiguracao.*configuracoesDoConfronto/u);
  for (const [index, unit] of a.basis.studyUnits.entries()) {
    if (index === 0 || index === 5) {
      assert.equal(unit.design.usarConfiguracao, "D1");
      unit.design = a.configuracoesDoConfronto[unit.design.usarConfiguracao];
    } else assert.deepEqual(unit.design, studyUnits[index].design);
  }
  delete a.configuracoesDoConfronto;
  delete a.leituraDasConfiguracoes;
  assert.equal(JSON.stringify(a), JSON.stringify(audit));
  studyUnits.pop();
  assert.equal(shareLearnerPassDesigns(context), context);
  studyUnits.push({});
  assert.equal(shareLearnerPassDesigns(context), context);
});
