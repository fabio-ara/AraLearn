import assert from "node:assert/strict";
import { test } from "node:test";
import { projectAttempt } from "../../src/assist/courseAuthoringAttempt.js";
import { practiceConflict, distinguishPractices, confirmDifference, checkResolution } from "../../src/assist/courseAuthoringComparison.js";

const instance = (id, name, data) => ({ id, package: "aralearn." + name, version: "1.0.0", data });
const plan = { requisitos: [{ posicao: 1, enunciado: "Determinar o trajeto" }] };
function stage(position, answers = ["Norte", "Leste"]) {
  const locations = ["Norte", "Leste", "Oeste"];
  const rows = answers.map((a, i) => ["Posto " + (i + 1), i ? "Regular" : "Desvio", a]);
  return { posicao: position, aplicacaoPedagogica: { praticas: [{ requisito: 1, oportunidade: "Ler a rota" }] },
    conteudo: { title: "Rota " + position, role: "practice", content: [
      instance("ref-" + position, "resource.table", { columns: ["Lugar", "Sinal", "Rota"], rows })
    ], response: instance("escolha", "response.gap", { prompt: "Qual o trajeto em cada posto?",
      blanks: answers.map((answer, i) => ({ id: "local-" + i, label: "Decisão " + (i + 1),
        targetInstanceId: "ref-" + position, targetPath: "rows[" + i + "][2]", responseMode: "choice",
        answer, distractors: locations.filter(v => v !== answer), feedback: "Veja o sinal para o desvio." })) }),
    feedback: [instance("critério", "resource.paragraph", { text: "A placa decide o caminho " + position + "." })] } };
}
function decide(first, second, quotes) {
  const unidades = [first, second];
  const conflict = practiceConflict(unidades, plan);
  const choice = { acao: "distinguir", distincoes: quotes.map((trecho, i) =>
    ({ posicao: i + 1, trecho, oportunidade: "Decidir o trajeto " + (i + 1) })) };
  return distinguishPractices({ unidades }, plan, conflict, choice);
}

test("O conflito ignora identificadores, título, chave, opções abertas e comentários", () => {
  const first = stage(1);
  const second = stage(2, ["Oeste", "Leste"]);
  for (const pair of [["ref-1", "ref-2"], ["Rota 1", "Rota 2"], ["Norte", "Oeste"], ["caminho 1", "caminho 2"]]) {
    assert.throws(() => decide(first, second, pair), /trecho literal exclusivo/);
  }
  assert.equal(first.aplicacaoPedagogica.praticas[0].oportunidade, "Ler a rota");
});

test("Enunciado visível da lacuna e célula perceptível servem para localizar uma distinção", () => {
  const first = stage(1), second = stage(2);
  first.conteudo.response.data.prompt = "Escolha a saída quando o posto estiver fechado.";
  second.conteudo.response.data.prompt = "Indique o trajeto de volta com o posto aberto.";
  second.conteudo.content[0].data.rows[0][1] = "Interdição";
  const next = decide(first, second, ["Escolha a saída", "trajeto de volta"]);
  assert.equal(practiceConflict(next.unidades, plan), undefined);
  assert.doesNotThrow(() => decide(first, second, ["Desvio", "Interdição"]));
  assert.throws(() => decide(first, second, ["Regular", "Interdição"]));
});

test("A contestação de uma solução deve indicar um dado anterior à tentativa", () => {
  const item = stage(1);
  const context = { loteEmEdicao: { unidades: [item] }, resolucoes: { atividades: [
    { posicao: 1, solucaoIndependente: { coincide: false } }
  ] } };
  const maintain = trecho => checkResolution(context, { acao: "gravar", contestacoes: [
    { posicao: 1, trecho, motivo: "Expliquei a leitura na ordem do percurso." }
  ] });
  assert.equal(projectAttempt(item.conteudo).antes.content[0].data.rows[0][2].includes("Norte"), false);
  for (const v of ["ref-1", "Norte", "Oeste", "resposta", "rows"]) assert.throws(() => maintain(v));
  assert.doesNotThrow(() => maintain("trajeto em cada posto"));
});

