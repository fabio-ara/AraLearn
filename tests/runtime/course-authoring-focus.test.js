import test from "node:test";
import assert from "node:assert/strict";
import { checkDraftProgression, existingDesign, singleDraft, assembleFocus, transportMaterial, focusDecision, focusComponents, nextProductionStep, prepareFocus, summarizeProduction } from "../../src/assist/courseAuthoringSteps.js";
import { savedApplication, reviewHistory, unresolvedTask, recurringFinding, checkPractice, amendUnit, verifyChoices, readInspection, locateFindings, checkReapplication, checkRepairSources } from "../../src/assist/courseAuthoringInspection.js";
import { availablePart, reviewedFocus } from "../../src/assist/courseAuthoringScope.js";
import { pendingBranch, checkNewBranch, resolveOutline, acceptOutline, developLesson, finishPlan, indexedProgramme, nextLesson, planRequest } from "../../src/assist/courseAuthoringPlanning.js";
import { describeDocument, registerDocument, registerPassages, windowCitations } from "../../src/assist/courseAuthoringDocuments.js";

test("a continuação de parte do alcance reaproveita o rascunho apenas com a mesma revisão, documentos e alvo", async () => {
  const { parseCourseProposal } = await import("../../src/assist/courseAuthoring.js");
  const map = [1, 2, 3, 4].map(number => ({
    id: "f" + number, number, lesson: "l", lessonNumber: 1, title: "Unidade " + number
  }));
  const request = "Continue do segundo ao terceiro foco";
  const row = { courseId: "c", title: "Curso", objective: "Estudar", documents: [{ id: "d", hash: "h" }],
    question: { revision: 8, request }, job: { id: "j", revision: 8, scope: "producao", bound: map.slice(0, 3),
      design: { focus: map[1].title }, material: { microssequencia: map[1].title }, documentIds: ["d"] } };
  const propose = (numeros = [2, 3], novoRascunho) => parseCourseProposal({ novoRascunho, escopo: "producao", texto: request,
    comparacao: "Preservo o primeiro foco.", ate: "Até a revisão dos focos", pedidoExpresso: request,
    alcance: { tipo: "focos", numeros } }, row, undefined, map);
  assert.equal(propose().resumeDraft, true);
  assert.match(propose().summary, /Retoma o rascunho/u);
  assert.equal(propose([3]).resumeDraft, false);
  const redo = propose([2], true);
  assert.equal(redo.resumeDraft, false);
  assert.equal(redo.restartDraft, true);
  assert.match(redo.summary, /Refaz o rascunho.*mantém o anterior em pausa/u);
  assert.equal(propose([3], true).restartDraft, false);
  assert.equal(propose([2, 3, 4]).resumeDraft, false);
  row.question.revision++;
  assert.equal(propose().resumeDraft, false);
  row.question.revision--;
  row.documents[0].id = "outro";
  assert.equal(propose().resumeDraft, false);
});

test("em pedido longo só anuncia o foco com capítulo, unidades e revisões confirmadas", () => {
  const selected = [{ id: "a", lesson: "l", title: "Leitura" }, { id: "b", lesson: "l", title: "Aplicação" }];
  const facts = { focuses: selected.map(item => ({ ...item, materialized: true, inspected: false })) };
  assert.equal(availablePart(selected[0], selected, facts), undefined);
  facts.focuses[0].inspected = true;
  assert.match(availablePart(selected[0], selected, facts), /estudar “Leitura”. Falta um foco .*“Aplicação”/u);
  facts.focuses[0].materialized = false;
  assert.equal(availablePart(selected[0], selected, facts), undefined);
  facts.focuses[0].materialized = true;
  facts.focuses[1].inspected = true;
  assert.equal(availablePart(selected[1], selected, facts), undefined);
});

test("um foco já estudável exige todas as leituras e revisões mesmo com a parte em montagem", () => {
  const proof = { etapa: "montagem", estruturaCompleta: false, esperados: 4, leituras: 4, revisados: 4, falhas: 0 };
  assert.ok(reviewedFocus(proof));
  for (const change of [{ revisados: 3 }, { leituras: 3 }, { falhas: 1 }, { etapa: "correcao" },
    { esperados: 0, leituras: 0, revisados: 0 }]) assert.ok(!reviewedFocus({ ...proof, ...change }));
});

test("um ramo vazio retomado aponta para a primeira lacuna, sem duplicar irmãos", () => {
  const modules = [{ title: "Trajetos", lessons: [{ title: "Chegada", microsequences: [] }] },
    { title: "Percursos", lessons: [] }];
  assert.deepEqual(pendingBranch(modules), { tipo: "microssequencia", destino: { modulo: 1, licao: 1 } });
  assert.throws(() => checkNewBranch(modules, { tipo: "modulo", titulo: " trajetos " }), /já existe/u);
  assert.throws(() => checkNewBranch(modules, { tipo: "licao", titulo: "Chegada", destino: { modulo: 1 } }), /já existe/u);
  checkNewBranch(modules, { tipo: "licao", titulo: "Chegada", destino: { modulo: 2 } });
  modules[0].lessons[0].microsequences.push({ title: "Passos" });
  assert.deepEqual(pendingBranch(modules), { tipo: "licao", destino: { modulo: 2 } });
});

test("os vínculos vigentes vêm das identidades do desenho mesmo antes de existir uma aula", () => {
  const plan = { instructionalAnalysisUnits: [{ id: "a" }], evidenceRequirements:
    [{ id: "b", statement: "Igual" }, { id: "c", statement: "Igual" }] };
  const targetPlanItems = { instructionalAnalysisUnitIds: ["a"], evidenceRequirementIds: ["c"] };
  assert.deepEqual(existingDesign(plan, { targetPlanItems }, "Passos"),
    { focus: "Passos", args: { analise: [1], evidencias: [2] } });
  assert.equal(existingDesign(plan, {}, "Passos"), undefined);
  targetPlanItems.evidenceRequirementIds[0] = "d";
  assert.throws(() => existingDesign(plan, { targetPlanItems }, "Passos"), /vínculo/u);
});

test("a fonte nova copia as passagens do anexo identificado mesmo quando o resumo faz outra afirmação", () => {
  const extracts = [1, 2].map(documento => ({ documento, resumo: "A passagem dá permissão.",
    citacoes: [{ pagina: 8, inicio: 210, trecho: documento === 2 ? "Não dá permissão." : "Dá permissão." }] }));
  const doc = describeDocument({ type: "PDF", passages: [] }, 2, extracts);
  const metadata = { titulo: "Emenda", tipo: "notice", citacao: "Emenda. 2026." };
  assert.equal(doc.passagens.length, 1);
  const command = registerDocument(doc, { ...metadata, passagens: [1] });
  assert.equal(command.ancoras[0].seletor.trechoExato, "Não dá permissão.");
  assert.equal(command.ancoras[0].localizadorHumano, "página 8, posição 211");
  assert.throws(() => registerDocument(doc, { ...metadata, passagens: [2] }), { code: "invalid_turn" });
  assert.throws(() => registerDocument(doc, { ...metadata, passagens: [] }), { code: "invalid_turn" });
});

