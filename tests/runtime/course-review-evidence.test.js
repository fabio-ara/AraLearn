import assert from "node:assert/strict";
import test from "node:test";
import { checkAmendment, traceFinding } from "../../src/assist/courseAuthoringRevision.js";
import { transferCheck, testTransfer } from "../../src/assist/courseAuthoringTransfer.js";
import { advance, reviewCheckpoint } from "../../src/assist/courseAuthoringProgress.js";
import { checkRepairEffect, checkRepairSources, inspectScreen, verifyReread, rereadFocus } from "../../src/assist/courseAuthoringInspection.js";
import { fitCourseContext, fitCourseRequest } from "../../src/assist/courseAuthoringSteps.js";

const paragraph = (text, id = "p") => ({
  id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text }
});

const choiceUnit = () => ({
  title: "Escolha da rota",
  role: "practice",
  content: [paragraph("O quadro registra 12 marcos e 4 pontes.", "p-rota")],
  response: {
    id: "resposta-rota",
    package: "aralearn.response.choice",
    version: "1.0.0",
    data: {
      question: "Qual alternativa usa as 12 marcas e as 4 pontes?",
      selectionMode: "single",
      selectionCriterion: "correct",
      options: [
        { id: "norte", text: "Norte", feedback: "Retorno reservado do norte." },
        { id: "sul", text: "Sul", feedback: "Retorno reservado do sul." },
        { id: "leste", text: "Leste", feedback: "Retorno reservado do leste." }
      ],
      answerIds: ["sul"]
    }
  },
  feedback: [paragraph("Retorno geral reservado.", "feedback-rota")]
});

test("traceFinding vincula a decisão a cada tela original e limita o escopo da correção", async () => {
  const regra = "A regra da maré informa que o sinal sobe após seis horas.";
  const condicao = "Com vento forte, o sinal pode atrasar.";
  const view = {
    explicacoes: [{
      conteudo: {
        title: "Explicação sintética",
        content: [paragraph(regra, "explicacao")],
        reconciliation: { memorando: "não enviar este registro" }
      }
    }],
    studyUnits: [
      {
        studyUnit: {
          id: "u-1",
          position: 1,
          role: "theory",
          title: "Leitura da maré",
          content: [paragraph(regra, "leitura")],
          response: null,
          feedback: [],
          anotacaoPrivada: "não enviar esta anotação"
        }
      },
      {
        studyUnit: {
          id: "u-2",
          position: 2,
          role: "practice",
          title: "Aplicação da maré",
          content: [paragraph(condicao, "condicao")],
          response: {
            package: "aralearn.response.choice",
            version: "1.0.0",
            data: { question: "O prazo sempre é de seis horas?", options: [], answerIds: [] }
          },
          feedback: [paragraph("Compare o prazo com a condição observada.", "retorno")]
        }
      }
    ]
  };
  const repair = {
    motivos: [{ dimension: "evidence", reason: "A regra ignora a condição de vento.", evidence: [regra] }],
    apoios: [{ obra: "Manual sintético", local: "capítulo 2", trecho: "O vento altera o prazo." }]
  };
  const request = { pedido: "Delimite a correção desta regra.", mandato: "Preserve os usos válidos." };
  const answer = {
    premissa: "A regra foi apresentada como universal.",
    contraprova: "Com vento forte, o prazo observado aumenta.",
    telas: [
      { numero: 0, trecho: regra, efeito: "corrigir", motivo: "Falta a condição de vento na origem." },
      { numero: 1, trecho: "Leitura da maré", efeito: "preservar", motivo: "A retomada é independente." },
      { numero: 2, trecho: condicao, efeito: "corrigir", motivo: "A prática precisa explicitar o novo prazo." }
    ]
  };
  let sent;
  const result = await traceFinding(view, repair, request, async query => {
    sent = query;
    return structuredClone(answer);
  });

  assert.equal(sent.proximoPasso.operacao, "rastrear_premissa");
  assert.deepEqual(sent.telas.map(item => item.numero), [0, 1, 2]);
  assert.deepEqual(sent.achados, repair.motivos);
  assert.deepEqual(sent.fontes, repair.apoios);
  assert.equal(JSON.stringify(sent).includes("não enviar"), false);
  assert.deepEqual(result.alterar, {
    capitulo: true,
    unidades: ["Aplicação da maré"],
    estrutura: true
  });
  assert.deepEqual(result.usos.map(item => [item.numero, item.titulo]), [
    [0, "Explicação sintética"],
    [2, "Aplicação da maré"]
  ]);

  const misplaced = structuredClone(answer);
  misplaced.telas[0].trecho = condicao;
  await assert.rejects(() => traceFinding(view, repair, request, async () => misplaced),
    { code: "invalid_turn" });

  const partial = structuredClone(misplaced);
  partial.telas.pop();
  const lookups = [];
  const complete = await traceFinding(view, repair, request, async query => {
    lookups.push(query);
    if (!query.revisar) return partial;
    assert.deepEqual(query.telas.map(t => t.numero), [0, 2]);
    assert.equal(query.premissa, answer.premissa);
    assert.equal(query.contraprova, answer.contraprova);
    assert.equal(query.revisar[0].efeito, "corrigir");
    assert.equal(query.revisar[1].efeito, undefined);
    return { telas: [answer.telas[2], answer.telas[0]] };
  });
  assert.equal(lookups.length, 2);
  assert.deepEqual(complete, result);

  const unchanged = { ...answer.telas[1], trecho: "outra tela" };
  for (const replacement of [
    [], [unchanged], [answer.telas[1], answer.telas[1]], [answer.telas[0]],
    [{ ...answer.telas[1], efeito: "corrigir" }]
  ]) {
    await assert.rejects(traceFinding(view, repair, request, async query => query.revisar
      ? { telas: replacement }
      : { ...answer, telas: [answer.telas[0], unchanged, answer.telas[2]] }),
    { code: "invalid_turn", checkOnly: true });
  }
  const stop = { pendencia: "Não há medida para a comparação." };
  assert.deepEqual(await traceFinding(view, repair, request, async query => query.revisar ? stop : partial), stop);
  const summary = await traceFinding(view, repair, request, async query => query.revisar
    ? { premissa: "Diferente", contraprova: answer.contraprova }
    : { ...answer, contraprova: { caso: answer.contraprova } });
  assert.deepEqual(summary, result);

  for (const code of ["assistance_input_too_large", "provider_output_incomplete"]) {
    const groups = [];
    assert.deepEqual(await traceFinding(view, repair, request, async query => {
      const numbers = query.telas.map(t => t.numero);
      groups.push(numbers);
      if (numbers.length === 3) throw Object.assign(new Error("Limite de tamanho"), { code });
      if (!numbers.includes(0)) {
        assert.equal(query.premissa, answer.premissa);
        assert.equal(query.contraprova, answer.contraprova);
      }
      return { ...answer, telas: numbers.map(n => answer.telas[n]) };
    }), result);
    assert.deepEqual(groups, [[0, 1, 2], [0, 1], [2]]);
  }

  const preserved = structuredClone(answer);
  preserved.telas.forEach(item => { item.efeito = "preservar"; });
  assert.match((await traceFinding(view, repair, request, async () => preserved)).pendencia,
    /não confirmou o reparo/u);

  const uncertain = structuredClone(answer);
  uncertain.telas[2] = { ...uncertain.telas[2], efeito: "incerto", motivo: "Falta a medição do vento." };
  assert.deepEqual(await traceFinding(view, repair, request, async () => uncertain),
    { pendencia: "Falta a medição do vento." });
});

