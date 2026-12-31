import assert from "node:assert/strict";
import test from "node:test";
import { encodeEvidenceDescription, representationChecks } from "../../src/domain/courseDesignParameters.js";
import { normalizeMicrosequenceExplanation } from "../../src/domain/courseExplanation.js";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import { representationCommitmentIssues } from "../../src/domain/coursePedagogicalAudit.js";
import { validateStudyUnitEnvelope } from "../../src/resources/kernel/studyUnitEnvelope.js";
import { RESOURCE_PACKAGE_REGISTRY as registry } from "../../src/resources/catalog/resourceCatalog.js";

const block = (id, name, data) => ({ id, package: "aralearn.resource." + name, version: "1.0.0", data });
const prose = (id, text) => block(id, "paragraph", { text });
const choice = (question, options, answer) => ({
  id: "escolha", package: "aralearn.response.choice", version: "1.0.0",
  data: { question, selectionMode: "single", selectionCriterion: "correct",
    options: options.map((text, index) => ({ id: "op" + index, text })), answerIds: ["op" + answer] }
});

function lesson(goal, guided, task) {
  const requirement = (id, statement, names) => {
    const refs = names.map(name => "aralearn.resource." + name + "@1.0.0");
    return { id, kind: "evidence_requirement", statement,
      description: encodeEvidenceDescription(statement, { explicacao: refs, unidades: refs }) };
  };
  const verbal = requirement("conceito", guided.operation, ["paragraph"]);
  const visual = requirement("leitura", goal, task.required);
  const practice = (requirement, position, item) => ({
    id: requirement.id, position, design: { evidenceRequirementIds: [requirement.id] },
    application: { practiceApplications: [{ evidenceRequirementId: requirement.id,
      opportunityId: "tentativa-" + position, invariantTaskOperation: requirement.statement }] },
    content: { id: requirement.id, title: item.title, position, role: "practice", topics: [], content: item.blocks,
      response: item.response, feedback: [prose("retorno", item.comment)] }
  });
  return {
    targetKind: "study_unit", targetId: "leitura", planItems: [verbal, visual],
    microsequence: { id: "ms", title: task.heading, goal,
      explanation: normalizeMicrosequenceExplanation({ title: guided.title, content: guided.chapter }) },
    studyUnits: [practice(verbal, 1, guided), practice(visual, 2, task)]
  };
}

function screen(basis) {
  const view = projectLearnerView(basis);
  assert.deepEqual(view.limitations, []);
  return view.screen;
}

function solve(basis) {
  const { content: unit } = basis.studyUnits[1];
  assert.deepEqual(validateStudyUnitEnvelope(unit, registry).errors, []);
  const correct = unit.response.data.options.filter(option =>
    registry.evaluateResponse(unit.response, { selectedIds: [option.id] }, unit).correct);
  assert.equal(correct.length, 1);
  const visible = JSON.stringify(screen(basis));
  assert.ok(!visible.includes(unit.feedback[0].data.text));
  return correct[0].id;
}

// O equivalente acessível é produzido pela mesma instância. Retire ambos só da cópia.
function without(basis, ...ids) {
  const copy = structuredClone(basis);
  const unit = copy.studyUnits[1].content;
  unit.content = unit.content.filter(b => !ids.includes(b.id));
  return copy;
}

function checkPaths(basis, id) {
  assert.deepEqual(representationCommitmentIssues(basis), []);
  assert.ok(screen({ ...basis, targetKind: "didactic_microsequence" }).conteudo.length);
  assert.ok(screen({ ...basis, targetId: "conceito" }).atividade);
  assert.deepEqual(validateStudyUnitEnvelope(basis.studyUnits[0].content, registry).errors, []);
  const chapter = structuredClone(basis);
  const { explanation } = chapter.microsequence;
  explanation.content = explanation.content.filter(b => b.id !== id);
  const gaps = copy => representationCommitmentIssues(copy).map(row => [row.requirementId, row.percurso]);
  assert.deepEqual(gaps(chapter), [["leitura", "explicacao"]]);
  assert.deepEqual(gaps(without(basis, id)), [["leitura", "unidades"]]);
}

