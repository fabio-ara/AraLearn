import test from "node:test";
import assert from "node:assert/strict";
import {
  checkPractice,
  checkReapplication,
  locateReading,
  locatePremise,
  localizeReport,
  refineApplications
} from "../../src/assist/courseAuthoringInspection.js";
import { relocateRepair } from "../../src/assist/courseRepairSources.js";

const paragraph = (text, id = "texto-1") => ({
  id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text }
});

const choiceResponse = (question = "Qual cor vem primeiro?") => ({
  id: "resposta-inventada",
  package: "aralearn.response.choice",
  version: "1.0.0",
  data: {
    question,
    selectionMode: "single",
    selectionCriterion: "correct",
    answerIds: ["a"],
    options: [
      { id: "a", text: "Azul inventado", feedback: "A primeira alternativa é a prevista." },
      { id: "b", text: "Verde inventado", feedback: "A segunda alternativa troca a condição." }
    ]
  }
});

function refinementProposal() {
  return [
    {
      unidade: "Unidade A",
      modo: "mixed",
      ideiasIntroduzidas: [1],
      ideiasUtilizadas: [2],
      explicacoes: [{ ideia: 1, formas: ["plain_definition"] }],
      praticas: [
        { requisito: 1, oportunidade: "a".repeat(243), dadosInventados: { caso: "A", preservar: true } },
        { requisito: 2, oportunidade: "b".repeat(242), dadosInventados: { caso: "B", preservar: ["x", "y"] } }
      ],
      cobertura: [1],
      decisaoInventada: "manter as demais decisões de A"
    },
    {
      unidade: "Unidade B",
      modo: "expository",
      ideiasIntroduzidas: [3],
      ideiasUtilizadas: [],
      explicacoes: [{ ideia: 3, formas: ["worked_example"] }],
      praticas: [],
      cobertura: [],
      decisaoInventada: "manter todas as decisões de B"
    }
  ];
}

test("refineApplications restaura rascunho serializado e encurta 243 para 240", async () => {
  const proposed = refinementProposal();
  const state = {};
  let persisted = "";
  let sends = 0;
  const save = async () => { persisted = JSON.stringify(state); };
  const send = async input => {
    sends += 1;
    if (sends === 1) {
      assert.equal([...input.oportunidade].length, 243);
      return { oportunidade: "x".repeat(240) };
    }
    if (sends === 2) {
      assert.equal([...input.oportunidade].length, 242);
      throw Object.assign(new Error("falha de transporte inventada"), { code: "transport_invented" });
    }
    assert.fail("chamada de transporte inesperada");
  };

  await assert.rejects(refineApplications(state, proposed, send, save, "pedido inventado"),
    { code: "transport_invented" });
  assert.equal(sends, 2);
  assert.equal(state.draft[0].praticas[0].oportunidade, "x".repeat(240));
  const savedAfterFailure = JSON.parse(persisted);
  assert.equal(savedAfterFailure.draft[0].praticas[0].oportunidade, "x".repeat(240));
  assert.equal(savedAfterFailure.draft[0].praticas[1].oportunidade, "b".repeat(242));
  assert.deepEqual(savedAfterFailure.draft[1], proposed[1]);

  const restored = JSON.parse(persisted);
  let retrySends = 0;
  const result = await refineApplications(restored, [], async input => {
    retrySends += 1;
    assert.equal([...input.oportunidade].length, 242);
    return { oportunidade: "y".repeat(240) };
  }, async () => { persisted = JSON.stringify(restored); }, "pedido inventado");

  assert.equal(retrySends, 1);
  assert.deepEqual(result[0].praticas.map(practice => practice.oportunidade), ["x".repeat(240), "y".repeat(240)]);
  assert.deepEqual(result[0].praticas.map(practice => practice.dadosInventados),
    proposed[0].praticas.map(practice => practice.dadosInventados));
  assert.equal(result[0].decisaoInventada, proposed[0].decisaoInventada);
  assert.deepEqual(result[1], proposed[1]);
  assert.equal(restored.draft, undefined);
  assert.equal(proposed[0].praticas[0].oportunidade, "a".repeat(243));
  assert.deepEqual(JSON.parse(persisted).draft[0].praticas.map(practice => practice.oportunidade),
    ["x".repeat(240), "y".repeat(240)]);

  let boundarySends = 0;
  let boundarySaves = 0;
  const atLimit = [{ unidade: "Limite", praticas: [{ requisito: 1, oportunidade: "z".repeat(240) }] }];
  const unchanged = await refineApplications({}, atLimit, async () => { boundarySends += 1; }, async () => {
    boundarySaves += 1;
  }, "pedido inventado");
  assert.deepEqual(unchanged, atLimit);
  assert.equal(boundarySends, 0);
  assert.equal(boundarySaves, 0);
});

test("refineApplications persiste pendência literal sem descartar outras decisões", async () => {
  const proposed = refinementProposal();
  proposed[0].praticas[0].oportunidade = "Aplique a regra inventada ao caso A.";
  proposed[0].praticas[1].oportunidade = "Aplique a regra inventada ao caso B.";
  proposed[0].pendencia = "Falta justificar a escolha feita.";
  const state = { changes: [{ unidade: "Unidade A", conteudo: { title: "Unidade A" } }] };
  const pedido = "Quero explicar a escolha e manter o exemplo inventado.";
  let persisted = "";
  const save = async () => { persisted = JSON.stringify(state); };

  await assert.rejects(refineApplications(state, proposed, async input => {
    assert.equal(input.pedido, pedido);
    assert.equal(input.alteracoes, state.changes);
    return { pendencia: "Ainda falta justificar a escolha feita." };
  }, save, pedido), { code: "application_pending" });

  assert.equal(state.unresolved, "Ainda falta justificar a escolha feita.");
  const savedPending = JSON.parse(persisted);
  assert.deepEqual(savedPending.changes, state.changes);
  assert.equal(savedPending.draft[0].praticas[0].oportunidade, proposed[0].praticas[0].oportunidade);
  assert.deepEqual(savedPending.draft[0].praticas[0].dadosInventados, { caso: "A", preservar: true });
  assert.deepEqual(savedPending.draft[0].praticas[1].dadosInventados, { caso: "B", preservar: ["x", "y"] });
  assert.deepEqual(savedPending.draft[1], proposed[1]);

  const wrongQuote = JSON.parse(persisted);
  await assert.rejects(refineApplications(wrongQuote, [], async () => ({
    motivo: "O pedido já cobre isso.", trechoDoPedido: "trecho que não consta do pedido"
  }), async () => {}, pedido), { code: "application_pending" });
  assert.equal(wrongQuote.unresolved, "Falta justificar a escolha feita.");
  assert.deepEqual(wrongQuote.draft[1], proposed[1]);

  const resumed = JSON.parse(persisted);
  let saves = 0;
  const result = await refineApplications(resumed, [], async input => {
    assert.equal(input.pedido, pedido);
    assert.deepEqual(input.alteracoes, state.changes);
    return { motivo: "O pedido já pede explicar a escolha.", trechoDoPedido: "explicar a escolha" };
  }, async () => {
    saves += 1;
    persisted = JSON.stringify(resumed);
  }, pedido);

  assert.equal(saves, 2);
  assert.equal(Object.hasOwn(result[0], "pendencia"), false);
  assert.deepEqual(result[0].ideiasUtilizadas, [2]);
  assert.deepEqual(result[0].praticas, proposed[0].praticas);
  assert.equal(result[0].decisaoInventada, proposed[0].decisaoInventada);
  assert.deepEqual(result[1], proposed[1]);
  assert.deepEqual(resumed.resolutions, [{
    unidade: "Unidade A",
    pendencia: "Falta justificar a escolha feita.",
    motivo: "O pedido já pede explicar a escolha.",
    trecho: "explicar a escolha"
  }]);
  assert.equal(resumed.draft, undefined);
  assert.equal(Object.hasOwn(JSON.parse(persisted).draft[0], "pendencia"), false);
  assert.equal(Object.hasOwn(proposed[0], "pendencia"), true);
});

test("checkReapplication rejeita teoria marcada como prática e aceita exposição", () => {
  const changes = [{
    unidade: "Teoria inventada",
    conteudo: {
      title: "Teoria inventada",
      role: "theory",
      response: null,
      content: [paragraph("Este texto apenas ensina uma regra inventada.")]
    }
  }];
  const proposed = (modo, praticas = []) => [{ unidade: "Teoria inventada", modo, praticas }];
  const onePractice = [{ requisito: "Reconhecer o exemplo inventado", oportunidade: "Caso inventado." }];

  assert.doesNotThrow(() => checkReapplication([], changes, [], proposed("expository")));
  assert.throws(() => checkReapplication([], changes, [], proposed("practice")),
    error => error.code === "invalid_turn" && /só ensina/u.test(error.message));
  assert.throws(() => checkReapplication([], changes, [], proposed("mixed")),
    error => error.code === "invalid_turn" && /só ensina/u.test(error.message));
  assert.throws(() => checkReapplication([], changes, [], proposed("expository", onePractice)),
    error => error.code === "invalid_turn" && /só ensina/u.test(error.message));
});

const OWN_TEXT = "A regra inventada afirma que o azul vem antes.";
const QUESTION = "Qual cor vem primeiro?";
const AFTER_TEXT = "O retorno confirma que o azul vem antes.";
const OTHER_TEXT = "Texto da outra tela nunca citar.";

