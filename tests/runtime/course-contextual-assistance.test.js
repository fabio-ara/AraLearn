import { courseDesignFixture } from "../helpers/courseDesignFixture.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildCourseAssistanceContext as rawBuildContext,
  COURSE_ASSISTANCE_LIMITS,
  prepareCourseAssistanceProposal as rawPrepare,
  requestCourseAssistanceDiscussion as rawDiscussion
} from "../../src/assist/courseContextualAssistance.js";
import { buildCourseAssistanceCompositionChange } from
  "../../src/domain/courseAssistanceComposition.js";
import { validateProjectDocument } from "../../src/domain/aralearnProject.js";
import { normalizeMicrosequenceExplanation } from "../../src/domain/courseExplanation.js";

import { RESOURCE_CATALOG, RESOURCE_PACKAGE_REGISTRY } from "../../src/resources/catalog/resourceCatalog.js";
import { RESOURCE_CATALOG as authoringCatalog, RESOURCE_PACKAGE_REGISTRY as authoringRegistry }
  from "../../supabase/functions/_shared/aralearn/runtime/resources/catalog/resourceCatalog.js";

test("a assistência do Estudo e a autoria MCP oferecem o mesmo catálogo instalado e contratos", () => {
  const installed = RESOURCE_PACKAGE_REGISTRY.listCatalog();
  assert.ok(installed.length > 0);
  assert.equal(RESOURCE_CATALOG.catalogVersion, authoringCatalog.catalogVersion);
  assert.deepEqual(installed, authoringRegistry.listCatalog());
  for (const { id: packageId, version } of installed) {
    const identity = [{ packageId, version }];
    const local = RESOURCE_CATALOG.contracts(identity).items[0];
    assert.equal(local.status, "ok", packageId);
    assert.deepEqual(local, authoringCatalog.contracts(identity).items[0], packageId);
  }
});

const fixture = JSON.parse(readFileSync(new URL(
  "../fixtures/package/project-minimal.json",
  import.meta.url
), "utf8"));

const selection = Object.freeze({
  courseId: "10000000-0000-4000-8000-000000000001",
  moduleId: "module-fixture-minimal",
  lessonId: "lesson-fixture-minimal",
  microsequenceId: "micro-fixture-minimal",
  studyUnitId: "card-fixture-minimal-regra"
});

fixture.courses[0].id = selection.courseId;
function withConfiguration(value) {
  return { configuration: courseDesignFixture(value.selection, {
    scope: value.scope || value.confirmedProposal?.scope || "study_unit"
  }), ...value };
}
const buildCourseAssistanceContext = (value) => rawBuildContext(withConfiguration(value));
const prepareCourseAssistanceProposal = async (value) => rawPrepare(value.selection ? withConfiguration(value) : value);
const requestCourseAssistanceDiscussion = (value) => rawDiscussion(withConfiguration(value));

const runtimeConfig = Object.freeze({
  developmentRuntime: true,
  assistAllowedOrigins: Object.freeze(["https://api.deepseek.com"])
});

const providerConfig = Object.freeze({
  providerId: "deepseek",
  model: "deepseek-flash",
  endpoint: "https://api.deepseek.com/chat/completions",
  apiKey: "stub-credential"
});

function response(value) {
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [{
          message: { content: typeof value === "string" ? value : JSON.stringify(value) },
          finish_reason: "stop"
        }]
      };
    }
  };
}

const SCHEMA_MARKER = "\n\nSchema JSON obrigatório:\n";

function parsedRequest(request) {
  const content = request.body.messages[0].content;
  const markerIndex = content.indexOf(SCHEMA_MARKER);
  assert.ok(markerIndex > 0, "A mensagem de sistema precisa separar instruções e schema.");
  return {
    body: request.body,
    system: content.slice(0, markerIndex),
    schema: JSON.parse(content.slice(markerIndex + SCHEMA_MARKER.length)),
    prompt: JSON.parse(request.body.messages[1].content)
  };
}

function sequenceFetch(values, requests = []) {
  let index = 0;
  return async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const value = values[Math.min(index, values.length - 1)];
    index += 1;
    return response(value);
  };
}

function currentStudyUnit() {
  return structuredClone(fixture.courses[0].modules[0].lessons[0]
    .microsequences[0].studyUnits[0]);
}

function validChangedStudyUnit() {
  const unit = currentStudyUnit();
  unit.title = "Regra central revisada";
  unit.content[0].data.text = "Uma regra relaciona condições e consequências observáveis.";
  return unit;
}

test("contexto envia configuração focal resolvida sem substituir automático por defaults", async () => {
  const configuration = courseDesignFixture(selection);
  configuration.parameters[0].effectiveAssignment = {
    mode: "fixed", value: 3, origin: "research_condition", reason: "Condição comparativa fixada.",
    sourceScope: { kind: "course", ref: selection.courseId }, inherited: true
  };
  const requests = [];
  await rawDiscussion({ project: fixture, selection, configuration, message: "Discuta esta condição.",
    providerConfig, runtimeConfig, fetchImpl: sequenceFetch([{ message: "Condição preservada.", proposal: null }], requests) });
  const sent = parsedRequest(requests[0]).prompt.readOnlyContext.configuration;
  assert.equal(sent.parameters[0].value, 3);
  assert.equal(sent.parameters[0].origin, "research_condition");
  assert.equal(sent.parameters[1].value, null);
  assert.equal(sent.parameters[1].mode, "automatic");
  assert.equal(sent.courseRevision, 1);
  assert.equal(sent.parameters[0].reason, "Condição comparativa fixada.");
  assert.throws(() => rawBuildContext({ project: fixture, selection }), /leitura|desenho/iu);
  const wrongScope = courseDesignFixture(selection, { scope: "lesson" });
  assert.throws(() => rawBuildContext({ project: fixture, selection, configuration: wrongScope }),
    (error) => error.code === "assistance_configuration_mismatch");
});

test("conflito fixo permite discussão e impede preparar conteúdo antes de qualquer geração", async () => {
  const configuration = courseDesignFixture(selection);
  configuration.parameters[0].conflicts = [{ fixedScope: { kind: "course", ref: selection.courseId },
    fixedValue: 2, exceptionScope: { kind: "study_unit", ref: selection.studyUnitId }, exceptionValue: 3 }];
  const requests = [];
  await assert.rejects(() => rawPrepare({ project: fixture, selection, configuration,
    confirmedProposal: { scope: "study_unit", summary: "Explicar", changes: ["Explicar o conteúdo"], componentNeeds: [] },
    providerConfig, runtimeConfig, fetchImpl: sequenceFetch([], requests) }),
    (error) => error.code === "assistance_configuration_conflict");
  assert.equal(requests.length, 0);
  await assert.rejects(() => rawDiscussion({
    project: fixture, selection, configuration, message: "Revise a definição.",
    providerConfig, runtimeConfig, fetchImpl: sequenceFetch([{
      message: "Revisão.", proposal: null,
      rewrites: [{ id: currentStudyUnit().content[0].id, before: "só é verdadeira", after: "é verdadeira" }]
    }], requests)
  }), (error) => error.code === "assistance_configuration_conflict");
  assert.equal(requests.length, 1);
});

test("contexto separa escrita de leitura e inclui Unidade inteira sem Fontes ou PDFs", () => {
  const { context } = buildCourseAssistanceContext({
    project: fixture,
    selection,
    scope: "study_unit",
    writeTargetIds: ["card-fixture-minimal-regra-content"]
  });
  assert.deepEqual(context.writeTarget, {
    kind: "study_unit",
    id: selection.studyUnitId,
    selectedIds: ["card-fixture-minimal-regra-content"]
  });
  assert.equal(Object.hasOwn(context.readOnlyContext, "completeStudyUnit"), false);
  assert.deepEqual(context.readOnlyContext.target, currentStudyUnit());
  assert.equal(context.readOnlyContext.target.role, "theory");
  assert.equal((JSON.stringify(context).match(/A conjunção só é verdadeira/gu) || []).length, 1);
  assert.equal(context.readOnlyContext.microsequence.id, selection.microsequenceId);
  assert.equal(Object.hasOwn(context.readOnlyContext.microsequence, "role"), false);
  assert.equal(Object.hasOwn(context.readOnlyContext, "courseOutline"), false);
  assert.equal(Object.hasOwn(context.readOnlyContext, "neighboringStudyUnits"), false);
  assert.deepEqual(context.readOnlyContext.studyUnits.map(({ id }) => id),
    ["card-fixture-minimal-complete"]);
  assert.equal(context.readOnlyContext.curriculumPath.lesson.id, selection.lessonId);
  assert.ok(new TextEncoder().encode(JSON.stringify(context)).byteLength <=
    COURSE_ASSISTANCE_LIMITS.maximumContextBytes);
  assert.doesNotMatch(JSON.stringify(context), /pdf|sourceLinks|Fontes/iu);
});

test("contexto de assistência não apresenta o papel macro interno como decisão pedagógica", () => {
  const microsequenceContext = buildCourseAssistanceContext({
    project: fixture,
    selection,
    scope: "didactic_microsequence"
  }).context;
  assert.equal(Object.hasOwn(microsequenceContext.readOnlyContext.target, "role"), false);

  const lessonContext = buildCourseAssistanceContext({
    project: fixture,
    selection,
    scope: "lesson"
  }).context;
  assert.equal(lessonContext.readOnlyContext.target.microsequences.every((microsequence) =>
    !Object.hasOwn(microsequence, "role")), true);
  assert.equal(lessonContext.readOnlyContext.target.microsequences.every((microsequence) =>
    microsequence.studyUnits.every((studyUnit) => ["theory", "practice"].includes(studyUnit.role))),
  true);
});

test("#335 assistência de microssequência preserva cobertura interna sem reparo ou escrita curricular", async () => {
  const project = validateProjectDocument(structuredClone(fixture)).value;
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.scopeItemIds = ["33500000-0000-4000-8000-000000000001"];
  const before = structuredClone(project);
  const candidate = structuredClone(microsequence);
  candidate.branchOf = null;
  delete candidate.role;
  delete candidate.scopeItemIds;
  candidate.studyUnits[0].content[0].data.text = "Explicação focal revista com a cobertura original.";
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    project, selection,
    confirmedProposal: {
      summary: "Revisar a explicação das unidades escolhidas.",
      changes: ["Revisar a explicação sem alterar o planejamento."],
      scope: "didactic_microsequence",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig, runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Explicação revisada.", candidate }], requests)
  });
  assert.equal(requests.length, 1);
  assert.deepEqual(result.candidate.scopeItemIds, microsequence.scopeItemIds);
  const updated = result.proposedProject.courses[0].modules[0].lessons[0].microsequences[0];
  assert.deepEqual(updated.scopeItemIds, microsequence.scopeItemIds);
  assert.equal(updated.studyUnits[0].content[0].data.text, candidate.studyUnits[0].content[0].data.text);
  const change = buildCourseAssistanceCompositionChange({
    originalProject: project, proposedProject: result.proposedProject,
    selection, scope: "didactic_microsequence"
  });
  assert.deepEqual(change.upserts.map(({ entityType, entityId }) => [entityType, entityId]),
    [["study_unit", selection.studyUnitId]]);
  assert.deepEqual(change.deletes, []);
  const microsequenceRequest = parsedRequest(requests[0]);
  assert.equal(Object.hasOwn(microsequenceRequest.prompt.readOnlyContext.target, "scopeItemIds"), false);
  assert.equal(Object.hasOwn(microsequenceRequest.schema.properties.candidate.properties, "scopeItemIds"), false);
  assert.deepEqual(project, before);
});

test("#335 assistência de lição conserva cobertura por identidade ao reordenar e não inventa vínculos", async () => {
  const project = validateProjectDocument(structuredClone(fixture)).value;
  const lesson = project.courses[0].modules[0].lessons[0];
  const first = lesson.microsequences[0];
  first.scopeItemIds = ["33500000-0000-4000-8000-000000000001"];
  const copyMicrosequence = (source, suffix) => {
    const copy = structuredClone(source);
    copy.id += suffix;
    copy.title += suffix;
    copy.dependsOn = [];
    copy.studyUnits.forEach((unit) => {
      unit.id += suffix;
    });
    return copy;
  };
  const second = copyMicrosequence(first, "-segunda");
  second.scopeItemIds = ["33500000-0000-4000-8000-000000000002"];
  lesson.microsequences.push(second);
  const before = structuredClone(project);
  const added = copyMicrosequence(first, "-nova");
  const candidate = { microsequences: [second, added, first].map((microsequence) => {
    const copy = structuredClone(microsequence);
    copy.branchOf = null;
    delete copy.role;
    delete copy.scopeItemIds;
    return copy;
  }) };
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    project, selection,
    confirmedProposal: {
      summary: "Reorganizar as microssequências escolhidas.",
      changes: ["Reorganizar a composição e acrescentar uma explicação."],
      scope: "lesson",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig, runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Composição revisada.", candidate }], requests)
  });
  assert.equal(requests.length, 1);
  const updated = result.proposedProject.courses[0].modules[0].lessons[0].microsequences;
  assert.deepEqual(updated.map(({ id }) => id), [second.id, added.id, first.id]);
  assert.deepEqual(updated[0].scopeItemIds, second.scopeItemIds);
  assert.deepEqual(updated[2].scopeItemIds, first.scopeItemIds);
  assert.equal(Object.hasOwn(updated[1], "scopeItemIds"), false);
  const change = buildCourseAssistanceCompositionChange({
    originalProject: project, proposedProject: result.proposedProject, selection, scope: "lesson"
  });
  const rows = new Map(change.upserts.filter(({ entityType }) => entityType === "microsequence")
    .map((row) => [row.entityId, row.content]));
  assert.deepEqual(rows.get(first.id).scopeItemIds, first.scopeItemIds);
  assert.deepEqual(rows.get(second.id).scopeItemIds, second.scopeItemIds);
  assert.equal(Object.hasOwn(rows.get(added.id), "scopeItemIds"), false);
  const lessonRequest = parsedRequest(requests[0]);
  assert.equal(lessonRequest.prompt.readOnlyContext.target.microsequences
    .some((microsequence) => Object.hasOwn(microsequence, "scopeItemIds")), false);
  assert.equal(Object.hasOwn(lessonRequest.schema.properties.candidate
    .properties.microsequences.items.properties, "scopeItemIds"), false);
  assert.deepEqual(project, before);
});