test("transferCheck entrega um teste cego com alternativas sem chave nem comentários", () => {
  const unit = choiceUnit();
  const chapter = {
    title: "Exemplo sintético",
    content: [paragraph("O quadro registra 12 marcos e 4 pontes.", "exemplo")]
  };
  const query = transferCheck(unit, chapter, [], { pedido: "Procure um atalho antes da tentativa." });
  assert.ok(query);
  assert.equal(query.proximoPasso.operacao, "testar_transferencia");
  assert.deepEqual(query.exemplos.map(item => item.titulo), ["Exemplo sintético"]);
  assert.deepEqual(query.alternativas, ["Leste", "Norte", "Sul"]);
  assert.equal(query.pista, undefined);
  const serialized = JSON.stringify(query);
  assert.equal(serialized.includes("answerIds"), false);
  assert.equal(serialized.includes("Retorno reservado"), false);
  assert.equal(serialized.includes("Retorno geral reservado"), false);

  const poucoComum = { title: "Outro exemplo", content: [paragraph("O quadro registra 12 marcos.", "outro")] };
  assert.equal(transferCheck(unit, poucoComum, [], { pedido: "Procure um atalho." }), undefined);
});

test("a comparação ignora IDs e números de rótulos e não desmembra uma data em várias medidas", () => {
  const unit = choiceUnit();
  const chapter = { title: "Jardim", content: [paragraph("Dia 12/04/2025, 5 canteiros.")] };
  unit.content[0].data.text = "Dia 12/04/2025, confira T5.";
  unit.response.data.question = "Qual rota?";
  assert.equal(transferCheck(unit, chapter, [], "Exercite"), undefined);
  unit.content[0].data.text = "Dia 12/04/2025, havia 5 canteiros.";
  assert.deepEqual(transferCheck(unit, chapter, [], "Exercite").exemplos[0].comuns, ["12/04/2025", "5"]);
  const hidden = { content: [{ data: { segments: [{ id: "5", text: "Dia 12/04/2025." }], targetIds: ["5"] } }] };
  assert.equal(transferCheck(unit, hidden, [], ""), undefined);
  unit.content[0].data.text = "Dia 12 de junho de 2027, 3 pontos.";
  assert.equal(transferCheck(unit, { content: [paragraph("Dia 12 de abril de 2027, 1 ponto.")] }, [], ""), undefined);
});

