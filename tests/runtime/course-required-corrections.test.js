import test from "node:test";
import assert from "node:assert/strict";
import { applyHumanCourseCorrections } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanCorrections.js";
import { executeHumanCourseTask } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import { encodeEvidenceDescription } from "../../src/domain/courseDesignParameters.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const EXPLANATION_REF = "aralearn.resource.paragraph@1.0.0";
const UNIT_REF = "aralearn.resource.table@1.0.0";
const PRINCIPAL = Object.freeze({
  actorId: COURSE_ID,
  authenticationKind: "oauth",
  scopes: ["authoring:read", "authoring:write"]
});

function paragraph(id, text = "Texto do componente.") {
  return { id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text } };
}

function table(id) {
  return { id, package: "aralearn.resource.table", version: "1.0.0",
    data: { columns: ["Atributo", "Valor"], rows: [["Nome", "Endereço"]] } };
}

function unitContent(title, content, role = "theory") {
  return { title, role, content, response: null, feedback: [], topics: ["DNS"] };
}

function explanation(title, content) {
  return { title, content };
}

function unit(id, position, content) {
  return {
    ordinal: position,
    version: 2,
    studyUnit: { ...structuredClone(content), id, position },
    curriculumPath: { didacticMicrosequence: { id: "micro-a", title: "Microssequência A" } }
  };
}

function adapterFixture({
  currentExplanation = null,
  units = [],
  description = encodeEvidenceDescription(
    "Aplicar a relação em outro caso.",
    { explicacao: [EXPLANATION_REF], unidades: [UNIT_REF] }
  )
} = {}) {
  const commits = [];
  const calls = [];
  return {
    commits,
    calls,
    publicAppUrl: "https://app.example/",
    async listCourses() {
      return { items: [{ courseId: COURSE_ID, title: "Curso de Redes" }], hasMore: false, nextCursor: null };
    },
    async getCourse() {
      return { courseId: COURSE_ID, title: "Curso de Redes", revision: 7 };
    },
    async listCourseStudyUnits(request = {}) {
      calls.push({ name: "listCourseStudyUnits", ...request });
      const scoped = typeof request.scopeId === "string"
        ? units.filter((item) => item.curriculumPath.didacticMicrosequence.id === request.scopeId)
        : units;
      return { items: structuredClone(scoped), hasMore: false, nextCursor: null };
    },
    async getCourseInstructionalPlan() {
      return {
        courseRevision: 7,
        plan: {
          title: "Curso de Redes",
          parts: [{ id: "part-a", position: 0, title: "Parte A",
            microsequences: [{ id: "micro-a", title: "Microssequência A", position: 0 }] }],
          evidenceRequirements: [{ id: "ev-1", statement: "Aplicar a relação em outro caso.", description }]
        }
      };
    },
    async getCourseDesign({ scopeRef }) {
      calls.push({ name: "getCourseDesign", scopeRef });
      return {
        courseId: COURSE_ID,
        courseRevision: 7,
        scopeContext: { current: { kind: "didactic_microsequence", ref: scopeRef } },
        targetPlanItems: { instructionalAnalysisUnitIds: [], evidenceRequirementIds: ["ev-1"] }
      };
    },
    async listCourseEntities() {
      return {
        items: [{
          entityType: "microsequence", entityId: "micro-a", parentType: "lesson", parentId: "lesson-a",
          position: 0, version: 2,
          content: {
            title: "Microssequência A", goal: "Distinguir nome de endereço", role: "explain",
            dependsOn: [], covers: [], checks: [], errors: [],
            ...(currentExplanation ? { explanation: structuredClone(currentExplanation) } : {})
          }
        }],
        hasMore: false,
        nextCursor: null
      };
    },
    async getCourseSources({ mode }) {
      if (mode === "target") return { items: [{ effective: true, sourceLinks: [] }] };
      if (mode === "catalog") return { items: [], nextCursor: null };
      return { items: [] };
    },
    async getCourseAnchoredAnnotations() {
      return { items: [], annotationSetVersion: 1, hasMore: false, nextCursor: null };
    },
    async commitCourseComposition(request) {
      commits.push(structuredClone(request));
      return { revision: request.expectedRevision + 1,
        deepLink: `https://app.example/#/estudo/${COURSE_ID}?revisao=${request.expectedRevision + 1}` };
    }
  };
}