function localizedReviewScreen() {
  const target = {
    title: "Prática inventada",
    role: "practice",
    topics: [],
    content: [paragraph(OWN_TEXT, "conteudo-alvo")],
    response: choiceResponse(QUESTION),
    feedback: [paragraph(AFTER_TEXT, "retorno-alvo")]
  };
  const other = {
    title: "Outra tela inventada",
    role: "theory",
    topics: [],
    content: [paragraph(OTHER_TEXT, "conteudo-outro")],
    response: null,
    feedback: []
  };
  const basis = {
    targetKind: "study_unit",
    targetId: "identificador-original-da-unidade",
    studyUnits: [
      { id: "identificador-original-da-unidade", content: target, application: { practiceApplications: [] } },
      { id: "identificador-de-outra-unidade", content: other, application: { practiceApplications: [] } }
    ],
    microsequence: {
      title: "Foco inventado",
      explanation: { title: "Consulta inventada", content: [paragraph("Consulta nunca citada.", "consulta")] }
    },
    planItems: [], dependencies: [], citations: []
  };
  return { alvo: { unidade: 1 }, auditoriaPedagogica: { basis } };
}

const visibleTask = () => ({
  response: "choice", question: QUESTION, feedback: [AFTER_TEXT],
  studentContent: [{ component: "aralearn.resource.paragraph", text: OWN_TEXT }]
});

test("a citação integral do enunciado seguido da pergunta comprova o trecho anterior à resposta", () => {
  const task = visibleTask();
  const verify = (antes, obs = task) => checkPractice(obs, { meta: "aplicar", caso: "aplicacao",
    antes, depois: AFTER_TEXT, variacao: "Sem a regra a ordem é desconhecida." }, true);
  const together = OWN_TEXT + " " + QUESTION;
  assert.equal(verify(together), undefined);
  assert.ok(verify(QUESTION + " " + OWN_TEXT));
  assert.ok(verify(together.replace("azul", "roxo")));
  assert.ok(verify(AFTER_TEXT + " " + QUESTION));
  assert.ok(verify(together, { ...task, studentContent: [...task.studentContent, { text: OTHER_TEXT }] }));
});

test("o parecer separa as duas citações literais da mesma tela e continua exigindo o retorno", async () => {
  const screen = localizedReviewScreen();
  screen.auditoriaPedagogica.units = [{ observation: visibleTask() }];
  const joined = OWN_TEXT + " " + QUESTION;
  const report = { outcome: "consistent", verified: true, evidence: [joined, AFTER_TEXT] };
  const saved = await localizeReport(screen, report, () => assert.fail("a tela já contém as duas citações"));
  assert.deepEqual(saved.evidence, [OWN_TEXT, QUESTION, AFTER_TEXT]);
  for (const evidence of [[joined], [OTHER_TEXT + " " + QUESTION, AFTER_TEXT],
    [OWN_TEXT + " " + AFTER_TEXT], [joined.replace("azul", "roxo"), AFTER_TEXT]]) {
    await assert.rejects(localizeReport(screen, { ...report, evidence }, async () => ({ evidence: [] })),
      { code: "invalid_turn" });
  }
});

test("localização separa código embutido da prosa para citar o campo gravado e a tela visível", async () => {
  const screen = localizedReviewScreen();
  const unit = screen.auditoriaPedagogica.basis.studyUnits[0].content;
  unit.feedback[0].data.text = "O comando `print` mostra uma linha no terminal.";
  const report = { outcome: "consistent", verified: true, evidence: [OWN_TEXT, "Não gravada"] };
  const result = await localizeReport(screen, report, async ({ praticas }) => {
    const passage = "mostra uma linha no terminal.";
    assert.ok(praticas[0].after.includes(passage));
    assert.ok(praticas[0].after.includes("print"));
    return { evidence: [OWN_TEXT, QUESTION, passage] };
  });
  assert.equal(result.evidence[2], "mostra uma linha no terminal.");
});

test("localizeReport recusa citação de outra tela e refaz apenas a localização no alvo", async () => {
  const screen = localizedReviewScreen();
  const report = {
    outcome: "consistent",
    verified: true,
    summary: "O parecer positivo inventado permanece o mesmo.",
    evidence: [OTHER_TEXT]
  };
  let calls = 0;

  await assert.rejects(localizeReport(screen, report, async context => {
    calls += 1;
    assert.deepEqual(context.proximoPasso, { operacao: "localizar" });
    assert.deepEqual(context.citacoesPropostas, []);
    assert.equal(context.ensino.some(text => text.includes("outra tela")), false);
    assert.equal(context.praticas.length, 1);
    assert.equal(context.praticas[0].before.some(text => text.includes("outra tela")), false);
    return { evidence: [OTHER_TEXT] };
  }), { code: "invalid_turn" });
  assert.equal(calls, 1);

  const located = [OWN_TEXT, QUESTION, AFTER_TEXT];
  const result = await localizeReport(screen, report, async () => {
    calls += 1;
    return { evidence: located, motivo: "Campo extra que não deve alterar o parecer." };
  });
  assert.equal(calls, 2);
  assert.deepEqual(result, { ...report, evidence: located });

  const alreadyLocated = { ...report, evidence: located };
  let directCall = false;
  const kept = await localizeReport(screen, alreadyLocated, async () => {
    directCall = true;
    return { evidence: located };
  });
  assert.equal(directCall, false);
  assert.equal(kept, alreadyLocated);

  let redundantCall = false;
  const pruned = await localizeReport(screen, { ...report, evidence: [OTHER_TEXT, ...located] }, async () => {
    redundantCall = true;
    return { evidence: located };
  });
  assert.equal(redundantCall, false);
  assert.deepEqual(pruned.evidence, located);
});

test("localizeReport preserva a crítica quando a ilustração vem de outra tela ou não literal", async () => {
  const screen = localizedReviewScreen();
  const report = {
    outcome: "needs_attention",
    findings: [
      { dimension: "alignment", reason: "A condição inventada continua ausente.", evidence: [OTHER_TEXT] },
      { dimension: "sufficiency", reason: "A crítica sem citação também continua.", evidence: ["Citação inventada inexistente."] },
      { dimension: "evidence", reason: "A crítica localizada permanece.", evidence: [OWN_TEXT] }
    ]
  };
  let called = false;
  const result = await localizeReport(screen, report, async () => {
    called = true;
    throw new Error("não deveria chamar o modelo");
  });

  assert.equal(called, false);
  assert.equal(result.outcome, "needs_attention");
  assert.deepEqual(result.findings, [
    { dimension: "alignment", reason: "A condição inventada continua ausente." },
    { dimension: "sufficiency", reason: "A crítica sem citação também continua." },
    { dimension: "evidence", reason: "A crítica localizada permanece.", evidence: [OWN_TEXT] }
  ]);
});

function relocationFixture() {
  const change = {
    unidade: "Unidade corrigida",
    conteudo: {
      title: "Unidade corrigida",
      role: "practice",
      topics: [],
      content: [
        paragraph("A fonte inventada sustenta a regra seis.", "recurso-fonte-b"),
        paragraph("Início trecho estável Fim.", "recurso-fonte-a")
      ],
      response: choiceResponse("Qual alternativa foi inventada?"),
      feedback: [paragraph("Trecho que só existe no retorno.", "retorno-fonte-b")]
    }
  };
  const links = [
    {
      linkId: "vinculo-a",
      sourceId: "fonte-a",
      relation: "supported_by",
      roles: ["technical_conceptual"],
      anchors: [{ anchorId: "ancora-a" }],
      occurrences: [{
        occurrenceId: "ocorrencia-a", slot: "content", resourceId: "recurso-fonte-a", path: "text",
        quote: "trecho estável", prefix: "Início ", suffix: " Fim"
      }]
    },
    {
      linkId: "vinculo-b",
      sourceId: "fonte-b",
      relation: "quoted_from",
      roles: ["curricular_scope"],
      anchors: [{ anchorId: "ancora-b" }],
      occurrences: [{
        occurrenceId: "ocorrencia-b", slot: "content", resourceId: "recurso-fonte-b", path: "text",
        quote: "Texto antigo da obra B.", prefix: null, suffix: null
      }]
    }
  ];
  const sources = new Map([
    ["fonte-a", {
      sourceId: "fonte-a", numero: 2, title: "Obra A inventada",
      anchors: [{
        anchorId: "ancora-a", status: "active", needsReverification: false,
        humanLocator: "página 4", selector: { kind: "text_quote", exact: "Passagem exata da obra A." }
      }]
    }],
    ["fonte-b", {
      sourceId: "fonte-b", numero: 7, title: "Obra B inventada",
      anchors: [{
        anchorId: "ancora-b", status: "active", needsReverification: false,
        humanLocator: "seção 9", selector: { kind: "text_quote", exact: "Passagem exata da obra B." }
      }]
    }]
  ]);
  return { change, links, sources };
}

