import { reconcilePackageTextAnswers } from "../../sdk/reconcileTextAnswers.js";
import { gapResponseInteraction } from "./interaction.js";
import { gapAuthoringEditableTargets, renderGapAuthoringOptions } from "./authoring.js";
import {
  createPackageGapMarker,
  escapePackageAttribute,
  packageReferenceText,
  renderPackageActionIcon,
  renderPackageFeedbackGroup,
  renderPackageInline,
  renderPackageProse
} from "../../sdk/html.js";
import { academicProfile } from "../../sdk/academic.js";
import { setPackagePracticeMarker } from "../../sdk/practice.js";
import { shuffleExerciseOptions } from "../../../core/exerciseOptions.js";
import { responseFeedbackMessages } from "../../sdk/responseFeedback.js";

function normalizeAnswer(value) { return String(value ?? "").normalize("NFC").trim(); }

function blanksByPath(blanks, id) {
  const groups = new Map();
  blanks?.forEach((blank, index) => {
    if (blank.targetInstanceId !== id) return;
    const path = fieldPath(blank.targetPath);
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path).push({ blank, index });
  });
  return groups;
}

export function gapResponsePrompt(data) {
  return data.prompt?.trim() || "Complete as lacunas.";
}

export function gapResponseLabels(data) {
  return data.blanks.map((blank, index) => blank.label?.trim() || `Lacuna ${index + 1}`).join("; ");
}

function fieldPath(value) {
  return String(value || "").split(":", 1)[0].trim();
}

function pathSegments(path) {
  return (String(path || "").match(/[^.[\]]+|\[(\d+)\]/gu) || []).map((segment) => (
    segment.startsWith("[") ? Number(segment.slice(1, -1)) : segment
  ));
}

function readPath(root, path) {
  return pathSegments(path).reduce((value, segment) => value?.[segment], root);
}

function writePath(root, path, value) {
  const parts = pathSegments(path);
  let target = root;
  parts.slice(0, -1).forEach((segment) => { target = target?.[segment]; });
  const last = parts.at(-1);
  if (!target || last === undefined) return;
  target[last] = value;
}

function countOccurrences(value, search) {
  if (!search) return 0;
  let count = 0;
  let offset = 0;
  while ((offset = value.indexOf(search, offset)) >= 0) {
    count += 1;
    offset += search.length;
  }
  return count;
}

function locateBlankAnswers(source, blanks) {
  const claimed = [];
  return blanks.map(({ blank, index }) => {
    let offset = 0;
    let start = -1;
    while ((start = source.indexOf(blank.answer, offset)) >= 0) {
      const end = start + blank.answer.length;
      if (!claimed.some((range) => start < range.end && end > range.start)) {
        const location = { start, end, blank, index };
        claimed.push(location);
        return location;
      }
      offset = start + 1;
    }
    throw new TypeError(`Lacuna ${blank.id} não encontra uma ocorrência livre da resposta no campo de conteúdo indicado.`);
  });
}

function replaceLocatedAnswers(source, locations, replacement) {
  return [...locations]
    .sort((left, right) => right.start - left.start)
    .reduce((value, location) => (
      value.slice(0, location.start) + replacement(location) + value.slice(location.end)
    ), source);
}

// Retorno do estado: texto padrão do package e retorno autoral declarado nas
// lacunas. A fonte é compartilhada com a auditoria pedagógica.
// Lacunas efetivamente erradas nesta tentativa. A avaliação do package preserva os
// equivalentes aceitos; sem a avaliação da tentativa, nenhum retorno é presumido.
function wrongBlankIds(state) {
  const results = Array.isArray(state?.results) ? state.results : null;
  return results ? results.filter((result) => result.correct !== true).map((result) => result.id) : [];
}

