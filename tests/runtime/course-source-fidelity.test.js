import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beginCourseTurn, acceptCourseProposal, runCourseTurn } from "../../src/assist/courseAuthoring.js";
import { compositionEvidence, readCourseDocument, documentWindows, windowCitations, restoreCourseTexts } from "../../src/assist/courseAuthoringDocuments.js";

const pair = { providerId: "deepseek", model: "deepseek-flash" };
const focus = { tipo: "focos", numeros: [1] };
const pendencia = { acao: "pendencia", texto: "Falta conferir a fonte." };
const linha = "A regra geral admite exceção registrada.\n";
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;
const resumo = { resumo: "Examine a ressalva.", citacoes: [] };
const fresh = () => ({ thread: randomUUID(), history: [], staged: [], documents: [],
  draft: "Produza o recorte." });

// Estado deixado por perform() ao concluir a ação anexar: conteúdo, arquivo e
// passagens do documento são descartados; só o vínculo com a biblioteca segue.
async function documentoVinculado(f, texto = "Regra da fonte incorporada.\n") {
  const file = await readCourseDocument(new File([texto], "fonte.txt"));
  file.passages = [];
  file.link = { sourceId: f.sourceId, sourceRevision: 3, hash: file.hash, locators: [] };
  f.biblioteca.set(file.hash, { content: texto, byteSize: file.size });
  return file;
}

function fixture() {
  const courseId = randomUUID();
  const sourceId = randomUUID();
  let revision = 7;
  const biblioteca = new Map();
  const fonte = { sourceId, revision: 3, status: "active", title: "Manual de procedimentos",
    editionOrVersion: "2ª edição", citationText: "MANUAL DE PROCEDIMENTOS (2024)",
    anchorCount: 1, attachments: [],
    anchors: [{ status: "active", humanLocator: "linha 1", verificationExcerpt: "Regra da fonte incorporada." }] };
  const micro = { title: "Registro", id: randomUUID() };
  const plan = { curriculum: { modules: [{ id: randomUUID(), title: "Leitura",
    lessons: [{ title: "Dados", id: randomUUID(), microsequences: [micro] }] }] } };
  const proposal = row => ({ acao: "propor", escopo: "producao", alcance: focus, titulo: "Registro",
    objetivo: "Explicar limites", texto: "Distinguir causas e indícios.",
    comparacao: "Preservar a parte anterior.", ate: "rever o recorte",
    pedidoExpresso: (row.question ?? row.job).request });
  let inferred = 0;
  let etapas = [];
  const api = {
    getCourse: async () => ({ courseId, revision }),
    getCourseCreationGeneration: async () => null,
    createCourse: async () => ({ courseId }),
    loadCourseSources: async (id, { mode, sourceId: obra } = {}) => ({ items:
      mode === "source" && obra !== fonte.sourceId ? [] : [fonte], nextCursor: null }),
    loadAuthoringPlan: async () => ({ courseId, courseRevision: revision, plan }),
    getCourseEntities: async () => ({ courseId, revision, items: [], hasMore: false }),
    requestCourseApi: async (path, { body }) => {
      const name = path.split("/").at(-1);
      if (name === "acquire") return { status: "held" };
      if (name === "guides") return { operations: body.operations.map(item => ({ name: item })), guides: [],
        readings: ["consultar_planejamento", "preparar_revisao"],
        planning: [], production: ["materializar_parte", "salvar_parte"] };
      if (name === "texts") return { items: [...biblioteca].map(([contentHash, item]) =>
        ({ contentHash, byteSize: item.byteSize })), nextCursor: null };
      if (name === "text") {
        const item = biblioteca.get(body.hash);
        if (!item) throw Object.assign(new Error("Anexo ausente nesta versão da fonte."), { status: 404 });
        return { content: item.content, contentHash: body.hash, byteSize: item.byteSize };
      }
      return { revision };
    }
  };
  async function run(row, steps) {
    await runCourseTurn({ row, config: pair, api, active: () => true,
      signal: new AbortController().signal, save: async () => {}, changed: async () => {},
      created: async value => { value.courseId = courseId; },
      infer: async ({ context }) => {
        inferred += 1;
        etapas.push(context.etapa);
        assert.ok(steps.length, JSON.stringify(context.etapa) + "/" +
          JSON.stringify(context.evidencias?.length));
        const step = steps.shift();
        return typeof step === "function" ? step(context) : step;
      } });
    assert.equal(steps.length, 0);
  }
  async function accepted() {
    const row = { ...fresh(), title: "Registro" };
    beginCourseTurn(row, pair);
    await run(row, [proposal(row)]);
    await acceptCourseProposal(row, row.proposal.id, api);
    row.courseId = courseId;
    Object.assign(row.job, { creation: null, revision, saved: true, inspected: true,
      targets: ["Registro"],
      finished: ["salvar_mapa_curricular", "materializar_parte", "registrar_inspecao"] });
    return row;
  }
  return { api, run, accepted, proposal, sourceId, biblioteca, change: () => { revision += 1; },
    inferidos: () => inferred, reinicie: () => { inferred = 0; etapas = []; },
    leituras: () => etapas.filter(etapa => etapa === "leitura").length };
}