test("um vínculo técnico pendente sem localização só é substituído após conferir a tela inteira", async () => {
  const make = () => {
    const { change, links, sources } = relocationFixture();
    const before = structuredClone(change.conteudo);
    change.conteudo.feedback[0].data.text += " É preciso conferir o cadastro.";
    const link = { ...links[0], relation: "needs_verification", occurrences: [], anchors: [] };
    return { change, before, link, load: async id => sources.get(id) };
  };
  const run = async (adjust, respond) => {
    const x = make();
    const links = [x.link];
    adjust(x.link, links);
    await relocateRepair(x.change, links, x.load, async ctx => {
      assert.equal(ctx.proximoPasso.operacao, "fundamentar_emenda");
      return respond(ctx);
    }, x.before);
    return x.change.fontes;
  };
  const none = () => {};
  const assess = ctx => {
    assert(ctx.campos.some(t => t.lugar === "content" && t.texto.includes("trecho estável")));
    assert(ctx.campos.some(t => t.lugar === "feedback"));
    return { campos: ctx.campos.map(({ campo, texto }) => ({ campo, motivo: "Conferido no original.",
      apoios: texto.includes("trecho estável") ? [{ trecho: "trecho estável", passagem: 1 }] : [] })) };
  };
  const resolved = await run(none, assess);
  const asked = [];
  let missing;
  const resumed = await run(none, ctx => {
    asked.push(ctx.campos.map(field => field.campo));
    if (missing) return { campos: [missing] };
    const { campos } = assess(ctx);
    missing = campos[1];
    return { campos: campos.filter(row => row !== missing) };
  });
  assert.deepEqual(asked[1], [2]);
  assert.equal(asked.length, 2);
  assert.deepEqual(resumed, resolved);
  for (const subset of [[1, 1], [2, 1], [0], [999]]) {
    await assert.rejects(run(none, ctx => {
      const first = assess(ctx).campos[0];
      return { campos: subset.map(campo => ({ ...first, campo })) };
    }), { checkOnly: true });
  }
  let attempts = 0;
  await assert.rejects(run(none, () => {
    attempts++;
    return { campos: [{ campo: 1, motivo: "Regra incorreta.", apoios: [{ pendencia: "Exceção sem fonte." }] }] };
  }), /Exceção sem fonte/u);
  assert.equal(attempts, 1);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].relacao, "supported_by");
  assert.equal(resolved[0].vinculo, 1);
  assert.deepEqual(resolved[0].ancoras, ["página 4"]);
  assert.equal(resolved[0].ocorrencias[0].trecho, "trecho estável");
  await assert.rejects(run(none, () => ({ pendencia: "Falta a regra na obra." })), /Falta a regra/u);
  await assert.rejects(run(none, () => ({ campos: [{ campo: 1, motivo: "Parcial.", apoios: [] }] })),
    /cada campo/u);
  await assert.rejects(run(none, ctx => {
    const partial = assess(ctx);
    partial.campos.find(row => row.apoios.length).pendencia = "O apoio não cobre a exceção.";
    return partial;
  }), /apoio não cobre a exceção/u);
  const noProof = ctx => ({ campos: ctx.campos.map(({ campo }) => ({ campo, motivo: "Só redação.", apoios: [] })) });
  assert.equal(await run(none, noProof), undefined);
  for (const adjust of [
    link => { link.anchors = [{ anchorId: "ancora-a" }]; },
    link => { link.roles.push("curricular_scope"); },
    (_, links) => links.push({ ...links[0], sourceId: "fonte-b" })
  ]) {
    const revised = await run(adjust, ctx => {
      assert.equal(ctx.campos.length, 1);
      return { campos: [{ campo: 1, motivo: "Mudou o comentário.", apoios: [{ trecho: "É preciso conferir o cadastro.", passagem: 1 }] }] };
    });
    assert.equal(revised[0].relacao, "needs_verification");
    assert.equal(revised.at(-1).relacao, "supported_by");
    assert.equal(revised.at(-1).vinculo, undefined);
  }
});

test("uma afirmação nova no comentário exige a passagem nova, mesmo mantendo a citação anterior", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  const before = structuredClone(change.conteudo);
  const text = "No turno adicional, haverá outra tarifa.";
  change.conteudo.feedback[0].data.text += " " + text;
  const source = sources.get("fonte-a");
  source.anchors.push({ anchorId: "nova", status: "active", humanLocator: "página 9",
    verificationExcerpt: "O turno adicional terá uma tarifa diferente." });
  let calls = 0;
  await relocateRepair(change, links, async id => sources.get(id), async ctx => {
    calls++;
    assert.equal(ctx.proximoPasso.operacao, "fundamentar_emenda");
    assert.equal(ctx.campos.length, 1);
    assert.equal(ctx.passagens[1].local, "página 9");
    return { campos: [{ campo: 1, motivo: "A regra mudou.", apoios: [{ trecho: text, passagem: 2 }] }] };
  }, before);
  assert.equal(calls, 1);
  assert.deepEqual(change.fontes.map(link => link.ancoras), [["página 4"], ["página 9"]]);
  assert.equal(change.fontes[0].ocorrencias[0].trecho, "trecho estável");
  assert.deepEqual(change.fontes[1].ocorrencias, [{ lugar: "feedback", recurso: 1, trecho: text }]);
  const reordered = structuredClone(before);
  reordered.response.data.options.reverse();
  const simple = { conteudo: reordered };
  await relocateRepair(simple, links, assert.fail, assert.fail, before);
  assert.equal(simple.fontes, undefined);
  await assert.rejects(relocateRepair({ conteudo: change.conteudo }, links, async () => source,
    async () => ({ campos: [{ campo: 1, motivo: "Inválida", apoios: [{ trecho: text, passagem: 3 }] }] }), before),
  /passagem ativa/u);
});

test("o fundamento da emenda usa passagens técnicas distintas sem promover o vínculo original", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  links[0].relation = "informed_by";
  links.push({ ...links[0], linkId: "outro", relation: "supported_by" });
  const before = structuredClone(change.conteudo);
  const text = "A taxa vale apenas no fim de semana.";
  change.conteudo.feedback[0].data.text += " " + text;
  sources.get("fonte-a").anchors.push({ anchorId: "fim", status: "active", humanLocator: "página 6",
    verificationExcerpt: "A taxa se aplica aos sábados e domingos." });
  const evaluate = async ctx => {
    assert.equal(ctx.passagens.length, 2);
    assert.equal(ctx.passagens[1].local, "página 6");
    return { campos: [{ campo: 1, motivo: "Condição confirmada.", apoios: [{ trecho: text, passagem: 2 }] }] };
  };
  await relocateRepair(change, links, async id => sources.get(id), evaluate, before);
  assert.deepEqual(change.fontes.map(v => v.relacao), ["informed_by", "supported_by", "supported_by"]);
  assert.equal(change.fontes[0].ocorrencias.length, 1);
  assert.deepEqual(change.fontes[2].ancoras, ["página 6"]);
  const program = links.map(link => ({ ...link, roles: ["curricular_scope"] }));
  await assert.rejects(relocateRepair({ conteudo: change.conteudo }, program, async id => sources.get(id),
    async ctx => {
      assert.deepEqual(ctx.passagens, []);
      return { campos: [{ campo: 1, motivo: "Sem apoio.", apoios: [{ trecho: text, passagem: 1 }] }] };
    }, before), /passagem ativa/u);
});

test("cada item numerado do retorno pode ter seu próprio apoio", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  const before = structuredClone(change.conteudo);
  change.conteudo.feedback[0].data.text = "Critérios: (1) compare as tarifas; confira a data; (2) verifique os horários.";
  await relocateRepair(change, links, async id => sources.get(id), async ctx => {
    assert.equal(ctx.campos[0].frases.length, 2);
    return { campos: [{ campo: 1, motivo: "Limite temporal da tarifa.", apoios: [{ frase: 2, passagem: 1 }] }] };
  }, before);
  assert.equal(change.fontes[0].ocorrencias.at(-1).trecho, "(2) verifique os horários.");
});

test("relocateRepair preserva identidade da fonte, âncora vigente e campo da ocorrência", async () => {
  const { change, links, sources } = relocationFixture();
  const loaded = [];
  const sent = [];
  await relocateRepair(change, links, async sourceId => {
    loaded.push(sourceId);
    return structuredClone(sources.get(sourceId));
  }, async context => {
    sent.push(context);
    assert.equal(context.obra, "Obra B inventada");
    assert.equal(context.campoCorrigido, "A fonte inventada sustenta a regra seis.");
    assert.equal(context.anterior, "Texto antigo da obra B.");
    assert.deepEqual(context.passagens, ["Passagem exata da obra B."]);
    return { trecho: "sustenta a regra seis", motivo: "O exemplo aplica a mesma regra da obra." };
  });

  assert.deepEqual(loaded, ["fonte-a", "fonte-b"]);
  assert.equal(sent.length, 1);
  assert.deepEqual(change.fontes, [
    {
      fonte: 2, relacao: "supported_by", papeis: ["tecnica_conceitual"], ancoras: ["página 4"],
      ocorrencias: [{
        lugar: "conteudo", recurso: 2, trecho: "trecho estável", prefixo: "Início ", sufixo: " Fim"
      }]
    },
    {
      fonte: 7, relacao: "quoted_from", papeis: ["escopo_curricular"], ancoras: ["seção 9"],
      ocorrencias: [{ lugar: "conteudo", recurso: 1, trecho: "sustenta a regra seis" }]
    }
  ]);
});

test("relocateRepair recusa âncora, papel, identidade e campo incompatíveis antes de transferir a fonte", async () => {
  const badAnchors = [
    ["âncora retirada", fixture => { fixture.sources.get("fonte-b").anchors[0].status = "retired"; }],
    ["âncora a reverificar", fixture => {
      fixture.sources.get("fonte-b").anchors[0].needsReverification = true;
    }],
    ["âncora sem localizador", fixture => { fixture.sources.get("fonte-b").anchors[0].humanLocator = ""; }],
    ["âncora de outra obra", fixture => {
      fixture.links[1].anchors = [{ anchorId: "ancora-de-outra-obra" }];
    }],
    ["papel desconhecido", fixture => { fixture.links[1].roles = ["papel_inventado"]; }]
  ];
  for (const [label, mutate] of badAnchors) {
    const fixture = relocationFixture();
    mutate(fixture);
    fixture.links = [fixture.links[1]];
    let sendCalls = 0;
    await assert.rejects(relocateRepair(fixture.change, fixture.links, async sourceId =>
      fixture.sources.get(sourceId), async () => {
      sendCalls += 1;
      return { trecho: "sustenta a regra seis", motivo: "Não deveria alcançar o envio." };
    }), { code: "invalid_turn" }, label);
    assert.equal(sendCalls, 0, label);
    assert.equal(Object.hasOwn(fixture.change, "fontes"), false, label);
  }

  for (const patch of [{ resourceId: "recurso-inexistente" }, { path: "outroCampo" }]) {
    const fixture = relocationFixture();
    fixture.links = [fixture.links[1]];
    Object.assign(fixture.links[0].occurrences[0], patch);
    let sendCalls = 0;
    await assert.rejects(relocateRepair(fixture.change, fixture.links, async sourceId =>
      fixture.sources.get(sourceId), async () => {
      sendCalls += 1;
      return { trecho: "sustenta a regra seis", motivo: "Não deveria alcançar o envio." };
    }), error => error.code === "invalid_turn" && /campo citado mudou/u.test(error.message));
    assert.equal(sendCalls, 0);
    assert.equal(Object.hasOwn(fixture.change, "fontes"), false);
  }

  const wrongField = relocationFixture();
  wrongField.links = [wrongField.links[1]];
  wrongField.change.conteudo.content = [paragraph("Texto corrigido sem o trecho do retorno.", "recurso-fonte-b")];
  wrongField.change.conteudo.feedback = [paragraph("Trecho que só existe no retorno.", "recurso-fonte-b")];
  let wrongFieldSends = 0;
  await assert.rejects(relocateRepair(wrongField.change, wrongField.links, async sourceId =>
    wrongField.sources.get(sourceId), async () => {
    wrongFieldSends += 1;
    return { trecho: "só existe no retorno", motivo: "A passagem está em outro campo." };
  }), { code: "invalid_turn" });
  assert.equal(wrongFieldSends, 1);
  assert.equal(Object.hasOwn(wrongField.change, "fontes"), false);

  const duplicated = relocationFixture();
  duplicated.links = [duplicated.links[1]];
  duplicated.change.conteudo.content = [
    paragraph("Regra repetida no campo. Regra repetida no campo.", "recurso-fonte-b")
  ];
  let duplicateSends = 0;
  await assert.rejects(relocateRepair(duplicated.change, duplicated.links, async sourceId =>
    duplicated.sources.get(sourceId), async () => {
    duplicateSends += 1;
    return { trecho: "Regra repetida no campo.", motivo: "A passagem aparece duas vezes." };
  }), { code: "invalid_turn" });
  assert.equal(duplicateSends, 1);
  assert.equal(Object.hasOwn(duplicated.change, "fontes"), false);
});