test("os localizadores de texto mantêm a ordem e os números depois de linha vazia", () => {
  const doc = describeDocument({ type: "TXT", passages: ["Regra", "", "Exceção"].map((texto, n) =>
    ({ linha: n + 1, texto })) }, 2);
  const anchors = registerDocument(doc, { tipo: "document", titulo: "Manual", citacao: "Manual" }).ancoras;
  assert.deepEqual(anchors.map(item => item.localizadorHumano), ["linha 1", "linha 3"]);
  assert.equal(anchors[1].seletor.trechoExato, "Exceção");
  const window = { passagens: [{ linha: 1, inicio: 0, trecho: "ab" },
    { linha: 1, inicio: 2, trecho: "cd" }, { linha: 2, inicio: 0, trecho: "abcd" }] };
  assert.deepEqual(windowCitations(window, ["abcd"]), []);
});

test("a seleção pertence ao foco e leva os contratos instalados das duas rotas", async () => {
  const focus = { id: "b", title: "Passagem", objective: "Distinguir", dependencyMicrosequenceIds: ["a"] };
  const plan = { curriculum: { modules: [{ title: "M", lessons: [{ title: "L",
    microsequences: [{ id: "a", title: "Leitura" }, focus] }] }] },
    curriculumScopeItems: [{ statement: "Outra habilidade", curriculumTargets: [{ didacticMicrosequenceIds: ["a"] }] },
      { statement: "Quem pode passar", curriculumTargets: [{ didacticMicrosequenceIds: ["b"] }] }],
    evidenceRequirements: [{ statement: "Delimitar", description: JSON.stringify({
      contract: "aralearn.evidence-representations.v1", descricao: "Leitura",
      representacoes: { explicacao: ["aralearn.resource.paragraph@1.0.0"], unidades: ["aralearn.resource.annotated_text@1.0.0"] }
    }) }], parts: [{ title: "P", microsequences: [{title: "Passagem", studyUnitCount: 0}] }] };
  const index = summarizeProduction(plan);
  const job = { scope: "producao", bound: [{ title: "Passagem", path: { modulo: 1, licao: 1, microssequencia: 2 } }],
    finished: ["salvar_parte"], design: { focus: "Passagem", args: { evidencias: [1] } },
    material: { explicacoes: [{}], unidades: [{}, {}] } };
  const step = nextProductionStep(job, index);
  assert.deepEqual(step.foco.cobertura, [{ posicao: 2, enunciado: "Quem pode passar" }]);
  assert.deepEqual(step.foco.antes, ["Leitura"]);
  const components = await focusComponents(index, step);
  assert.ok(components.some(item => item.referencia === "aralearn.resource.annotated_text@1.0.0"));
  assert.ok(components.some(item => item.dados.required?.includes("selectionMode")));
  assert.deepEqual(focusDecision({ acao: "gravar" }, step).argumentos, { microssequencia: "Passagem", concluir: true });
  assert.equal(focusDecision({ acao: "compor", argumentos: { microssequencia: "Outro" } }, step).argumentos.microssequencia, "Outro");
});

test("a correção não pode dispensar a operação treinada nem deixar uma citação no trecho retirado", () => {
  const original = [{ unidade: "Caso", tarefas: ["Justificar"] }];
  const changes = [{ unidade: "Caso", conteudo: { title: "Caso", content: [] } }];
  const index = [{ posicao: 1, enunciado: "Reconhecer" }, { posicao: 2, enunciado: "Justificar" }];
  const tryTask = requisito => checkReapplication(original, changes, index, [{ unidade: "Caso", praticas: [{ requisito, oportunidade: "Nova situação" }] }]);
  assert.throws(() => tryTask(1), { code: "invalid_turn" });
  assert.throws(() => tryTask("Reconhecer"), { code: "invalid_turn" });
  tryTask(2);
  tryTask("Justificar");
  const detail = n => checkReapplication(original, changes, index,
    [{ unidade: "Caso", praticas: [{ requisito: 2, oportunidade: "🟣".repeat(n) }] }]);
  detail(240);
  assert.throws(() => detail(241), /240 caracteres/u);
  const cited = [{ tipo: "study_unit", alvo: "Caso", vinculos: [{ ocorrencias: ["O dado se perdeu."] }] }];
  assert.throws(() => checkRepairSources(cited, { correcoes: changes }), { code: "invalid_turn" });
  changes[0].conteudo.content.push({ data: { text: "O dado se perdeu." } });
  checkRepairSources(cited, { correcoes: changes });
});

test("a conferência estrutural paginada não repete unidades e não libera um fragmento incompleto", async () => {
  const candidate = { microssequencia: "Retomada", unidades: [{}], explicacoes: [] };
  const literal = JSON.stringify({ preflight: { state: "ready", referencia: "recebida" } });
  const fixture = bad => {
    let first = true;
    return async (name, { args }) => {
      assert.equal(name, "preparar_materializacao");
      assert.deepEqual(args, first ? candidate : { continuacao: "pagina" });
      const inicio = first ? 0 : 17;
      const fim = first ? 17 : literal.length;
      const context = { fragmento: { texto: literal.slice(inicio, fim), inicio, fim,
        total: literal.length + Number(bad) }, continuacao: first ? "pagina" : null, temMais: first };
      first = false;
      return { revision: 4, context };
    };
  };
  const env = { revision: 4 };
  assert.equal((await prepareFocus(fixture(false), env, candidate)).preparationReference, "recebida");
  await assert.rejects(prepareFocus(fixture(true), env, candidate), { code: "course_revision_conflict" });
});