test("a transferência confere o conjunto exato sem instruções de conversa e sem revelar a chave", async () => {
  const unit = choiceUnit();
  const data = unit.response.data;
  data.selectionMode = "multiple";
  data.answerIds = ["leste", "sul"];
  const trecho = "Com 12 marcos e 4 pontes restam Leste e Sul.";
  const chapter = { content: [paragraph(trecho)] };
  const query = transferCheck(unit, chapter, [], "Uma tarefa nova");
  assert.deepEqual(query.alternativas, ["Leste", "Norte", "Sul"]);
  assert.match(query.tarefa, /Seleção múltipla/u);
  const reply = { tipo: "resolvido", trecho, motivo: "São os mesmos dados.", variacao: "Mais uma ponte." };
  const check = escolhas => testTransfer(unit, query, async (request, system) => {
    assert.equal(request, query);
    assert.match(system, /sem ação/u);
    assert.doesNotMatch(system, /"acao"|propor|operar/u);
    return { ...reply, escolhas };
  });
  assert.equal((await check([3, 1])).trecho, trecho);
  assert.deepEqual(await check([1]), { ok: true });
  assert.deepEqual(await check([3, 2]), { ok: true });
  for (const indices of [[1, 1], [0], [4], ["1"], [], null]) {
    await assert.rejects(check(indices), { code: "invalid_turn" });
  }
  data.options.reverse();
  data.answerIds = ["norte"];
  assert.deepEqual(transferCheck(unit, chapter, [], "Uma tarefa nova"), query);
  assert.deepEqual(await check([3, 1]), { ok: true });
  await assert.rejects(testTransfer(unit, query, async () => ({ acao: "guia", tipo: "sem_atalho" })), { code: "invalid_turn" });
});

test("a escolha única é localizada na ordem da leitura e exige uma posição", async () => {
  const unit = choiceUnit();
  const trecho = "12 marcos e 4 pontes levam ao Sul.";
  const query = transferCheck(unit, { content: [paragraph(trecho)] }, [], "");
  const send = escolhas => async () => ({ tipo: "resolvido", escolhas, trecho, motivo: "Mesmo caso.", variacao: "Outra ponte." });
  assert.equal((await testTransfer(unit, query, send([3]))).trecho, trecho);
  assert.deepEqual(await testTransfer(unit, query, send([2])), { ok: true });
  await assert.rejects(testTransfer(unit, query, send([2, 3])), { code: "invalid_turn" });
});

test("testTransfer aceita uma passagem literal e exige demonstração completa", async () => {
  const unit = choiceUnit();
  const chapter = { title: "Exemplo sintético", content: [paragraph("O quadro registra 12 marcos e 4 pontes.", "exemplo")] };
  const query = transferCheck(unit, chapter, [], { pedido: "Procure um atalho." });

  assert.deepEqual(await testTransfer(unit, query, async () => ({ tipo: "sem_atalho" })), { ok: true });

  const literal = await testTransfer(unit, query, async () => ({
    tipo: "resolvido",
    escolha: "Sul",
    motivo: "O exemplo já usa os mesmos marcos e pontes.",
    variacao: "Com outros marcos, a direção mudaria.",
    trecho: "O quadro registra 12 marcos e 4 pontes."
  }));
  assert.match(literal.problema, /exemplo já resolve a mesma tarefa/u);
  assert.equal(literal.trecho, "O quadro registra 12 marcos e 4 pontes.");

  await assert.rejects(() => testTransfer(unit, query, async () => ({
    tipo: "resolvido",
    escolha: "Sul",
    motivo: "O exemplo resolve.",
    trecho: "O quadro registra 12 marcos e 4 pontes."
  })), { code: "invalid_turn" });

  await assert.rejects(() => testTransfer(unit, query, async () => ({
    tipo: "pista",
    escolha: "Sul",
    motivo: "A distribuição sugere a chave.",
    variacao: "Mudar os dados exigiria outra escolha."
  })), { code: "invalid_turn" });
});

