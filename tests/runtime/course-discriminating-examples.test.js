import test from "node:test";
import assert from "node:assert/strict";

import {
  COURSE_AUTHORING_DELIVERY_CORE,
  COURSE_AUTHORING_GUIDES,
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

test("autoria e revisão pedem um exemplo que revele a inversão antes da avaliação", () => {
  for (const { task, instructions } of guidanceEntries) {
    const text = instructions.join(" ");
    assert.match(text, /ao escrever e ao reler a versão salva.*inverter as relações daria o mesmo resultado/iu, task);
    assert.match(text, /inversão mude a resposta antes de avaliar o domínio/iu, task);
  }
});

test("a primeira convenção, o referente e o uso do resultado intermediário ficam explícitos", () => {
  for (const { task, instructions } of guidanceEntries) {
    const text = instructions.join(" ");
    assert.match(text, /primeiro passo que exige uma convenção nova e ensine-a/iu, task);
    assert.match(text, /explicite o referente.*resultado intermediário usado no passo seguinte/iu, task);
    assert.match(text, /juntos os dados da decisão.*reduza o escopo antes de encurtar/iu, task);
  }
});

test("a autoria precisa distinguir formato obrigatório de equivalência aceita", () => {
  for (const { task, instructions } of guidanceEntries) {
    const text = instructions.join(" ");
    assert.match(text, /distinga valor e formato.*ensine-o.*exigência antes da resposta/iu, task);
    assert.match(text, /explique o erro no retorno.*cadastre as formas equivalentes sem apagar zeros de códigos/iu, task);
  }
});

test("recursos publicados preservam a orientação e o orçamento do núcleo de entrega", () => {
  const encoder = new TextEncoder();
  assert.equal(COURSE_AUTHORING_DELIVERY_CORE.length, 8, "o núcleo canônico mantém oito linhas");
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
      guide.instructions.some((line) => /ao reler a versão salva/iu.test(line)),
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
