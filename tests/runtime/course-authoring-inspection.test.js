import assert from "node:assert/strict";
import test from "node:test";
import { readWithoutData, dependencyTeaching, inspectScreen, previewApplication, readInspection, reviewMaterial } from "../../src/assist/courseAuthoringInspection.js";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import { COURSE_TURN_PREFIX, inferCourseTurn } from "../../src/assist/courseAuthoringProvider.js";
import { fitCourseContext } from "../../src/assist/courseAuthoringSteps.js";

const envelope = { revision: 13, courseId: "c" };
const guard = () => {};
const guidance = { operations: [{ name: "registrar_inspecao", inputSchema: {} }], guides: [] };
const options = { envelope, guard, guidance, target: "Um objetivo" };
const first = { revisaoPedagogica: { etapa: "leitura" }, referencia: "identidade-local",
  tela: { titulo: "Pergunta", texto: "O que permite concluir?" } };

const paragraph = text => ({ id: "p", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });
const exercise = () => ({
  title: "A orientação", role: "practice", content: [paragraph("O sinal é azul. Azul indica o sul.")],
  response: { id: "r", package: "aralearn.response.choice", version: "1.0.0", data: {
    question: "Que direção seguir?", selectionMode: "single", selectionCriterion: "correct",
    options: [{ id: "a", text: "Sul", feedback: "Comentário A." }, { id: "b", text: "Norte", feedback: "Comentário B." }],
    answerIds: ["a"]
  } }, feedback: [paragraph("Retorno geral.")]
});

// Capture the actual serialized messages. No provider, account or network.
function wire(calls, answer) {
  return (context, system = COURSE_TURN_PREFIX + "Confira apenas a proposta.") => inferCourseTurn({
    config: { providerId: "opencode-go", model: "deepseek-v4.1-flash", apiKey: "teste-local-aralearn" },
    sessionId: "00000000-0000-4000-8000-000000000001", context: fitCourseContext(context), system,
    fetchImpl: assert.fail, requestGo: async ({ request }) => {
      calls.push(request.messages);
      return Response.json({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }] });
    }
  });
}

test("a leitura independe da chave e dos comentários e o confronto recebe a versão efetiva", async () => {
  const unit = exercise();
  const changed = structuredClone(unit);
  changed.response.data.answerIds = ["b"];
  changed.response.data.options[0].feedback = "Comentário alterado.";
  changed.feedback = [paragraph("Retorno alterado.")];
  const before = [], after = [];
  for (const content of [unit, changed]) {
    const basis = { targetKind: "study_unit", targetId: "u", studyUnits: [{ id: "u", content }] };
    const { screen, limitations } = projectLearnerView(basis);
    assert.deepEqual(limitations, []);
    const context = { ...first, tela: screen };
    const reading = await inspectScreen({ ...options, call: async () => ({ revision: 13, context }),
      send: wire(before, { leitura: { trecho: content.response.data.question, origem: "tela",
        apoio: "Azul indica o sul.", interpretacao: "Sul", premissa: "Azul indica o sul." } }) });
    const review = { revisaoPedagogica: { etapa: "confronto" }, referencia: "atual", alvo: { unidade: 1 },
      leitura: reading.args.leitura, auditoriaPedagogica: { basis } };
    const result = await inspectScreen({ ...options, call: async () => ({ revision: 13, context: review }),
      send: wire(after, content === changed ? { confronto: "O gabarito contradiz a cor.",
        parecer: { outcome: "needs_attention", findings: [{ dimension: "evidence", reason: "A chave indica norte." }] } }
        : { pendencia: "Controle." }) });
    if (content === changed) assert.equal(result.repair.motivos[0].reason, "A chave indica norte.");
  }
  assert.equal(before.length, 2);
  assert.deepEqual(before[0], before[1]);
  assert.doesNotMatch(JSON.stringify(before), /answerIds|feedback|Comentário alterado|Retorno geral/u);
  assert.equal(after.length, 2);
  for (const [i, expected] of [unit, changed].entries()) {
    const current = JSON.parse(after[i][1].content).leituraAtual;
    assert.equal(current.leitura.interpretacao, "Sul");
    assert.deepEqual(current.auditoriaPedagogica.basis.studyUnits[0].content, expected);
  }
});

test("a tentativa não vê as pistas da chave e a revisão recupera os indícios depois de salvar", async () => {
  const { choiceSignals } = await import("../../src/assist/courseAuthoringComparison.js");
  const { repairScreens } = await import("../../src/assist/courseAuthoringInspection.js");
  const units = ["Viveiro", "Estufa"].map(title => {
    const unit = { ...exercise(), title, content: [paragraph("Há oito mudas e chegam mais três.")] };
    Object.assign(unit.response.data, {
      question: "Quantas mudas havia, chegaram e ficaram ao todo?",
      options: ["8, mais 3, totalizando 11 mudas", "5, mais 3, total 8", "8, mais 2, total 10", "2, mais 9, total 11"]
        .map((text, i) => ({ id: "abcd"[i], text, feedback: "Compare com o estoque." }))
    });
    return unit;
  });
  const [unit, other] = units;
  const [hint] = choiceSignals(units);
  assert.equal(hint.indicioNumerico.trecho, unit.response.data.options[0].text);
  assert.deepEqual(hint.extensao.caracteres, unit.response.data.options.map(o => o.text.length));
  assert.equal(choiceSignals([unit])[0].extensao, undefined);
  const changed = structuredClone(other);
  changed.response.data.answerIds = ["b"];
  assert.deepEqual(choiceSignals([unit, changed]).map(s => s?.extensao), [undefined, undefined]);
  changed.response.data.answerIds = ["a"];
  changed.response.data.options[1].text = "x".repeat(hint.extensao.caracteres[0]);
  assert.equal(choiceSignals([unit, changed])[0].extensao, undefined);

  const basis = { targetKind: "study_unit", targetId: "u0",
    studyUnits: units.map((content, i) => ({ id: "u" + i, content })) };
  const { screen } = projectLearnerView(basis);
  const before = [], after = [];
  const reading = await inspectScreen({ ...options, call: async () => ({ revision: 13, context: { ...first, tela: screen } }),
    send: wire(before, { leitura: { trecho: unit.response.data.question, origem: "tela",
      apoio: unit.content[0].data.text, interpretacao: "8, 3 e 11", premissa: "Somar as entradas." } }) });
  assert.doesNotMatch(JSON.stringify(before), /indicios|indicioNumerico|extensao|answerIds|feedback/u);
  const review = { revisaoPedagogica: { etapa: "confronto" }, referencia: "atual", alvo: { unidade: 1 },
    leitura: reading.args.leitura, auditoriaPedagogica: { basis, units: [{ observation: { response: true } }] } };
  await inspectScreen({ ...options, call: async () => ({ revision: 13, context: review }),
    send: wire(after, { pendencia: "Controle." }) });
  assert.deepEqual(JSON.parse(after[0][1].content).indicios, hint);
  const { telas } = await repairScreens({ studyUnits: units.map(studyUnit => ({ studyUnit })) },
    { unidades: units.map(u => u.title) });
  assert.deepEqual(telas[0].extensao, hint.extensao);
  assert.deepEqual(telas[0].indicioNumerico, hint.indicioNumerico);
  const corrections = units.map(conteudo => ({ unidade: conteudo.title, conteudo }));
  const previousChoices = units.map(u => ({ unidade: u.title, aplicacao: { praticas: [{ requisito: 1 }] } }));
  const state = { correction: "Soma", previousChoices, request: "Confira o total." };
  const index = { ideias: [], requisitos: ["Somar as mudas"], ordem: [] };
  await assert.rejects(previewApplication(state, index, corrections, async ctx => {
    assert.deepEqual(ctx.indicios, units.map(u => ({ unidade: u.title, ...hint })));
    return { pendencia: "Resolvida sem os dados." };
  }), /Resolvida sem os dados/u);
});

test("uma emenda de duas telas usa campos da versão relida e conserva chave, referências e identificação", async () => {
  const { repairScreens } = await import("../../src/assist/courseAuthoringInspection.js");
  const practice = exercise();
  const chapter = { microssequencia: "Orientação", conteudo: { title: "O mapa",
    content: [paragraph("Procure o sinal.")] }, reconciliacao: [
    { recurso: 1, trecho: "Procure o sinal.", papel: "introduced", ideias: [3] }
  ] };
  const view = { explicacoes: [chapter], studyUnits: [{ studyUnit: practice }] };
  const saved = structuredClone(view);
  const open = () => repairScreens(view, { capitulo: true, unidades: [practice.title] });
  const { telas, apply } = await open();
  assert.equal(telas.length, 2);
  assert.ok(telas.flatMap(t => t.campos).every(f => !/answerIds|\.id$/u.test(f.local)));
  const field = (n, text) => telas[n].campos.find(c => c.valor === text).campo;
  const intro = { campo: field(0, "Procure o sinal."), valor: "Observe a direção do sinal." };
  const prompt = { campo: field(1, "Que direção seguir?"), valor: "A que direção corresponde o azul?" };
  for (const changes of [[intro], [prompt], [intro, intro, prompt], [intro, { campo: -1, valor: "Outro" }],
    [intro, { ...prompt, valor: false }]]) {
    assert.throws((await open()).apply.bind(null, changes), { code: "invalid_turn" });
  }
  let staged;
  assert.throws(() => apply([intro]), error => {
    staged = error.partial;
    return error.code === "invalid_turn" && Boolean(staged);
  });
  assert.deepEqual(staged.missing, [1]);
  assert.throws(() => apply([intro], staged), { code: "invalid_turn" });
  const complete = apply([prompt], staged);
  assert.deepEqual(complete, (await open()).apply([intro, prompt]));
  const { correcoes, explicacoes } = complete.argumentos;
  assert.deepEqual(explicacoes[0].reconciliacao[0], { ...chapter.reconciliacao[0], trecho: intro.valor });
  assert.equal(correcoes[0].conteudo.response.data.question, prompt.valor);
  assert.deepEqual(correcoes[0].conteudo.response.data.answerIds, ["a"]);
  assert.equal(correcoes[0].conteudo.content[0].id, practice.content[0].id);
  assert.deepEqual(view, saved);
});