test("#335 assistência não aceita cobertura fornecida pelo modelo como vínculo curricular", async () => {
  for (const scope of ["didactic_microsequence", "lesson"]) {
    const project = validateProjectDocument(structuredClone(fixture)).value;
    const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
    microsequence.scopeItemIds = ["33500000-0000-4000-8000-000000000001"];
    const before = structuredClone(project);
    const generated = structuredClone(microsequence);
    generated.branchOf = null;
    delete generated.role;
    generated.scopeItemIds = ["33500000-0000-4000-8000-000000000099"];
    generated.studyUnits[0].content[0].data.text = "Explicação revista sem reatribuir a cobertura.";
    const requests = [];
    const result = await prepareCourseAssistanceProposal({
      project, selection,
      confirmedProposal: {
        summary: "Revisar a explicação escolhida.", changes: ["Revisar a explicação."], scope,
        componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
      },
      providerConfig, runtimeConfig,
      fetchImpl: sequenceFetch([{ message: "Explicação revista.", candidate: scope === "lesson"
        ? { microsequences: [generated] } : generated }], requests)
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(result.proposedProject.courses[0].modules[0].lessons[0].microsequences[0]
      .scopeItemIds, microsequence.scopeItemIds);
    const sent = parsedRequest(requests[0]);
    assert.doesNotMatch(JSON.stringify(sent.prompt), /scopeItemIds|33500000-0000-4000-8000-000000000001/u);
    assert.deepEqual(project, before);
  }
});

test("seleção inválida ou obsoleta nunca amplia autoridade de escrita", () => {
  for (const scope of ["study_unit", "didactic_microsequence", "lesson"]) {
    assert.throws(() => buildCourseAssistanceContext({
      project: fixture,
      selection,
      scope,
      writeTargetIds: ["alvo-inexistente"]
    }), (error) => error.code === "assistance_write_target_invalid");
  }
});

test("pedido de mudança devolve e refina uma proposta concreta no escopo recebido", async () => {
  const requests = [];
  const fetchImpl = sequenceFetch([{
    message: "A Unidade apresenta a regra; proponho tornar essa função mais explícita.",
    proposal: {
      summary: "Explicitar a função da Unidade sem mudar sua representação.",
      changes: ["Reescrever a abertura com uma explicação direta."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    }
  }, {
    message: "Refinei a proposta para preservar o exemplo atual.",
    proposal: {
      summary: "Reescrever a explicação mantendo a representação textual.",
      changes: ["Simplificar a explicação.", "Preservar o exemplo atual."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    }
  }], requests);
  const discussed = await requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    message: "Explique primeiro o papel desta Unidade.",
    providerConfig,
    runtimeConfig,
    fetchImpl
  });
  assert.equal(discussed.proposal.changes.length, 1);
  const planned = await requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    message: "Agora proponha uma explicação mais direta.",
    conversation: [
      { role: "user", message: "Explique primeiro o papel desta Unidade." },
      { role: "assistant", message: discussed.message }
    ],
    currentProposal: discussed.proposal,
    providerConfig,
    runtimeConfig,
    fetchImpl
  });
  assert.equal(planned.proposal.scope, "study_unit");
  assert.equal(planned.proposal.changes.length, 2);
  assert.equal(planned.proposal.componentNeeds.length, 1);
  assert.deepEqual(
    parsedRequest(requests[1]).prompt.currentProposal,
    discussed.proposal
  );
  assert.match(parsedRequest(requests[0]).system, /abertura ao debate/iu);
});

test("discussão sem mudança aceita resposta sem proposta e não gera conteúdo", async () => {
  const requests = [];
  const discussed = await requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    message: "Explique a Unidade.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Apenas uma explicação.",
      proposal: null
    }], requests)
  });
  assert.equal(discussed.message, "Apenas uma explicação.");
  assert.equal(discussed.proposal, null);
  assert.equal(requests.length, 1);
  assert.deepEqual(parsedRequest(requests[0]).schema.properties.proposal.type, ["object", "null"]);
  await assert.rejects(prepareCourseAssistanceProposal({ confirmedProposal: discussed.proposal }), TypeError);
});

test("pipeline descobre contratos, repara saída semanticamente inválida e só aceita renderer real", async () => {
  const invalid = validChangedStudyUnit();
  invalid.content[0].data.text = "";
  const valid = validChangedStudyUnit();
  valid.content[0].data.languageTag = null;
  valid.content[0].data.textDirection = null;
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    confirmedProposal: {
      summary: "Tornar a regra mais direta em texto explicado.",
      changes: ["Reescrever a explicação em linguagem direta."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([
      { message: "Primeira composição.", candidate: invalid },
      { message: "Composição reparada.", candidate: valid }
    ], requests)
  });
  assert.deepEqual(Object.keys(result), [
    "contract", "scope", "message", "candidate", "proposedProject"
  ]);
  assert.equal(result.candidate.content[0].data.text, valid.content[0].data.text);
  assert.equal(Object.hasOwn(result.candidate.content[0].data, "languageTag"), false);
  assert.equal(Object.hasOwn(result.candidate.content[0].data, "textDirection"), false);
  assert.equal(result.proposedProject.courses[0].modules[0].lessons[0]
    .microsequences[0].studyUnits[0].content[0].data.text, valid.content[0].data.text);
  assert.equal(requests.length, 2);
  const repairPromptText = requests[1].body.messages[1].content;
  assert.match(repairPromptText, /repair/u);
  assert.match(repairPromptText, /exatamente uma forma/iu);
  assert.equal(parsedRequest(requests[1]).prompt.repair.rejectedCandidate.content[0].data.text, "");
  const generationPrompt = parsedRequest(requests[0]).prompt;
  assert.ok(generationPrompt.exactComponentContracts.every((item) =>
    !Object.hasOwn(item, "schema")
  ));
  assert.deepEqual(generationPrompt.confirmedProposal.changes,
    ["Reescrever a explicação em linguagem direta."]);
  assert.deepEqual(currentStudyUnit(), fixture.courses[0].modules[0]
    .lessons[0].microsequences[0].studyUnits[0]);
});

test("normalização de opcionais não aceita prosa nula, ramo rich incompleto nem campo desconhecido", async () => {
  for (const data of [{ text: null }, { text: "Texto.", format: "rich", blocks: [] }, { text: "Texto.", unknown: null }]) {
    const candidate = validChangedStudyUnit();
    candidate.content[0].data = data;
    const before = structuredClone(fixture);
    await assert.rejects(prepareCourseAssistanceProposal({ project: fixture, selection,
      confirmedProposal: { summary: "Revisar explicação.", changes: ["Reescrever somente a explicação."],
        scope: "study_unit", componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }] },
      providerConfig, runtimeConfig, fetchImpl: sequenceFetch([{ message: "Composição inválida.", candidate }])
    }), error => error.code === "assistance_candidate_invalid" && error.validationErrors.length > 0);
    assert.deepEqual(fixture, before);
  }
});

test("três composições inválidas preservam o projeto e nunca produzem prévia quebrada", async () => {
  const invalid = validChangedStudyUnit();
  invalid.content[0].package = "aralearn.resource.inexistente";
  const before = structuredClone(fixture);
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    confirmedProposal: {
      summary: "Trocar a explicação.",
      changes: ["Trocar a explicação atual."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([
      { message: "Tentativa 1", candidate: invalid },
      { message: "Tentativa 2", candidate: invalid },
      { message: "Tentativa 3", candidate: invalid }
    ])
  }), (error) => {
    assert.equal(error.code, "assistance_candidate_invalid");
    assert.match(error.message, /conteúdo original foi preservado/iu);
    return true;
  });
  assert.deepEqual(fixture, before);
});

test("Unidade e Microssequência preservam a identidade do alvo durante reparos", async () => {
  const changedUnit = validChangedStudyUnit();
  changedUnit.id = "unidade-fora-do-alvo";
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    confirmedProposal: {
      summary: "Revisar a Unidade escolhida.",
      changes: ["Revisar somente a Unidade escolhida."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch(Array(3).fill({
      message: "Troquei também a identidade.",
      candidate: changedUnit
    }))
  }), (error) => {
    assert.equal(error.code, "assistance_candidate_invalid");
    assert.ok(error.validationErrors.some((message) =>
      /preservar a unidade de estudo escolhida/u.test(message)
    ));
    return true;
  });

  const changedMicrosequence = structuredClone(
    fixture.courses[0].modules[0].lessons[0].microsequences[0]
  );
  changedMicrosequence.id = "microssequencia-fora-do-alvo";
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    confirmedProposal: {
      summary: "Reordenar a Microssequência escolhida.",
      changes: ["Reordenar as Unidades da Microssequência."],
      scope: "didactic_microsequence",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch(Array(3).fill({
      message: "Troquei também a identidade.",
      candidate: changedMicrosequence
    }))
  }), (error) => {
    assert.equal(error.code, "assistance_candidate_invalid");
    assert.ok(error.validationErrors.some((message) =>
      /preservar a microssequência escolhida/u.test(message)
    ));
    return true;
  });
});

test("seleção focal impede escrita em componentes e Unidades usados só como contexto", async () => {
  const changedTitle = validChangedStudyUnit();
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    writeTargetIds: [changedTitle.content[0].id],
    confirmedProposal: {
      summary: "Revisar somente o componente textual.",
      changes: ["Revisar o componente textual selecionado."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch(Array(3).fill({
      message: "Também alterei o título.",
      candidate: changedTitle
    }))
  }), (error) => {
    assert.equal(error.code, "assistance_candidate_invalid");
    assert.ok(error.validationErrors.some((message) => /título|title/iu.test(message)));
    return true;
  });

  const microsequence = structuredClone(
    fixture.courses[0].modules[0].lessons[0].microsequences[0]
  );
  const [selectedUnit, readOnlyUnit] = microsequence.studyUnits;
  readOnlyUnit.title = "Alteração fora da seleção";
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    writeTargetIds: [selectedUnit.id],
    confirmedProposal: {
      summary: "Revisar somente a primeira Unidade.",
      changes: ["Revisar a primeira Unidade selecionada."],
      scope: "didactic_microsequence",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch(Array(3).fill({
      message: "Também alterei a Unidade de contexto.",
      candidate: microsequence
    }))
  }), (error) => {
    assert.equal(error.code, "assistance_candidate_invalid");
    assert.ok(error.validationErrors.some((message) => /não foi escolhida/u.test(message)));
    return true;
  });
});

test("Lição aceita criação de Microssequência somente como proposta da própria Lição", async () => {
  const lesson = structuredClone(fixture.courses[0].modules[0].lessons[0]);
  const newMicrosequence = structuredClone(lesson.microsequences[0]);
  newMicrosequence.id = "micro-fixture-nova";
  newMicrosequence.title = "Aplicação da regra";
  newMicrosequence.studyUnits = newMicrosequence.studyUnits.slice(0, 1).map((unit, index) => ({
    ...unit,
    id: `${unit.id}-nova`,
    position: index + 1,
    content: unit.content.map((instance) => ({ ...instance, id: `${instance.id}-nova` })),
    response: unit.response ? { ...unit.response, id: `${unit.response.id}-nova` } : null,
    feedback: unit.feedback.map((instance) => ({ ...instance, id: `${instance.id}-nova` }))
  }));
  lesson.microsequences.forEach((microsequence) => { delete microsequence.role; });
  delete newMicrosequence.role;
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    confirmedProposal: {
      summary: "Adicionar uma Microssequência depois da atual.",
      changes: ["Adicionar uma Microssequência após a atual."],
      scope: "lesson",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "A Lição passa a ter duas Microssequências.",
      candidate: { microsequences: [lesson.microsequences[0], newMicrosequence] }
    }], requests)
  });
  assert.equal(result.scope, "lesson");
  assert.equal(result.candidate.microsequences.length, 2);
  assert.deepEqual(result.candidate.microsequences.map(({ role }) => role), [
    "explain", "explain"
  ]);
  assert.equal(result.proposedProject.courses[0].modules[0].lessons[0]
    .microsequences.length, 2);
  assert.deepEqual(result.proposedProject.courses[0].modules[0].lessons[0]
    .microsequences.map(({ role }) => role), ["explain", "explain"]);
  const prompt = parsedRequest(requests[0]).prompt;
  assert.equal(prompt.readOnlyContext.target.microsequences.every((microsequence) =>
    !Object.hasOwn(microsequence, "role")), true);
  const microsequenceSchema = parsedRequest(requests[0]).schema.properties.candidate
    .properties.microsequences.items;
  assert.equal(microsequenceSchema.required.includes("role"), false);
  assert.equal(Object.hasOwn(microsequenceSchema.properties, "role"), false);
  assert.equal(fixture.courses[0].modules[0].lessons[0].microsequences.length, 1);
});

