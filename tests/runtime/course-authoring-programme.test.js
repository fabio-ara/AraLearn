import test from "node:test";
import assert from "node:assert/strict";
import { requestedProgramme, bindReadings, indexedProgramme, acceptOutline, resolveOutline, planRequest, nextLesson } from "../../src/assist/courseAuthoringPlanning.js";

const lesson = (codigo, titulo, objetivo, janelas = [1]) => ({ codigo, titulo, objetivo, janelas });

test("dois blocos numerados na mensagem reiniciam do 1 e preservam ramo, continuação e reordenação", () => {
  const request = [
    "Aponte as lições para o curso de programação.",
    "```text",
    "1. Cores",
    "1.1 Círculo: identificar as primárias",
    "e as secundárias.",
    "1.2 Contraste: comparar pares.",
    "",
    "1. Formas",
    "1.1 Polígonos: classificar lados.",
    "1.2 Simetria: reconhecer eixos.",
    "```"
  ].join("\n");
  const short = [{ passagens: [
    { linha: 1, trecho: "Texto livre complementar." },
    { linha: 2, trecho: "Temas transversais: observação." }
  ] }];
  const job = { request, totalLessons: 4, analysis: { short, extracts: [{}, {}] } };
  const programme = indexedProgramme(job);
  assert.equal(programme.length, 2);
  assert.deepEqual(programme[0], { codigo: "1", titulo: "Cores", licoes: [
    { codigo: "1.1", pauta: "Círculo: identificar as primárias e as secundárias." },
    { codigo: "1.2", pauta: "Contraste: comparar pares." }
  ] });
  assert.deepEqual(programme[1], { codigo: "1", titulo: "Formas", licoes: [
    { codigo: "1.1", pauta: "Polígonos: classificar lados." },
    { codigo: "1.2", pauta: "Simetria: reconhecer eixos." }
  ] });

  const result = { publico: "Quem começa", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("1.1", "Polígonos", "classificar lados", [1]),
      lesson("1.2", "Simetria", "reconhecer eixos", [2])
    ] },
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias e as secundárias.", [1]),
      lesson("1.2", "Contraste", "comparar pares.", [2])
    ] }
  ] };
  const outline = acceptOutline(result, job);
  assert.equal(outline.modulos[0].licoes[0].programa.pauta, "Polígonos: classificar lados.");
  assert.equal(outline.modulos[0].licoes[1].programa.pauta, "Simetria: reconhecer eixos.");
  assert.equal(outline.modulos[1].licoes[0].programa.pauta, "Círculo: identificar as primárias e as secundárias.");
  assert.equal(outline.modulos[1].licoes[1].programa.pauta, "Contraste: comparar pares.");

  const reversed = structuredClone(result);
  reversed.modulos.forEach(module => module.licoes.reverse());
  const reversedOutline = acceptOutline(reversed, job);
  assert.deepEqual(reversedOutline.modulos[0].licoes.map(item => item.programa.pauta),
    ["Simetria: reconhecer eixos.", "Polígonos: classificar lados."]);

  const context = { biblioteca: [], evidencias: [] };
  const plan = planRequest(job, context, undefined);
  assert.deepEqual(plan.programa, programme);
  assert.deepEqual(plan.documentos, short);
  assert.match(plan.tarefa, /Conserve texto livre, transversais e itens complementares/u);
  assert.equal(indexedProgramme({ ...job, request: "Curso de programação com quatro lições." }), undefined);
  assert.equal(indexedProgramme({ ...job, request: "Um programa com quatro lições sem lista numerada." }), undefined);
  assert.equal(indexedProgramme({ ...job, request: "1. Cores\n1.1 A: b\n1.2 C: d\n1.3 E: f", totalLessons: 2 }), undefined);
});

