import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beginCourseTurn, acceptCourseProposal, runCourseTurn, resolveCourseWrite, recordDecision } from "../../src/assist/courseAuthoring.js";
import { bindTargets, checkLessonCount, courseReach, mapTargets, plannedLessons, resolveTargets } from "../../src/assist/courseAuthoringScope.js";
import { checkPractice, repairUnitTitles } from "../../src/assist/courseAuthoringInspection.js";
import { readCourseDocument, windowCitations, citeDocumentPassages, activeLocators, requireSourceLocators } from "../../src/assist/courseAuthoringDocuments.js";

const pair = { providerId: "deepseek", model: "deepseek-flash" };
const done = { acao: "responder", texto: "Curso inteiro concluído." };
const pause = { acao: "pendencia", texto: "Falta a outra lição." };
const proposal = (row, alcance, escopo = "producao") => ({ acao: "propor", escopo, alcance, titulo: "Registro",
  objetivo: "Explicar limites", texto: "Distinguir causas e indícios.", comparacao: "Preservar a primeira parte.",
  ate: "rever o recorte", pedidoExpresso: (row.question ?? row.job).request });
const content = title => ({ title, content: [{ package: "aralearn.resource.paragraph", data: { text: "Trecho" } }] });
const all = { tipo: "curso" };
const lesson = { tipo: "licoes", numeros: [1] };
const focus = { tipo: "focos", numeros: [1] };
const fresh = () => ({ thread: randomUUID(), history: [], staged: [], documents: [], draft: "Produza o recorte." });

test("um anexo só em imagem conserva o original, sem inventar obra ou passagem", async () => {
  const { describeDocument, unindexedAttachment, registerPassages } = await import("../../src/assist/courseAuthoringDocuments.js");
  const row = fresh();
  const file = { name: "assinaturas.pdf", type: "PDF", passages: [{ pagina: 1, texto: "", semTexto: true }] };
  row.staged.push(file);
  beginCourseTurn(row, pair);
  assert.match(row.history[0].files[0], /sem texto extraível.*transcreva/iu);
  assert.equal(row.documents[0], file);
  const doc = describeDocument(file, 1);
  const choice = unindexedAttachment(doc, []);
  assert.equal(choice.acao, "catalogar");
  assert.match(choice.titulo, /sem texto extraível/u);
  assert.notEqual(unindexedAttachment(doc, [{ title: choice.titulo }]).titulo, choice.titulo);
  assert.equal(registerPassages(doc, choice).command.ancoras, undefined);
  const mixed = describeDocument({ ...file, passages: [...file.passages, { pagina: 2, texto: "Calendário do turno" }] }, 1);
  assert.equal(unindexedAttachment(mixed, []), undefined);
});

function fixture({ count = 1, repeated = false, stale = false, lessonTitles = ["Dados", "Dados"] } = {}) {
  const courseId = randomUUID();
  const calls = [];
  let revision = 7;
  const micros = ["Registro", "Limites", repeated ? "Registro" : "Indícios"].map(title => ({ title, id: randomUUID() }));
  const lessons = [micros.slice(0, 2), micros.slice(2)].map((microsequences, index) =>
    ({ title: lessonTitles[index] ?? "Dados", id: randomUUID(), microsequences }));
  const plan = { curriculum: { modules: [{ id: randomUUID(), title: "Leitura", lessons }] } };
  const items = micros.slice(0, count).flatMap(({ id, title }, i) => [
    { entityType: "microsequence", entityId: id, parentType: "lesson", parentId: lessons[i === 2 ? 1 : 0].id,
      content: { title, explanation: content(title) } },
    { entityType: "study_unit", entityId: "u" + i, parentType: "microsequence", parentId: id, content: content("Tela " + i) }
  ]);
  const checks = ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension =>
    ({ dimension, result: "sufficient", reason: "Conferido.", evidence: ["Trecho"] }));
  const api = {
    getCourse: async () => ({ courseId, revision }),
    getCourseCreationGeneration: async () => null,
    createCourse: async () => ({ courseId }),
    loadCourseSources: async () => ({ items: [] }),
    loadAuthoringPlan: async () => ({ courseId, courseRevision: revision, plan }),
    getCourseEntities: async () => ({ courseId, revision, items, hasMore: false }),
    getContentInspection: async (_, targetKind, targetId) => ({ courseId, courseRevision: revision, targetKind, targetId,
      inspection: { state: stale && targetId === "u1" ? "stale" : "current", basisHash: "a".repeat(64),
        inspectedAt: "2026-12-22T12:00:00.000Z", report: { summary: "Conferido.", outcome: "consistent", findings: [], checks } } }),
    requestCourseApi: async (path, { body }) => {
      const name = path.split("/").at(-1);
      calls.push({ name, args: body.args });
      if (name === "acquire") return { status: "held" };
      if (name === "guides") return { operations: body.operations.map(name => ({ name })), guides: [],
        readings: ["consultar_planejamento", "preparar_revisao"], planning: ["manter_requisito_evidencia"],
        production: ["materializar_parte", "salvar_parte", "aplicar_correcoes", "registrar_aplicacoes_instrucionais"] };
      if (name === "preparar_revisao") return { revision, context: { revisaoPedagogica: { etapa: "concluida" } } };
      return { revision };
    }
  };
  async function run(row, steps) {
    await runCourseTurn({ row, config: pair, api, active: () => true, signal: new AbortController().signal,
      save: async () => {}, changed: async () => {}, created: async r => { r.courseId = courseId; },
      infer: async ({ context }) => {
        assert.ok(steps.length, JSON.stringify(context.resultados?.at(-1))?.slice(0, 300));
        const step = steps.shift();
        return typeof step === "function" ? step(context) : step;
      } });
    assert.equal(steps.length, 0);
  }
  async function accepted(reach, scope = "producao", existing = false) {
    const row = { ...fresh(), courseId: existing ? courseId : null, title: "Registro" };
    beginCourseTurn(row, pair);
    await run(row, [proposal(row, reach, scope)]);
    await acceptCourseProposal(row, row.proposal.id, api);
    row.courseId = courseId;
    Object.assign(row.job, { creation: null, revision, saved: true, inspected: true, targets: ["Registro"],
      finished: ["salvar_mapa_curricular", "materializar_parte", "registrar_inspecao"] });
    return row;
  }
  return { api, run, accepted, calls, change: () => revision++, micros };
}

test("uma emenda conserva a identidade dos ramos e sugere o primeiro trabalho pendente", async () => {
  for (const [count, stale, expected] of [[1, false, /continuar com “Limites”/u],
    [2, true, /revisão de “Limites”/u], [3, false, /Todos os tópicos do plano estão revisados/u]]) {
    const f = fixture({ count, stale });
    const row = await f.accepted(null, "planejamento", true);
    const before = f.api.requestCourseApi;
    f.api.requestCourseApi = async (path, request) => {
      const result = await before(path, request);
      if (path.endsWith("/guides")) result.planning.push("salvar_mapa_curricular", "salvar_ramo_curricular");
      return result;
    };
    const whole = { acao: "operar", operacao: "salvar_mapa_curricular",
      argumentos: { modulos: [{ titulo: "Leitura", licoes: [{ titulo: "Dados",
        microssequencias: [{ titulo: "Outro título" }] }] }] } };
    const edit = { acao: "operar", operacao: "salvar_ramo_curricular",
      argumentos: { tipo: "microssequencia", alvo: { microssequencia: "Indícios" }, titulo: "Outro título" } };
    await f.run(row, [whole, edit, done]);
    assert.equal(f.calls.some(c => c.name === "salvar_mapa_curricular"), false);
    assert.equal(f.calls.filter(c => c.name === "salvar_ramo_curricular").length, 1);
    assert.match(row.history.at(-1).text, expected);
    assert.doesNotMatch(row.history.at(-1).text, /primeira parte/u);
  }
});