test("recupera só a localização da leitura atual, sem projetar o apoio da aula anterior", async () => {
  const screen = { conteudo: [{ texto: "O sinal vermelho encerra esta etapa." }],
    atividade: { pergunta: "Quando encerrar?", alternativas: ["Depois da curva"] } };
  const reading = { trecho: "O sinal fica na curva.", origem: "percurso", posicao: 1,
    apoio: "O sinal fica na curva.", interpretacao: "Encerro no vermelho." };
  const updated = await locateReading(screen, reading, async payload => {
    assert.doesNotMatch(JSON.stringify(payload), /Depois da curva|fica na curva/);
    return { trecho: "O sinal vermelho" };
  });
  assert.deepEqual(updated, { ...reading, trecho: "O sinal vermelho" });
  assert.equal(await locateReading(screen, updated, assert.fail), updated);
  await assert.rejects(locateReading(screen, reading, async () => ({ trecho: reading.trecho })), /tela atual/);
});

test("o apoio vem da exposição anterior identificada e nunca das alternativas", async () => {
  const prior = [{ posicao: 2, conteudo: [{ texto: "A cor é livre." }] }];
  const screen = { atividade: { pergunta: "Quem recebe?", alternativas: ["O vigia"] } };
  const reading = { origem: "percurso", posicao: 1, apoio: "A cor é livre.", premissa: "Cor livre" };
  await assert.rejects(locatePremise(screen, prior, reading,
    async () => ({ posicao: 2, apoio: "O vigia" })), /premissa/);
  const fixed = await locatePremise(screen, prior, reading, async request => {
    assert.doesNotMatch(JSON.stringify(request), /vigia/);
    return { posicao: 2, apoio: reading.apoio };
  });
  assert.deepEqual(fixed, { ...reading, posicao: 2 });
});

test("uma ocorrência com índice de alternativa precisa de relocalização, sem refazer a prática", async () => {
  const { sourceChoices, replaceOccurrences } = await import("../../src/assist/courseAuthoringSteps.js");
  const source = { fonte: 1, ocorrencias: [{ lugar: "resposta", recurso: 2, trecho: "Forma" }] };
  const item = { fontes: [source], conteudo: { content: [paragraph("Forma e tamanho.")], response: choiceResponse() } };
  const draft = { unidades: [item], explicacoes: [] };
  const error = { code: "human_reference_not_found", unit: 1 };
  assert.equal(await sourceChoices(draft, [{ ...error, message: "Ideia não localizada" }]), undefined);
  const next = await sourceChoices(draft, [{ ...error, message: "O recurso da ocorrência não foi localizado." }]);
  const fixed = replaceOccurrences(draft, next, [[1]]);
  assert.deepEqual(fixed.unidades[0].conteudo, item.conteudo);
  assert.equal(fixed.unidades[0].fontes[0].ocorrencias[0].trecho, "Forma e tamanho.");
  assert.equal(source.ocorrencias[0].recurso, 2);
});

test("worker retirado depois de anexar repete só a consulta da mesma revisão", async () => {
  const { linkCourseDocument } = await import("../../src/assist/courseAuthoringDocuments.js");
  const reads = [];
  let uploads = 0;
  const api = {
    async loadCourseSources(id, query) {
      reads.push([id, query.expectedRevision]);
      if (reads.length === 2) throw Object.assign(new Error(), { status: 546 });
      return { items: [{ revision: 1, attachments: uploads ? [{ contentHash: "x" }] : [], anchors: [] }] };
    },
    async getCourse() { return { revision: 8 }; },
    async uploadCourseSourcePdf() { ++uploads; }
  };
  const args = { api, document: { type: "PDF", hash: "x" }, courseId: "curso", revision: 7,
    source: { sourceId: "obra", revision: 1 } };
  const result = await linkCourseDocument(args);
  assert.equal(result.revision, 8);
  assert.deepEqual(reads, [["curso", 7], ["curso", 8], ["curso", 8]]);
  assert.equal(uploads, 1);
  let attempts = 0;
  api.loadCourseSources = async () => { ++attempts; throw Object.assign(new Error("limite"), { status: 429 }); };
  await assert.rejects(linkCourseDocument(args), /limite/);
  assert.equal(attempts, 1);
});

test("o recorte do confronto não transforma outra lição em atividade ausente", async () => {
  const { reviewSchedule } = await import("../../src/assist/courseAuthoringInspection.js");
  const index = { ordem: [{ titulo: "Ponto", licao: "Coordenadas" }, { titulo: "Deslocar", licao: "Direção" }],
    partes: [{ focos: [{ titulo: "Ponto", unidades: 2 }] }] };
  const schedule = reviewSchedule(index, "Deslocar");
  assert.equal(schedule.licao, "Direção");
  assert.deepEqual(schedule.outrosFocos, [{ licao: "Coordenadas", foco: "Ponto", unidadesSalvas: 2 }]);
});

test("releitura preserva a decisão e relocaliza apenas a citação recusada na unidade certa", async () => {
  const { verifyReread } = await import("../../src/assist/courseAuthoringInspection.js");
  const view = { explicacoes: [{ conteudo: { content: [paragraph("Um texto do capítulo.")] } }],
    studyUnits: [{ studyUnit: { id: "item", title: "Introdução", content: [paragraph("Uma ideia por vez.")] } }] };
  const candidate = { decisao: "corrigir", alterar: { corrigirExplicacao: false, posicoes: [1] }, motivo: "Premissa ausente", capitulo: "Um texto do capítulo.",
    unidades: [{ trecho: "Cada ideia por vez" }] };
  const calls = [];
  await verifyReread(view, candidate, ["item"], async question => {
    calls.push(question.passagens);
    return { trecho: "Uma ideia por vez." };
  });
  assert.deepEqual(calls, [["Uma ideia por vez."]]);
  assert.equal(candidate.decisao, "corrigir");
  assert.equal(candidate.unidades[0].trecho, "Uma ideia por vez.");
  await assert.rejects(verifyReread(view, candidate, ["alheio"], assert.fail), { code: "course_revision_conflict" });
});

test("emenda que muda título reaplica a mesma competência só à entidade confirmada", async () => {
  const { resolveApplicationTitles } = await import("../../src/assist/courseAuthoringInspection.js");
  const changes = [{ unidade: "Antes", conteudo: { title: "Depois", response: {} } }];
  const receipt = [{ id: "u", parent: "f", before: "Antes", after: "Depois" }];
  const current = { entityId: "u", parentId: "f", content: { title: "Depois" } };
  const choices = [{ unidade: "Antes", cobertura: [2], praticas: [{ requisito: 1, oportunidade: "Aplicar." }] }];
  const resolved = resolveApplicationTitles(changes, receipt, [current], choices);
  assert.deepEqual(resolved, [{ ...choices[0], unidade: "Depois" }]);
  assert.equal(choices[0].unidade, "Antes");
  for (const bad of [[], [{ ...current, entityId: "outro" }], [{ ...current, parentId: "novo" }],
    [current, { ...current, entityId: "outro", content: { title: "Antes" } }]]) {
    assert.throws(() => resolveApplicationTitles(changes, receipt, bad, choices), { code: "course_revision_conflict" });
  }
  const tasks = [{ unidade: "Antes", tarefas: ["Comparar"] }];
  checkReapplication(tasks, changes, [{ posicao: 1, enunciado: "Comparar" }], resolved, [{ posicao: 2 }]);
  assert.throws(() => checkReapplication(tasks, changes, [], resolved), /Comparar/);
  assert.throws(() => checkReapplication(tasks, changes, [], resolved, [{ posicao: 1 }]), /cobertura/);
});

test("a versão do componente não é uma quantidade da atividade, mas o dado do comentário é", async () => {
  const { checkCalculations } = await import("../../src/assist/courseAuthoringInspection.js");
  const unit = { response: { package: "aralearn.response.choice", version: "1.0.0", id: "r", data: {
    question: "Qual peça é maior?", options: [
      { id: "a", kind: "text", text: "Longa" }, { id: "b", kind: "text", text: "Curta" }
    ], selectionMode: "single", selectionCriterion: "correct", answerIds: ["a"] } },
    content: [], feedback: [{ package: "aralearn.resource.paragraph", version: "1.0.0", id: "f",
      data: { text: "Compare as peças." } }] };
  assert.equal(await checkCalculations(unit, assert.fail), undefined);
  unit.feedback[0].data.text = "Ao somar 2,5 com 3,5 chegamos a 7.";
  const expected = { calculos: [], erros: [{ trecho: unit.feedback[0].data.text, correcao: "O resultado é 6." }] };
  assert.deepEqual(await checkCalculations(unit, async () => expected), expected);
});

