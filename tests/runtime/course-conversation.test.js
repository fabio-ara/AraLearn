import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { acceptCourseProposal, beginCourseTurn, recordDecision, runCourseTurn } from "../../src/assist/courseAuthoring.js";
import { readCourseDocument, documentWindows, restoreCourseTexts } from "../../src/assist/courseAuthoringDocuments.js";
import { createCourseProviderSession } from "../../src/assist/courseProviderSession.js";
import { courseConversation } from "../../supabase/functions/_shared/aralearn-authoring/courseConversation.js";

test("só um corte confirmado no capítulo atual oferece a nova estratégia de retomada", async () => {
  const { canDivideChapter } = await import("../../src/assist/courseAuthoringProgress.js");
  const job = {
    scope: "producao", bound: [{ number: 3, title: "Intervalos" }], design: { focus: "Intervalos" },
    teachingBasis: { target: 3, basis: { passos: ["Início", "Fim"] } },
    progress: { halted: "Parada", refusal: { codigo: "provider_output_incomplete" } }
  };
  const usage = [{ operation: "materializar_parte", finishReason: "length" }];
  assert.equal(canDivideChapter(job, usage), true);
  for (const patch of [{ chapterSections: {} }, { uncertain: true }, { scope: "revisao" }, { pending: {} },
    { bound: [{ number: 2, title: "Intervalos" }] }, { design: { focus: "Outro" } },
    { material: {} }, { teachingBasis: { target: 3, basis: { passos: ["Único"] } } }]) {
    assert.equal(canDivideChapter({ ...job, ...patch }, usage), false);
  }
  for (const next of [{ operation: "conferir", finishReason: "length" },
    { operation: "materializar_parte", finishReason: "stop" }]) {
    assert.equal(canDivideChapter(job, [...usage, next]), false);
  }
});

test("só se retoma a leitura interrompida de atividades do rascunho com o contrato anterior", async () => {
  const { canRecheckPractice } = await import("../../src/assist/courseAuthoringProgress.js");
  const job = { scope: "producao", design: { focus: "Rotas" }, bound: [{ title: "Rotas" }],
    material: { microssequencia: "Rotas", unidades: [{ conteudo: { response: { package: "aralearn.response.choice" } } }] },
    progress: { halted: "Ajustar", refusal: { codigo: "invalid_turn" } } };
  const last = { stage: "revisao", operation: "testar_transferencia", finishReason: "stop" };
  assert.equal(canRecheckPractice(job, [last]), true);
  for (const patch of [{ transferReviewVersion: 2 }, { pending: {} }, { uncertain: true }, { inspectionTarget: {} },
    { material: null }, { design: null }, { scope: "revisao" }, { correction: "A" }, { bound: [{ title: "Mapas" }] }]) {
    assert.equal(canRecheckPractice({ ...job, ...patch }, [last]), false);
  }
  for (const patch of [{ stage: "producao" }, { operation: "conferir" }, { finishReason: "length" }]) {
    assert.equal(canRecheckPractice(job, [last, { ...last, ...patch }]), false);
  }
});

test("o aviso pede ajuste só quando retomar repetiria uma parada definitiva", async () => {
  const { needsCourseRequest } = await import("../../src/assist/courseAuthoringProgress.js");
  const halted = { progress: { halted: "Esclareça o pedido." }, finished: ["salvar_parte"], saved: true };
  assert.equal(needsCourseRequest(halted), true);
  assert.equal(needsCourseRequest({ ...halted, pending: { body: {} } }), false);
  assert.equal(needsCourseRequest({ ...halted, uncertain: true }), false);
  assert.equal(needsCourseRequest({ ...halted, reapply: {} }), false);
  assert.equal(needsCourseRequest({ ...halted, finished: ["materializar_parte"] }), false);
  assert.equal(needsCourseRequest({ ...halted, finished: ["materializar_parte"], material: {} }), true);
  assert.equal(needsCourseRequest({ saved: true, blocked: "Pausa solicitada." }), false);
});

const pair = { providerId: "deepseek", model: "deepseek-flash" };
const proposal = { acao: "propor", titulo: "Título indicado", objetivo: "Justificar uma decisão.",
  texto: "Planejar a análise de dois casos.", escopo: "planejamento" };
const request = { acao: "operar", operacao: "salvar_mapa_curricular", argumentos: { modulos: [] } };
const done = { acao: "responder", texto: "Planejamento confirmado." };
const fresh = () => ({ thread: randomUUID(), draft: "Um pedido aberto.", staged: [], history: [], documents: [] });