test("a emenda extensa divide somente entre telas e reúne a unidade recomposta e os vínculos do capítulo", async () => {
  const { repairScreens, proposeScreenEdits } = await import("../../src/assist/courseAuthoringInspection.js");
  const practice = exercise();
  practice.content = [paragraph("Dados da bússola. ".repeat(350))];
  practice.response.data.answerIds = ["b"];
  const text = "Observe o sinal. ".repeat(400);
  const chapter = { microssequencia: "Orientação", conteudo: { title: "Rumo", content: [paragraph(text)] },
    reconciliacao: [{ recurso: 1, trecho: text, papel: "introduced", ideias: [3] }] };
  const view = { explicacoes: [chapter], studyUnits: [{ studyUnit: practice }] };
  const targets = { capitulo: true, unidades: [practice.title], recompor: true };
  const { telas, apply } = await repairScreens(view, targets, true);
  assert.deepEqual(telas[1].corretas, [2]);
  const context = { tarefa: "Reveja as duas telas.", telasEditaveis: telas };
  const calls = [];
  const change = { campo: telas[0].campos.find(f => f.valor === text).campo, valor: "Confira o sinal." };
  const replacement = { unidade: practice.title, conteudo: exercise() };
  const answer = await proposeScreenEdits(context, async part => {
    const sent = fitCourseContext(part, 11000);
    assert.equal(sent.contextoParcial, undefined);
    assert.equal(sent.telasEditaveis.length, 1);
    calls.push(...sent.telasEditaveis);
    return calls.length === 1 ? { mudancas: [change] } : { mudancas: [], correcoes: [replacement] };
  });
  assert.deepEqual(calls, telas);
  const command = apply(answer.mudancas, undefined, answer.correcoes);
  assert.deepEqual(command.argumentos.correcoes, [replacement]);
  assert.equal(command.argumentos.explicacoes[0].reconciliacao[0].trecho, change.valor);
  assert.equal(chapter.reconciliacao[0].trecho, text);
  assert.deepEqual(practice.response.data.answerIds, ["b"]);
  for (const wrong of [{ correcoes: [replacement], mudancas: [] }, { mudancas: [{ campo: telas[1].campos[0].campo, valor: "Vento" }] }]) {
    await assert.rejects(proposeScreenEdits(context, async part => {
      fitCourseContext(part, 11000);
      return wrong;
    }), { code: "invalid_turn" });
  }
  const stop = { acao: "pendencia", texto: "Confira a fonte." };
  assert.deepEqual(await proposeScreenEdits(context, async part => {
    fitCourseContext(part, 11000);
    return part.telasEditaveis[0].capitulo ? { mudancas: [change] } : stop;
  }), stop);
  const mixed = { campo: telas[1].campos[0].campo, valor: "Vento" };
  for (const [fields, replacements] of [[[change], [{ ...replacement, unidade: "Fora" }]],
    [[change, mixed], [replacement]], [[change], [replacement, replacement]]]) {
    assert.throws(() => apply(fields, undefined, replacements), { code: "invalid_turn" });
  }
  for (const restriction of ["somenteTitulos", "somenteRetornos"]) {
    const limited = await repairScreens(view, { ...targets, [restriction]: true }, true);
    assert.throws(() => limited.apply([change], undefined, [replacement]), { code: "invalid_turn" });
  }
});

test("após a pausa, a revisão edita apenas a tela restante e reabre a que falhou na conferência", async () => {
  const { repairScreens, editSavedScreens, reopenScreenEdits } = await import("../../src/assist/courseAuthoringInspection.js");
  const units = ["Vento", "Nuvens", "Chuva"].map(title => ({ studyUnit: { ...exercise(), title } }));
  const open = () => repairScreens({ studyUnits: units },
    { capitulo: false, unidades: units.map(x => x.studyUnit.title) }, true);
  const context = { tarefa: "Ajuste os enunciados.", reparo: { foco: "O tempo" },
    resultados: [{ operacao: "recusa", resultado: "Erro de outro alvo." }] };
  const calls = [];
  const answer = request => {
    assert.equal(request.proximoPasso.operacao, "editar_tela");
    assert.equal(request.telasEditaveis.length, 1);
    assert.equal(request.resultados, undefined);
    const screen = request.telasEditaveis[0];
    calls.push(screen.titulo);
    const field = screen.campos.find(c => c.local === "question");
    return { mudancas: [{ campo: field.campo, valor: request.recusa ? "Qual é o rumo indicado agora?" : "Qual o rumo?" }] };
  };
  const draft = { parts: [] };
  const editor = await open();
  await assert.rejects(editSavedScreens(context, editor, draft, q => {
    if (q.telasEditaveis[0].titulo === "Chuva") throw Error("Pausa");
    return answer(q);
  }, guard), /Pausa/u);
  assert.equal(draft.parts.length, 2);
  const resume = JSON.parse(JSON.stringify(draft));
  const proposal = await editSavedScreens(context, await open(), resume, answer, guard);
  assert.deepEqual(calls, ["Vento", "Nuvens", "Chuva"]);
  const amendment = editor.apply(proposal.mudancas, null, proposal.correcoes).argumentos;
  assert.deepEqual(amendment.correcoes.map(x => x.conteudo.response.data.question), Array(3).fill("Qual o rumo?"));
  const failed = amendment.correcoes[1];
  reopenScreenEdits(resume, editor.telas, { checkOnly: true }, failed);
  assert.deepEqual(await editSavedScreens(context, await open(), resume, assert.fail, guard), proposal);
  reopenScreenEdits(resume, editor.telas, Error("Faltou o instante."), failed);
  const final = await editSavedScreens(context, await open(), resume, request => {
    assert.deepEqual(request.tentativaAnterior.mudancas, [proposal.mudancas[1]]);
    assert.equal(request.recusa, "Faltou o instante.");
    return answer(request);
  }, guard);
  assert.deepEqual(calls, ["Vento", "Nuvens", "Chuva", "Nuvens"]);
  assert.equal(final.mudancas[1].valor, "Qual é o rumo indicado agora?");
  assert.equal(units[1].studyUnit.response.data.question, "Que direção seguir?");
  reopenScreenEdits(resume, editor.telas, { message: "Rever o par.", amendmentTargets: ["Vento", "Chuva"] });
  assert.deepEqual(resume.parts.map(x => Boolean(x.reason)), [true, false, true]);
  await assert.rejects(editSavedScreens(context, await open(), resume,
    () => ({ mudancas: [final.mudancas[1]] }), guard), { code: "invalid_turn" });
  assert.equal(resume.parts[0].reason, "Rever o par.");
});

test("o capítulo relocaliza o atributo quando a legenda perde ou recebe o mesmo termo", async () => {
  const { repairScreens } = await import("../../src/assist/courseAuthoringInspection.js");
  for (const included of [true, false]) {
    const title = included ? "Cor da placa" : "Placa";
    const table = { id: "t", package: "aralearn.resource.table", version: "1.0.0",
      data: { title, legend: "Dados de exemplo.", columns: ["Rua", "Cor"], rows: [["Central", "Vermelho"]] } };
    const view = { explicacoes: [{ microssequencia: "Mapa", conteudo: { title: "Quadro", content: [table] },
      reconciliacao: [{ recurso: 1, trecho: "Cor", ...(included && { alvo: 2 }) }] }] };
    const { telas, apply } = await repairScreens(view, { capitulo: true, unidades: [] });
    const { campo } = telas[0].campos.find(f => f.valor === title);
    const edit = apply([{ campo, valor: included ? "Placa" : "Cor da placa" }]);
    assert.equal(edit.argumentos.explicacoes[0].reconciliacao[0].alvo, included ? undefined : 2);
  }
});

test("uma conferência por parágrafo volta ao revisor sem recriar a emenda nem ignorar a objeção", async () => {
  const units = [exercise(), { ...exercise(), title: "Outra tela" }];
  const corrections = units.map(conteudo => ({ unidade: conteudo.title, conteudo }));
  const previousChoices = units.map(unit => ({ unidade: unit.title, aplicacao: { praticas: [{ requisito: 1 }] } }));
  const state = { correction: "Sinalização", previousChoices, request: "Verifique as duas telas." };
  const index = { ideias: [], requisitos: ["Reconhecer uma direção"], ordem: [] };
  let count = 0;
  await assert.rejects(previewApplication(state, index, corrections, async ctx => {
    assert.deepEqual(ctx.unidadesCorrigidas, corrections);
    if (++count === 1) return { conferidas: [units[0], units[0], units[1]].map(u => ({ unidade: u.title })) };
    assert.deepEqual(ctx.ordem, units.map(unit => unit.title));
    assert.deepEqual(ctx.quantidadesDeRequisitos, [1, 1]);
    return { pendencia: "Faltou o sinal na segunda tela." };
  }), /Faltou o sinal na segunda tela/u);
  assert.equal(count, 2);
});