test("diff estrutural tipado limita upserts e exclusões ao escopo confirmado", () => {
  const proposed = structuredClone(fixture);
  const units = proposed.courses[0].modules[0].lessons[0]
    .microsequences[0].studyUnits;
  units.reverse();
  units.forEach((unit, index) => { unit.position = index + 1; });
  units.pop();
  units[0].title = "Prática primeiro";
  const change = buildCourseAssistanceCompositionChange({
    originalProject: fixture,
    proposedProject: proposed,
    selection,
    scope: "didactic_microsequence"
  });
  assert.equal(change.changed, true);
  assert.deepEqual(change.deletes, [{
    entityType: "study_unit",
    entityId: "card-fixture-minimal-regra"
  }]);
  assert.equal(change.upserts.length, 1);
  assert.equal(change.upserts[0].entityId, "card-fixture-minimal-complete");
  assert.equal(change.upserts[0].position, 1);
  assert.deepEqual(change.changedStudyUnitIds, ["card-fixture-minimal-complete"]);
  assert.equal(change.upserts.some(({ entityType }) => entityType === "lesson"), false);
});

test("diff manual inclui o alvo estrutural e somente seus descendentes", () => {
  const proposed = structuredClone(fixture);
  const moduleValue = proposed.courses[0].modules[0];
  moduleValue.title = "Módulo revisto";
  moduleValue.lessons[0].title = "Lição revista";
  const moduleChange = buildCourseAssistanceCompositionChange({
    originalProject: fixture,
    proposedProject: proposed,
    selection,
    scope: "module"
  });
  assert.deepEqual(
    moduleChange.upserts.map(({ entityType }) => entityType),
    ["module", "lesson"]
  );

  const lessonProposed = structuredClone(fixture);
  lessonProposed.courses[0].modules[0].lessons[0].title = "Lição contextual";
  const lessonChange = buildCourseAssistanceCompositionChange({
    originalProject: fixture,
    proposedProject: lessonProposed,
    selection,
    scope: "lesson"
  });
  assert.deepEqual(lessonChange.upserts.map(({ entityType }) => entityType), ["lesson"]);
});

test("transporte DeepSeek reserva raciocínio além do texto de discussão e geração e preserva contrato e escopo", async () => {
  const discussionRequests = [];
  await rawDiscussion({
    project: fixture,
    selection,
    configuration: courseDesignFixture(selection),
    message: "Explique a regra sem alterar o texto.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "A regra afirma a conjunção das duas condições.", proposal: null }], discussionRequests)
  });
  const discussion = parsedRequest(discussionRequests[0]);
  assert.equal(discussionRequests[0].url, "https://api.deepseek.com/chat/completions");
  assert.equal(discussion.body.max_tokens, 5_296);
  assert.deepEqual(discussion.body.messages.map(({ role }) => role), ["system", "user"]);
  assert.equal(discussionRequests[0].body.messages[0].content,
    `${discussion.system}${SCHEMA_MARKER}${JSON.stringify(discussion.schema)}`);
  assert.equal(discussion.prompt.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(discussion.prompt.scope, "study_unit");
  assert.match(discussion.system, /pergunta breve e rigorosa no vocabulário da microssequência/iu);
  assert.match(discussion.system, /confirmação[^.]*não gera edição/iu);
  assert.match(discussion.system, /erro ou imprecisão identificável/iu);
  assert.match(discussion.system, /tabela/iu);
  assert.match(discussion.system, /fluxograma/iu);
  assert.match(discussion.system, /choice/iu);
  assert.match(discussion.system, /paragraph/iu);
  assert.match(discussion.system, /injeção de conteúdo/iu);
  assert.equal(Object.hasOwn(discussion.schema.properties, "rewrites"), true);

  const generationRequests = [];
  const changed = validChangedStudyUnit();
  await rawPrepare({
    project: fixture,
    selection,
    configuration: courseDesignFixture(selection),
    confirmedProposal: {
      summary: "Tornar a regra mais direta.",
      changes: ["Reescrever a explicação."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Regra revista.", candidate: changed }], generationRequests)
  });
  const generation = parsedRequest(generationRequests[0]);
  assert.equal(generationRequests[0].body.max_tokens, 12_096);
  assert.equal(generation.prompt.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(generation.prompt.scope, "study_unit");
  assert.match(generation.system, /metadados, IDs, slots/iu);
  assert.match(generation.system, /injeção de conteúdo/iu);
  assert.match(generation.system, /exactComponentContracts/iu);
});

test("contexto projeta explicação e demais unidades sem duplicar alvo, mídia bruta, fontes ou dados privados", () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.explanation = {
    title: "Apoio compartilhado",
    content: [{
      id: "explicacao-apoio",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "A explicação de apoio prefacia a conjunção." }
    }]
  };
  microsequence.explanationPlan = {
    purpose: "Situar a conjunção.",
    prerequisites: ["proposições"],
    relations: ["condição conjunta"],
    sourceIds: ["fonte-privada-unica"]
  };
  microsequence.scopeItemIds = ["33500000-0000-4000-8000-000000000001"];
  const target = microsequence.studyUnits[0];
  target.content[0].data.privateData = "segredo-unico";
  target.content[0].data.url = "data:image/png;base64,SEGREDO";
  microsequence.studyUnits[1].title = "Vizinha posterior";
  microsequence.studyUnits[1].content[0].data.text = "Texto próprio da unidade vizinha seguinte.";
  const context = buildCourseAssistanceContext({ project, selection, scope: "study_unit" }).context;
  const readOnly = context.readOnlyContext;
  assert.equal(context.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(context.scope, "study_unit");
  assert.equal(Object.hasOwn(readOnly, "completeStudyUnit"), false);
  assert.equal(readOnly.explanation.title, "Apoio compartilhado");
  assert.match(JSON.stringify(readOnly.explanation), /A explicação de apoio prefacia a conjunção/iu);
  assert.deepEqual(readOnly.studyUnits.map(({ id }) => id),
    ["card-fixture-minimal-complete"]);
  assert.match(JSON.stringify(readOnly.studyUnits), /Texto próprio da unidade vizinha seguinte/iu);
  assert.equal(Object.hasOwn(readOnly, "neighboringStudyUnits"), false);
  assert.equal(Object.hasOwn(readOnly, "courseOutline"), false);
  assert.equal(readOnly.explanationPlan.sourceIds, undefined);
  assert.match(JSON.stringify(readOnly.explanationPlan), /Situar a conjunção/iu);
  const serialized = JSON.stringify(context);
  for (const forbidden of [
    "fonte-privada-unica", "segredo-unico", "SEGREDO", "base64", "privateData", "sourceIds"
  ]) {
    assert.equal(serialized.includes(forbidden), false, `Contexto não deve conter ${forbidden}.`);
  }
  assert.equal((serialized.match(/A conjunção só é verdadeira/gu) || []).length, 1);
  assert.ok(new TextEncoder().encode(serialized).byteLength <=
    COURSE_ASSISTANCE_LIMITS.maximumContextBytes);
});

test("study_unit e explanationOnly recebem a microssequência inteira sem vazar outros cursos ou microssequências", () => {
  const project = structuredClone(fixture);
  const course = project.courses[0];
  const lesson = course.modules[0].lessons[0];
  const microsequence = lesson.microsequences[0];
  const foreignMicrosequence = structuredClone(microsequence);
  foreignMicrosequence.id = "micro-outra-nao-visivel";
  foreignMicrosequence.title = "MICROSSEQUÊNCIA EXTERNA NÃO VISÍVEL";
  foreignMicrosequence.goal = "OBJETIVO EXTERNO NÃO VISÍVEL";
  foreignMicrosequence.studyUnits = foreignMicrosequence.studyUnits.map((unit, index) => ({
    ...unit,
    id: `unidade-externa-${index}`,
    title: "Unidade externa não visível",
    content: [{
      id: `conteudo-externo-${index}`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "TEXTO DE OUTRA MICROSSEQUÊNCIA NÃO VISÍVEL" }
    }]
  }));
  lesson.microsequences.push(foreignMicrosequence);
  const foreignCourse = structuredClone(course);
  foreignCourse.id = "outro-curso-nao-visivel";
  foreignCourse.title = "OUTRO CURSO NÃO VISÍVEL";
  foreignCourse.modules[0].lessons[0].microsequences[0].title =
    "MICROSSEQUÊNCIA DE OUTRO CURSO NÃO VISÍVEL";
  foreignCourse.modules[0].lessons[0].microsequences[0].studyUnits[0].content[0].data.text =
    "TEXTO DE OUTRO CURSO NÃO VISÍVEL";
  project.courses.push(foreignCourse);

  microsequence.explanation = {
    title: "Explicação da conjunção",
    content: [
      {
        id: "explicacao-conjuncao-1",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: "A explicação de apoio antecede a regra da conjunção." }
      },
      {
        id: "explicacao-conjuncao-2",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: "A segunda parte relaciona a regra a um exemplo." }
      }
    ]
  };
  microsequence.explanationPlan = {
    purpose: "Situar a conjunção.",
    prerequisites: ["proposições"],
    relations: ["condição conjunta"],
    sourceIds: ["fonte-privada-explicacao"]
  };
  const target = microsequence.studyUnits[0];
  target.content[0].data.privateData = "segredo-do-alvo";
  target.content[0].data.url = "data:image/png;base64,SEGREDO";
  const otherUnit = microsequence.studyUnits[1];
  otherUnit.title = "Unidade companheira";
  otherUnit.content[0].data.text = "Texto próprio da unidade companheira.";

  const studyUnitContext = buildCourseAssistanceContext({
    project, selection, scope: "study_unit"
  }).context;
  const studyReadOnly = studyUnitContext.readOnlyContext;
  assert.equal(studyUnitContext.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(studyUnitContext.scope, "study_unit");
  assert.equal(studyUnitContext.explanationOnly, undefined);
  assert.equal(studyReadOnly.target.id, target.id);
  assert.equal(studyReadOnly.target.content[0].data.text, target.content[0].data.text);
  assert.equal(Object.hasOwn(studyReadOnly.target.content[0].data, "privateData"), false);
  assert.equal(Object.hasOwn(studyReadOnly.target.content[0].data, "url"), false);
  assert.deepEqual(studyReadOnly.studyUnits.map(({ id }) => id), [otherUnit.id]);
  assert.equal(studyReadOnly.explanation.title, "Explicação da conjunção");
  assert.deepEqual(studyReadOnly.explanation.content.map(({ id }) => id),
    ["explicacao-conjuncao-1", "explicacao-conjuncao-2"]);
  assert.match(JSON.stringify(studyReadOnly.explanation),
    /A explicação de apoio antecede a regra/iu);
  assert.equal(studyReadOnly.explanationPlan.sourceIds, undefined);
  assert.match(JSON.stringify(studyReadOnly.explanationPlan), /Situar a conjunção/iu);
  assert.equal(studyReadOnly.configuration.scope.kind, "study_unit");
  assert.equal(studyReadOnly.microsequence.id, selection.microsequenceId);
  assert.equal(Object.hasOwn(studyReadOnly, "courseOutline"), false);
  assert.equal(Object.hasOwn(studyReadOnly, "neighboringStudyUnits"), false);
  assert.deepEqual([
    studyReadOnly.target.id,
    ...studyReadOnly.studyUnits.map(({ id }) => id)
  ], microsequence.studyUnits.map(({ id }) => id));

  const explanationContext = buildCourseAssistanceContext({
    project, selection, scope: "didactic_microsequence", explanationOnly: true
  }).context;
  const explanationReadOnly = explanationContext.readOnlyContext;
  assert.equal(explanationContext.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(explanationContext.scope, "didactic_microsequence");
  assert.equal(explanationContext.explanationOnly, true);
  assert.deepEqual(explanationContext.writeTarget, {
    kind: "didactic_microsequence",
    id: selection.microsequenceId,
    selectedIds: ["explanation"]
  });
  assert.equal(explanationReadOnly.configuration.scope.kind, "didactic_microsequence");
  assert.equal(explanationReadOnly.configuration.scope.ref, selection.microsequenceId);
  assert.equal(explanationReadOnly.target.title, "Explicação da conjunção");
  assert.deepEqual(explanationReadOnly.target.content.map(({ id }) => id),
    ["explicacao-conjuncao-1", "explicacao-conjuncao-2"]);
  assert.equal(Object.hasOwn(explanationReadOnly, "explanation"), false);
  assert.equal(Object.hasOwn(explanationReadOnly, "courseOutline"), false);
  assert.deepEqual(explanationReadOnly.studyUnits.map(({ id }) => id),
    microsequence.studyUnits.map(({ id }) => id));
  assert.ok(explanationReadOnly.studyUnits.every((unit) =>
    unit.id && unit.title && Array.isArray(unit.content) &&
    unit.content.every((instance) =>
      instance.id && typeof instance.text === "string")));
  assert.equal(explanationReadOnly.explanationPlan.sourceIds, undefined);
  assert.equal(explanationReadOnly.microsequence.id, selection.microsequenceId);

  for (const serialized of [
    JSON.stringify(studyUnitContext),
    JSON.stringify(explanationContext)
  ]) {
    for (const forbidden of [
      "MICROSSEQUÊNCIA EXTERNA NÃO VISÍVEL",
      "TEXTO DE OUTRA MICROSSEQUÊNCIA NÃO VISÍVEL",
      "OUTRO CURSO NÃO VISÍVEL",
      "MICROSSEQUÊNCIA DE OUTRO CURSO NÃO VISÍVEL",
      "TEXTO DE OUTRO CURSO NÃO VISÍVEL",
      "fonte-privada-explicacao",
      "segredo-do-alvo",
      "SEGREDO",
      "base64",
      "privateData",
      "sourceIds"
    ]) {
      assert.equal(serialized.includes(forbidden), false,
        `Contexto não deve conter ${forbidden}.`);
    }
  }
  assert.equal(
    (JSON.stringify(explanationContext).match(/A explicação de apoio antecede a regra/gu) || []).length,
    1
  );
});

test("orçamento prioriza alvo integral e preserva resumos e IDs das demais unidades antes de omitir", () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  const target = microsequence.studyUnits[0];
  const longTargetText = "A conjunção é integral neste alvo. ".repeat(900);
  target.content = [
    {
      id: "alvo-integral-1",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: longTargetText }
    },
    {
      id: "alvo-integral-2",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "Trecho final integral do alvo." }
    }
  ];
  const units = [target];
  for (let index = 1; index <= 36; index += 1) {
    const unit = structuredClone(fixture.courses[0].modules[0].lessons[0]
      .microsequences[0].studyUnits[1]);
    unit.id = `contexto-${index}`;
    unit.position = index + 1;
    unit.title = `Unidade de contexto ${index} ${"título ".repeat(20)}`.trim();
    unit.content = Array.from({ length: 4 }, (_, item) => ({
      id: `contexto-${index}-conteudo-${item}`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: {
        text: `Resumo pedagógico da unidade ${index}, trecho ${item}. ${"x".repeat(5_000)}`
      }
    }));
    unit.response = null;
    unit.feedback = Array.from({ length: 2 }, (_, item) => ({
      id: `contexto-${index}-retorno-${item}`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: `Retorno da unidade ${index}, item ${item}. ${"y".repeat(5_000)}` }
    }));
    unit.topics = Array.from({ length: 16 }, (_, item) =>
      `Tópico ${index}-${item} ${"t".repeat(240)}`);
    units.push(unit);
  }
  microsequence.studyUnits = units;
  const explanationText = "E".repeat(7_000);
  microsequence.explanation = {
    title: "Explicação extensa",
    content: [
      {
        id: "explicacao-extensa-1",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: explanationText }
      },
      {
        id: "explicacao-extensa-2",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: "F".repeat(7_000) }
      }
    ]
  };
  const serializedBytes = (value) =>
    new TextEncoder().encode(JSON.stringify(value)).byteLength;
  const maximum = COURSE_ASSISTANCE_LIMITS.maximumContextBytes;

  const study = buildCourseAssistanceContext({
    project, selection, scope: "study_unit"
  }).context;
  assert.ok(serializedBytes(study) <= maximum);
  assert.equal(study.readOnlyContext.target.content[0].data.text, longTargetText);
  assert.equal(study.readOnlyContext.target.content[1].data.text,
    "Trecho final integral do alvo.");
  const studyOtherIds = units.slice(1).map(({ id }) => id);
  const studyRepresented = new Set([
    ...study.readOnlyContext.studyUnits.map(({ id }) => id),
    ...(study.readOnlyContext.omittedStudyUnitIds || [])
  ]);
  assert.deepEqual([...studyRepresented].sort(), studyOtherIds.sort());
  assert.ok(study.readOnlyContext.studyUnits.length > 0);
  assert.ok(study.readOnlyContext.studyUnits.every(({ id, title }) => id && title));
  assert.ok(study.readOnlyContext.studyUnits.some(({ summary }) =>
    typeof summary === "string" && summary.includes("Resumo pedagógico")));
  assert.equal(study.readOnlyContext.explanation.title, "Explicação extensa");
  assert.ok(study.readOnlyContext.explanation.content.some(({ text }) =>
    typeof text === "string" && text.length > 0));
  assert.equal(Object.hasOwn(study.readOnlyContext, "courseOutline"), false);

  const explanation = buildCourseAssistanceContext({
    project, selection, scope: "didactic_microsequence", explanationOnly: true
  }).context;
  assert.ok(serializedBytes(explanation) <= maximum);
  assert.equal(explanation.readOnlyContext.target.content[0].data.text, explanationText);
  assert.equal(explanation.readOnlyContext.target.content[1].data.text, "F".repeat(7_000));
  const explanationRepresented = new Set([
    ...explanation.readOnlyContext.studyUnits.map(({ id }) => id),
    ...(explanation.readOnlyContext.omittedStudyUnitIds || [])
  ]);
  assert.deepEqual([...explanationRepresented].sort(),
    units.map(({ id }) => id).sort());
  assert.ok(explanation.readOnlyContext.studyUnits.every(({ id, title }) => id && title));
  assert.ok(explanation.readOnlyContext.studyUnits.some(({ summary }) =>
    typeof summary === "string" && summary.includes("Resumo pedagógico")));
  assert.equal(Object.hasOwn(explanation.readOnlyContext, "courseOutline"), false);

  const oversizedTarget = structuredClone(project);
  oversizedTarget.courses[0].modules[0].lessons[0].microsequences[0]
    .studyUnits[0].content = [{
      id: "alvo-grande-demais",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "x".repeat(100_000) }
    }];
  assert.throws(() => buildCourseAssistanceContext({
    project: oversizedTarget,
    selection,
    scope: "study_unit"
  }), (error) => error.code === "assistance_target_too_large");
});

