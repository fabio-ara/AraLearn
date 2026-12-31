import test from "node:test";
import assert from "node:assert/strict";
import { fitCourseContext, getCourseContextPage, summarizeProduction } from "../../src/assist/courseAuthoringSteps.js";

const encoder = new TextEncoder();
const byteSize = value => encoder.encode(JSON.stringify(value)).length;
const LIMIT = 178 * 1024;
const PAGE_BYTES = 16 * 1024;

function fixedBytes(prefix, middle, suffix, size) {
  const filler = size - Buffer.byteLength(prefix + middle + suffix);
  assert.ok(filler >= 0);
  return prefix + "a".repeat(filler) + middle + suffix;
}

function recoverList(context, lista) {
  const first = getCourseContextPage(context, lista, 1);
  const canonical = first.lista;
  const total = first.totalItens;
  const totalPaginas = first.totalPaginas;
  assert.ok(totalPaginas >= 1);
  const whole = new Map();
  const fragments = new Map();
  for (let pagina = 1; pagina <= totalPaginas; pagina++) {
    const page = pagina === 1 ? first : getCourseContextPage(context, lista, pagina);
    assert.equal(page.lista, canonical);
    assert.equal(page.pagina, pagina);
    assert.equal(page.totalPaginas, totalPaginas);
    assert.equal(page.totalItens, total);
    assert.ok(byteSize(page) <= PAGE_BYTES);
    assert.equal(page.primeiro, page.itens[0].numero);
    assert.equal(page.ultimo, page.itens.at(-1).numero);
    let previous = 0;
    for (const entry of page.itens) {
      assert.ok(Number.isSafeInteger(entry.numero) && entry.numero > previous);
      previous = entry.numero;
      if (Object.hasOwn(entry, "item")) {
        assert.equal(Object.hasOwn(entry, "fragmento"), false);
        assert.equal(whole.has(entry.numero), false);
        whole.set(entry.numero, entry.item);
      } else {
        const { inicio, fim, total: expected, texto } = entry.fragmento;
        assert.equal(fim - inicio, texto.length);
        assert.equal(texto.isWellFormed(), true);
        const list = fragments.get(entry.numero) ?? [];
        list.push({ inicio, fim, total: expected, texto });
        fragments.set(entry.numero, list);
      }
    }
  }
  for (const number of whole.keys()) assert.equal(fragments.has(number), false);
  const recovered = [];
  for (let number = 1; number <= total; number++) {
    if (whole.has(number)) {
      recovered.push(whole.get(number));
      continue;
    }
    const chunks = fragments.get(number)?.sort((left, right) => left.inicio - right.inicio);
    assert.ok(chunks?.length, "cada item precisa ter sido recuperado por inteiro ou em fragmentos");
    let offset = 0;
    let literal = "";
    for (const chunk of chunks) {
      assert.equal(chunk.inicio, offset);
      assert.equal(chunk.total, chunks[0].total);
      offset = chunk.fim;
      literal += chunk.texto;
    }
    assert.equal(offset, chunks[0].total);
    recovered.push(JSON.parse(literal));
  }
  assert.deepEqual(getCourseContextPage(context, lista, totalPaginas),
    getCourseContextPage(context, lista, totalPaginas));
  return recovered;
}