test("uma retificação tardia recupera as janelas da fonte incorporada pela biblioteca", async () => {
  const f = fixture();
  const incorporado = await documentoVinculado(f);
  const row = await f.accepted();
  f.reinicie();
  row.documents.push(incorporado);
  row.job.documentIds = [incorporado.id];
  const retificado = await readCourseDocument(new File(["Ajuste: inclua os limites.\n"], "retificacao.txt"));
  row.draft = "Ajuste: inclua os limites.";
  row.staged = [retificado];
  beginCourseTurn(row, pair);
  await f.run(row, [context => {
    assert.ok(context.evidencias.some(item => item.documento === 1),
      "as janelas da fonte incorporada voltaram às evidências");
    assert.ok(context.evidencias.some(item => item.documento === 2));
    assert.equal(context.orientacaoDeFontes, undefined);
    assert.equal(context.anexos[0].incorporado, true);
    assert.equal(context.anexos[0].textoNaJanela, true);
    assert.equal(context.anexos[1].incorporado, false);
    return f.proposal(row);
  }]);
  assert.ok(row.proposal);
});

test("a retificação com janelas extensas recupera a fonte incorporada e prossegue com a leitura", async () => {
  const f = fixture();
  const incorporado = await documentoVinculado(f);
  const row = await f.accepted();
  f.reinicie();
  row.documents.push(incorporado);
  row.job.documentIds = [incorporado.id];
  const extenso = await readCourseDocument(new File([linha.repeat(1500)], "extenso.txt"));
  assert.ok(bytes(documentWindows([extenso])) > 36000);
  row.draft = "Ajuste: inclua os limites.";
  row.staged = [extenso];
  beginCourseTurn(row, pair);
  const janelas = documentWindows([extenso]).length + 1;
  await f.run(row, [context => {
    assert.equal(context.janela.documento, 1);
    assert.equal(context.janela.passagens[0].trecho, "Regra da fonte incorporada.");
    return resumo;
  }, ...Array.from({ length: janelas - 1 }, () => resumo), pendencia]);
  assert.equal(f.leituras(), janelas);
  f.reinicie();
  await f.run(row, [pendencia]);
  assert.equal(f.leituras(), 0);
  assert.equal(f.inferidos(), 1);
});

test("a produção retomada consulta o modelo com as evidências da fonte vinculada restauradas", async () => {
  const f = fixture();
  const incorporado = await documentoVinculado(f);
  const row = await f.accepted();
  f.reinicie();
  row.documents.push(incorporado);
  row.job.documentIds = [incorporado.id];
  await f.run(row, [context => {
    assert.ok(context.evidencias.length > 0, "as janelas da fonte vinculada voltaram");
    assert.equal(context.evidencias[0].documento, 1);
    assert.equal(context.evidencias[0].passagens[0].trecho, "Regra da fonte incorporada.");
    assert.equal(context.anexos[0].incorporado, true);
    assert.equal(context.anexos[0].textoNaJanela, true);
    return pendencia;
  }]);
});