test("testTransfer não aceita nome de campo como passagem literal do exemplo", async () => {
  const unit = choiceUnit();
  const chapter = { title: "Exemplo sintético", content: [paragraph("O quadro registra 12 marcos e 4 pontes.", "exemplo")] };
  const query = transferCheck(unit, chapter, [], { pedido: "Procure um atalho." });
  await assert.rejects(() => testTransfer(unit, query, async () => ({
    tipo: "resolvido",
    escolha: "Sul",
    motivo: "O exemplo resolve.",
    variacao: "Com outro valor, a resposta mudaria.",
    trecho: "text"
  })), { code: "invalid_turn" });
});

test("reviewCheckpoint reusa controles isolados e expira juízos quando a revisão muda", async () => {
  const job = { id: "job-sintetico", revision: 7, pair: { model: "modelo-sintetico" } };
  let saves = 0;
  const reuse = reviewCheckpoint(job, ["curso-sintetico"], async () => { saves++; });
  let controls = 0;
  let judgments = 0;

  const first = await reuse("controle", [{ texto: "quadro sintético" }], async () => {
    controls++;
    return { ok: true, detalhe: { valor: 1 } };
  });
  first.detalhe.valor = 99;
  const cloned = await reuse("controle", [{ texto: "quadro sintético" }], async () => {
    throw new Error("não deveria reavaliar o controle");
  });
  assert.deepEqual(cloned, { ok: true, detalhe: { valor: 1 } });
  assert.equal(saves, 1);

  const judgment = await reuse("confronto", [{ alvo: "prática" }], async () => {
    judgments++;
    return { parecer: "consistente" };
  });
  assert.deepEqual(judgment, { parecer: "consistente" });
  job.revision = 8;
  assert.deepEqual(await reuse("confronto", [{ alvo: "prática" }], async () => {
    judgments++;
    return { parecer: "reavaliado" };
  }), { parecer: "reavaliado" });
  assert.equal(judgments, 2);
  assert.equal(controls, 1);

  let pendingCalls = 0;
  const pending = async () => ({ pendencia: `aguardando ${++pendingCalls}` });
  await reuse("confronto", [{ alvo: "pendência" }], pending);
  await reuse("confronto", [{ alvo: "pendência" }], pending);
  assert.equal(pendingCalls, 2);

  let failures = 0;
  const fail = async () => { failures++; throw Object.assign(new Error("interrupção local"), { code: "timeout" }); };
  await assert.rejects(() => reuse("controle", [{ texto: "falha" }], fail), { code: "timeout" });
  await assert.rejects(() => reuse("controle", [{ texto: "falha" }], fail), { code: "timeout" });
  assert.equal(failures, 2);

  advance(job);
  assert.ok(job.controls && Object.keys(job.controls).length >= 1);
  assert.equal(job.progress.verified, undefined);
  await reuse("controle", [{ texto: "quadro sintético" }], async () => {
    throw new Error("o controle sobreviveu ao recibo");
  });
  assert.equal(controls, 1);
});

const tableBlock = () => ({
  id: "tabela-placas",
  package: "aralearn.resource.table",
  version: "1.0.0",
  data: {
    title: "Quadro de placas",
    legend: "Cada linha associa uma cor a uma direção.",
    columns: ["Cor", "Direção"],
    rows: [["Azul", "Sul"], ["Verde", "Norte"]]
  }
});

const reuseUnit = () => ({
  title: "Leitura da placa",
  role: "practice",
  content: [
    paragraph("As placas usam cores e a legenda liga cada cor a uma direção.", "placas-texto"),
    tableBlock()
  ],
  response: {
    id: "resposta-placa",
    package: "aralearn.response.choice",
    version: "1.0.0",
    data: {
      question: "Qual direção corresponde à placa azul?",
      selectionMode: "single",
      selectionCriterion: "correct",
      options: [
        { id: "sul", text: "Sul", feedback: "Retorno da alternativa azul." },
        { id: "norte", text: "Norte", feedback: "Retorno da alternativa verde." }
      ],
      answerIds: ["sul"]
    }
  },
  feedback: [paragraph("A legenda associa azul ao sul.", "retorno-placa")]
});

