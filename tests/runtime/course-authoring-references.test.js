import test from "node:test";
import assert from "node:assert/strict";
import * as steps from "../../src/assist/courseAuthoringSteps.js";

function curriculum() {
  const base = { id: "a", title: "Classificação" };
  const sibling = { id: "b", title: "Classificação" };
  const focus = { id: "c", title: "Entrega", dependencyMicrosequenceIds: ["a"] };
  const future = { id: "d", title: "Depois" };
  return {
    curriculum: { modules: [{ lessons: [{ microsequences: [base, sibling] }, { microsequences: [focus, future] }] }] },
    parts: [{ microsequences: [base, sibling, future].map(m => ({ ...m, studyUnitCount: 1 })) }],
    instructionalAnalysisUnits: ["Classificar pelo símbolo", "Classificar pela cor", "Classificar pelo símbolo impresso",
      "Conferir envelope", "Abrir envelope"].map((statement, i) => ({
      statement, id: "idea-" + i, position: i, introducedAt: [0, 2, 4].includes(i) ?
        { didacticMicrosequenceId: ["a", null, "b", null, "d"][i], studyUnitId: "u" + i } : null
    })),
    curriculumScopeItems: [{ statement: "Distinguir as cores", curriculumTargets: [{ didacticMicrosequenceIds: ["a"] }] }]
  };
}

function compose(data, analise = [4]) {
  const index = steps.summarizeProduction(data);
  const context = { proximoPasso: { foco: index.ordem[2], vinculos: { analise } },
    indiceConfirmado: index, resultados: [], contratos: [], guias: [], componentes: [] };
  steps.composeContext(context, null, []);
  return context;
}

const chapter = (ideias, papel = "revisited") => ({
  microssequencia: "Entrega", unidades: [],
  explicacoes: [{ conteudo: { content: [{ package: "aralearn.resource.paragraph",
    data: { text: "A cor apenas indica a turma. O símbolo determina a oficina." } }] },
  reconciliacao: [{ recurso: 1, papel, ideias, requisitos: [], motivo: "Retoma a classificação" }] }]
});

test("a retomada usa os IDs da introdução e da dependência, sem importar cobertura ou homônimos", () => {
  const plan = curriculum();
  plan.curriculum.modules[0].lessons[1].microsequences[0].dependencyMicrosequenceIds.push("d", "desconhecida");
  const context = compose(plan);
  const local = context.planoDoFoco;
  assert.deepEqual(local.retomadas, [{ posicao: 1, enunciado: "Classificar pelo símbolo", ensinadaNoFoco: 1 }]);
  assert.deepEqual(local.ideias.map(i => i.posicao), [4]);
  assert.deepEqual(local.aindaSemIntroducao, local.ideias);
  assert.match(context.tarefa, /retomadas/u);
  assert.equal(compose(plan, [1, 4]).planoDoFoco.retomadas, undefined);
  const reopened = JSON.parse(JSON.stringify(plan));
  reopened.instructionalAnalysisUnits[0].introducedAt = null;
  assert.equal(compose(reopened).planoDoFoco.retomadas, undefined);
  for (const remove of [p => { p.parts[0].microsequences[0].studyUnitCount = 0; },
    p => { delete p.instructionalAnalysisUnits[0].introducedAt.studyUnitId; },
    p => { p.curriculum.modules[0].lessons[1].microsequences[0].dependencyMicrosequenceIds = ["b"]; }]) {
    const edited = structuredClone(plan);
    remove(edited);
    assert(!compose(edited).planoDoFoco.retomadas?.some(i => i.posicao === 1));
  }
});

test("menção incidental não cria uma competência. Uma retomada sem base volta à reconciliação", () => {
  const plan = compose(curriculum()).planoDoFoco;
  const prior = chapter([]);
  const classify = (ids, role) => steps.classifyChapter(prior, chapter(ids, role).explicacoes[0], [], plan);
  const next = classify([1]);
  assert.deepEqual(next.explicacoes[0].conteudo, prior.explicacoes[0].conteudo);
  assert.deepEqual(classify(["Classificar pelo símbolo"]).unidades, next.unidades);
  assert.throws(() => classify([4]), /revisited[^.]+\b1\b/u);
  for (const ids of [[1, 2], [3], [4], [5], ["1"], ["Classificar pelo símbolo impresso"]]) {
    assert.throws(() => classify(ids), /introdução|retomada/iu);
  }
  assert.throws(() => classify([1], "introduced"), /retomada/iu);
  assert.equal(steps.chapterBindingFault(next, plan), undefined);
  assert.equal(steps.chapterBindingFault(chapter([], "support"), plan), undefined);
  assert.equal(steps.chapterBindingFault(chapter([4], "introduced"), plan), undefined);
  for (const draft of [prior, chapter([1, 2]), chapter([], "introduced")]) {
    const issue = steps.chapterBindingFault(draft, plan);
    assert(steps.chapterReview(draft, [issue]));
  }
  const revised = curriculum();
  revised.instructionalAnalysisUnits[0].introducedAt = null;
  assert(steps.chapterBindingFault(next, compose(revised).planoDoFoco));
});

