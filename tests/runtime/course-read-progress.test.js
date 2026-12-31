import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beginCourseTurn, examineWindow, runCourseTurn } from "../../src/assist/courseAuthoring.js";

const pair = { providerId: "deepseek", model: "deepseek-flash" };
const leitura = (variante, tentativa) => ({ acao: "operar", operacao: "consultar_planejamento",
  argumentos: tentativa === undefined ? { variante } : { variante, tentativa } });
const avanco = { acao: "operar", operacao: "manter_fonte", argumentos: { obra: "Fonte sintética" } };
const correcao = { acao: "operar", operacao: "aplicar_correcoes",
  argumentos: { correcoes: [{ unidade: "Unidade", conteudo: { title: "Unidade" } }] } };
const fim = { acao: "pendencia", texto: "Leitura encerrada para conferência." };

function fixture({ revision: revisaoInicial = 7, sources = [] } = {}) {
  const courseId = randomUUID();
  let revision = revisaoInicial;
  const calls = [];
  const turns = [];
  const seenPages = [];
  const api = {
    getCourse: async () => ({ courseId, revision, title: "Curso sintético", ownership: "owned", canEdit: true }),
    loadCourseSources: async () => ({ items: sources, nextCursor: null }),
    loadAuthoringPlan: async () => ({ courseId, courseRevision: revision,
      plan: { curriculum: { modules: [] }, parts: [] } }),
    requestCourseApi: async (path, { body } = {}) => {
      const name = path.split("/").at(-1);
      calls.push({ name, args: body?.args === undefined ? undefined : structuredClone(body.args),
        revision: body?.revision });
      if (name === "acquire") return { status: "held" };
      if (name === "guides") return {
        operations: (body?.operations ?? []).map(name => ({ name })), guides: [],
        readings: ["consultar_planejamento", "preparar_revisao"],
        planning: ["manter_fonte"], production: ["aplicar_correcoes"] };
      if (name === "consultar_planejamento") {
        if (body?.args?.consulta === "longa") {
          const page = Number(body.args.continuacao ?? 0);
          return { revision, context: { fragmento: String(page), continuacao: String(page + 1) } };
        }
        const variante = body?.args?.variante;
        return { revision, context: variante ? { leitura: variante } : { inicial: true } };
      }
      if (name === "preparar_revisao") {
        return { revision, context: body?.args?.percurso ?
          { revisaoPedagogica: { etapa: "montagem" } } : { studyUnits: [] } };
      }
      if (name === "manter_fonte" || name === "aplicar_correcoes") {
        revision += 1;
        return { revision, recovered: false };
      }
      if (name === "consultar_fontes") return { revision, context: { itens: [] } };
      return { revision };
    }
  };

  function rowFor({ scope = "planejamento", ...job } = {}) {
    const row = { thread: randomUUID(), draft: "Conferir a progressão das leituras.", staged: [],
      history: [], documents: [], courseId, title: "Curso sintético" };
    beginCourseTurn(row, pair);
    Object.assign(row.job, { scope, revision, saved: false, inspected: false,
      subject: "Conferindo a leitura", ...job });
    return row;
  }

  async function run(row, choices) {
    let index = 0;
    await runCourseTurn({ row, api, config: pair, active: () => true,
      signal: new AbortController().signal, save: async () => {}, created: async () => {}, changed: async () => {},
      infer: async ({ context }) => {
        const paginas = context.resultados?.filter(note => note.operacao === "pagina") ?? [];
        seenPages.push(paginas.at(-1)?.resultado?.pagina);
        assert.ok(index < choices.length, `inferência inesperada depois de ${index} escolhas`);
        const step = choices[index++];
        turns.push(step);
        return typeof step === "function" ? step(context) : step;
      } });
  }

  return { api, courseId, calls, turns, seenPages, rowFor, run, change: () => revision += 1,
    revision: () => revision };
}

const leituras = f => f.calls.filter(call => call.name === "consultar_planejamento" && call.args?.variante);

test("AAA recebe uma recusa e para na terceira leitura", async () => {
  const f = fixture();
  const row = f.rowFor();
  await assert.rejects(f.run(row, [leitura("A", 1), leitura("A", 2), leitura("A", 3)]), { code: "paused" });
  assert.equal(leituras(f).length, 3);
  assert.equal(f.turns.length, 3);
  assert.match(row.job.blocked, /consulta se repetiu/u);
  assert.match(row.job.notes.findLast(note => note.operacao === "recusa").resultado.motivo,
    /repetiu exatamente/u);
});

test("ABAB contínuo sem avanço bloqueia novo envio mesmo após reiniciar", async () => {
  const f = fixture();
  const row = f.rowFor();
  const alternadas = Array.from({ length: 40 }, (_, index) => leitura(index % 2 ? "B" : "A"));
  await assert.rejects(f.run(row, alternadas), { code: "paused" });
  assert.equal(leituras(f).length, 4);
  assert.ok(leituras(f).length < 32);
  assert.match(row.job.blocked, /consulta se repetiu/u);
  assert.doesNotMatch(row.job.blocked, /não resolveu a etapa/u);
  const restored = structuredClone(row);
  restored.job.notes = [];
  delete restored.job.blocked;
  await assert.rejects(f.run(restored, []), { code: "paused" });
  assert.match(restored.job.blocked, /consulta se repetiu/u);
  assert.equal(f.turns.length, 4);
});