test("controles de inspeção sobrevivem só enquanto a revisão mantém suas entradas", async () => {
  const unit = reuseUnit();
  const job = { id: "job-inspecao", revision: 13, pair: { model: "modelo-sintetico" } };
  const calls = { registrar_inspecao: 0, conferir_comentarios: 0, resolver_sem_recurso: 0, verificar_pratica: 0 };
  let saves = 0;
  const reuse = reviewCheckpoint(job, ["conta-sintetica", "curso-sintetico"], async () => { saves++; });
  const question = unit.response.data.question;
  const retorno = "A legenda associa azul ao sul.";
  const observation = () => ({
    title: unit.title,
    response: true,
    question,
    feedback: [retorno],
    requirements: [{ statement: "Aplicar a legenda para escolher a direção." }]
  });
  const view = () => ({
    referencia: "referencia-sintetica",
    revisaoPedagogica: { etapa: "confronto" },
    leitura: { trecho: question, interpretacao: "Sul", premissa: "A legenda liga azul a sul.", origem: "tela" },
    alvo: { unidade: 1 },
    auditoriaPedagogica: {
      units: [{ observation: observation() }],
      basis: {
        studyUnits: [{ content: structuredClone(unit) }],
        citations: [],
        microsequence: {
          title: "Foco sintético",
          goal: "Interpretar uma legenda.",
          explanation: {
            title: "Explicação sintética",
            content: [paragraph("As placas usam cores e a legenda informa a direção.", "explicacao")]
          }
        }
      }
    }
  });
  const send = async ({ proximoPasso: { operacao }, comentarios }) => {
    calls[operacao]++;
    if (operacao === "registrar_inspecao") {
      return { confronto: "A legenda sustenta a direção indicada.", parecer: { outcome: "consistent", verified: true } };
    }
    if (operacao === "conferir_comentarios") {
      return { analise: comentarios.map(({ numero }) => ({ numero, estado: "confere" })) };
    }
    if (operacao === "resolver_sem_recurso") {
      return { conclusao: "Sem o quadro não é possível decidir.", pistas: [] };
    }
    assert.equal(operacao, "verificar_pratica");
    return {
      desempenho: {
        meta: "aplicar",
        caso: "aplicacao",
        antes: question,
        depois: retorno,
        variacao: "Com outra cor, a direção acompanha a legenda."
      }
    };
  };
  const run = revision => inspectScreen({
    call: async () => ({ revision, context: view() }),
    envelope: { revision, courseId: "curso-sintetico" },
    guard: () => {},
    target: "Foco sintético",
    guidance: { operations: [{ name: "registrar_inspecao", inputSchema: {} }], guides: [] },
    reuse,
    send
  });

  const first = await run(13);
  assert.equal(first.args.parecer.outcome, "consistent");
  assert.deepEqual(calls, { registrar_inspecao: 1, conferir_comentarios: 1, resolver_sem_recurso: 1, verificar_pratica: 1 });
  assert.equal(saves, 3);

  job.revision = 14;
  advance(job);
  assert.ok(job.controls && Object.keys(job.controls).length >= 2);
  assert.equal(job.progress.verified, undefined);
  await run(14);
  assert.deepEqual(calls, { registrar_inspecao: 2, conferir_comentarios: 1, resolver_sem_recurso: 1, verificar_pratica: 2 });

  unit.feedback[0].data.text = "O retorno foi reescrito.";
  job.revision = 15;
  advance(job);
  await run(15);
  assert.deepEqual(calls, { registrar_inspecao: 3, conferir_comentarios: 2, resolver_sem_recurso: 2, verificar_pratica: 3 });
});