test("explanationOnly discute a Explicação com payload completo, flag no envelope e sem proposta estrutural", async () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.explanation = {
    title: "Explicação da regra central",
    content: [{
      id: "explicacao-regra-paragraph",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "A explicação relaciona a conjunção às duas unidades de estudo." }
    }]
  };
  const requests = [];
  const result = await requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Explique o papel das unidades na Explicação.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "As unidades retomam a explicação em contexto de leitura.",
      proposal: null
    }], requests)
  });
  assert.equal(requests.length, 1);
  const sent = parsedRequest(requests[0]);
  assert.equal(requests[0].body.max_tokens, 5_296);
  assert.equal(sent.prompt.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(sent.prompt.scope, "didactic_microsequence");
  assert.equal(sent.prompt.explanationOnly, true);
  assert.equal(sent.prompt.message, "Explique o papel das unidades na Explicação.");
  assert.equal(sent.prompt.currentProposal, null);
  assert.equal(sent.prompt.readOnlyContext.target.title, "Explicação da regra central");
  assert.match(JSON.stringify(sent.prompt.readOnlyContext.target),
    /relaciona a conjunção às duas unidades/iu);
  assert.deepEqual(sent.prompt.readOnlyContext.studyUnits.map(({ id }) => id),
    microsequence.studyUnits.map(({ id }) => id));
  assert.equal(Object.hasOwn(sent.prompt.readOnlyContext, "explanation"), false);
  assert.equal(Object.hasOwn(sent.prompt.readOnlyContext, "courseOutline"), false);
  assert.equal(sent.schema.properties.proposal.properties.scope.const, "explanation");
  assert.equal(Object.hasOwn(sent.schema.properties, "rewrites"), true);
  assert.match(sent.system, /explanationOnly/iu);
  assert.match(sent.system, /Não proponha mudança estrutural/iu);
  assert.match(sent.system, /somente IDs de parágrafos da própria Explicação/iu);
  assert.deepEqual(Object.keys(result), ["message", "proposal"]);
  assert.deepEqual(result, {
    message: "As unidades retomam a explicação em contexto de leitura.",
    proposal: null
  });
});

test("explanationOnly devolve prévia validada da Explicação e permite refinamento com previousCandidate", async () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.explanation = {
    title: "Explicação da regra central",
    content: [
      {
        id: "explicacao-regra-1",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: "A conjunção só é verdadeira quando ambas as proposições são verdadeiras." }
      },
      {
        id: "explicacao-regra-2",
        package: "aralearn.resource.paragraph",
        version: "1.0.0",
        data: { text: "Uma única condição falsa basta para tornar a conjunção falsa." }
      }
    ]
  };
  const original = structuredClone(project);
  const requests = [];
  const result = await requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Corrija a ênfase redundante na Explicação.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Removi a redundância apenas na Explicação.",
      proposal: null,
      rewrites: [{
        id: "explicacao-regra-1",
        before: "só é verdadeira",
        after: "é verdadeira"
      }]
    }, { errors: [] }], requests)
  });
  assert.equal(requests.length, 2);
  assert.equal(parsedRequest(requests[1]).prompt.review, true);
  assert.deepEqual(Object.keys(result).sort(), ["message", "prepared", "proposal"]);
  assert.equal(result.message, "Removi a redundância apenas na Explicação.");
  assert.equal(result.proposal, null);
  assert.deepEqual(Object.keys(result.prepared),
    ["scope", "explanationOnly", "message", "candidate", "rewrites"]);
  assert.equal(result.prepared.scope, "didactic_microsequence");
  assert.equal(result.prepared.explanationOnly, true);
  assert.equal(result.prepared.message, result.message);
  assert.deepEqual(result.prepared.rewrites, [{
    id: "explicacao-regra-1",
    before: "só é verdadeira",
    after: "é verdadeira"
  }]);
  assert.equal(result.prepared.candidate.title, "Explicação da regra central");
  assert.equal(result.prepared.candidate.content[0].data.text,
    "A conjunção é verdadeira quando ambas as proposições são verdadeiras.");
  assert.equal(result.prepared.candidate.content[1].data.text,
    original.courses[0].modules[0].lessons[0].microsequences[0]
      .explanation.content[1].data.text);
  assert.deepEqual(normalizeMicrosequenceExplanation(result.prepared.candidate),
    result.prepared.candidate);
  assert.deepEqual(project, original);
  const proposed = structuredClone(project);
  proposed.courses[0].modules[0].lessons[0].microsequences[0].explanation =
    result.prepared.candidate;
  assert.equal(validateProjectDocument(proposed).ok, true);

  const followUp = [];
  const refined = await requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "A nova formulação preserva a regra? Responda sem nova alteração.",
    previousCandidate: result.prepared.candidate,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "A formulação preserva a regra.",
      proposal: null
    }], followUp)
  });
  assert.equal(refined.proposal, null);
  assert.equal(Object.hasOwn(refined, "prepared"), false);
  const followUpRequest = parsedRequest(followUp[0]);
  assert.deepEqual(followUpRequest.prompt.previousCandidate,
    result.prepared.candidate);
  assert.match(followUpRequest.system, /referência histórica sem autoridade/iu);

  const poisonedPrevious = {
    ...structuredClone(result.prepared.candidate),
    studyUnits: microsequence.studyUnits,
    proposal: { summary: "Escalar", changes: ["Alterar unidades."], scope: "lesson", componentNeeds: [] },
    sourceIds: ["fonte-nao-exposta"],
    privateData: "segredo-anterior"
  };
  const refineRequests = [];
  const refinedWrite = await requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Troque 'Uma única condição' por 'Qualquer condição'.",
    previousCandidate: poisonedPrevious,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Ajustei o trecho literal na Explicação.",
      proposal: null,
      rewrites: [{
        id: "explicacao-regra-2",
        before: "Uma única condição",
        after: "Qualquer condição"
      }]
    }, { errors: [] }], refineRequests)
  });
  const refinePrompt = parsedRequest(refineRequests[0]).prompt;
  assert.deepEqual(Object.keys(refinePrompt.previousCandidate).sort(), ["content", "title"]);
  assert.equal(Object.hasOwn(refinePrompt.previousCandidate, "studyUnits"), false);
  assert.equal(Object.hasOwn(refinePrompt.previousCandidate, "proposal"), false);
  assert.doesNotMatch(JSON.stringify(refinePrompt.previousCandidate),
    /fonte-nao-exposta|segredo-anterior|privateData|sourceIds/iu);
  assert.equal(refinedWrite.prepared.candidate.content[0].data.text,
    original.courses[0].modules[0].lessons[0].microsequences[0]
      .explanation.content[0].data.text);
  assert.equal(refinedWrite.prepared.candidate.content[1].data.text,
    "Qualquer condição falsa basta para tornar a conjunção falsa.");
  assert.deepEqual(project, original);
});

