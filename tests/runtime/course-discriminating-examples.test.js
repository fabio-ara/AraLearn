import test from "node:test";
import assert from "node:assert/strict";

import {
  COURSE_AUTHORING_DELIVERY_CORE,
  COURSE_AUTHORING_GUIDES,
  EDITORIAL_REVIEW_GUIDANCE,
  PRACTICE_REVIEW_GUIDANCE,
  courseAuthoringGuidanceForCall,
  readCourseAuthoringKnowledgeResource
} from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";

const SAVED_CONTENT_TASKS = Object.freeze([
  "preparar_materializacao",
  "materializar_parte",
  "salvar_explicacoes",
  "preparar_revisao",
  "registrar_inspecao",
  "consultar_observacoes",
  "aplicar_correcoes"
]);

const SAVED_CONTENT_GUIDES = Object.freeze([
  "materialization",
  "inspection",
  "review_repair",
  "linguistic_didactic_review"
]);

const guidanceEntries = SAVED_CONTENT_TASKS.map((task) => ({
  task,
  instructions: courseAuthoringGuidanceForCall(task).instructions
}));

test("a revisão da prática acompanha as operações que envolvem unidades", () => {
  for (const { task, instructions } of guidanceEntries) {
    assert.ok(instructions.includes(EDITORIAL_REVIEW_GUIDANCE), task);
    assert.equal(instructions.includes(PRACTICE_REVIEW_GUIDANCE), task !== "salvar_explicacoes", task);
  }
  assert.ok(!COURSE_AUTHORING_DELIVERY_CORE.includes(PRACTICE_REVIEW_GUIDANCE));
  assert.ok(!courseAuthoringGuidanceForCall("consultar_planejamento").instructions.includes(PRACTICE_REVIEW_GUIDANCE));
});

test("a revisão da prática conserva os riscos de acerto por atalho e de rejeição de respostas equivalentes", () => {
  for (const risk of [/c[oó]pi|transcrev/iu, /invert|invers|troc/iu, /formato|grafia/iu, /equival|alternativ[ao]s? válid/iu,
    /zeros?|dígitos? significativ/iu, /retorno|feedback/iu]) {
    assert.match(PRACTICE_REVIEW_GUIDANCE, risk);
  }
});

test("recursos publicados preservam a orientação e o orçamento do núcleo de entrega", () => {
  const encoder = new TextEncoder();
  assert.ok(
    encoder.encode(JSON.stringify(COURSE_AUTHORING_DELIVERY_CORE)).byteLength <= 1000,
    "o núcleo canônico permanece dentro dos 1000 bytes"
  );

  for (const key of SAVED_CONTENT_GUIDES) {
    const resource = readCourseAuthoringKnowledgeResource(
      `aralearn://authoring/${key.replaceAll("_", "-")}`
    );
    assert.ok(resource, key);
    const guide = COURSE_AUTHORING_GUIDES[key];
    assert.ok(
      guide.instructions.some((line) => line.includes("auditoria:true") && line.includes("antes de ver a resposta")),
      `${key} recebe a orientação pós-gravação`
    );
    for (const instruction of guide.instructions) {
      assert.ok(
        resource.text.includes(instruction),
        `${key} mantém a instrução no recurso publicado`
      );
    }
  }
});

test("salvar uma Explicação mantém a orientação de escrita e de fontes sem trazer o contrato dos exercícios", () => {
  const chapter = courseAuthoringGuidanceForCall("salvar_explicacoes");
  const unit = courseAuthoringGuidanceForCall("materializar_parte");
  const body = chapter.instructions.join(" ");
  assert.ok(COURSE_AUTHORING_DELIVERY_CORE.every(line => chapter.instructions.includes(line)));
  assert.match(body, /capítulo autônomo/u);
  assert.match(body, /fontes substitui.*âncoras.*ocorrências/u);
  assert.doesNotMatch(body, /gap\.text|preparationReference|ideiasUtilizadas/u);
  assert.ok(unit.instructions.includes(PRACTICE_REVIEW_GUIDANCE));
  assert.ok(unit.instructions.includes(EDITORIAL_REVIEW_GUIDANCE));
});

test("a consulta do guia não altera as instruções de outra chamada", () => {
  const task = "salvar_explicacoes";
  const a = courseAuthoringGuidanceForCall(task);
  const expected = structuredClone(a);
  a.instructions.length = 0;
  assert.deepEqual(courseAuthoringGuidanceForCall(task), expected);
  assert.equal(courseAuthoringGuidanceForCall("tarefa_inexistente"), null);
});