test("o total devido vem do mapa, inclusive em lições e focos homônimos", async () => {
  for (const [reach, count, expected, stale] of [[all, 1, false], [focus, 1, true], [lesson, 1, false],
    [lesson, 2, true], [all, 3, true], [lesson, 2, false, true], [{ tipo: "licoes", numeros: [2] }, 3, true]]) {
    const f = fixture({ count, repeated: true, stale });
    const row = await f.accepted(reach);
    await f.run(row, expected ? [done] : [done, pause]);
    assert.equal(!row.job, expected);
    assert.notEqual(row.history.at(-1).text, done.text);
    if (expected) {
      const targets = f.calls.filter(item => item.name === "preparar_revisao");
      assert.equal(targets.length, reach.numeros?.[0] === 2 ? 1 : count);
      assert.deepEqual(targets[0].args, { percurso: true, modulo: 1, licao: reach.numeros?.[0] ?? 1, microssequencia: 1 });
    } else assert.equal(row.facts.expected, 2 * count);
  }
});

test("um plano para antes de aulas, uma revisão respeita o recorte e uma ampliação exige novo aceite", async () => {
  const f = fixture({ count: 3 });
  const plan = await f.accepted(null, "planejamento");
  await f.run(plan, [done]);
  assert.match(plan.history.at(-1).text, /planejamento/u);
  assert.equal(f.calls.some(item => item.name === "preparar_revisao"), false);
  const row = await f.accepted(focus, "revisao", true);
  const attempt = { acao: "operar", operacao: "aplicar_correcoes", argumentos: { correcoes: [{ unidade: "Tela 2" }] } };
  await f.run(row, [attempt, attempt, done]);
  assert.equal(f.calls.some(item => item.name === "aplicar_correcoes"), false);
  assert.match(row.history.at(-1).text, /Revisei o foco 1/u);
  row.draft = "Inclua a segunda lição.";
  beginCourseTurn(row, pair);
  await f.run(row, [proposal(row, { tipo: "licoes", numeros: [2] })]);
  assert.deepEqual(row.proposal.targets, ["Indícios"]);
  await acceptCourseProposal(row, row.proposal.id, f.api);
  f.change();
  await assert.rejects(f.run(row, []), { code: "course_revision_conflict" });
  assert.equal(row.job.bound[0].id, f.micros[2].id);
});

test("perguntas durante e após a pausa conservam anexos, operação, edição e curso aceito", async () => {
  const f = fixture();
  let row = await f.accepted(all);
  row.job.material = { microssequencia: "Registro", unidades: [{ posicao: 1, conteudo: content("Novo") }] };
  row.job.checkpoint = "Primeira parte";
  let prior;
  await assert.rejects(f.run(row, [() => {
    prior = structuredClone(row.job);
    row.draft = "Como ficou?";
    row.staged = [ { id: "doc", hash: "one", name: "Exemplo", passages: [{ texto: "A" }] } ];
    beginCourseTurn(row, pair);
    return { acao: "operar", operacao: "salvar_parte" };
  }]), { code: "paused" });
  row = structuredClone(row);
  await f.run(row, [context => {
    assert.equal(context.trabalhoEmPausa.ultimoPasso, prior.checkpoint);
    assert.deepEqual(context.operacoes.producao, []);
    return { acao: "responder", texto: "Em pausa." };
  }]);
  assert.deepEqual(row.job, prior);
  assert.equal(row.documents[0].hash, "one");
  assert.equal(f.calls.some(item => item.name === "salvar_parte"), false);
  for (const decision of ["Recusada", "Aceita"]) {
    row.draft = "Agora só o início.";
    beginCourseTurn(row, pair);
    await f.run(row, [proposal(row, focus)]);
    if (decision === "Recusada") {
      recordDecision(row, decision);
      assert.deepEqual(row.job, prior);
    } else {
      await acceptCourseProposal(row, row.proposal.id, f.api);
      assert.deepEqual(row.suspended[0], prior);
      assert.deepEqual(row.job.reach, focus);
    }
  }
});

test("a análise das janelas só é reaproveitada com a mesma base", async () => {
  for (const changed of [false, true]) {
    const f = fixture();
    const row = fresh();
    const file = await readCourseDocument(new File(["A distância varia.\n".repeat(3200)], "registro.txt"));
    row.staged.push(file);
    beginCourseTurn(row, pair);
    const { documentWindows } = await import("../../src/assist/courseAuthoringDocuments.js");
    const steps = documentWindows([file]).map(() => ({ resumo: "Examine a ressalva." }));
    await f.run(row, [...steps, proposal(row, null, "planejamento")]);
    await acceptCourseProposal(row, row.proposal.id, f.api);
    if (changed) row.job.request = "Novo critério de leitura.";
    await f.run(structuredClone(row), [...(changed ? steps : []), pause]);
  }
});

test("uma classificação recusada não permite trocar a competência pela correção de escrita", async () => {
  const f = fixture();
  const row = await f.accepted(focus, "producao", true);
  const args = { operacao: "criar", enunciado: "Justificar a diferença", descricao: "Explicar o restante.",
    representacoes: { unidades: ["aralearn.resource.paragraph@1.0.0", "aralearn.response.choice@1.0.0"] } };
  const commands = [];
  const base = f.api.requestCourseApi;
  f.api.requestCourseApi = async (path, options) => {
    if (path.endsWith("/manter_requisito_evidencia")) {
      commands.push(options.body.args);
      if (commands.length === 1) throw Object.assign(new Error("Componente de resposta em conteúdo."), { status: 422 });
    }
    return base(path, options);
  };
  const send = argumentos => ({ acao: "operar", operacao: "manter_requisito_evidencia", argumentos });
  const repaired = { ...args, representacoes: { unidades: args.representacoes.unidades.slice(0, 1) } };
  await f.run(row, [send(args), send({ ...repaired, descricao: "Entregar uma redação." }),
    context => { assert.deepEqual(context.requisitoAReparar, args); return send(repaired); }, pause]);
  assert.deepEqual(commands, [repaired, repaired]);
  assert.equal(args.representacoes.unidades.length, 2);
});