test("explanationOnly recusa escrita fora da Explicação, proposta estrutural, escopo e conflitos", async () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.explanation = {
    title: "Explicação da regra central",
    content: [{
      id: "explicacao-regra-paragraph",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "A conjunção só é verdadeira quando ambas as proposições são verdadeiras." }
    }]
  };
  const unitParagraphId = microsequence.studyUnits[0].content[0].id;
  const explanationParagraphId = "explicacao-regra-paragraph";
  const before = structuredClone(project);

  const blockedRequests = [];
  assert.throws(() => buildCourseAssistanceContext({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    writeTargetIds: [unitParagraphId]
  }), (error) => error.code === "assistance_write_target_invalid");
  assert.equal(blockedRequests.length, 0);

  const unitRewriteRequests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Corrija a prosa da unidade.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Corrigi a unidade.",
      proposal: null,
      rewrites: [{
        id: unitParagraphId,
        before: "só é verdadeira",
        after: "é verdadeira"
      }]
    }], unitRewriteRequests)
  }), (error) => error.code === "assistance_rewrite_target_invalid");
  assert.equal(unitRewriteRequests.length, 1);
  assert.deepEqual(project, before);

  const structuralRequests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Reestruture a microssequência.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Proponho reestruturar.",
      proposal: {
        summary: "Reestruturar.",
        changes: ["Alterar unidades."],
        scope: "didactic_microsequence",
        componentNeeds: []
      }
    }], structuralRequests)
  }), (error) => error.code === "provider_scope_violation");
  assert.equal(structuralRequests.length, 1);
  assert.deepEqual(project, before);

  const currentProposalRequests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Refine a proposta.",
    currentProposal: {
      summary: "Reestruturar.",
      changes: ["Alterar unidades."],
      scope: "didactic_microsequence",
      componentNeeds: []
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], currentProposalRequests)
  }), (error) => error.code === "assistance_explanation_only_conflict");
  assert.equal(currentProposalRequests.length, 0);

  const appendOnlyRequests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project,
    selection,
    scope: "didactic_microsequence",
    explanationOnly: true,
    appendOnly: true,
    writeTargetIds: microsequence.studyUnits.map(({ id }) => id),
    message: "Acrescente uma unidade.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], appendOnlyRequests)
  }), (error) => error.code === "assistance_explanation_only_conflict");
  assert.equal(appendOnlyRequests.length, 0);

  const wrongScopeRequests = [];
  assert.throws(() => rawBuildContext({
    project,
    selection,
    configuration: courseDesignFixture(selection, { scope: "study_unit" }),
    scope: "study_unit",
    explanationOnly: true
  }), (error) => error.code === "assistance_explanation_only_unsupported");
  assert.equal(wrongScopeRequests.length, 0);

  const generationRequests = [];
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project,
    selection,
    explanationOnly: true,
    confirmedProposal: {
      summary: "Alterar a Explicação.",
      changes: ["Reescrever a Explicação."],
      scope: "didactic_microsequence",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], generationRequests)
  }), (error) => error.code === "assistance_explanation_only_unsupported");
  assert.equal(generationRequests.length, 0);

  const conflictConfiguration = courseDesignFixture(selection, {
    scope: "didactic_microsequence"
  });
  conflictConfiguration.parameters[0].conflicts = [{
    fixedScope: { kind: "course", ref: selection.courseId },
    fixedValue: 2,
    exceptionScope: { kind: "didactic_microsequence", ref: selection.microsequenceId },
    exceptionValue: 3
  }];
  const conflictRequests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project,
    selection,
    configuration: conflictConfiguration,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Corrija a prosa da Explicação.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Corrigido.",
      proposal: null,
      rewrites: [{
        id: explanationParagraphId,
        before: "só é verdadeira",
        after: "é verdadeira"
      }]
    }], conflictRequests)
  }), (error) => error.code === "assistance_configuration_conflict");
  assert.equal(conflictRequests.length, 1);
  assert.deepEqual(project, before);

  const discussionRequests = [];
  const discussed = await requestCourseAssistanceDiscussion({
    project,
    selection,
    configuration: conflictConfiguration,
    scope: "didactic_microsequence",
    explanationOnly: true,
    message: "Explique a Explicação sem alterar.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "A Explicação permanece como está.",
      proposal: null
    }], discussionRequests)
  });
  assert.equal(discussionRequests.length, 1);
  assert.equal(discussed.proposal, null);
  assert.equal(Object.hasOwn(discussed, "prepared"), false);
  assert.deepEqual(project, before);
});

test("explanationOnly valida trechos literais, duplicações e prosa resultante sem alterar o projeto", async () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  const originalText = "A regra da conjunção é explicada pela regra das duas condições.";
  microsequence.explanation = {
    title: "Explicação da regra central",
    content: [{
      id: "explicacao-regra-paragraph",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: originalText }
    }]
  };
  const before = structuredClone(project);
  const cases = [
    {
      name: "trecho ambíguo",
      rewrites: [{
        id: "explicacao-regra-paragraph",
        before: "regra",
        after: "norma"
      }],
      code: "assistance_rewrite_literal_invalid"
    },
    {
      name: "sem alteração literal",
      rewrites: [{
        id: "explicacao-regra-paragraph",
        before: "regra",
        after: "regra"
      }],
      code: "assistance_rewrite_invalid"
    },
    {
      name: "duplicação do mesmo parágrafo",
      rewrites: [
        {
          id: "explicacao-regra-paragraph",
          before: "A regra da conjunção",
          after: "A norma da conjunção"
        },
        {
          id: "explicacao-regra-paragraph",
          before: "das duas condições",
          after: "das duas premissas"
        }
      ],
      code: "assistance_rewrite_duplicate"
    },
    {
      name: "parágrafo vazio",
      rewrites: [{
        id: "explicacao-regra-paragraph",
        before: originalText,
        after: ""
      }],
      code: "assistance_rewrite_invalid"
    },
    {
      name: "prosa inválida",
      rewrites: [{
        id: "explicacao-regra-paragraph",
        before: "A regra da conjunção",
        after: "A `regra da conjunção"
      }],
      code: "assistance_candidate_invalid"
    }
  ];
  for (const entry of cases) {
    const projectCopy = structuredClone(project);
    const snapshot = structuredClone(projectCopy);
    const requests = [];
    await assert.rejects(() => requestCourseAssistanceDiscussion({
      project: projectCopy,
      selection,
      scope: "didactic_microsequence",
      explanationOnly: true,
      message: "Revise a Explicação.",
      providerConfig,
      runtimeConfig,
      fetchImpl: sequenceFetch([{
        message: "Corrigido.",
        proposal: null,
        rewrites: entry.rewrites
      }], requests)
    }), (error) => error.code === entry.code, entry.name);
    assert.equal(requests.length, 1, entry.name);
    assert.deepEqual(projectCopy, snapshot, entry.name);
  }
  assert.deepEqual(project, before);
});

test("correção literal de prosa com conferência de sentido devolve proposta refinável e prévia validada com rewrites", async () => {
  const project = structuredClone(fixture);
  const before = structuredClone(project);
  const requests = [];
  const rewrites = [{
    id: "card-fixture-minimal-regra-content",
    before: "só é verdadeira",
    after: "é verdadeira"
  }];
  const result = await requestCourseAssistanceDiscussion({
    project,
    selection,
    writeTargetIds: ["card-fixture-minimal-regra-content"],
    message: "Corrija apenas a repetição de 'só' na explicação.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Removi a ênfase redundante sem mudar a regra.",
      proposal: null,
      rewrites
    }, { errors: [] }], requests)
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].body.max_tokens, 5_296);
  assert.deepEqual(Object.keys(result).sort(), ["message", "prepared", "proposal"]);
  assert.equal(result.message, "Removi a ênfase redundante sem mudar a regra.");
  assert.equal(result.proposal.scope, "study_unit");
  assert.equal(result.proposal.summary, result.message);
  assert.equal(result.proposal.changes.length, 1);
  assert.deepEqual(result.proposal.componentNeeds, []);
  assert.equal(result.prepared.contract, "aralearn.course-assistance-proposal.v1");
  assert.equal(result.prepared.scope, "study_unit");
  assert.equal(result.prepared.message, result.message);
  assert.deepEqual(result.prepared.rewrites, rewrites);
  const updated = result.prepared.candidate;
  assert.equal(updated.content[0].data.text,
    "A conjunção é verdadeira quando as duas proposições são verdadeiras.");
  const original = currentStudyUnit();
  for (const field of ["id", "position", "title", "role", "response", "feedback", "topics"]) {
    assert.deepEqual(updated[field], original[field]);
  }
  assert.equal(updated.content[0].id, original.content[0].id);
  assert.equal(updated.content[0].package, original.content[0].package);
  assert.equal(updated.content[0].version, original.content[0].version);
  assert.equal(validateProjectDocument(result.prepared.proposedProject).ok, true);
  assert.deepEqual(project, before);

  const followUp = [];
  const refined = await requestCourseAssistanceDiscussion({
    project,
    selection,
    message: "Explique sem mudar mais nada.",
    currentProposal: result.proposal,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "A regra permanece conjuntiva.", proposal: null }], followUp)
  });
  assert.equal(refined.proposal, null);
  assert.deepEqual(parsedRequest(followUp[0]).prompt.currentProposal, result.proposal);
});

test("correção rápida rejeita trecho ambíguo, não literal, réplica, alvo não autorizado ou prévia inválida", async () => {
  const base = structuredClone(fixture);
  const paragraphId = "card-fixture-minimal-regra-content";
  const cases = [
    {
      name: "trecho ambíguo",
      rewrite: { id: paragraphId, before: "verdadeira", after: "válida" },
      code: "assistance_rewrite_literal_invalid"
    },
    {
      name: "trecho ausente",
      rewrite: { id: paragraphId, before: "trecho inexistente", after: "troca" },
      code: "assistance_rewrite_literal_invalid"
    },
    {
      name: "sem alteração literal",
      rewrite: { id: paragraphId, before: "só é verdadeira", after: "só é verdadeira" },
      code: "assistance_rewrite_invalid"
    },
    {
      name: "alvo fora da seleção",
      writeTargetIds: ["card-fixture-minimal-regra-feedback-text"],
      rewrite: { id: paragraphId, before: "só é verdadeira", after: "é verdadeira" },
      code: "assistance_write_target_invalid"
    },
    {
      name: "duplicação do mesmo componente",
      rewrites: [
        { id: paragraphId, before: "só é verdadeira", after: "é verdadeira" },
        { id: paragraphId, before: "quando as duas", after: "se ambas as" }
      ],
      code: "assistance_rewrite_duplicate"
    },
    {
      name: "prosa torna o parágrafo inválido",
      rewrite: { id: paragraphId, before: "só é verdadeira", after: "é `verdadeira" },
      code: "assistance_candidate_invalid"
    }
  ];
  for (const entry of cases) {
    const project = structuredClone(base);
    const snapshot = structuredClone(project);
    const requests = [];
    await assert.rejects(() => requestCourseAssistanceDiscussion({
      project,
      selection,
      message: "Revise a prosa.",
      writeTargetIds: entry.writeTargetIds || ["study_unit"],
      providerConfig,
      runtimeConfig,
      fetchImpl: sequenceFetch([{
        message: "Corrigido.",
        proposal: null,
        rewrites: entry.rewrites || [entry.rewrite]
      }], requests)
    }), (error) => error.code === entry.code, entry.name);
    assert.equal(requests.length, 1, entry.name);
    assert.deepEqual(project, snapshot, entry.name);
  }

  const nonParagraph = structuredClone(base);
  nonParagraph.courses[0].modules[0].lessons[0].microsequences[0]
    .studyUnits[0].feedback[0].package = "aralearn.resource.table";
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: nonParagraph,
    selection,
    message: "Revise a prosa.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Corrigido.",
      proposal: null,
      rewrites: [{
        id: "card-fixture-minimal-regra-feedback-text",
        before: "Se uma delas for falsa",
        after: "Se uma for falsa"
      }]
    }])
  }), (error) => error.code === "assistance_rewrite_target_invalid");

  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: base,
    selection,
    message: "Revise a prosa.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Corrigido.",
      proposal: { summary: "x", changes: ["y"], scope: "study_unit", componentNeeds: [] },
      rewrites: [{ id: paragraphId, before: "só é verdadeira", after: "é verdadeira" }]
    }])
  }), (error) => error.code === "provider_structured_output_invalid");

  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: base,
    selection,
    scope: "didactic_microsequence",
    message: "Revise a prosa.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Corrigido.",
      proposal: null,
      rewrites: [{ id: paragraphId, before: "só é verdadeira", after: "é verdadeira" }]
    }])
  }), (error) => error.code === "provider_scope_violation");
});

function appendedStudyUnit(id, { position = 99, text = "Uma nova explicação sobre conjunção." } = {}) {
  return {
    id,
    position,
    title: "Aplicação acrescentada",
    role: "theory",
    content: [{
      id: `${id}-content`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text }
    }],
    response: null,
    feedback: [{
      id: `${id}-feedback`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "Retorno da nova unidade." }
    }],
    topics: []
  };
}