test("uma conta falsa só deixa de ser achado se o retorno da própria alternativa a refutar", async () => {
  const { checkCalculations } = await import("../../src/assist/courseAuthoringInspection.js");
  const options = [
    { id: "b", kind: "text", text: "Há 18 peças.", feedback: "Somar as seis de reserva seria contar peças já incluídas." },
    { id: "c", kind: "text", text: "Há 6 peças.", feedback: "Seis é apenas a metade reservada." },
    { id: "a", kind: "text", text: "Há 12 peças.", feedback: "O registro informa doze." }
  ];
  const unit = { response: { package: "aralearn.response.choice", version: "1.0.0", id: "r", data: {
    question: "Qual é o total de peças?", selectionMode: "single", selectionCriterion: "correct",
    options, answerIds: ["a"] } }, content: [], feedback: [] };
  const errors = options.map(o => ({ trecho: o.text, correcao: "A conta diverge da ficha." }));
  const refuted = { numero: 1, estado: "distrator", apoio: options[0].feedback, motivo: "As reservas já entram no total." };
  const confirm = { numero: 2, estado: "erro", apoio: options[1].feedback, motivo: "É preciso conferir a chave." };
  const run = (erros, decide = assert.fail) => checkCalculations(unit, async query => {
    if (query.leituraAtual) {
      assert.match(query.tarefa, /distratores/u);
      return { calculos: [], erros };
    }
    assert.equal(query.proximoPasso.operacao, "conferir_distratores");
    assert.deepEqual(query.atividade.unidade, unit);
    return decide(query.atividade.objecoes);
  });
  const mixed = await run(errors, items => {
    assert.deepEqual(items.map(item => [item.numero, item.alternativa]), [[1, 1], [2, 2]]);
    return { decisoes: [refuted, confirm] };
  });
  assert.deepEqual(mixed.erros, errors.slice(1));
  assert.deepEqual((await run([errors[0]], () => ({ decisoes: [refuted] }))).erros, []);
  for (const decisoes of [[], [refuted, refuted], [confirm], [{ ...refuted, estado: "incerto" }],
    [{ ...refuted, apoio: options[1].feedback }], [{ ...refuted, motivo: "" }]]) {
    await assert.rejects(run([errors[0]], () => ({ decisoes })), { code: "invalid_turn" });
  }

  // A selected option, a statement repeated by the author and a return
  // still have to be reported, even when identical text is in a distractor.
  options[0].feedback += " " + options[0].text;
  const direct = [errors[2], errors[0], { trecho: options[1].feedback, correcao: "Faltam dados." }];
  assert.deepEqual((await run(direct)).erros, direct);
  await assert.rejects(run([{ trecho: options[0].text + "\n" + options[0].feedback, correcao: "Campos distintos." }]),
    { code: "invalid_turn" });
  unit.response.data.answerIds = ["a", "c"];
  unit.response.data.selectionMode = "multiple";
  assert.deepEqual((await run([errors[1]])).erros, [errors[1]]);
});

test("emenda de marcação usa o texto final, conserva identidades e rejeita opção ambígua", async () => {
  const { amendUnit, repairFields } = await import("../../src/assist/courseAuthoringInspection.js");
  const unit = {
    title: "Cores", role: "practice", content: [], response: { id: "r", package: "aralearn.response.choice",
      version: "1.0.0", data: { question: "Marque cores.", options: [
        { id: "b", kind: "text", text: "Azul" }, { id: "a", kind: "text", text: "Verde" },
        { id: "c", kind: "text", text: "Longo" }
      ], selectionMode: "multiple", selectionCriterion: "correct", answerIds: ["a"] } }
  };
  const view = { studyUnits: [{ studyUnit: unit }] };
  const change = gabarito => amendUnit({ unidade: "Cores", trocas: [], gabarito }, view);
  assert.deepEqual((await repairFields(view.studyUnits))[0].gabaritoAtual, ["Verde"]);
  const cmd = await change(["Verde", "Azul"]);
  assert.deepEqual(cmd.argumentos.correcoes[0].conteudo.response.data.answerIds, ["b", "a"]);
  assert.deepEqual(unit.response.data.answerIds, ["a"]);
  for (const answers of [[], [1], ["Azul", "Azul"], ["Verde"], ["Outra"]]) {
    await assert.rejects(change(answers), { code: "invalid_turn" });
  }
  unit.response.data.selectionMode = "single";
  await assert.rejects(change(["Azul", "Verde"]), { code: "invalid_turn" });
  unit.response.data.options[2].text = "Azul";
  await assert.rejects(change(["Azul"]), { code: "invalid_turn" });
});

test("a solução certa não encobre uma exceção falsa no retorno, nem um comentário de alternativa", async () => {
  const { checkFeedback } = await import("../../src/assist/courseAuthoringInspection.js");
  const rule = "A fita longa custa onze moedas, qualquer que seja a estampa.";
  const contradiction = "Com listras, a fita longa custa nove moedas.";
  const correct = "Com bolinhas, a fita longa custa onze moedas.";
  const unit = {
    content: [], response: { id: "r", package: "aralearn.response.choice", version: "1.0.0", data: {
      question: "Quanto custa a fita longa?", options: [
        { id: "a", kind: "text", text: "Onze", feedback: "Isso mesmo." },
        { id: "b", kind: "text", text: "Nove", feedback: "Confira o comprimento." }
      ], selectionMode: "single", selectionCriterion: "correct", answerIds: ["a"] } },
    feedback: [correct, contradiction].map((text, i) => ({ id: "f" + i, package: "aralearn.resource.paragraph",
      version: "1.0.0", data: { text } }))
  };
  const source = { status: "active", selector: { exact: rule } };
  const citations = [{ links: [{ anchors: [source, { ...source, status: "obsolete", selector: { exact: "Não usar" } },
    { ...source, needsReverification: true, selector: { exact: "Outra edição" } }] }] }];
  const accept = numero => ({ numero, confere: true });
  const finding = { numero: 4, trecho: contradiction, base: rule, correcao: "A estampa não reduz o preço de onze para nove." };
  const result = await checkFeedback(unit, citations, async ({ comentarios, fontes }) => {
    assert.deepEqual(fontes, [rule]);
    assert.deepEqual(comentarios.map(x => x.texto), ["Isso mesmo.", "Confira o comprimento.", correct, contradiction]);
    return { analise: [accept(1), accept(2), accept(3), finding] };
  });
  assert.deepEqual(result, [{ trecho: contradiction, correcao: finding.correcao }]);
  let feedbackCalls = 0;
  const resumed = await checkFeedback(unit, citations, async ({ comentarios, outrosComentarios }) => {
    if (++feedbackCalls === 1) return { analise: [accept(1), accept(2), accept(3)] };
    assert.deepEqual(comentarios.map(item => item.numero), [3, 4]);
    assert.equal(outrosComentarios.length, 2);
    return { analise: [accept(3), finding] };
  });
  assert.deepEqual(resumed, result);
  assert.equal(feedbackCalls, 2);
  for (const analise of [[accept(1)], [accept(1), accept(2), accept(3), accept(3)],
    [accept(1), accept(2), accept(3), { ...finding, trecho: correct }],
    [accept(1), accept(2), accept(3), { ...finding, base: "Não usar" }],
    [accept(1), accept(2), accept(3), { ...finding, base: contradiction }],
    [accept(1), accept(2), accept(3), { ...finding, confere: true }]]) {
    await assert.rejects(checkFeedback(unit, citations, async () => ({ analise })), { code: "invalid_turn" });
  }
  unit.feedback[1].data.text = contradiction + " " + correct;
  const conflict = { ...finding, estado: "contradicao", base: correct };
  unit.feedback[0].data.text = "Releia as medidas.";
  assert.deepEqual(await checkFeedback(unit, [], async ({ posicoesDoGabarito, pergunta }) => {
    assert.deepEqual(posicoesDoGabarito.map(i => pergunta.alternativas[i - 1]), ["Onze"]);
    return { analise: [accept(1), accept(2), accept(3), conflict] };
  }), result);
  await assert.rejects(checkFeedback(unit, [], async () => ({
    analise: [accept(1), accept(2), accept(3), { ...conflict, base: "Com listras" }]
  })), { code: "invalid_turn" });
  unit.feedback.pop();
  assert.deepEqual(await checkFeedback(unit, citations, async () => ({ analise: [1, 2, 3].map(accept) })), []);
  assert.equal(await checkFeedback({ content: [] }, citations, assert.fail), undefined);
  unit.feedback = [{ id: "f", package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["Fita", "Custo"], rows: [["Longa", "11"], ["Curta", "9"]] } }];
  await checkFeedback(unit, citations, async ({ comentarios }) => {
    assert.equal(comentarios.length, 3);
    assert.match(comentarios[2].texto, /columns\[1\] = Custo/u);
    assert.match(comentarios[2].texto, /rows\[0\]\[1\] = 11/u);
    assert.deepEqual(comentarios.map(row => row.alternativa), [1, 2, undefined]);
    return { analise: [1, 2, 3].map(accept) };
  });
  delete unit.response.data.options[0].feedback;
  await checkFeedback(unit, citations, async ({ comentarios }) => {
    assert.deepEqual(comentarios.map(row => [row.numero, row.alternativa]), [[1, 2], [2, undefined]]);
    return { analise: [1, 2].map(accept) };
  });
});