test("a classificação consulta o catálogo e nunca deixa só respostas no lugar do ensino", async () => {
  const { classifyRequirement } = await import("../../src/assist/courseAuthoringSteps.js");
  const ref = "aralearn.response.choice@1.0.0";
  const content = "aralearn.resource.paragraph@1.0.0";
  const request = { enunciado: "Reconhecer o todo", descricao: "Usar o total", representacoes: { unidades: [content, ref] } };
  const result = await classifyRequirement(request);
  assert.deepEqual(result.args, { ...request, representacoes: { unidades: [content] } });
  assert.deepEqual(result.responses.opcoesDeResposta, [ref]);
  await assert.rejects(classifyRequirement({ ...request, representacoes: { unidades: [ref] } }), { code: "invalid_turn" });
});

test("uma seleção demonstra reconhecimento, enquanto um registro escrito continua pendente", () => {
  const obs = { response: "aralearn.response.choice", question: "Identifique o restante.",
    studentContent: [{ text: "Formule a justificativa antes da solução." }],
    feedback: ["Compare sua razão com a distinção entre total e parte."] };
  const e = { meta: "reconhecer", antes: obs.question, depois: obs.feedback[0], variacao: "Sem o total não há diferença numérica." };
  assert.equal(checkPractice(obs, e), undefined);
  assert.equal(checkPractice(obs, { ...e, meta: "justificar", antes: obs.studentContent[0].text }), undefined);
  assert.ok(checkPractice(obs, { ...e, meta: "registrarTexto" }));
  assert.ok(checkPractice(obs, { ...e, antes: "Só visto na solução" }));
  assert.ok(checkPractice(obs));
});

test("a retomada distingue ensino anterior incompleto de uma lacuna e não envia outra seleção truncada", async () => {
  for (const oversized of [false, true]) {
    const f = fixture();
    const row = await f.accepted(focus, "producao", true);
    row.job.inspectionTarget = "Registro";
    row.job.prior = [{ posicao: 1, conteudo: [{ texto: "A".repeat(30000) }] }];
    if (!oversized) row.job.priorOmitted = true;
    const send = f.api.requestCourseApi;
    f.api.requestCourseApi = async (path, options) => {
      const result = await send(path, options);
      if (path.endsWith("/guides")) {
        for (const op of result.operations) op.inputSchema = { properties: {} };
      }
      if (path.endsWith("/preparar_revisao")) result.context = {
        revisaoPedagogica: { etapa: "leitura" }, referencia: "tela",
        tela: { conteudo: [{ texto: oversized ? "B".repeat(160000) : "Leia o registro." }] }
      };
      return result;
    };
    const resumed = structuredClone(row);
    await f.run(resumed, oversized ? [] : [ctx => {
      assert.equal(ctx.ensinoAnteriorParcial, true);
      assert.deepEqual(ctx.ensinoAnterior, row.job.prior);
      return { leitura: { origem: "lacuna", trecho: "Leia o registro." } };
    }]);
    assert.match(resumed.history.at(-1).text, oversized ? /conferir o ensino anterior completo/u : /conferir a premissa/u);
    assert.equal(resumed.job.inspectionTarget, "Registro");
    assert.deepEqual(resumed.job.prior, row.job.prior);
    assert.equal(f.calls.some(item => item.name === "registrar_inspecao"), false);
  }
});

test("a oficina retém o motivo da revisão e a passagem, sem reenviar parâmetros incompatíveis", async () => {
  const f = fixture();
  const row = await f.accepted(focus, "producao", true);
  row.job.inspectionTarget = "Registro";
  row.job.repair = { alvo: { unidade: 1 } };
  const send = f.api.requestCourseApi;
  const failure = { alvo: "Tela 0", leitura: { trecho: "O visto registra a entrega." },
    parecer: { findings: ["A passagem descreve o visto e não a origem do código."] } };
  f.api.requestCourseApi = async (path, options) => {
    const result = await send(path, options);
    if (path.endsWith("/preparar_revisao")) {
      const request = options.body.args;
      assert.ok(!request.percurso || !request.unidades);
      result.context = request.unidades ? { studyUnits: [{ title: "Tela 0", trecho: failure.leitura.trecho }] } :
        { revisaoPedagogica: { etapa: "correcao" }, falha: failure };
    }
    return result;
  };
  await f.run(row, [pause]);
  const restored = structuredClone(row);
  restored.job.notes = [];
  await f.run(restored, [ctx => {
    assert.deepEqual(ctx.reparo.falha, failure);
    assert.equal(ctx.leituraDoReparo.telaSalva.studyUnits[0].trecho, failure.leitura.trecho);
    return { acao: "operar", operacao: "preparar_revisao", argumentos: { percurso: true, unidades: ["Tela 0"] } };
  }, ctx => {
    assert.match(ctx.resultados.at(-1).resultado.motivo, /retire percurso/u);
    assert.deepEqual(ctx.reparo.falha, failure);
    return pause;
  }]);
  assert.deepEqual(f.calls.filter(item => item.name === "preparar_revisao").map(item => item.args.unidades), [undefined, ["Tela 0"], ["Tela 0"]]);
});

test("a resolução explícita distingue abandono de confirmação tardia e conserva o pedido", async () => {
  for (const status of ["confirmed", "abandoned"]) {
    const f = fixture();
    const row = await f.accepted(all);
    const id = randomUUID();
    const prior = row.job.id;
    row.job.pending = { name: "materializar_parte", body: { operationId: id } };
    row.job.uncertain = true;
    const base = f.api.requestCourseApi;
    f.api.requestCourseApi = async (path, options) => {
      if (path.endsWith("/abandon")) {
        assert.equal(options.body.confirmed, true);
        assert.equal(options.body.operationId, id);
        return { status, operationId: id };
      }
      return base(path, options);
    };
    await assert.rejects(resolveCourseWrite(row, f.api, randomUUID()));
    await resolveCourseWrite(row, f.api, id);
    assert.equal(row.job.id, prior);
    assert.equal(Boolean(row.job.pending), status === "confirmed");
    assert.equal(f.calls.some(call => call.name === "materializar_parte"), false);
  }
});

test("só o original fornece a redação e o localizador da ressalva citada", () => {
  const window = { passagens: [{ pagina: 16, inicio: 3200, trecho: "A saida depende da assinatura." }] };
  const citacoes = windowCitations(window, ["A saída depende da assinatura.", "A saida depende da assinatura."]);
  assert.deepEqual(citacoes, [{ pagina: 16, inicio: 3200, trecho: window.passagens[0].trecho }]);
  const extracts = [{ documento: 2, citacoes }];
  assert.equal(citeDocumentPassages("Depende.", [{ janela: 1, passagem: 1 }], extracts),
    "Depende.\n\n“A saida depende da assinatura.” (anexo 2, p. 16)");
  assert.throws(() => citeDocumentPassages("Depende.", [{ janela: 1, passagem: 2 }], extracts), { code: "invalid_turn" });
});

test("o confronto da teoria pode localizar a primeira causa em uma alternativa da prática", () => {
  const feedback = "A seta não começa nem termina em B2.";
  const repair = { alvo: { unidade: 1 }, falha: { alvo: "Origem e destino" },
    motivos: [{ dimension: "feedback", evidence: [feedback] }] };
  const units = [{ parentId: "atual", content: content("Origem e destino") },
    ...["outro", "atual"].map(parentId => ({ parentId, content: { title: "Prática " + parentId,
      response: { data: { options: [{ feedback }] } } } }))];
  assert.deepEqual(repairUnitTitles(units, "atual", repair), ["Prática atual"]);
});