test("a revisão distingue escrita pessoal de entrega sem transformar seleção em prova da redação", async () => {
  const unit = reuseUnit();
  const before = "Anote sua justificativa no caderno antes de ver as alternativas.";
  const after = "Confira se identificou a cor da seta e explicou a regra da legenda.";
  const statement = "Formular uma justificativa por escrito para a direção escolhida.";
  unit.content.push(paragraph(before, "instrucao"));
  unit.feedback[0].data.text = after;
  const observation = { title: unit.title, response: true, question: unit.response.data.question,
    studentContent: [{ text: before }], requirements: [{ statement }], feedback: [after] };
  const view = { referencia: "ref", revisaoPedagogica: { etapa: "confronto" },
    leitura: { trecho: before, interpretacao: "Rumo sul", premissa: "A cor da seta", origem: "tela" },
    alvo: { unidade: 1 }, auditoriaPedagogica: { units: [{ observation }], basis: {
      studyUnits: [{ content: unit }], citations: []
    } } };
  const asked = "Vou escrever no caderno e comparar minha justificativa por conta própria.";
  const earlier = "Quero entregar o texto pela plataforma.";
  const accept = { role: "assistant", text: "Uma proposta de atividade", decision: "Aceita" };
  const history = [{ role: "user", text: earlier }, accept,
    { role: "user", text: asked, files: ["foto-privada.png"] }, accept,
    { role: "user", text: "Proposta descartada" }, { ...accept, decision: "Recusada" },
    { role: "user", text: "Revise a outra questão." }, accept];
  const intention = { registro: "pessoal", numero: 2, trecho: asked, motivo: "O aluno autorizou a autocorreção.",
    antes: before, depois: after };
  const evidence = { meta: "registrarTexto", caso: "aplicacao", variacao: "Com uma legenda diferente, o rumo pode mudar." };
  const testRun = (decision, inline = false) => inspectScreen({
    call: async () => ({ revision: 5, context: structuredClone(view) }),
    envelope: { revision: 5, courseId: "curso" }, guard: () => {}, target: "Caminho", history,
    guidance: { operations: [{ name: "registrar_inspecao", inputSchema: {} }], guides: [] },
    limit: { unidades: ["Outra prática"] },
    send: async query => {
      const op = query.proximoPasso.operacao;
      if (op === "conferir_registro") {
        assert.deepEqual(query.consulta.pedidos.map(p => p.texto), [earlier, asked, "Revise a outra questão."]);
        assert.deepEqual(query.consulta.requisitos, [{ statement }]);
        assert.doesNotMatch(JSON.stringify(query), /foto-privada|descartada|Uma proposta/u);
        return decision;
      }
      assert.equal(JSON.stringify(query).includes(asked), false);
      if (op === "registrar_inspecao") return { confronto: "O percurso usa a legenda.",
        parecer: { outcome: "consistent", verified: true }, ...(inline && { desempenho: evidence }) };
      if (op === "conferir_comentarios") return { analise: query.comentarios.map(({ numero }) => ({ numero, estado: "confere" })) };
      if (op === "resolver_sem_recurso") return { conclusao: "Falta o quadro.", pistas: [] };
      assert.equal(op, "verificar_pratica");
      return { desempenho: evidence };
    }
  });
  for (const inline of [true, false]) {
    assert.equal((await testRun(intention, inline)).args.parecer.outcome, "consistent");
    for (const registro of ["exigido", "insuficiente", "incerto"]) {
      const result = await testRun({ registro, motivo: "Falta conferir o texto." }, inline);
      assert.deepEqual(result, { stage: "pendencia", text: "Falta conferir o texto." });
    }
    assert.equal((await testRun({ ...intention, depois: "Citação inventada." }, inline)).stage, "incompleta");
    await assert.rejects(testRun({ ...intention, numero: 1 }, inline), { code: "invalid_turn" });
  }
});

test("revisão invalida citação removida e não aceita reenvio idêntico como reparo", () => {
  const citation = [{
    tipo: "study_unit",
    alvo: "Unidade sintética",
    vinculos: [{ ocorrencias: ["A placa azul indica o sul."] }]
  }];
  const changed = {
    unidade: "Unidade sintética",
    conteudo: { title: "Unidade sintética", content: [paragraph("O texto foi reescrito.", "novo")] }
  };
  assert.throws(() => checkRepairSources(citation, { correcoes: [changed] }), { code: "invalid_turn" });
  changed.fontes = [{ obra: "Manual sintético", ancoras: ["página 4"] }];
  checkRepairSources(citation, { correcoes: [changed] });
  delete changed.fontes;

  const saved = [{ parentId: "foco-sintetico", content: choiceUnit() }];
  const findings = [{ dimension: "evidence", reason: "A evidência precisa ser ajustada." }];
  const unchanged = { unidade: saved[0].content.title, conteudo: structuredClone(saved[0].content) };
  assert.throws(() => checkRepairEffect({ correcoes: [unchanged] }, saved, "foco-sintetico", findings,
    [saved[0].content.title]), { code: "invalid_turn" });
  const corrected = structuredClone(unchanged);
  corrected.conteudo.response.data.options[0].feedback = "Retorno sintético revisado.";
  checkRepairEffect({ correcoes: [corrected] }, saved, "foco-sintetico", findings, [saved[0].content.title]);
});

test("checkRepairSources não confunde chave de campo com ocorrência citada", () => {
  const citation = [{
    tipo: "study_unit",
    alvo: "Unidade sintética",
    vinculos: [{ ocorrencias: ["data"] }]
  }];
  const changes = {
    correcoes: [{
      unidade: "Unidade sintética",
      conteudo: { title: "Unidade sintética", content: [paragraph("O registro foi substituído.", "novo")] }
    }]
  };
  assert.throws(() => checkRepairSources(citation, changes), { code: "invalid_turn" });
});