test("passagens de TXT e PDF, com códigos qualificados ou sem prefixo quando inequívoco", () => {
  const txt = { passagens: [
    { linha: 1, trecho: "G1. Cores" },
    { linha: 2, trecho: "G1.1 Círculo: identificar as primárias" },
    { linha: 3, trecho: "e as secundárias." },
    { linha: 4, trecho: "G1.2 Contraste: comparar pares." },
    { linha: 5, trecho: "E1. Formas" },
    { linha: 6, trecho: "E1.1 Polígonos: classificar lados." },
    { linha: 7, trecho: "E1.2 Simetria: reconhecer eixos." }
  ] };
  const txtJob = { request: "Organize este material em quatro lições.", totalLessons: 4,
    analysis: { short: [txt], extracts: [{}, {}] } };
  const txtProgramme = indexedProgramme(txtJob);
  assert.deepEqual(txtProgramme.map(module => module.codigo), ["G1", "E1"]);
  assert.equal(txtProgramme[0].licoes[0].pauta, "Círculo: identificar as primárias e as secundárias.");
  const txtOutline = acceptOutline({ publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "G1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("G1.1", "Círculo", "identificar as primárias e as secundárias."),
      lesson("G1.2", "Contraste", "comparar pares.") ] },
    { codigo: "E1", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("E1.1", "Polígonos", "classificar lados."),
      lesson("E1.2", "Simetria", "reconhecer eixos.") ] }
  ] }, txtJob);
  assert.equal(txtOutline.modulos[1].licoes[1].programa.pauta, "Simetria: reconhecer eixos.");
  const ambiguous = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias e as secundárias."),
      lesson("1.2", "Contraste", "comparar pares.") ] },
    { codigo: "1", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("1.1", "Polígonos", "classificar lados."),
      lesson("1.2", "Simetria", "reconhecer eixos.") ] }
  ] };
  assert.throws(() => acceptOutline(ambiguous, { ...txtJob, totalLessons: 4 }), { code: "invalid_turn" });
  const unprefixedInBranches = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "E1", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("1.1", "Polígonos", "classificar lados."),
      lesson("1.2", "Simetria", "reconhecer eixos.") ] },
    { codigo: "G1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias e as secundárias."),
      lesson("1.2", "Contraste", "comparar pares.") ] }
  ] };
  const branchOutline = acceptOutline(unprefixedInBranches, txtJob);
  assert.equal(branchOutline.modulos[0].licoes[0].programa.codigo, "E1.1");
  assert.equal(branchOutline.modulos[1].licoes[0].programa.codigo, "G1.1");

  const unique = { request: "Organize o material em duas lições.", totalLessons: 2,
    analysis: { short: [{ passagens: [
      { linha: 1, trecho: "R1. Cores" },
      { linha: 2, trecho: "R1.1 Círculo: identificar as primárias." },
      { linha: 3, trecho: "R1.2 Contraste: comparar pares." }
    ] }], extracts: [{}, {}] } };
  assert.equal(indexedProgramme(unique)[0].codigo, "R1");
  const unprefixed = acceptOutline({ publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias."),
      lesson("1.2", "Contraste", "comparar pares.") ] }
  ] }, unique);
  assert.equal(unprefixed.modulos[0].licoes[0].programa.codigo, "R1.1");
  const wrongPrefix = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "Q1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("Q1.1", "Círculo", "identificar as primárias."),
      lesson("Q1.2", "Contraste", "comparar pares.") ] }
  ] };
  assert.throws(() => acceptOutline(wrongPrefix, unique), { code: "invalid_turn" });
  const wrongLessonPrefix = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "R1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("Q1.1", "Círculo", "identificar as primárias."),
      lesson("R1.2", "Contraste", "comparar pares.") ] }
  ] };
  assert.throws(() => acceptOutline(wrongLessonPrefix, unique), { code: "invalid_turn" });

  const page = "1. Cores\n1.1 Círculo: identificar as primárias\ne as secundárias.\n1.2 Contraste: comparar pares.";
  const pdf = { passagens: [
    { pagina: 1, inicio: 0, trecho: page.slice(0, 29) },
    { pagina: 1, inicio: 29, trecho: page.slice(29) },
    { pagina: 2, inicio: 0, trecho: "1. Formas\n1.1 Polígonos: classificar lados.\n1.2 Simetria: reconhecer eixos." }
  ] };
  const pdfJob = { request: "Siga a lista abaixo.", totalLessons: 4,
    analysis: { short: [pdf], extracts: [{}, {}] } };
  const pdfProgramme = indexedProgramme(pdfJob);
  assert.equal(pdfProgramme.length, 2);
  assert.equal(pdfProgramme[0].licoes[0].pauta, "Círculo: identificar as primárias e as secundárias.");
  assert.equal(pdfProgramme[1].titulo, "Formas");
  assert.deepEqual(indexedProgramme({ ...pdfJob, totalLessons: undefined }), pdfProgramme);

  const markdown = { request: ["## 1. Cores", "- **1.1 Círculo**: identificar as primárias",
    "  e as secundárias.", "**1.2 Contraste**: comparar pares."].join("\n"),
    totalLessons: 2, analysis: { extracts: [{}, {}] } };
  const markdownProgramme = [{ codigo: "1", titulo: "Cores", licoes: [
    { codigo: "1.1", pauta: "Círculo: identificar as primárias e as secundárias." },
    { codigo: "1.2", pauta: "Contraste: comparar pares." }
  ] }];
  assert.deepEqual(indexedProgramme(markdown), markdownProgramme);
  const alphabetic = { request: ["a. 1. Cores", "(b) 1.1 Círculo: identificar as primárias",
    "e as secundárias.",
    "c) 1.2 Contraste: comparar pares."].join("\n"), totalLessons: 2, analysis: { extracts: [{}, {}] } };
  assert.deepEqual(indexedProgramme(alphabetic), markdownProgramme);
  const mixed = { request: "R1. Cores\n1.1 Círculo: identificar as primárias.\n1.2 Contraste: comparar pares.",
    totalLessons: 2, analysis: { extracts: [{}, {}] } };
  assert.deepEqual(indexedProgramme(mixed), [{ codigo: "R1", titulo: "Cores", licoes: [
    { codigo: "R1.1", pauta: "Círculo: identificar as primárias." },
    { codigo: "R1.2", pauta: "Contraste: comparar pares." }
  ] }]);
  const duplicate = { request: "1. Cores\n1.1 A: b\n1.1 C: d", totalLessons: 2, analysis: { extracts: [] } };
  assert.equal(indexedProgramme(duplicate), undefined);
});