test("a prévia confronta a proposta e só reutiliza a leitura vinculada à mesma tela", async () => {
  const saved = exercise();
  const title = saved.title;
  const leitura = { trecho: saved.response.data.question, interpretacao: "Sul", origem: "tela" };
  const job = { revision: 13, correction: "Orientação", request: "Uma decisão.",
    repair: { revisao: 13, foco: "Orientação", alvo: { unidade: 1 }, falha: { alvo: title, leitura } },
    previousChoices: [{ unidade: title, aplicacao: { praticas: [{ requisito: 1 }] } }] };
  const index = { ideias: [], requisitos: ["Escolher uma direção"], ordem: [] };
  const edited = structuredClone(saved);
  edited.response.data.answerIds = ["b"];
  edited.response.data.options[1].feedback = "Retorno incorreto.";
  const preview = async (unit, state = job, changes = {}) => {
    const calls = [];
    await assert.rejects(previewApplication(state, index, [{ unidade: title, conteudo: unit, ...changes }],
      wire(calls, { pendencia: "A chave precisa de revisão." }), saved), { code: "invalid_turn", amendmentTargets: [title] });
    assert.equal(calls.length, 1);
    const prompt = JSON.parse(calls[0][1].content);
    assert.doesNotMatch(prompt.tarefa, /ANTES de ver/u);
    assert.match(prompt.tarefa, /confronto/iu);
    assert.match(prompt.tarefa, /só as unidades alteradas/u);
    assert.deepEqual(prompt.unidadesCorrigidas[0].conteudo, unit);
    assert.deepEqual(prompt.titulosVisiveis, [unit.title]);
    assert.equal(prompt.unidadesCorrigidas[0].unidade, title);
    assert.match(prompt.tarefa, /answerIds e feedback ficam ocultos/u);
    return prompt.leituraIndependente;
  };
  assert.deepEqual(await preview(edited), leitura);
  assert.deepEqual(await preview(saved), leitura);
  assert.equal(await preview(edited, { ...job, revision: 14 }), undefined);
  assert.equal(await preview(edited, job, { fontes: [] }), undefined);
  assert.equal(await preview(edited, { ...job, repair: { ...job.repair, alvo: { consulta: true } } }), undefined);
  assert.equal(await preview(edited, { ...job, repair: { ...job.repair, falha: { alvo: "Outra", leitura } } }), undefined);
  for (const edit of [v => { v.content = [paragraph("O sinal é verde.")]; },
    v => { v.title = "Outra direção"; }, v => { v.response.data.question = "Qual é a cor?"; },
    v => { v.response.data.options[1].text = "Oeste"; }, v => { v.response.data.options.reverse(); }]) {
    const copy = structuredClone(edited);
    edit(copy);
    assert.equal(await preview(copy), undefined);
  }
});

async function dependencies(order, text, count = 10) {
  const units = Array.from({ length: count }, (_, i) => ({ entityId: "a" + i, parentId: "A", position: i + 1,
    content: { title: "A", role: "theory", content: [paragraph("A".repeat(3100))] } }));
  units.push({ entityId: "b1", parentId: "B", position: 1,
    content: { title: "B", role: "theory", content: [paragraph(text)] } });
  const microsequences = [...order].map(id => ({ id, dependencyMicrosequenceIds: id === "C" ? ["A", "B"] : [] }));
  const plan = { curriculum: { modules: [{ lessons: [{ microsequences }] }] },
    instructionalAnalysisUnits: units.map(u => ({ id: "i" + u.entityId,
      introducedAt: { studyUnitId: u.entityId, didacticMicrosequenceId: u.parentId } })) };
  return dependencyTeaching(plan, "C", async () => units.toReversed());
}

test("o excesso de uma dependência não apaga a outra e a omissão não vira lacuna curricular", async () => {
  const premise = "A estrela indica um posto.";
  for (const order of ["ABC", "BAC"]) {
    for (const present of [true, false]) {
      const text = (present ? premise : "B não informa o local.").padEnd(1500, "B");
      const projection = await dependencies(order, text);
      const { bases } = projection;
      const posicao = order === "ABC" ? 11 : 1;
      assert.equal(bases.find(row => row.posicao === posicao)?.conteudo[0].texto, text);
      assert.deepEqual(bases.map(e => e.posicao), bases.map(e => e.posicao).sort((a, b) => a - b));
      assert.ok(Buffer.byteLength(JSON.stringify(bases)) <= 32000);
      assert.equal(projection.omitted, 1);
      const calls = [];
      const leitura = { trecho: "Identifique o local.", origem: present ? "percurso" : "lacuna",
        interpretacao: "Um posto", premissa: premise, ...(present && { posicao, apoio: premise }) };
      const view = { ...first, tela: { conteudo: [{ texto: leitura.trecho }] } };
      const result = await inspectScreen({ ...options, ...projection, call: async () => ({ revision: 13, context: view }),
        send: wire(calls, { leitura }) });
      assert.equal(calls.length, 1);
      const seen = JSON.parse(calls[0][1].content);
      assert.equal(seen.ensinoAnteriorParcial, true);
      assert.equal(JSON.stringify(seen.ensinoAnterior).includes(premise), present);
      if (present) assert.equal(result.args.leitura.posicao, posicao);
      else assert.equal(result.stage, "pendencia");
    }
    const all = await dependencies(order, "Esta unidade trata de outro assunto.", 1);
    assert.equal(all.omitted, 0);
    const calls = [];
    const result = await inspectScreen({ ...options, ...all, call: async () => ({ revision: 13, context: first }),
      send: wire(calls, { leitura: { trecho: "O que permite concluir?", origem: "lacuna" } }) });
    assert.equal(result.args.leitura.origem, "lacuna");
    assert.equal(JSON.parse(calls[0][1].content).ensinoAnteriorParcial, undefined);
  }
});

test("uma base que não cabe não autoriza confirmar lacuna e não interfere na leitura autônoma do capítulo", async () => {
  const projection = await dependencies("ABC", "á".repeat(17000), 1);
  assert.deepEqual(projection.bases.map(row => row.posicao), [1]);
  assert.equal(projection.omitted, 1);
  const view = { revisaoPedagogica: { etapa: "confronto" }, referencia: "atual", alvo: { unidade: 1 },
    leitura: { trecho: "Regra", origem: "lacuna" } };
  const waiting = await inspectScreen({ ...options, ...projection,
    call: async () => ({ revision: 13, context: view }), send: assert.fail });
  assert.equal(waiting.stage, "pendencia");
  const chapter = { ...first, consultaFacultativa: true };
  const result = await inspectScreen({ ...options, ...projection,
    call: async () => ({ revision: 13, context: chapter }), send: async context => {
      assert.equal(context.ensinoAnterior, undefined);
      assert.equal(context.ensinoAnteriorParcial, undefined);
      return { leitura: { origem: "lacuna", trecho: "O que permite concluir?" } };
    } });
  assert.equal(result.args.leitura.origem, "lacuna");
});

test("leitura recebe só a tela e o aplicativo vincula o julgamento à referência corrente", async () => {
  const result = await inspectScreen({ ...options,
    call: async (name, body) => {
      assert.equal(name, "preparar_revisao");
      assert.equal(body.args.auditoria, undefined);
      return { revision: 13, context: first };
    },
    send: async context => {
      assert.equal(context.leituraAtual.tela, first.tela);
      assert.equal(context.leituraAtual.referencia, undefined);
      assert.equal(context.conversa, undefined);
      assert.equal(context.leituraAtual.auditoriaPedagogica, undefined);
      return { referencia: "outra", leitura: { trecho: first.tela.texto } };
    }
  });
  assert.equal(result.args.referencia, first.referencia);
  assert.equal(result.stage, "leitura");
  assert.equal(result.args.parecer, undefined);
});

test("confronto recebe todas as páginas, sem pedir ao modelo que replique o cursor", async () => {
  const review = { revisaoPedagogica: { etapa: "confronto" }, leitura: { trecho: "A outra premissa" }, auditoriaPedagogica: { nota: "Orientação síncrona 🟢" } };
  const text = JSON.stringify(review);
  const middle = text.indexOf("🟢") + 1;
  const pages = [{ revisaoPedagogica: review.revisaoPedagogica },
    { fragmento: { texto: text.slice(0, middle), inicio: 0, fim: middle }, continuacao: "proxima" },
    { fragmento: { texto: text.slice(middle), inicio: middle, fim: text.length }, referencia: "oficial" }];
  const result = await inspectScreen({ ...options,
    call: async (name, body) => {
      if (pages.length === 2) assert.equal(body.args.auditoria, true);
      if (pages.length === 1) assert.deepEqual(body.args, { microssequencia: options.target, percurso: true, auditoria: true, continuacao: "proxima" });
      return { revision: 13, context: pages.shift() };
    },
    send: async context => {
      assert.deepEqual(context.leituraAtual, review);
      assert.match(context.tarefa, /erro exclusivo do leitor|apenas a interpretação do leitor/u);
      assert.match(context.tarefa, /gabarito e cada retorno/u);
      return { confronto: "Uma afirmação depende de condição ausente.", parecer: { outcome: "needs_attention" } };
    }
  });
  assert.equal(result.args.referencia, "oficial");
  assert.equal(result.args.parecer.outcome, "needs_attention");
  assert.equal(result.args.confronto, "“A outra premissa” Uma afirmação depende de condição ausente.");
  assert.equal(pages.length, 0);
});

