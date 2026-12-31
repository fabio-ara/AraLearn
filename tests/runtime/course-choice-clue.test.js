import assert from "node:assert/strict";
import { test } from "node:test";
import { projectAttempt } from "../../src/assist/courseAuthoringAttempt.js";
import { choiceClue } from "../../src/assist/courseAuthoringSolution.js";

const FIRST_PART = "hipótese: grupo na primeira parte, com finais concorrentes";
const SECOND_PART = "hipótese: grupo na segunda parte, com inícios concorrentes";
const BASE = ["Urbana — taxa local", "Urbana — tarifa longa", "Regional — tarifa longa", "Rural — taxa local"];
const EXPECTED = { grupo: "Urbana", concorrentes: ["tarifa longa", "taxa local"], orientacao: FIRST_PART };

function makeUnit(texts, overrides = {}) {
  const options = texts.map((text, index) => ({
    id: "opcao-" + index, kind: "text", text, feedback: "Retorno sintético " + index
  }));
  return {
    id: "unidade-sintetica", title: "Unidade sintética", role: "practice",
    content: [{
      id: "paragrafo-sintetico", package: "aralearn.resource.paragraph", version: "1.0.0",
      data: { text: "Dados inventados para a prova." }
    }],
    response: {
      id: "resposta-sintetica", package: "aralearn.response.choice", version: "1.0.0",
      data: {
        question: "Qual combinação atende à regra?", selectionMode: "single",
        selectionCriterion: "correct", options, answerIds: [options[0].id], ...overrides
      }
    },
    feedback: []
  };
}

function permutations(values) {
  if (values.length <= 1) return [values.slice()];
  const result = [];
  for (let index = 0; index < values.length; index += 1) {
    const rest = values.slice(0, index).concat(values.slice(index + 1));
    for (const tail of permutations(rest)) result.push([values[index], ...tail]);
  }
  return result;
}

function withSeparator(separator) {
  return BASE.map(text => text.replace(" — ", " " + separator + " "));
}

const lower = values => values.map(value => value.toLocaleLowerCase("pt-BR"));

test("choiceClue sinaliza a hipótese pela única classe com finais concorrentes", () => {
  const clue = choiceClue(makeUnit(BASE));
  assert.deepEqual(clue, EXPECTED);
  assert.deepEqual(Object.keys(clue), ["grupo", "concorrentes", "orientacao"]);
  for (const value of [clue.grupo, clue.orientacao, ...clue.concorrentes]) {
    assert.equal(typeof value, "string");
    assert.ok(value.trim().length > 0);
  }
  assert.ok(BASE.some(text => text.includes(clue.grupo)));
  for (const competitor of clue.concorrentes) {
    assert.ok(BASE.some(text => text.includes(competitor)));
  }
  assert.match(clue.orientacao, /^hipótese/u);
});

test("choiceClue é determinística sob todas as permutações completas das alternativas", () => {
  const orders = permutations(BASE);
  assert.equal(orders.length, 24);
  for (const order of orders) assert.deepEqual(choiceClue(makeUnit(order)), EXPECTED);

  const inverted = ["taxa local — Urbana", "tarifa longa — Urbana", "tarifa longa — Regional", "taxa local — Rural"];
  const expected = { grupo: "Urbana", concorrentes: ["tarifa longa", "taxa local"], orientacao: SECOND_PART };
  for (const order of permutations(inverted)) assert.deepEqual(choiceClue(makeUnit(order)), expected);

  const mixed = ["URBANA — TAXA LOCAL", "urbana — Tarifa Longa", "Regional — tarifa longa", "rural — taxa local"];
  const outputs = new Set(permutations(mixed).map(order => JSON.stringify(choiceClue(makeUnit(order)))));
  assert.equal(outputs.size, 1);
});

test("choiceClue cobre inversão de ordem das duas decisões", () => {
  const inverted = ["taxa local — Urbana", "tarifa longa — Urbana", "tarifa longa — Regional", "taxa local — Rural"];
  assert.deepEqual(choiceClue(makeUnit(inverted)), {
    grupo: "Urbana", concorrentes: ["tarifa longa", "taxa local"], orientacao: SECOND_PART
  });

  const bracketed = ["(taxa local) Urbana", "(tarifa longa) Urbana", "(tarifa longa) Regional", "(taxa local) Rural"];
  assert.deepEqual(choiceClue(makeUnit(bracketed)), {
    grupo: "Urbana", concorrentes: ["tarifa longa", "taxa local"], orientacao: SECOND_PART
  });

  const natural = [
    "selo azul na estação alta", "selo verde na estação alta",
    "selo verde na estação baixa", "selo azul na estação média"
  ];
  assert.deepEqual(choiceClue(makeUnit(natural)), {
    grupo: "estação alta", concorrentes: ["selo azul", "selo verde"], orientacao: SECOND_PART
  });

  const applied = [
    "taxa local é aplicada na zona urbana", "tarifa longa é aplicada na zona urbana",
    "tarifa longa é aplicada na zona regional", "taxa local é aplicada na zona rural"
  ];
  assert.deepEqual(choiceClue(makeUnit(applied)), {
    grupo: "zona urbana", concorrentes: ["tarifa longa", "taxa local"], orientacao: SECOND_PART
  });
});

