import assert from "node:assert/strict";
import test from "node:test";

import {
  componentIndex,
  RESOURCE_CATALOG,
  RESOURCE_PACKAGE_REGISTRY
} from "../../src/resources/catalog/resourceCatalog.js";
import {
  executeHumanCourseTask
} from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  COURSE_AUTHORING_GUIDES,
  PRACTICE_REVIEW_GUIDANCE,
  courseAuthoringGuidanceForCall
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const TITLE = "Curso vazio sintético";
const PRINCIPAL = Object.freeze({
  actorId: "20000000-0000-4000-8000-000000000001",
  scopes: Object.freeze(["authoring:read"])
});

function emptyPlan(revision = 5) {
  return {
    courseId: COURSE_ID,
    courseRevision: revision,
    plan: {
      id: "30000000-0000-4000-8000-000000000001",
      version: 1,
      title: TITLE,
      objective: "Descrever uma situação sintética.",
      curriculum: { modules: [] },
      parts: [],
      curriculumScopeItems: [],
      instructionalAnalysisUnits: [],
      evidenceRequirements: []
    }
  };
}

function adapterFor(plan) {
  return {
    async listCourses() {
      return { items: [{ courseId: COURSE_ID, title: TITLE }], hasMore: false, nextCursor: null };
    },
    async getCourse() {
      return { courseId: COURSE_ID, title: TITLE, revision: plan.courseRevision };
    },
    async getCourseInstructionalRepertoire() {
      return structuredClone(plan);
    },
    async getCourseDesign() {
      return { courseId: COURSE_ID, courseRevision: plan.courseRevision, targetPlanItems: null };
    }
  };
}

test("componentIndex indexa o registro instalado sem contratos e inclui pacote novo na ordem do registro", () => {
  const manifests = RESOURCE_PACKAGE_REGISTRY.listCatalog();
  const index = componentIndex();
  assert.equal(index.length, manifests.length);
  assert.deepEqual(index.map(({ referencia }) => referencia),
    manifests.map(({ id, version }) => `${id}@${version}`));
  for (const [position, item] of index.entries()) {
    assert.deepEqual(Object.keys(item).sort(), ["finalidade", "lugares", "nome", "referencia"]);
    assert.equal(item.referencia, `${manifests[position].id}@${manifests[position].version}`);
    assert.equal(item.nome, manifests[position].label);
    assert.deepEqual(item.lugares, manifests[position].slots);
    assert.ok(item.finalidade.startsWith(manifests[position].purpose));
    assert.equal(Object.hasOwn(item, "schema"), false);
    assert.equal(Object.hasOwn(item, "authoringContract"), false);
  }
  assert.ok(index.some(({ lugares }) => lugares.includes("content")));
  assert.ok(index.some(({ lugares }) => lugares.includes("response")));
  assert.ok(index.some(({ lugares }) => lugares.includes("feedback")));

  const synthetic = Object.freeze({
    id: "aralearn.resource.synthetic_probe",
    version: "2.1.0",
    label: "Sonda nova",
    purpose: "Finalidade sintética do pacote novo.",
    slots: Object.freeze(["content", "feedback"])
  });
  const customRegistry = { get: RESOURCE_PACKAGE_REGISTRY.get, listCatalog: () => [...structuredClone(manifests), synthetic] };
  const extended = componentIndex(customRegistry);
  assert.equal(extended.length, index.length + 1);
  assert.deepEqual(extended.slice(0, index.length), index);
  assert.deepEqual(extended.at(-1), {
    referencia: "aralearn.resource.synthetic_probe@2.1.0",
    nome: "Sonda nova",
    lugares: ["content", "feedback"],
    finalidade: "Finalidade sintética do pacote novo."
  });
  assert.equal(RESOURCE_CATALOG.search({ query: "sonda nova", limit: 8 }).candidates
    .some(({ packageId }) => packageId === synthetic.id), false,
  "o índice novo não exige ajuste no ranqueamento da busca existente");
});

test("consultar_repertorio_instrucional traz índice curto e versão do catálogo em curso sem unidades", async () => {
  const plan = emptyPlan();
  const output = await executeHumanCourseTask({
    adapter: adapterFor(plan), principal: PRINCIPAL,
    name: "consultar_repertorio_instrucional", rawArguments: { curso: TITLE }
  });
  assert.equal(output.context.versaoCatalogo, RESOURCE_CATALOG.catalogVersion);
  assert.deepEqual(output.context.componentes,
    componentIndex().map((item, position) => ({ posicao: position + 1, ...item })));
  assert.deepEqual(output.context.analise, []);
  assert.deepEqual(output.context.evidencias, []);
  assert.deepEqual(output.context.aplicacao, null);
  assert.equal(output.context.configuracaoAplicadaNaUnidade, null);
  for (const item of output.context.componentes) {
    assert.deepEqual(Object.keys(item).sort(),
      ["finalidade", "lugares", "nome", "posicao", "referencia"]);
  }
  assert.match(JSON.stringify(output.context.componentes), /aralearn\.resource\.paragraph@1\.0\.0/u);
});