const work = { numero: 1, locais: ["página 3, posição 1", "página 4, posição 5"], trechos: [
  { local: "página 3, posição 1", trecho: "A regra se aplica a cães." },
  { local: "página 4, posição 5", trecho: "Exceto quando indicado no registro." }] };
function lesson() {
  return { unidades: [{ conteudo: { role: "theory", content: [{ package: "aralearn.resource.paragraph", version: "1.0.0",
    data: { text: "Observe a condição do registro." } }] }, fontes: [{ fonte: 1, relacao: "supported_by",
    papeis: ["tecnica_conceitual"], ancoras: [work.locais[0]] }] }], explicacoes: [] };
}
const select = draft => steps.sourceChoices(draft, [{ code: "source_occurrence_not_located", unit: 1 }]);

test("uma afirmação apoiada só por ementa continua bloqueada sem comprovação literal na âncora", async () => {
  const { clarifySupport, requireSourceLocators } = await import("../../src/assist/courseAuthoringDocuments.js");
  const draft = lesson(), unit = draft.unidades[0], link = unit.fontes[0];
  unit.conteudo.content[0].data.text = "A regra vale para os cães.";
  link.papeis = ["escopo_curricular"];
  link.ocorrencias = [{ lugar: "conteudo", recurso: 1, trecho: unit.conteudo.content[0].data.text }];
  const original = structuredClone(draft);
  const anchor = work.trechos[0].trecho;
  const fact = { fonte: 1, trecho: anchor };
  const validate = () => requireSourceLocators(draft, []);
  for (const reply of [{ pendencia: "Título sem regra" }, { apoios: [] }, { apoios: [{ ...fact, fonte: 2 }] },
    { apoios: [{ ...fact, trecho: "A regra não vale." }] }, { apoios: [fact], pendencia: "Ressalva" }]) {
    await clarifySupport(draft, [work], async () => reply);
    assert.throws(validate, { code: "invalid_turn" });
    assert.deepEqual(draft, original);
  }
  await clarifySupport(draft, [{ ...work, trechos: [work.trechos[1]] }], assert.fail);
  await clarifySupport(draft, [work], async ({ afirmacoes, fontes }) => {
    assert.deepEqual(afirmacoes, [link.ocorrencias[0].trecho]);
    assert.deepEqual(fontes, [{ id: 1, trecho: anchor }]);
    return { apoios: [fact] };
  });
  validate();
  assert.deepEqual(link.papeis, ["tecnica_conceitual"]);
  await clarifySupport(draft, [work], assert.fail);
  original.unidades[0].fontes[0].papeis = link.papeis;
  assert.deepEqual(draft, original);
});

test("a localização separa a posição do original de uma passagem da aula e conserva a ressalva sem resumo", async () => {
  const draft = lesson();
  const selected = await select(draft);
  const ctx = { biblioteca: [work, { numero: 2, trechos: [] }], evidencias: [] };
  const req = steps.locationRequest(selected, ctx);
  assert.deepEqual(req.biblioteca, [work]);
  assert.equal(req.trechosDaAula[0].id, "A1");
  for (const invalid of [1, "1", "A0", "A01", "A2", work.locais[0]]) {
    assert.throws(() => steps.locatePassages(selected, { vinculos: [[invalid]] }), { code: "invalid_turn" });
  }
  const choice = steps.locatePassages(selected, { vinculos: [["A1"]] });
  const pair = { ...selected, sources: [selected.sources[0], selected.sources[0]] };
  assert.deepEqual(steps.locatePassages(pair, { rever: false, vinculos: [[["A1"]], ["A1"]] }), [[1], [1]]);
  for (const vinculos of [[[["A1"], ["A1"]], ["A1"]], [[["A1"]], ["A7"]]]) {
    assert.throws(() => steps.locatePassages(pair, { vinculos }), { code: "invalid_turn" });
  }
  const updated = steps.replaceOccurrences(draft, selected, choice);
  assert.equal(updated.unidades[0].fontes[0].ocorrencias[0].trecho, "Observe a condição do registro.");
  assert.throws(() => steps.locatePassages(selected, { rever: true, vinculos: [["A1"]] }), { code: "invalid_turn" });
  assert.throws(() => steps.replaceOccurrences(lesson(), { ...selected, position: 1 }, choice), { code: "invalid_turn" });
  draft.unidades[0].conteudo.content[0].data.text = "Texto alterado.";
  assert.throws(() => steps.replaceOccurrences(draft, selected, choice), { code: "invalid_turn" });
  assert.equal((await select(draft)).choices[0].trecho, "Texto alterado.");
});