test("uma consulta interrompida, página repetida ou revisão diferente nunca habilita parecer", async () => {
  for (const context of [
    { temMais: true, fragmento: { texto: "a", inicio: 0, fim: 1 } },
    { continuacao: "mesma", fragmento: { texto: "a", inicio: 0, fim: 1 } },
    { fragmento: { texto: "a", inicio: 1, fim: 2 } }
  ]) {
    await assert.rejects(readInspection(async () => ({ revision: 13, context }), envelope, {}, guard),
      { code: "course_revision_conflict" });
  }
  await assert.rejects(readInspection(async () => ({ revision: 14, context: first }), envelope, {}, guard),
    { code: "course_revision_conflict" });
});

test("A leitura local longa não é uma remessa integral ao modelo", async () => {
  const texto = JSON.stringify({ tela: { conteudo: ["á".repeat(190000), "Última premissa."] } });
  let offset = 0;
  const v = await readInspection(async () => {
    const inicio = offset;
    const chunk = texto.slice(inicio, inicio + 2300);
    offset += chunk.length;
    return { revision: 13, context: { fragmento: { texto: chunk, inicio, fim: offset, total: texto.length },
      continuacao: offset < texto.length ? "p" + offset : null, referencia: "r" } };
  }, envelope, {}, guard);
  assert.deepEqual(v.tela, JSON.parse(texto).tela);
  assert.equal(v.referencia, "r");
  await assert.rejects(readInspection(async () => ({ revision: 13, context: {
    fragmento: { texto: "x", inicio: 0, fim: 1, total: 96 * 1024 * 1024 + 1 }
  } }), envelope, {}, guard), { code: "assistance_input_too_large" });
});

test("revisão de um foco reúne páginas de unidades com fragmentos próprios e uma Explicação", async () => {
  const { openHumanReadContinuation, paginateHumanReadContext } = await import(
    "../../supabase/functions/_shared/aralearn-authoring/courseHumanReadContext.js");
  const course = { revision: 13, id: "c" };
  const focus = { microssequencia: "Um objetivo" };
  const chapter = { microssequencia: "Um objetivo", conteudo: ["Duas condições."] };
  const simulate = (fault, smallFirst) => async (task, { args }) => {
    const state = await openHumanReadContinuation({ course, args, task });
    const after = Boolean(state.p);
    const id = after && fault !== "repetir" ? "b" : "a";
    const content = { studyUnits: [{ studyUnit: { id, title: id, text:
      !after && smallFirst ? "curto" : "Um percurso longo 🎓".repeat(1600) } }],
    explicacoes: [chapter], observations: { items: [{ passage: id }] } };
    const context = await paginateHumanReadContext(content, { state, nextPage: after ? null : "a" });
    if (fault === "truncar" && !after && !state.o) context.fragmento.total++;
    return { revision: after && fault === "mudar" ? 14 : 13, context };
  };
  for (const smallFirst of [false, true]) {
    const view = await readInspection(simulate(null, smallFirst), envelope, focus, guard);
    assert.deepEqual(view.studyUnits.map(item => item.studyUnit.id), ["a", "b"]);
    assert.deepEqual(view.explicacoes, [chapter]);
    assert.deepEqual(view.observations.items.map(item => item.passage), ["a", "b"]);
    assert.ok(!view.continuacao && !view.temMais);
  }
  for (const fault of ["repetir", "truncar", "mudar"]) {
    await assert.rejects(readInspection(simulate(fault), envelope, focus, guard), { code: "course_revision_conflict" });
  }
  await assert.rejects(readInspection(simulate(), envelope, { ...focus, percurso: true }, guard),
    { code: "course_revision_conflict" });
});

test("a revisão extensa das unidades conserva a prática e suas fontes sem depender do capítulo opcional", async () => {
  const explanation = { content: [paragraph("O livro alega que o azul indica o norte. ".repeat(5000))] };
  const unit = { position: 1, content: { role: "theory", content: [paragraph("Azul indica o sul.")] } };
  const sibling = { position: 2, content: exercise(), application: { rule: "Usar a legenda." } };
  const link = { occurrences: [{ quote: "Azul indica o sul." }], anchors: [{ selector: { exact: "Manual da bússola" } }] };
  const citations = [{ targetKind: "microsequence_explanation", targetTitle: "Rumos", links: [{ text: "Mapa" }] },
    { targetKind: "study_unit", targetTitle: "Rumos", links: [link] }];
  const view = { referencia: "versão", alvo: { unidade: 1 }, leitura: { trecho: "Azul indica o sul." },
    revisaoPedagogica: { etapa: "confronto" }, auditoriaPedagogica: { basis: {
      microsequence: { title: "Rumos", explanation }, studyUnits: [unit, sibling], citations
    } } };
  const previous = [{ posicao: 3, conteudo: ["Os pontos cardeais."] }];
  const calls = [];
  const run = () => inspectScreen({ ...options, bases: previous, call: async () => ({ revision: 13, context: view }),
    send: wire(calls, { confronto: "A regra é legível.", parecer: { outcome: "consistent", verified: true } }) });
  await run();
  assert.equal(calls.length, 1);
  const request = JSON.parse(calls[0].at(-1).content);
  assert.deepEqual(request.ensinoAnterior, previous);
  const basis = request.leituraAtual.auditoriaPedagogica.basis;
  assert.deepEqual(basis.studyUnits, [unit, sibling]);
  assert.deepEqual(basis.microsequence, { title: "Rumos" });
  assert.deepEqual(basis.citations, [citations[1]]);
  assert.equal(view.auditoriaPedagogica.basis.microsequence.explanation, explanation);
  unit.content.content.push(paragraph("Ímã ".repeat(40000)));
  await assert.rejects(run(), { code: "assistance_input_too_large" });
  assert.equal(calls.length, 1);
});