test("recusas alternadas sobrevivem ao reinício e preservam o pedido sem reenvio", async () => {
  const f = fixture();
  const row = f.rowFor();
  const invalid = { acao: "operar", operacao: "inexistente" };
  await f.run(row, [invalid, { acao: "responder" }, fim]);
  const restored = structuredClone(row);
  restored.job.notes = [];
  await assert.rejects(f.run(restored, [invalid]), { code: "invalid_turn" });
  await assert.rejects(f.run(structuredClone(restored), []), { code: "paused" });
  assert.equal(f.turns.length, 4);
});

test("o custo sem efeito limita paráfrases, mas leituras independentes e progresso não se confundem", async () => {
  const { advance, recordUsage, stalled } = await import("../../src/assist/courseAuthoringProgress.js");
  const job = { revision: 8 };
  const attempt = (text, amount, role = "pratica") => {
    recordUsage(job, role, { input: amount, output: 12 });
    return stalled(job, role, ["fonte", 4], text);
  };
  assert.equal(await attempt("original", 100), false);
  assert.equal(await attempt("alteração", 80), false);
  assert.equal(await attempt("outras palavras", 550), true);
  assert.equal(await attempt("original", 300, "leitura"), false);
  advance(job);
  assert.equal(await attempt("original", 250), false);
});

test("a consulta pode avançar por muitos resultados distintos sem cursor", async () => {
  const f = fixture();
  const row = f.rowFor();
  const list = Array.from({ length: 65 }, (_, i) => leitura("página " + i));
  await f.run(row, [...list, fim]);
  assert.equal(leituras(f).length, list.length);
  assert.equal(row.job.blocked, undefined);
});

test("ABA seguido de avanço legítimo não fica bloqueado", async () => {
  const f = fixture();
  const row = f.rowFor();
  await f.run(row, [leitura("A"), leitura("B"), leitura("A"),
    { acao: "pagina", lista: "resultados", pagina: 1 }, fim]);
  assert.equal(leituras(f).length, 3);
  assert.equal(row.job.blocked, undefined);
  assert.equal(row.job.notes.filter(note => note.operacao === "pagina").length, 1);
  assert.equal(row.history.at(-1).text, fim.texto);
});

test("doze páginas diferentes não formam ciclo", async () => {
  const sources = Array.from({ length: 6 }, (_, index) => ({ sourceId: `fonte-${index}`,
    title: `Fonte ${index}`, editionOrVersion: "1", anchorCount: 1,
    citationText: `${index}:` + "x".repeat(13000) }));
  const f = fixture({ sources });
  const row = f.rowFor();
  const paginas = Array.from({ length: 12 }, (_, index) =>
    ({ acao: "pagina", lista: "biblioteca", pagina: index + 1 }));
  await f.run(row, [...paginas, fim]);
  assert.equal(f.turns.length, 13);
  assert.equal(row.job.blocked, undefined);
  assert.equal(row.history.at(-1).text, fim.texto);
  assert.deepEqual(f.seenPages.slice(1), Array.from({ length: 12 }, (_, index) => index + 1));
});

test("nova revisão reabre o histórico de leituras", async () => {
  const f = fixture();
  const row = f.rowFor();
  await f.run(row, [leitura("A"), leitura("B"), leitura("A"), avanco,
    leitura("A"), leitura("B"), fim]);
  assert.equal(row.job.blocked, undefined);
  assert.equal(row.job.revision, 8);
  assert.equal(f.calls.filter(call => call.name === "manter_fonte").length, 1);
  assert.equal(f.calls.filter(call => call.name === "consultar_fontes" && call.revision === 8).length, 1);
  assert.equal(leituras(f).filter(call => call.revision === 8).length, 2);
  assert.equal(row.history.at(-1).text, fim.texto);
});

test("correção legítima continua disponível depois de uma leitura repetida", async () => {
  const f = fixture({ revision: 5 });
  const row = f.rowFor({ scope: "revisao", correction: "Foco",
    repair: { foco: "Foco", falha: { alvo: "Unidade" } } });
  await f.run(row, [leitura("A"), leitura("B"), leitura("A"), correcao, leitura("A"), fim]);
  assert.equal(row.job.blocked, undefined);
  assert.equal(row.job.revision, 6);
  assert.equal(row.job.correction, null);
  assert.equal(row.job.inspectionTarget, null);
  assert.equal(f.calls.filter(call => call.name === "aplicar_correcoes").length, 1);
  assert.equal(leituras(f).filter(call => call.revision === 6).length, 1);
  assert.equal(row.history.at(-1).text, fim.texto);
});