test("appendOnly permanece restrito à microssequência e exige todos os IDs autorizados desde a discussão", async () => {
  const microsequence = fixture.courses[0].modules[0].lessons[0].microsequences[0];
  const allIds = microsequence.studyUnits.map(({ id }) => id);
  const requests = [];
  const discussed = await requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    scope: "didactic_microsequence",
    appendOnly: true,
    writeTargetIds: allIds,
    message: "Acrescente ao final uma unidade de aplicação da regra.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{
      message: "Proponho acrescentar uma unidade de aplicação ao final.",
      proposal: {
        summary: "Acrescentar uma aplicação ao final da microssequência.",
        changes: ["Incluir uma unidade que reaplique a conjunção."],
        scope: "didactic_microsequence",
        componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
      }
    }], requests)
  });
  assert.equal(requests.length, 1);
  const sent = parsedRequest(requests[0]);
  assert.equal(sent.prompt.appendOnly, true);
  assert.equal(sent.prompt.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(sent.prompt.scope, "didactic_microsequence");
  assert.match(sent.system, /Modo appendOnly/iu);
  assert.equal(discussed.proposal.scope, "didactic_microsequence");
  assert.equal(discussed.prepared, undefined);

  const blockedRequests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    scope: "didactic_microsequence",
    appendOnly: true,
    writeTargetIds: [allIds[0]],
    message: "Acrescente uma unidade.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], blockedRequests)
  }), (error) => error.code === "assistance_write_target_invalid");
  assert.equal(blockedRequests.length, 0);

  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    scope: "study_unit",
    appendOnly: true,
    message: "Acrescente uma unidade.",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([])
  }), (error) => error.code === "assistance_append_only_unsupported");
});

test("appendOnly recebe só novas unidades, monta o candidato completo localmente e preserva metadados existentes", async () => {
  const project = structuredClone(fixture);
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.scopeItemIds = ["33500000-0000-4000-8000-000000000001"];
  microsequence.explanationPlan = {
    purpose: "Manter a regra explícita.",
    prerequisites: [],
    relations: ["conjunção"],
    sourceIds: ["fonte-interna"]
  };
  const existingIds = microsequence.studyUnits.map(({ id }) => id);
  const before = structuredClone(project);
  const requests = [];
  const newUnit = appendedStudyUnit("card-fixture-minimal-nova");
  const result = await prepareCourseAssistanceProposal({
    project,
    selection,
    scope: "didactic_microsequence",
    appendOnly: true,
    writeTargetIds: existingIds,
    confirmedProposal: {
      summary: "Acrescentar uma aplicação ao final.",
      changes: ["Incluir uma unidade de aplicação da conjunção."],
      scope: "didactic_microsequence",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Aplicação acrescentada.", newStudyUnits: [newUnit] }], requests)
  });
  assert.equal(requests.length, 1);
  const sent = parsedRequest(requests[0]);
  assert.equal(requests[0].body.max_tokens, 12_096);
  assert.equal(sent.prompt.appendOnly, true);
  assert.equal(sent.prompt.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(sent.prompt.scope, "didactic_microsequence");
  assert.deepEqual(sent.schema.required, ["message", "newStudyUnits"]);
  assert.equal(Object.hasOwn(sent.schema.properties, "candidate"), false);
  assert.match(sent.system, /newStudyUnits/iu);
  assert.match(sent.system, /preserva e concatena localmente/iu);
  assert.equal(Object.hasOwn(sent.prompt, "appendOnly") && sent.prompt.appendOnly, true);
  assert.doesNotMatch(JSON.stringify(sent.prompt), /fonte-interna/u);

  assert.deepEqual(Object.keys(result), ["contract", "scope", "message", "candidate", "proposedProject"]);
  assert.equal(result.scope, "didactic_microsequence");
  assert.equal(result.candidate.studyUnits.length, existingIds.length + 1);
  assert.deepEqual(result.candidate.studyUnits.slice(0, existingIds.length), microsequence.studyUnits);
  assert.equal(result.candidate.studyUnits.at(-1).id, "card-fixture-minimal-nova");
  assert.equal(result.candidate.studyUnits.at(-1).position, 3);
  assert.deepEqual(result.candidate.scopeItemIds, microsequence.scopeItemIds);
  assert.deepEqual(result.candidate.explanationPlan, microsequence.explanationPlan);
  const updated = result.proposedProject.courses[0].modules[0].lessons[0].microsequences[0];
  assert.deepEqual(updated.scopeItemIds, microsequence.scopeItemIds);
  assert.deepEqual(updated.explanationPlan, microsequence.explanationPlan);
  assert.equal(updated.studyUnits.length, existingIds.length + 1);
  assert.equal(validateProjectDocument(result.proposedProject).ok, true);
  assert.deepEqual(project, before);
});

test("appendOnly repara saída inválida dentro do limite de tentativas e falha sem prévia após três erros", async () => {
  const existingIds = fixture.courses[0].modules[0].lessons[0].microsequences[0]
    .studyUnits.map(({ id }) => id);
  const confirmedProposal = {
    summary: "Acrescentar uma unidade.",
    changes: ["Incluir uma unidade ao final."],
    scope: "didactic_microsequence",
    componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
  };
  const duplicate = appendedStudyUnit(existingIds[0]);
  const valid = appendedStudyUnit("card-fixture-minimal-add-2");
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    scope: "didactic_microsequence",
    appendOnly: true,
    writeTargetIds: existingIds,
    confirmedProposal,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([
      { message: "Unidade duplicada.", newStudyUnits: [duplicate] },
      { message: "Unidade corrigida.", newStudyUnits: [valid] }
    ], requests)
  });
  assert.equal(requests.length, 2);
  const repairPrompt = parsedRequest(requests[1]).prompt;
  assert.deepEqual(repairPrompt.repair.rejectedNewUnits.map(({ id }) => id), [existingIds[0]]);
  assert.ok(repairPrompt.repair.errors.length > 0);
  assert.equal(result.candidate.studyUnits.at(-1).id, "card-fixture-minimal-add-2");

  const before = structuredClone(fixture);
  const failedRequests = [];
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    scope: "didactic_microsequence",
    appendOnly: true,
    writeTargetIds: existingIds,
    confirmedProposal,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch(Array(3).fill({
      message: "Formato errado.",
      candidate: structuredClone(fixture.courses[0].modules[0].lessons[0].microsequences[0])
    }), failedRequests)
  }), (error) => error.code === "provider_structured_output_invalid");
  assert.equal(failedRequests.length, 3);
  assert.deepEqual(fixture, before);
});

test("previousCandidate é referência limitada e sanitizada, sem autoridade sobre o alvo atual", async () => {
  const previousCandidate = {
    id: "card-fixture-minimal-regra",
    title: "Versão anterior",
    content: [{
      id: "card-fixture-minimal-regra-content",
      data: {
        text: "Texto anterior com data:image/png;base64,SEGREDO".replace("SEGREDO", "AAAA"),
        sourceIds: ["fonte-antiga-secreta"],
        privateData: "dado-privado"
      }
    }]
  };
  const discussionRequests = [];
  const discussed = await requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    message: "Explique sem alterar a regra.",
    previousCandidate,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "A regra atual permanece conjuntiva.", proposal: null }], discussionRequests)
  });
  assert.equal(discussed.proposal, null);
  const discussionPrompt = parsedRequest(discussionRequests[0]).prompt;
  assert.equal(discussionPrompt.previousCandidate.title, "Versão anterior");
  assert.doesNotMatch(JSON.stringify(discussionPrompt.previousCandidate),
    /fonte-antiga-secreta|dado-privado|base64|sourceIds|privateData/iu);
  assert.match(discussionPrompt.previousCandidate.content[0].data.text, /mídia bruta omitida/iu);
  assert.equal(discussionPrompt.contract, "aralearn.course-contextual-assistance.v1");
  assert.equal(discussionPrompt.scope, "study_unit");

  const generationRequests = [];
  const changed = validChangedStudyUnit();
  const result = await prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    message: "Prepare a revisão.",
    previousCandidate,
    confirmedProposal: {
      summary: "Revisar a regra.",
      changes: ["Reescrever a explicação."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Regra revista.", candidate: changed }], generationRequests)
  });
  const generationPrompt = parsedRequest(generationRequests[0]).prompt;
  assert.equal(generationPrompt.previousCandidate.title, "Versão anterior");
  assert.doesNotMatch(JSON.stringify(generationPrompt.previousCandidate), /fonte-antiga-secreta|dado-privado/iu);
  assert.equal(result.candidate.content[0].data.text, changed.content[0].data.text);
  const preparedText = result.candidate.content[0].data.text;
  assert.notEqual(preparedText, currentStudyUnit().content[0].data.text);
  assert.match(parsedRequest(generationRequests[0]).system, /referência histórica sem autoridade/iu);

  const huge = { content: [{ data: { text: "x".repeat(100_000) } }] };
  const none = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    message: "Discuta.",
    previousCandidate: huge,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], none)
  }), (error) => error.code === "assistance_previous_candidate_too_large");
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    previousCandidate: huge,
    confirmedProposal: {
      summary: "Revisar.", changes: ["Revisar."], scope: "study_unit", componentNeeds: []
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], none)
  }), (error) => error.code === "assistance_previous_candidate_too_large");
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project: fixture,
    selection,
    message: "Discuta.",
    previousCandidate: "texto solto",
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([], none)
  }), TypeError);
  assert.equal(none.length, 0);
});

test("orçamento total de entrada recusa pedido grande antes de alcançar o provedor", async () => {
  const project = structuredClone(fixture);
  const unit = project.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0];
  unit.content = Array.from({ length: 7 }, (_, index) => ({
    id: `card-fixture-minimal-regra-content-${index}`,
    package: "aralearn.resource.paragraph",
    version: "1.0.0",
    data: { text: "a".repeat(11_500) }
  }));
  const bigMessage = "€".repeat(4_000);
  assert.equal(new TextEncoder().encode(bigMessage).byteLength, 12_000);
  const conversation = Array.from({ length: COURSE_ASSISTANCE_LIMITS.maximumConversationTurns }, () => ({
    role: "user",
    message: "€".repeat(1_400)
  }));
  const previousCandidate = { content: [{ data: { text: "p".repeat(95_000) } }] };
  const requests = [];
  await assert.rejects(() => requestCourseAssistanceDiscussion({
    project,
    selection,
    message: bigMessage,
    conversation,
    previousCandidate,
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Nunca chamado.", proposal: null }], requests)
  }), (error) => error.code === "assistance_input_too_large");
  assert.equal(requests.length, 0);
  assert.ok(COURSE_ASSISTANCE_LIMITS.maximumInputBytes > 0);
  assert.ok(COURSE_ASSISTANCE_LIMITS.maximumInputBytes < 256 * 1024);
});

test("necessidades de componentes instalados orientam contratos exatos de tabela, fluxograma e choice", async () => {
  const requests = [];
  const invalid = currentStudyUnit();
  invalid.content = [];
  await assert.rejects(() => prepareCourseAssistanceProposal({
    project: fixture,
    selection,
    confirmedProposal: {
      summary: "Revisar com tabela, fluxograma e escolha.",
      changes: ["Representar a relação em tabela e fluxograma e avaliar com escolha."],
      scope: "study_unit",
      componentNeeds: [
        { query: "tabela", slot: "content" },
        { query: "fluxograma", slot: "content" },
        { query: "resposta de escolha", slot: "response" }
      ]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ content: ["aralearn.resource.table@1.0.0", "aralearn.resource.flow@1.0.0"], response: ["aralearn.response.choice@1.0.0"], feedback: [] }, ...Array(3).fill({ message: "Inválida.", candidate: invalid })], requests)
  }), (error) => error.code === "assistance_candidate_invalid");
  assert.equal(requests.length, 4);
  assert.ok(parsedRequest(requests[0]).prompt.indice.length > 3);
  const sent = parsedRequest(requests[1]);
  const packages = sent.prompt.exactComponentContracts.map(({ package: packageId }) => packageId);
  for (const packageId of [
    "aralearn.resource.table",
    "aralearn.resource.flow",
    "aralearn.response.choice",
    "aralearn.resource.paragraph"
  ]) {
    assert.ok(packages.includes(packageId), `Contrato ausente: ${packageId}`);
  }
  const contentAlternatives = sent.schema.properties.candidate.properties.content.items.oneOf;
  assert.ok(contentAlternatives.some(({ properties }) => properties.package?.const === "aralearn.resource.table"));
  assert.ok(contentAlternatives.some(({ properties }) => properties.package?.const === "aralearn.resource.flow"));
  const responseDefinition = sent.schema.properties.candidate.properties.response.anyOf[1];
  const responseAlternatives = responseDefinition.oneOf || [responseDefinition];
  assert.ok(responseAlternatives.some(({ properties }) =>
    properties.package?.const === "aralearn.response.choice"));
});