test("a consulta compara todos os grupos e não aprova após interrupção ou conflito na última prática", async () => {
  const { reviewCheckpoint } = await import("../../src/assist/courseAuthoringProgress.js");
  const chapter = "O sinal azul indica o sul.";
  const link = { anchors: [{ selector: { exact: "Carta do porto" } }], occurrences: [{ quote: chapter }] };
  const studyUnits = Array.from({ length: 5 }, (_, i) => ({ position: i + 1, content: { role: "theory",
    content: [paragraph("Trajeto " + i + " 🧭 ".repeat(6000))] } }));
  studyUnits.push({ position: 6, content: exercise() });
  const view = { referencia: "atual", alvo: { consulta: true }, leitura: { trecho: chapter },
    revisaoPedagogica: { etapa: "confronto" }, auditoriaPedagogica: { basis: {
      targetKind: "microsequence_explanation", microsequence: { title: "Carta náutica", explanation: { content: [paragraph(chapter)] } }, studyUnits,
      citations: [{ targetKind: "microsequence_explanation", targetTitle: "Carta náutica", links: [link] }]
    }, units: studyUnits.map(unit => ({ number: unit.position })) } };
  const original = structuredClone(view);
  let job = { id: "novo", revision: 13, pair: { model: "m" } };
  const positions = new Set();
  let source = 0;
  const run = mode => inspectScreen({ ...options, call: async () => ({ revision: 13, context: view }),
    reuse: reviewCheckpoint(job, ["conversa", "curso"], async () => {}),
    send: async page => {
      assert.equal(fitCourseContext(page).contextoParcial, undefined);
      const { basis, units } = page.leituraAtual.auditoriaPedagogica;
      assert.deepEqual(basis.microsequence.explanation.content, [paragraph(chapter)]);
      if (basis.citations.length) {
        assert.deepEqual(basis.citations[0].links, [link]);
        source++;
      }
      for (const [index, item] of basis.studyUnits.entries()) {
        if (item.foraDesteTrecho) {
          assert.equal(units[index].foraDesteTrecho, true);
          continue;
        }
        assert.equal(item.position, index + 1);
        assert.equal(units[index].number, item.position);
        positions.add(item.position);
      }
      const last = basis.studyUnits.at(-1).content;
      if (last) {
        assert.equal(last.antesDaResposta.response.pergunta, "Que direção seguir?");
        assert.equal(last.depoisDaResposta.comentarios.length, 2);
        if (mode === "interromper") throw new Error("Interrupção");
        if (mode === "conflito") return { confronto: "Há conflito com o exercício.", parecer: {
          outcome: "needs_attention", findings: [{ dimension: "alignment", reason: "A legenda está invertida." }]
        } };
        if (mode === "incompleto") return { confronto: "Li.", parecer: { outcome: "consistent" } };
      }
      return { confronto: "A legenda confere.", parecer: { outcome: "consistent", verified: true,
        evidence: last ? [chapter, "Que direção seguir?", "Comentário A."] : [chapter] } };
    } });
  await assert.rejects(run("interromper"), /Interrupção/);
  job = structuredClone(job);
  await assert.rejects(run("incompleto"), { code: "invalid_turn" });
  const negative = await run("conflito");
  assert.equal(negative.args.parecer.outcome, "needs_attention");
  assert.equal(negative.repair.motivos[0].reason, "A legenda está invertida.");
  assert.equal(source, 1);
  assert.deepEqual([...positions], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(view, original);
  job = { ...job, id: "outra", progress: {} };
  const result = await run("confere");
  assert.equal(result.args.parecer.outcome, "consistent");
  assert.deepEqual(result.args.parecer.evidence, [chapter, "Que direção seguir?", "Comentário A."]);
  assert.deepEqual(view, original);
});

test("o confronto de uma tela longa mantém os casos, respostas e aplicações sem duplicar os retornos das irmãs", async () => {
  const { fitCourseContext } = await import("../../src/assist/courseAuthoringSteps.js");
  const content = { title: "O exemplo", content: [{ data: { text: "Premissa" } }],
    response: { data: { options: [{ text: "Destino", feedback: "Conserve a orientação." }] } } };
  const studyUnits = Array.from({ length: 15 }, (_, i) => ({ position: i + 1, content, application: { index: i } }));
  const observation = { feedbackStates: ["Comentário".repeat(1800)], requirements: ["Explicar"], operation: ["Comparar"] };
  const screen = { alvo: { unidade: 3 }, auditoriaPedagogica: {
    basis: { studyUnits, microsequence: { explanation: { content: [] } } },
    units: studyUnits.map(() => ({ issues: [], observation })) } };
  const actual = fitCourseContext({ leituraAtual: reviewMaterial(screen) }).leituraAtual.auditoriaPedagogica;
  assert.equal(actual.units.length, 15);
  assert.deepEqual(actual.units[2].observation.feedbackStates, observation.feedbackStates);
  assert.deepEqual(actual.units[14].observation.operation, observation.operation);
  assert.deepEqual(actual.basis.studyUnits[14].content, content);
  assert.deepEqual(actual.basis.studyUnits[14].application, { index: 14 });
  assert.equal(screen.auditoriaPedagogica.units[14].observation, observation);
});

test("o confronto preserva os capítulos e o ensino anterior sem repetir a justificativa editorial", async () => {
  const { fitCourseContext } = await import("../../src/assist/courseAuthoringSteps.js");
  const content = [{ data: { text: "Leia a relação." } }];
  const explanation = { content, reconciliation: { entries: [{ quote: "Leia", reason: "Interpretação ".repeat(9000) }] } };
  const screen = { auditoriaPedagogica: { basis: {
    studyUnits: [], microsequence: { explanation }, dependencies: [{ explanation }]
  } } };
  const ensinoAnterior = [{ posicao: 1, conteudo: content }];
  const context = fitCourseContext({ leituraAtual: reviewMaterial(screen), ensinoAnterior });
  assert.equal(context.ensinoAnterior, ensinoAnterior);
  const { microsequence, dependencies } = context.leituraAtual.auditoriaPedagogica.basis;
  assert.deepEqual(microsequence.explanation, { content });
  assert.deepEqual(dependencies[0].explanation, { content });
  assert.equal(explanation.reconciliation.entries.length, 1);
});

test("a revisão das unidades usa as telas anteriores sem depender dos capítulos facultativos", async () => {
  const { fitCourseContext } = await import("../../src/assist/courseAuthoringSteps.js");
  const explanation = { content: [{ data: { text: "Texto ".repeat(23000) } }] };
  const other = { targetKind: "microsequence_explanation", targetTitle: "Anterior", links: ["Outra ".repeat(10000)] };
  const same = { targetKind: "microsequence_explanation", targetTitle: "Atual", links: [] };
  const unit = { targetKind: "study_unit", targetTitle: "Anterior", links: [] };
  const basis = { studyUnits: [], microsequence: { title: "Atual" },
    dependencies: [{ title: "Anterior", explanation }], citations: [other, same, unit] };
  const screen = { alvo: { unidade: 1 }, auditoriaPedagogica: { basis } };
  const ensinoAnterior = [{ posicao: 1, conteudo: ["Ensino prévio"] }];
  const request = fitCourseContext({ leituraAtual: reviewMaterial(screen), ensinoAnterior });
  assert.equal(request.ensinoAnterior, ensinoAnterior);
  const current = request.leituraAtual.auditoriaPedagogica.basis;
  assert.deepEqual(current.dependencies, [{ title: "Anterior" }]);
  assert.deepEqual(current.citations, [same, unit]);
  const chapter = reviewMaterial({ ...screen, alvo: { consulta: true } });
  assert.equal(chapter.auditoriaPedagogica.basis.dependencies[0].explanation, explanation);
  assert.equal(basis.citations.length, 3);
});

test("a releitura aceita a explicação de uma opção sem confundir a própria opção com o retorno", async () => {
  const { verifyReread } = await import("../../src/assist/courseAuthoringInspection.js");
  const screen = { explicacoes: [{ conteudo: { content: [paragraph("Capítulo sobre cores")] } }],
    studyUnits: [{ studyUnit: { ...exercise(), id: "a" } }] };
  const read = retorno => verifyReread(screen, { decisao: "manter", motivo: "Explicação da resposta.",
    capitulo: "Capítulo sobre cores", unidades: [{ trecho: "O sinal é azul.", pergunta: "Que direção seguir?", retorno }]
  }, ["a"]);
  await read("Comentário A.");
  await read("Retorno geral.");
  await assert.rejects(read("Sul"), { code: "invalid_turn" });
  await assert.rejects(read("Que direção seguir?"), { code: "invalid_turn" });
});

test("ao rever o capítulo a prática separa o enunciado do retorno sem alterar a evidência salva", async () => {
  const content = exercise();
  const screen = { referencia: "ch", alvo: { consulta: true }, leitura: { trecho: "Exemplo resolvido", origem: "tela" },
    revisaoPedagogica: { etapa: "confronto" }, auditoriaPedagogica: { basis: {
      microsequence: { explanation: { content: [paragraph("Exemplo resolvido.")] } }, studyUnits: [{ content }]
    } } };
  const before = structuredClone(screen);
  const result = await inspectScreen({ ...options, call: async () => ({ revision: 13, context: screen }),
    send: async request => {
      const basis = request.leituraAtual.auditoriaPedagogica.basis;
      const { antesDaResposta, depoisDaResposta } = basis.studyUnits[0].content;
      assert.equal(antesDaResposta.response.pergunta, content.response.data.question);
      assert.doesNotMatch(JSON.stringify(antesDaResposta), /answerIds|Comentário|Retorno geral|Exemplo resolvido/);
      const order = antesDaResposta.response.alternativas;
      assert.deepEqual(depoisDaResposta.corretas.map(i => order[i - 1]), ["Sul"]);
      assert.deepEqual(depoisDaResposta.comentarios.map(({ alternativa, id, feedback }) =>
        ({ id, text: order[alternativa - 1], feedback })).sort((a, b) => a.id.localeCompare(b.id)), content.response.data.options);
      assert.equal(depoisDaResposta.selectionCriterion, content.response.data.selectionCriterion);
      assert.equal(depoisDaResposta.selectionMode, content.response.data.selectionMode);
      assert.deepEqual(depoisDaResposta.feedback, content.feedback);
      assert.deepEqual(basis.microsequence.explanation.content, [paragraph("Exemplo resolvido.")]);
      return { pendencia: "Conferir revisão." };
    } });
  assert.equal(result.stage, "pendencia");
  assert.deepEqual(screen, before);
});

test("o capítulo confronta dependências diretas sem exigir a leitura de todos os ancestrais", () => {
  const explanation = { content: [{ data: { text: "Leitura ".repeat(9000) } }] };
  const dependencies = ["Primeiro", "Segundo", "Próximo"].map(title => ({ title, goal: "Meta", explanation }));
  const screen = { alvo: { consulta: true }, auditoriaPedagogica: { basis: {
    dependencies, studyUnits: [], microsequence: { title: "Atual" }
  } } };
  const schedule = { outrosFocos: [{ foco: "Próximo" }] };
  const { leituraAtual } = fitCourseContext({ leituraAtual: reviewMaterial(screen, schedule) });
  const projected = leituraAtual.auditoriaPedagogica.basis.dependencies;
  assert.deepEqual(projected[0], { title: "Primeiro", goal: "Meta", capituloForaDoRecorte: true });
  assert.equal(projected[2].explanation, explanation);
  assert.equal(dependencies[0].explanation, explanation);
});

test("a operação da questão não recebe as condições atribuídas a outra prática do mesmo foco", async () => {
  const objective = "Distinguir o custo atual e o de uma tarifa proposta.";
  for (const statement of ["Calcular a tarifa vigente.", "Comparar a tarifa vigente com a proposta."]) {
    const observation = { response: true, objective, requirements: [{ statement }], question: "Quanto custa?" };
    const review = { referencia: "vigente", revisaoPedagogica: { etapa: "confronto" },
      leitura: { trecho: observation.question, origem: "tela" }, alvo: { unidade: 1 },
      auditoriaPedagogica: { units: [{ observation }, { observation: { response: true,
        requirements: [{ statement: "Calcular o desconto." }] } }] } };
    const result = await inspectScreen({ ...options, request: objective,
      call: async () => ({ revision: 13, context: review }), send: async context => {
        if (context.proximoPasso.operacao === "registrar_inspecao") {
          assert.equal(context.pedidoOriginal, objective);
          return { confronto: "A leitura se refere à cobrança.", parecer: { outcome: "consistent", verified: true } };
        }
        assert.deepEqual(context.requisitos, [{ statement }]);
        assert.equal(context.quantidadeDePraticas, 1);
        assert.equal(JSON.stringify(context).includes(objective), false);
        return { problema: "Faltam dados para o cálculo." };
      } });
    assert.equal(result.args.parecer.outcome, "needs_attention");
  }
});

test("recupera tela anterior omitida sem anexar atividades, respostas nem teoria posterior", async () => {
  const unit = (position, texto, role = "theory") => ({ parentId: "a", entityId: "u" + position, position,
    content: { title: "Item", role, content: [paragraph(texto)] } });
  const plan = { curriculum: { modules: [{ lessons: [{ microsequences: [{ id: "a" }] }] }] } };
  const units = Array.from({ length: 12 }, (_, i) => unit(i + 1, "Uma premissa.".padEnd(3100, "x")));
  units.push(unit(13, "Resposta", "practice"), unit(14, "Anterior"), unit(15, "Depois"));
  const partial = await dependencyTeaching(plan, "a", async () => units, 32000, 14);
  assert.ok(partial.omitted > 0);
  const all = await dependencyTeaching(plan, "a", async () => units, 65536, 14);
  assert.equal(all.omitted, 0);
  assert.deepEqual(all.bases.map(item => item.posicao), [...Array.from({ length: 12 }, (_, i) => i + 1), 14]);
  assert.match(all.bases[0].conteudo[0].texto, /^Uma premissa/u);
});

test("a segunda tentativa cega conserva o título e a legenda sem os dados do recurso nem a solução", async () => {
  const unit = exercise();
  assert.equal(await readWithoutData(unit, assert.fail), undefined);
  unit.content.push({ id: "t", package: "aralearn.resource.table", version: "1.0.0",
    data: { title: "Direção por bairro", legend: "As cores são as das placas.", columns: ["Rua", "Cor"],
      rows: [["Central", "Vermelho"]] } });
  const snapshot = structuredClone(unit);
  const result = await readWithoutData(unit, async context => {
    const input = JSON.stringify(context);
    assert.equal(context.titulo, unit.title);
    assert.match(input, /As cores são as das placas/u);
    assert.match(input, /Norte/u);
    assert.doesNotMatch(input, /Central|Vermelho|answerIds|Comentário|Retorno geral|expected/u);
    return { conclusao: "Sul", pistas: ["O sinal é azul."] };
  });
  assert.equal(result.conclusao, "Sul");
  assert.deepEqual(unit, snapshot);
});

test("a verificação de uma prática de insuficiência pede a evidência que o cliente vai conferir", async () => {
  const statement = "Reconhecer quando faltam dados.";
  const question = "É possível decidir?";
  const feedback = "Falta a data da medição.";
  const observation = { response: true, question, feedback: [feedback], requirements: [{ statement }] };
  const review = { referencia: "vigente", revisaoPedagogica: { etapa: "confronto" },
    leitura: { trecho: question, origem: "tela" }, alvo: { unidade: 1 },
    auditoriaPedagogica: { units: [{ observation }] } };
  const run = (answer, clarification) => inspectScreen({ ...options, call: async () => ({ revision: 13, context: review }),
    send: async context => {
      if (context.proximoPasso.operacao === "registrar_inspecao") {
        return { confronto: "O dado está ausente.", parecer: { outcome: "consistent", verified: true } };
      }
      assert.equal(context.proximoPasso.operacao, "verificar_pratica");
      assert.match(context.tarefa, /objetivoDeLimite/u);
      assert.doesNotMatch(context.tarefa, /needs_attention/u);
      if (clarification && !context.antes) {
        assert.equal(context.semRecurso, undefined);
        assert.equal(context.pergunta, question);
        return clarification;
      }
      return answer;
    } });
  const desempenho = { meta: "reconhecer", caso: "limite", antes: question, depois: feedback,
    variacao: "Com a data as medições podem ser ordenadas." };
  assert.equal((await run({ desempenho })).stage, "incompleta");
  const recovered = await run({ desempenho: { ...desempenho } }, { objetivoDeLimite: statement });
  assert.equal(recovered.args.parecer.outcome, "consistent");
  const wrong = await run({ desempenho: { ...desempenho } }, { objetivoDeLimite: "Outro requisito" });
  assert.equal(wrong.stage, "incompleta");
  const missing = await run({ desempenho: { ...desempenho } }, { problema: "Falta exercitar o cálculo." });
  assert.equal(missing.args.parecer.outcome, "needs_attention");
  const checked = await run({ desempenho: { ...desempenho, objetivoDeLimite: statement } });
  assert.equal(checked.args.parecer.outcome, "consistent");
  const bad = await run({ problema: "O enunciado já afirma que não há dados." });
  assert.equal(bad.args.parecer.outcome, "needs_attention");
});

test("uma lacuna já registrada exige achado fundamentado ou pendência antes de outras verificações", async () => {
  const forms = ["consistent", "needs_attention"].map(outcome => ({
    properties: { outcome: { enum: [outcome] } }, required: ["outcome", outcome === "consistent" ? "verified" : "findings"]
  }));
  const properties = { parecer: { oneOf: forms } };
  const review = { referencia: "vigente", revisaoPedagogica: { etapa: "confronto" },
    leitura: { trecho: "Última leitura", origem: "lacuna", premissa: "O momento da leitura não ficou claro." },
    alvo: { unidade: 1 }, auditoriaPedagogica: { units: [{ observation: { response: true } }] } };
  const run = send => inspectScreen({ ...options, send,
    guidance: { ...guidance, operations: [{ name: "registrar_inspecao", inputSchema: { properties } }] },
    call: async () => ({ revision: 13, context: review })
  });
  const result = await run(async context => {
    assert.deepEqual(context.contrato.parecer.oneOf, [forms[1]]);
    assert.match(context.tarefa, /lacuna registrada/u);
    assert.doesNotMatch(context.tarefa, /apenas a interpretação do leitor/u);
    return { confronto: "A ordem não está clara.", parecer: { outcome: "needs_attention",
      findings: [{ dimension: "sufficiency", reason: "Explicite quando se fez a leitura." }] } };
  });
  assert.equal(result.args.parecer.outcome, "needs_attention");
  assert.equal(result.repair.leitura.origem, "lacuna");
  assert.equal((await run(async () => ({ pendencia: "A passagem já explicita a condição." }))).stage, "pendencia");
  let requests = 0;
  await assert.rejects(run(async () => {
    requests++;
    return { confronto: "Entendeu mal.", parecer: { outcome: "consistent", verified: true } };
  }), /lacuna registrada/u);
  assert.equal(requests, 1);
  assert.equal(properties.parecer.oneOf.length, 2);
});

test("a evidência de limite identifica o requisito inteiro e o excerto continua admissível no ensino", async () => {
  const { checkPractice, checkRepairTargets } = await import("../../src/assist/courseAuthoringInspection.js");
  const statement = "Identificar a lacuna no histórico.";
  const task = { response: true, question: "O que os dados não mostram?", feedback: ["Faltou o mês anterior."],
    requirements: [{ statement }] };
  const evidence = { caso: "limite", meta: "aplicar", antes: "os dados", depois: "Faltou o mês", variacao: "Com o histórico." };
  assert.ok(checkPractice(task, { ...evidence, objetivoDeLimite: "a" }, true));
  assert.equal(checkPractice(task, { ...evidence, objetivoDeLimite: statement }, true), undefined);
  const limit = structuredClone({ unidades: ["Nome novo"], capitulo: false, retirar: ["entrega o resultado"] });
  const changes = { correcoes: [{ unidade: "Nome novo", conteudo: { title: "entrega o resultado" } }] };
  assert.throws(() => checkRepairTargets(null, changes, limit), { code: "invalid_turn" });
  checkRepairTargets(null, changes);
});

test("as decisões de uma prática conjunta são conferidas por requisito e tarefa, inclusive com homônimos", async () => {
  const { practiceOpportunities } = await import("../../src/assist/courseAuthoringInspection.js");
  const a = { requisito: 2, statement: "Conferir a passagem." };
  const b = { requisito: 4, statement: "Conferir a passagem." };
  const p = (question, ...requirements) => ({ observation: {
    response: true, title: "Conferência", question, requirements } });
  const both = p("Compare as rotas.", a, b);
  const group = [both, p("Onde fica o terminal?", b), p("", a), p("Compare as rotas.", a, b)];
  assert.deepEqual(practiceOpportunities(group, both.observation), [1, 2]);
  assert.deepEqual(practiceOpportunities(group.reverse(), both.observation), [1, 2]);
  assert.deepEqual(practiceOpportunities(group, { ...both.observation, requirements: [b, a] }), [2, 1]);
});

test("a análise de extensão lê todas as práticas quando o conjunto ultrapassa uma janela", async () => {
  const { reviewExtension } = await import("../../src/assist/courseAuthoringComparison.js");
  const material = { unidades: [1, 2, 3].map(posicao => ({ posicao, conteudo: { role: "practice",
    content: [paragraph("Caso " + posicao)], response: { data: { question: "Como decidir?" } } } })) };
  const choice = { acao: "completar", elemento: "pratica", motivo: "Exercitar a ausência." };
  const context = { planoDoFoco: { requisitos: [{ posicao: 3, enunciado: "Comparar." }] }, proximoPasso: { foco: {} } };
  for (const enough of [true, false]) {
    const seen = [];
    const result = await reviewExtension(choice, context, material, async query => {
      if (query.tarefas) {
        seen.push(...query.tarefas.map(x => x.posicao));
        return { decisoes: query.tarefas.map(t => ({ posicao: t.posicao, operacao: "conferir",
          trecho: "Caso " + t.posicao, efeito: "a condição muda o resultado" })) };
      }
      assert.equal(query.decisoes.length, 3);
      return enough ? { decisao: "suficiente" } : { decisao: "incluir", requisito: 3, motivo: "Decisão distinta." };
    }, q => !(q.tarefas?.length > 1));
    assert.deepEqual(seen, [1, 2, 3]);
    assert.equal(result.acao, enough ? "gravar" : "completar");
    if (!enough) assert.equal(result.requisito, 3);
  }
});

test("a falha final retoma os juízos válidos do mesmo alvo e invalida alterações seletivamente", async () => {
  const { reviewCheckpoint } = await import("../../src/assist/courseAuthoringProgress.js");
  const unit = exercise();
  const observation = { title: unit.title, response: true, question: unit.response.data.question,
    feedback: ["Retorno geral."], requirements: [{ statement: "Localizar." }] };
  const view = { referencia: "releitura", revisaoPedagogica: { etapa: "confronto" },
    leitura: { trecho: observation.question, origem: "tela" }, alvo: { unidade: 1 },
    auditoriaPedagogica: { units: [{ observation }], basis: { studyUnits: [{ content: unit }], citations: [] } } };
  let job = { id: "j", revision: 13, pair: { model: "m" } };
  let stored;
  const calls = [];
  const run = fault => inspectScreen({ ...options, call: async () => ({ revision: 13, context: view }),
    reuse: reviewCheckpoint(job, ["conta", "curso"], async () => { stored = structuredClone(job); }),
    send: async ({ proximoPasso: { operacao }, comentarios }) => {
      calls.push(operacao);
      if (operacao === "registrar_inspecao") return { confronto: "O texto indica o rumo.", parecer: { outcome: "consistent", verified: true } };
      if (operacao === "conferir_comentarios") return { analise: comentarios.map(({ numero }) => ({ numero, estado: "confere" })) };
      if (operacao === "resolver_sem_recurso") return { conclusao: "Não sei." };
      assert.equal(operacao, "verificar_pratica");
      if (fault) throw Object.assign(new Error("interrupção"), { code: fault });
      return { desempenho: { meta: "aplicar", caso: "aplicacao", antes: observation.question,
        depois: "Retorno geral.", variacao: "Se a placa mudar." } };
    } });
  for (const code of ["provider_structured_output_invalid", "provider_output_incomplete", "timeout"]) {
    await assert.rejects(run(code), { code });
    job = structuredClone(stored);
  }
  assert.equal((await run()).args.parecer.outcome, "consistent");
  assert.equal(calls.filter(op => op === "registrar_inspecao").length, 1);
  assert.equal(calls.filter(op => op === "conferir_comentarios").length, 1);
  assert.equal(calls.filter(op => op === "verificar_pratica").length, 4);
  unit.response.data.options[0].feedback = "Outro retorno.";
  await run();
  assert.equal(calls.filter(op => op === "conferir_comentarios").length, 2);
  job.pair.model = "alternativo";
  await run();
  assert.equal(calls.filter(op => op === "registrar_inspecao").length, 3);
});

test("comentários consultam os apoios do alvo com origem e recuperam a dependência apontada", async () => {
  const { checkFeedback } = await import("../../src/assist/courseAuthoringInspection.js");
  const unit = exercise();
  const cite = (targetTitle, title, exact) => ({ targetTitle, targetKind: "study_unit", links: [
    { source: { title }, anchors: [{ status: "active", humanLocator: "p. 2", selector: { exact } }] }] });
  let n = 0;
  await checkFeedback(unit, [cite(unit.title, "Manual", "Azul"), cite(unit.title, "Ata", "Azul"),
    cite("Antes", "Regras", "Verde"), cite("Distante", "Avulsa", "Outro")], async input => {
    assert.deepEqual(input.origens.slice(0, 2).map(item => item.obra), ["Manual", "Ata"]);
    assert.equal(input.fontes.includes("Outro"), false);
    if (++n === 1) {
      assert.equal(input.fontes.includes("Verde"), false);
      return { consultar: [input.disponiveis.find(item => item.obra === "Regras").numero] };
    }
    assert.ok(input.fontes.includes("Verde"));
    return { analise: input.comentarios.map(({ numero }) => ({ numero, estado: "confere" })) };
  });
  assert.equal(n, 2);
});

test("o desdobramento vincula a identidade anterior só ao primeiro passo e protege o recurso", async () => {
  const { expandTeaching } = await import("../../src/assist/courseAuthoringRevision.js");
  const original = { role: "theory", title: "Comparações", content: [paragraph("Antes."),
    { id: "t", package: "aralearn.resource.table", version: "1.0.0", data: { rows: [["A", "1"]] } }] };
  const application = { ideiasIntroduzidas: [7], ideiasUtilizadas: [5], cobertura: [3], praticas: [],
    explicacoes: [{ ideia: 7, formas: ["contrast", "mechanism"] }] };
  const passages = [{ fonte: 4, local: "p. 1" }];
  const steps = ["mechanism", "contrast"].map((form, i) => ({ titulo: "Parte " + i,
    blocos: [{ texto: "Sequência " + i, passagens: [1] }], explicacoes: [{ ideia: 7, formas: [form] }] }));
  const run = () => expandTeaching(original, application, passages, steps, 3);
  assert.throws(run, /representação/u);
  steps[0].blocos.unshift({ recurso: 2 });
  const [first, second] = run();
  assert.equal(first.unidade, original.title);
  assert.equal(second.unidade, undefined);
  assert.equal(second.posicao, 4);
  assert.deepEqual(first.aplicacaoPedagogica.ideiasIntroduzidas, [7]);
  assert.deepEqual(second.aplicacaoPedagogica.ideiasIntroduzidas, []);
  assert.deepEqual(first.fontes[0].ocorrencias[0], { lugar: "conteudo", recurso: 2, trecho: "Sequência 0" });
  assert.equal(first.conteudo.content[0].id, undefined);
  assert.equal(original.content[1].id, "t");
  steps[0].blocos[1].passagens = [23];
  assert.throws(run, /passagem/u);
});

test("a base comum só aceita premissa localizada na obra indicada e mantém a hipótese distinta", async () => {
  const { teachingBasis } = await import("../../src/assist/courseAuthoringGuide.js");
  const library = ["O relógio adianta.", "O relógio atrasa."].map((trecho, n) =>
    ({ numero: n + 1, trechos: [{ local: "Relatos", trecho }] }));
  const premise = { numero: 2, citacao: "O relógio adianta.", consequencia: "A ordem pode mudar.", limite: "Se não houver ajuste." };
  const request = { pedido: "Use o exemplo fornecido.", mandato: "Sem inventar dados." };
  const run = () => teachingBasis({}, {}, library, context => {
    assert.deepEqual(context.solicitacao, request);
    return { premissas: [premise], passos: ["Comparar"] };
  }, undefined, request);
  await assert.rejects(run(), { code: "invalid_turn" });
  premise.numero = 1;
  assert.equal((await run()).premissas[0].obra, 1);
});

test("uma auditoria somente de leitura verifica cada posição antes de devolver o diagnóstico", async () => {
  const { diagnoseFocus } = await import("../../src/assist/courseAuthoringRevision.js");
  const view = { explicacoes: [{ conteudo: { content: [paragraph("Outra direção.")] } }], studyUnits: [{ studyUnit: exercise() }] };
  const copy = structuredClone(view);
  const trechos = [{ posicao: 0, trecho: "Outra direção." }];
  const run = () => diagnoseFocus(view, "Mapas", "Como está a aula?", {}, () => ({ relato: "Falta explicar a legenda.", trechos }));
  await assert.rejects(run(), { code: "invalid_turn" });
  trechos.push({ posicao: 1, trecho: "O sinal é azul." });
  assert.equal(await run(), "Falta explicar a legenda.");
  assert.deepEqual(view, copy);
});

test("a leitura retém os dados vistos e localiza repetições por coluna mesmo fora da ordem original", async () => {
  const { revisionScreens, rowMatches } = await import("../../src/assist/courseAuthoringRevision.js");
  const table = { package: "aralearn.resource.table", data: { columns: ["Nome", "Cor"],
    rows: [["Verde", "Azul"], ["Anil", "Verde"], ["Amarelo", "Azul"]] } };
  const chapter = { title: "Mapa", content: [table], reconciliation: { previous: "Dado antigo" } };
  const view = { explicacoes: [{ conteudo: chapter }], studyUnits: [{ studyUnit: exercise() }] };
  const x = revisionScreens(view);
  assert.equal(x.capitulo.reconciliation, undefined);
  assert.deepEqual(x.unidades[0].response, exercise().response);
  assert.deepEqual(rowMatches(x.capitulo.content), [
    { bloco: 1, repeticoes: [{ coluna: "Cor", valor: "Azul", linhas: [1, 3] }] }
  ]);
  table.data.rows[0][1] = "Verde";
  assert.deepEqual(rowMatches(x.capitulo.content)[0].repeticoes[0], { coluna: "Cor", valor: "Verde", linhas: [1, 2] });
});

test("uma ressalva junto da base não é descartada nem bloqueia sozinha um exemplo didático", async () => {
  const { teachingBasis } = await import("../../src/assist/courseAuthoringGuide.js");
  const library = [{ numero: 1, trechos: [{ local: "Relatos", trecho: "O relógio adianta." }] }];
  const premissas = [{ numero: 1, citacao: "O relógio adianta.", consequencia: "Pode enganar.", limite: "Se não for ajustado." }];
  const query = async pedido => teachingBasis({}, {}, library, ctx => {
    if (ctx.duvida) {
      assert.equal(ctx.solicitacao.pedido, pedido);
      return pedido === "Ensine" ? { suficiente: true, motivo: "Basta criar um exemplo." } :
        { pendencia: "Falta o horário de chegada real." };
    }
    return { premissas, passos: ["Comparar"], pendencia: "Falta o horário de chegada." };
  }, undefined, { pedido });
  assert.equal((await query("Ensine")).premissas[0].obra, 1);
  assert.equal((await query("Confira a chegada")).pendencia, "Falta o horário de chegada real.");
});

test("a seleção da premissa usa o texto original de uma frase que atravessa duas linhas de PDF", async () => {
  const { teachingBasis } = await import("../../src/assist/courseAuthoringGuide.js");
  const library = [{ numero: 4, trechos: [{ local: "p. 3", trecho: "Começo. A volta depende\nda maré. Fim." }] }];
  const result = await teachingBasis({}, {}, library, ({ trechos }) => {
    assert.equal(trechos[1].texto, "A volta depende\nda maré.");
    return { premissas: [{ numero: 2, consequencia: "O retorno pode atrasar.", limite: "Maré baixa." }],
      passos: ["Observar a água."] };
  });
  assert.deepEqual(result.premissas[0], { obra: 4, local: "p. 3", citacao: "A volta depende\nda maré.",
    consequencia: "O retorno pode atrasar.", limite: "Maré baixa." });
});

test("uma emenda de redação compara o campo com a versão anterior e exige um juízo de sentido", async () => {
  const unidade = "O percurso";
  const job = { correction: "Mapa", request: "Ajuste somente o termo errado.",
    previousChoices: [{ unidade, aplicacao: { ideiasIntroduzidas: [1],
      explicacoes: [{ ideia: 1, formas: ["mechanism"] }], praticas: [] } }] };
  const index = { ideias: ["Interpretar a indicação."], requisitos: [], ordem: [] };
  const text = "A linha assinala o início da trilha.";
  const before = { role: "theory", title: unidade, content: [paragraph("A linha assinala o incio da trilha.")] };
  const conteudo = { ...before, content: [paragraph(text)] };
  const run = answer => previewApplication(job, index, [{ unidade, conteudo }], async prompt => {
    assert.deepEqual(prompt.mudancasConfirmadas, [{ recurso: "p", campo: "text", anterior: before.content[0].data.text, atual: text }]);
    return { trecho: text, motivo: "A indicação deve preservar o sentido da trilha.", ...answer };
  }, before);
  const result = await run({ atendeu: true });
  assert.equal(result.draft.length, 1);
  for (const atendeu of [false, "false", null, undefined]) {
    await assert.rejects(run({ atendeu }), { code: "invalid_turn" });
  }
  assert.equal(result.mudancas[0].anterior, before.content[0].data.text);
  const limit = { capitulo: false, unidades: [unidade] };
  const review = { revisaoPedagogica: { etapa: "confronto" }, referencia: "atual", alvo: { unidade: 1 },
    leitura: { trecho: text }, auditoriaPedagogica: { basis: { studyUnits: [{ position: 1, content: conteudo }] } } };
  const check = (view, visible) => inspectScreen({ ...options, request: job.request, limit, changes: result.mudancas,
    call: async () => ({ revision: 13, context: view }), send: async ctx => {
      assert.deepEqual(ctx.mudancasConfirmadas, visible ? result.mudancas : undefined);
      assert.equal(JSON.stringify(ctx).includes("incio"), visible);
      return { pendencia: "Falta conferir o início." };
    } });
  await check(review, true);
  await check(first, false);
  review.auditoriaPedagogica.basis.studyUnits[0].content = before;
  before.content[0].data.text = "A linha indica o fim da trilha.";
  await check(review, false);
});

test("a seleção sem o recurso só comprova uma pista por transcrição literal e conjunto correto", async () => {
  const unit = exercise();
  unit.content.push({ id: "t", package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["Via", "Sinal"], rows: [["Ponte", "Azul"]] } });
  const check = (texto, escolhas) => readWithoutData(unit, async () =>
    ({ conclusao: "Sul", transcricao: { trecho: texto, escolhas } }));
  const trecho = "O sinal é azul.";
  assert.equal((await check(trecho, ["Sul"])).transcricao, trecho);
  assert.equal((await check("A placa diz sul.", ["Sul"])).transcricao, undefined);
  assert.equal((await check("Sul", ["Sul"])).transcricao, undefined);
  assert.equal((await check(trecho, ["Norte"])).transcricao, undefined);
  unit.response.data.answerIds.push("b");
  assert.equal((await check(trecho, ["Sul"])).transcricao, undefined);
});