test("Somente a troca de nomes não autoriza contar a mesma ação duas vezes", async () => {
  const unidades = [stage(1), stage(2)];
  unidades[1].conteudo.content[0].data.rows[0][0] = "Posto novo";
  const context = { conflitoDePratica: practiceConflict(unidades, plan), planoDoFoco: plan };
  const read = async request => {
    assert.doesNotMatch(JSON.stringify(request.casos), /Norte|ref-1|Oeste|caminho 1|Rota 2/u);
    assert.match(JSON.stringify(request.casos), /Posto novo/u);
    return { distintas: false, diferenca: "Os sinais são iguais." };
  };
  await assert.rejects(confirmDifference(context, { unidades }, read), /decisões diferentes/);
  unidades[1].conteudo.response.data.prompt = "Qual caminho de volta evita os postos fechados?";
  assert.equal(await confirmDifference(context, { unidades }, async () =>
    ({ distintas: true, diferenca: "O retorno exige evitar os postos fechados." })), "O retorno exige evitar os postos fechados.");
});

test("a retirada de uma repetição exige decisão explícita sobre a segunda prática livre da dupla", async () => {
  const unidades = [stage(1), stage(2)];
  const context = { conflitoDePratica: practiceConflict(unidades, plan), planoDoFoco: plan };
  const answer = { distintas: false, retirar: 2, diferenca: "Repetição sem outra operação." };
  const run = () => confirmDifference(context, { unidades }, async () => answer);
  assert.deepEqual(await run(), { retirar: 2, diferenca: answer.diferenca });
  answer.retirar = [2];
  assert.deepEqual(await run(), { retirar: 2, diferenca: answer.diferenca });
  answer.retirar = [1, 2];
  await assert.rejects(run(), /decisões diferentes/);
  answer.retirar = 2;
  unidades.push(stage(3));
  assert.deepEqual(await run(), { retirar: 2, diferenca: answer.diferenca });
  answer.retirar = 3;
  await assert.rejects(run(), /decisões diferentes/);
  answer.retirar = 2;
  unidades.pop();
  unidades[1].unidade = "Já gravada";
  await assert.rejects(run(), /decisões diferentes/);
  delete unidades[1].unidade;
  unidades[1].aplicacaoPedagogica.praticas.push({ requisito: 2 });
  await assert.rejects(run(), /decisões diferentes/);
  unidades[1].aplicacaoPedagogica.praticas.pop();
  context.conflitoDePratica.tarefas[1].exclusivos = [2];
  await assert.rejects(run(), /decisões diferentes/);
});

test("a correção da fonte não pode deslocar a última prática de um requisito", async () => {
  const { checkDraftProgression } = await import("../../src/assist/courseAuthoringSteps.js");
  const before = { unidades: [stage(1)] };
  const after = structuredClone(before);
  after.unidades[0].aplicacaoPedagogica.praticas[0].requisito = 2;
  assert.throws(() => checkDraftProgression(before, after, plan), /única prática do requisito 1/u);
  after.unidades.push(stage(2));
  checkDraftProgression(before, after, plan);
});

test("Reaplicar uma emenda não autoriza substituir a prática de uma unidade irmã", async () => {
  const { checkReapplication } = await import("../../src/assist/courseAuthoringInspection.js");
  const required = [{ unidade: "Rota", tarefas: ["Comparar trajetos"] }, { unidade: "Escala", tarefas: ["Ler a escala"] }];
  const changes = [{ unidade: "Rota", conteudo: { title: "Rota corrigida" } }];
  const current = { unidade: "Rota corrigida", praticas: [{ requisito: 1, oportunidade: "Volta" }] };
  const verify = proposed => checkReapplication(required, changes, [{ posicao: 1, enunciado: "Comparar trajetos" }], proposed, []);
  assert.doesNotThrow(() => verify([current]));
  assert.throws(() => verify([current, { unidade: "Escala", modo: "expository", praticas: [] }]), { code: "invalid_turn" });
});

