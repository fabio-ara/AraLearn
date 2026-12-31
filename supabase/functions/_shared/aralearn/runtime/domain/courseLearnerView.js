import { RESOURCE_PACKAGE_REGISTRY as registry } from "../resources/packages/index.js";
import { choiceInstruction } from "../resources/packages/choice-response/index.js";
import { gapResponsePrompt } from "../resources/packages/gap-response/index.js";
import { shuffleExerciseOptions } from "../core/exerciseOptions.js";

// Um arranjo possível, estável entre fragmentos. Não infere a ordem de
// uma tentativa particular nem divulga a ordem de autoria das alternativas.
function responseView(unit) {
  const { response } = unit;
  if (!response) return null;
  const { data, version } = response;
  if (!registry.get(response.package, version)) throw new TypeError();
  const seed = "runtime::runtime-study-unit::response:" + response.id;
  const label = (target, value) => registry.practiceValueLabel(
    unit.content.find(instance => instance.id === target.targetInstanceId), target.targetPath, value);
  switch (response.package) {
    case "aralearn.response.choice": {
      const instruction = choiceInstruction(data);
      return { pergunta: data.question, ...(instruction ? { instrucao: instruction } : {}),
        selecao: data.selectionMode, criterio: data.selectionCriterion,
        alternativas: shuffleExerciseOptions(data.options, seed).map(option => option.kind === "code"
          ? { linguagem: option.language, codigo: option.code } : option.text) };
    }
    case "aralearn.response.gap":
      return { enunciado: gapResponsePrompt(data), lacunas: data.blanks.map((blank, index) => ({
        ...(blank.label ? { rotulo: blank.label } : {}),
        ...(blank.responseMode === "choice" ? { aoAbrir: shuffleExerciseOptions(
          [blank.answer, ...blank.distractors].map(value => label(blank, value)), seed + "::gap:" + blank.id + ":" + index) } : { digitacao: true })
      })) };
    case "aralearn.response.ordering": {
      // Mesma rotação inicial de normalizedOrder, sem os IDs de destino.
      const values = data.targets.map(target => label(target, target.answer));
      return { enunciado: registry.accessibleText(response, "response"), ordemInicial: [...values.slice(1), values[0]] };
    }
    default: throw new TypeError();
  }
}

// O texto acessível compacta espaços. Restaure as quebras do parágrafo
// já mascarado somente se a projeção não tiver mudado nenhum outro sinal.
export function learnerBlockText(instance) {
  const description = registry.accessibleText(instance, "content");
  const prose = instance.package === "aralearn.resource.paragraph" && instance.data.format !== "rich"
    ? instance.data.text?.trim().replace(/(?<=\S)[ \t]+(?=\[…\])|(?<=\[…\])[ \t]+/gu, " ") : null;
  return prose?.includes("\n") && prose.replace(/\s+/gu, " ") === description ? prose : description;
}

export function projectLearnerView(basis) {
  const limitations = [];
  const unit = basis.targetKind === "study_unit"
    ? basis.studyUnits.find(item => item.id === basis.targetId)?.content : basis.microsequence.explanation;
  if (!unit?.content?.length && !unit?.response) return { screen: {}, limitations: ["Esta tela está sem conteúdo projetável."] };
  try {
    // O próprio package substitui os trechos ocultos por marcadores.
    const visible = registry.prepareStudyUnitForSemantics(unit);
    const blocks = [];
    for (const instance of visible.content) {
      const definition = registry.get(instance.package, instance.version);
      if (definition?.manifest.tool) continue;
      const { data } = instance;
      if (instance.package === "aralearn.resource.annotated_text") {
        blocks.push({ texto: data.segments.map(segment => segment.text).join("") });
        continue;
      }
      const description = learnerBlockText(instance);
      if (!description) throw new TypeError();
      blocks.push({ recurso: definition.manifest.label, texto: description,
        ...(data.prompt && !description.includes(data.prompt) ? { enunciado: data.prompt } : {}),
        ...(instance.package === "aralearn.resource.formula" && data.tex ? { formula: data.tex } : {}) });
    }
    const response = responseView(unit);
    // Mesmo cabeçalho visível em CourseStudyScreen, sem expor o plano ou a consulta.
    const heading = basis.targetKind === "study_unit" ? basis.microsequence?.title : null;
    const screen = { ...(typeof heading === "string" && heading ? { cabecalho: heading } : {}), titulo: visible.title,
      conteudo: blocks, ...(response ? { atividade: response } : {}) };
    return { screen, limitations };
  } catch {
    return { screen: {}, limitations: ["A apresentação deste recurso não pôde ser conferida antes da resposta."] };
  }
}