// Retorno do estado: rótulo do package e retorno autoral da lacuna efetivamente
// errada. Com retorno, a composição muda para a variante escopada (grupo em largura
// e controles em linha própria); sem retorno, o markup anterior permanece.
function feedbackHtml(blockKey, feedback, data, outcome) {
  if (!feedback) return "";
  const state = feedback === "correct" || feedback === "incomplete" ? feedback : "wrong";
  const key = escapePackageAttribute(blockKey);
  const messages = responseFeedbackMessages("aralearn.response.gap", data, state, outcome);
  const returns = messages.filter(({ origin }) => origin === "author").map(({ text }) => text);
  const group = renderPackageFeedbackGroup((messages.find(({ origin }) => origin === "default") || {}).text || "", returns);
  const variant = returns.length ? " has-authorial-returns" : "";
  if (state === "correct") return '<div class="inline-feedback ok' + variant + '" data-complete-feedback-block-key="' + key + '">' + group + "</div>";
  if (state === "incomplete") return '<div class="inline-feedback warn' + variant + '" role="alert" aria-live="assertive" data-complete-feedback-block-key="' + key + '">' + group + "</div>";
  return '<div class="inline-feedback err has-actions' + variant + '" data-complete-feedback-block-key="' + key + '">' + group +
    '<div class="feedback-icons"><button class="icon-pill" type="button" data-action="complete-view-answer" data-complete-block-key="' + key + '" title="Ver resposta" aria-label="Ver resposta">' + renderPackageActionIcon("answer") + '</button><button class="icon-pill primary" type="button" data-action="complete-try-again" data-complete-block-key="' + key + '" title="Tentar de novo" aria-label="Tentar de novo">' + renderPackageActionIcon("retry") + "</button></div></div>";
}

function practiceValueLabel(blank, value, options) {
  return typeof options?.practiceValueLabel === "function"
    ? options.practiceValueLabel(blank.targetInstanceId, fieldPath(blank.targetPath), value)
    : String(value ?? "");
}

function declaredPracticeTarget(practiceTargets, path) {
  return Array.isArray(practiceTargets)
    ? practiceTargets.find((target) => target.path === path)
    : null;
}

function markerForBlank(blank, index, options) {
  const revealAnswers = options.revealPracticeAnswers === true;
  return createPackageGapMarker({
    blockKey: options.responseBlockKey || options.blockKey,
    index,
    ...(options.manualEditing && options.manualEditTargets?.length ? { manualText: blank.answer } : {}),
    responseMode: blank.responseMode,
    layoutText: [blank.answer, ...(blank.acceptedAnswers || [])]
      .map((candidate) => practiceValueLabel(blank, candidate, options))
      .reduce((widest, candidate) => candidate.length > widest.length ? candidate : widest, ""),
    value: practiceValueLabel(blank, revealAnswers ? blank.answer : options.responseState?.values?.[index] ?? "", options),
    readOnly: revealAnswers
  });
}

function choicePrompt(data, options) {
  if (options.revealPracticeAnswers === true) return "";
  const active = options?.activeTextGapPrompt;
  if (!active || active.blockKey !== options.blockKey) return "";
  const blank = data.blanks[Number(active.blankIndex)];
  if (!blank || blank.responseMode !== "choice") return "";
  const current = options.responseState?.values?.[Number(active.blankIndex)] ?? "";
  const values = shuffleExerciseOptions(
    [blank.answer, ...(blank.distractors || [])],
    `${options.exerciseShuffleSeed || "runtime"}::${options.responseBlockKey || options.blockKey}` +
      `::gap:${blank.id}:${Number(active.blankIndex)}`
  );
  const label = blank.label ? `Alternativas para ${packageReferenceText(blank.label)}` : "Alternativas";
  return `<section class="runtime-flow-prompt" data-text-gap-prompt="true" tabindex="-1" aria-label="${escapePackageAttribute(label)}"><div class="token-options">${values.map((value) => { const visible = practiceValueLabel(blank, value, options); return `<button class="token-option${normalizeAnswer(value) === normalizeAnswer(current) ? " active" : ""}" type="button" dir="auto" data-action="text-gap-set-choice" data-complete-block-key="${escapePackageAttribute(options.blockKey)}" data-complete-blank-index="${escapePackageAttribute(active.blankIndex)}" data-text-gap-value="${escapePackageAttribute(value)}"><span class="token-option-label">${renderPackageInline(visible)}</span></button>`; }).join("")}</div></section>`;
}