test("programa enumerado conserva cada lição, inclusive quando a produção se limita à última", async () => {
  const job = { totalLessons: 26, request: "Mantenha todas as lições do programa. Produza só a última.",
    reach: { titulos: ["Item 26"] }, analysis: { short: [{ passagens: [] }], extracts: [{}, {}] } };
  const lines = job.analysis.short[0].passagens;
  const modulos = [];
  let n = 0;
  for (const [i, count] of [4, 3, 3, 3, 4, 3, 3, 3].entries()) {
    const codigo = "R" + (i + 1);
    const titulo = "Área " + i;
    lines.push({ trecho: codigo + ". " + titulo });
    const licoes = Array.from({ length: count }, (_, k) => {
      const id = codigo + "." + (k + 1);
      const title = "Item " + (++n);
      lines.push({ trecho: id + " " + title });
      return { codigo: id, titulo: title, objetivo: "Entender " + title, janelas: [2] };
    });
    modulos.push({ codigo, titulo, objetivo: "Trabalhar " + titulo, licoes });
  }
  const proposal = { publico: "Quem começa", preRequisitos: [], modulos };
  assert.equal(indexedProgramme(job).length, 8);
  const wrong = structuredClone(proposal);
  wrong.modulos[0].licoes[0].codigo = "R1.2";
  assert.throws(() => acceptOutline(wrong, job), { code: "invalid_turn" });
  const copy = structuredClone(proposal);
  const [item] = copy.modulos[4].licoes.splice(1, 1);
  const calls = [];
  const restored = await resolveOutline(copy, job, { evidencias: [] }, async ctx => {
    calls.push(ctx.item.codigo);
    assert.equal(ctx.item.pauta, item.titulo);
    return { ...item, codigo: "inesperado", microssequencias: ["não aceitar"] };
  });
  assert.deepEqual(calls, [item.codigo]);
  assert.deepEqual(restored, acceptOutline(proposal, job));
  assert.equal(copy.modulos[4].licoes.length, 3);
  job.outline = acceptOutline(proposal, job);
  assert.throws(() => finishPlan(job.outline), { code: "invalid_turn" });
  const chapter = { proposito: "Reconstruir o raciocínio", pressupostos: [], relacoes: [], fontesPrevistas: [] };
  const context = { biblioteca: [], evidencias: [{ resumo: "primeira" }, { resumo: "segunda" }] };
  const obligations = new Map();
  for (let number = 1; number <= 26; number++) {
    const lesson = nextLesson(job.outline);
    const request = planRequest(job, context, lesson);
    assert.equal(request.licao.atual.programa.pauta, "Item " + number);
    assert.deepEqual(request.evidencias.map(item => item.resumo), ["segunda"]);
    const cobertura = ["Comum", ...Array.from({ length: 12 }, (_, i) => "Competência " + number + " / " + i)];
    const titulo = "Operação " + number;
    const decision = { licao: lesson.atual.titulo, microssequencias: [{ titulo, objetivo: "Saber executar",
      cobertura, dependencias: number > 1 ? ["#" + (number - 1)] : [], explicacao: chapter }] };
    assert.throws(() => developLesson(job.outline, { ...decision, licao: "Outra" }, []), { code: "invalid_turn" });
    assert.equal(nextLesson(job.outline).numero, number);
    developLesson(job.outline, decision, []);
    if (number > 1) assert.deepEqual(lesson.atual.microssequencias[0].dependencias, ["Operação " + (number - 1)]);
    obligations.set(titulo, cobertura);
    job.outline = structuredClone(job.outline);
  }
  assert.equal(nextLesson(job.outline), undefined);
  assert.equal(finishPlan(job.outline).itensDeEscopo.length, 313);
  const map = finishPlan(job.outline, { maxItems: 256, items: { maxLength: 2000 } });
  assert.equal(map.itensDeEscopo.length, 27);
  for (const lesson of map.modulos.flatMap(m => m.licoes)) {
    assert.deepEqual(Object.keys(lesson), ["titulo", "objetivo", "microssequencias"]);
    for (const focus of lesson.microssequencias) {
      assert.deepEqual(focus.cobertura.flatMap(item => item.split("\n")), obligations.get(focus.titulo));
      assert.ok(focus.cobertura.every(item => map.itensDeEscopo.includes(item)));
    }
  }
  assert.equal(finishPlan(job.outline).itensDeEscopo.length, 313);
  // A compact list of scope items can still overflow the combined SQL field.
  const longer = structuredClone(job.outline);
  for (const module of longer.modulos) for (const lesson of module.licoes) {
    lesson.microssequencias[0].cobertura.push("Condição " + lesson.titulo + " " + "detalhada ".repeat(40));
  }
  const detailed = finishPlan(longer, { maxItems: 256, items: { maxLength: 2000 } });
  assert.equal(detailed.itensDeEscopo.length, 26);
  assert.ok(detailed.itensDeEscopo.join("\n").length <= 8000);
  for (const lesson of detailed.modulos.flatMap(m => m.licoes)) {
    const focus = lesson.microssequencias[0];
    assert.deepEqual(focus.cobertura, [lesson.titulo]);
    assert.deepEqual(focus.explicacao.relacoes.slice(0, 13), obligations.get(focus.titulo));
    assert.ok(focus.explicacao.relacoes.at(-1).startsWith("Condição " + lesson.titulo + " "));
  }
});

test("compor resolve o lugar da resposta e as identidades antes de conferir o retorno local", async () => {
  const { inspectCoursePracticeAuthoring } = await import("../../src/domain/coursePracticeAuthoring.js");
  const text = { package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Relação" } };
  const option = { package: "aralearn.response.choice", version: "1.0.0", data: {} };
  const slot = { position: 1, key: "unidades",
    components: [{ referencia: "aralearn.response.choice@1.0.0", lugares: ["response"] }] };
  const choice = { title: "Caso", role: "practice", content: [text, option], feedback: [{ ...text, data: { text: "Uma razão." } }],
    aplicacaoPedagogica: { praticas: [{ requisito: 2 }] } };
  const part = singleDraft(choice, slot);
  const draft = assembleFocus(null, { ...part.argumentos, microssequencia: "Foco" });
  const unit = transportMaterial(draft).unidades[0].conteudo;
  assert.equal(unit.response.package, option.package);
  assert.equal(unit.content.length, 1);
  assert.deepEqual(inspectCoursePracticeAuthoring(unit), []);
  assert.equal(choice.content.length, 2);
  assert.throws(() => singleDraft(choice, { ...slot, practice: [{ posicao: 3 }] }), { code: "invalid_turn" });
  assert.throws(() => singleDraft({ ...choice, role: "theory",
    aplicacaoPedagogica: { ideiasIntroduzidas: [{ nome: "Outra" }] } }, { ...slot, teach: [{ posicao: 1 }] }), { code: "invalid_turn" });
});

test("a preparação resolve colisões entre a tela e os comentários sem deslocar o alvo da resposta", () => {
  const text = { package: "aralearn.resource.paragraph", version: "1.0.0", id: "dado", data: { text: "Dado" } };
  const response = { id: "dado", package: "aralearn.response.choice", version: "1.0.0", data: { targetId: "dado" } };
  const draft = { unidades: [{ conteudo: { content: [text], response,
    feedback: [{ ...text, data: { text: "Justificativa" } }, { ...text, id: "fixo" }] } }], explicacoes: [] };
  const { content, response: attempt, feedback } = transportMaterial(draft).unidades[0].conteudo;
  assert.equal(content[0].id, "dado");
  assert.equal(attempt.data.targetId, "dado");
  assert.equal(feedback[1].id, "fixo");
  const ids = [...content, attempt, ...feedback].map(block => block.id);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, 4);
  assert.equal(response.id, "dado");
  assert.equal(draft.unidades[0].conteudo.feedback[0].id, "dado");
});