function fixture() {
  const courseId = randomUUID();
  const generation = randomUUID();
  const calls = [];
  let revision = 1;
  const api = {
    getCourse: async () => ({ courseId, revision, ownership: "owned", canEdit: true }),
    getCourseCreationGeneration: async () => generation,
    createCourse: async body => { calls.push(body); return { courseId }; },
    loadCourseSources: async () => ({ items: [] }),
    loadAuthoringPlan: async () => ({ courseRevision: revision, plan: {
      curriculum: { modules: [{ lessons: [{ microsequences: [{}] }] }] }
    } }),
    requestCourseApi: async (path, { body }) => {
      const name = path.split("/").at(-1);
      calls.push({ name, body });
      if (name === "acquire") return { status: "held" };
      if (name === "guides") return {
        operations: body.operations.map(name => ({ name })), guides: [], readings: ["consultar_planejamento"],
        planning: ["salvar_mapa_curricular"], production: ["materializar_parte"]
      };
      if (name === "salvar_mapa_curricular") revision = 2;
      return { revision };
    }
  };
  const run = (row, choices, overrides = {}) => runCourseTurn({
    row, api, active: () => true, config: pair, signal: new AbortController().signal,
    infer: async () => { assert.ok(choices.length); return choices.shift(); },
    save: async () => {}, created: async (row, id) => { row.courseId = id; }, changed: async () => {},
    ...overrides
  });
  return { api, courseId, generation, run, calls, change: () => revision++ };
}

test("somente um aceite da proposta vigente cria o curso. A retomada preserva geração, identidade e escopo", async () => {
  const { api, run, calls, generation } = fixture();
  const row = fresh();
  beginCourseTurn(row, pair);
  await run(row, [proposal]);
  assert.equal(calls.some(item => item.title), false);
  const id = row.proposal.id;
  await assert.rejects(acceptCourseProposal(row, randomUUID(), api));
  await acceptCourseProposal(row, id, api);
  assert.equal(row.job.creation.creationGeneration, generation);
  assert.equal(row.history.at(-1).decision, "Aceita");
  const command = structuredClone(row.job.creation);
  await assert.rejects(run(row, [], { created: async () => { throw new Error("resposta perdida"); } }), /perdida/u);
  const restored = structuredClone(row);
  await run(restored, [request, done]);
  assert.deepEqual(calls.filter(item => item.title), [command, command]);
  assert.equal(restored.job, null);
  assert.equal(calls.filter(item => item.name === "salvar_mapa_curricular").length, 1);
  assert.equal(calls.some(item => item.name === "materializar_parte"), false);
  await assert.rejects(acceptCourseProposal(restored, id, api));
});

test("uma interrupção após a gravação preserva o alvo da próxima inspeção sem repetir a escrita", async () => {
  const { api, courseId, run, calls } = fixture();
  const row = { ...fresh(), courseId, title: "Oficina" };
  beginCourseTurn(row, pair);
  Object.assign(row.job, { scope: "producao", revision: 1, pending: {
    name: "materializar_parte", body: { courseId, revision: 1, args: { microssequencia: "Ler a ficha" },
      operationId: randomUUID() }
  } });
  let checkpoint;
  api.getCourse = async () => { throw new Error("leitura interrompida"); };
  await assert.rejects(run(row, [], { save: async () => { checkpoint = structuredClone(row.job); } }),
    /leitura interrompida/u);
  assert.equal(checkpoint.pending, null);
  assert.equal(checkpoint.inspectionTarget, "Ler a ficha");
  assert.deepEqual(checkpoint.targets, ["Ler a ficha"]);
  assert.equal(calls.filter(item => item.name === "materializar_parte").length, 1);
});

