import { getPackagePracticeMarker } from "../resources/sdk/practice.js";
import { RESOURCE_PACKAGE_REGISTRY as registry } from "../resources/packages/index.js";
import { learnerPassages, projectLearnerView } from "../domain/courseLearnerView.js";
import { shuffleExerciseOptions } from "../core/exerciseOptions.js";

function neutral(values) {
  const ordered = values.slice().sort((a, b) => {
    const left = JSON.stringify(a), right = JSON.stringify(b);
    return left < right ? -1 : left > right ? 1 : 0;
  });
  return shuffleExerciseOptions(ordered, "aralearn.course-authoring-attempt.v1::ordering");
}

function projectScreen(unit) {
  return projectLearnerView({ targetKind: "study_unit", targetId: "current",
    studyUnits: [{ id: "current", content: unit }] }).screen;
}

// Keep each cell and each passage separate. Adjacency in an object or
// across two rows is not a statement on the screen.
export function questionPassages(unit) {
  const { antes } = projectAttempt(unit);
  if (antes.pendencia) return [];
  const texts = learnerPassages({ atividade: antes.response }, true);
  for (const block of antes.content) {
    if (block.package === "aralearn.resource.table") {
      const { columns, rows, legend, note } = block.data;
      texts.push(...columns, ...rows.flat(), legend, note);
    } else {
      const part = projectScreen({ ...unit, content: [block], response: null });
      texts.push(...learnerPassages(part, true));
    }
  }
  texts.push(...(antes.response?.lacunas ?? []).map(item => item.rotulo));
  return texts.filter(value => typeof value === "string" && value.trim()).flatMap(text => text.split("[…]")).filter(Boolean);
}

// Use the same masking and visible prompts as the reader. A fixed order
// independent of the author's IDs prevents an answer change from moving
// the options in this independent read.
export function projectAttempt(unit) {
  const { title, response } = unit;
  const depois = response ? structuredClone({ response, feedback: unit.feedback ?? [] }) : null;
  const pending = pendencia => ({ antes: { title, pendencia }, depois });
  if (!response && unit.role === "practice") return pending("Falta a resposta da prática.");
  if (response && !registry.get(response.package, response.version)) return pending("Resposta fora do catálogo instalado.");
  const targets = response?.data?.blanks ?? response?.data?.targets ?? [];
  if (!Array.isArray(targets) || targets.some(t => !unit.content?.some(i => i.id === t.targetInstanceId))) {
    return pending("O alvo indica um recurso ausente.");
  }
  const screen = projectScreen(unit);
  if (!screen.conteudo || (response && !screen.atividade)) {
    return pending("Não foi possível confirmar uma ocorrência única dos alvos no conteúdo da atividade.");
  }
  const prepared = registry.prepareStudyUnitForSemantics(unit).content;
  const content = structuredClone(prepared);
  // Structural fields keep their original value behind a non-enumerable
  // marker used by the renderer. A JSON request must apply it explicitly.
  for (const target of targets) {
    const i = prepared.findIndex(block => block.id === target.targetInstanceId);
    const path = target.targetPath?.split(":")[0];
    const fields = path?.match(/[^.[\]]+/gu);
    if (!fields?.length || i < 0) return pending("O recurso não contém o campo indicado.");
    const key = fields.pop();
    let data = content[i].data;
    for (const field of fields) data = data && Object.hasOwn(data, field) ? data[field] : undefined;
    if (!data || !Object.hasOwn(data, key)) return pending("O campo indicado não está visível.");
    const marker = getPackagePracticeMarker(prepared[i].data, path);
    if (marker) data[key] = marker;
    if (typeof data[key] !== "string" || data[key].includes(target.answer)) {
      return pending("Não foi possível ocultar uma ocorrência única da resposta.");
    }
  }
  if (!response) return { antes: { title, content }, depois };
  const visible = { package: response.package, version: response.version, ...screen.atividade };
  if (visible.alternativas) visible.alternativas = neutral(visible.alternativas);
  if (visible.ordemInicial) visible.ordemInicial = neutral(visible.ordemInicial);
  if (visible.lacunas) {
    visible.lacunas = visible.lacunas.map((item, i) => {
      const blank = targets[i];
      const field = blank.targetPath.split(":", 1)[0].trim();
      const block = unit.content.find(part => part.id === blank.targetInstanceId);
      // An occurrence suffix locates the blank, not the value's label.
      // Look up the same field and display values as the open control.
      const options = item.aoAbrir && [blank.answer, ...blank.distractors].map(value =>
        registry.practiceValueLabel(block, field, value));
      return { ...(item.rotulo && { rotulo: item.rotulo }),
        ...(options ? { modo: "choice", opcoes: neutral(options) } : { modo: "text" }) };
    });
  }
  return { antes: { title, content, response: visible }, depois };
}

// Bind feedback to the visible order of this reading. Preserve the full
// response if any mapping is ambiguous, including real duplicate options.
export function reviewAttempt(unit) {
  const attempt = projectAttempt(unit);
  const visible = attempt.antes.response?.alternativas;
  if (unit.response?.package !== "aralearn.response.choice" || !Array.isArray(visible)) return attempt;
  const { options, answerIds, question, ...settings } = unit.response.data;
  if (!Array.isArray(answerIds) || !options?.length || visible.length !== options.length ||
      new Set(visible).size !== visible.length || attempt.antes.response.pergunta !== question) return attempt;
  const ordered = visible.map(text => options.find(o => (!o.kind || o.kind === "text") && o.text === text));
  if (ordered.some(o => !o) || !answerIds.every(id => ordered.some(o => o.id === id))) return attempt;
  return { antes: attempt.antes, depois: {
    ...settings, corretas: ordered.flatMap((o, i) => answerIds.includes(o.id) ? [i + 1] : []),
    comentarios: ordered.map((option, i) => {
      const comment = { ...option, alternativa: i + 1 };
      delete comment.text;
      return comment;
    }),
    feedback: attempt.depois.feedback
  } };
}