test("a explicação de uma ideia não pode aparecer na teoria anterior à introdução", () => {
  const plan = { ideias: [{ posicao: 1, enunciado: "Ordenação" }] };
  const earlier = { posicao: 1, aplicacaoPedagogica: { explicacoes: [{ ideia: 1 }] } };
  const intro = { posicao: 2, aplicacaoPedagogica: { ideiasIntroduzidas: [1], explicacoes: [{ ideia: 1 }] } };
  assert.throws(() => checkDraftProgression(null, { unidades: [earlier, intro] }, plan), { prerequisite: 1 });
  checkDraftProgression(null, { unidades: [intro, { ...earlier, posicao: 3 }] }, plan);
});

test("na revisão iniciada em outro cliente o repertório atual localiza o ensino e a prática pelas identidades", () => {
  const plan = { curriculumScopeItems: [{ id: "s" }], evidenceRequirements: [{ id: "r1" }, { id: "r2" }],
    instructionalAnalysisUnits: [{ id: "a" }, { id: "b" }] };
  const original = { introducedInstructionalAnalysisUnitIds: ["b"], usedInstructionalAnalysisUnitIds: ["a"],
    curriculumScopeItemIds: ["s"], explanationApplications: [{ instructionalAnalysisUnitId: "b", developedForms: ["contrast"],
      notApplicable: [{ form: "representation_link", reason: "Nenhuma figura nesta unidade." }] }],
    practiceApplications: [{ opportunityId: "Escolha", variedDimensions: ["case_or_data"], evidenceRequirementId: "r2" }] };
  const restored = savedApplication(plan, original);
  assert.deepEqual(restored.ideiasIntroduzidas, [2]);
  assert.deepEqual(restored.ideiasUtilizadas, [1]);
  assert.deepEqual(restored.cobertura, [1]);
  assert.deepEqual(restored.explicacoes[0].formasNaoAplicaveis, [{ forma: "representation_link", motivo: "Nenhuma figura nesta unidade." }]);
  assert.deepEqual(restored.praticas, [{ requisito: 2, oportunidade: "Escolha", dimensoesVariadas: ["case_or_data"] }]);
  plan.evidenceRequirements.pop();
  assert.throws(() => savedApplication(plan, original));
});