test("salvar_explicacoes bloqueia a remoção de representação exigida na Explicação", async () => {
  const adapter = adapterFixture({
    currentExplanation: explanation("Microssequência A", [paragraph("exp-old", "Texto atual.")])
  });
  await assert.rejects(() => executeHumanCourseTask({
    adapter,
    principal: PRINCIPAL,
    name: "salvar_explicacoes",
    rawArguments: {
      curso: "Curso de Redes",
      explicacoes: [{ microssequencia: "Microssequência A",
        conteudo: { title: "Explicação corrigida", content: [table("exp-table")] } }]
    }
  }), (error) => {
    assert.equal(error.code, "missing_required_representation");
    assert.equal(error.status, 422);
    assert.match(error.message, /aralearn\.resource\.paragraph@1\.0\.0/u);
    assert.match(error.message, /Aplicar a relação em outro caso/u);
    return true;
  });
  assert.equal(adapter.commits.length, 0, "a recusa ocorre antes de qualquer gravação");

  const receipt = await executeHumanCourseTask({
    adapter,
    principal: PRINCIPAL,
    name: "salvar_explicacoes",
    rawArguments: {
      curso: "Curso de Redes",
      explicacoes: [{ microssequencia: "Microssequência A",
        conteudo: { title: "Explicação corrigida", content: [paragraph("exp-new", "Texto revisto.")] } }]
    }
  });
  assert.equal(adapter.commits.length, 1);
  assert.equal(adapter.commits[0].upserts[0].content.explanation.content[0].id, "exp-new");
  assert.ok(receipt.result);
});

test("salvar_explicacoes preserva gravação incremental em lacuna preexistente e primeira explicação", async () => {
  for (const currentExplanation of [
    explanation("Microssequência A", [table("exp-preexisting")]),
    null
  ]) {
    const adapter = adapterFixture({ currentExplanation });
    await applyHumanCourseCorrections({
      adapter,
      principal: PRINCIPAL,
      course: "Curso de Redes",
      explanations: [{ microssequencia: "Microssequência A",
        conteudo: { title: "Explicação em minuta", content: [table("exp-new")] } }]
    });
    assert.equal(adapter.commits.length, 1);
  }
});

test("plano antigo sem representações estruturadas mantém a correção permitida", async () => {
  const adapter = adapterFixture({
    currentExplanation: explanation("Microssequência A", [paragraph("exp-old", "Texto atual.")]),
    description: "Aplicar a relação em outro caso."
  });
  await applyHumanCourseCorrections({
    adapter,
    principal: PRINCIPAL,
    course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência A",
      conteudo: { title: "Explicação corrigida", content: [table("exp-table")] } }]
  });
  assert.equal(adapter.commits.length, 1);
  assert.equal(adapter.calls.some((call) => call.name === "getCourseDesign"), false);
});

test("aplicar_correcoes bloqueia remover das unidades o componente exigido pelo plano", async () => {
  const adapter = adapterFixture({
    units: [
      unit("unit-1", 1, unitContent("Unidade 1", [table("table-1")])),
      unit("unit-2", 2, unitContent("Unidade 2", [paragraph("paragraph-2")]))
    ]
  });
  await assert.rejects(() => executeHumanCourseTask({
    adapter,
    principal: PRINCIPAL,
    name: "aplicar_correcoes",
    rawArguments: {
      curso: "Curso de Redes",
      correcoes: [{ unidade: 1, conteudo: unitContent("Unidade 1", [paragraph("paragraph-1")]) }]
    }
  }), (error) => {
    assert.equal(error.code, "missing_required_representation");
    assert.equal(error.status, 422);
    assert.match(error.message, /aralearn\.resource\.table@1\.0\.0/u);
    assert.match(error.message, /Aplicar a relação em outro caso/u);
    return true;
  });
  assert.equal(adapter.commits.length, 0, "a recusa ocorre antes de qualquer gravação");
});

test("aplicar_correcoes mantém cobertura em outra unidade e não bloqueia lacuna preexistente", async () => {
  const covered = adapterFixture({
    units: [
      unit("unit-1", 1, unitContent("Unidade 1", [table("table-1")])),
      unit("unit-2", 2, unitContent("Unidade 2", [table("table-2")]))
    ]
  });
  await applyHumanCourseCorrections({
    adapter: covered,
    principal: { actorId: "20000000-0000-4000-8000-000000000001", authenticationKind: "application",
      scopes: ["authoring:read", "authoring:write"] },
    course: "Curso de Redes",
    corrections: [{ unidade: 1, conteudo: unitContent("Unidade 1", [paragraph("paragraph-1")]) }]
  });
  assert.equal(covered.commits.length, 1);
  assert.equal(covered.commits[0].applicationOrigin, "provider_assistance");

  const draft = adapterFixture({
    units: [
      unit("unit-1", 1, unitContent("Unidade 1", [paragraph("paragraph-1")])),
      unit("unit-2", 2, unitContent("Unidade 2", [paragraph("paragraph-2")]))
    ]
  });
  await applyHumanCourseCorrections({
    adapter: draft,
    principal: PRINCIPAL,
    course: "Curso de Redes",
    corrections: [{ unidade: 1, conteudo: unitContent("Unidade 1", [paragraph("paragraph-new")]) }]
  });
  assert.equal(draft.commits.length, 1);
});

