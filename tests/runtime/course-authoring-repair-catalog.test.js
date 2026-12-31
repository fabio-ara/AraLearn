import assert from "node:assert/strict";
import test from "node:test";
import { RESOURCE_PACKAGE_REGISTRY } from "../../src/resources/catalog/resourceCatalog.js";
import { repairCatalog, validateRepairComponents } from "../../src/assist/courseAuthoringRepairCatalog.js";

const paragraph = (text = "Texto autoral de teste.", id = "texto-1") => ({
  id,
  package: "aralearn.resource.paragraph",
  version: "1.0.0",
  data: { text }
});

const validChoice = () => ({
  id: "resposta-1",
  package: "aralearn.response.choice",
  version: "1.0.0",
  data: {
    question: "Qual alternativa descreve o caso inventado?",
    selectionMode: "single",
    selectionCriterion: "correct",
    options: [
      { id: "a", text: "A primeira condição." },
      { id: "b", text: "Uma condição incompatível." }
    ],
    answerIds: ["a"]
  }
});

function screenWithPolicies() {
  const allow = {
    catalogVersion: "teste",
    availability: "allow_only",
    allowedRefs: ["aralearn.resource.paragraph@1.0.0", "aralearn.response.choice@1.0.0"],
    excludedRefs: [],
    preferredRefs: ["aralearn.response.choice@1.0.0"]
  };
  const broad = {
    catalogVersion: "teste",
    availability: "all",
    allowedRefs: [],
    excludedRefs: ["aralearn.resource.paragraph@1.0.0"],
    preferredRefs: ["aralearn.resource.table@1.0.0"]
  };
  return { studyUnits: [
    { studyUnit: { id: "u1", position: 1, title: "Unidade um" },
      designSnapshot: { componentPolicy: { policy: allow } } },
    { studyUnit: { id: "u2", position: 2, title: "Unidade dois" },
      designSnapshot: { componentPolicy: { policy: broad } } },
    { studyUnit: { id: "u3", position: 3, title: "Unidade três" },
      designSnapshot: { componentPolicy: { policy: { ...allow, preferredRefs: [] } } } }
  ] };
}

test("o catálogo de reparo traz o registro real por posição e não semeia escolhas", () => {
  const catalog = RESOURCE_PACKAGE_REGISTRY.listCatalog();
  const result = repairCatalog({ studyUnits: [{ studyUnit: { id: "u", position: 1, title: "Uma" } }] });
  assert.equal(result.contratos.length, 0);
  assert.equal(result.politicas.length, 1);
  assert.deepEqual(result.politicas[0].unidades, [{ posicao: 1, titulo: "Uma" }]);
  for (const slot of ["content", "feedback", "response"]) {
    const expected = catalog.filter(item => item.slots.includes(slot));
    assert.deepEqual(result.politicas[0].opcoes[slot].map(item => `${item.id}@${item.versao}`),
      expected.map(item => `${item.id}@${item.version}`));
    assert.ok(result.politicas[0].opcoes[slot].every(option =>
      Object.keys(option).every(key => ["id", "versao", "finalidade", "limites", "evitar"].includes(key))));
    assert.ok(result.politicas[0].opcoes[slot].every(option =>
      option.finalidade && Array.isArray(option.limites) && Array.isArray(option.evitar)));
  }
  const ids = slot => result.politicas[0].opcoes[slot].map(item => item.id);
  assert.equal(ids("content").includes("aralearn.response.choice"), false);
  assert.equal(ids("content").includes("aralearn.resource.audio"), true);
  assert.equal(ids("feedback").includes("aralearn.resource.audio"), false);
  assert.deepEqual(ids("response"), ["aralearn.response.choice", "aralearn.response.gap", "aralearn.response.ordering"]);
  const gap = result.politicas[0].opcoes.response.find(item => item.id === "aralearn.response.gap");
  assert.match(gap.evitar.join(" "), /argumentação extensa/iu);
  assert.match(result.aviso, /produção livre.*gap.*não prosa livre/isu);
  assert.equal(JSON.stringify(result).includes('"schema"'), false);
});

test("o catálogo de reparo aplica a política de cada unidade sem ordenar por preferência", () => {
  const result = repairCatalog(screenWithPolicies());
  assert.equal(result.politicas.length, 2);
  assert.deepEqual(result.politicas[0].unidades.map(item => item.posicao), [1, 3]);
  assert.deepEqual(result.politicas[0].opcoes.content.map(item => item.id), ["aralearn.resource.paragraph"]);
  assert.equal(result.politicas[0].opcoes.feedback.length, 1);
  assert.deepEqual(result.politicas[0].opcoes.response.map(item => item.id), ["aralearn.response.choice"]);
  assert.deepEqual(result.politicas[1].unidades.map(item => item.posicao), [2]);
  assert.equal(result.politicas[1].opcoes.content.some(item => item.id === "aralearn.resource.paragraph"), false);
  assert.equal(result.politicas[1].opcoes.content[0].id, "aralearn.resource.code");
  assert.equal(result.politicas[1].opcoes.response.length, 3);
});