function materializesGap(registry, instance, response, index) {
  try {
    const blockKey = "aralearn-practice-materialization";
    const html = registry.renderPreparedContent(instance, response, {
      blockKey, responseBlockKey: blockKey, responseState: { values: [] }
    });
    return html.includes(`data-complete-block-key="${blockKey}"`) &&
      html.includes(`data-complete-blank-index="${index}"`);
  } catch { return false; }
}

export const gapResponsePackage = Object.freeze({
  responseInteraction: gapResponseInteraction,
  reconcileContentEdit(data, change) {
    const next = structuredClone(data);
    reconcilePackageTextAnswers(next.blanks || [], change, ({ entry, oldAnswer, newAnswer }) => {
      entry.answer = newAnswer;
      if (oldAnswer !== newAnswer) delete entry.acceptedAnswers;
      if (entry.responseMode === "choice" && Array.isArray(entry.distractors)) {
        entry.distractors = entry.distractors.map((value) => value === newAnswer ? oldAnswer : value);
      }
    });
    return next;
  },
  manifest: Object.freeze({
    id: "aralearn.response.gap", version: "1.0.0", label: "Lacuna",
    purpose: "Pedir recuperação ou discriminação exatamente no campo semântico declarado pelo conteúdo.", slots: Object.freeze(["response"]),
    taskOperations: Object.freeze(["recall", "complete", "label", "calculate"]), responseCompatibility: Object.freeze([]),
    academic: academicProfile({ domains: ["transversal"], knowledgeObjects: ["lacuna semântica", "resposta curta"], conventions: ["lacuna no lugar exato do conceito", "equivalentes aceitos explícitos"], appropriateWhen: ["recordar ou completar um elemento localizado é a operação desejada"], avoidWhen: ["a resposta exige argumentação extensa"], technologies: ["HTML semântico", "controles nativos"], practiceModes: ["gap", "typing", "selection"], content: false }),
    limitations: Object.freeze(["O package de conteúdo precisa declarar o targetPath como editável por resposta." ]), accessibility: "Cada lacuna tem prompt, rótulo e controle nativo próprios."
  }),
  authoringContract: Object.freeze({ intent: "Declare lacunas com targetInstanceId e targetPath inequívocos, resposta formal e modo.", required: Object.freeze(["blanks"]), optional: Object.freeze(["prompt"]), rules: Object.freeze(["Não codifique lacunas dentro de strings.", "AcceptedAnswers só contém equivalentes formalmente aceitos.", "blanks[].feedback é opcional: explica o erro daquela lacuna e aparece somente quando ela é respondida incorretamente, considerando os equivalentes aceitos."]), example: Object.freeze({ prompt: "Complete o termo.", blanks: [{ id: "protocol", targetInstanceId: "body-1", targetPath: "text:protocol", responseMode: "text", answer: "protocolo" }] }) }),
  schema: Object.freeze({ type: "object", additionalProperties: false, required: ["blanks"], properties: { prompt: { type: "string", maxLength: 2000 }, blanks: { type: "array", minItems: 1, maxItems: 12, items: { type: "object", additionalProperties: false, required: ["id", "targetInstanceId", "targetPath", "responseMode", "answer"], properties: { id: { type: "string", minLength: 1 }, targetInstanceId: { type: "string", minLength: 1 }, targetPath: { type: "string", minLength: 1 }, label: { type: "string" }, responseMode: { type: "string", enum: ["text", "choice"] }, answer: { type: "string", minLength: 1 }, acceptedAnswers: { type: "array", uniqueItems: true, items: { type: "string", minLength: 1 } }, distractors: { type: "array", uniqueItems: true, items: { type: "string", minLength: 1 } }, feedback: { type: "string", minLength: 1 } } } } } }),
  normalize(data) { return { ...(data?.prompt ? { prompt: String(data.prompt).trim() } : {}), blanks: (data?.blanks || []).map((blank) => ({ id: String(blank?.id || "").trim(), targetInstanceId: String(blank?.targetInstanceId || "").trim(), targetPath: String(blank?.targetPath || "").trim(), ...(blank?.label ? { label: String(blank.label).trim() } : {}), responseMode: String(blank?.responseMode || "text").trim(), answer: normalizeAnswer(blank?.answer), ...(blank?.acceptedAnswers ? { acceptedAnswers: blank.acceptedAnswers.map(normalizeAnswer) } : {}), ...(blank?.distractors ? { distractors: blank.distractors.map(normalizeAnswer) } : {}), ...(blank?.feedback ? { feedback: String(blank.feedback).trim() } : {}) })) }; },
  validate(data) { const errors = []; if (new Set(data.blanks.map(({ id }) => id)).size !== data.blanks.length) errors.push("Lacunas precisam de ids únicos."); data.blanks.forEach((blank) => { if (blank.responseMode === "choice" && (!blank.distractors || blank.distractors.length < 1)) errors.push(`Lacuna ${blank.id} por escolha precisa de distrator.`); if (blank.distractors?.includes(blank.answer)) errors.push(`Lacuna ${blank.id} repete a resposta nos distratores.`); }); return errors; },
  validateStudyUnit(studyUnit, registry) {
    const errors = [];
    const contents = new Map((studyUnit.content || []).map((instance) => [instance.id, instance]));
    const requiredByTarget = new Map();
    studyUnit.response?.data?.blanks?.forEach((blank, index) => {
      const instance = contents.get(blank.targetInstanceId);
      if (!instance) {
        errors.push(`Lacuna ${blank.id} aponta para uma instância de conteúdo inexistente.`);
        return;
      }
      const path = fieldPath(blank.targetPath);
      const requiredMode = blank.responseMode === "choice" ? "gap" : "typing";
      const declaredTarget = registry?.practiceTargets(instance)?.find((target) => (
        target.path === path && target.modes.includes(requiredMode)
      ));
      if (!declaredTarget) {
        errors.push(`Lacuna ${blank.id} aponta para um campo não declarado pelo package para ${requiredMode}.`);
        return;
      }
      const source = readPath(instance.data, path);
      if (typeof source !== "string") {
        errors.push(`Lacuna ${blank.id} aponta para um campo textual inexistente.`);
        return;
      }
      if (declaredTarget.preserveReference === true && source !== blank.answer) {
        errors.push(`Lacuna ${blank.id} em referência estrutural precisa usar o valor integral do campo como resposta.`);
        return;
      }
      if (declaredTarget.preserveReference === true &&
          (blank.acceptedAnswers || []).some((candidate) =>
            (registry.normalizePracticeValue?.(instance, path, candidate) ?? candidate) !==
            (registry.normalizePracticeValue?.(instance, path, source) ?? source))) {
        errors.push(`Lacuna ${blank.id} em referência estrutural não admite resposta equivalente que altere a referência.`);
        return;
      }
      if (blank.responseMode === "choice" && declaredTarget.preserveReference === true) {
        const visibleOptions = [blank.answer, ...(blank.distractors || [])]
          .map((value) => registry?.practiceValueLabel?.(instance, path, value) ?? value)
          .map(normalizeAnswer);
        if (new Set(visibleOptions).size !== visibleOptions.length) {
          errors.push(`Lacuna ${blank.id} em referência estrutural precisa de rótulos de opção distintos.`);
          return;
        }
      }
      const key = `${blank.targetInstanceId}\u0000${path}\u0000${blank.answer}`;
      requiredByTarget.set(key, (requiredByTarget.get(key) || 0) + 1);
      if (countOccurrences(source, blank.answer) < requiredByTarget.get(key)) {
        errors.push(`Lacuna ${blank.id} não encontra sua resposta no campo de conteúdo indicado.`);
        return;
      }
      if (!materializesGap(registry, instance, studyUnit.response, index)) {
        errors.push(`Lacuna ${blank.id} não materializa um controle visível no renderer do package.`);
      }
    });
    return errors;
  },
  prepareStudyUnitForSemantics(studyUnit, registry = {}) {
    const visible = structuredClone(studyUnit);
    (visible.content || []).forEach((instance) => {
      blanksByPath(visible.response?.data?.blanks, instance.id).forEach((blanks, path) => {
        const source = String(readPath(instance.data, path) ?? "");
        const locations = locateBlankAnswers(source, blanks);
        const target = declaredPracticeTarget(registry.practiceTargets?.(instance), path);
        if (target?.preserveReference === true) {
          setPackagePracticeMarker(instance.data, path, " […] ");
          return;
        }
        writePath(instance.data, path, replaceLocatedAnswers(source, locations, () => " […] "));
      });
    });
    return visible;
  },
  prepareContentInstance(instance, response, options = {}) {
    const data = structuredClone(instance.data || {});
    blanksByPath(response.blanks, instance.id).forEach((blanks, path) => {
      const source = String(readPath(data, path) ?? "");
      const locations = locateBlankAnswers(source, blanks);
      const target = declaredPracticeTarget(options.practiceTargets, path);
      if (target?.preserveReference === true) {
        const [{ blank, index }] = locations;
        setPackagePracticeMarker(data, path, markerForBlank(blank, index, options));
        return;
      }
      writePath(data, path, replaceLocatedAnswers(
        source,
        locations,
        ({ blank, index }) => markerForBlank(blank, index, options)
      ));
    });
    return data;
  },
  render(data, options = {}) {
    const editing = options.manualEditing || options.authoringPracticeEditing;
    const id = options.gapPromptId ? ` id="${escapePackageAttribute(options.gapPromptId)}"` : "";
    const instruction = !editing && !options.omitRepeatedPrompt && (data.prompt || options.studyUnit)
      ? `<div class="runtime-block runtime-gap-prompt"${id}>${renderPackageProse(gapResponsePrompt(data))}</div>`
      : "";
    const authoringOptions = renderGapAuthoringOptions(editing ? data : { ...data, prompt: undefined }, options);
    const deferredControls = Array.isArray(options.deferredAuthoringParts);
    if (deferredControls && authoringOptions) options.deferredAuthoringParts.push(authoringOptions);
    const inlineAuthoringOptions = deferredControls ? "" : authoringOptions;
    const alternatives = choicePrompt(data, options);
    const feedback = options.revealPracticeAnswers === true
      ? '<div class="inline-feedback ok"><p class="tiny">Respostas esperadas exibidas.</p></div>'
      : feedbackHtml(options.blockKey, options.responseState?.feedback, data, { wrongIds: wrongBlankIds(options.responseState) });
    if (Array.isArray(options.dockExerciseParts)) {
      if (alternatives) options.dockExerciseParts.push(alternatives);
      if (feedback) options.dockExerciseParts.push(feedback);
      return instruction + inlineAuthoringOptions;
    }
    return instruction + inlineAuthoringOptions + alternatives + feedback;
  },
  accessibleText(data) { return `${gapResponsePrompt(data)} ${gapResponseLabels(data)}`; },
  editableTargets(data) { return gapAuthoringEditableTargets(data); },
  evaluate(data, answer, options = {}) {
    const values = answer?.values && typeof answer.values === "object" ? answer.values : {};
    const results = data.blanks.map(blank => {
      const normalized = value => options.normalizePracticeValue?.(blank, value) ?? normalizeAnswer(value);
      const received = normalizeAnswer(values[blank.id]);
      const accepted = [blank.answer, ...(blank.acceptedAnswers || [])].map(normalized);
      return { id: blank.id, correct: accepted.includes(normalized(received)), received, expected: blank.answer };
    });
    return { correct: results.every(({ correct }) => correct), results };
  }
});