test("O resolvedor pode rever a opção sem ver o gabarito e sem confiar no índice anterior", async () => {
  const { checkMarking } = await import("../../src/assist/courseAuthoringSolution.js");
  const unit = stage(1).conteudo;
  unit.content = [instance("roteiro", "resource.paragraph", { text: "O atalho está fechado." })];
  unit.response = instance("prova", "response.choice", {
    selectionMode: "single", selectionCriterion: "correct", question: "Qual percurso está disponível?",
    options: ["Ponte", "Atalho", "Balsa"].map((text, i) => ({ text, id: "interno" + i, kind: "text", feedback: "Comentário privado." })),
    answerIds: ["interno0"]
  });
  const wrong = { fundamento: "Pode atravessar a ponte.", respostas: ["Atalho"], coincide: false };
  const review = async ctx => {
    assert.doesNotMatch(JSON.stringify(ctx), /interno|Comentário privado|answerIds|feedback/u);
    assert.equal(ctx.marcacao, "Atalho");
    return { corresponde: false, trecho: "Atalho", correta: "Ponte", motivo: "A marcação contradiz a decisão." };
  };
  const answer = await checkMarking(unit, wrong, review);
  assert.equal(answer.coincide, true);
  assert.deepEqual(answer.respostas, ["Ponte"]);
  assert.equal(answer.revisao.marcacao, "Atalho");
  assert.equal(await checkMarking(unit, answer, assert.fail), answer);
  unit.response.data.options.reverse();
  unit.response.data.answerIds = ["interno2"];
  assert.equal((await checkMarking(unit, wrong, review)).coincide, false);
  await assert.rejects(checkMarking(unit, wrong, async ctx => ({ ...await review(ctx), trecho: "Balsa" })), /literalmente/u);
  assert.equal((await checkMarking(unit, wrong, async ctx => ({ ...await review(ctx), correta: "1" }))).estado, "ambiguo");
  unit.response.data.selectionMode = "multiple";
  const multiple = { ...wrong, fundamento: "Ponte e balsa.", respostas: ["Ponte", "Balsa"] };
  const verify = trecho => checkMarking(unit, multiple, async () => ({
    corresponde: true, trecho, motivo: "Ambas as rotas foram selecionadas." }));
  assert.equal((await verify("Ponte, Balsa")).coincide, false);
  await assert.rejects(verify("Ponte, Atalho"), /literalmente/u);
  await assert.rejects(verify("Ponte, Bal"), /literalmente/u);
});

test("Uma emenda mantém concorrentes para cada decisão obrigatória sem fixar o tamanho de um conjunto", async () => {
  const { checkRequiredChoices } = await import("../../src/assist/courseAuthoringSolution.js");
  const unit = stage(1).conteudo;
  const instrucao = "Indique uma saída por posto.";
  const casos = ["Posto Norte", "Posto Sul"];
  unit.content = [instance("roteiro", "resource.paragraph", { text: "Observe a sinalização." })];
  unit.response = instance("prova", "response.choice", {
    selectionMode: "multiple", selectionCriterion: "correct", question: instrucao,
    options: ["Posto Sul, ponte", "Posto Norte, atalho", "Posto Sul, balsa", "Posto Norte, ponte"]
      .map((text, i) => ({ text, id: "idx" + i, kind: "text", feedback: "Privado" })),
    answerIds: ["idx0", "idx1"]
  });
  const check = async ctx => {
    assert.doesNotMatch(JSON.stringify(ctx), /idx|Privado|answerIds/);
    return { comando: "pergunta", tipo: "por_caso", rotulos: ctx.alternativas.map(t => casos.find(v => t.includes(v))) };
  };
  assert.equal(await checkRequiredChoices(unit, check), undefined);
  unit.response.data.options.pop();
  assert.deepEqual(await checkRequiredChoices(unit, check), { dispensaveis: ["Posto Norte"] });
  unit.response.data.options.reverse();
  assert.deepEqual(await checkRequiredChoices(unit, check), { dispensaveis: ["Posto Norte"] });
  await assert.rejects(checkRequiredChoices(unit, async () => ({ comando: "pergunta", tipo: "por_caso", rotulos: casos })), /Vincule/u);
  unit.response.data.question = "Marque todos os trajetos transitáveis.";
  assert.equal(await checkRequiredChoices(unit, async () => ({ tipo: "conjunto", comando: "pergunta" })), undefined);
  unit.response.data.selectionMode = "single";
  assert.equal(await checkRequiredChoices(unit, assert.fail), undefined);
});