test("código duplicado, área ou item ausente, objetivo trocado e tema deslocado são recusados antes da cobertura", () => {
  const request = ["1. Cores", "1.1 Círculo: identificar as primárias.", "1.2 Contraste: comparar pares.",
    "2. Formas", "2.1 Polígonos: classificar lados.", "2.2 Simetria: reconhecer eixos."].join("\n");
  const job = { request, totalLessons: 4, analysis: { extracts: [{}, {}] } };
  const proposal = () => ({ publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias."),
      lesson("1.2", "Contraste", "comparar pares.") ] },
    { codigo: "2", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("2.1", "Polígonos", "classificar lados."),
      lesson("2.2", "Simetria", "reconhecer eixos.") ] }
  ] });
  assert.equal(acceptOutline(proposal(), job).modulos.length, 2);

  const duplicateLesson = proposal();
  duplicateLesson.modulos[1].licoes[1].codigo = "2.1";
  assert.throws(() => acceptOutline(duplicateLesson, job), { code: "invalid_turn" });

  const duplicateModule = proposal();
  duplicateModule.modulos[1].codigo = "1";
  assert.throws(() => acceptOutline(duplicateModule, job), { code: "invalid_turn" });

  const missingModule = proposal();
  missingModule.modulos.pop();
  assert.throws(() => acceptOutline(missingModule, job), error =>
    error.code === "invalid_turn" && error.missingModules?.length === 1 && error.missingModules[0].codigo === "2");

  const missingItem = proposal();
  missingItem.modulos[1].licoes.pop();
  assert.throws(() => acceptOutline(missingItem, job), error =>
    error.code === "invalid_turn" && error.missing?.join(",") === "2.2" && error.missingItems?.length === 1);

  const swappedWithin = proposal();
  swappedWithin.modulos[0].licoes[0] = lesson("1.1", "identificar as primárias.", "Círculo");
  assert.throws(() => acceptOutline(swappedWithin, job), { code: "invalid_turn" });

  const themeMoved = proposal();
  themeMoved.modulos[0].licoes[0].titulo = "Contraste";
  themeMoved.modulos[0].licoes[1].titulo = "Círculo";
  assert.throws(() => acceptOutline(themeMoved, job), { code: "invalid_turn" });

  const objectiveMoved = proposal();
  objectiveMoved.modulos[0].licoes[0].objetivo = "comparar pares.";
  objectiveMoved.modulos[0].licoes[1].objetivo = "identificar as primárias.";
  assert.throws(() => acceptOutline(objectiveMoved, job), { code: "invalid_turn" });

  const nestedObjectivesJob = { request: ["1. Cores", "1.1 Círculo: reconhecer.",
    "1.2 Contraste: reconhecer padrões."].join("\n"), totalLessons: 2, analysis: { extracts: [{}, {}] } };
  const nestedObjectives = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "reconhecer padrões."),
      lesson("1.2", "Contraste", "reconhecer.") ] }
  ] };
  assert.throws(() => acceptOutline(nestedObjectives, nestedObjectivesJob), { code: "invalid_turn" });

  const objectiveUsesOtherTheme = proposal();
  objectiveUsesOtherTheme.modulos[0].licoes[0].objetivo = "Contraste";
  assert.throws(() => acceptOutline(objectiveUsesOtherTheme, job), { code: "invalid_turn" });

  const moduleMoved = proposal();
  moduleMoved.modulos[0].titulo = "Formas";
  moduleMoved.modulos[1].titulo = "Cores";
  assert.throws(() => acceptOutline(moduleMoved, job), { code: "invalid_turn" });
});