test("uma citação parcial única acompanha a reordenação, sem englobar frases vizinhas", async () => {
  const draft = lesson();
  const u = draft.unidades[0];
  const trecho = "condição do registro";
  const mark = { lugar: "conteudo", recurso: 1, trecho };
  u.fontes[0].ocorrencias = [mark];
  u.conteudo.content.unshift({ ...u.conteudo.content[0], data: { text: "O que falta?" } });
  const selected = await select(draft);
  const updated = steps.replaceOccurrences(draft, selected, steps.locatePassages(selected, { vinculos: selected.exact }));
  assert.deepEqual(updated.unidades[0].fontes[0].ocorrencias, [{ ...mark, recurso: 2 }]);
  u.conteudo.content[0].data.text = "Outra condição do registro";
  assert.equal((await select(draft)).exact, undefined);
  u.conteudo.content[0].data.text = "Não consta.";
  u.conteudo.content[1].data.text += " Nova condição do registro.";
  assert.equal((await select(draft)).exact, undefined);
});

test("obra repetida, âncora ausente, repetida ou vencida não pode provar a localização", async () => {
  const draft = lesson();
  const selected = await select(draft);
  for (const biblioteca of [[work, work], [], [{ ...work, trechos: [] }],
    [{ ...work, trechos: [work.trechos[0], work.trechos[0]] }],
    [{ ...work, trechos: [{ ...work.trechos[0], rever: true }] }]]) {
    assert.equal(steps.locationRequest(selected, { biblioteca, evidencias: [] }), undefined);
  }
});

test("a posição errada de trecho único é detectada antes da comparação, sem adivinhar entre cópias", async () => {
  const draft = lesson(), unit = draft.unidades[0];
  const block = text => ({ package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } });
  unit.conteudo.content.unshift(block("Leia o registro de hoje."));
  const mark = { lugar: "conteudo", recurso: 1, trecho: "condição do registro" };
  unit.fontes[0].ocorrencias = [mark];
  const faults = await steps.localCitationFaults(draft);
  assert.deepEqual(faults, [{ unit: 1, code: "source_occurrence_not_located" }]);
  const selection = await steps.sourceChoices(draft, faults);
  const fixed = steps.replaceOccurrences(draft, selection, steps.locatePassages(selection, { vinculos: selection.exact }));
  assert.deepEqual(fixed.unidades[0].conteudo, unit.conteudo);
  assert.deepEqual(fixed.unidades[0].fontes[0].ocorrencias, [{ ...mark, recurso: 2 }]);
  assert.deepEqual(await steps.localCitationFaults(fixed), []);
  unit.conteudo.content.push(block("Confira a condição do registro."));
  assert.deepEqual(await steps.localCitationFaults(draft), []);
  assert.equal(mark.recurso, 1);
});

function motor(text, mark) {
  return { conteudo: { content: [{ package: "aralearn.resource.paragraph", data: { text } }] },
    fontes: [{ fonte: 1, relacao: "supported_by", papeis: ["tecnica_conceitual"],
      ancoras: ["Manual do motor, p. 8"], ocorrencias: [{ lugar: "conteudo", recurso: 1, ...mark }] }] };
}

test("a emenda que perde a passagem do capítulo e da unidade exige nova decisão sobre a obra", async () => {
  const { amendTextFields } = await import("../../src/assist/courseAuthoringInspection.js");
  const original = "Inspecione a correia do motor.";
  const item = motor(original, { trecho: "correia do motor" });
  const draft = steps.transportMaterial({ explicacoes: [item], unidades: [structuredClone(item)] });
  assert.deepEqual(await steps.localCitationFaults(draft), []);
  const texto = "Inspecione o filtro de óleo.";
  for (const entry of [draft.explicacoes[0], draft.unidades[0]]) {
    await amendTextFields(entry.conteudo, [{ campo: 1, modo: "substituir", texto }]);
  }
  const before = structuredClone(draft);
  const faults = await steps.localCitationFaults(draft);
  assert.deepEqual(faults, [{ unit: 1, code: "source_occurrence_not_located" },
    { explanation: 1, code: "source_occurrence_not_located" }]);
  for (const fault of faults) {
    const selection = await steps.sourceChoices(draft, [fault]);
    assert.equal(selection.group, fault.unit ? "unidades" : "explicacoes");
    assert.equal(selection.exact, undefined);
    assert.deepEqual(selection.sources, item.fontes);
    assert.equal(steps.locationRequest(selection, { biblioteca: [] }), undefined);
    const obra = { numero: 1, trechos: [{ local: item.fontes[0].ancoras[0], trecho: original }] };
    const request = steps.locationRequest(selection, { biblioteca: [obra] });
    assert.deepEqual(request.trechosDaAula, [{ id: "A1", lugar: "conteudo", recurso: 1, trecho: texto }]);
    assert.deepEqual(request.biblioteca, [obra]);
  }
  assert.deepEqual(draft, before);
});