test("uma ressalva nova ainda exige confirmar os exemplos derivados antes da gravação", async () => {
  const stale = "uma ficha preenchida garante a participação no passeio.";
  const fixed = "uma ficha preenchida permite solicitar a inscrição no passeio.";
  const changes = { explicacoes: [{ microssequencia: "Passeio", conteudo: { title: "Inscrição", content: [
    paragraph("A seleção depende das vagas disponíveis."), paragraph("Logo, " + stale, "exemplo")
  ] } }] };
  const repair = { premissa: "O formulário é condição suficiente?", contraprova: "A turma já está cheia." };
  const review = async query => {
    assert.equal(query.proximoPasso.operacao, "conferir_emenda");
    assert.equal(query.caso, repair.contraprova);
    const text = query.telas[0].content[1].data.text;
    const wrong = text.includes(stale);
    return { premissa: "A inscrição exige a ficha.", contraprova: "Sem vagas, a solicitação aguarda.",
      telas: [{ numero: 0, trecho: wrong ? "Uma" + stale.slice(3) : fixed,
        efeito: wrong ? "corrigir" : "preservar", motivo: wrong ? "O exemplo promete a vaga." : "Ainda depende de vaga." }] };
  };
  await assert.rejects(checkAmendment(changes, repair, "Ensine a regra.", review),
    error => error.code === "invalid_turn" && error.message.includes(stale) &&
      error.amendmentTargets?.length === 1 && error.amendmentTargets[0] === "Passeio");
  changes.explicacoes[0].conteudo.content[1].data.text = "Logo, " + fixed;
  await checkAmendment(changes, repair, "Ensine a regra.", review);
});

test("a releitura de um campo perdido exige nova evidência compatível sem refazer o pedido", async () => {
  const unit = { ...choiceUnit(), id: "u" };
  const view = { explicacoes: [{ conteudo: { content: [paragraph("Um caminho no mapa.")] } }],
    studyUnits: [{ studyUnit: unit }] };
  const read = { decisao: "corrigir", motivo: "Falta justificar o desvio.", capitulo: "Um caminho no mapa.",
    alterar: { corrigirExplicacao: false, posicoes: [1], estrutura: false },
    unidades: [{ trecho: "O quadro registra", pergunta: "Qual alternativa usa", retorno: "Um caminho no mapa." }] };
  const run = async (fresh, first = { reler: true }) => {
    let calls = 0;
    const copy = structuredClone(read);
    const change = await verifyReread(view, copy, ["u"], async ctx => {
      assert.equal(ctx.posicao, 1);
      assert.equal(ctx.campo, "retorno");
      assert.ok(ctx.passagens.includes("Retorno reservado do sul."));
      assert.ok(!ctx.passagens.includes("Norte"));
      if (++calls === 1) return first;
      assert.equal(calls, 2);
      assert.equal(ctx.proximoPasso.operacao, "reler_campo");
      assert.equal(ctx.passagemProposta, undefined);
      assert.equal(ctx.pedido, "Confira o desvio.");
      assert.equal(ctx.motivo, read.motivo);
      return fresh;
    }, "Confira o desvio.");
    assert.equal(calls, 2);
    assert.equal(copy.unidades[0].retorno, fresh.trecho);
    assert.deepEqual(copy.alterar, read.alterar);
    assert.deepEqual(change, { capitulo: false, unidades: [unit.title], estrutura: false });
  };
  const yes = { compativel: true, trecho: "Retorno reservado do sul." };
  await run(yes);
  await run(yes, { trecho: "Texto de outra tela." });
  for (const no of [{ ...yes, pendencia: "Há contradição." }, { ...yes, compativel: false }, { ...yes, reler: true },
    { trecho: yes.trecho }, { ...yes, trecho: "Um caminho no mapa." }, { ...yes, trecho: "O quadro registra" },
    { ...yes, trecho: "Retorno reservado" }, { ...yes, trecho: "Norte" }]) {
    await assert.rejects(run(no), { code: "invalid_turn" });
  }
});

test("a releitura mantém a tela intermediária com as citações e mede as aspas no transporte", async () => {
  const unit = choiceUnit();
  const context = { etapa: "revisao", proximoPasso: { operacao: "reler" },
    capitulo: { content: [paragraph("As referências de caminho.")] },
    unidades: Array.from({ length: 7 }, (_, i) => ({ ...unit, title: "Rota " + i,
      content: Array.from({ length: 14 }, (_, j) => paragraph("Marco " + i + " à esquerda. " + "á".repeat(960), "p" + j)) })) };
  const system = "Releia cada tela.";
  const limit = 224 * 1024;
  const old = fitCourseContext(context);
  assert.ok(old.unidades.length < context.unidades.length);
  let calls = 0;
  await rereadFocus({ limit, send: (input, prompt) => {
    calls++;
    assert.equal(prompt, system);
    assert.equal(fitCourseRequest(input, prompt, limit), context);
  } }, context, system);
  assert.equal(calls, 1);
  const escaped = { ...context, pedido: '"'.repeat(13000) };
  assert.throws(() => fitCourseRequest(escaped, system, limit), { code: "assistance_input_too_large" });
});