test("a montagem de uma Parte continua depois do primeiro foco revisto sem declarar o curso pronto", async () => {
  const f = fixture();
  const row = await f.accepted(all);
  row.job.inspectionTarget = "Registro";
  const send = f.api.requestCourseApi;
  f.api.requestCourseApi = async (path, options) => {
    const result = await send(path, options);
    if (path.endsWith("/preparar_revisao")) result.context = { revisaoPedagogica: {
      etapa: "montagem", estruturaCompleta: false, esperados: 3, leituras: 3, revisados: 3, falhas: 0 } };
    return result;
  };
  await f.run(row, [ctx => {
    assert.match(ctx.resultados.at(-1).resultado.proximoPasso, /próximo foco/u);
    return done;
  }, pause]);
  assert.equal(row.job.inspectionTarget, null);
  assert.equal(row.job.inspected, false);
  assert.equal(row.job.repair, null);
  assert.equal(row.job.correction, undefined);
  assert.equal(row.history.at(-1).text, pause.texto);
});

test("a posição interna da âncora não identifica a linha da fonte", () => {
  const anchors = [4, 3, 1, 2].map(n => ({ humanLocator: "linha " + n, status: "active" }));
  const library = [{ title: "Oficina", anchorCount: anchors.length }];
  assert.deepEqual(activeLocators(anchors), ["linha 1", "linha 2", "linha 3", "linha 4"]);
  for (const group of ["explicacoes", "unidades", "correcoes"]) {
    const link = { fonte: 1, ancoras: [2, 3] };
    const args = { [group]: [{ fontes: [link] }] };
    assert.throws(() => requireSourceLocators(args, library), /localizador literal/u);
    link.ancoras = ["linha 2", "linha 3"];
    requireSourceLocators(args, library);
    assert.deepEqual(link.ancoras, ["linha 2", "linha 3"]);
    link.fonte = "Oficina";
    link.ancoras = [1];
    assert.throws(() => requireSourceLocators(args, library), /localizador literal/u);
    requireSourceLocators(args, [{ title: "Oficina", anchorCount: 1 }]);
  }
});

test("o plano confirmado continua devido quando só um subconjunto foi salvo", async () => {
  for (const scope of ["producao", "planejamento"]) {
    const f = fixture({ count: 3 });
    const row = { ...fresh(), draft: "Quero um curso de três lições. Produza o curso inteiro." };
    beginCourseTurn(row, pair);
    await f.run(row, [proposal(row, all, scope)]);
    await acceptCourseProposal(row, row.proposal.id, f.api);
    row.courseId = (await f.api.getCourse()).courseId;
    Object.assign(row.job, { creation: null, revision: 7, saved: true, inspected: true,
      finished: ["salvar_mapa_curricular", "materializar_parte", "registrar_inspecao"] });
    const resumed = structuredClone(row);
    await f.run(resumed, [done, context => {
      assert.match(context.resultados.at(-1).resultado.motivo, /3 lições/u);
      return pause;
    }]);
    assert.ok(resumed.job);
    assert.equal(resumed.job.bound, undefined);
  }
});

test("lição inteira pelo nome e demais lições adiadas não autorizam outro recorte", async () => {
  const f = fixture();
  const row = { ...fresh(), draft: "Conserve no plano os dois eixos e as doze lições do programa. Pode mudar a ordem. " +
    "Produza e revise agora a lição completa de Primeira Guerra Mundial. Deixe as demais lições planejadas." };
  beginCourseTurn(row, pair);
  const named = { tipo: "licoes", titulos: ["Primeira Guerra Mundial"] };
  await f.run(row, [proposal(row, all), context => {
    assert.match(context.resultados.at(-1).resultado.motivo, /lição/u);
    return proposal(row, focus);
  }, context => {
    assert.match(context.resultados.at(-1).resultado.motivo, /lição/u);
    return proposal(row, lesson);
  }, context => {
    assert.match(context.resultados.at(-1).resultado.motivo, /título/u);
    return proposal(row, named);
  }]);
  assert.deepEqual(row.proposal.reach, named);
  assert.equal(row.proposal.totalLessons, 12);
  assert.equal(row.job, null);
  assert.equal(f.calls.length, 0);
});

test("adiar lições admite uma parte menor, várias lições ou a lição indicada por posição", async () => {
  for (const [draft, reach] of [
    ["Produza só o primeiro foco da lição inteira. Deixe as outras lições apenas planejadas.", focus],
    ["Produza a segunda lição completa de hoje. Deixe as demais lições no plano.", { tipo: "licoes", numeros: [2] }],
    ["Produza as lições de Ondas e Som. Mantenha as outras lições somente no plano.", { tipo: "licoes", titulos: ["Ondas", "Som"] }],
    ["Produza o curso inteiro. Não deixe as outras lições só planejadas.", all],
    ["Termine todas as lições. Se faltar tempo, deixe as demais lições planejadas.", all],
    ["Produza o curso inteiro. Deixe as demais lições planejadas para o semestre seguinte prontas também.", all]
  ]) {
    const row = { ...fresh(), draft };
    beginCourseTurn(row, pair);
    await fixture().run(row, [proposal(row, reach)]);
    assert.equal(row.proposal.reach.tipo, reach.tipo);
  }
});

test("o total fixo reconhece contagens inequívocas sem confundir limites, intervalos ou sugestões", () => {
  for (const [request, total] of [
    ["Quero um curso de três lições, por favor.", 3],
    ["Monte um curso com duas lições sem pressa.", 2],
    ["Até sexta, quero um curso de três lições.", 3],
    ["Ou seja, quero um curso de três lições.", 3],
    ["Quero um curso de três lições que não seja longo.", 3],
    ["Quero um curso de exatamente três lições.", 3],
    ["Planeje as quatro lições.", 4],
    ["Mantenha no plano as três áreas e as 19 lições do programa anexado.", 19],
    ["Quero as duas lições do curso.", 2],
    ["Quero um curso de onze lições.", 11],
    ["Produza o módulo em um só curso com as três lições do programa.", 3],
    ["Quero um curso de cento e vinte e três lições.", 123],
    ["Quero um curso de 1000 lições.", 1000]
  ]) assert.equal(plannedLessons({}, request), total, request);

  for (const request of [
    "Produza a segunda lição do curso.",
    "Compare as 19 lições do programa com o meu plano.",
    "Um curso com as três lições iniciais de cada área seria suficiente?",
    "Mantenha no plano apenas exemplos das 19 lições do programa.",
    "Não conserve no plano as 19 lições do programa.",
    "Produza as duas primeiras lições do curso.",
    "Quero um curso de três lições iniciais.",
    "Quero um curso de três a cinco lições.",
    "Quero um curso de três lições a cinco lições.",
    "Quero um curso com 3 lições ou mais.",
    "Quero um curso com mais de três lições.",
    "Quero um curso de pelo menos três lições.",
    "Quero um curso de três lições no mínimo.",
    "Quero um curso de três lições no minimo.",
    "Quero um curso de três lições no máximo.",
    "Quero um curso de três lições no maximo.",
    "Quero um curso com três lições por módulo.",
    "Sugiro um curso de três lições.",
    "Sugiro começar com um curso de três lições.",
    "Um curso de três lições seria suficiente.",
    "Talvez um curso com três lições.",
    "Por exemplo, um curso com três lições.",
    "Não quero um curso de três lições.",
    "Que tal um curso de três lições?",
    "Quero um curso de três lições se for possível."
  ]) assert.equal(plannedLessons({}, request), undefined, request);

  for (const totalLicoes of [0, -1, 1.5, "3", Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => plannedLessons({ totalLicoes }, "Quero um curso de três lições."), { code: "invalid_turn" });
  }
  assert.equal(plannedLessons({ totalLicoes: 3 }, "Quero um curso de três lições."), 3);
  assert.throws(() => plannedLessons({ totalLicoes: 2 }, "Quero um curso de três lições."), { code: "invalid_turn" });
  assert.equal(plannedLessons({ totalLicoes: 120 }, "A divisão está aberta."), 120);
  assert.equal(plannedLessons({ totalLicoes: Number.MAX_SAFE_INTEGER }, ""), Number.MAX_SAFE_INTEGER);
  assert.equal(plannedLessons({ totalLicoes: null }, "A divisão está aberta."), undefined);
});