test("o contexto literal da ocorrência distingue repetições e não migra entre lugares", async () => {
  const text = "Meça a folga a frio. Confira a folga a quente.";
  const unit = motor(text, { lugar: "feedback", trecho: "folga", prefixo: "Meça a ", sufixo: " a frio" });
  unit.conteudo.feedback = structuredClone(unit.conteudo.content);
  const draft = { unidades: [unit], explicacoes: [] };
  assert.deepEqual(await steps.localCitationFaults(draft), []);
  for (const change of [text.replace("Meça", "Confira"), text.replace("frio", "quente")]) {
    unit.conteudo.feedback[0].data.text = change;
    const faults = await steps.localCitationFaults(draft);
    assert.deepEqual(faults, [{ unit: 1, code: "source_occurrence_not_located" }]);
    assert.equal((await steps.sourceChoices(draft, faults)).exact, undefined);
  }
  delete unit.conteudo.feedback;
  assert.deepEqual(await steps.localCitationFaults(draft), [{ unit: 1, code: "source_occurrence_not_located" }]);
});

test("uma cópia em campo inteiro e outra dentro de uma frase não autorizam realocação", async () => {
  const trecho = "filtro de óleo";
  const unit = motor("Verifique a correia.", { trecho });
  unit.conteudo.content.push(...motor(trecho).conteudo.content, ...motor("Troque o filtro de óleo.").conteudo.content);
  const draft = { unidades: [unit], explicacoes: [] };
  assert.deepEqual(await steps.localCitationFaults(draft), []);
  assert.equal((await select(draft)).exact, undefined);
  unit.conteudo.content = [];
  unit.conteudo.title = trecho;
  const faults = await steps.localCitationFaults(draft);
  assert.deepEqual(faults, [{ unit: 1, code: "source_occurrence_not_located" }]);
  assert.equal(await steps.sourceChoices(draft, faults), undefined);
});

test("a repetição literal na mesma folha exige nova decisão antes da gravação", async () => {
  const trecho = "folga";
  const text = "Meça a folga a frio. Confira a folga a quente.";
  const unit = motor(text, { trecho });
  const draft = { unidades: [unit], explicacoes: [] };
  const faults = await steps.localCitationFaults(draft);
  assert.deepEqual(faults, [{ unit: 1, code: "source_occurrence_not_located" }]);
  const selection = await steps.sourceChoices(draft, faults);
  assert.equal(selection.exact, undefined);
  const full = selection.choices.find(c => c.trecho === text);
  assert.ok(full);
  const fixed = steps.replaceOccurrences(draft, selection,
    steps.locatePassages(selection, { vinculos: [["A" + full.numero]] }));
  assert.deepEqual(fixed.unidades[0].fontes[0].ocorrencias, [{ lugar: "conteudo", recurso: 1, trecho: text }]);
  assert.deepEqual(await steps.localCitationFaults(fixed), []);
});

test("o capítulo realoca só a ocorrência inequívoca e deixa cópias ambíguas ao serviço", async () => {
  const trecho = "troca do filtro";
  const item = motor("Faça a " + trecho + " a cada 10 mil km.", { trecho });
  item.conteudo.content.unshift(...motor("Confira o nível do óleo.").conteudo.content);
  const draft = { explicacoes: [item], unidades: [] };
  const faults = await steps.localCitationFaults(draft);
  assert.deepEqual(faults, [{ explanation: 1, code: "source_occurrence_not_located" }]);
  const selection = await steps.sourceChoices(draft, faults);
  assert.ok(selection.exact);
  const fixed = steps.replaceOccurrences(draft, selection, steps.locatePassages(selection, { vinculos: selection.exact }));
  assert.deepEqual(fixed.explicacoes[0].fontes[0].ocorrencias, [{ lugar: "conteudo", recurso: 2, trecho }]);
  assert.deepEqual(await steps.localCitationFaults(fixed), []);
  item.conteudo.content.push(...motor("A " + trecho + " usa junta nova.").conteudo.content);
  assert.deepEqual(await steps.localCitationFaults(draft), []);
  const forced = [{ code: "source_occurrence_not_located", explanation: 1 }];
  assert.equal((await steps.sourceChoices(draft, forced)).exact, undefined);
});

test("um local da obra em alvo é um erro anterior à comparação, um rótulo de parte é legítimo", async () => {
  const draft = lesson();
  const mark = { lugar: "conteudo", recurso: 1, trecho: "Observe a condição do registro.", alvo: "Título" };
  draft.unidades[0].fontes[0].ocorrencias = [mark];
  assert(steps.locationRequest(await select(draft), { biblioteca: [work] }));
  assert.equal(steps.misplacedAnchors(draft).length, 0);
  mark.alvo = work.locais[0];
  const faults = steps.misplacedAnchors(draft);
  assert.equal(faults.length, 1);
  assert.equal(faults[0].unit, 1);
  const selection = await steps.sourceChoices(draft, faults);
  assert.deepEqual(selection.sources, draft.unidades[0].fontes);
  const revised = steps.replaceOccurrences(draft, selection, [[1]]);
  assert.equal(steps.misplacedAnchors(revised).length, 0);
  assert.equal(revised.unidades[0].fontes[0].ocorrencias[0].alvo, undefined);
  assert.equal(mark.alvo, work.locais[0]);
});