test("relocalização aceita só a frase enumerada do mesmo campo e respeita pendência", async () => {
  for (const numero of [1, 2, 0, "1"]) {
    const { change, links, sources } = relocationFixture();
    const result = relocateRepair(change, links, async id => sources.get(id), async request => {
      assert.deepEqual(request.frases, [{ numero: 1, texto: request.campoCorrigido }]);
      return { numero, motivo: "A mesma regra se aplica." };
    });
    if (numero === 1) {
      await result;
      assert.equal(change.fontes[1].ocorrencias[0].trecho, "A fonte inventada sustenta a regra seis.");
    } else await assert.rejects(result, { code: "invalid_turn" });
  }
  const { change, links, sources } = relocationFixture();
  await assert.rejects(relocateRepair(change, links, async id => sources.get(id),
    async () => ({ numero: 1, motivo: "Provisória", pendencia: "Sem apoio" })), /Sem apoio/);
});

test("A premissa selecionada conserva a frase e a posição original após vários parágrafos", async () => {
  const prior = [{ posicao: 3, conteudo: [{ texto: "A cor identifica o andar. O horário está na borda." }] },
    { posicao: 5, conteudo: [{ texto: "O aviso deve estar legível. Se estiver apagado, aguarde." }] }];
  const read = { origem: "percurso", premissa: "Legibilidade do aviso" };
  const resolve = answer => locatePremise({}, prior, read, async req => {
    assert.equal(req.campos.length, 4);
    return answer;
  });
  assert.deepEqual(await resolve({ numero: 4 }), { ...read, posicao: 5, apoio: "Se estiver apagado, aguarde." });
  await assert.rejects(resolve({ numero: 0 }));
  await assert.rejects(resolve({ numero: 4, posicao: 3 }));
  await assert.rejects(resolve({ numero: 3, apoio: "Se estiver apagado" }));
  await assert.rejects(resolve({ numero: 3, reler: true }));
});

test("A revisão conserva a lição, a vizinhança e a dependência distante sem repetir o programa", async () => {
  const { reviewSchedule, reviewMaterial } = await import("../../src/assist/courseAuthoringInspection.js");
  const ordem = Array.from({ length: 150 }, (_, i) =>
    ({ titulo: "Foco " + i, licao: "Lição " + Math.floor(i / 3) }));
  ordem[87].antes = ["Foco 2"];
  const schedule = reviewSchedule({ ordem }, "Foco 87");
  assert.deepEqual(schedule.outrosFocos.map(i => i.foco), ["Foco 2", "Foco 86", "Foco 88", "Foco 89"]);
  assert.equal(schedule.outrosFocosForaDaLicao, 145);
  const anchors = ["Texto literal", "Segundo trecho"].map(verificationExcerpt =>
    ({ humanLocator: "p. 12", selector: { exact: "Texto literal" }, verificationExcerpt }));
  const occurrences = [{ slot: "content", quote: "Uma frase citada" }];
  const screen = { auditoriaPedagogica: { basis: { studyUnits: [], microsequence: {},
    citations: [{ links: [{ anchors, occurrences }] }] } } };
  const copy = structuredClone(screen);
  const projected = reviewMaterial(screen).auditoriaPedagogica.basis.citations[0].links[0];
  assert.deepEqual(projected.anchors[0], { humanLocator: "p. 12", selector: { exact: "Texto literal" } });
  assert.deepEqual(projected.anchors[1], anchors[1]);
  assert.deepEqual(projected.occurrences, occurrences);
  assert.deepEqual(screen, copy);
});

test("uma passagem literal longa demais volta à localização sem alterar a leitura nem cortar frases", async () => {
  const texto = "📍".repeat(283) + " A travessia não é permitida.";
  const screen = { conteudo: [{ texto }], atividade: { pergunta: "Há passagem?" } };
  const reading = { trecho: texto, apoio: texto, interpretacao: "Não.", premissa: "Fechamento.", origem: "tela" };
  const selected = await locateReading(screen, reading, async () => ({ trecho: "A travessia não é permitida." }));
  const fixed = await locatePremise(screen, [], selected, async () => ({ numero: 1, apoio: "não é permitida" }));
  assert.deepEqual(fixed, { ...reading, trecho: "A travessia não é permitida.", apoio: "não é permitida" });
  const valid = { ...reading, trecho: "📍".repeat(283), apoio: "📍".repeat(283) };
  assert.equal(await locateReading(screen, valid, assert.fail), valid);
  assert.equal(await locatePremise(screen, [], valid, assert.fail), valid);
  await assert.rejects(locatePremise(screen, [], selected, async () => ({ numero: 1 })), /premissa/);
});

test("a emenda reúne o mesmo campo sem trocar o apoio de cada ocorrência", async () => {
  const { change, links, sources } = relocationFixture();
  const link = links[1];
  link.occurrences.push({ ...link.occurrences[0], quote: "Outro trecho." });
  let calls = 0;
  await relocateRepair(change, links, async id => sources.get(id), async query => {
    calls++;
    assert.equal(query.vinculos.length, 2);
    assert.equal(query.vinculos[1].anterior, "Outro trecho.");
    return { escolhas: [{ vinculo: 1, trecho: "regra seis", apoio: "Passagem exata", motivo: "regra" },
      { vinculo: 2, trecho: "fonte inventada", apoio: "obra B", motivo: "relação" }] };
  });
  assert.equal(calls, 1);
  assert.deepEqual(change.fontes[1].ocorrencias.map(o => o.trecho), ["regra seis", "fonte inventada"]);
});

test("a emenda relocaliza no próprio campo quando o novo juízo confirmou a mesma passagem", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  const before = structuredClone(change.conteudo);
  change.conteudo.content[1].data.text = "Outra regra. Condição nova.";
  const calls = [];
  const check = async ctx => {
    calls.push(ctx.proximoPasso.operacao);
    return { campos: [{ campo: 1, motivo: "A nova regra é amparada.", apoios: [{ frase: 1, passagem: 1 }] }] };
  };
  await relocateRepair(change, links, async id => sources.get(id), check, before);
  assert.deepEqual(calls, ["fundamentar_emenda"]);
  assert.deepEqual(change.fontes[0].ocorrencias, [{ lugar: "conteudo", recurso: 2, trecho: "Outra regra." }]);
  const unrelated = structuredClone(change);
  delete unrelated.fontes;
  const mixed = async ctx => {
    if (ctx.campos) return { campos: [{ campo: 1, motivo: "Sem apoio.", apoios: [] }] };
    return { pendencia: "Regra sem apoio na obra." };
  };
  await assert.rejects(relocateRepair(unrelated, links, async id => sources.get(id), mixed, before), /sem apoio na obra/);
});

test("o reexame integral de um campo troca a âncora só quando há fundamento explícito na mesma obra", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  const link = links[0];
  link.occurrences.push({ ...link.occurrences[0], occurrenceId: "outro", quote: "Fim.", prefix: null, suffix: null });
  const source = sources.get(link.sourceId);
  source.anchors.push({ ...source.anchors[0], humanLocator: "página 8", anchorId: "outra",
    selector: { exact: "A nova passagem da obra A." } });
  const before = structuredClone(change.conteudo);
  change.conteudo.content[1].data.text = "A regra corrigida. A ressalva pertinente.";
  const run = revisou => relocateRepair(change, links, async id => sources.get(id), async ctx => {
    if (!ctx.campos) return { pendencia: "É preciso reler." };
    if (revisou) assert.equal(ctx.campos[0].anteriores.length, 2);
    return { campos: [{ campo: 1, revisou, motivo: "A página 8 esclarece o caso.",
      apoios: [{ frase: 1, passagem: 2 }, { frase: 2, passagem: 2 }] }] };
  }, before);
  await assert.rejects(run(false), /preciso reler/u);
  await run(true);
  assert.deepEqual(change.fontes.map(item => item.ancoras), [["página 8"]]);
  assert.equal(change.fontes[0].ocorrencias.length, 2);
});

test("ao receber várias escolhas para um só vínculo, corrige só o formato e confere o campo", async () => {
  const { change, links, sources } = relocationFixture();
  const calls = [];
  await relocateRepair(change, links, async id => sources.get(id), async ctx => {
    calls.push(ctx);
    if (!ctx.recusa) return { relocalizacao: [{ numero: 1 }, { numero: 2 }] };
    return { numero: 1, motivo: "Passagem exata." };
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].campoCorrigido, calls[0].campoCorrigido);
  assert.equal(change.fontes[1].ocorrencias[0].trecho, change.conteudo.content[0].data.text);
});

test("vários apoios da mesma passagem cabem em vínculos sucessivos sem perder ocorrências", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  const before = structuredClone(change.conteudo);
  const clauses = Array.from({ length: 18 }, (_, i) => "Regra número " + (i + 1) + ".");
  change.conteudo.feedback[0].data.text = clauses.join(" ");
  await relocateRepair(change, links, async id => sources.get(id), async () => ({
    campos: [{ campo: 1, motivo: "As regras permanecem.", apoios: clauses.map((_, i) => ({ frase: i + 1, passagem: 1 })) }]
  }), before);
  assert.deepEqual(change.fontes.map(link => link.ocorrencias.length), [16, 3]);
  assert.deepEqual(change.fontes.flatMap(link => link.ocorrencias.map(o => o.trecho)), ["trecho estável", ...clauses]);
  assert.ok(change.fontes.every(link => link.ancoras[0] === "página 4" && link.fonte === 2));
});

test("dois trechos deslocados podem selecionar frases da âncora sem redigitar o PDF nem aceitar outro documento", async () => {
  const { change, links, sources } = relocationFixture();
  const link = links[1];
  link.occurrences.push({ ...link.occurrences[0], quote: "Outro trecho." });
  const run = (apoio, passagem) => relocateRepair(change, links, async id => sources.get(id), async query => {
    assert.equal(query.originais[0].texto, "Passagem exata da obra B.");
    return { escolhas: [{ vinculo: 1, trecho: "regra seis", passagem: 1, motivo: "regra" },
      { vinculo: 2, trecho: "fonte inventada", passagem, apoio, motivo: "relação" }] };
  });
  await assert.rejects(run(undefined, 2), { code: "invalid_turn" });
  await assert.rejects(run("Passagem exata da obra A.", 1), { code: "invalid_turn" });
  await run(undefined, 1);
  assert.deepEqual(change.fontes[1].ocorrencias.map(o => o.trecho), ["regra seis", "fonte inventada"]);
});