test("cada motivo conserva a tela de origem mesmo se a passagem excede o limite do recibo", async () => {
  const { repairUnitTitles, locateFindings } = await import("../../src/assist/courseAuthoringInspection.js");
  const passage = "Uma região mais distante requer um trajeto mais longo. ".repeat(4).trim();
  const units = ["Trajeto", "Decisão"].map((title, index) => ({ parentId: "f",
    content: { title, content: [paragraph(index ? "A viagem dura uma hora." : passage)] } }));
  const result = { outcome: "needs_attention", findings: [{ evidence: [passage] }, { evidence: ["A viagem dura"] }] };
  const basis = { studyUnits: units };
  assert.equal(locateFindings(result, basis).findings[0].evidence, undefined);
  const motivos = locateFindings(result, basis, Infinity).findings;
  assert.deepEqual(repairUnitTitles(units, "f", { motivos, alvo: { unidade: 1 } }), ["Trajeto", "Decisão"]);
});

test("cada tela marcada para emenda precisa mudar, mesmo que outra já tenha mudado", async () => {
  const { checkRepairEffect } = await import("../../src/assist/courseAuthoringInspection.js");
  const saved = ["Origem", "Destino"].map(title => ({ parentId: "f", content: { ...exercise(), title } }));
  const correcoes = saved.map(({ content }) => ({ unidade: content.title, conteudo: structuredClone(content) }));
  const changes = { correcoes };
  const check = required => checkRepairEffect(changes, saved, "f", [{ dimension: "alignment" }], required);
  correcoes[0].conteudo.response.data.question = "Como o caminho foi escolhido?";
  check();
  check(["Origem"]);
  assert.throws(() => check(["Origem", "Destino"]), /Destino/u);
  changes.explicacoes = [{ microssequencia: "Foco" }];
  assert.throws(() => check(["Origem", "Destino"]), /Destino/u);
  correcoes[1].conteudo.response.data.question = "Qual desvio evita o bloqueio?";
  check(["Origem", "Destino"]);
});