test("microssequência preserva explicação, plano, cobertura e slots fora da edição", async () => {
  const project = validateProjectDocument(structuredClone(fixture)).value;
  const microsequence = project.courses[0].modules[0].lessons[0].microsequences[0];
  microsequence.scopeItemIds = ["33500000-0000-4000-8000-000000000001"];
  microsequence.explanationPlan = {
    purpose: "Preservar o apoio compartilhado.",
    prerequisites: ["conjunção"],
    relations: ["condição"],
    sourceIds: ["fonte-nao-exposta"]
  };
  microsequence.explanation = {
    title: "Explicação preservada",
    content: [{
      id: "explicacao-preservada",
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "Este apoio não pertence ao alvo de escrita." }
    }]
  };
  const candidate = structuredClone(microsequence);
  candidate.branchOf = null;
  delete candidate.role;
  delete candidate.scopeItemIds;
  delete candidate.explanation;
  delete candidate.explanationPlan;
  candidate.studyUnits[0].content[0].data.text =
    "Uma explicação revista sem apagar o apoio da microssequência.";
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    project,
    selection,
    scope: "didactic_microsequence",
    confirmedProposal: {
      summary: "Revisar uma unidade sem alterar metadados.",
      changes: ["Reescrever a explicação da primeira unidade."],
      scope: "didactic_microsequence",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch([{ message: "Unidade revista.", candidate }], requests)
  });
  const prompt = parsedRequest(requests[0]).prompt;
  assert.doesNotMatch(JSON.stringify(prompt), /fonte-nao-exposta/u);
  assert.match(JSON.stringify(prompt.readOnlyContext.target.explanation), /Este apoio não pertence ao alvo/u);
  assert.deepEqual(result.candidate.explanation, microsequence.explanation);
  assert.deepEqual(result.candidate.explanationPlan, microsequence.explanationPlan);
  assert.deepEqual(result.candidate.scopeItemIds, microsequence.scopeItemIds);
  assert.equal(result.candidate.role, "explain");
  const updated = result.proposedProject.courses[0].modules[0].lessons[0].microsequences[0];
  assert.deepEqual(updated.explanation, microsequence.explanation);
  assert.deepEqual(updated.explanationPlan, microsequence.explanationPlan);
  assert.deepEqual(updated.scopeItemIds, microsequence.scopeItemIds);
});

test("seleção de componente preserva slots e impede mover elementos autorizados para outro papel", async () => {
  const secondUnitSelection = { ...selection, studyUnitId: "card-fixture-minimal-complete" };
  const unit = structuredClone(fixture.courses[0].modules[0].lessons[0]
    .microsequences[0].studyUnits[1]);
  const contentId = unit.content[0].id;
  const feedbackId = unit.feedback[0].id;
  [unit.content[0], unit.feedback[0]] = [unit.feedback[0], unit.content[0]];
  await assert.rejects(() => rawPrepare({
    project: fixture,
    selection: secondUnitSelection,
    configuration: courseDesignFixture(secondUnitSelection),
    writeTargetIds: [contentId, feedbackId],
    confirmedProposal: {
      summary: "Trocar os componentes de slot.",
      changes: ["Mover os componentes escolhidos."],
      scope: "study_unit",
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }]
    },
    providerConfig,
    runtimeConfig,
    fetchImpl: sequenceFetch(Array(3).fill({ message: "Slots trocados.", candidate: unit }))
  }), (error) => {
    assert.equal(error.code, "assistance_candidate_invalid");
    assert.ok(error.validationErrors.some((message) => /slot/iu.test(message)));
    return true;
  });
});

test("leitura por partes conserva o fim da microssequência e separa notas do alvo", async () => {
  const project = structuredClone(fixture);
  const micro = project.courses[0].modules[0].lessons[0].microsequences[0];
  micro.studyUnits[1].content = Array.from({ length: 20 }, (_, i) => ({
    id: "texto-longo-" + i, package: "aralearn.resource.paragraph", version: "1.0.0",
    data: { text: "Exemplo 🌿 de decisão. ".repeat(260) + (i === 19 ? "sentinela-final" : "fim") }
  }));
  const sent = [];
  const result = await requestCourseAssistanceDiscussion({
    project, selection, message: "Qual é a conclusão?", providerConfig, runtimeConfig,
    fetchImpl: async (_, init) => {
      assert.ok(Buffer.byteLength(init.body) <= COURSE_ASSISTANCE_LIMITS.maximumInputBytes);
      const request = JSON.parse(JSON.parse(init.body).messages[1].content);
      sent.push(request);
      if (request.fragment) {
        assert.ok(!request.fragment.includes("\ufffd"));
        return response({ notes: request.fragment.includes("sentinela-final") ? "Conclusão." : "Parcial." });
      }
      assert.equal(request.readOnlyContext.reading.notes, "Conclusão.");
      assert.deepEqual(request.readOnlyContext.target, micro.studyUnits[0]);
      return response({ message: "Conclusão.", proposal: null });
    }
  });
  assert.equal(result.message, "Conclusão.");
  assert.ok(sent.length >= 4);
  assert.equal(sent.at(-2).page, sent[0].pages);
  assert.equal(sent[1].notes, "Parcial.");
  const whole = JSON.parse(sent.slice(0, -1).map(page => page.fragment).join(""));
  assert.equal(whole.studyUnits[0].content[0].text, micro.studyUnits[1].content[0].data.text);
});

test("uma sequência longa passa por planejamento, produção por unidade e revisão conjunta sem escrita parcial", async () => {
  const calls = [];
  const original = structuredClone(fixture);
  const input = {
    project: fixture, selection, scope: "didactic_microsequence", appendOnly: true,
    confirmedProposal: { scope: "didactic_microsequence", summary: "Ensinar e aplicar a regra.",
      changes: ["Explicar a regra.", "Mostrar uma aplicação."],
      componentNeeds: [{ query: "aralearn.resource.paragraph@1.0.0", slot: "content" }] },
    providerConfig, runtimeConfig
  };
  const stages = [
    { newStudyUnits: [appendedStudyUnit("passo-1")] },
    { newStudyUnits: [appendedStudyUnit("passo-2")] },
    { errors: [] }
  ];
  const result = await prepareCourseAssistanceProposal({ ...input, fetchImpl: sequenceFetch(stages, calls) });
  assert.equal(calls.length, 3);
  assert.deepEqual(result.candidate.studyUnits.slice(-2).map(unit => unit.id), ["passo-1", "passo-2"]);
  assert.equal(parsedRequest(calls[1]).prompt.written[0].id, "passo-1");
  assert.deepEqual(parsedRequest(calls[1]).prompt.written[0].content, stages[0].newStudyUnits[0].content);
  assert.equal(parsedRequest(calls[2]).prompt.readOnlyContext.studyUnits.length, 2);
  const controller = new AbortController();
  await assert.rejects(() => prepareCourseAssistanceProposal({
    ...input, signal: controller.signal,
    fetchImpl: async (_, init) => {
      const prompt = JSON.parse(JSON.parse(init.body).messages[1].content);
      if (prompt.step === 2) { controller.abort(); throw new Error("interrompido"); }
      return response(stages[prompt.step - 1]);
    }
  }), error => error.code === "provider_cancelled");
  assert.deepEqual(fixture, original);
});

test("a seleção editorial pode completar a proposta inicial e só a revisão aprovada se torna prévia", async () => {
  const project = structuredClone(fixture);
  const micro = project.courses[0].modules[0].lessons[0].microsequences[0];
  micro.explanation = { title: "Explicação", content: [currentStudyUnit().content[0]] };
  const paragraph = micro.explanation.content[0];
  const make = value => ({ message: "Revisão pronta.", candidate: { content: [paragraph, {
    id: "tab", package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["A", "B", "Resultado"], rows: [["V", "V", value]] }
  }] } });
  const calls = [];
  const args = {
    project, selection, scope: "didactic_microsequence", explanationOnly: true,
    confirmedProposal: { summary: "Ensinar a leitura dos pares.", changes: ["Exemplificar."],
      scope: "explanation", componentNeeds: [{ query: "prosa", slot: "content" }] },
    providerConfig, runtimeConfig
  };
  const references = ["aralearn.resource.paragraph@1.0.0", "aralearn.resource.table@1.0.0"];
  const preview = await prepareCourseAssistanceProposal({ ...args, fetchImpl: sequenceFetch([
    { content: references }, make("F"), { errors: ["Com ambas verdadeiras, a conjunção é verdadeira."] },
    make("V"), { errors: [] }
  ], calls) });
  assert.equal(calls.length, 5);
  assert.ok(parsedRequest(calls[0]).prompt.indice.some(row => row[0] === references[1]));
  assert.equal(parsedRequest(calls[1]).prompt.exactComponentContracts.length, 2);
  assert.match(parsedRequest(calls[3]).prompt.repair.errors[0], /conjunção/u);
  assert.equal(preview.candidate.content[1].data.rows[0][2], "V");
  assert.equal(micro.explanation.content.length, 1);
});

function relationshipExample(text = "Um grupo pode não ter itens ou ter vários. Cada item pertence a um só grupo.") {
  const project = structuredClone(fixture);
  const micro = project.courses[0].modules[0].lessons[0].microsequences[0];
  const paragraph = currentStudyUnit().content[0];
  paragraph.data.text = text;
  micro.explanation = { title: "Grupos e itens", content: [paragraph] };
  const diagram = swapped => ({
    id: "figura", package: "aralearn.resource.entity_relationship", version: "1.0.0",
    data: {
      entities: ["Grupo", "Item"].map((name, i) => ({ name, id: "e" + i,
        attributes: [{ id: "a" + i, name: "Código", type: "inteiro", key: "primary", optional: false }] })),
      relationships: [{ id: "rel", from: "e0", to: "e1", label: "contém", identifying: false,
        fromCardinality: swapped ? "zero_or_many" : "one", toCardinality: swapped ? "one" : "zero_or_many" }]
    }
  });
  const compose = swapped => ({ message: "Incluí o desenho.", candidate: { content: [paragraph, diagram(swapped)] } });
  const input = {
    project, selection, scope: "didactic_microsequence", explanationOnly: true, providerConfig, runtimeConfig,
    confirmedProposal: { scope: "explanation", summary: "Apresentar os vínculos.", changes: ["Ensinar as duas leituras."],
      componentNeeds: [{ query: "ensinar a leitura de relações", slot: "content" }] }
  };
  return { input, compose };
}

test("uma relação invertida é confrontada com a regra em leitura cega e refeita sem transmitir a resposta", async () => {
  const { input, compose } = relationshipExample();
  const requests = [];
  const result = await prepareCourseAssistanceProposal({
    ...input,
    fetchImpl: sequenceFetch([{ content: ["aralearn.resource.entity_relationship@1.0.0"] }, compose(true),
      { answers: ["1..1", "0..N"] }, compose(false), { errors: [] }], requests)
  });
  const blind = parsedRequest(requests[2]).prompt;
  assert.deepEqual(blind.questions.map(question => Object.keys(question)), [["question", "options"], ["question", "options"]]);
  assert.doesNotMatch(JSON.stringify(blind), /fromCardinality|toCardinality|rejectedCandidate/u);
  assert.match(blind.questions[0].question, /Item.*Grupo/u);
  assert.equal(parsedRequest(requests[3]).prompt.repair.errors.length, 2);
  assert.equal(result.candidate.content[1].data.relationships[0].fromCardinality, "one");
  assert.equal(requests.length, 5);
});

test("edição focal de capítulo longo usa IDs e preserva todos os componentes não tocados", async () => {
  const { applyContentEdits, splitReading } = await import("../../src/assist/assistancePages.js");
  const original = { content: [currentStudyUnit().content[0], { ...currentStudyUnit().content[0], id: "outro" }] };
  const replacement = { ...currentStudyUnit().content[0], id: "corrigido" };
  const updated = applyContentEdits({ message: "Revisto.", edits: [
    { id: original.content[0].id, action: "after", items: [replacement] }
  ] }, original, true);
  assert.deepEqual(updated.candidate.content, [original.content[0], replacement, original.content[1]]);
  assert.equal(original.content.length, 2);
  assert.throws(() => applyContentEdits({ message: "Revisto.", edits: [
    { id: "inexistente", action: "remove", items: [] }
  ] }, original, true), error => error.code === "provider_structured_output_invalid");
  const text = 'um "teste" 🌿 de\nleitura'.repeat(80);
  const pages = splitReading(text, 64);
  assert.equal(pages.join(""), text);
  assert.ok(pages.every(page => Buffer.byteLength(JSON.stringify(page)) <= 64));
});