test("homônimos entre lições de ramos distintos são aceitos e distinguidos pelo ramo", () => {
  const request = ["1. Cores", "1.1 Introdução: reconhecer o tema de cores.", "1.2 Prática: comparar pares.",
    "2. Formas", "2.1 Introdução: reconhecer o tema de formas.", "2.2 Prática: classificar lados."].join("\n");
  const job = { request, totalLessons: 4, analysis: { extracts: [{}, {}] } };
  const outline = acceptOutline({ publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Introdução", "reconhecer o tema de cores."),
      lesson("1.2", "Prática", "comparar pares.") ] },
    { codigo: "2", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("2.1", "Introdução", "reconhecer o tema de formas."),
      lesson("2.2", "Prática", "classificar lados.") ] }
  ] }, job);
  assert.equal(outline.modulos[0].licoes[0].titulo, "Introdução");
  assert.equal(outline.modulos[1].licoes[0].titulo, "Introdução");
  assert.equal(outline.modulos[0].licoes[0].programa.pauta, "Introdução: reconhecer o tema de cores.");
  assert.equal(outline.modulos[1].licoes[0].programa.pauta, "Introdução: reconhecer o tema de formas.");
  assert.equal(nextLesson(outline).atual.titulo, "Introdução");

  const siblings = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Introdução", "reconhecer o tema de cores."),
      lesson("1.2", "Introdução", "comparar pares.") ] },
    { codigo: "2", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("2.1", "Introdução", "reconhecer o tema de formas."),
      lesson("2.2", "Prática", "classificar lados.") ] }
  ] };
  assert.throws(() => acceptOutline(siblings, job), { code: "invalid_turn" });
});

test("preserva texto livre e transversais ao lado da ementa indexada", () => {
  const request = ["Texto livre antes da lista.", "1. Cores", "Texto livre sob o cabeçalho.",
    "1.1 Círculo: identificar as primárias.",
    "1.2 Contraste: comparar pares.", "## Temas transversais", "- Cidadania", "- Observação",
    "", "Texto livre: observar o material durante o curso."].join("\n");
  const job = { request, totalLessons: 4, analysis: { extracts: [{}, {}] } };
  const programme = indexedProgramme(job);
  assert.equal(programme.length, 1);
  assert.equal(programme[0].licoes.length, 2);
  const outline = acceptOutline({ publico: "Geral", preRequisitos: ["Ler"], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias."),
      lesson("1.2", "Contraste", "comparar pares."),
      { titulo: "Observação livre", objetivo: "Registrar o que foi visto", janelas: [] }
    ] },
    { codigo: "T1", titulo: "Temas transversais", objetivo: "Integrar os assuntos", licoes: [
      { codigo: "T1.1", titulo: "Cidadania", objetivo: "Relacionar escolhas cotidianas", janelas: [] }
    ] }
  ] }, job);
  assert.equal(outline.modulos[0].licoes.length, 3);
  assert.equal(outline.modulos[0].licoes[2].titulo, "Observação livre");
  assert.equal(outline.modulos[0].licoes[2].objetivo, "Registrar o que foi visto");
  assert.equal(outline.modulos[0].licoes[2].programa, undefined);
  assert.equal(outline.modulos[1].titulo, "Temas transversais");
  assert.equal(outline.modulos[1].licoes[0].programa, undefined);
  assert.equal(outline.modulos[0].licoes[0].programa.pauta, "Círculo: identificar as primárias.");
});

