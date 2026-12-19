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