test("a crítica à Explicação não perde o capítulo quando também cita uma prática", async () => {
  const { repairUnitTitles } = await import("../../src/assist/courseAuthoringInspection.js");
  const text = "Uma nova figura aparece no limite.";
  const units = [{ parentId: "foco", content: { title: "Escolha", response: { data: { question: text } } } }];
  const problem = { alvo: { consulta: true }, falha: { alvo: "O painel" },
    motivos: [{ evidence: [text] }, { evidence: ["O capítulo precisa explicar a permanência."] }] };
  assert.deepEqual(repairUnitTitles(units, "foco", problem), []);
  problem.alvo = { unidade: 1 };
  assert.deepEqual(repairUnitTitles(units, "foco", problem), ["Escolha"]);
});

test("a emenda do capítulo recebe posições atuais do repertório, sem copiar chaves de armazenamento", async () => {
  const { editableChapter } = await import("../../src/assist/courseAuthoringInspection.js");
  const plan = curriculum();
  plan.evidenceRequirements = [{ id: "r", statement: "Conferir o envelope." }];
  const saved = { conteudo: { title: "Entrega", content: [{ id: "p" }],
    reconciliation: { entries: [{ resourceId: "p", role: "introduced", reason: "Um exemplo.",
      quote: "O envelope", path: "text", analysisUnitIds: ["idea-3"], evidenceRequirementIds: ["r"] }] } } };
  const current = editableChapter(saved, plan);
  assert.deepEqual(current.reconciliacao[0].ideias, [4]);
  assert.deepEqual(current.reconciliacao[0].requisitos, [1]);
  assert.deepEqual(current.repertorio.ideias, [{ posicao: 4, enunciado: "Conferir envelope" }]);
  assert.equal(current.conteudo.reconciliation, undefined);
  assert.equal(current.reconciliacao[0].trecho, "O envelope");
  assert.equal(current.reconciliacao[0].recurso, 1);
  assert.equal(JSON.stringify(current).includes("idea-3"), false);
  const reordered = plan.instructionalAnalysisUnits.splice(3, 1);
  plan.instructionalAnalysisUnits.unshift(...reordered);
  plan.instructionalAnalysisUnits.forEach((item, i) => { item.position = i; });
  assert.deepEqual(editableChapter(saved, plan).reconciliacao[0].ideias, [1]);
  plan.instructionalAnalysisUnits.shift();
  assert.throws(() => editableChapter(saved, plan), { code: "course_revision_conflict" });
  assert.equal(saved.conteudo.reconciliation.entries.length, 1);
});

test("o programa pode delimitar o assunto sem âncora nem ocorrência de sustentação", async () => {
  const draft = lesson();
  const source = { fonte: 2, relacao: "informed_by", papeis: ["escopo_curricular"] };
  draft.unidades[0].fontes.push(source);
  const sel = await select(draft);
  assert.equal(steps.locationRequest(sel, { biblioteca: [work, { numero: 2 }] }).fontes.length, 2);
  assert.deepEqual(steps.replaceOccurrences(draft, sel, [[1], []]).unidades[0].fontes[1], source);
  assert.throws(() => steps.replaceOccurrences(draft, sel, [[1], [1]]), { code: "invalid_turn" });
  sel.sources[0].ancoras.push(work.locais[0]);
  assert.equal(steps.locationRequest(sel, { biblioteca: [work, { numero: 2 }] }), undefined);
});

test("um vínculo de outro ramo não prova a retomada, nem autoriza repetir o ensino", () => {
  const local = compose(curriculum(), [3, 4]).planoDoFoco;
  for (const role of ["introduced", "revisited"]) assert(steps.chapterBindingFault(chapter([3], role), local));
  assert(steps.chapterBindingFault(chapter([1]), { ideias: [] }));
  assert.equal(steps.chapterBindingFault(chapter([3], "established"), local), undefined);
  const use = { aplicacaoPedagogica: { ideiasUtilizadas: [3] } };
  const teach = { conteudo: { role: "theory" }, aplicacaoPedagogica: { explicacoes: [{ ideia: 3 }] } };
  assert.throws(() => steps.checkDraftProgression(null, { unidades: [use, teach] }, local), /outro ramo/u);
  steps.checkDraftProgression(null, { unidades: [teach, use] }, local);
});