test("a análise das janelas é reaproveitada com a mesma base e abandonada quando a revisão muda", async () => {
  const f = fixture();
  const row = await f.accepted();
  f.reinicie();
  const extenso = await readCourseDocument(new File([linha.repeat(1500)], "fonte.txt"));
  row.documents.push(extenso);
  row.job.documentIds = [extenso.id];
  const passos = documentWindows([extenso]).map(() => ({ resumo: "Examine a ressalva.", citacoes: [] }));
  assert.ok(passos.length > 0);
  await f.run(row, [...passos, pendencia]);
  assert.equal(f.leituras(), passos.length);
  f.reinicie();
  await f.run(row, [pendencia]);
  assert.equal(f.leituras(), 0);
  assert.equal(f.inferidos(), 1);
  f.reinicie();
  f.change();
  await assert.rejects(f.run(row, []), { code: "course_revision_conflict" });
  assert.equal(f.inferidos(), 0);
});

test("com acesso à biblioteca a restauração recupera o TXT esvaziado pelo hash original", async () => {
  const texto = "Regra da fonte incorporada.\nExceção registrada em linha própria.\n";
  const original = await readCourseDocument(new File([texto], "manual.txt"));
  const vinculado = { ...original, content: null, file: null, passages: [],
    link: { sourceId: "obra", sourceRevision: 5, hash: original.hash, locators: [] } };
  const fonte = { sourceId: "obra", revision: 5, attachments: [], anchors: [] };
  const envelope = { courseId: "curso", revision: 9 };
  let listagens = 0;
  let leituras = 0;
  const api = { loadCourseSources: async () => ({ items: [fonte], nextCursor: null }) };
  const call = async (action, body) => {
    if (action === "texts") {
      listagens += 1;
      assert.deepEqual(body, { ...envelope, sourceId: "obra", sourceRevision: 5, cursor: null });
      return { items: [{ contentHash: original.hash, byteSize: original.size }], nextCursor: null };
    }
    if (action === "text") {
      leituras += 1;
      assert.equal(body.hash, original.hash);
      return { content: texto, contentHash: original.hash, byteSize: original.size };
    }
    throw new Error("Ação inesperada: " + action);
  };
  const restored = await restoreCourseTexts([vinculado], [fonte], call, envelope, api);
  assert.equal(restored[0].passages[1].texto, "Exceção registrada em linha própria.");
  assert.equal(restored[0].hash, original.hash);
  assert.notEqual(restored[0], vinculado);
  assert.deepEqual(vinculado.passages, []);
  assert.equal(listagens, 1);
  assert.equal(leituras, 1);
});

test("o anexo cujo hash saiu da versão atual da obra bloqueia o turno de forma recuperável", async () => {
  const fonte = { sourceId: "obra", revision: 6, attachments: [],
    anchors: [{ status: "active", humanLocator: "linha 1", verificationExcerpt: "Versão nova." }] };
  const vinculado = { type: "TXT", size: 28, passages: [],
    link: { sourceId: "obra", sourceRevision: 5, hash: "a".repeat(64) } };
  const api = { loadCourseSources: async () => ({ items: [fonte], nextCursor: null }) };
  const call = async action => {
    assert.equal(action, "texts");
    return { items: [{ contentHash: "b".repeat(64), byteSize: 12 }], nextCursor: null };
  };
  await assert.rejects(restoreCourseTexts([vinculado], [fonte], call,
    { courseId: "curso", revision: 2 }, api), error => {
    assert.equal(error.code, "invalid_turn");
    assert.match(error.message, /Reincorpore/u);
    assert.ok(error.cause);
    return true;
  });
});