test("o retorno identificado na comparação do capítulo pode ser corrigido sem reescrever a tela", async () => {
  const { repairUnitTitles } = await import("../../src/assist/courseAuthoringInspection.js");
  const unit = { title: "Cores", role: "practice", response: choiceResponse(),
    feedback: [paragraph("Compare a segunda amostra com a primeira.")] };
  const saved = { parentId: "a", content: unit };
  const repair = { alvo: { consulta: true }, motivos: [{ dimension: "feedback",
    evidence: ["A segunda alternativa troca a condição.", "Compare a segunda amostra"] }] };
  const check = (...other) => repairUnitTitles([saved, ...other], "a", repair);
  assert.deepEqual(check({ ...saved, parentId: "b" }), ["Cores"]);
  assert.deepEqual(check({ ...saved, content: { ...unit, title: "Texturas" } }), []);
  repair.motivos.push({ dimension: "alignment", evidence: ["A segunda alternativa troca a condição."] });
  assert.deepEqual(check(), []);
  repair.motivos.pop();
  repair.motivos[0].evidence[0] = unit.response.data.question;
  assert.deepEqual(check(), []);
  repair.motivos[0].evidence.length = 0;
  assert.deepEqual(check(), []);
});

test("esvaziar conteúdo exige rever a composição sem alterar o original", async () => {
  const { amendUnit } = await import("../../src/assist/courseAuthoringInspection.js");
  const studyUnit = { title: "Linha", role: "theory", content: [paragraph("Primeiro dia.")] };
  const run = (campo, modo, texto) => amendUnit({ unidade: "Linha", trocas: [{ campo, modo, texto }] },
    { studyUnits: [{ studyUnit }] });
  await assert.rejects(run(1, "substituir", ""), { code: "invalid_turn", recompose: true });
  await assert.rejects(run(2, "substituir", ""), error => error.code === "invalid_turn" && !error.recompose);
  await assert.rejects(run(1, "acrescentar", " "), error => error.code === "invalid_turn" && !error.recompose);
  assert.equal(studyUnit.content[0].data.text, "Primeiro dia.");
});

test("a emenda aceita o ordinal decimal exato sem coerção de outros valores", async () => {
  const { amendUnit } = await import("../../src/assist/courseAuthoringInspection.js");
  const studyUnit = { title: "Linha", role: "theory", content: [paragraph("Primeiro dia.")] };
  const run = (...fields) => amendUnit({ unidade: "Linha",
    trocas: fields.map(campo => ({ campo, modo: "substituir", texto: "Segundo dia." })) },
  { studyUnits: [{ studyUnit }] });
  assert.deepEqual(await run("1"), await run(1));
  for (const bad of [true, "1.0", "01", "1e0", "+1", [1], 0, "2"]) await assert.rejects(run(bad), /campo/u);
  await assert.rejects(run(1, "1"), /campo/u);
});


test("o diagnóstico reconhece o comentário salvo e recusa identificadores e texto de outra tela", async () => {
  const { diagnoseFocus } = await import("../../src/assist/courseAuthoringRevision.js");
  const view = { explicacoes: [{ conteudo: { content: [paragraph("Duas cores.")] } }],
    studyUnits: [{ studyUnit: { title: "Uma opção", role: "practice",
      content: [paragraph("Uma cor.")], response: choiceResponse() } }] };
  const run = trecho => diagnoseFocus(view, "Cor", "Revise.", {}, () => ({
    relato: ["Leia a pergunta.", "Compare as alternativas."],
    trechos: [{ posicao: 0, trecho: "Duas cores." }, { posicao: 1, trecho }]
  }));
  assert.equal(await run("A segunda alternativa troca a condição."), "Leia a pergunta.\nCompare as alternativas.");
  for (const wrong of ["Duas cores.", "resposta-inventada", "Azul inventado A primeira"]) {
    await assert.rejects(run(wrong), /passagem literal/u);
  }
});

test("o mapa conserva a ordem e separa cabeçalhos de texto sem modificar o original", async () => {
  const { planningEvidence } = await import("../../src/assist/courseAuthoringDocuments.js");
  const trecho = "Folha um\n## Medidas\nA régua mede comprimentos.\n3.1 · Volumes e massas\nA massa é medida com uma balança.\n4 · Densidade";
  const original = [{ passagens: [{ pagina: 2, trecho }, { linha: 4, trecho: "3.1 kg" }] }];
  const [projected] = planningEvidence(original);
  assert.equal(original[0].passagens[0].trecho, trecho);
  assert.equal(projected.passagens[0].pagina, 2);
  const parts = projected.passagens[0].trecho;
  assert.equal(parts.map(part => part.texto ?? part.cabecalho).join("\n"), trecho);
  assert.deepEqual(parts.at(-1), { cabecalho: "4 · Densidade" });
  assert.ok(projected.passagens[0].somenteNosCabecalhos.includes("densidade"));
  assert.ok(!projected.passagens[0].somenteNosCabecalhos.includes("massa"));
  assert.deepEqual(projected.passagens[1], original[0].passagens[1]);
});


test("a proposta confere a afirmação exclusiva de um cabeçalho e preserva o alcance confirmado", async () => {
  const { planningEvidence, confrontHeadings } = await import("../../src/assist/courseAuthoringDocuments.js");
  const draft = { titulo: "Medidas", objetivo: "Comparar grandezas", texto: "O trecho explica volume e área.",
    escopo: "planejamento" };
  const input = [{ passagens: [{ pagina: 1, trecho: "## Volume e área\nMedimos os lados e calculamos a área." }] }];
  const review = async ({ revisar }) => {
    assert.deepEqual(revisar, ["volume"]);
    return { ...draft, texto: "O volume é citado. A área é calculada.", escopo: "producao" };
  };
  const result = await confrontHeadings(draft, "Volume e área.", planningEvidence(input), review);
  assert.equal(result.escopo, draft.escopo);
  assert.match(result.texto, /citado/u);
  await assert.rejects(confrontHeadings(draft, "Medidas", planningEvidence(input), () => ({})), /fundamentação/u);
  input.push({ passagens: [{ linha: 5, trecho: "O volume é o produto de três medidas." }] });
  assert.equal(await confrontHeadings(draft, "Medidas", planningEvidence(input), assert.fail), draft);
});


test("a mesma opção com comentários sucessivamente recusados não reinicia a tentativa", async () => {
  const { feedbackTargets, reviewHistory, unresolvedTask } = await import("../../src/assist/courseAuthoringInspection.js");
  const response = choiceResponse();
  const find = quote => feedbackTargets({ response }, [{ dimension: "feedback", evidence: [quote] }]);
  const before = { alvo: { unidade: 5 }, foco: "Cores", revisao: 18, retornos: find("troca a condição.") };
  const [prior] = reviewHistory([], before);
  response.data.options[1].feedback = "Não foram contados os azuis.";
  const after = { ...before, revisao: 19, retornos: find("contados os azuis.") };
  assert.equal(unresolvedTask(prior, after), true);
  assert.equal(unresolvedTask(prior, { ...after, retornos: find("a prevista.") }), false);
  assert.equal(unresolvedTask(prior, { ...after, alvo: { unidade: 6 } }), false);
  response.data.options[0].feedback = response.data.options[1].feedback;
  assert.deepEqual(find("contados os azuis."), []);
});

test("uma sequência usa os mesmos dados para novas decisões e mantém a fonte no parágrafo", async () => {
  const { prepareTeaching, rowMatches } = await import("../../src/assist/courseAuthoringRevision.js");
  const table = { package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["Cor", "Caixa"], rows: [["Azul", "A"], ["Verde", "B"], ["Azul", "C"]] } };
  const counts = () => rowMatches([table], true)[0].contagemLiteral.map(item => item.distintosNaoVazios);
  assert.deepEqual(counts(), [2, 3]);
  table.data.rows[2][0] = "Laranja";
  assert.deepEqual(counts(), [3, 3]);
  const input = { avanco: { posicao: 3 }, baseComum: { premissas: ["Regra"] }, planoDoFoco: { cobertura: [{ posicao: 2 }] },
    loteEmEdicao: { indiceDoCapitulo: {}, representacoes: [table] },
    biblioteca: [{ numero: 1, locais: ["p. 1"], trechos: [{ local: "p. 1", trecho: "Uma regra." }] }],
    contratos: [{ aplicacaoPedagogica: { properties: { explicacoes: { items: {
      anyOf: [{ properties: { formas: { items: { enum: ["contrast"] } } } }] } } } } }] };
  const build = prepareTeaching(input, { position: 1, teach: [{ posicao: 3 }, { posicao: 7 }] });
  const step = (ideia, titulo, bloco) => ({ titulo, ideia, formas: ["contrast"], blocos: [bloco] });
  const first = step(3, "As cores", { texto: "Veja as cores.", recurso: 1, passagens: [1] });
  const last = step(7, "As caixas", { texto: "Agora compare as caixas.", passagens: [1] });
  const { unidades } = build({ passos: [first, last], cobertura: [2] });
  assert.deepEqual(unidades.map(u => u.aplicacaoPedagogica.ideiasIntroduzidas), [[3], [7]]);
  assert.equal(unidades[0].conteudo.content[0].data.text, "Veja as cores.");
  assert.deepEqual(unidades[0].conteudo.content[1], table);
  assert.equal(unidades[0].fontes[0].ocorrencias[0].recurso, 1);
  assert.throws(() => build({ passos: [first, { ...last, ideia: 9 }], cobertura: [2] }), /ideia/u);
});