function models(mandatory, unique, currentMandatory, currentUnique) {
  const primary = { id: "codigo", name: "codigo", type: "integer", key: "primary" };
  const names = ["Estudio", "Gravacao"];
  const diagram = block("modelo", "entity_relationship", {
    prompt: "Modelo desejado",
    entities: names.map(name => ({ id: name, name, attributes: [{ ...primary, optional: false }] })),
    relationships: [{ id: "recebe", from: "Estudio", to: "Gravacao", label: "recebe", identifying: false,
      fromCardinality: mandatory ? "one" : "zero_or_one", toCardinality: unique ? "zero_or_one" : "zero_or_many" }]
  });
  const schema = block("esquema", "database_schema", {
    prompt: "Esquema atual",
    relations: names.map(name => ({ id: name, name, attributes: [{ ...primary, nullable: false }] })),
    references: [{ id: "referencia", fromRelation: "Gravacao", fromAttribute: "estudio",
      toRelation: "Estudio", toAttribute: "codigo", cardinality: currentUnique ? "one-to-one" : "many-to-one" }]
  });
  schema.data.relations[1].attributes.push({ id: "estudio", name: "estudio", type: "integer", key: "foreign",
    nullable: !currentMandatory });
  const index = block("indice", "code", {
    prompt: "Índice atual da referência", language: "sql",
    code: "CREATE " + (currentUnique ? "UNIQUE " : "") + "INDEX ix_estudio\nON Gravacao (estudio)"
  });
  return [diagram, schema, index];
}

function recording(mandatory, unique, currentMandatory, currentUnique) {
  const rule = "Para uma gravação, leia a ponta junto a Estudio. Para um estúdio, leia a ponta junto a Gravacao.";
  const guided = {
    title: "O vínculo entre o estúdio e a gravação",
    operation: "Distinguir a função da chave estrangeira da função de NOT NULL.",
    chapter: [prose("regra", rule + " Um círculo admite zero e uma barra indica um. Três pontas admitem vários."),
      ...models(true, false, false, false),
      prose("exemplo", "As duas barras junto a Estudio exigem um estúdio por gravação. O círculo e as três pontas junto a Gravacao admitem de zero a muitas gravações no mesmo estúdio. Aqui falta exigir NOT NULL. O índice pode continuar sem UNIQUE."),
      prose("contraste", "Se o máximo fosse uma gravação por estúdio, UNIQUE impediria repetir o código do mesmo estúdio em duas gravações. Essa decisão é independente de aceitar NULL.")],
    blocks: [prose("apoio", "Uma chave estrangeira de uma só coluna aceita NULL. Vínculos informados devem apontar para linhas existentes.")],
    response: choice("O que impede que a referência fique vazia?", ["A chave estrangeira.", "A restrição NOT NULL."], 1),
    comment: "NOT NULL exige um valor. A chave estrangeira sozinha verifica o destino de um valor informado."
  };
  const changeNull = mandatory !== currentMandatory;
  const changeUnique = unique !== currentUnique;
  const task = {
    heading: "Gravações de um acervo", title: "Revisão do esquema",
    required: ["entity_relationship", "database_schema", "code"],
    blocks: models(mandatory, unique, currentMandatory, currentUnique),
    response: choice("Quais propriedades de Gravacao.estudio precisam mudar para cumprir exatamente o modelo desejado?",
      ["Manter as duas propriedades.", "Alterar só a obrigatoriedade.", "Alterar só a unicidade.", "Alterar as duas propriedades."],
      Number(changeNull) + 2 * Number(changeUnique)),
    comment: (mandatory ? "Cada gravação exige um estúdio." : "Uma gravação pode ficar sem estúdio.") +
      (unique ? " Um estúdio recebe no máximo uma gravação." : " Um estúdio pode receber várias gravações.") +
      (changeNull ? " Altere" : " Mantenha") + " a obrigatoriedade e " +
      (changeUnique ? "altere" : "mantenha") + " a unicidade dos valores informados."
  };
  return lesson("Ler os dois limites do vínculo no DER e decidir quais restrições do esquema precisam mudar.", guided, task);
}