test("A ressalva deve valer junto com a regra mantida, inclusive no exemplo anterior", async () => {
  const { checkTheoryAddition } = await import("../../src/assist/courseAuthoringInspection.js");
  const theory = text => ({ role: "theory", content: [instance("exp", "resource.paragraph", { text })] });
  const rule = "O posto sempre abre aos domingos.";
  const source = "Só abre aos domingos sem chuva.";
  const bad = theory(rule + " Se chover, fica fechado.");
  await assert.rejects(checkTheoryAddition(theory(rule), bad, async ctx => {
    assert.equal(ctx.frases[0].texto, rule);
    assert.equal(ctx.complemento, "Se chover, fica fechado.");
    return { conflito: { numero: 1, trecho: "Se chover, fica fechado.", situacao: "No domingo chuvoso abriria e não abriria." } };
  }), /domingo chuvoso/u);
  await assert.rejects(checkTheoryAddition(theory(rule), bad, async () =>
    ({ conflito: { numero: 1, trecho: source, situacao: "Outra frase." } })), /não identificou/u);
  await checkTheoryAddition(theory(rule), theory(source), assert.fail);
  await checkTheoryAddition(theory(source), theory(source + " Esse é o posto central."), async () => ({ conflito: null }));
  await checkTheoryAddition(theory(source), theory(source), assert.fail);
});

test("A delimitação mantém o escopo sob aceite e rejeita ampliação ou trecho inventado", async () => {
  const { delimitProposal } = await import("../../src/assist/courseAuthoring.js");
  const pedidoExpresso = "Produza a lição completa de Vetores.";
  const request = "Mantenha no plano as cinco lições. " + pedidoExpresso + " Deixe as outras lições planejadas.";
  const row = { documents: [], job: { request, analysis: { extracts: [{ resumo: "Síntese extensa." }] } } };
  const choice = { acao: "propor", texto: "Proposta de estudo.", escopo: "producao", titulo: "Geometria",
    objetivo: "Estudar geometria.", alcance: { tipo: "curso" }, ate: "Vetores", totalLicoes: 5, pedidoExpresso };
  const verify = (draft, send) => delimitProposal(draft, row, undefined, [], send);
  const corrected = { ...choice, alcance: { tipo: "licoes", titulos: ["Vetores"] } };
  const result = await verify(choice, async ctx => {
    assert.equal(ctx.pedido, request);
    assert.equal(ctx.rascunho, choice);
    assert.ok(!JSON.stringify(ctx).includes("Síntese extensa"));
    return corrected;
  });
  assert.deepEqual(result.reach, corrected.alcance);
  assert.equal(result.totalLessons, 5);
  assert.equal(row.proposal, undefined);
  await verify(corrected, assert.fail);
  await assert.rejects(verify(choice, async () => choice), { code: "invalid_turn" });
  await assert.rejects(verify(choice, async () => ({ ...corrected, pedidoExpresso: "Faça tudo." })), { code: "invalid_turn" });
  delete row.job.analysis;
  await assert.rejects(verify(choice, assert.fail), { code: "invalid_turn" });
});

test("Repare a leitura da lição afetada sem trocar a ordem, perder janelas ou admitir páginas inválidas", async () => {
  const { resolveOutline } = await import("../../src/assist/courseAuthoringPlanning.js");
  const job = { totalLessons: 2, analysis: { extracts: [{}, {}] } };
  const result = { publico: "Geral", preRequisitos: ["Ler"], modulos: [{ titulo: "A", objetivo: "Resolver",
    licoes: [{ titulo: "Base", objetivo: "Ler", janelas: [1] }, { titulo: "Aplicação", objetivo: "Decidir", janelas: [1, 3] }] }] };
  const input = { evidencias: [{ janela: 1 }, { janela: 2 }] };
  const recovered = await resolveOutline(result, job, input, async ctx => {
    assert.equal(ctx.licao.titulo, "Aplicação");
    return { janelas: [2, 1] };
  });
  assert.deepEqual(recovered.modulos[0].licoes.map(item => item.janelas), [[1], [2, 1]]);
  assert.deepEqual(result.modulos[0].licoes[1].janelas, [1, 3]);
  await resolveOutline(recovered, job, input, assert.fail);
  await assert.rejects(resolveOutline(result, job, input, async () => ({ janelas: [3] })), /janelas/u);
  await assert.rejects(resolveOutline(result, job, { evidencias: [] }, assert.fail), /janelas/u);
});