test("a seleção nomeada segue a identidade da lição e rejeita ambiguidade ou ausência", () => {
  const plan = order => ({
    curriculum: { modules: [{ id: "modulo", title: "Leitura", lessons: order.map(([id, title]) =>
      ({ id, title, microsequences: [{ id: "foco-" + id, title: "Foco " + id }] })) }] }
  });
  const before = mapTargets(plan([["a", "Introdução"], ["b", "Razões"], ["c", "Conclusão"]]));
  const after = mapTargets(plan([["b", "Razões"], ["a", "Introdução"], ["c", "Conclusão"]]));
  const reach = courseReach({ escopo: "producao", alcance: { tipo: "licoes", titulos: ["Razões"] } });
  assert.deepEqual(resolveTargets(reach, before).map(item => [item.id, item.path.licao]), [["foco-b", 2]]);
  assert.deepEqual(resolveTargets(reach, after).map(item => [item.id, item.path.licao]), [["foco-b", 1]]);
  const job = { reach, totalLessons: 3 };
  bindTargets(job, before);
  bindTargets(job, after);
  assert.equal(job.bound[0].id, "foco-b");
  assert.equal(job.bound[0].path.licao, 1);
  assert.throws(() => courseReach({ escopo: "producao", alcance: { tipo: "licoes", titulos: ["Razões", " Razões "] } }),
    { code: "invalid_turn" });
  const duplicate = mapTargets({ curriculum: { modules: [
    { title: "Módulo 1", lessons: [{ id: "l1", title: "Razões", microsequences: [{ id: "f1", title: "A" }] }] },
    { title: "Módulo 2", lessons: [{ id: "l2", title: " Razões ", microsequences: [{ id: "f2", title: "B" }] }] }
  ] } });
  assert.throws(() => resolveTargets({ tipo: "licoes", titulos: ["Razões"] }, duplicate), { code: "invalid_turn" });
  assert.throws(() => resolveTargets({ tipo: "licoes", titulos: ["Foco b"] }, before), { code: "invalid_turn" });
  assert.throws(() => resolveTargets({ tipo: "licoes", titulos: ["Ausente"] }, before), { code: "invalid_turn" });
  assert.deepEqual(resolveTargets({ tipo: "licoes", numeros: [2] }, after).map(item => item.lessonTitle), ["Introdução"]);
});

test("o total confirmado não tem teto curricular e continua devido até o mapa inteiro", () => {
  const total = 120;
  const lessons = Array.from({ length: total }, (_, index) => ({
    id: "licao-" + (index + 1), title: "Lição " + (index + 1),
    microsequences: [{ id: "foco-" + (index + 1), title: "Foco " + (index + 1) }]
  }));
  const map = mapTargets({ curriculum: { modules: [{ id: "modulo", title: "Módulo", lessons }] } });
  const job = { totalLessons: total };
  assert.equal(plannedLessons({ totalLicoes: total }, ""), total);
  checkLessonCount(job, map);
  job.totalLessons = total + 1;
  assert.throws(() => checkLessonCount(job, map), { code: "invalid_turn", message: /121 lições.*120/u });
});

test("o aceite conserva o total pedido e invalida o cartão se a base mudou", async () => {
  const f = fixture({ count: 3 });
  const row = { ...fresh(), draft: "Quero um curso de três lições, por favor. Produza o curso inteiro." };
  beginCourseTurn(row, pair);
  await f.run(row, [proposal(row, all)]);
  assert.equal(row.proposal.totalLessons, 3);
  const pending = row.proposal;
  row.draft = "Mudou o pedido.";
  await assert.rejects(acceptCourseProposal(row, pending.id, f.api), { code: "course_revision_conflict" });
  assert.equal(row.proposal, pending);
  row.draft = "";
  await acceptCourseProposal(row, pending.id, f.api);
  assert.equal(row.job.totalLessons, 3);
  assert.equal(row.job.reach.tipo, "curso");
});

test("a lição prometida pelo nome segue o título mesmo em outra posição", async () => {
  const f = fixture({ count: 3, repeated: true, lessonTitles: ["Razões", "Introdução"] });
  const row = await f.accepted({ tipo: "licoes", titulos: ["Introdução"] });
  await f.run(row, [done]);
  const reviews = f.calls.filter(item => item.name === "preparar_revisao");
  assert.deepEqual(reviews.map(item => item.args), [{ percurso: true, modulo: 1, licao: 2, microssequencia: 1 }]);
  assert.match(row.history.at(-1).text, /a lição “Introdução”/u);
});

test("reler o segundo homônimo mantém o caminho e veda corrigir a unidade do primeiro", async () => {
  const f = fixture({ count: 3, repeated: true });
  const row = await f.accepted(all, "revisao", true);
  Object.assign(row.job, { saved: false, inspected: false, finished: [],
    reread: f.micros.slice(0, 2).map(item => item.id), rereadTarget: f.micros[2].id,
    correction: "Registro", repair: { foco: "Registro", falha: { alvo: "Registro" }, revisaoSolicitada: true } });
  const edit = { acao: "operar", operacao: "aplicar_correcoes", argumentos: {
    correcoes: [{ unidade: "Tela 0", conteudo: content("Tela 0") }]
  } };
  await f.run(row, [edit, pause]);
  const view = f.calls.find(item => item.name === "preparar_revisao");
  assert.deepEqual(view.args, { modulo: 1, licao: 2, microssequencia: 1 });
  assert.equal(f.calls.some(item => item.name === "aplicar_correcoes"), false);
  assert.equal(row.job.rereadTarget, f.micros[2].id);
  assert.equal(row.job.reread.length, 2);
});