test("o cursor de uma leitura longa preserva o filtro original além de 32 páginas", async () => {
  const f = fixture();
  const row = f.rowFor();
  const pages = Array.from({ length: 45 }, (_, i) => ({ acao: "operar", operacao: "consultar_planejamento",
    argumentos: i ? { continuacao: String(i) } : { consulta: "longa" } }));
  await f.run(row, [...pages, fim]);
  assert.equal(f.calls.filter(item => item.args?.consulta === "longa").length, pages.length);
});

test("não completar um cursor desconhecido nem mascarar um filtro explícito", async () => {
  const f = fixture();
  const row = f.rowFor();
  const page = argumentos => ({ acao: "operar", operacao: "consultar_planejamento", argumentos });
  await f.run(row, [page({ consulta: "longa" }), page({ continuacao: "1", consulta: "curta", variante: "B" }),
    page({ continuacao: "outro", variante: "C" }), fim]);
  assert.equal(leituras(f)[0].args.consulta, "curta");
  assert.equal(leituras(f)[1].args.consulta, undefined);
});

test("subdivide só a janela cortada e mantém a ordem e os localizadores", async () => {
  const passagens = ["regra", "exceto", "alteração", "fim"].map((text, n) =>
    ({ pagina: n + 5, trecho: text + " ".repeat(1000), inicio: 0 }));
  const calls = [];
  const result = await examineWindow({ documento: 7, passagens, bytes: 4300 }, "pedido", async ({ janela }) => {
    calls.push(janela);
    if (janela.passagens.length > 2) throw Object.assign(new Error(), { code: "provider_output_incomplete" });
    return { resumo: String(janela.passagens[0].pagina), citacoes: janela.passagens.map(item => item.trecho.trim()) };
  });
  assert.deepEqual(calls.flatMap((item, i) => i ? item.passagens : []), passagens);
  assert.ok(calls.every(item => item.documento === 7));
  assert.deepEqual(result, { resumo: "5\n7", citacoes: ["regra", "exceto", "alteração", "fim"] });
  let count = 0;
  await assert.rejects(examineWindow(calls[0], "pedido", async () => {
    count++;
    throw Object.assign(new Error(), { status: 429 });
  }), { status: 429 });
  assert.equal(count, 1);
});

test("a recusa e o remédio sobrevivem a consultas independentes, reinício e ausência de uso", async () => {
  const { observe, recordUsage, stalled } = await import("../../src/assist/courseAuthoringProgress.js");
  const job = { revision: 15 };
  assert.equal(await stalled(job, "editar", "apoio", "A"), false);
  job.progress.refusal = { codigo: "apoio" };
  await observe(job, "pagina", ["índice", 7]);
  assert.equal(job.progress.refusal?.codigo, "apoio");
  recordUsage(job, "leitor", { input: 200000 });
  recordUsage(job, "editar", { input: 30 });
  assert.equal(await stalled(job, "editar", "apoio", "B"), false);
  assert.equal(await stalled(structuredClone(job), "editar", "apoio", "A"), true);
  const noUsage = { revision: 4 };
  let stopped = false;
  for (let i = 0; i < 12 && !stopped; ++i) {
    await observe(noUsage, "pagina", i);
    stopped = await stalled(noUsage, "editar", "omissão", "outra formulação " + i);
  }
  assert.equal(stopped, true);
  assert.equal(await stalled(noUsage, "editar", "omissão", "correção", { apoio: "trecho novo" }), false);
});

test("a permutação de guias não é avanço e a ordem do material continua relevante", async () => {
  const f = fixture();
  const row = f.rowFor();
  const operacoes = ["consultar_planejamento", "manter_fonte"];
  const guide = nomes => ({ acao: "guia", operacoes: nomes });
  await assert.rejects(f.run(row, [guide(operacoes), guide([...operacoes].reverse()), guide(operacoes)]), { code: "paused" });
  const { observe } = await import("../../src/assist/courseAuthoringProgress.js");
  const job = { revision: 9 };
  for (const words of [[1, 2], [2, 1]]) assert.equal(await observe(job, "sequencia", words), "new");
  job.revision++;
  assert.equal(await observe(job, "sequencia", [2, 1]), "new");
});

test("a leitura do original rejeita índices vazios e informa a extensão real", async () => {
  const text = "Donde veio este exemplo?";
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");
  const source = { sourceId: "obra", revision: 1, title: "Original", anchors: [], attachments: [] };
  const f = fixture({ sources: [source] });
  const request = f.api.requestCourseApi;
  f.api.requestCourseApi = (path, ...args) => path.endsWith("/texts") ?
    { items: [{ contentHash: hash, byteSize: text.length }] } :
    path.endsWith("/text") ? { content: text } : request(path, ...args);
  const row = f.rowFor();
  const original = janela => ({ acao: "original", obra: 1, arquivo: 1, janela });
  await f.run(row, [original(2), original(1), fim]);
  assert.match(row.job.notes.find(n => n.operacao === "recusa")?.resultado.motivo ?? "", /1 a 1/u);
  assert.equal(row.job.notes.filter(n => n.operacao === "original").length, 1);
});