test("choiceClue cobre pontuação, inclusive ponto e vírgula, e variações superficiais", () => {
  for (const separator of ["—", "–", "-", ";", ":", ",", "|", "/", "->", "→", "="]) {
    assert.deepEqual(choiceClue(makeUnit(withSeparator(separator))), EXPECTED, separator);
  }
  assert.deepEqual(choiceClue(makeUnit([
    "Urbana;taxa local", "Urbana;tarifa longa", "Regional;tarifa longa", "Rural;taxa local"
  ])), EXPECTED);
  assert.deepEqual(choiceClue(makeUnit([
    "Urbana; taxa local;", "Urbana; tarifa longa;", "Regional; tarifa longa;", "Rural; taxa local;"
  ])), EXPECTED);
  assert.deepEqual(choiceClue(makeUnit([
    "Urbana (taxa local)", "Urbana (tarifa longa)", "Regional (tarifa longa)", "Rural (taxa local)"
  ])), EXPECTED);

  const noisy = ["  Urbana  —  taxa local. ", "Urbana — tarifa longa", "Regional — tarifa longa", "Rural — taxa local."];
  assert.deepEqual(choiceClue(makeUnit(noisy)), EXPECTED);

  const quoted = ['"Urbana" — "taxa local"', '"Urbana" — "tarifa longa"', '"Regional" — "tarifa longa"', '"Rural" — "taxa local"'];
  assert.deepEqual(choiceClue(makeUnit(quoted)), EXPECTED);

  const labelled = ["A) Urbana — taxa local", "B) Urbana — tarifa longa", "C) Regional — tarifa longa", "D) Rural — taxa local"];
  assert.deepEqual(choiceClue(makeUnit(labelled)), EXPECTED);

  const numbered = ["1. Urbana — taxa local", "2. Urbana — tarifa longa", "3. Regional — tarifa longa", "4. Rural — taxa local"];
  assert.deepEqual(choiceClue(makeUnit(numbered)), EXPECTED);

  const mixed = ["URBANA — TAXA LOCAL", "urbana — Tarifa Longa", "Regional — tarifa longa", "rural — taxa local"];
  const clue = choiceClue(makeUnit(mixed));
  assert.ok(clue);
  assert.equal(clue.orientacao, FIRST_PART);
  assert.equal(clue.grupo, "urbana");
  assert.deepEqual(lower(clue.concorrentes), ["tarifa longa", "taxa local"]);
});

test("choiceClue reconhece linguagem natural confiável e recusa separação arbitrária por espaço", () => {
  const verbs = ["Maciço recebe selo azul", "Maciço recebe selo verde", "Vale recebe selo verde", "Planalto recebe selo azul"];
  assert.deepEqual(choiceClue(makeUnit(verbs)), {
    grupo: "Maciço", concorrentes: ["selo azul", "selo verde"], orientacao: FIRST_PART
  });

  const copula = ["Zona urbana é taxa local", "Zona urbana é tarifa longa", "Zona regional é tarifa longa", "Zona rural é taxa local"];
  assert.deepEqual(choiceClue(makeUnit(copula)), {
    grupo: "Zona urbana", concorrentes: ["tarifa longa", "taxa local"], orientacao: FIRST_PART
  });

  const comma = ["Urbana, com taxa local", "Urbana, com tarifa longa", "Regional, com tarifa longa", "Rural, com taxa local"];
  assert.deepEqual(choiceClue(makeUnit(comma)), {
    grupo: "Urbana", concorrentes: ["com tarifa longa", "com taxa local"], orientacao: FIRST_PART
  });

  const unpunctuated = ["Urbana taxa local", "Urbana tarifa longa", "Regional tarifa longa", "Rural taxa local"];
  assert.equal(choiceClue(makeUnit(unpunctuated)), undefined);
});