test("retomada completa os itens ausentes no ramo correto mesmo com códigos repetidos e módulos reordenados", async () => {
  const request = ["1. Cores", "1.1 Círculo: identificar as primárias.", "1.2 Contraste: comparar pares.",
    "", "1. Formas", "1.1 Polígonos: classificar lados.", "1.2 Simetria: reconhecer eixos."].join("\n");
  const job = { request, totalLessons: 4, analysis: { extracts: [{}, {}] } };
  const partial = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Formas", objetivo: "Reconhecer formas", licoes: [
      lesson("1.1", "Polígonos", "classificar lados.") ] },
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.1", "Círculo", "identificar as primárias.") ] }
  ] };
  const calls = [];
  const answers = new Map([
    ["Cores:1.2", { titulo: "Contraste", objetivo: "comparar pares.", janelas: [2] }],
    ["Formas:1.2", { titulo: "Simetria", objetivo: "reconhecer eixos.", janelas: [1] }]
  ]);
  const restored = await resolveOutline(partial, job, { evidencias: [] }, async ctx => {
    calls.push([ctx.area, ctx.item.codigo, ctx.item.pauta]);
    assert.equal(ctx.proximoPasso.operacao, "completar_ementa");
    return answers.get(ctx.area + ":" + ctx.item.codigo);
  });
  assert.deepEqual(calls, [
    ["Cores", "1.2", "Contraste: comparar pares."],
    ["Formas", "1.2", "Simetria: reconhecer eixos."]
  ]);
  assert.equal(restored.modulos[0].licoes.length, 2);
  assert.equal(restored.modulos[0].licoes[1].titulo, "Simetria");
  assert.equal(restored.modulos[0].licoes[1].programa.pauta, "Simetria: reconhecer eixos.");
  assert.equal(restored.modulos[1].licoes[1].titulo, "Contraste");
  assert.equal(restored.modulos[1].licoes[1].programa.pauta, "Contraste: comparar pares.");
  assert.deepEqual(partial.modulos[0].licoes.length, 1);

  const combined = structuredClone(partial);
  combined.modulos[0].licoes[0].janelas = [9];
  const operations = [];
  const repaired = await resolveOutline(combined, job,
    { evidencias: [{ janela: 1 }, { janela: 2 }] }, async ctx => {
      operations.push(ctx.proximoPasso.operacao);
      if (ctx.proximoPasso.operacao === "completar_ementa") {
        return answers.get(ctx.area + ":" + ctx.item.codigo);
      }
      assert.equal(ctx.proximoPasso.operacao, "rever_janelas");
      return { janelas: [1] };
    });
  assert.deepEqual(operations, ["completar_ementa", "completar_ementa", "rever_janelas"]);
  assert.deepEqual(repaired.modulos[0].licoes[0].janelas, [1]);

  const qualifiedJob = { request: ["R1. Cores", "R1.1 Círculo: identificar as primárias.",
    "R1.2 Contraste: comparar pares."].join("\n"), totalLessons: 2, analysis: { extracts: [{}, {}] } };
  const qualifiedPartial = { publico: "Geral", preRequisitos: [], modulos: [
    { codigo: "1", titulo: "Cores", objetivo: "Reconhecer cores", licoes: [
      lesson("1.2", "Contraste", "comparar pares.") ] }
  ] };
  const positioned = await resolveOutline(qualifiedPartial, qualifiedJob, { evidencias: [] }, async () => (
    { titulo: "Círculo", objetivo: "identificar as primárias.", janelas: [1] }));
  assert.deepEqual(positioned.modulos[0].licoes.map(item => item.programa.codigo), ["R1.1", "R1.2"]);

  const withoutModule = { publico: "Geral", preRequisitos: [], modulos: [partial.modulos[0]] };
  await assert.rejects(resolveOutline(withoutModule, job, { evidencias: [] }, assert.fail), error =>
    error.code === "invalid_turn" && error.missingModules?.length === 1);
});

test("o programa anterior sobrevive aos anexos e mantém o vínculo das lições homônimas após salvar", () => {
  const text = ["1. Cor", "1.1 Contraste: comparar tons.", "1.2 Luz: observar sombras.",
    "1. Música", "1.1 Contraste: comparar ritmos.", "1.2 Pausa: reconhecer intervalos."].join("\n");
  const history = [{ role: "user", text }, { role: "user", text: "Considere também este livro." }];
  const programme = requestedProgramme(history, [{ passages: [{ texto: text.replace("tons", "sons") }] }]);
  assert.equal(programme[0].licoes[0].pauta, "Contraste: comparar tons.");
  assert.deepEqual(requestedProgramme([], [{ passages: [{ pagina: 1, texto: text }] }]), programme);
  const readings = programme.map((m, i) => ({ modulo: m.titulo, titulo: "Contraste",
    objetivo: m.licoes[0].pauta, focos: ["Exemplo " + i], janelas: [i + 4] }));
  const modules = readings.map((r, i) => ({ title: r.modulo, lessons: [{ id: "lesson-" + i,
    title: r.titulo, objective: r.objetivo, microsequences: [{ title: r.focos[0] }] }] }));
  const plan = { curriculum: { modules } };
  const saved = bindReadings(readings, plan);
  modules.reverse();
  assert.deepEqual(bindReadings(structuredClone(saved), plan), saved);
  assert.equal(saved.find(entry => entry.id === modules[0].lessons[0].id).janelas[0], 5);
  modules[0].lessons[0].objective = readings[0].objetivo;
  assert.throws(() => bindReadings(saved, plan), { code: "invalid_turn" });
});