test("a correção que invalida a aplicação exige nova decisão sobre a unidade antes do parecer", async () => {
  for (const recovered of [true, false]) {
    const { api, courseId, run } = fixture();
    const row = { ...fresh(), courseId, title: "Oficina" };
    const target = "Ler a ficha";
    const unit = { unidade: 1, conteudo: { title: "Letra no quadro", role: "theory" } };
    const previous = api.requestCourseApi;
    const commands = [];
    api.requestCourseApi = async (path, options) => {
      const name = path.split("/").at(-1);
      commands.push(name);
      if (name === "aplicar_correcoes") return { revision: 1, recovered,
        context: recovered ? undefined : { aplicacaoInstrucional: { estado: "invalidada_por_conteudo" } } };
      const response = await previous(path, options);
      if (name === "guides") response.production.push("registrar_aplicacoes_instrucionais");
      return response;
    };
    beginCourseTurn(row, pair);
    Object.assign(row.job, { scope: "producao", permitted: [target], correction: target, revision: 1, pending: {
      name: "aplicar_correcoes", body: { courseId, revision: 1, args: { correcoes: [unit] }, operationId: randomUUID() }
    } });
    let step = 0;
    await assert.rejects(run(row, [], {
      infer: async ({ context }) => {
        assert.deepEqual(context.reaplicacao.unidadesCorrigidas, [unit]);
        assert.equal(context.reaplicacao.microssequencia, target);
        assert.ok(commands.includes("preparar_revisao"));
        assert.ok(commands.includes("consultar_repertorio_instrucional"));
        step++;
        return { acao: "operar", operacao: "registrar_aplicacoes_instrucionais",
          argumentos: { microssequencia: step === 1 ? "Fora do pedido" : target, unidades: [{ unidade: 1 }] } };
      },
      save: async () => { if (row.job?.inspectionTarget) throw new Error("ponto de controle"); }
    }), /ponto de controle/u);
    assert.equal(step, 2);
    assert.equal(commands.filter(name => name === "registrar_aplicacoes_instrucionais").length, 1);
    assert.ok(!commands.includes("registrar_inspecao"));
    assert.equal(row.job.inspectionTarget, target);
    assert.equal(row.job.reapply, null);
  }
});

test("a posição ambígua permite nova referência e o conflito de revisão interrompe a rodada", async () => {
  for (const code of ["ambiguous_human_reference", "course_revision_conflict"]) {
    const { api, courseId, run } = fixture();
    const row = { ...fresh(), courseId, title: "Oficina" };
    const send = api.requestCourseApi;
    api.requestCourseApi = async (path, options) => {
      if (path.endsWith("/consultar_planejamento") && options.body.args.microssequencia === 1) {
        throw Object.assign(new Error("Posição repetida"), { code, status: 409 });
      }
      return send(path, options);
    };
    beginCourseTurn(row, pair);
    const choices = [{ acao: "operar", operacao: "consultar_planejamento", argumentos: { microssequencia: 1 } },
      { acao: "responder", texto: "Preciso do título." }];
    if (code === "course_revision_conflict") {
      await assert.rejects(run(row, choices), { code });
      assert.equal(choices.length, 1);
    } else {
      await run(row, choices);
      assert.equal(row.history.at(-1).text, "Preciso do título.");
    }
  }
});

test("mudança concorrente, recusa e substituição conservam a comparação e invalidam o aceite", async () => {
  const { api, run, change, courseId } = fixture();
  const row = { ...fresh(), courseId, title: "Mesmo título" };
  for (const decision of ["Recusada", "Substituída por um novo pedido", "Invalidada por mudança da base"]) {
    row.draft = "Ajustar o plano.";
    beginCourseTurn(row, pair);
    await run(row, [{ ...proposal, comparacao: "Antes e depois." }]);
    const id = row.proposal.id;
    if (decision === "Recusada") recordDecision(row, decision);
    else if (decision.startsWith("Substituída")) {
      row.draft = "Outra revisão.";
      beginCourseTurn(row, pair);
      await run(row, [done]);
    } else change();
    await assert.rejects(acceptCourseProposal(row, id, api));
    assert.equal(row.history.find(item => item.id === id).decision, decision);
  }
  assert.equal(structuredClone(row).history.filter(item => item.text.includes("Antes e depois.")).length, 3);
});

test("um provedor atrasado não pode atuar depois da pausa ou substituir outra conversa", async () => {
  const { run } = fixture();
  const row = fresh();
  beginCourseTurn(row, pair);
  const abort = new AbortController();
  await assert.rejects(run(row, [], { signal: abort.signal, infer: async () => {
    abort.abort();
    return proposal;
  } }), { code: "paused" });
  assert.equal(row.proposal, undefined);
  assert.equal(row.history.length, 1);
  assert.equal(row.job.request, row.history[0].text);
});

test("uma revisão não confirmada e um plano sem lições não são aceitos como material concluído", async () => {
  const { api, run } = fixture();
  const row = fresh();
  beginCourseTurn(row, pair);
  await run(row, [{ ...proposal, escopo: "producao", pedidoExpresso: "fora do pedido", ate: "fim" }, proposal]);
  assert.equal(row.proposal.scope, "planejamento");
  await acceptCourseProposal(row, row.proposal.id, api);
  api.loadAuthoringPlan = async () => ({ courseRevision: 2, plan: { curriculum: { modules: [] } } });
  await run(row, [request, done, { acao: "pendencia", texto: "Faltam lições." }]);
  assert.equal(row.history.at(-1).text, "Faltam lições.");
  assert.ok(row.job);
});