test("uma comparação entre enunciados só identifica a emenda autorizada com citações únicas", async () => {
  const { repairUnitTitles } = await import("../../src/assist/courseAuthoringInspection.js");
  const units = ["Antes", "Depois"].map(title => ({ parentId: "f", content: { title, role: "practice",
    response: { data: { question: title + " do atraso, qual a previsão? Confira o horário." } } } }));
  const motivos = [{ dimension: "representation", evidence: units.map(t => t.content.response.data.question.split(" Confira")[0]) }];
  const check = (rows = units, limit = { unidades: ["Antes", "Depois"] }) =>
    repairUnitTitles(rows, "f", { alvo: { consulta: true }, motivos }, limit);
  assert.deepEqual(check(), ["Antes", "Depois"]);
  assert.deepEqual(check([...units, units[0]]), []);
  assert.deepEqual(check(units, { unidades: ["Antes"] }), []);
  assert.deepEqual(check(units, { unidades: ["Antes", "Depois"], somenteRetornos: true }), []);
  motivos[0].evidence.push("Antes");
  assert.deepEqual(check(), []);
  motivos[0].evidence.pop();
  motivos[0].evidence.push("O capítulo deveria mencionar a mudança.");
  assert.deepEqual(check(), []);
});

test("emenda idêntica por igualdade de conteúdo não inicia escrita", async () => {
  const { checkRepairEffect } = await import("../../src/assist/courseAuthoringInspection.js");
  const content = exercise();
  const save = [{ parentId: "f", content }];
  const change = { unidade: content.title, conteudo: { ...content, ...structuredClone(content) } };
  const check = () => checkRepairEffect({ correcoes: [change] }, save, "f");
  assert.throws(check, { code: "invalid_turn" });
  change.fontes = [{ obra: 1 }];
  check();
  assert.throws(() => checkRepairEffect({ correcoes: [change] }, save, "f", [{ dimension: "sufficiency" }]),
    { code: "invalid_turn" });
  delete change.fontes;
  change.conteudo.response.data.options[0].feedback = "Observe o sinal na ponte.";
  check();
});