test("choiceClue aplica controles negativos a repetição, outras classes, banalidades e ambiguidades", () => {
  const negatives = [
    ["Urbana — taxa local", "Urbana — tarifa longa", "Regional — taxa local", "Regional — tarifa longa"],
    ["Urbana — taxa local", "Urbana — tarifa longa"],
    ["Urbana — taxa local", "Urbana — tarifa longa", "Urbana — isenção"],
    ["Urbana — taxa local", "Urbana — taxa local", "Regional — tarifa longa", "Regional — tarifa longa"],
    ["Urbana — taxa local", "Urbana — taxa local", "Regional — taxa local", "Rural — taxa local"],
    ["Urbana — taxa local", "Urbana — taxa local", "Regional — isenção", "Rural — tarifa longa"],
    ["A — taxa local", "A — tarifa longa", "B — tarifa longa", "C — taxa local"],
    ["Opção A: taxa local", "Opção A: tarifa longa", "Opção B: tarifa longa", "Opção C: taxa local"],
    ["Alternativa: taxa local", "Alternativa: tarifa longa", "Opção: tarifa longa", "Escolha: taxa local"],
    ["1 — taxa local", "1 — tarifa longa", "2 — tarifa longa", "3 — taxa local"],
    ["Urbana — taxa local — isenta", "Urbana — tarifa longa — isenta", "Regional — tarifa longa — isenta", "Rural — taxa local — isenta"],
    ["Urbana", "Regional", "Rural"],
    ["Cobra taxa local e emite recibo", "Cobra taxa local e envia aviso", "Cobra tarifa longa e envia aviso", "Aplica taxa local e envia aviso"]
  ];
  for (const texts of negatives) assert.equal(choiceClue(makeUnit(texts)), undefined, texts.join(" | "));
});

test("choiceClue permite repetição e não depende de gabarito, enunciado, retornos ou conteúdo", () => {
  assert.deepEqual(choiceClue(makeUnit([...BASE, "Urbana — taxa local"])), EXPECTED);
  assert.deepEqual(choiceClue(makeUnit([...BASE, "Regional — tarifa longa"])), EXPECTED);
  assert.deepEqual(choiceClue(makeUnit([...BASE, ...BASE])), EXPECTED);

  const unit = makeUnit(BASE);
  const snapshot = JSON.stringify(unit);
  for (const option of unit.response.data.options) {
    const changed = structuredClone(unit);
    changed.response.data.answerIds = [option.id];
    changed.response.data.question = "Pergunta alterada " + option.id;
    changed.feedback = [{
      id: "retorno-alterado", package: "aralearn.resource.paragraph", version: "1.0.0",
      data: { text: "Retorno alterado." }
    }];
    assert.deepEqual(choiceClue(changed), EXPECTED);
  }
  assert.equal(JSON.stringify(unit), snapshot);
  assert.deepEqual(choiceClue(unit), choiceClue(unit));

  const projected = projectAttempt(unit).antes.response;
  assert.deepEqual(choiceClue({ response: projected }), EXPECTED);
  assert.deepEqual(choiceClue(projected), EXPECTED);
});

test("choiceClue só considera escolha única com critério correct e alternativas textuais", () => {
  assert.equal(choiceClue(makeUnit(BASE, { selectionMode: "multiple" })), undefined);
  assert.equal(choiceClue(makeUnit(BASE, { selectionCriterion: "best" })), undefined);

  const withCode = makeUnit(BASE);
  withCode.response.data.options[3] = { id: "codigo", kind: "code", language: "js", code: "return 1;" };
  assert.equal(choiceClue(withCode), undefined);

  assert.equal(choiceClue({ response: { package: "aralearn.response.gap", data: {} } }), undefined);
  assert.equal(choiceClue(null), undefined);
  assert.equal(choiceClue({}), undefined);
  assert.deepEqual(choiceClue({
    response: {
      package: "aralearn.response.choice",
      data: { options: BASE.map((text, index) => ({ id: "sem-gabarito-" + index, text })) }
    }
  }), EXPECTED);
});

test("choiceClue mantém hipótese determinística quando os dois eixos têm um único grupo concorrente", () => {
  const three = ["Urbana — taxa local", "Urbana — tarifa longa", "Regional — taxa local"];
  assert.deepEqual(choiceClue(makeUnit(three)), EXPECTED);
  const both = ["Urbana — taxa local", "Urbana — tarifa longa", "Regional — isenção", "Rural — isenção"];
  assert.deepEqual(choiceClue(makeUnit(both)), EXPECTED);
});

test("choiceClue aceita decisões numéricas e permanece estável no limite de oito alternativas", () => {
  const numeric = ["Zona alta — 1", "Zona alta — 2", "Zona baixa — 2", "Zona média — 1"];
  assert.deepEqual(choiceClue(makeUnit(numeric)), {
    grupo: "Zona alta", concorrentes: ["1", "2"], orientacao: FIRST_PART
  });

  const tail = " com observação longa ".repeat(80).trim();
  const texts = [
    "Núcleo central — tarifa longa" + tail,
    "Núcleo central — taxa local" + tail,
    "Zona oeste — tarifa longa" + tail,
    "Zona leste — taxa local" + tail,
    "Zona norte — isenção" + tail,
    "Zona sul — tarifa longa" + tail,
    "Zona rural — taxa local" + tail,
    "Zona costeira — isenção" + tail
  ];
  const clue = choiceClue(makeUnit(texts));
  assert.ok(clue);
  assert.equal(clue.grupo, "Núcleo central");
  assert.equal(clue.orientacao, FIRST_PART);
  assert.equal(clue.concorrentes.length, 2);
  assert.ok(clue.concorrentes[0].startsWith("tarifa longa"));
  assert.ok(clue.concorrentes[1].startsWith("taxa local"));
});