test("uma geração indisponível não envia uma criação e uma tentativa expirada não recebe outra identidade", async () => {
  const { api, run } = fixture();
  const row = fresh();
  beginCourseTurn(row, pair);
  await run(row, [proposal]);
  const id = row.proposal.id;
  api.getCourseCreationGeneration = async () => "inválida";
  await assert.rejects(acceptCourseProposal(row, id, api));
  assert.equal(row.proposal.id, id);
  api.getCourseCreationGeneration = async () => null;
  await acceptCourseProposal(row, id, api);
  const original = structuredClone(row.job.creation);
  api.createCourse = async () => { throw Object.assign(new Error(), { status: 410 }); };
  await assert.rejects(run(row, []), { status: 410 });
  assert.deepEqual(row.job.creation, original);
});

test("a continuação relê o TXT autorizado sem guardar outra cópia ou confiar apenas no recibo", async () => {
  const content = "Regra\r\nExceção";
  const { hash, type, size } = await readCourseDocument(new File([content], "manual.txt"));
  const reference = { hash, type, size, link: { sourceId: "obra" }, passages: [] };
  const sources = [{ sourceId: "obra", revision: 5 }];
  const envelope = { courseId: "curso", revision: 9 };
  const api = { loadCourseSources: async () => ({ items: [{ attachments: [] }] }) };
  const retrieve = async (action, body) => {
    if (action === "texts") return { items: [{ contentHash: hash, byteSize: size }], nextCursor: null };
    assert.equal(action, "text");
    assert.deepEqual(body, { ...envelope, hash, sourceId: "obra", sourceRevision: 5 });
    return { contentHash: hash, content };
  };
  const docs = await restoreCourseTexts([reference], sources, retrieve, envelope, api);
  assert.equal(docs[0].passages[1].texto, "Exceção");
  assert.deepEqual(reference.passages, []);
  assert.deepEqual(await restoreCourseTexts([reference], [], assert.fail, envelope, api), [reference]);
  await assert.rejects(restoreCourseTexts([reference], sources, async (name, body) =>
    name === "texts" ? retrieve(name, body) : { contentHash: hash, content: content.replace("Regra", "Outra") }, envelope, api));
});

test("anexos mantêm linhas, acentos, par suplementar e a última condição", async () => {
  const long = "a".repeat(3199) + "𝄞" + "e\u0301".repeat(7000) + " não.";
  const item = await readCourseDocument(new File(["início\r\n" + long], "anexo.txt"));
  const windows = documentWindows([item]);
  assert.ok(windows.length > 1);
  const pieces = windows.flatMap(value => value.passagens).filter(item => item.linha === 2);
  assert.equal(pieces.map(item => item.trecho).join(""), long);
  assert.ok(pieces.every(item => item.trecho.isWellFormed()));
  await assert.rejects(readCourseDocument(new File([new Uint8Array([0xff])], "binario.txt")));
  await assert.rejects(readCourseDocument(new File(["a".repeat(256 * 1024 + 1)], "longo.txt")));
});

test("rotas de autoria não aceitam OAuth, instrução de acesso nem produção sob escopo de plano", async () => {
  const { courseId, api } = fixture();
  const principal = { actorId: randomUUID(), scopes: ["authoring:read", "authoring:write"], authenticationKind: "application" };
  const input = { principal, adapter: api, command: "materializar_parte",
    body: { courseId, runId: randomUUID(), operationId: randomUUID(), scope: "planejamento", args: {}, revision: 1 } };
  await assert.rejects(courseConversation(input), { status: 422 });
  await assert.rejects(courseConversation({ ...input, command: "alterar_acesso" }), { status: 422 });
  await assert.rejects(courseConversation({ ...input, principal: { ...principal, authenticationKind: "oauth" } }), { status: 403 });
});

test("a chave da conta é opcional, não entra no cache e fica isolada por sessão", async () => {
  let user = randomUUID();
  let response;
  const original = user;
  const api = { authClient: { getSession: () => ({ user: { id: user } }) },
    requestCourseApi: async (path, { body }) => {
      assert.equal(path, "/v1/account/deepseek");
      if (body.action === "save") response = { configured: true, apiKey: body.apiKey, connectionId: randomUUID() };
      return response;
    } };
  const session = createCourseProviderSession({ api });
  session.update({ ...pair, apiKey: randomUUID() });
  await session.remember({ sync: true });
  const other = createCourseProviderSession({ api });
  await other.restore();
  assert.equal(other.read().apiKey, session.read().apiKey);
  assert.equal(other.connection(pair.providerId).account, true);
  user = randomUUID();
  assert.notEqual(user, original);
  await assert.rejects(other.forget());
});