test("ao compor e corrigir, recupera as bases previstas para o foco certo sem anexar as de outro ramo", async () => {
  const { supplyPlannedExcerpts } = await import("../../src/assist/courseAuthoringDocuments.js");
  const source = { sourceId: "manual", revision: 7, anchorCount: 4 };
  const variant = { ...source, sourceId: "outra" };
  const anchor = { status: "active", humanLocator: "p. 5", verificationExcerpt: "Um só registro por pedido." };
  const api = { loadCourseSources: async (id, q) => {
    assert.equal(id, "curso");
    assert.deepEqual(q, { expectedRevision: 15, mode: "source", sourceId: source.sourceId });
    return { items: [{ ...source, anchors: [anchor, { ...anchor, status: "retired" },
      { ...anchor, needsReverification: true }, { ...anchor, verificationExcerpt: null }] }] };
  } };
  const books = [{ numero: 1, titulo: "Manual" }, { numero: 2, titulo: "Manual" }];
  const plan = { curriculum: { modules: [{ lessons: [{ microsequences: [
    { id: "a", title: "Leitura", explanationPlan: { sourceIds: ["outra"] } },
    { id: "b", title: "Leitura", explanationPlan: { sourceIds: ["manual"] } }
  ] }] }] } };
  const supply = (id, client = api) => supplyPlannedExcerpts(client, "curso", 15, plan, id, [variant, source], books);
  await supply("ausente");
  assert.equal(books[1].trechos, undefined);
  await supply("b");
  assert.equal(books[0].trechos, undefined);
  assert.deepEqual(books[1].locais, ["p. 5"]);
  assert.deepEqual(books[1].trechos.map(t => t.trecho), [anchor.verificationExcerpt]);
  await supply("b", {});
  delete books[1].trechos;
  await assert.rejects(supply("b", { loadCourseSources: async () => ({ items: [variant] }) }),
    { code: "course_revision_conflict" });
});

test("a biblioteca recupera só a edição salva e as passagens vigentes quando o anexo não está na conversa", async () => {
  const { storedExcerpts } = await import("../../src/assist/courseAuthoringDocuments.js");
  const source = { sourceId: "manual", revision: 7 };
  const anchor = { status: "active", humanLocator: work.locais[0], verificationExcerpt: "A regra se aplica a cães." };
  const detail = { ...source, anchors: [anchor, { ...anchor, status: "retired" }] };
  const api = { loadCourseSources: async (id, query) => {
    assert.equal(id, "curso");
    assert.deepEqual(query, { expectedRevision: 15, sourceId: "manual", mode: "source" });
    return { items: [detail] };
  } };
  const open = () => storedExcerpts(api, "curso", 15, source);
  const selection = await select(lesson());
  const locate = async () => steps.locationRequest(selection, { biblioteca: [{ numero: 1, trechos: await open() }] });
  assert.equal((await locate()).biblioteca[0].trechos.length, 1);
  anchor.needsReverification = true;
  assert.equal(await locate(), undefined);
  detail.revision = 8;
  await assert.rejects(open(), { code: "course_revision_conflict" });
});

test("a competência e o caso são conferidos antes da gravação, mesmo ao refazer a aplicação", async () => {
  const { previewApplication } = await import("../../src/assist/courseAuthoringInspection.js");
  const unidade = "A mudança";
  const tarefa = "Decidir no instante exato da virada";
  const job = { request: "Uma questão sobre a virada.", correction: "Ciclo",
    repair: { exigencias: [{ unidade, tarefas: [tarefa] }] },
    previousChoices: [{ unidade, aplicacao: { cobertura: [4],
      praticas: [{ requisito: 3, oportunidade: "Na passagem para zero" }] } }] };
  const index = { ideias: [], requisitos: ["T1", "T2", tarefa],
    ordem: [{ titulo: "Ciclo", cobertura: [{ posicao: 4, enunciado: "Ciclo" }] }] };
  const question = "O que aparece neste instante?";
  const change = { unidade, conteudo: { title: "Novo instante", role: "practice",
    content: [{ data: { text: "O painel acaba de voltar a zero." } }], response: { data: { question } } } };
  const entry = { unidade, trecho: question, motivo: "É preciso aplicar a regra no limite.", desempenhos: ["exigido"] };
  const before = structuredClone(job);
  const call = (answer, choices = job) => previewApplication(choices, index, [change], async ctx => {
    assert.equal(ctx.escolhasAnteriores[0].pratica[0].requisito, tarefa);
    assert.equal(ctx.unidadesCorrigidas[0].conteudo.title, "Novo instante");
    assert.match(ctx.tarefa, /título/u);
    return answer;
  });
  for (const v of [{ alterar: true }, { pendencia: "A pergunta mudou." }, { conferidas: [entry, entry] },
    { conferidas: [entry], rever: true }, { conferidas: [{ ...entry, desempenhos: ["ausente"] }] },
    { conferidas: [{ ...entry, trecho: "O painel acaba de voltar a zero." }] }]) {
    await assert.rejects(call(v), { code: "invalid_turn" });
  }
  for (const pendencia of ["Falta a decisão.", "A decisão não aparece.", "Não se exige a decisão."]) {
    await assert.rejects(call({ pendencia }), { code: "invalid_turn", amendmentTargets: [unidade] });
  }
  const steps = [];
  await previewApplication(job, index, [change], async ctx => {
    steps.push(ctx);
    return { conferidas: [steps.length === 1 ? { ...entry, desempenhos: ["Exigido: decidir."] } : entry] };
  });
  assert.equal(steps.length, 2);
  assert.deepEqual(steps[0].unidadesCorrigidas, steps[1].unidadesCorrigidas);
  const retained = await call({ conferidas: [entry] });
  assert.equal(retained.draft[0].unidade, "Novo instante");
  assert.equal(retained.draft[0].praticas[0].requisito, 3);
  assert.deepEqual(await call({ alterar: true, conferidas: [entry] }), { rebuild: true });
  assert.deepEqual(await call({ conferidas: [entry] }, { ...job, previousChoices: null }), { rebuild: true });
  assert.deepEqual(job, before);
});