function lockers(firstSwap, secondSwap, reverse = false) {
  function snapshot(id, title, swap, order) {
    const tickets = swap ? ["B", "A", "C"] : ["A", "B", "C"];
    return block(id, "table", { title, columns: ["Armário", "Ficha"],
      legend: "A ficha identifica o volume guardado.",
      rows: order.map(i => [String(21 + i), tickets[i]]) });
  }
  const guided = {
    title: "A ficha de cada volume", operation: "Explicar o que uma reordenação preserva.",
    chapter: [prose("regra", "Compare os pares de valores. A posição na lista pode mudar."),
      snapshot("antes", "Primeira lista", false, [1, 0]), snapshot("depois", "Segunda lista", false, [0, 1]),
      prose("guia", "O armário 21 continua com A e o 22 com B. Só a ordem mudou.")],
    blocks: [prose("apoio", "Uma consulta ordenou as linhas sem alterar os valores de cada par.")],
    response: choice("O que foi preservado?", ["A posição de cada linha.", "O conjunto de pares."], 1),
    comment: "Os pares continuam os mesmos. A ordem de exibição pode mudar a posição de uma linha."
  };
  const changed = firstSwap !== secondSwap;
  const task = {
    heading: "O guarda-volumes", title: "Conferência dos registros", required: ["table"],
    blocks: [snapshot("antes", "Às 14 h", firstSwap, [0, 1, 2]), snapshot("depois", "Às 15 h", secondSwap, reverse ? [2, 1, 0] : [2, 0, 1])],
    response: choice("O que mudou entre as duas consultas?",
      ["Só a ordem das linhas.", "A ordem das linhas e a associação entre armários e fichas."], Number(changed)),
    comment: "O armário 23 passou da última linha para a primeira e manteve a ficha C. " +
      (changed ? "Os armários 21 e 22 trocaram de ficha. A ordem não explica essa diferença."
        : "Os armários 21 e 22 também mantiveram suas fichas. A diferença está só na ordem.")
  };
  return lesson("Comparar dois estados da tabela e distinguir reordenação de mudança nos pares.", guided, task);
}

test("DER e esquema atual — as duas pontas e as restrições existentes mudam a decisão", () => {
  const baseline = recording(false, false, false, false);
  for (const id of ["modelo", "esquema", "indice"]) checkPaths(baseline, id);
  const counts = new Map();
  const bits = [false, true];
  for (const required of bits) for (const unique of bits) {
    for (const mandatoryNow of bits) for (const uniqueNow of bits) {
      const basis = recording(required, unique, mandatoryNow, uniqueNow);
      const unit = basis.studyUnits[1].content;
      const [minimum, maximum] = representationChecks([unit]).map(check => check.answer);
      assert.equal(minimum, required ? "1..1" : "0..1");
      assert.equal(maximum, unique ? "0..1" : "0..N");
      const [model, schema, index] = screen(basis).conteudo.map(b => b.texto);
      assert.ok(model.includes("Estudio, " + (required ? "duas barras" : "círculo e barra")));
      assert.ok(model.includes("Gravacao, " + (unique ? "círculo e barra" : "círculo e três pontas")));
      assert.ok(schema.includes("[FK] estudio : integer " + (mandatoryNow ? "[NOT NULL]" : "[NULL]")));
      assert.ok(schema.includes("Gravacao.estudio referencia Estudio.codigo."));
      assert.ok(schema.includes(uniqueNow ? "Cardinalidade 1 : 1." : "Cardinalidade N : 1."));
      assert.equal(index.includes("UNIQUE"), uniqueNow);
      const answer = solve(basis);
      const outcomes = [[mandatoryNow, uniqueNow], [!mandatoryNow, uniqueNow],
        [mandatoryNow, !uniqueNow], [!mandatoryNow, !uniqueNow]];
      const matches = outcomes.map(([notNull, noDuplicates]) =>
        notNull === (minimum === "1..1") && noDuplicates === (maximum === "0..1"));
      assert.equal("op" + matches.indexOf(true), answer);
      assert.equal(matches.filter(Boolean).length, 1);
      counts.set(answer, (counts.get(answer) ?? 0) + 1);
      assert.equal(unit.feedback[0].data.text.includes("exige um estúdio"), required);
      assert.equal(unit.feedback[0].data.text.includes("no máximo uma"), unique);
      for (const [other, hidden] of [
        [recording(!required, unique, mandatoryNow, uniqueNow), ["modelo"]],
        [recording(required, !unique, mandatoryNow, uniqueNow), ["modelo"]],
        [recording(required, unique, !mandatoryNow, uniqueNow), ["esquema"]],
        [recording(required, unique, mandatoryNow, !uniqueNow), ["esquema", "indice"]]
      ]) {
        assert.notEqual(solve(other), answer);
        assert.deepEqual(screen(without(other, ...hidden)), screen(without(basis, ...hidden)));
      }
      assert.deepEqual(screen(without(basis, "modelo", "esquema", "indice")),
        screen(without(baseline, "modelo", "esquema", "indice")));
    }
  }
  assert.deepEqual([...counts.values()], [4, 4, 4, 4]);
});