test("o conteúdo divergente do hash original bloqueia o turno de forma recuperável", async () => {
  const original = await readCourseDocument(new File(["Regra da fonte incorporada.\n"], "manual.txt"));
  const fonte = { sourceId: "obra", revision: 5, attachments: [], anchors: [] };
  const vinculado = { type: "TXT", size: original.size, passages: [],
    link: { sourceId: "obra", sourceRevision: 5, hash: original.hash } };
  const api = { loadCourseSources: async () => ({ items: [fonte], nextCursor: null }) };
  const call = async action => action === "texts" ?
    { items: [{ contentHash: original.hash, byteSize: original.size }], nextCursor: null } :
    { content: "Texto alterado depois do vínculo.\n", contentHash: original.hash };
  await assert.rejects(restoreCourseTexts([vinculado], [fonte], call,
    { courseId: "curso", revision: 9 }, api), error => {
    assert.equal(error.code, "invalid_turn");
    assert.match(error.cause.message, /alterado/u);
    return true;
  });
});

test("anexos ainda carregados não são relidos, nem o PDF intacto é recarregado", async () => {
  const fonte = { sourceId: "obra", revision: 5 };
  const txtCarregado = { type: "TXT", size: 28, passages: [{ linha: 1, texto: "Intacto." }],
    link: { sourceId: "obra", sourceRevision: 5, hash: "a".repeat(64) } };
  const pdfCarregado = { type: "PDF", size: 40000, passages: [{ pagina: 1, texto: "Página." }],
    link: { sourceId: "obra", sourceRevision: 5, hash: "b".repeat(64) } };
  const api = { loadCourseSources: async () => { throw new Error("Não deveria consultar a biblioteca."); } };
  const call = async () => { throw new Error("Não deveria ler o anexo."); };
  const restored = await restoreCourseTexts([txtCarregado, pdfCarregado], [fonte], call,
    { courseId: "curso", revision: 9 }, api);
  assert.equal(restored[0], txtCarregado);
  assert.equal(restored[1], pdfCarregado);
});

test("o PDF esvaziado entra na restauração pela referência salva", async () => {
  const hash = "c".repeat(64);
  const fonte = { sourceId: "obra", revision: 5,
    attachments: [{ contentHash: hash, byteSize: 12 }], anchors: [] };
  const vinculado = { type: "PDF", size: 12, passages: [],
    link: { sourceId: "obra", sourceRevision: 5, hash } };
  let pedidos = 0;
  const api = { loadCourseSources: async () => ({ items: [fonte], nextCursor: null }),
    getCourseSourceAttachmentDownload: async ({ contentHash }) => {
      pedidos += 1;
      assert.equal(contentHash, hash);
      // Endereço inválido de propósito: nenhum download de verdade no teste.
      return { signedUrl: "não é uma URL" };
    } };
  const call = async (action, body) => {
    if (action === "texts") {
      assert.deepEqual(body, { courseId: "curso", revision: 9, sourceId: "obra",
        sourceRevision: 5, cursor: null });
      return { items: [], nextCursor: null };
    }
    throw new Error("Ação inesperada: " + action);
  };
  await assert.rejects(restoreCourseTexts([vinculado], [fonte], call,
    { courseId: "curso", revision: 9 }, api), { code: "invalid_turn" });
  assert.equal(pedidos, 1);
});