test("a parte selecionada no capítulo permanece identificável entre duas células com o mesmo texto", async () => {
  const { editableChapter } = await import("../../src/assist/courseAuthoringInspection.js");
  const plan = curriculum();
  const table = { id: "quadro", package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["A", "B"], rows: [["Centro", "Centro"], ["Leste", "Oeste"]] } };
  const entry = { resourceId: table.id, role: "support", reason: "Identificar o local.",
    quote: "Centro", path: "rows[0][1]", analysisUnitIds: [], evidenceRequirementIds: [] };
  const saved = { conteudo: { content: [table], reconciliation: { entries: [entry] } } };
  assert.equal(editableChapter(saved, plan).reconciliacao[0].alvo, 2);
  entry.path = "rows[2][9]";
  assert.throws(() => editableChapter(saved, plan), { code: "course_revision_conflict" });
});

test("a correção com o nome da operação em acao conserva o alvo sem aceitar envelopes conflitantes", async () => {
  const { repairCommand } = await import("../../src/assist/courseAuthoringInspection.js");
  const correcoes = [{ unidade: "A porta", conteudo: { title: "A entrada" } }];
  const title = "Pátio";
  const bare = { curso: title, correcoes };
  const request = { ...bare, acao: "aplicar_correcoes" };
  const command = { acao: "operar", operacao: "aplicar_correcoes", argumentos: { correcoes } };
  const nested = { acao: "aplicar_correcoes", argumentos: bare };
  for (const value of [bare, request, nested, { ...bare, operacao: "aplicar_correcoes" }]) {
    assert.deepEqual(repairCommand(value, title), command);
  }
  for (const extra of [{ curso: "Outra" }, { operacao: "salvar_parte" }, { argumentos: {} },
    { acao: "responder" }, { segredo: "campo inesperado" }, { correcoes: {} }]) {
    const value = { ...request, ...extra };
    assert.equal(repairCommand(value, title), value);
  }
  for (const value of [{ ...nested, argumentos: request }, { ...nested, argumentos: { ...bare, curso: "Outro" } }]) {
    assert.equal(repairCommand(value, title), value);
  }
  assert.equal(request.acao, "aplicar_correcoes");
});

test("a leitura recebe só o ensino visível da dependência atual, na posição global do percurso", async () => {
  const { dependencyTeaching } = await import("../../src/assist/courseAuthoringInspection.js");
  const plan = curriculum();
  const { lessons } = plan.curriculum.modules[0];
  lessons[0].microsequences[0].explanation = { content: [] };
  lessons[1].microsequences[0].dependencyMicrosequenceIds.push("d");
  const unit = (entityId, parentId, position, text, role = "theory") => ({
    entityId, parentId, position, content: { role, title: "Mesmo título", content: [
      { id: "p", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } }
    ], feedback: [{ id: "f", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text: "Oculto" } }] }
  });
  const units = [unit("u2", "b", 1, "Outro ramo"), unit("u4", "d", 1, "Futuro"),
    unit("u0", "a", 2, "O arco indica o lago."), unit("p", "a", 1, "Prática", "practice")];
  let loads = 0;
  const collect = async (focus = "c") => (await dependencyTeaching(plan, focus, async () => { loads++; return units; })).bases;
  assert.deepEqual(await collect("a"), []);
  assert.equal(loads, 0);
  const prior = await collect();
  assert.deepEqual(prior.map(item => item.posicao), [2]);
  assert.equal(prior[0].conteudo[0].texto, "O arco indica o lago.");
  assert.doesNotMatch(JSON.stringify(prior), /Oculto|Outro ramo|Futuro|Prática|Mesmo título/u);
  const previous = plan.instructionalAnalysisUnits[0];
  previous.introducedAt.studyUnitId = "u2";
  assert.deepEqual(await collect(), []);
  previous.introducedAt.studyUnitId = "p";
  assert.deepEqual(await collect(), []);
  previous.introducedAt = null;
  assert.deepEqual(await collect(), []);
  lessons[1].microsequences[0].dependencyMicrosequenceIds = ["b"];
  assert.deepEqual((await collect()).map(item => item.posicao), [4]);
});