test("summarizeProduction mantém os campos e numera posição local crescente sem expor ids", () => {
  const plan = {
    curriculum: { modules: [
      { title: "Módulo 1", lessons: [
        { title: "Lição 1", microsequences: [
          { id: "db-micro-1", title: "Foco 1", objective: "Objetivo 1" },
          { id: "db-micro-2", title: "Foco 2", objective: "Objetivo 2", dependencyMicrosequenceIds: ["db-micro-1"] }
        ] },
        { title: "Lição 2", microsequences: [
          { id: "db-micro-3", title: "Foco 3", objective: "Objetivo 3", dependencyMicrosequenceIds: ["db-micro-2"] }
        ] }
      ] },
      { title: "Módulo 2", lessons: [
        { title: "Lição 3", microsequences: [
          { id: "db-micro-4", title: "Foco 4", objective: "Objetivo 4", dependencyMicrosequenceIds: ["db-micro-3"] }
        ] }
      ] }
    ] },
    parts: [{ title: "Parte", progress: { state: "saved" },
      microsequences: [{ title: "Foco 1", studyUnitCount: 2 }] }],
    instructionalAnalysisUnits: [{ statement: "Ideia preservada." }],
    evidenceRequirements: [{ statement: "Requisito preservado." }]
  };
  const index = summarizeProduction(plan);
  assert.deepEqual(index.ordem.map(item => [item.numero, item.numeroModulo, item.numeroLicao, item.numeroFoco]),
    [[1, 1, 1, 1], [2, 1, 1, 2], [3, 1, 2, 1], [4, 2, 1, 1]]);
  assert.deepEqual(index.ordem.map(item => item.antes), [undefined, ["Foco 1"], ["Foco 2"], ["Foco 3"]]);
  assert.deepEqual(index.partes, [{ titulo: "Parte", estado: "saved", focos: [{ titulo: "Foco 1", unidades: 2 }] }]);
  assert.deepEqual(index.ideias, ["Ideia preservada."]);
  assert.deepEqual(index.requisitos, ["Requisito preservado."]);
  assert.equal(JSON.stringify(index).includes("db-micro"), false);
});

test("o índice sintético é paginado pelo nome, preserva pontas e recupera as quatro listas inteiras", () => {
  const lessonsPerModule = [3, 3, 3, 3, 3, 3, 4, 4];
  let remainingLessons = 26;
  let remainingFocuses = 131;
  let focusNumber = 0;
  const modules = lessonsPerModule.map((lessonCount, moduleIndex) => ({
    title: `Módulo estável ${moduleIndex + 1} ` + "çãé".repeat(4),
    lessons: Array.from({ length: lessonCount }, (_, lessonIndex) => {
      remainingLessons--;
      const lessonFocuses = Math.min(6, remainingFocuses - 5 * (remainingLessons));
      remainingFocuses -= lessonFocuses;
      return {
        title: `Lição local ${lessonIndex + 1} do módulo ${moduleIndex + 1}`,
        microsequences: Array.from({ length: lessonFocuses }, () => {
          focusNumber++;
          return { id: `db-foco-${focusNumber}`,
            title: `Foco sintético ${String(focusNumber).padStart(3, "0")} ` + "çãé".repeat(3),
            objective: `Objetivo do foco ${focusNumber}: ` + "condição observável çãé ".repeat(7),
            ...(focusNumber > 1 ? { dependencyMicrosequenceIds: [`db-foco-${focusNumber - 1}`] } : {}) };
        })
      };
    })
  }));
  assert.equal(modules.length, 8);
  assert.equal(focusNumber, 131);
  const ideias = Array.from({ length: 393 }, (_, index) =>
    `Ideia ${index + 1}: ` + `enunciado literal com acentos çãé ${index} `.repeat(6));
  const requisitos = Array.from({ length: 262 }, (_, index) =>
    `Requisito ${index + 1}: ` + `desempenho observável com acentos çãé ${index} `.repeat(6));
  const index = summarizeProduction({ curriculum: { modules },
    instructionalAnalysisUnits: ideias.map(statement => ({ statement })),
    evidenceRequirements: requisitos.map(statement => ({ statement })),
    parts: modules.map((module, n) => ({ title: module.title, progress: { state: "saved" },
      microsequences: module.lessons.map(lesson => ({ title: lesson.microsequences[0].title, studyUnitCount: n + 1 })) })) });
  assert.ok(byteSize(index) > 196 * 1024, "o caso precisa realmente exceder o recorte informado");
  const original = { pedido: "Mantenha este pedido integral.", mandato: "Mantenha este mandato integral.",
    evidencias: [{ janela: 1, documento: 1, resumo: "Resumo curto." }], indiceConfirmado: index,
    alvosConfirmados: [index.ordem[0].titulo] };
  const before = byteSize(original);
  const reduced = fitCourseContext(original);
  assert.ok(byteSize(reduced) <= LIMIT);
  assert.equal(reduced.pedido, original.pedido);
  assert.equal(reduced.mandato, original.mandato);
  assert.equal(byteSize(original), before);
  assert.equal(original.indiceConfirmado, index);
  assert.equal(original.indiceConfirmado.ideias.length, 393);
  assert.equal(original.indiceConfirmado.requisitos.length, 262);
  let shortened = 0;
  for (const list of ["ordem", "partes", "ideias", "requisitos"]) {
    assert.ok(Array.isArray(reduced.indiceConfirmado[list]), `${list} mantém o nome e o tipo originais`);
    assert.ok(reduced.indiceConfirmado[list].length <= index[list].length);
    if (reduced.indiceConfirmado[list].length < index[list].length) shortened++;
  }
  assert.ok(shortened >= 3, "as listas que não cabem por inteiro são resumidas sem renomear chaves");
  const literal = JSON.stringify(reduced);
  assert.match(literal, /Foco sintético 001/);
  assert.match(literal, /Foco sintético 131/);
  assert.match(literal, /Ideia 1:/);
  assert.match(literal, /Ideia 393:/);
  assert.match(literal, /Requisito 1:/);
  assert.match(literal, /Requisito 262:/);
  assert.equal(literal.includes("db-foco-"), false);
  assert.match(reduced.contextoParcial, /acao:'pagina'/);
  assert.match(reduced.contextoParcial, /a partir de 1/);
  assert.match(reduced.contextoParcial, /intervalos absolutos/);
  for (const [list, total] of [["ordem", 131], ["partes", 8], ["ideias", 393], ["requisitos", 262]]) {
    const reducedList = reduced.indiceConfirmado[list];
    const meta = reduced.paginasContexto[`indiceConfirmado.${list}`];
    if (reducedList.length === total) {
      assert.equal(meta, undefined);
      assert.deepEqual(reducedList, index[list]);
      continue;
    }
    assert.equal(meta.total, total);
    assert.ok(meta.totalPaginas >= 2);
    assert.equal(meta.intervalos[0][0], 1);
    assert.equal(meta.intervalos.at(-1)[1], total);
    assert.deepEqual(recoverList(original, `indiceConfirmado.${list}`), index[list]);
  }
  assert.deepEqual(recoverList(reduced, "ideias"), index.ideias);
  assert.deepEqual(getCourseContextPage(original, "ordem", 1), getCourseContextPage(original, "indiceConfirmado.ordem", 1));
});