test("uma citação literal que atravessa dois fragmentos da mesma linha é recuperada na própria janela", async () => {
  const longa = "A regra geral admite " + "x".repeat(3300) + " e a exceção registrada prevalece.";
  const doc = await readCourseDocument(new File(["Cabeçalho isolado.\n" + longa], "manual.txt"));
  const windows = documentWindows([doc]);
  const fragmentos = windows.flatMap(j => j.passagens).filter(p => p.linha === 2);
  assert.ok(fragmentos.length > 1, "a linha precisa estar dividida em fragmentos");
  const janela = windows.find(j => j.passagens.filter(p => p.linha === 2).length === fragmentos.length);
  assert.ok(janela, "os fragmentos da mesma linha precisam estar na mesma janela");
  const trecho = longa.slice(3150, 3400);
  assert.ok(trecho.startsWith("xxx") && trecho.includes(" e a exceção"),
    "o recorte precisa atravessar a divisão dos fragmentos");
  const [citacao] = windowCitations(janela, [trecho]);
  assert.ok(citacao, "a citação que atravessa o limite dos fragmentos é recuperada");
  assert.equal(citacao.linha, 2);
  assert.equal(citacao.inicio, 3150);
  assert.equal(citacao.trecho, trecho);
  assert.deepEqual(windowCitations(janela, ["isolado. A regra geral"]), [],
    "fragmentos de linhas distintas nunca se mesclam");
  assert.deepEqual(windowCitations(janela, ["xxxxx"]), [],
    "recorte ambíguo dentro da própria linha segue recusado");
  const [naPonta] = windowCitations(janela, ["e a exceção registrada prevalece."]);
  assert.equal(naPonta.linha, 2);
  assert.equal(naPonta.inicio, longa.indexOf("e a exceção registrada prevalece."));
});

test("a priorização respeita a edição e a seleção original antes de escrever", async () => {
  const { selectPassages, registerPassages } = await import("../../src/assist/courseAuthoringDocuments.js");
  const doc = { passagens: Array.from({ length: 70 }, (_, i) => ({
    numero: i + 1, trecho: "Trecho " + (i + 1), linha: i + 1, inicio: 0
  })) };
  const decision = { titulo: "Obra", citacao: "Edição", tipo: "book", passagens: doc.passagens.slice(1).map(p => p.numero) };
  const pick = await selectPassages(doc, decision, (list, capacity) => {
    assert.equal(capacity, 64);
    assert.equal(list.length, 69);
    assert.equal(list[0].numero, 2);
    return { titulo: "Outra obra", prioridade: [70, 2, 70, 3] };
  });
  assert.equal(pick.titulo, "Obra");
  assert.deepEqual(registerPassages(doc, pick).command.ancoras.map(a => a.seletor.trechoExato),
    ["Trecho 70", "Trecho 2", "Trecho 3"]);
  assert.equal(await selectPassages(doc, pick, () => assert.fail()), pick);
  for (const prioridade of [[], [1], [2, 71]]) {
    await assert.rejects(selectPassages(doc, decision, () => ({ prioridade })), { code: "invalid_turn" });
  }
  const ranked = await selectPassages(doc, decision, () => ({ prioridade: decision.passagens.toReversed() }));
  assert.deepEqual(ranked.passagens, decision.passagens.toReversed().slice(0, 64));
});

test("um anexo não pode migrar para a posição de outra obra após uma recusa", async () => {
  const { sameEdition, linkCourseDocument, requireSourceLocators } = await import("../../src/assist/courseAuthoringDocuments.js");
  const source = { sourceId: "caderno", revision: 5,
    anchors: [{ status: "active", selector: { exact: "Manual do aluno." } }], attachments: [] };
  const document = { type: "PDF", hash: "b", passages: [{ texto: "Livro de leitura." }] };
  const attachments = [{ link: { sourceId: "caderno", sourceRevision: 5, hash: "a" } }];
  assert.equal(sameEdition(document, source, []), false);
  await assert.rejects(linkCourseDocument({ document, source, existing: attachments, api: {
    loadCourseSources: async () => ({ items: [source] }), uploadCourseSourcePdf: () => assert.fail()
  } }), { code: "invalid_turn" });
  document.passages[0].texto = "Manual do aluno.";
  assert.equal(sameEdition(document, source, []), true);
  assert.equal(sameEdition(document, source, attachments), false);
  assert.equal(sameEdition({ ...document, hash: "a" }, source, attachments), true);
  const check = papeis => requireSourceLocators({ unidades: [{ fontes: [{ relacao: "supported_by", papeis }] }] }, []);
  assert.throws(() => check(["escopo_curricular"]), /escopo curricular/u);
  check(["tecnica_conceitual"]);
});