test("lote de correções pode mover o recurso entre unidades do mesmo percurso", async () => {
  const adapter = adapterFixture({
    units: [
      unit("unit-1", 1, unitContent("Unidade 1", [table("table-1")])),
      unit("unit-2", 2, unitContent("Unidade 2", [paragraph("paragraph-2")]))
    ]
  });
  await applyHumanCourseCorrections({
    adapter,
    principal: PRINCIPAL,
    course: "Curso de Redes",
    corrections: [
      { unidade: 1, conteudo: unitContent("Unidade 1", [paragraph("paragraph-1")]) },
      { unidade: 2, conteudo: unitContent("Unidade 2", [table("table-2")]) }
    ]
  });
  assert.equal(adapter.commits.length, 1);
  assert.equal(adapter.commits[0].upserts.length, 2);
});

test("a correção confronta as oportunidades vinculadas antes e depois do lote inteiro", async () => {
  const { readFileSync } = await import("node:fs");
  const fixture = JSON.parse(readFileSync(new URL("../fixtures/package/project-minimal.json", import.meta.url)));
  const { content, response } = fixture.courses[0].modules[0].lessons[0].microsequences[0].studyUnits[1];
  const activity = { ...unitContent("Prática", content, "practice"), response };
  const practice = unit("unit-2", 2, activity);
  practice.designApplication = { practiceApplications: [{ evidenceRequirementId: "ev-1" }] };
  const initial = unit("unit-1", 1, unitContent("Exemplo", [table("t1")]));
  const later = unit("unit-3", 3, unitContent("Retomada", [table("t3")]));
  const remove = { unidade: 1, conteudo: unitContent("Exemplo", [paragraph("texto1")]) };
  const run = (adapter, corrections) => applyHumanCourseCorrections({
    adapter, principal: PRINCIPAL, course: "Curso de Redes", corrections
  });
  for (const feedbackOnly of [false, true]) {
    const adapter = adapterFixture({ units: [initial, practice, later] });
    const changes = feedbackOnly
      ? [remove, { unidade: 2, conteudo: { ...activity, feedback: [table("apenas-retorno")] } }]
      : [remove];
    await assert.rejects(run(adapter, changes), error => error.code === "missing_required_representation");
    assert.equal(adapter.commits.length, 0);
  }
  const { executeCourseRoute } = await import("../../supabase/functions/_shared/aralearn-authoring/courseRouter.js");
  const adapter = adapterFixture({ units: [initial, practice, later] });
  const commit = (content, { structural = false, position = 1 } = {}) => executeCourseRoute({
    route: { name: "commitCourseComposition", courseId: COURSE_ID },
    adapter, principal: { ...PRINCIPAL, authenticationKind: "application" },
    request: new Request("http://localhost/v1/courses/" + COURSE_ID + "/composition", {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "request-assistance-save-0001" },
      body: JSON.stringify({
        requestId: "request-assistance-save-0001", expectedRevision: 7,
        ...(structural ? {} : { expectedStudyUnitVersion: 2, applicationOrigin: "provider_assistance" }), deletes: [],
        upserts: [{ entityType: "study_unit", entityId: initial.studyUnit.id, parentType: "microsequence",
          parentId: "micro-a", position, content }],
        sourceAttributionApplications: [{ studyUnitId: initial.studyUnit.id, sourceLinks: [] }]
      })
    })
  });
  await assert.rejects(commit(remove.conteudo), error => error.code === "missing_required_representation");
  await assert.rejects(commit(remove.conteudo, { structural: true }), error => error.code === "missing_required_representation");
  const kept = unitContent("Mesmo exemplo", [table("t1")]);
  await assert.rejects(commit(kept, { position: 4 }), error => error.code === "invalid_course_entity_position");
  await assert.rejects(commit(kept, { structural: true, position: 4 }), error => error.code === "missing_required_representation");
  assert.equal(adapter.commits.length, 0, "o aceite relê a aplicação mesmo sem a prévia");
  await commit(unitContent("Revisão do exemplo", [table("t1")]));
  assert.equal(adapter.commits.length, 1);

  const valid = adapterFixture({ units: [initial, practice, later] });
  await run(valid, [remove, { unidade: 2, conteudo: { ...activity, content: [...content, table("t2")] } }]);
  assert.equal(valid.commits.length, 1);
  practice.designApplication = null;
  practice.pendingPracticeRequirementIds = ["ev-1"];
  const pending = adapterFixture({ units: [initial, practice, later] });
  await assert.rejects(run(pending, [remove]), error => error.code === "missing_required_representation");
  await assert.rejects(commit(remove.conteudo), error => error.code === "missing_required_representation");
  const draft = adapterFixture({ units: [unit("unit-1", 1, remove.conteudo), practice, later] });
  await run(draft, [{ unidade: 1, conteudo: unitContent("Outro título", [paragraph("texto1")]) }]);
  assert.equal(draft.commits.length, 1);
});