test("a revisão grande confronta as telas distantes, preserva citações e conserva todos os alvos", async () => {
  const limit = 224 * 1024;
  const batch = Array.from({ length: 6 }, (_, i) => ({ ...choiceUnit(), id: "u" + i,
    title: "Rota " + i, content: Array.from({ length: 20 }, (_, j) => paragraph("Marco " + i + " à esquerda. " + "á".repeat(1100), "p" + j)) }));
  const chapter = { title: "Caminhos", content: [paragraph("A trilha começa aqui.")] };
  const context = { etapa: "revisao", proximoPasso: { operacao: "reler" }, capitulo: chapter, unidades: batch };
  const job = { id: "um", revision: 8 };
  const reuse = reviewCheckpoint(job, ["conversa", "curso"], async () => {});
  const seen = [];
  const run = (positions, fault) => rereadFocus({ limit, reuse, send(input, prompt) {
    assert.equal(fitCourseRequest(input, prompt, limit), input);
    if (input.proximoPasso.operacao === "reunir_releitura") {
      return { decisao: "corrigir", motivo: "Falta o marco.", alterar: { corrigirExplicacao: false, posicoes: positions } };
    }
    const units = input.partes.flatMap(p => p.unidade ? [p.unidade] : []);
    const numbers = units.map(u => u.posicao);
    seen.push(numbers);
    return { motivo: "Conferi os marcos.", corrigir: fault === "fora" ? [7] : numbers.filter(n => n === 4),
      capitulo: "A trilha começa", unidades: units.map(u => ({
        trecho: "Marco " + (u.posicao - 1) + " à esquerda.", pergunta: "Qual alternativa usa",
        retorno: fault === "falso" ? "Sul" : "Retorno reservado do sul." })) };
  } }, context, "Leia a aula.");
  for (const fault of ["fora", "falso"]) await assert.rejects(run([4], fault), { code: "invalid_turn" });
  await assert.rejects(run([]), { code: "invalid_turn" });
  const count = seen.length;
  const answer = await run([4]);
  assert.equal(seen.length, count);
  assert.ok(seen.some(nums => nums.includes(1) && nums.includes(6)));
  assert.deepEqual(answer.unidades.map(t => t.trecho), batch.map((_, i) => "Marco " + i + " à esquerda."));
  const change = await verifyReread({ explicacoes: [{ conteudo: chapter }],
    studyUnits: batch.map(studyUnit => ({ studyUnit })) }, answer, batch.map(u => u.id), assert.fail);
  assert.deepEqual(change.unidades, [batch[3].title]);
});

test("a prova de escrita identifica campos inteiros sem misturar instrução, alternativa e comentário", async () => {
  const { checkPractice, checkWriting } = await import("../../src/assist/courseAuthoringInspection.js");
  const instruction = "Escreva o roteiro em seu caderno antes de escolher uma opção.";
  const check = "Verifique se indicou o destino e justificou o caminho pela legenda.";
  const decision = "Vou escrever no caderno e conferir a resposta.";
  const history = [{ role: "user", text: decision }, { role: "assistant", decision: "Aceita" }];
  const observation = { title: "Roteiros", response: true, question: "Qual percurso se aplica?",
    studentContent: [{ text: instruction }, { text: "O mapa tem quatro caminhos." }],
    alternatives: [{ text: "Caminho vermelho.", feedback: check }], feedback: ["Confira sua anotação.", check] };
  const ev = { meta: "registrarTexto", caso: "aplicacao", variacao: "Com outra legenda, o caminho muda." };
  const proof = { registro: "pessoal", numero: 1, trecho: decision, motivo: "Escrita para autocorreção." };
  const run = (overrides = {}, input = ev) => checkWriting(input, observation, [], history, async query => {
    const data = query.consulta;
    return { ...proof, campoAntes: data.antes.conteudo[0].campo, campoDepois: data.depois[1].campo, ...overrides };
  });
  const received = await run();
  assert.equal(received.antes, instruction);
  assert.equal(received.depois, check);
  assert.equal(received.variacao, ev.variacao);
  assert.equal(checkPractice(observation, received, true), undefined);
  assert.equal(checkPractice(observation, await run({ campoDepois: "D3" }), true), undefined);
  for (const invalid of [{ campoAntes: "D1" }, { campoDepois: "A2" }, { campoDepois: ["D2", "D3"] },
    { campoDepois: "D4", depois: check }, { campoAntes: null }, { campoDepois: "Caminho vermelho." }]) {
    assert.ok(checkPractice(observation, await run(invalid), true));
  }
  assert.ok(checkPractice(observation, await run({}, { ...ev, variacao: "" }), true));
  await assert.rejects(run({ trecho: "Nunca confirmado." }), { code: "invalid_turn" });
});
