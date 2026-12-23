import assert from "node:assert/strict";
import test from "node:test";
import { tablePackage } from "../../src/resources/packages/table/index.js";
import { EXPLANATION_RECONCILIATION_CONTRACT, normalizeExplanationReconciliation } from "../../src/domain/courseExplanationReconciliation.js";
import { normalizeMicrosequenceExplanation } from "../../src/domain/courseExplanation.js";
import {
  applyExplanationPreview,
  listExplanationEditableFields,
  resolveExplanationDraft
} from "../../src/study/studyExplanation.js";

const paragraph = (id, text) => ({
  id, package: "aralearn.resource.paragraph", version: "1.0.0", data: { text }
});

const table = id => ({
  id, package: tablePackage.manifest.id, version: tablePackage.manifest.version,
  data: structuredClone(tablePackage.authoringContract.example)
});

function reconciled(explanation) {
  const entry = { resourceId: explanation.content[0].id, path: "text", quote: explanation.content[0].data.text,
    prefix: null, suffix: null, role: "support", analysisUnitIds: [], evidenceRequirementIds: [],
    destinationMicrosequenceId: null, reason: "A passagem sustenta a explicação." };
  return normalizeMicrosequenceExplanation({ ...explanation, reconciliation: normalizeExplanationReconciliation({
    contract: EXPLANATION_RECONCILIATION_CONTRACT, contentBasis: "a".repeat(64), entries: [entry]
  }) });
}

test("prévia aceita reordenação, remoção e acréscimo de componentes reais sem mutar a base", () => {
  const current = { title: "Base", content: [paragraph("a", "A primeira."), paragraph("b", "A segunda."), paragraph("c", "A terceira.")] };
  const before = structuredClone(current);
  const candidate = { title: " Base ", content: [paragraph("c", "A terceira."), table("nova-tabela"), paragraph("a", "A primeira.")] };
  const preview = applyExplanationPreview(current, candidate);
  assert.equal(preview.changed, true);
  assert.equal(preview.reconciliationDropped, false);
  assert.equal(preview.explanation.title, "Base");
  assert.deepEqual(preview.explanation.content.map(({ id }) => id), ["c", "nova-tabela", "a"]);
  assert.equal(preview.explanation.content[1].package, tablePackage.manifest.id);
  assert.deepEqual(preview.explanation, normalizeMicrosequenceExplanation(candidate));
  assert.deepEqual(current, before, "a base corrente permanece intacta");

  const replaced = applyExplanationPreview(current, {
    title: "Base", content: [paragraph("a", "A primeira."), table("b"), paragraph("c", "A terceira.")]
  });
  assert.equal(replaced.explanation.content[1].package, tablePackage.manifest.id,
    "a troca substitui o componente real mantendo a identidade");
  assert.equal(replaced.explanation.content[1].id, "b");
  assert.deepEqual(current, before);
});

test("prévia preserva título e reconciliação e recusa tentativas de alterá-los", () => {
  const base = { title: "Base", content: [paragraph("a", "Uma ideia.")] };
  const current = reconciled(base);
  const before = structuredClone(current);

  assert.throws(() => applyExplanationPreview(current, { title: "Outro título", content: current.content }),
    /título/u);
  const forged = structuredClone(current);
  forged.reconciliation.entries[0].reason = "Outro motivo.";
  assert.throws(() => applyExplanationPreview(current, forged), /reconciliação/u);
  assert.throws(() => applyExplanationPreview(current, { ...base, reconciliation: normalizedReconciliation() }),
    /reconciliação/u);

  const unchanged = applyExplanationPreview(current, base);
  assert.deepEqual(unchanged.explanation, current, "omitir a reconciliação na prévia conserva a existente");
  assert.equal(unchanged.changed, false);

  const changed = applyExplanationPreview(current, {
    title: "Base", content: [paragraph("a", "Uma ideia."), paragraph("b", "Outra ideia.")]
  });
  assert.equal(changed.reconciliationDropped, true);
  assert.equal(Object.hasOwn(changed.explanation, "reconciliation"), false,
    "a declaração pertence à base anterior e não acompanha conteúdo alterado");
  assert.deepEqual(current, before, "a base corrente permanece intacta");
});

function normalizedReconciliation() {
  return normalizeExplanationReconciliation({
    contract: EXPLANATION_RECONCILIATION_CONTRACT, contentBasis: "b".repeat(64),
    entries: [{ resourceId: "a", path: "text", quote: "Uma ideia.", prefix: null, suffix: null, role: "support",
      analysisUnitIds: [], evidenceRequirementIds: [], destinationMicrosequenceId: null, reason: "Classificação." }]
  });
}

test("prévia recusa campos de outras unidades e usa a validação completa do conteúdo", () => {
  const current = { title: "Base", content: [paragraph("a", "Texto válido.")] };

  assert.throws(() => applyExplanationPreview(current, { ...current, studyUnits: [] }),
    /própria Explicação/u);
  assert.throws(() => applyExplanationPreview(current, null), /documento de conteúdo/u);
  assert.throws(() => applyExplanationPreview(current, {
    title: "Base", content: [{ id: "x", package: "aralearn.resource.desconhecido", version: "1.0.0", data: {} }]
  }), /não é válida/u);
  assert.throws(() => applyExplanationPreview(current, {
    title: "Base", content: [{ id: "t", package: tablePackage.manifest.id, version: tablePackage.manifest.version,
      data: { columns: ["A", "B"], rows: [["somente uma célula"]] } }]
  }), /não é válida/u);
  assert.throws(() => applyExplanationPreview(current, {
    title: "Base", content: [paragraph("a", "Um."), paragraph("a", "Dois.")]
  }), /não é válida/u);
  assert.throws(() => applyExplanationPreview(current, { title: "Base", content: [] }), /não é válida/u);
  assert.deepEqual(current.content[0].data.text, "Texto válido.");
});

test("rascunho estrutural combina campos textuais e valida o documento inteiro", () => {
  const current = reconciled({ title: "Base", content: [paragraph("a", "Texto original.")] });
  const draft = { title: "Base", content: [table("t"), paragraph("a", "Texto original.")] };
  const fields = listExplanationEditableFields(draft).map((field) => {
    if (field.targetId === "content:a" && field.path === "text") return { ...field, value: "Texto revisado." };
    if (field.targetId === "content:t" && field.path === "rows[0][0]") return { ...field, value: "Cabeçalho revisado" };
    return field;
  });
  const resolved = resolveExplanationDraft({ current, draft, fields, microsequenceId: "ms-1" });
  assert.deepEqual(resolved.content.map(({ id }) => id), ["t", "a"]);
  assert.equal(resolved.content[0].data.rows[0][0], "Cabeçalho revisado");
  assert.equal(resolved.content[1].data.text, "Texto revisado.");
  assert.equal(Object.hasOwn(resolved, "reconciliation"), false);
  assert.ok(current.reconciliation, "a declaração da base original permanece na base corrente");

  const unchanged = resolveExplanationDraft({
    current, draft: { title: current.title, content: current.content },
    fields: listExplanationEditableFields(current)
  });
  assert.deepEqual(unchanged, current, "sem mudança material a declaração existente permanece");

  assert.throws(() => resolveExplanationDraft({ current, draft: {
    title: "Base", content: [{ id: "t", package: tablePackage.manifest.id, version: tablePackage.manifest.version,
      data: { columns: ["A", "B"], rows: [["incompleta"]] } }]
  }, fields: [] }), "o rascunho também exige validação integral");
});