test("Uma ocorrência de referência estrutural mostra as mesmas opções do controle aberto", async () => {
  const { stateTransitionTablePackage: states } = await import("../../src/resources/packages/state-transition-table/index.js");
  const { projectAttempt } = await import("../../src/assist/courseAuthoringAttempt.js");
  const unit = stage(1).conteudo;
  unit.content = [instance("automato", "resource.state_transition_table", structuredClone(states.authoringContract.example))];
  unit.response.data.blanks = [{ ...unit.response.data.blanks[0], targetInstanceId: "automato",
    targetPath: "transitions[0].to:0", answer: "q1", distractors: ["q2", "q0"] }];
  const { antes } = projectAttempt(unit);
  assert.deepEqual(antes.response.lacunas[0].opcoes.slice().sort(), ["q₀", "q₁", "q₂"]);
});

test("Uma opção coletiva não mascara a eliminação de uma decisão nas demais", async () => {
  const { optionalDecisions } = await import("../../src/assist/courseAuthoringSolution.js");
  const labels = ["Norte", "Sul", "Leste"];
  const rows = [["ponte", "túnel", "desvio"], ["ponte", "ponte", "desvio"],
    ["ponte", "túnel", "ponte"], ["desvio", "desvio", "desvio"]];
  const spell = row => row.map((word, n) => labels[n] + " por " + word).join(", ");
  const options = rows.slice(0, -1).map(spell).concat("Todos por desvio");
  assert.deepEqual(optionalDecisions(options, 0, labels, rows), ["Norte"]);
  const letters = ["túnel", "túnel", "desvio"];
  assert.equal(optionalDecisions([...options, spell(letters)], 0, labels, [...rows, letters]), undefined);
  options[3] = "Nenhuma das anteriores";
  assert.equal(optionalDecisions(options, 0, labels, rows), undefined);
});

test("Apenas o recurso elegível e exigido na leitura do pedido passa a integrar as duas rotas", async () => {
  const { refineRepresentations } = await import("../../src/assist/courseAuthoringPath.js");
  const paragraph = "aralearn.resource.paragraph@1.0.0", chart = "aralearn.resource.chart@1.0.0";
  const pedido = "Quero aprender a ler o gráfico de custos.";
  const context = { pedido, proximoPasso: { foco: { titulo: "Custos" } },
    componentes: [{ referencia: paragraph }, { referencia: chart }] };
  const plan = { itens: [{ enunciado: "Identificar o pico de custos.", descricao: "Comparar os meses.",
    representacoes: { explicacao: [], unidades: [paragraph] } }] };
  const check = async (resource, proof) => {
    const sample = structuredClone(plan);
    await refineRepresentations(sample, context, async ctx => ctx.trecho ? proof :
      { trecho: pedido, relacao: "Ler a série.", recurso: resource });
    return sample.itens[0].representacoes;
  };
  const original = plan.itens[0].representacoes;
  assert.deepEqual(await check(chart, { obrigatorio: false }), original);
  const confirmed = await check(chart, { obrigatorio: true, objeto: "gráfico" });
  assert.deepEqual(confirmed, { explicacao: [chart], unidades: [paragraph, chart] });
  await assert.rejects(check(chart, { obrigatorio: true, objeto: "tabela" }), /literalmente/u);
  await assert.rejects(check("aralearn.response.choice@1.0.0"), /instalada/u);
  await refineRepresentations(plan, context, async () => ({ trecho: "Invenção", recurso: chart }));
  assert.deepEqual(plan.itens[0].representacoes, original);
  const corrected = structuredClone(plan);
  const calls = [];
  await refineRepresentations(corrected, context, async input => {
    calls.push(input.proximoPasso.operacao);
    if (calls.length === 1) return { trecho: "Interpretar a série de despesas.", relacao: "Comparar meses.", recurso: { referencia: chart } };
    if (calls.length === 2) {
      assert.equal(input.pedido, pedido);
      assert.equal(input.foco, undefined);
      return { trecho: "ler o gráfico de custos", recurso: chart };
    }
    assert.equal(input.trecho, "ler o gráfico de custos");
    return { obrigatorio: true, objeto: "gráfico" };
  });
  assert.deepEqual(calls, ["conferir_representacao", "localizar_representacao", "confirmar_representacao"]);
  assert.deepEqual(corrected.itens[0].representacoes, confirmed);
  plan.itens[0].representacoes = confirmed;
  await refineRepresentations(plan, context, assert.fail);
});