test("dois estados — uma tabela cumpre o contrato de presença, mas não prova a comparação", () => {
  const basis = lockers(false, false);
  // Uma única instância ainda satisfaz a referência ao pacote.
  const singleton = without(basis, "antes");
  assert.deepEqual(representationCommitmentIssues(singleton), []);
  assert.deepEqual(representationCommitmentIssues(without(singleton, "depois")).map(row => row.percurso), ["unidades"]);
  const chapter = structuredClone(basis);
  const { explanation } = chapter.microsequence;
  explanation.content = explanation.content.filter(b => b.package !== "aralearn.resource.table");
  assert.deepEqual(representationCommitmentIssues(chapter).map(row => row.percurso), ["explicacao"]);
  assert.deepEqual(validateStudyUnitEnvelope(basis.studyUnits[0].content, registry).errors, []);
  const support = screen({ ...basis, targetId: "conceito" });
  assert.ok(support.conteudo[0].texto.includes("sem alterar os valores de cada par"));
  for (const first of [false, true]) for (const second of [false, true]) {
    const copy = lockers(first, second);
    const [a, b] = screen(copy).conteudo;
    assert.ok(a.texto.includes(first ? "21. B. 22. A" : "21. A. 22. B"));
    assert.ok(b.texto.includes(second ? "23. C. 21. B. 22. A" : "23. C. 21. A. 22. B"));
    const pairs = copy.studyUnits[1].content.content.map(instance => new Map(instance.data.rows));
    const same = [...pairs[0]].every(([key, value]) => pairs[1].get(key) === value);
    const answer = solve(copy);
    assert.equal(answer, same ? "op0" : "op1");
    assert.equal(copy.studyUnits[1].content.feedback[0].data.text.includes("trocaram"), !same);
    for (const [other, hidden] of [[lockers(!first, second), "antes"], [lockers(first, !second), "depois"]]) {
      assert.notEqual(solve(other), answer);
      assert.deepEqual(screen(without(copy, hidden)), screen(without(other, hidden)));
    }
    assert.deepEqual(screen(without(copy, "antes", "depois")), screen(without(basis, "antes", "depois")));
  }
});

test("a coluna dos armários e a das fichas, isoladas, admitem os dois gabaritos", () => {
  const answersByColumn = new Map();
  for (const reverse of [false, true]) for (const swap of [false, true]) {
    const basis = lockers(false, swap, reverse);
    const answer = solve(basis);
    const [initial, final] = basis.studyUnits[1].content.content;
    const pairs = new Map(initial.data.rows);
    assert.equal(answer, final.data.rows.every(([id, ticket]) => pairs.get(id) === ticket) ? "op0" : "op1");
    for (const column of [0, 1]) {
      const key = final.data.rows.map(row => row[column]).join(",");
      if (!answersByColumn.has(key)) answersByColumn.set(key, new Set());
      answersByColumn.get(key).add(answer);
    }
  }
  assert.equal(answersByColumn.size, 4);
  for (const answers of answersByColumn.values()) assert.equal(answers.size, 2);
});