test("a reaplicação aceita o nome da operação junto das unidades sem trocar o foco nem perder o requisito", async () => {
  const f = fixture();
  const row = await f.accepted(focus);
  const unidade = "Tela 0";
  const operacao = "registrar_aplicacoes_instrucionais";
  const requisito = "Escolher a medida na régua";
  row.job.reapply = { target: "Registro", changes: [{ unidade, conteudo: content(unidade) }] };
  row.job.repair = { exigencias: [{ unidade, tarefas: [requisito] }] };
  const item = { unidade, modo: "practice", praticas: [{ requisito, oportunidade: "Conferir outra peça." }] };
  const decision = { operacao, microssequencia: "Registro", unidades: [item] };
  await f.run(row, [
    { ...decision, microssequencia: "Limites" },
    { ...decision, operacao: "aplicar_correcoes" },
    { ...decision, unidades: [{ ...item, praticas: [] }] },
    decision,
    pause
  ]);
  assert.deepEqual(f.calls.filter(c => c.name === operacao).map(c => c.args), [
    { microssequencia: "Registro", unidades: [item] }
  ]);
  assert.equal(f.calls.some(c => c.name === "aplicar_correcoes"), false);
});

test("uma falha de outra tela após a emenda pede nova proposta antes de gastar com reparos", async () => {
  const f = fixture();
  const row = await f.accepted(focus, "revisao", true);
  Object.assign(row.job, { correction: "Registro", reviewLimit: { capitulo: false, unidades: ["Outra prática"] },
    repair: { foco: "Registro", falha: { alvo: "Tela 0" }, alvo: { unidade: 1 },
      motivos: [{ reason: "O título contradiz a tabela." }] } });
  await f.run(row, []);
  assert.match(row.history.at(-1).text, /Tela 0.*fora da mudança autorizada.*título contradiz/u);
  assert.equal(row.job.progress.halted, row.history.at(-1).text);
  assert.equal(f.calls.some(c => c.name === "aplicar_correcoes"), false);
});

test("a troca vazia pede nova composição só da tela autorizada, sem gravar a tentativa", async () => {
  const f = fixture({ count: 3 });
  const row = await f.accepted(focus, "revisao", true);
  const previous = f.api.requestCourseApi;
  f.api.requestCourseApi = async (path, request) => {
    const result = await previous(path, request);
    if (path.endsWith("/preparar_revisao")) result.context = {
      studyUnits: ["Tela 0", "Tela 1"].map(title => ({ studyUnit: { title, role: "theory",
        content: [{ ...content(title).content[0], id: "p", version: "1.0.0" }] } }))
    };
    return result;
  };
  const alterar = { capitulo: false, unidades: ["Tela 0"], estrutura: false };
  Object.assign(row.job, { correction: "Registro", reviewLimit: { capitulo: false, unidades: ["Tela 0"] },
    repair: { foco: "Registro", falha: { alvo: "Registro" }, alterar, revisaoSolicitada: true } });
  await f.run(row, [
    context => {
      assert.deepEqual(context.camposEditaveis.map(item => item.unidade), ["Tela 0"]);
      return { unidade: "Tela 0", trocas: [{ campo: 1, modo: "substituir", texto: "" }] };
    },
    context => {
      assert.equal(context.camposEditaveis, undefined);
      assert.deepEqual(context.telasAutorizadas.unidades, ["Tela 0"]);
      assert.equal(context.reparo.alterar.recompor, true);
      return pause;
    }
  ]);
  assert.equal(f.calls.some(c => c.name === "aplicar_correcoes"), false);
});

test("a releitura estrutural extensa entrega os campos inteiros do recorte sem reenviar o planejamento", async () => {
  const f = fixture({ count: 3 });
  const row = await f.accepted(focus, "revisao", true);
  const previous = f.api.requestCourseApi;
  f.api.requestCourseApi = async (path, request) => {
    const result = await previous(path, request);
    if (path.endsWith("/preparar_revisao")) result.context = {
      explicacoes: [{ microssequencia: "Registro", proposta: "Contexto curricular. ".repeat(10000),
        conteudo: content("Abertura"), reconciliacao: [{ recurso: 1, trecho: "Trecho", ideias: [1] }] }],
      studyUnits: ["Tela 0", "Tela 1"].map(title => ({ studyUnit: { title, role: "theory", ...content(title) } }))
    };
    return result;
  };
  const alterar = { capitulo: true, unidades: ["Tela 0"], estrutura: true, recompor: true };
  Object.assign(row.job, { correction: "Registro", reviewLimit: { capitulo: true, unidades: ["Tela 0"] },
    repair: { foco: "Registro", falha: { alvo: "Registro" }, alterar, revisaoSolicitada: true } });
  await f.run(row, [context => {
    assert.equal(context.leituraDoReparo, undefined);
    assert.equal(context.camposEditaveis, undefined);
    assert.deepEqual(context.telasEditaveis.map(item => item.titulo), ["Registro"]);
    assert.deepEqual(context.telasEditaveis[0].campos.map(field => field.valor), ["Abertura", "Trecho"]);
    assert.match(context.tarefa, /capítulo de consulta/u);
    assert.doesNotMatch(context.tarefa, /correcoes:/u);
    assert.deepEqual(context.reparo.alterar.unidades, []);
    return { mudancas: [{ campo: context.telasEditaveis[0].campos[1].campo, valor: "Texto ajustado." }] };
  }, context => {
    assert.deepEqual(context.telasEditaveis.map(item => item.titulo), ["Tela 0"]);
    assert.deepEqual(context.telasEditaveis[0].campos.map(field => field.valor), ["Tela 0", "Trecho"]);
    assert.match(context.tarefa, /correcoes:/u);
    assert.match(context.tarefa, /unidade de ensino/u);
    assert.equal(context.reparo.alterar.capitulo, false);
    return pause;
  }]);
  assert.equal(row.job.screenDraft.parts.length, 1);
  assert.equal(row.job.screenDraft.parts[0].answer.mudancas[0].valor, "Texto ajustado.");
  assert.equal(f.calls.some(c => c.name === "aplicar_correcoes"), false);
});

test("a correção direta do guia é restrita ao reparo solicitado, sem aceitar outra operação, curso ou alvo", async () => {
  const f = fixture({ count: 3 });
  const row = await f.accepted(focus);
  row.job.correction = "Registro";
  row.job.repair = { foco: "Registro", falha: { alvo: "Registro" } };
  const fix = unidade => {
    const conteudo = content(unidade);
    conteudo.content[0].data.text = "Trecho corrigido";
    return { correcoes: [{ unidade, conteudo }] };
  };
  await f.run(row, [
    { ...fix("Tela 0"), operacao: "salvar_mapa_curricular" },
    { ...fix("Tela 0"), curso: "Outro" },
    fix("Tela 2"),
    { correcoes: [{ unidade: "Tela 0", conteudo: content("Tela 0") }] },
    fix("Tela 0"),
    pause
  ]);
  assert.deepEqual(f.calls.filter(c => c.name === "aplicar_correcoes").map(c => c.args), [fix("Tela 0")]);
  assert.equal(f.calls.some(c => c.name === "salvar_mapa_curricular"), false);
});