test("a passagem precisa estar na obra vigente e cada vínculo aceita até oito locais", async () => {
  const { requireSourceLocators } = await import("../../src/assist/courseAuthoringDocuments.js");
  const locais = Array.from({ length: 9 }, (_, i) => "página " + (i + 1));
  const source = { title: "Livro", sourceId: "a", revision: 3, anchorCount: 9 };
  const docs = [{ link: { sourceId: "b", sourceRevision: 3, locators: ["página 11"] } },
    { link: { sourceId: "a", sourceRevision: 3, locators: locais } }];
  const validate = ancoras => requireSourceLocators({ explicacoes: [{
    fontes: [{ fonte: 1, ancoras }]
  }] }, [source], docs);
  validate(locais.slice(0, 8));
  assert.throws(() => validate(locais), /oito âncoras/u);
  assert.throws(() => validate(["página 11"]), /não consta/u);
});

test("a redação separa as passagens registradas dos achados de busca, sem alterar as fontes nem a leitura inicial", () => {
  const window = { documento: 1, numeroDaObraNaBiblioteca: 2, janela: 7, resumo: "Veja as limitações.",
    citacoes: [{ pagina: 13, inicio: 394, trecho: "A passagem ficou fora do cadastro." }] };
  const other = { ...window, documento: 2, numeroDaObraNaBiblioteca: 1 };
  const library = [{ numero: 1 }, { numero: 2, trechos: [{ local: "página 36", trecho: "Outra regra." }] }];
  const projected = compositionEvidence([window, other], library);
  assert.equal(projected[0].citacoes, undefined);
  assert.equal(projected[0].janela, 7);
  assert.equal(projected[0].resumo, window.resumo);
  assert.equal(projected[1].citacoes[0].inicio, 394);
  assert.equal(window.citacoes.length, 1);
  assert.equal(library[1].trechos[0].local, "página 36");
});

test("Uma obra maior que o registro separa a seleção da ficha e recupera premissas antes ignoradas", async () => {
  const { describeDocument, selectPassages, registerPassages } = await import("../../src/assist/courseAuthoringDocuments.js");
  const doc = describeDocument({ type: "PDF", passages: [] }, 1, [{ documento: 1, citacoes:
    Array.from({ length: 100 }, (_, i) => ({ trecho: "Passagem " + (i + 1), pagina: i + 1, inicio: 0 })) }]);
  const choice = { titulo: "Manual", tipo: "book", citacao: "Guia", passagens: [1, 2] };
  assert.equal(doc.selecionarSeparadamente, true);
  const selected = await selectPassages(doc, choice, (all, capacity) => {
    assert.equal(all.length, 100);
    assert.equal(capacity, 64);
    return { bases: [91, 4], desenvolvimento: [4, ...all.map(q => q.numero)] };
  });
  assert.deepEqual(selected.passagens.slice(0, 4), [91, 4, 1, 2]);
  assert.equal(selected.passagens.length, 64);
  const { command, remaining } = registerPassages(doc, selected);
  assert.equal(command.ancoras[0].seletor.trechoExato, "Passagem 91");
  assert.equal(remaining.length, 7);
  await assert.rejects(selectPassages(doc, choice, () => ({ bases: [101], desenvolvimento: [] })), /posições/);
});

test("Uma associação curricular pode prescindir de ocorrência, um vínculo técnico não", async () => {
  const { requireSourceLocators } = await import("../../src/assist/courseAuthoringDocuments.js");
  const link = { fonte: 1, relacao: "informed_by", papeis: ["escopo_curricular"], ancoras: ["p. 3"], ocorrencias: [] };
  const draft = { unidades: [{ conteudo: { title: "Situação" }, fontes: [link] }] };
  requireSourceLocators(draft, []);
  link.papeis = ["tecnica_conceitual"];
  link.relacao = "adapted_from";
  assert.throws(() => requireSourceLocators(draft, []), /ocorrencias/);
  link.ocorrencias.push({ lugar: "conteudo", recurso: 1, trecho: "Afirmação" });
  requireSourceLocators(draft, []);
  link.ancoras = [];
  assert.throws(() => requireSourceLocators(draft, []), /ancoras/);
});