test("as fontes de 4 TXT com 64 resumos de 3000 bytes preservam a condição do último resumo", () => {
  const evidence = Array.from({ length: 64 }, (_, index) => ({
    janela: index + 1, documento: (index % 4) + 1,
    resumo: fixedBytes(`ABERTURA-${index + 1}: `, " evidência çãé ".repeat(20),
      index === 63 ? " CONDIÇÃO DECISIVA DO FIM." : ` FECHAMENTO-${index + 1}.`, 3000)
  }));
  const original = { pedido: "Use as quatro fontes.", mandato: "Confira a condição final.", evidencias: evidence };
  assert.ok(byteSize(original) > LIMIT);
  const reduced = fitCourseContext(original);
  assert.ok(byteSize(reduced) <= LIMIT);
  const preview = JSON.stringify(reduced);
  assert.match(preview, /ABERTURA-1:/);
  assert.match(preview, /CONDIÇÃO DECISIVA DO FIM/);
  assert.equal(reduced.paginasContexto.evidencias.total, 64);
  assert.ok(reduced.paginasContexto.evidencias.totalPaginas > 1);
  assert.deepEqual(recoverList(original, "evidencias"), evidence);
});

test("700 páginas com 140 resumos de 1900 bytes recuperam também o último trecho", () => {
  const evidence = Array.from({ length: 140 }, (_, index) => ({
    janela: index + 1, paginaFisica: (index * 5) + 1,
    resumo: fixedBytes(`INÍCIO-${index + 1}: `, " texto de página ".repeat(10),
      index === 139 ? " DECISÃO DA PÁGINA 700." : ` FIM-${index + 1}.`, 1900)
  }));
  const original = { pedido: "Confira as páginas.", mandato: "Conclua só com a condição final.", evidencias: evidence };
  assert.ok(byteSize(original) > LIMIT);
  const reduced = fitCourseContext(original);
  assert.ok(byteSize(reduced) <= LIMIT);
  const preview = JSON.stringify(reduced);
  assert.match(preview, /INÍCIO-1:/);
  assert.match(preview, /DECISÃO DA PÁGINA 700/);
  assert.equal(reduced.paginasContexto.evidencias.total, 140);
  assert.deepEqual(recoverList(original, "evidencias"), evidence);
});