test("uma base fora da encomenda impede a redação antes da inferência, mesmo com homônimo pronto", async () => {
  const f = fixture();
  const row = await f.accepted({ tipo: "licoes", numeros: [2] });
  const first = f.micros[1];
  first.title = f.micros[0].title;
  const next = f.micros[2];
  const { plan } = await f.api.loadAuthoringPlan();
  plan.parts = [{ microsequences: [{ ...f.micros[0], studyUnitCount: 1 }] }];
  next.dependencyMicrosequenceIds = [first.id];
  await f.run(row, []);
  assert.ok(row.job.blocked.includes(first.title));
  assert.ok(row.job.blocked.includes(next.title));
  assert.equal(row.job.bound.length, 1);
  assert.equal(row.job.bound[0].id, next.id);
  assert.equal(row.job.material, undefined);
  plan.parts[0].microsequences.push({ ...first, studyUnitCount: 1 });
  await f.run(row, [context => {
    assert.equal(context.proximoPasso.foco.titulo, next.title);
    return pause;
  }]);
});

test("O planejamento por lição continua aberto quando um conjunto extenso de fontes não fixa o número", async () => {
  const { acceptOutline, nextLesson } = await import("../../src/assist/courseAuthoringPlanning.js");
  const job = { request: "Organize o conjunto sem fixar o tamanho.", reach: { tipo: "curso" } };
  const result = { publico: "Estudantes", preRequisitos: [], modulos: [{ titulo: "Módulo", objetivo: "Interpretação",
    licoes: Array.from({ length: 7 }, (_, i) => ({ titulo: "Tema " + (i + 1), objetivo: "Distinguir casos" })) }] };
  const outline = acceptOutline(result, job);
  assert.equal(nextLesson(outline).total, 7);
  assert.throws(() => acceptOutline(result, { ...job, totalLessons: 6 }), /plano aceito/);
});

test("Conferir a emenda mantém a competência 3 quando o item correspondente do programa é 4", async () => {
  const { reviewPreviousChoices, verifyChoices, checkReapplication } = await import("../../src/assist/courseAuthoringInspection.js");
  const unidade = "Amostra";
  const tarefa = "Escolher o horário de coleta";
  const review = { microssequencia: "Coleta", repertorio: { evidencias: [{ posicao: 3, enunciado: tarefa }] },
    coberturaDoFoco: [{ posicao: 4, enunciado: "Horários de coleta" }],
    escolhasAnteriores: [{ unidade, aplicacao: { cobertura: [4], praticas: [{ requisito: 3, oportunidade: "Turno novo" }] } }],
    unidadesCorrigidas: [{ unidade, conteudo: { title: unidade, role: "practice", response: { data: { question: "Quando coletar?" } } } }] };
  review.unidadesCorrigidas[0].conteudo.content = [{ data: { text: "Horários disponíveis" } }];
  assert.throws(() => verifyChoices({ conferidas: [{ unidade, trecho: "Horários disponíveis", motivo: "Mesma tabela" }] }, review),
    /pergunta completa/);
  const req = reviewPreviousChoices(review, "Escolha o horário.");
  assert.deepEqual(req.escolhasAnteriores[0].cobertura, ["Horários de coleta"]);
  assert.equal(req.escolhasAnteriores[0].pratica[0].requisito, tarefa);
  const decide = desempenhos => verifyChoices({ conferidas: [{ unidade, trecho: "Quando coletar?",
    motivo: "Mesma decisão", desempenhos }] }, review);
  for (const status of [undefined, [], ["ausente"], ["exigido", "exigido"]]) assert.throws(() => decide(status), /desempenhos/);
  const { unidades } = decide(["exigido"]).argumentos;
  assert.deepEqual(unidades[0].praticas[0].dimensoesVariadas, []);
  assert.equal(review.escolhasAnteriores[0].aplicacao.praticas[0].dimensoesVariadas, undefined);
  const check = () => checkReapplication([{ unidade, tarefas: [tarefa] }], review.unidadesCorrigidas,
    review.repertorio.evidencias, unidades, review.coberturaDoFoco);
  check();
  unidades[0].praticas[0].requisito = 4;
  assert.throws(check, /demonstrar o requisito/);
  const prior = review.escolhasAnteriores[0].aplicacao.praticas[0];
  assert.equal(prior.requisito, 3);
  prior.dimensoesVariadas = ["case_or_data"];
  assert.deepEqual(decide(["exigido"]).argumentos.unidades[0].praticas[0].dimensoesVariadas, ["case_or_data"]);
  assert.equal(decide(["exigido"]).argumentos.unidades[0].modo, "practice");
  // A practice can explain a previously introduced idea.
  const application = review.escolhasAnteriores[0].aplicacao;
  application.explicacoes = [{ ideia: 1, formas: ["contrast"] }];
  const mixed = decide(["exigido"]).argumentos.unidades[0];
  assert.equal(mixed.modo, "mixed");
  assert.deepEqual(mixed.ideiasIntroduzidas, []);
  assert.deepEqual(mixed.explicacoes, application.explicacoes);
  assert.deepEqual(mixed.praticas, [prior]);
  prior.requisito = 4;
  assert.equal(reviewPreviousChoices(review, "Escolha."), undefined);
});
for (const interrupted of ["corte", "revisão"]) {
test("uma emenda interrompida por " + interrupted + " volta à conferência sem gravar", async () => {
  const f = fixture({ count: 0 });
  const row = await f.accepted(focus, "producao", true);
  const { plan } = await f.api.loadAuthoringPlan();
  plan.parts = [{ title: "Leitura de séries", microsequences: [{ title: "Registro", studyUnitCount: 0 }] }];
  plan.instructionalAnalysisUnits = [{ statement: "Dado observado" }];
  plan.evidenceRequirements = [{ statement: "Reconhecer um caso" }];
  const chapter = content("Primeira medição");
  chapter.content.push(...content("Fim").content);
  chapter.content[1].data.text = "Ausência de leitura vale zero.";
  row.usage = [{ operation: "materializar_parte", finishReason: "length" }];
  Object.assign(row.job, {
    finished: ["salvar_parte", "vincular_repertorio_instrucional"],
    design: { focus: "Registro", args: { analise: [1], evidencias: [1] } },
    extension: { elemento: "capitulo", motivo: "Distinguir zero e ausência." },
    material: { microssequencia: "Registro", unidades: [],
      explicacoes: [{ conteudo: chapter, fontes: [], reconciliacao: [1, 2].map(recurso => ({
        recurso, papel: recurso === 1 ? "introduced" : "established", ideias: [1], requisitos: [1], motivo: "Leitura."
      })) }] },
    progress: { halted: "Pausa", refusal: { codigo: "provider_output_incomplete" }, costs: {} }
  });
  const { canAmendChapter, fingerprint } = await import("../../src/assist/courseAuthoringProgress.js");
  if (interrupted === "revisão") {
    const old = await fingerprint([row.job.revision, "materializar_parte", ["completar", "capitulo", null, null, null, [], []], null]);
    row.usage[0].finishReason = "stop";
    row.job.comparison = { version: "lote", reviews: [{ inputs: "leitura", checked: [
      { posicao: 0, trecho: "Ausência de leitura", motivo: "O valor é desconhecido." }
    ] }] };
    row.job.progress = { reads: [], costs: {}, halted: "Pausa", issues: [{ key: old, versions: ["outro"] }] };
    for (const comparison of [{ targetChecked: true }, { reviews: [null] }, { reviews: [{ inputs: "x", checked: [] }] }]) {
      assert.equal(canAmendChapter({ ...row.job, comparison: { ...row.job.comparison, ...comparison } }, row.usage), false);
    }
    const unchanged = structuredClone(row);
    unchanged.job.progress.issues[0].versions = [await fingerprint(unchanged.job.material)];
    await assert.rejects(f.run(unchanged, []));
    assert.equal(unchanged.job.comparison.targetChecked, true);
    assert.equal(canAmendChapter(unchanged.job, unchanged.usage), false);
    assert.ok(unchanged.job.progress.halted);
  }
  assert.ok(canAmendChapter(row.job, row.usage));
  for (const patch of [{ attemptedTextRepair: true }, { extension: {} }, { pending: {} }, { uncertain: true },
    { design: { focus: "Outro" } }, { correction: true }, { scope: "revisao" }]) {
    assert.equal(canAmendChapter({ ...row.job, ...patch }, row.usage), false);
  }
  assert.equal(canAmendChapter(row.job, [{ ...row.usage[0], finishReason: interrupted === "corte" ? "stop" : "length" }]), false);
  const reopened = structuredClone(row);
  const pause = new Error("próxima etapa");
  const texto = "Sem leitura, não se sabe se o valor era zero.";
  await assert.rejects(f.run(reopened, [request => {
    assert.equal(request.proximoPasso.operacao, "emendar_rascunho");
    assert.equal(request.telas[0].campos[1].at(-1), chapter.content[1].data.text);
    return { trocas: [{ posicao: 0, campo: 2, texto }] };
  }, () => { throw pause; }]), pause);
  assert.deepEqual(reopened.job.material.explicacoes[0].conteudo.content.map(item => item.data.text), ["Trecho", texto]);
  assert.equal(reopened.job.extension, undefined);
  if (interrupted === "revisão") assert.equal(reopened.job.progress.issues.length, 2);
  assert.equal(f.calls.some(c => ["salvar_parte", "materializar_parte", "vincular_repertorio_instrucional"].includes(c.name)), false);
});
}