test("a releitura pede só a prática omitida sem preencher citações pelo estudante", async () => {
  const { verifyReread } = await import("../../src/assist/courseAuthoringInspection.js");
  const unit = { id: "u", title: "Quadro", content: [paragraph("Leia a informação a seguir.")],
    response: choiceResponse("Que cor foi usada?"), feedback: [paragraph("A regra exige o azul.")] };
  const view = { explicacoes: [{ conteudo: { content: [paragraph("Uma regra de cor.")] } }],
    studyUnits: [{ studyUnit: unit }] };
  const run = (send) => verifyReread(view, { decisao: "manter", motivo: "Uso correto.",
    capitulo: "Uma regra de cor.", unidades: [{ trecho: "Leia a informação", pergunta: "", retorno: "" }] }, ["u"], send);
  let calls = 0;
  await run(async ctx => {
    calls++;
    assert.equal(ctx.posicao, 1);
    assert.equal(ctx.unidade.title, "Quadro");
    return { pergunta: unit.response.data.question, retorno: "A regra exige o azul." };
  });
  assert.equal(calls, 1);
  await assert.rejects(run(async () => ({ pergunta: "Qual a cor?", retorno: "Uma regra de cor." })), { code: "invalid_turn" });
});

test("a emenda conserva o destino de frases iguais em campos diferentes e na mesma passagem", async () => {
  const { resolveHumanSourceOccurrences } = await import("../../supabase/functions/_shared/aralearn-authoring/courseHumanMaterialization.js");
  const { change, links, sources } = relocationFixture();
  links.pop();
  const before = structuredClone(change.conteudo);
  const shared = "A taxa está incluída.";
  for (const o of change.conteudo.response.data.options) o.feedback = shared;
  change.conteudo.feedback[0].data.text = "Primeiro grupo. " + shared + " Segundo grupo. " + shared;
  await relocateRepair(change, links, async id => sources.get(id), async ctx => ({
    campos: ctx.campos.map(field => ({ campo: field.campo, motivo: "A regra se aplica nos dois grupos.",
      apoios: field.frases.filter(f => f.texto === shared).map(f => ({ frase: f.frase, passagem: 1 })) }))
  }), before);
  const requested = change.fontes[0].ocorrencias;
  const saved = await resolveHumanSourceOccurrences({ requested, content: change.conteudo, identityPrefix: "teste", newId: async s => s });
  assert.deepEqual(saved.filter(x => x.slot === "response").map(x => x.path).sort(), ["options[0].feedback", "options[1].feedback"]);
  const comments = saved.filter(x => x.slot === "feedback");
  assert.equal(comments.length, 2);
  assert.notEqual(comments[0].prefix, comments[1].prefix);
});

test("a proposta ajustada confere lacunas novamente no corpo do documento e nas instruções vigentes", async () => {
  const { confrontHeadings } = await import("../../src/assist/courseAuthoringDocuments.js");
  const draft = { titulo: "Curso de medidas", objetivo: "Medir a área", texto: "Falta uma regra para a área." };
  const docs = [{ passagens: [{ trecho: "O produto dos lados do retângulo fornece a área." }] }];
  const history = [{ role: "user", text: "Explique a área." }, { role: "assistant", text: "Faltaria uma fórmula." },
    { role: "user", text: "Confira a ressalva." }];
  const result = await confrontHeadings(draft, history.at(-1).text, docs, async input => {
    assert.deepEqual(input.pedidosAnteriores, ["Explique a área."]);
    assert.deepEqual(input.passagens, docs);
    return { ...draft, texto: "A regra consta do trecho." };
  }, history);
  assert.equal(result.texto, "A regra consta do trecho.");
  assert.equal(await confrontHeadings(draft, "Confira.", [], assert.fail, history), draft);
});

test("Um comentário sobre o caso é confrontado com o dado exibido, mesmo se outro parecer perdeu a citação", async () => {
  const { checkFeedback } = await import("../../src/assist/courseAuthoringInspection.js");
  const unit = {
    content: [{ id: "in", package: "aralearn.resource.paragraph", version: "1.0.0",
      data: { text: "A amostra inteira ficou ao sol." } },
    { id: "tab", package: "aralearn.resource.table", version: "1.0.0",
      data: { columns: ["Ponto", "Cor"], rows: [["Norte", "Verde"], ["Sul", "Azul"]] } }],
    response: { id: "r", package: "aralearn.response.choice", version: "1.0.0", data: {
      selectionMode: "single", selectionCriterion: "correct", question: "Qual ponto foi observado?",
      answerIds: ["a"], options: [{ id: "a", kind: "text", text: "Norte", feedback: "Norte ficou na sombra." },
        { id: "b", kind: "text", text: "Leste", feedback: "No Sul a cor era verde." }] } }
  };
  const one = { numero: 1, estado: "contradicao", trecho: "ficou na sombra", base: "a fonte não diz",
    correcao: "Conferir luz." };
  const two = { numero: 2, estado: "contradicao", trecho: "No Sul a cor era verde", base: "Azul", bloco: 2, linha: 2,
    correcao: "Na linha do Sul a cor é azul." };
  const run = (...analise) => checkFeedback(unit, [], async ({ caso }) => {
    assert.deepEqual(caso[1].data.rows[1], { linha: 2, valores: ["Sul", "Azul"] });
    return { analise };
  });
  const result = await run(one, two);
  assert.deepEqual(result, [{ trecho: two.trecho, correcao: two.correcao }]);
  assert.equal((await run({ ...one, base: "inteira ficou ao sol" }, two)).length, 2);
  for (const bad of [{ linha: 1 }, { bloco: 1 }, { base: "Leste" }, { bloco: undefined, linha: undefined }]) {
    await assert.rejects(run(one, { ...two, ...bad }), { code: "invalid_turn" });
  }
  assert.deepEqual(unit.content[1].data.rows[1], ["Sul", "Azul"]);
  const narrative = structuredClone(unit);
  narrative.content[1].data.rows[1][1] = "A primeira faixa era azul. Na segunda havia 15 sinais.";
  const check = base => checkFeedback(narrative, [], async () => ({ analise: [one, { ...two, base }] }));
  assert.deepEqual(await check("A primeira faixa era azul."), result);
  for (const bad of ["azul.", "5 sinais.", "faixa era azul", "Azul", "Sul A primeira faixa era azul."]) {
    await assert.rejects(check(bad), { code: "invalid_turn" });
  }
  unit.content[1].data.rows[0][1] = "Azul";
  assert.equal((await run(one, { ...two, bloco: undefined, linha: undefined })).length, 1);
  await assert.rejects(run(one, { ...two, bloco: 2, linha: 9 }), { code: "invalid_turn" });
  assert.deepEqual(await run({ numero: 1, estado: "confere" }, { numero: 2, estado: "confere" }), []);
});

test("Um parágrafo deslocado pela inserção preserva apenas as citações inequívocas do mesmo percurso", async () => {
  const { change, links, sources } = relocationFixture();
  links.pop();
  const before = structuredClone(change.conteudo);
  const paragraph = change.conteudo.content[1];
  const oldId = paragraph.id;
  const oldLinks = structuredClone(links);
  paragraph.id = "novo-destino";
  change.conteudo.content.splice(1, 0, { id: oldId, package: "aralearn.resource.table",
    version: "1.0.0", data: { columns: ["Medida"], rows: [["7"]] } });
  const load = id => sources.get(id);
  const judge = async request => ({ campos: request.campos.map(({ campo }) => ({
    campo, motivo: "Exemplo ilustrativo sem regra nova.", apoios: []
  })) });
  await relocateRepair(change, links, load, judge, before);
  assert.equal(change.fontes[0].ocorrencias[0].recurso, 3);
  assert.equal(change.fontes[0].ocorrencias[0].trecho, links[0].occurrences[0].quote);
  assert.deepEqual(links, oldLinks);
  assert.equal(before.content[1].id, oldId);
  const copy = structuredClone(change.conteudo);
  copy.content.push({ ...paragraph, id: "outro" });
  await assert.rejects(relocateRepair({ conteudo: copy }, links, load, judge, before), /campo citado/);
  const cross = structuredClone(change.conteudo);
  cross.feedback.push(cross.content.pop());
  cross.content.push({ ...cross.content[1], id: "outra-tabela" });
  await assert.rejects(relocateRepair({ conteudo: cross }, links, load, judge, before), /campo citado/);
});

test("uma citação visível que atravessa código volta a fragmentos literais do mesmo campo", async () => {
  const screen = localizedReviewScreen();
  const unit = screen.auditoriaPedagogica.basis.studyUnits[0].content;
  unit.feedback[0].data.text = "Aqui, `azul` marca a entrada e `verde` indica a saída.";
  const quote = "azul marca a entrada e verde indica a saída.";
  const run = text => localizeReport(screen, { outcome: "consistent", verified: true,
    evidence: [OWN_TEXT, QUESTION, text] }, () => ({ evidence: [] }));
  const saved = await run(quote);
  assert.deepEqual(saved.evidence.slice(2), ["azul", "marca a entrada e", "verde", "indica a saída."]);
  await assert.rejects(run(quote.replace("entrada", "saída")), { code: "invalid_turn" });
});

test("uma justificativa longa não pede novo voto nem muda as outras pendências", async () => {
  const screen = localizedReviewScreen();
  const long = "Falta informação. ".repeat(42);
  const report = { outcome: "needs_attention", findings: [
    { dimension: "sufficiency", reason: long }, { dimension: "feedback", reason: "A data está errada." }] };
  const result = await localizeReport(screen, report, async query => {
    assert.deepEqual(query.motivos, [long]);
    return { motivos: ["Falta informação para escolher."] };
  });
  assert.equal(result.outcome, "needs_attention");
  assert.equal(result.findings[0].dimension, "sufficiency");
  assert.deepEqual(result.findings[1], report.findings[1]);
  assert.equal(report.findings[0].reason, long);
  await assert.rejects(localizeReport(screen, report, async () => ({ outcome: "consistent" })));
});