test("a prévia da assistência lê o vínculo salvo e não usa a tabela posterior à prática", async () => {
  const { CourseStudyBridge } = await import("../../src/study/CourseStudyBridge.js");
  const { encodeEvidenceDescription } = await import("../../src/domain/courseDesignParameters.js");
  const project = structuredClone(fixture);
  const units = project.courses[0].modules[0].lessons[0].microsequences[0].studyUnits;
  const table = id => ({ id, package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["A", "B"], rows: [["V", "F"]] } });
  units[0].content.push(table("tabela1"));
  units.push({ ...currentStudyUnit(), id: "outra", position: 3, content: [table("tabela3")] });
  const id = "10000000-0000-4000-8000-000000000098";
  const design = courseDesignFixture(selection);
  design.targetPlanItems.evidenceRequirementIds = [id];
  const plan = { evidenceRequirements: [{ id, statement: "Aplicar a regra.",
    description: encodeEvidenceDescription("Ler os valores.", { unidades: ["aralearn.resource.table@1.0.0"] }) }] };
  const bridge = new CourseStudyBridge({ controller: {
    listCourses() {}, loadCourseDocument() {}, clearCourse() {},
    async loadCourseDesign() { return design; },
    async loadAuthoringPlan() { return { courseId: selection.courseId, courseRevision: 1, plan }; },
    async loadAuthoringStudyUnits(_, { cursor }) {
      const items = units.map((studyUnit, i) => ({ studyUnit,
        designApplication: i === 1 ? { practiceApplications: [{ evidenceRequirementId: id }] } : null }));
      return { courseId: selection.courseId, courseRevision: 1, items: cursor ? items.slice(1) : items.slice(0, 1),
        hasMore: !cursor, nextCursor: cursor ? null : { studyUnitId: units[0].id } };
    }
  } });
  const configuration = await bridge.loadAssistanceConfiguration(selection.courseId,
    { scope: { kind: "study_unit", ref: selection.studyUnitId } });
  const calls = [];
  const run = () => prepareCourseAssistanceProposal({
    project, selection, configuration, providerConfig, runtimeConfig,
    confirmedProposal: { scope: "study_unit", summary: "Reescrever o exemplo.", changes: ["Rever a frase."],
      componentNeeds: [{ slot: "content", query: "aralearn.resource.paragraph@1.0.0" }] },
    fetchImpl: sequenceFetch([{ message: "Frase revista.", candidate: validChangedStudyUnit() }], calls)
  });
  await assert.rejects(run, error => error.code === "assistance_candidate_invalid" &&
    JSON.stringify(error.validationErrors).includes("aralearn.resource.table"));
  assert.ok(calls.every(call => !JSON.stringify(call.body).includes(id)), "os vínculos internos ficam na aplicação");
  const { assistanceRepresentationErrors } = await import("../../src/assist/courseContextualAssistance.js");
  const candidate = structuredClone(project.courses[0].modules[0].lessons[0].microsequences[0]);
  const check = () => assistanceRepresentationErrors({
    project, selection, configuration, scope: "didactic_microsequence", candidate
  });
  const moved = candidate.studyUnits[0].content.pop();
  candidate.studyUnits[1].feedback.push(moved);
  assert.equal(check().length, 1, "a referência no comentário não vale antes da tentativa");
  candidate.studyUnits[1].content.push(candidate.studyUnits[1].feedback.pop());
  assert.deepEqual(check(), [], "a assistência também compara o lote inteiro no aceite");
  units[0].content.pop();
  units[2].content = [currentStudyUnit().content[0]];
  assert.equal((await run()).candidate.title, "Regra central revisada", "minuta com lacuna anterior");
});

test("pedido atual integral chega à seleção, composição, conferência cega e revisão do DER", async () => {
  const { input, compose } = relationshipExample("Cada item pertence a um grupo.");
  const rule = "Um grupo pode existir sem itens.";
  const details = "Contexto de exemplo. ".repeat(200).slice(0, 4000 - rule.length - 2).trimEnd();
  const selection = { content: ["aralearn.resource.entity_relationship@1.0.0"] };
  for (const message of [rule + " " + details, details + " " + rule]) {
    const requests = [];
    const invalid = compose(false);
    invalid.candidate.content[1].data.relationships[0].toCardinality = "one_or_many";
    const conversation = [{ role: "user", message: "Antes. ".repeat(400) },
      { role: "user", message }, { role: "assistant", message: "Vou incluir o diagrama." }];
    const result = await prepareCourseAssistanceProposal({ ...input, conversation,
      fetchImpl: sequenceFetch([selection, invalid, { answers: ["1..1", "0..N"] }, compose(false), { errors: [] }], requests) });
    const prompts = requests.map(r => parsedRequest(r).prompt);
    const same = value => assert.ok(value === message, "o pedido atual chegou com " + value?.length + " de " + message.length + " caracteres");
    same(prompts[0].pedido);
    same(prompts[1].conversation.at(-2).message);
    assert.ok(prompts[1].conversation[0].message.length <= 1400);
    same(prompts[2].instruction);
    same(prompts[3].conversation.at(-2).message);
    same(prompts[4].instruction);
    assert.equal(result.candidate.content[1].data.relationships[0].toCardinality, "zero_or_many");
    assert.equal(prompts[3].repair.errors.length, 1);
  }
  await assert.rejects(prepareCourseAssistanceProposal({ ...input,
    conversation: [{ role: "user", message: "a".repeat(4001) }],
    fetchImpl: async () => assert.fail("excesso deve ser detectado localmente")
  }), err => err.code === "assistance_instruction_invalid");
});

test("conferência inconclusiva do DER deixa de afirmar certeza sem impedir caso ilustrativo", async () => {
  const { input, compose } = relationshipExample("Cada item pertence a um grupo.");
  const requests = [];
  const response = await prepareCourseAssistanceProposal({ ...input,
    conversation: [{ role: "user", message: "Apresente uma hipótese ilustrativa para os grupos." }],
    fetchImpl: sequenceFetch([{ content: ["aralearn.resource.entity_relationship@1.0.0"] },
      compose(false), { answers: ["1..1", null] }, { errors: [] }], requests) });
  const blind = parsedRequest(requests[2]).prompt;
  const review = parsedRequest(requests[3]).prompt;
  assert.deepEqual(review.unconfirmed, [blind.questions[1].question]);
  assert.ok(response.candidate.content.length);
});

test("a edição focal não muda a posição e a lição usa a ordem gravada em cada microssequência", async () => {
  const { assistanceRepresentationErrors } = await import("../../src/assist/courseContextualAssistance.js");
  const project = structuredClone(fixture);
  const lesson = project.courses[0].modules[0].lessons[0];
  const first = lesson.microsequences[0];
  const other = structuredClone(first);
  other.id = "outra";
  const table = { package: "aralearn.resource.table", version: "1.0.0", id: "dados",
    data: { columns: ["Código"], rows: [["A"]] } };
  other.studyUnits = [{ ...other.studyUnits[0], id: "vizinha", content: [table] }];
  lesson.microsequences.push(other);
  const [u1, u2] = first.studyUnits;
  const last = { ...u1, id: "ultima", position: 3, content: [table] };
  first.studyUnits.push(last);
  u1.content.push(table);
  const requirement = { id: "requisito", microsequenceId: first.id, operacao: "Comparar os códigos",
    unidades: ["aralearn.resource.table@1.0.0"], explicacao: [] };
  const configuration = { requiredRepresentations: [requirement],
    practiceByUnit: new Map([[u2.id, [{ evidenceRequirementId: requirement.id }]]]) };
  const original = structuredClone(lesson);
  const check = units => assistanceRepresentationErrors({ project, selection, scope: "lesson", configuration,
    candidate: { microsequences: [{ ...first, studyUnits: units }, other] } });
  const bare = { ...u1, content: u1.content.slice(0, -1) };
  assert.equal(check([bare, last, u2]).length, 1);
  assert.equal(check([bare, u2]).length, 1, "o recurso na vizinha não vale");
  assert.equal(check([bare, { ...u2, id: "substituta" }, last]).length, 1);
  assert.deepEqual(check([bare, { ...u2, content: [...u2.content, table] }, last]), []);
  assert.deepEqual(lesson, original);

  const result = await prepareCourseAssistanceProposal({
    project: fixture, selection, providerConfig, runtimeConfig,
    confirmedProposal: { scope: "study_unit", summary: "Corrigir o título.", changes: ["Rever a unidade."],
      componentNeeds: [{ slot: "content", query: "aralearn.resource.paragraph@1.0.0" }] },
    fetchImpl: sequenceFetch([{ message: "Revisei.", candidate: { ...validChangedStudyUnit(), position: 4 } }])
  });
  assert.equal(result.candidate.position, currentStudyUnit().position);
});

test("a conferência independente examina o diagrama alterado na microssequência e na lição", async () => {
  const { input, compose } = relationshipExample("Cada item pertence a um grupo.");
  const message = "Mostre o vínculo. ".padEnd(3968) + "Um grupo pode existir sem itens.";
  const project = validateProjectDocument(input.project).value;
  const micro = structuredClone(project.courses[0].modules[0].lessons[0].microsequences[0]);
  delete micro.role;
  delete micro.scopeItemIds;
  delete micro.explanation;
  micro.branchOf = null;
  const diagram = compose(false).candidate.content[1];
  diagram.data.relationships[0].toCardinality = "one_or_many";
  micro.studyUnits[0].content.push(diagram);
  for (const scope of ["didactic_microsequence", "lesson"]) {
    const requests = [];
    const candidate = scope === "lesson" ? { microsequences: [micro] } : micro;
    const change = { message: "Desenhei a relação.", candidate };
    await assert.rejects(prepareCourseAssistanceProposal({
      project, selection, scope, runtimeConfig, providerConfig,
      confirmedProposal: { ...input.confirmedProposal, scope },
      conversation: [{ role: "user", message }],
      fetchImpl: sequenceFetch([{ content: ["aralearn.resource.entity_relationship@1.0.0"], response: [], feedback: [] },
        change, { answers: ["1..1", "0..N"] }, change], requests)
    }), error => {
      assert.equal(error.code, "assistance_candidate_invalid");
      assert.match(JSON.stringify(error.validationErrors), /0\.\.N/u);
      return true;
    });
    const checks = requests.map(r => parsedRequest(r).prompt).filter(p => p.questions);
    assert.deepEqual(checks.map(p => p.instruction), [message], "uma leitura da regra vale também nos reparos");
  }
});

test("a pista parte só do que está na tela, inclusive ao reabrir depois de uma prévia", async () => {
  const project = structuredClone(fixture);
  const micro = project.courses[0].modules[0].lessons[0].microsequences[0];
  const unit = micro.studyUnits[0];
  unit.role = "practice";
  unit.content[0].data.text = "Na figura, um círculo junto à barra marca o extremo do lado das encomendas.";
  unit.response = { id: "id-oculto", package: "aralearn.response.choice", version: "1.0.0",
    data: { question: "A associação é obrigatória?", selectionMode: "single", selectionCriterion: "correct",
      options: [{ id: "id-certa", text: "Facultativa", feedback: "Solução guardada." },
        { id: "id-outra", text: "Obrigatória", feedback: "Comentário escondido." }], answerIds: ["id-certa"] } };
  unit.feedback[0].data.text = "Retorno escondido.";
  micro.studyUnits[1].feedback[0].data.text = "Resposta vizinha.";
  const sent = [];
  const props = { project, selection, providerConfig, runtimeConfig,
    message: "Uma pista, sem resolver.", conversation: [{ role: "assistant", message: "Diálogo antigo." }],
    previousCandidate: structuredClone(unit),
    fetchImpl: sequenceFetch([{ message: "Observe o extremo.", proposal: null },
      { message: "Confira sua escolha.", proposal: null }], sent) };
  await requestCourseAssistanceDiscussion(props);
  const prompt = JSON.stringify(parsedRequest(sent[0]).prompt);
  assert.match(prompt, /círculo junto à barra/u);
  assert.match(prompt, /associação é obrigatória/u);
  assert.doesNotMatch(prompt, /id-certa|id-oculto|answerIds|escondido|Solução guardada|Resposta vizinha|Diálogo antigo/u);
  await requestCourseAssistanceDiscussion({ ...props, attempt: { feedback: "wrong", selected: ["id-outra"] } });
  const after = parsedRequest(sent[1]).prompt;
  assert.deepEqual(after.attempt.selected, ["Obrigatória"]);
  assert.match(JSON.stringify(after.readOnlyContext.target), /Solução guardada/u);
});


test("uma troca literal ainda precisa preservar o sentido e o gabarito", async () => {
  const project = structuredClone(fixture);
  const unit = project.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[0];
  const source = "Um centro pode ficar sem equipe. Ainda não há obrigatoriedade.";
  unit.content[0].data.text = source;
  const requests = [];
  await assert.rejects(requestCourseAssistanceDiscussion({
    project, selection, message: "Melhore a grafia sem mudar a regra.", providerConfig, runtimeConfig,
    fetchImpl: sequenceFetch([{ proposal: null, message: "Revisei.", rewrites: [
      { id: unit.content[0].id, before: "pode", after: "deve" }
    ] }, { errors: ["deve impõe a ausência de equipe"] }], requests)
  }), { code: "assistance_candidate_invalid" });
  assert.equal(requests.length, 2);
  const view = parsedRequest(requests[1]).prompt;
  assert.equal(view.review, true);
  assert.match(JSON.stringify(view.readOnlyContext.target), /pode ficar/u);
  assert.match(JSON.stringify(view.readOnlyContext.studyUnits), /deve ficar/u);
  assert.equal(unit.content[0].data.text, source);
});


test("ilustrar uma teoria não obriga o autor a transformá-la em exercício", async () => {
  const requests = [];
  await assert.rejects(prepareCourseAssistanceProposal({
    project: fixture, selection, providerConfig, runtimeConfig,
    confirmedProposal: { summary: "Comparar os resultados.", changes: ["Inclua uma tabela."],
      scope: "study_unit", componentNeeds: [{ query: "tabela com os resultados", slot: "content" }] },
    fetchImpl: sequenceFetch([{ content: ["aralearn.resource.table@1.0.0"], feedback: [] },
      { message: "Falta o recurso.", candidate: currentStudyUnit() }], requests)
  }), { code: "assistance_candidate_invalid" });
  const first = parsedRequest(requests[0]);
  assert.equal(first.prompt.funcaoAtual, "theory");
  assert.equal(first.schema.properties.response, undefined);
  assert.ok(!first.prompt.indice.some(([ref]) => ref.startsWith("aralearn.response.")));
  assert.ok(parsedRequest(requests[1]).prompt.exactComponentContracts.some(t => t.package === "aralearn.resource.table"));
});