test("uma emenda textual opera sobre a tela exata sem reescrever identificadores, decisões e textos repetidos", async () => {
  const item = { id: "texto", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Leia, compare e compare." } };
  const saved = { title: "Caso", role: "theory", content: [item], feedback: [], topics: [] };
  const screen = { studyUnits: [{ studyUnit: saved }] };
  const amend = antes => amendUnit({ unidade: "Caso", trocas: [{ antes, depois: "Justifique" }] }, screen);
  await assert.rejects(amend("texto"), { code: "invalid_turn" });
  await assert.rejects(amend("compare"), { code: "invalid_turn" });
  const command = await amend("Leia");
  const changes = command.argumentos.correcoes;
  const renamed = await amendUnit({ unidade: "Caso", novoTitulo: "Título ajustado", trocas: [] }, screen);
  const edit = renamed.argumentos.correcoes[0];
  assert.equal(edit.unidade, "Caso");
  assert.deepEqual(edit.conteudo, { ...saved, title: "Título ajustado" });
  await assert.rejects(amendUnit({ unidade: "Caso", novoTitulo: "Caso", trocas: [] }, screen), /não mudou/u);
  const numbered = await amendUnit({ unidade: "Caso", trocas: [{ campo: 1, modo: "acrescentar", texto: "Justifique." }] }, screen);
  assert.equal(numbered.argumentos.correcoes[0].conteudo.content[0].data.text, "Leia, compare e compare. Justifique.");
  assert.equal(item.data.text, "Leia, compare e compare.");
  assert.equal(changes[0].conteudo.content[0].data.text, "Justifique, compare e compare.");
  const review = { microssequencia: "Foco", unidadesCorrigidas: changes,
    escolhasAnteriores: [{ unidade: "Caso", aplicacao: { ideiasIntroduzidas: [2], cobertura: [3] } }] };
  const decide = trecho => verifyChoices({ conferidas: [{ unidade: "Caso", motivo: "Preserva a exigência", trecho }] }, review);
  assert.throws(() => decide("Leia"), { code: "invalid_turn" });
  assert.deepEqual(decide("Justifique").argumentos.unidades[0].ideiasIntroduzidas, [2]);
});

test("a paginação do repertório relê os requisitos inteiros depois de uma correção", async () => {
  const full = { evidencias: [{ posicao: 1, enunciado: "Decidir e justificar" }] };
  const text = JSON.stringify(full);
  const args = { microssequencia: "Escolha" };
  let reads = 0;
  const restored = await readInspection(async (name, input) => {
    assert.equal(name, "consultar_repertorio_instrucional");
    assert.deepEqual(input.args, reads ? { ...args, continuacao: "p2" } : args);
    const inicio = reads ? 12 : 0;
    const fim = reads++ ? text.length : 12;
    return { revision: 4, context: { fragmento: { inicio, fim, total: text.length, texto: text.slice(inicio, fim) },
      continuacao: reads === 1 ? "p2" : null } };
  }, { revision: 4 }, args, () => {}, "consultar_repertorio_instrucional");
  assert.deepEqual(restored, full);
  assert.equal(reads, 2);
});

test("uma evidência não literal não se torna citação nem elimina o defeito", () => {
  const basis = { rows: [["Item novo", "A resposta"]] };
  const finding = { dimension: "alignment", reason: "A tabela entrega a resposta." };
  const negative = { outcome: "needs_attention",
    findings: [{ ...finding, evidence: ["Item novo. A resposta.", "A resposta"] }] };
  assert.deepEqual(locateFindings(negative, basis).findings, [{ ...finding, evidence: ["A resposta"] }]);
  const positive = { outcome: "consistent", verified: true, evidence: ["Item novo. A resposta."] };
  assert.equal(locateFindings(positive, basis), positive);
});

test("a obra admite passagens de várias janelas sem violar o limite por escrita", () => {
  const doc = { passagens: Array.from({ length: 23 }, (_, i) => ({ trecho: "Referência " + (i + 1), pagina: i + 1, inicio: 0 })) };
  const decision = { tipo: "book", titulo: "Manual", citacao: "Manual, 2026.",
    passagens: [...doc.passagens.keys()].map(i => i + 1) };
  const { command, remaining } = registerPassages(doc, decision);
  assert.equal(command.ancoras.length, 8);
  assert.throws(() => registerPassages(doc, { ...decision, passagens: Array.from({ length: 65 }, (_, i) => i + 1) }), /64 âncoras/u);
  assert.deepEqual(remaining.map(batch => batch.length), [8, 7]);
  assert.equal(remaining[1][6].seletor.trechoExato, "Referência 23");
  assert.throws(() => registerPassages(doc, { ...decision, passagens: [...decision.passagens, 24] }), { code: "invalid_turn" });
});

test("um caso insuficiente não comprova sozinho a classificação exigida em casos decidíveis", () => {
  const observed = { response: "choice", question: "Há conclusão?", feedback: ["Não há dados."],
    requirements: [{ statement: "Classificar as peças pela regra." }] };
  const result = { meta: "aplicar", caso: "limite", antes: "Há conclusão?", depois: "Não há dados.", variacao: "Com dados, sim." };
  assert.match(checkPractice(observed, result, true), /única prática/u);
  assert.equal(checkPractice(observed, result, false), undefined);
  const statement = "Reconhecer a ausência dos dados necessários";
  assert.equal(checkPractice({ ...observed, requirements: [{ statement }] }, { ...result, objetivoDeLimite: statement }, true), undefined);
});

test("a revisão distingue uma dificuldade repetida de outro trecho na mesma dimensão", () => {
  const first = { revisao: 4, foco: "A", motivos: [{ dimension: "evidence", reason: "Escolha insuficiente",
    evidence: ["Anote no campo abaixo."] }] };
  const again = { revisao: 6, foco: "A", motivos: [{ dimension: "evidence", reason: "Não há campo",
    evidence: ["Anote no campo abaixo."] }] };
  assert.ok(recurringFinding(first, again));
  const practice = { alvo: { unidade: 2 }, exigencias: [{ tarefas: ["Calcular"] }] };
  const prior = { ...first, ...practice };
  const next = { ...again, ...practice, motivos: [{ dimension: "evidence", reason: "Faltou tentar." }] };
  assert.equal(unresolvedTask(prior, next), true);
  const missing = { ...prior, motivos: [{ dimension: "representation", reason: "O desenho não consta.", evidence: ["Figura"] }] };
  const changed = { ...next, motivos: [{ dimension: "representation", reason: "Sem gráfico na tentativa.", evidence: ["Leitura"] }] };
  assert.equal(unresolvedTask(missing, changed), true);
  assert.equal(unresolvedTask(missing, { ...changed, alvo: { unidade: 3 } }), false);
  assert.equal(unresolvedTask(missing, { ...changed, exigencias: [{ tarefas: ["Escrever"] }] }), false);
  let reviews = reviewHistory(undefined, prior);
  reviews = reviewHistory(reviews, { ...prior, alvo: { unidade: 1 }, revisao: 5 });
  assert.equal(reviews.length, 2);
  assert.equal(reviews.some(item => unresolvedTask(item, next)), true);
  reviews = reviewHistory(reviews, { ...next, reescrever: true });
  assert.equal(reviews.length, 2);
  assert.equal(reviews.find(item => item.alvo.unidade === 2).reescrever, true);
  assert.equal(reviewHistory(reviews, { ...next, foco: "B" }).length, 1);
  assert.equal(unresolvedTask(prior, { ...next, alvo: { unidade: 1 } }), false);
  assert.equal(unresolvedTask(prior, { ...next, exigencias: [{ tarefas: ["Ler"] }] }), false);
  assert.equal(unresolvedTask(prior, { ...next, motivos: [{ dimension: "feedback" }] }), false);
  assert.equal(recurringFinding(first, { ...again, foco: "B" }), undefined);
  assert.equal(recurringFinding(first, { ...again, motivos: [{ ...again.motivos[0], evidence: ["Outra instrução."] }] }), undefined);
});

test("a crítica feita em outra tela protege o campo citado da unidade realmente alterada", async () => {
  const { readRepairSources, repairFields, checkRepairFields } = await import("../../src/assist/courseAuthoringInspection.js");
  const occurrence = { slot: "content", resourceId: "texto", path: "text", quote: "no cais", prefix: null, suffix: null };
  const api = { loadCourseSources: async (course, opts) => {
    assert.equal(course, "curso");
    assert.deepEqual(opts, { mode: "target", expectedRevision: 7, targetKind: "study_unit", targetId: "alvo" });
    return { courseRevision: 7, items: [{ targetKind: opts.targetKind, targetId: opts.targetId,
      sourceLinks: [{ occurrences: [occurrence] }] }] };
  } };
  const item = { id: "texto", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Entrega no cais." } };
  const saved = { id: "alvo", title: "Nova", role: "theory", content: [item], feedback: [], topics: [] };
  const units = [{ studyUnit: saved }];
  const links = await readRepairSources(api, "curso", 7, units, [{}], () => {});
  assert.deepEqual((await repairFields(units, links))[0].campos[0].preservar, ["no cais"]);
  const edits = [{ unidade: "Nova", conteudo: saved }];
  await checkRepairFields(links, edits);
  saved.content = [{ ...item, id: "outro" }];
  await assert.rejects(checkRepairFields(links, edits), { code: "invalid_turn" });
  saved.content = [{ ...item, data: { text: "Entrega no cais ou no cais." } }];
  await assert.rejects(checkRepairFields(links, edits), { code: "invalid_turn" });
});

test("reler sem emenda exige passagens de cada alvo, tarefa e retorno na versão conferida", async () => {
  const { verifyReread } = await import("../../src/assist/courseAuthoringInspection.js");
  const paragraph = text => ({ id: "texto", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });
  const view = { explicacoes: [{ conteudo: { content: [paragraph("Ensino do capítulo")] } }],
    studyUnits: [{ studyUnit: { id: "a", content: [paragraph("Exposição")] } },
      { studyUnit: { id: "b", content: [paragraph("Situação")], response: { data: { question: "Onde?", options: ["Lá"] } },
        feedback: [paragraph("Razão da escolha")] } }] };
  const answer = { decisao: "manter", motivo: "A fonte sustenta a razão", capitulo: "Ensino do capítulo",
    unidades: [{ trecho: "Exposição" }, { trecho: "Situação", pergunta: "Onde?", retorno: "Razão da escolha" }] };
  const verify = (a, ids = ["a", "b"]) => verifyReread(view, a, ids);
  await verify(answer);
  const { checkRepairTargets } = await import("../../src/assist/courseAuthoringInspection.js");
  view.studyUnits[0].studyUnit.title = "Base";
  view.studyUnits[1].studyUnit.title = "Decisão";
  const change = (unidades, capitulo = false, estrutura = false) =>
    verify({ ...answer, decisao: "corrigir", alterar: { corrigirExplicacao: capitulo, posicoes: unidades, estrutura } });
  for (const refs of [[0], [3], [1, 1], [1.2], []]) await assert.rejects(change(refs), { code: "invalid_turn" });
  assert.equal((await change([2])).estrutura, false);
  assert.equal((await change([1], false, true)).estrutura, true);
  assert.equal((await change([1], false, true)).recompor, true);
  assert.equal((await change([1, 2], true, true)).recompor, true);
  const both = await change([2, 1], true);
  assert.equal(both.estrutura, true);
  assert.ok(!both.recompor);
  const correcoes = [{ unidade: "Base" }, { unidade: "Decisão", conteudo: { title: "Título novo" } }];
  const explicacoes = [{ foco: "Mesmo foco" }];
  checkRepairTargets(both, { correcoes, explicacoes });
  const limit = { capitulo: false, unidades: ["Título novo"] };
  const revised = { unidade: "Título novo" };
  checkRepairTargets(null, { correcoes: [revised] }, limit);
  for (const excess of [{ correcoes }, { explicacoes }, { correcoes: [revised, "nota"] },
    { correcoes: [revised, revised] }]) {
    assert.throws(() => checkRepairTargets(null, excess, limit), { code: "invalid_turn" });
  }
  assert.throws(() => checkRepairTargets(null, { correcoes: [revised, "nota"] }), { code: "invalid_turn" });
  const request = { ...answer, decisao: "corrigir", alterar: {
    corrigirExplicacao: true, posicoes: [1, 2], retirar: ["Título novo"]
  } };
  await assert.rejects(verify(request), { code: "invalid_turn" });
  const removal = await verifyReread(view, request, ["a", "b"], undefined, "Exclua Título novo de todas as telas");
  assert.throws(() => checkRepairTargets(removal, { correcoes, explicacoes }), { code: "invalid_turn" });
  checkRepairTargets(removal, { correcoes: [correcoes[0], { unidade: "Decisão" }], explicacoes });
  checkRepairTargets(await change([], true), { explicacoes });
  for (const incomplete of [{ correcoes }, { explicacoes }, { correcoes: correcoes.slice(1), explicacoes },
    { correcoes: [correcoes[0], correcoes[0]], explicacoes }]) {
    assert.throws(() => checkRepairTargets(both, incomplete), { code: "invalid_turn" });
  }
  assert.throws(() => checkRepairTargets({ capitulo: false, unidades: ["Base"] }, { correcoes }), { code: "invalid_turn" });
  await assert.rejects(verify(answer, ["a", "b", "c"]), { code: "course_revision_conflict" });
  for (const capitulo of ["Exposição", "a", "do", "1.0.0", "aralearn.resource.paragraph"]) {
    await assert.rejects(verify({ ...answer, capitulo }), { code: "invalid_turn" });
  }
  await assert.rejects(verify({ ...answer, unidades: answer.unidades.slice(0, 1) }), { code: "invalid_turn" });
  answer.unidades[1].pergunta = "Lá";
  await assert.rejects(verify(answer), { code: "invalid_turn" });
});

test("uma posição de citação repetida só conta uma vez no mesmo vínculo", async () => {
  const { replaceOccurrences } = await import("../../src/assist/courseAuthoringSteps.js");
  const material = { unidades: [{ fontes: [{}, {}] }] };
  const selection = { group: "unidades", position: 0, sources: [{}, {}],
    choices: [{ lugar: "conteudo", recurso: 1, trecho: "Ensino" }, { lugar: "feedback", recurso: 1, trecho: "Resposta" }] };
  const draft = replaceOccurrences(material, selection, [[1, 2], [2, 2]]);
  assert.deepEqual(draft.unidades[0].fontes.map(link => link.ocorrencias.length), [2, 1]);
  assert.throws(() => replaceOccurrences(material, selection, [[1], [3, 3]]), { code: "invalid_turn" });
});

test("ao planejar uma lição avulsa, distingue a base prevista da que será ensinada", () => {
  const draft = { modulos: [{ licoes: [
    { titulo: "Folhas", microssequencias: [{ titulo: "Linha e coluna" }] },
    { titulo: "Horários", microssequencias: [{ titulo: "Ler uma hora" }] },
    { titulo: "Trajeto", objetivo: "Consultar a tabela" }
  ] }] };
  const context = { biblioteca: [], evidencias: [] };
  const request = reach => planRequest({ scope: "producao", outline: draft, reach }, context, nextLesson(draft));
  const named = request({ tipo: "licoes", titulos: ["Horários", "Trajeto"] });
  assert.deepEqual(named.licao.anteriores.map(f => f.producaoPrevista), [false, true]);
  assert.match(named.tarefa, /ainda não/u);
  const numbered = request({ tipo: "licoes", numeros: [1, 3] });
  assert.deepEqual(numbered.licao.anteriores.map(f => f.producaoPrevista), [true, false]);
  for (const reach of [{ tipo: "curso" }, { tipo: "licoes", numeros: [1] }]) {
    assert.equal(request(reach).licao.anteriores[0].producaoPrevista, undefined);
  }
});

test("o cadastro alcança a folha de rosto sem mesclar páginas ou deslocar as citações", () => {
  const pages = ["Título", "", "Autor e edição", "A".repeat(2000)].map((texto, i) => ({ pagina: i + 1, texto }));
  const input = describeDocument({ type: "PDF", passages: pages }, 1);
  assert.deepEqual(input.abertura.map(p => p.pagina), [1, 3, 4]);
  assert.equal(input.abertura[1].texto, "Autor e edição");
  assert.equal(input.abertura[2].parcial, true);
  assert.equal(input.passagens[2].trecho.length, 2000);
  assert.equal(input.passagens[2].pagina, 4);
  assert.equal(input.extensao.totalDeLocais, 4);
});

test("Localizar a afirmação técnica não exige inventar uma ocorrência para o programa", async () => {
  const { replaceOccurrences } = await import("../../src/assist/courseAuthoringSteps.js");
  const scope = { relacao: "informed_by", papeis: ["escopo_curricular"], ancoras: ["p. 11"] };
  const sources = [{ relacao: "supported_by", papeis: ["tecnica_conceitual"] }, scope];
  const material = { explicacoes: [{ fontes: sources }] };
  const choice = { lugar: "conteudo", recurso: 1, trecho: "A agulha aponta para o norte." };
  const selection = { group: "explicacoes", position: 0, sources, choices: [choice] };
  const fix = links => replaceOccurrences(material, selection, links);
  const result = fix([[1], []]);
  assert.deepEqual(result.explicacoes[0].fontes, [{ ...sources[0], ocorrencias: [choice] }, scope]);
  assert.throws(() => fix([[], [1]]), { code: "invalid_turn" });
  for (const change of [{ ocorrencias: [choice] }, { relacao: "supported_by" },
    { papeis: [...scope.papeis, "tecnica_conceitual"] }]) {
    sources[1] = { ...scope, ...change };
    assert.throws(() => fix([[1], []]), { code: "invalid_turn" });
  }
});

test("o aceite identifica a unidade autorizada e protege o enunciado quando só o comentário muda", async () => {
  const { parseCourseProposal } = await import("../../src/assist/courseAuthoring.js");
  const { repairScreens } = await import("../../src/assist/courseAuthoringInspection.js");
  const request = "Explique o erro no primeiro exercício.";
  const row = { courseId: "c", title: "Curso", objective: "Estudar", documents: [], job: { revision: 8, request } };
  const map = [{ id: "m", number: 1, lesson: "l", lessonNumber: 1, title: "Ideias" }];
  const saved = [{ foco: 1, unidades: [{ posicao: 1, titulo: "Leitura", papel: "theory" },
    { posicao: 2, titulo: "O relógio", papel: "practice" }] }];
  const propose = (edicao, modoRevisao) => parseCourseProposal({ escopo: "revisao", modoRevisao, texto: request, comparacao: "Só o comentário.",
    ate: "Até a revisão", pedidoExpresso: request, alcance: { tipo: "focos", numeros: [1] }, edicao }, row, null, map, saved);
  const edicao = { capitulo: false, posicoes: [2], somenteRetornos: true };
  assert.throws(() => parseCourseProposal({ escopo: "producao", texto: request, ate: "Terminar",
    pedidoExpresso: request, alcance: { tipo: "focos", numeros: [1] } }, row, null, map, saved), /já têm unidades/u);
  for (const bad of [undefined, { ...edicao, posicoes: [1] }, { ...edicao, capitulo: true }, { ...edicao, posicoes: [2, 2] }]) {
    assert.throws(() => propose(bad), { code: "invalid_turn" });
  }
  assert.throws(() => propose(edicao, "desdobrar"), { code: "invalid_turn" });
  assert.throws(() => propose(edicao, "diagnostico"), { code: "invalid_turn" });
  assert.equal(propose(undefined, "desdobrar").reviewMode, "desdobrar");
  const { delimitProposal } = await import("../../src/assist/courseAuthoring.js");
  const original = { acao: "propor", escopo: "revisao", texto: request, comparacao: "Só o comentário.",
    ate: "Até a revisão", pedidoExpresso: request, alcance: { tipo: "focos", numeros: [1] } };
  const restricted = await delimitProposal(original, row, null, map, async ctx => {
    assert.equal(ctx.proximoPasso.operacao, "delimitar_emenda");
    assert.deepEqual(ctx.foco, saved[0]);
    return { edicao, texto: "Outro", alcance: { tipo: "curso" } };
  }, saved);
  assert.equal(restricted.bound.length, 1);
  assert.equal(restricted.edition.somenteRetornos, true);
  assert.equal(restricted.description.includes("Outro"), false);
  const p = propose(edicao);
  assert.match(p.summary, /comentários.*O relógio/u);
  const savedUnit = { title: "O relógio", role: "practice", content: [], response: { package: "aralearn.response.choice",
    data: { question: "Onde?", options: [{ text: "Aqui", feedback: "Por perto." }] } } };
  const titles = propose({ capitulo: false, posicoes: [2], somenteRetornos: false, somenteTitulos: true });
  assert.match(titles.summary, /títulos/u);
  const names = await repairScreens({ studyUnits: [{ studyUnit: savedUnit }] }, titles.edition);
  assert.throws(() => names.apply([{ campo: 2, valor: "Outra pergunta" }]), { code: "invalid_turn" });
  const renamed = names.apply([{ campo: 1, valor: "O dia" }]).argumentos.correcoes[0];
  assert.deepEqual(renamed.conteudo.response, savedUnit.response);
  const editor = await repairScreens({ studyUnits: [{ studyUnit: savedUnit }] }, p.edition);
  const fields = editor.telas[0].campos;
  const find = name => fields.find(field => field.local === name).campo;
  assert.throws(() => editor.apply([{ campo: find("question"), valor: "Outro?" }]), { code: "invalid_turn" });
  const result = editor.apply([{ campo: find("options[1].feedback"), valor: "Na mesma sala." }]);
  assert.equal(result.argumentos.correcoes[0].conteudo.response.data.question, "Onde?");
});

test("a criação distribui uma operação em passos sem entregar o texto do capítulo nem perder os dados", async () => {
  const { prepareTeaching } = await import("../../src/assist/courseAuthoringRevision.js");
  const resource = { package: "aralearn.resource.table", version: "1.0.0", data: { columns: ["Cor"], rows: [["Azul"]] } };
  const formas = ["plain_definition", "representation_link"];
  const slot = { position: 2, teach: [{ posicao: 6 }] };
  const context = () => ({ avanco: { posicao: 6 }, baseComum: { premissas: ["Uma premissa."] },
    planoDoFoco: { cobertura: [{ posicao: 4 }] },
    loteEmEdicao: { indiceDoCapitulo: { trechos: ["Texto completo"] }, representacoes: [resource] },
    biblioteca: [{ numero: 1, locais: ["p. 5"], trechos: [{ local: "p. 5", trecho: "Regra e seu limite." }] }],
    contratos: [{ aplicacaoPedagogica: { properties: { explicacoes: { items: {
      anyOf: [{ properties: { formas: { items: { enum: formas } } } }] } } } } }] });
  const input = context();
  const draft = prepareTeaching(input, slot);
  assert.equal(JSON.stringify(input).includes("Texto completo"), false);
  assert.deepEqual(input.loteEmEdicao.representacoes, [resource]);
  const choice = { cobertura: [4], passos: [
    { titulo: "A legenda", formas: [formas[0]], blocos: [{ texto: "O significado.", passagens: [1] }] },
    { titulo: "Compare a cor", formas: [formas[1]], blocos: [{ recurso: 1 }, { texto: "A aplicação.", passagens: [1] }] }
  ] };
  const { unidades } = draft(choice);
  assert.deepEqual(unidades.map(item => item.posicao), [2, 3]);
  assert.deepEqual(unidades.map(item => item.aplicacaoPedagogica.ideiasIntroduzidas), [[6], []]);
  assert.deepEqual(unidades[1].conteudo.content[0], resource);
  assert.equal(unidades[1].fontes[0].ocorrencias[0].recurso, 2);
  assert.equal(unidades[0].unidade, undefined);
  assert.throws(() => draft({ ...choice, cobertura: [8] }), { code: "invalid_turn" });
  assert.throws(() => draft({ ...choice, passos: [choice.passos[0]] }), { code: "invalid_turn" });
  assert.equal(prepareTeaching({ ...context(), aplicacaoAnterior: {} }, slot), undefined);

  const many = { ...slot, teach: [{ posicao: 4 }, { posicao: 6 }] };
  const interrupted = { ...context(), resultados: [{ operacao: "recusa", resultado: { codigo: "provider_output_incomplete" } }] };
  const resume = prepareTeaching(interrupted, many);
  assert.match(interrupted.tarefa, /somente a ideia de avanco/u);
  assert.deepEqual(resume(choice).unidades.map(u => u.aplicacaoPedagogica.ideiasIntroduzidas), [[6], []]);
  assert.throws(() => resume({ ...choice, passos: choice.passos.map(s => ({ ...s, ideia: 4 })) }), { code: "invalid_turn" });
  assert.equal(many.teach.length, 2);
  const full = prepareTeaching(context(), many);
  const both = full({ ...choice, passos: choice.passos.map((s, i) => ({ ...s, ideia: i ? 4 : 6 })) });
  assert.deepEqual(both.unidades.map(u => u.aplicacaoPedagogica.ideiasIntroduzidas), [[6], [4]]);
});

test("a continuação inclui no cartão a inspeção em pausa e não salta para o foco novo", async () => {
  const { parseCourseProposal, acceptCourseProposal } = await import("../../src/assist/courseAuthoring.js");
  const map = [1, 2].map(number => ({ id: "u" + number, number, lesson: "l", lessonNumber: 1, title: "Texto " + number }));
  const request = "Prossiga com esta lição.";
  const row = { courseId: "c", title: "Curso", objective: "Estudar", documents: [], history: [], draft: "", staged: [],
    question: { revision: 8, request }, job: { id: "j", revision: 8, scope: "producao", bound: map,
      inspectionTarget: map[0].title, documentIds: [] } };
  const propose = numeros => parseCourseProposal({ escopo: "producao", texto: request, comparacao: "Complete o restante.",
    ate: "Até o fim da lição", pedidoExpresso: request, alcance: { tipo: "focos", numeros } }, row, undefined, map,
  [{ foco: 1, unidades: [{}] }]);
  assert(!propose([2]).resumeInspection);
  row.job.revision--;
  assert(!propose([1, 2]).resumeInspection);
  row.job.revision++;
  const { delimitProposal } = await import("../../src/assist/courseAuthoring.js");
  const skipped = () => ({ acao: "propor", escopo: "producao", texto: "A revisão acabou.", ate: "Até o fim.",
    pedidoExpresso: row.question.request, comparacao: "A revisão acabou.", alcance: { tipo: "focos", numeros: [2] } });
  const run = answer => delimitProposal(skipped(), row, undefined, map, ctx => {
    assert.equal(ctx.revisaoInacabada, map[0].title);
    assert(!JSON.stringify(ctx).includes("acabou"));
    return answer;
  }, [{ foco: 1, unidades: [{}] }]);
  await assert.rejects(run({ retomar: false, restricao: "apenas o último" }));
  row.question.request = "Produza só o segundo.";
  assert.deepEqual((await run({ retomar: false, restricao: "só o segundo" })).targets, [map[1].title]);
  row.question.request = request;
  const review = { ...skipped(), escopo: "revisao", alcance: { tipo: "focos", numeros: [1] }, modoRevisao: "retomar" };
  const pending = parseCourseProposal(review, row, undefined, map, [{ foco: 1, unidades: [{}] }]);
  assert.equal(pending.resumeInspection, "Texto 1");
  assert.equal(pending.edition, undefined);
  review.edicao = { capitulo: false, posicoes: [], somenteTitulos: false, somenteRetornos: false };
  const empty = parseCourseProposal(review, row, undefined, map, [{ foco: 1, unidades: [{}] }]);
  assert.equal(empty.resumeInspection, "Texto 1");
  assert.equal(empty.edition, undefined);
  row.proposal = await run({ retomar: true });
  assert(!row.proposal.description.includes("acabou"));
  assert.match(row.proposal.summary, /revisão.*Texto 1/u);
  delete row.question;
  await acceptCourseProposal(row, row.proposal.id, { getCourse: async () => ({ courseId: "c", revision: 8 }) });
  assert.equal(row.job.inspectionTarget, "Texto 1");
  assert.equal(row.job.inspected, false);
  assert.equal(nextProductionStep(row.job, {}), undefined);
});

test("retomar um rascunho não descarta o reparo da atividade ainda não executado", async () => {
  const { parseCourseProposal, acceptCourseProposal } = await import("../../src/assist/courseAuthoring.js");
  const map = [{ id: "a", number: 1, lesson: "l", lessonNumber: 1, title: "Seleção" }];
  const request = "Pode prosseguir?";
  const extension = { posicao: 1, elemento: "pratica", requisito: 2, motivo: "A comparação sumiu." };
  const unidades = [{ posicao: 1, conteudo: { role: "practice" }, aplicacaoPedagogica: { praticas: [{ requisito: 2 }] } }];
  const row = { courseId: "c", title: "Curso", objective: "Estudar", documents: [], history: [], draft: "", staged: [],
    question: { revision: 8, request }, job: { id: "j", revision: 8, scope: "producao", bound: map, extension,
      documentIds: [], design: { focus: "Seleção" }, material: { microssequencia: "Seleção", unidades } } };
  row.proposal = parseCourseProposal({ escopo: "producao", texto: request, comparacao: "Concluir o rascunho.",
    ate: "Até o fim do foco", pedidoExpresso: request, alcance: { tipo: "focos", numeros: [1] } }, row, undefined, map);
  delete row.question;
  await acceptCourseProposal(row, row.proposal.id, { getCourse: async () => ({ courseId: "c", revision: 8 }) });
  assert.deepEqual(row.job.extension, extension);
  assert.notEqual(row.job.extension, extension);
});