test("a próxima teoria atende a premissa ausente mesmo quando o vínculo a lista por último", async () => {
  const { checkDraftProgression } = await import("../../src/assist/courseAuthoringSteps.js");
  const { unitContext } = await import("../../src/assist/courseAuthoringPath.js");
  const ideas = [1, 3, 2].map(posicao => ({ posicao, enunciado: "Ideia " + posicao }));
  const unit = (posicao, id, uses) => ({ posicao, aplicacaoPedagogica: {
    ideiasIntroduzidas: [id], ideiasUtilizadas: uses } });
  const first = unit(1, 1, []);
  const missing = unit(2, 3, [1, 2]);
  const draft = { unidades: [first, missing] };
  assert.throws(() => checkDraftProgression({ unidades: [first] }, draft, { ideias: ideas }),
    err => err.code === "invalid_turn" && err.prerequisite === 2);
  const context = { tarefa: "", resultados: [{ operacao: "recusa", resultado: { premissa: 2 } }] };
  const slot = { key: "unidades", teach: ideas.slice(1), position: 2 };
  await unitContext(context, {}, slot);
  assert.equal(context.avanco.posicao, 2);
  const ready = { unidades: [first, unit(2, 2, [1])] };
  checkDraftProgression(ready, { unidades: [...ready.unidades, unit(3, 3, [1, 2])] }, { ideias: ideas });
  context.resultados.push({ operacao: "compor" });
  await unitContext(context, {}, slot);
  assert.equal(context.avanco.posicao, 3);
});

test("uma alternativa que reúne casos exige confronto e não conta como concorrente ou prova de atalho", async () => {
  const { checkRequiredChoices } = await import("../../src/assist/courseAuthoringSolution.js");
  const entry = stage(1);
  const unit = entry.conteudo;
  const options = ["Leste: ponte", "Oeste: balsa", "Leste: estrada", "Oeste: trilha"]
    .map((text, i) => ({ id: "ref" + i, kind: "text", text, feedback: "Comentário privado" }));
  const instrucao = "Indique uma saída por posto.";
  unit.response = instance("r", "response.choice", {
    selectionMode: "multiple", selectionCriterion: "correct", question: instrucao, options, answerIds: ["ref0", "ref1"]
  });
  const classify = (tipo, rotulos) => checkRequiredChoices(unit, async ctx => {
    assert.doesNotMatch(JSON.stringify(ctx), /answerIds|Comentário privado|ref0/u);
    return { tipo, comando: "pergunta", ...(rotulos && { rotulos }) };
  });
  assert.equal(await classify("conjunto"), undefined);
  assert.equal(await classify("por_caso", ["Leste", "Leste", "Oeste", "Oeste"]), undefined);
  const joint = { id: "ref4", text: "Leste: rio. Oeste: estrada.", kind: "text", feedback: "Comentário privado" };
  options.push(joint);
  for (const ordem of [options, options.toReversed()]) {
    unit.response.data.options = ordem;
    const result = await classify("por_caso", ["Leste", "Oeste", "Leste", "Oeste", "Leste"]);
    assert.equal(result.dispensaveis, undefined);
    assert.equal(result.distribuicao.instrucao, instrucao);
    assert.deepEqual(result.distribuicao.alternativas, [joint.text]);
    const context = { loteEmEdicao: { unidades: [entry] }, resolucoes: { atividades: [
      { posicao: 1, solucaoIndependente: { coincide: true, ...result } }
    ] } };
    assert.throws(() => checkResolution(context, { acao: "gravar" }), /posição 1/);
    assert.doesNotThrow(() => checkResolution(context, { acao: "completar" }));
  }
  const grouped = await classify("por_caso", ["Leste e Oeste", "Oeste", "Leste", "Oeste", "Leste"]);
  assert.deepEqual(grouped.distribuicao.alternativas, [joint.text]);
  const expanded = await classify("por_caso", ["Leste", "Oeste", "Leste", "Oeste", "Leste", "Oeste"]);
  assert.deepEqual(expanded.distribuicao.alternativas, [joint.text]);
  await assert.rejects(classify("por_caso", ["Leste", "Oeste", "Leste", "Oeste", "Leste", "Leste"]), /Vincule/u);
  const integral = await classify("integral");
  assert.equal(integral.distribuicao.instrucao, instrucao);
  await assert.rejects(classify("por_caso", ["Leste", "Sul", "Oeste", "Oeste", "Leste"]), /Vincule/u);
  await assert.rejects(classify("adivinhar"), /Vincule/u);
});