test("o exame da teoria isolada pede a regra ensinada, preserva a explicação e dispensa questões alheias", async () => {
  const { previewApplication } = await import("../../src/assist/courseAuthoringInspection.js");
  const unidade = "O ciclo";
  const job = { request: "Ensine a ler o painel e faça uma pergunta.", correction: "Visor",
    previousChoices: [{ unidade, aplicacao: { ideiasIntroduzidas: [1],
      explicacoes: [{ ideia: 1, formas: ["mechanism"] }], praticas: [] } }] };
  const index = { ideias: ["Distinguir os tempos."], requisitos: ["Escolher o registro."], ordem: [] };
  const text = "O visor registra a posição no ciclo.";
  const conteudo = { role: "theory", title: unidade, content: [
    { id: "p", package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } }] };
  const check = trecho => previewApplication(job, index, [{ unidade, conteudo }], async input => {
    assert.match(input.tarefa, /apenas teorias/iu);
    assert.doesNotMatch(input.tarefa, /gabarito|alternativas/u);
    assert.match(input.tarefa, /um único/u);
    return { trecho, motivo: "A regra diferencia posição e tempo total." };
  });
  assert.deepEqual((await check(text)).draft[0].ideiasIntroduzidas, [1]);
  await assert.rejects(check(unidade), { code: "invalid_turn" });
  const valid = { trecho: text, motivo: "A explicação distingue os tempos." };
  for (const v of [{ trecho: text }, { ...valid, unidade: "Outra" }, { ...valid, pendencia: "Rever." },
    { conferidas: [{ unidade, ...valid }, { unidade, ...valid }] }]) {
    await assert.rejects(previewApplication(job, index, [{ unidade, conteudo }], async () => v), { code: "invalid_turn" });
  }
});

test("só reabre vínculos locais inválidos ou ausentes e verifica o conjunto inteiro", () => {
  const plan = compose(curriculum()).planoDoFoco;
  const draft = chapter([4], "introduced");
  const first = draft.explicacoes[0];
  first.conteudo.content.push(...Array(2).fill(first.conteudo.content[0]));
  const role = first.reconciliacao[0];
  first.reconciliacao.push({ ...role, recurso: 3, papel: "revisited" });
  const fault = steps.chapterBindingFault(draft, plan);
  const partial = steps.chapterReview(draft, [fault], plan);
  assert.deepEqual(partial.indicesValidos, [2, 3]);
  const next = [{ ...role, recurso: 2, papel: "support", ideias: [] }, { ...role, recurso: 3, papel: "established" }];
  const verify = reconciliacao => steps.classifyChapter(draft, { reconciliacao }, [], plan, partial.indicesValidos);
  assert.deepEqual(verify(next).explicacoes[0].reconciliacao, [role, ...next]);
  for (const invalid of [[role, ...next], [next[1]], [next[1], next[1]]]) assert.throws(() => verify(invalid));
  assert.throws(() => verify([next[0], { ...next[1], ideias: [] }]), err => err.amendmentTargets.at(-1) === 3);
  assert.deepEqual(steps.chapterReview(draft, [fault, { ...fault }], plan).indicesValidos, [1, 2, 3]);
  role.trecho = "A cor";
  assert.deepEqual(steps.chapterReview(draft, [fault], plan).indicesValidos, [1, 2, 3]);
});


test("uma teoria não pode transcrever todo o ensino de várias ideias do capítulo", () => {
  const material = chapter([1], "introduced");
  const text = material.explicacoes[0].conteudo.content;
  text.push({ package: text[0].package, data: { text: "Confira o símbolo no cartão." } });
  const unit = { posicao: 1, conteudo: { role: "theory", content: structuredClone(text) },
    aplicacaoPedagogica: { ideiasIntroduzidas: [1, 2] } };
  unit.conteudo.content[1].data.text = "Confira o `símbolo` no cartão.";
  const plan = { ideias: [{ posicao: 1 }, { posicao: 2 }] };
  const verify = () => steps.checkDraftProgression(material, { ...material, unidades: [unit] }, plan);
  assert.throws(verify, /capítulo/u);
  unit.aplicacaoPedagogica.ideiasIntroduzidas = [1];
  verify();
  unit.aplicacaoPedagogica.ideiasIntroduzidas = [1, 2];
  unit.conteudo.content[1].data.text = "O cartão tem um losango. Procure o mesmo desenho na porta.";
  verify();
});