test("os contratos exatos só aparecem para pedidos validados e são deduplicados", () => {
  const id = "aralearn.response.choice";
  const version = RESOURCE_PACKAGE_REGISTRY.listCatalog().find(item => item.id === id).version;
  const expected = RESOURCE_PACKAGE_REGISTRY.getAuthoringContract(id, version);
  const result = repairCatalog({ studyUnits: [] }, [id, id, `${id}@${version}`]);
  assert.deepEqual(result.contratos, [expected]);
  assert.deepEqual(result.contratos[0].schema, expected.schema);
  assert.equal(result.contratos[0].package, id);
  assert.equal(result.contratos[0].version, version);
  for (const bad of [["aralearn.resource.inexistente"], ["aralearn.resource.paragraph@9.9.9"], [1], "paragraph"]) {
    assert.throws(() => repairCatalog({ studyUnits: [] }, bad), error =>
      error instanceof Error && error.code === "invalid_turn" && error.message.length < 180);
  }
});

test("a validação aceita unidade adequada e o preenchimento vigente sem alterar o payload", async () => {
  const correction = {
    title: "Unidade preservada",
    content: [paragraph()],
    feedback: [],
    response: null,
    role: "theory",
    topics: []
  };
  const explanation = { title: "Capítulo preservado", content: [paragraph("Explicação preservada.")] };
  const args = { correcoes: [{ unidade: 1, conteudo: correction }],
    explicacoes: [{ microssequencia: "Foco", conteudo: explanation }] };
  const before = structuredClone(args);
  await validateRepairComponents(args);
  assert.deepEqual(args, before);

  const filled = { correcoes: [{
    unidade: 1,
    conteudo: {
      title: "Preenchida pelo backend",
      content: [{ package: "paragraph", data: { text: "Nome curto aceito." } }]
    }
  }] };
  const filledBefore = structuredClone(filled);
  await validateRepairComponents(filled);
  assert.deepEqual(filled, filledBefore);

  const practice = { correcoes: [{
    unidade: 1,
    conteudo: {
      title: "Prática montada",
      content: [paragraph()],
      response: validChoice(),
      feedback: [paragraph("A alternativa incompatível troca a condição do caso.", "retorno-1")]
    }
  }] };
  await validateRepairComponents(practice);
});

test("a validação recusa pacote inexistente ou incompatível com diagnóstico acionável", async () => {
  const check = async (args, position, index, id, cause) => {
    await assert.rejects(async () => validateRepairComponents(args), error => {
      assert.ok(error instanceof Error);
      assert.equal(error.code, "invalid_turn");
      assert.match(error.message, new RegExp(`posição ${position}, índice ${index}, id “${id.replaceAll(".", "\\.")}”`, "u"));
      assert.match(error.message, new RegExp(cause, "iu"));
      assert.ok(error.message.includes(`{acao:'guia',componentes:['${id}']}`));
      assert.ok(error.message.length < 320);
      return true;
    });
  };
  await check({ correcoes: [{ unidade: 1, conteudo: { title: "A", content: [
    paragraph(), { package: "aralearn.resource.imaginario", data: {} }
  ] } }] }, "content", 2, "aralearn.resource.imaginario", "pacote inexistente");
  await check({ correcoes: [{ unidade: 1, conteudo: { title: "A", content: [
    { package: "choice", data: validChoice().data }
  ] } }] }, "content", 1, "aralearn.response.choice", "incompatível");
  await check({ correcoes: [{ unidade: 1, conteudo: { title: "A", content: [paragraph()],
    feedback: [{ package: "aralearn.resource.audio", data: {} }] } }] },
  "feedback", 1, "aralearn.resource.audio", "incompatível");
  await check({ correcoes: [{ unidade: 1, conteudo: { title: "A", content: [paragraph()],
    response: { package: "paragraph", data: { text: "Não é resposta." } } } }] },
  "response", 1, "aralearn.resource.paragraph", "incompatível");
  await check({ explicacoes: [{ microssequencia: "Foco", conteudo: { title: "Capítulo",
    content: [{ package: "aralearn.response.ordering", version: "3.0.0", data: {} }] } }] },
  "content", 1, "aralearn.response.ordering", "incompatível");
  await check({ correcoes: [{ unidade: 1, conteudo: { title: "A", content: [
    { package: "aralearn.resource.paragraph", version: "9.9.9", data: { text: "Versão ausente." } }
  ] } }] }, "content", 1, "aralearn.resource.paragraph", "versão");
});

test("a validação também recusa dados incompatíveis com o contrato do componente", async () => {
  await assert.rejects(async () => validateRepairComponents({ correcoes: [{ unidade: 1, conteudo: {
    title: "A", content: [{ package: "aralearn.resource.paragraph", data: { text: 7 } }]
  } }] }), error => {
    assert.equal(error.code, "invalid_turn");
    assert.match(error.message, /posição content, índice 1, id “aralearn\.resource\.paragraph”/u);
    assert.ok(error.message.includes("{acao:'guia',componentes:['aralearn.resource.paragraph']}"));
    return true;
  });
});