// Contiguous text in reading order. Only adjacent teaching blocks can
// straddle components. Keep headings, controls and each choice separate.
export function learnerPassages(screen, teachingOnly = false) {
  const activity = screen.atividade;
  const blocks = (screen.conteudo ?? []).flatMap(({ texto, enunciado, formula }) =>
    [texto, enunciado, formula].filter(Boolean));
  const passages = [blocks.join(" "), activity?.pergunta, activity?.enunciado];
  if (!teachingOnly) {
    passages.push(screen.cabecalho, screen.titulo, activity?.instrucao,
      ...(activity?.alternativas ?? []).map(item => typeof item === "string" ? item : item.codigo),
      ...activity?.ordemInicial ?? [],
      ...(activity?.lacunas ?? []).flatMap(item => [item.rotulo, ...item.aoAbrir ?? []]));
  }
  return passages.filter(value => typeof value === "string" && value.trim());
}

// The database verifies individual leaves. Recover them in display order
// only after the entire quote has matched the masked presentation.
export function learnerEvidenceSegments(basis, quote) {
  const normalize = value => String(value).normalize("NFC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("pt-BR");
  const unit = basis.targetKind === "study_unit"
    ? basis.studyUnits.find(item => item.id === basis.targetId)?.content : basis.microsequence?.explanation;
  if (!unit) return;
  const { screen, limitations } = projectLearnerView(basis);
  if (limitations.length) return;
  const passages = registry.prepareStudyUnitForSemantics(unit).content.filter(instance =>
    !registry.get(instance.package, instance.version)?.manifest.tool);
  const fields = [];
  let line = "";
  for (const [index, block] of screen.conteudo.entries()) {
    const instance = passages[index];
    const data = instance.data;
    for (const value of [block.texto, block.enunciado, block.formula].filter(Boolean)) {
      if (line) line += " ";
      const text = normalize(value);
      const start = line.length;
      line += text;
      const table = instance.package === "aralearn.resource.table";
      // Inline code delimiters belong to the saved paragraph, not to
      // the visible quote. Split only when all parts reproduce the exact
      // masked presentation, with no hidden characters supplied.
      const inline = instance.package === "aralearn.resource.paragraph" && data.text?.includes("\x60")
        ? data.text.split(/\x60+/u) : null;
      const parts = value !== block.texto ? [value] : table
        ? [data.title, ...data.columns, ...data.rows.flat(), data.legend, data.note].filter(Boolean)
        : instance.package === "aralearn.resource.annotated_text" ? data.segments.map(item => item.text) : inline ?? [value];
      const join = table ? ". " : "";
      if (normalize(parts.join(join)) !== text) continue;
      let offset = 0;
      for (const part of parts) {
        const field = normalize(part);
        if (!field) continue;
        const at = text.indexOf(field, offset);
        if (at < 0) break;
        offset = at + field.length;
        fields.push([start + at, start + offset]);
      }
    }
  }
  const needle = normalize(quote);
  const first = line.indexOf(needle);
  if (first < 0 || line.indexOf(needle, first + 1) >= 0) return;
  const last = first + needle.length;
  const segments = fields.filter(([a, b]) => b > first && a < last)
    .map(([a, b]) => line.slice(Math.max(first, a), Math.min(b, last)).trim()).filter(Boolean);
  return segments.length ? segments : undefined;
}