test("UTF8, entrada longa, referência repetida e consulta reutilizada permanecem exatos", () => {
  const start = "INÍCIO-🚀-çãé-";
  const end = "-CONDIÇÃO-FINAL-🔬-çãé";
  const longText = start + "trecho 'citado' \\ linha\n🚀çãé".repeat(2200) + end;
  const longItem = { tipo: "resumo", texto: longText };
  const lastItem = { tipo: "resumo", texto: start + "outro conteúdo ".repeat(2200) + end + " FIM-DISTINTO-ÚLTIMO" };
  const shared = { janela: 2, documento: 1, resumo: "Item compartilhado." };
  const list = [longItem, shared, shared, longItem, lastItem];
  const original = { pedido: "Pedido longo.", mandato: "Mandato.", evidencias: list, resultados: list };
  const before = byteSize(original);
  const reduced = fitCourseContext(original, 10000);
  assert.ok(byteSize(reduced) <= 10000);
  assert.equal(byteSize(original), before);
  assert.equal(original.evidencias, list);
  assert.equal(original.resultados, list);
  const preview = JSON.stringify(reduced);
  assert.ok(preview.includes("INÍCIO-🚀-çãé-"));
  assert.ok(preview.includes("-CONDIÇÃO-FINAL-🔬-çãé"));
  assert.ok(preview.includes("FIM-DISTINTO-ÚLTIMO"));
  assert.equal(reduced.paginasContexto.evidencias.total, 5);
  assert.equal(reduced.paginasContexto.resultados.total, 5);
  assert.deepEqual(recoverList(original, "evidencias"), list);
  const page = getCourseContextPage(original, "evidencias", 2);
  assert.deepEqual(getCourseContextPage(original, "evidencias", 2), page);
  assert.deepEqual(getCourseContextPage(reduced, "evidencias", 2), page);
  const again = fitCourseContext(original, 10000);
  assert.deepEqual(again, reduced);
  assert.equal(original.evidencias, list);
});

test("página inválida ou ausente é rejeitada e a resposta recuperada integra o contexto seguinte", () => {
  const evidence = Array.from({ length: 64 }, (_, index) => ({
    janela: index + 1, documento: 1,
    resumo: fixedBytes(`FONTE-${index + 1}: `, " conteúdo ".repeat(35),
      index === 63 ? " CONDIÇÃO DISTANTE FINAL." : " fim.", 3000)
  }));
  const original = { pedido: "Peça integral.", mandato: "Mandato integral.", evidencias: evidence };
  const reduced = fitCourseContext(original);
  const totalPaginas = reduced.paginasContexto.evidencias.totalPaginas;
  for (const invalid of [0, -1, 1.5, "1", totalPaginas + 1, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => getCourseContextPage(original, "evidencias", invalid), error =>
      error.code === "invalid_turn" && (Number.isSafeInteger(invalid) && invalid >= 1
        ? error.details?.totalPaginas === totalPaginas : true));
  }
  for (const lista of ["", " evidencias", "inexistente", "__proto__.x"]) {
    assert.throws(() => getCourseContextPage(original, lista, 1), { code: "invalid_turn" });
  }
  assert.throws(() => getCourseContextPage({ a: { x: [1] }, b: { x: [2] } }, "x", 1),
    error => error.code === "invalid_turn" && /ambíguo/.test(error.message));
  const last = getCourseContextPage(original, "evidencias", totalPaginas);
  assert.equal(last.ultimo, 64);
  const nextRaw = { ...original, resultados: [{ operacao: "pagina", resultado: last }] };
  const next = fitCourseContext(nextRaw);
  assert.ok(byteSize(next) <= LIMIT);
  assert.ok(JSON.stringify(next).includes("CONDIÇÃO DISTANTE FINAL"));
  assert.match(next.resultados.at(-1).resultado.itens.at(-1).item.resumo, /CONDIÇÃO DISTANTE FINAL/);
  assert.throws(() => fitCourseContext({ pedido: "ç".repeat(100000) }),
    { code: "assistance_input_too_large" });
});