test("índice do repertório reutiliza continuação e recusa mudança de revisão entre trechos", async () => {
  const plan = emptyPlan();
  plan.plan.instructionalAnalysisUnits = Array.from({ length: 120 }, (_, index) => ({
    id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    position: index,
    version: 1,
    statement: `Unidade de análise sintética ${index + 1} com enunciado suficientemente longo para a leitura.`,
    description: "Descrição sintética mantida."
  }));
  const adapter = adapterFor(plan);
  const args = { curso: TITLE };
  let continuation;
  let fragment = "";
  let pages = 0;
  let firstContinuation;
  for (;;) {
    const output = await executeHumanCourseTask({ adapter, principal: PRINCIPAL,
      name: "consultar_repertorio_instrucional",
      rawArguments: continuation ? { ...args, continuacao: continuation } : args });
    pages += 1;
    assert.equal(output.context.fragmento.formato, "application/json");
    fragment += output.context.fragmento.texto;
    if (pages === 1) firstContinuation = output.context.continuacao;
    if (!output.context.temMais) {
      continuation = null;
      break;
    }
    continuation = output.context.continuacao;
    assert.equal(typeof continuation, "string");
    assert.ok(pages < 8);
  }
  assert.equal(continuation, null);
  assert.ok(pages > 1);
  const complete = JSON.parse(fragment);
  assert.equal(complete.versaoCatalogo, RESOURCE_CATALOG.catalogVersion);
  assert.equal(complete.analise.length, 120);
  assert.deepEqual(complete.componentes,
    componentIndex().map((item, position) => ({ posicao: position + 1, ...item })));

  plan.courseRevision += 1;
  await assert.rejects(executeHumanCourseTask({ adapter, principal: PRINCIPAL,
    name: "consultar_repertorio_instrucional",
    rawArguments: { ...args, continuacao: firstContinuation } }),
  error => error.status === 409 && error.code === "human_read_context_changed");
});

test("consultar_componentes sem filtros pagina o índice sem ranquear e mantém a busca por termo", async () => {
  const expected = componentIndex();
  const references = [];
  let continuation = null;
  let first = true;
  for (let pages = 0; pages < 8; pages += 1) {
    const output = await executeHumanCourseTask({
      adapter: {}, principal: PRINCIPAL, name: "consultar_componentes",
      rawArguments: continuation ? { continuacao: continuation } : {}
    });
    assert.equal(output.context.components.versaoCatalogo, RESOURCE_CATALOG.catalogVersion);
    assert.equal(output.context.components.total, expected.length);
    assert.equal(Object.hasOwn(output.context, "orientacao"), !first ? false : true);
    assert.deepEqual(output.context.components.candidates,
      expected.slice(references.length, references.length + output.context.components.candidates.length));
    references.push(...output.context.components.candidates.map(({ referencia }) => referencia));
    first = false;
    if (!output.context.temMais) break;
    continuation = output.context.continuacao;
  }
  assert.deepEqual(references, expected.map(({ referencia }) => referencia));

  const searched = await executeHumanCourseTask({
    adapter: {}, principal: PRINCIPAL, name: "consultar_componentes",
    rawArguments: { busca: "plano cartesiano" }
  });
  assert.equal(searched.context.components.candidates[0].referencia,
    "aralearn.resource.plane@1.0.0");
  const inspected = await executeHumanCourseTask({
    adapter: {}, principal: PRINCIPAL, name: "consultar_componentes",
    rawArguments: { componente: "aralearn.resource.plane@1.0.0" }
  });
  assert.equal(inspected.context.componentAuthoringContract.referencia, "aralearn.resource.plane@1.0.0");
});

test("orientação pública mantém representações formais, distinção equivalente/lacuna e alternativas condicionais", () => {
  const planning = COURSE_AUTHORING_GUIDES.planning_design.instructions.join("\n");
  assert.match(planning, /índice curto/iu);
  assert.match(planning, /compromisso obrigatório do plano/iu);
  assert.match(planning, /descrição e as capacidades/iu);
  assert.match(planning, /manter_requisito_evidencia\.representacoes\.explicacao/iu);
  assert.match(planning, /\.unidades/iu);
  assert.match(planning, /sem escrever marcadores no texto/iu);
  assert.doesNotMatch(planning, /\[explicacao:|\[unidades:/u);
  assert.match(planning, /mais de uma referência/iu);
  assert.match(planning, /sem recurso imposto por tema nem quota/iu);
  assert.match(planning, /equivalente de lacuna; adiamento não é cobertura; separe suporte e resposta/iu);
  assert.match(planning, /reexamine separadamente o que está realmente visível antes da tentativa/iu);
  assert.match(planning, /referência estável do recurso de cada percurso e a evidência esperada/iu);
  const components = courseAuthoringGuidanceForCall("consultar_componentes").instructions.join(" ");
  assert.match(components, /índice curto do catálogo instalado/iu);
  assert.match(components, /busca por termo é atalho opcional/iu);
  assert.match(components, /Respeite disponibilidade, capacidades, lacunas e limites/iu);
  assert.match(PRACTICE_REVIEW_GUIDANCE, /Em escolha entre alternativas, use alternativas plausíveis/iu);
  assert.match(PRACTICE_REVIEW_GUIDANCE, /Em lacuna ou ordenação, preserve o raciocínio/iu);
  assert.match(PRACTICE_REVIEW_GUIDANCE, /sem converter cada passo em alternativas nem impor cota/iu);
  assert.doesNotMatch(PRACTICE_REVIEW_GUIDANCE, /\? Use alternativas plausíveis/u);
});