test("retomar a conferência de atividades recupera o rascunho sem repetir a redação nem gravar antes da revisão", async () => {
  const f = fixture({ count: 0 });
  const row = await f.accepted(focus, "producao", true);
  const { plan } = await f.api.loadAuthoringPlan();
  plan.parts = [{ title: "Leitura de séries", microsequences: [{ title: "Registro", studyUnitCount: 0 }] }];
  plan.instructionalAnalysisUnits = [{ statement: "Dado observado" }];
  plan.evidenceRequirements = [{ statement: "Reconhecer um caso" }];
  row.usage = [{ stage: "revisao", operation: "testar_transferencia", finishReason: "stop" }];
  const material = {
    microssequencia: "Registro", explicacoes: [{ conteudo: content("Uma série") }],
    unidades: [
      { posicao: 1, conteudo: { ...content("Primeiro dia"), role: "theory" },
        aplicacaoPedagogica: { ideiasIntroduzidas: [1], explicacoes: [{ ideia: 1, formas: ["plain_definition"] }] } },
      { posicao: 2, conteudo: { ...content("Segundo dia"), role: "practice",
        response: { package: "aralearn.response.choice", version: "1.0.0", data: {
          question: "Quando houve coleta?", selectionMode: "single", selectionCriterion: "correct", answerIds: ["a"],
          options: [{ id: "a", text: "Ontem" }, { id: "b", text: "Hoje" }] } } },
        aplicacaoPedagogica: { ideiasUtilizadas: [1], praticas: [{ requisito: 1, oportunidade: "Ler a série" }] } }
    ]
  };
  Object.assign(row.job, {
    material, finished: ["salvar_parte", "vincular_repertorio_instrucional"],
    design: { focus: "Registro", args: { analise: [1], evidencias: [1] } },
    progress: { halted: "Ajustar pedido", refusal: { codigo: "invalid_turn" }, costs: {} }
  });
  const reopened = structuredClone(row);
  const pause = new Error("pausa da leitura");
  await assert.rejects(f.run(reopened, [context => {
    assert.equal(context.proximoPasso.operacao, "resolver_atividade");
    throw pause;
  }]), pause);
  assert.equal(reopened.job.progress.halted, undefined);
  assert.equal(reopened.job.transferReviewVersion, 2);
  assert.deepEqual(reopened.job.material, material);
  assert.equal(f.calls.some(c => ["salvar_parte", "materializar_parte", "vincular_repertorio_instrucional"].includes(c.name)), false);
});

test("um capítulo interrompido retoma pelos passos da mesma parte sem refazer vínculos nem gravar uma fração", async () => {
  const f = fixture({ count: 0 });
  const row = await f.accepted(focus, "producao", true);
  const { plan } = await f.api.loadAuthoringPlan();
  plan.parts = [{ title: "Leitura de séries", microsequences: [{ title: "Registro", studyUnitCount: 0 }] }];
  plan.instructionalAnalysisUnits = [{ statement: "Dado observado" }];
  plan.evidenceRequirements = [{ statement: "Reconhecer um caso" }];
  row.usage = [{ operation: "materializar_parte", finishReason: "length" }];
  Object.assign(row.job, {
    finished: ["salvar_parte", "vincular_repertorio_instrucional"],
    design: { focus: "Registro", args: { analise: [1], evidencias: [1] } },
    teachingBasis: { target: 1, basis: { premissas: [], passos: ["Ler a série", "Verificar a lacuna"] } },
    progress: { halted: "Ajustar pedido", refusal: { codigo: "provider_output_incomplete" }, costs: {} }
  });
  const section = text => ({
    content: [{ package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } }],
    reconciliacao: [{ recurso: 1, papel: "introduced", ideias: [1], requisitos: [1], motivo: text }],
    fontes: [], guiaDaUnidade: { termos: [text] }
  });
  const stopped = new Error("pausa entre seções");
  const portion = text => context => {
    assert.deepEqual(context.secao.passos, [text]);
    return section(text);
  };
  await assert.rejects(f.run(row, [portion("Ler a série"), () => { throw stopped; }]), stopped);
  assert.equal(row.job.chapterSections.done, 1);
  assert.equal(row.job.material, undefined);
  const reopened = structuredClone(row);
  await assert.rejects(f.run(reopened, [portion("Verificar a lacuna"), () => { throw stopped; }]), stopped);
  const { material, unitGuide } = reopened.job;
  assert.equal(reopened.job.chapterSections, undefined);
  assert.deepEqual(material.explicacoes[0].conteudo.content.map(x => x.data.text), unitGuide.termos);
  assert.deepEqual(unitGuide.termos, ["Ler a série", "Verificar a lacuna"]);
  assert.deepEqual(material.explicacoes[0].reconciliacao.map(x => x.recurso), [1, 2]);
  assert.equal(material.unidades.length, 0);
  assert.equal(f.calls.some(c => ["salvar_parte", "materializar_parte", "vincular_repertorio_instrucional"].includes(c.name)), false);
});
