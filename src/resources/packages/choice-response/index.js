import { choiceResponseInteraction } from "./interaction.js";
import {
  escapePackageAttribute,
  renderPackageActionIcon,
  renderPackageCode,
  renderPackageInline,
  renderPackageProse
} from "../../sdk/html.js";
import { shuffleExerciseOptions } from "../../../core/exerciseOptions.js";
import { academicProfile } from "../../sdk/academic.js";
import { responseDefaultFeedback } from "../../sdk/responseFeedback.js";

function optionValue(option) {
  return option.kind === "code" ? `${option.language}:${option.code}` : option.text;
}

export function choiceInstruction(data) {
  const instruction = data.selectionCriterion === "best" ? "Selecione a melhor alternativa."
    : data.selectionMode === "multiple" ? "Selecione todas as alternativas corretas." : "";
  return instruction && !data.question.trimEnd().endsWith(instruction) ? instruction : "";
}

function responseFeedback(blockKey, feedback) {
  if (!feedback) return "";
  // O retorno por alternativa aparece na própria alternativa; aqui fica o rótulo
  // do estado, vindo da fonte compartilhada com a auditoria pedagógica.
  const state = feedback === "correct" || feedback === "incomplete" ? feedback : "wrong";
  const message = responseDefaultFeedback("aralearn.response.choice", state);
  if (state === "correct") return `<div class="inline-feedback ok"><p class="tiny">${message}</p></div>`;
  if (state === "incomplete") return `<div class="inline-feedback warn" role="alert" aria-live="assertive"><p class="tiny">${message}</p></div>`;
  const key = escapePackageAttribute(blockKey);
  return `<div class="inline-feedback err has-actions"><p class="tiny">${message}</p><div class="feedback-icons"><button class="icon-pill" type="button" data-action="choice-view-answer" data-choice-block-key="${key}" title="Ver resposta" aria-label="Ver resposta">${renderPackageActionIcon("answer")}</button><button class="icon-pill primary" type="button" data-action="choice-try-again" data-choice-block-key="${key}" title="Tentar de novo" aria-label="Tentar de novo">${renderPackageActionIcon("retry")}</button></div></div>`;
}

export const choiceResponsePackage = Object.freeze({
  responseInteraction: choiceResponseInteraction,
  validateStudyUnit(studyUnit) {
    const comparable = (value) => String(value ?? "").replace(/\s+/gu, " ").trim().toLocaleLowerCase("pt-BR");
    const question = comparable(studyUnit.response?.data?.question);
    const repeated = (studyUnit.content || []).some((instance) =>
      instance.package === "aralearn.resource.paragraph" && comparable(instance.data?.text) === question);
    return question && repeated ? ["content não pode repetir a mesma pergunta de response.choice."] : [];
  },
  manifest: Object.freeze({
    id: "aralearn.response.choice", version: "1.0.0", label: "Escolha",
    purpose: "Pedir que o estudante discrimine uma ou mais alternativas plausíveis.", slots: Object.freeze(["response"]),
    taskOperations: Object.freeze(["discriminate", "select-best", "identify-set", "diagnose-misconception"]),
    academic: academicProfile({ domains: ["transversal"], knowledgeObjects: ["alternativas", "distratores", "conjunto de respostas"], conventions: ["enunciado único", "distratores plausíveis", "confirmação antes do feedback"], appropriateWhen: ["discriminar opções é a operação desejada"], avoidWhen: ["o estudante deve produzir a resposta sem pistas"], technologies: ["HTML semântico", "ARIA"], practiceModes: ["selection"], content: false }),
    responseCompatibility: Object.freeze([]), limitations: Object.freeze(["Não use quando recordar ou produzir a resposta for a operação desejada."]),
    accessibility: "Alternativas usam fieldset, legend e controles nativos."
  }),
  authoringContract: Object.freeze({
    intent: "Declare a pergunta, o modo de seleção, alternativas semanticamente distintas e o conjunto correto.",
    required: Object.freeze(["question", "selectionMode", "selectionCriterion", "options", "answerIds"]), optional: Object.freeze([]),
    rules: Object.freeze(["A pergunta aparece somente aqui; não a repita em um paragraph de content.", "Distratores representam erros plausíveis.", "Multiple avalia o conjunto exato.", "Best só usa seleção single.", "options[].feedback aparece quando a alternativa é marcada, no acerto e no erro."]),
    example: Object.freeze({ question: "Uma aplicação usa TCP para transferir um arquivo. Quais propriedades o transporte fornece?", selectionMode: "multiple", selectionCriterion: "correct", options: [
      { id: "order", text: "Entrega dos bytes em ordem.", feedback: "Os números de sequência permitem remontar o fluxo na ordem." },
      { id: "recovery", text: "Recuperação de segmentos perdidos.", feedback: "Confirmações e retransmissões permitem recuperar perdas enquanto a conexão funciona." },
      { id: "deadline", text: "Entrega dentro de um prazo máximo garantido.", feedback: "Confiabilidade não significa prazo: atrasos e retransmissões podem variar." },
      { id: "encryption", text: "Criptografia automática do conteúdo.", feedback: "TCP não cifra os dados; essa proteção exige um protocolo como TLS." }
    ], answerIds: ["order", "recovery"] })
  }),
  schema: Object.freeze({
    type: "object", additionalProperties: false, required: ["question", "selectionMode", "selectionCriterion", "options", "answerIds"], properties: {
      question: { type: "string", minLength: 1, maxLength: 3000 }, selectionMode: { type: "string", enum: ["single", "multiple"] }, selectionCriterion: { type: "string", enum: ["correct", "best"] },
      options: { type: "array", minItems: 2, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["text", "code"] }, text: { type: "string" }, language: { type: "string" }, code: { type: "string" }, feedback: { type: "string" }, misconceptionId: { type: "string" } } } },
      answerIds: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", minLength: 1 } }
    }
  }),
  normalize(data) { return { question: String(data?.question || "").trim(), selectionMode: String(data?.selectionMode || "single").trim(), selectionCriterion: String(data?.selectionCriterion || "correct").trim(), options: (data?.options || []).map((option) => ({ id: String(option?.id || "").trim(), ...(option?.kind === "code" ? { kind: "code", language: String(option.language || "text").trim(), code: String(option.code || "") } : { kind: "text", text: String(option?.text || "").trim() }), ...(option?.feedback ? { feedback: String(option.feedback).trim() } : {}), ...(option?.misconceptionId ? { misconceptionId: String(option.misconceptionId).trim() } : {}) })), answerIds: (data?.answerIds || []).map(String) }; },
  validate(data) { const ids = new Set(data.options.map(({ id }) => id)); const errors = []; if (ids.size !== data.options.length) errors.push("Alternativas precisam de ids únicos."); if (data.answerIds.some((id) => !ids.has(id))) errors.push("answerIds precisa referenciar alternativas existentes."); if (data.selectionMode === "single" && data.answerIds.length !== 1) errors.push("Escolha single exige uma resposta."); if (data.selectionMode === "multiple" && data.answerIds.length === data.options.length) errors.push("Escolha multiple não pode tornar todas as opções corretas."); if (data.selectionCriterion === "best" && data.selectionMode !== "single") errors.push("Critério best exige seleção single."); if (data.options.some((option) => option.kind === "code" ? !option.code || !option.language : !option.text)) errors.push("Toda alternativa precisa de texto ou código."); return errors; },
  render(data, options = {}) {
    const blockKey = String(options.blockKey || options.instanceId || "package-choice");
    const manualEditing = options.manualEditing === true;
    const expected = new Set(data.answerIds);
    const revealAnswers = options.revealPracticeAnswers === true;
    const selected = new Set((revealAnswers ? data.answerIds : options.responseState?.selected || []).map(String));
    const feedback = revealAnswers ? null : options.responseState?.feedback || null;
    const items = data.options.map((option, index) => ({ option, index }));
    const displayed = options.manualEditEnabled || revealAnswers
      ? items
      : shuffleExerciseOptions(items, `${options.exerciseShuffleSeed || "runtime"}::${blockKey}`);
    const optionsHtml = displayed.map(({ option }) => {
      const checked = selected.has(option.id);
      const evaluatedCorrect = feedback === "correct";
      const evaluatedWrong = feedback === "wrong";
      const shouldBeChecked = expected.has(option.id);
      const classes = [
        checked ? "active" : "",
        (revealAnswers || evaluatedCorrect) && checked && shouldBeChecked ? "selected-correct" : "",
        evaluatedWrong && checked && !shouldBeChecked ? "selected-incorrect" : ""
      ].filter(Boolean).join(" ");
      const value = option.kind === "code"
        ? `<pre class="multiple-choice-code"><code data-language="${escapePackageAttribute(option.language)}">${renderPackageCode(option.code)}</code></pre>`
        : renderPackageInline(option.text);
      const optionFeedback = option.feedback && (
        manualEditing || revealAnswers || checked && (evaluatedCorrect || evaluatedWrong)
      )
        ? `<div class="multiple-choice-option-feedback" data-choice-return-option="${escapePackageAttribute(String(option.id))}" data-choice-return-block="${escapePackageAttribute(blockKey)}">${renderPackageProse(option.feedback)}</div>`
        : "";
      const tag = revealAnswers ? "div" : "button";
      const interaction = revealAnswers
        ? ""
        : ` type="button"${manualEditing ? "" : ` data-action="choice-toggle" data-choice-block-key="${escapePackageAttribute(blockKey)}"`} role="${data.selectionMode === "single" ? "radio" : "checkbox"}" aria-checked="${checked ? "true" : "false"}"`;
      const expectedLabel = revealAnswers && shouldBeChecked ? '<span class="visually-hidden">Resposta esperada: </span>' : "";
      return `<${tag} class="multiple-choice-option${classes ? ` ${classes}` : ""}"${interaction} data-choice-option-id="${escapePackageAttribute(option.id)}"><span class="multiple-choice-mark">${checked ? '<span class="multiple-choice-dot" aria-hidden="true"></span>' : ""}</span><span class="multiple-choice-label">${expectedLabel}<span>${value}</span>${optionFeedback}</span></${tag}>`;
    }).join("");
    const feedbackHtml = revealAnswers
      ? '<div class="inline-feedback ok"><p class="tiny">Resposta esperada exibida.</p></div>'
      : responseFeedback(blockKey, feedback);
    if (feedbackHtml && Array.isArray(options.dockExerciseParts)) options.dockExerciseParts.push(feedbackHtml);
    const listRole = revealAnswers ? "group" : data.selectionMode === "single" ? "radiogroup" : "group";
    const instructionText = revealAnswers
      ? "Alternativas e resposta esperada."
      : choiceInstruction(data);
    const questionId = escapePackageAttribute(`${blockKey}::question`);
    const instructionId = escapePackageAttribute(`${blockKey}::instruction`);
    const instructionHtml = instructionText ? `<p class="multiple-choice-instruction" id="${instructionId}">${instructionText}</p>` : "";
    return `<section class="runtime-block runtime-choice-block multiple-choice-exercise package-choice-response"><div class="runtime-choice-body"><div id="${questionId}">${renderPackageProse(data.question)}</div>${instructionHtml}</div><div class="multiple-choice-list" role="${listRole}" aria-labelledby="${questionId}"${instructionText ? ` aria-describedby="${instructionId}"` : ""}>${optionsHtml}</div>${Array.isArray(options.dockExerciseParts) ? "" : feedbackHtml}</section>`;
  },
  accessibleText(data) { return `${data.question} ${data.options.map((option, index) => `${index + 1}: ${optionValue(option)}`).join("; ")}`; },
  editableTargets(data) { return [{ path: "question", label: "Editar pergunta" }, ...data.options.flatMap((option, index) => [{ path: `options[${index}].${option.kind === "code" ? "code" : "text"}`, label: `Editar alternativa ${index + 1}` }, ...(option.feedback ? [{ path: `options[${index}].feedback`, label: `Editar feedback ${index + 1}` }] : [])])]; },
  evaluate(data, answer) { const selectedIds = [...new Set(Array.isArray(answer?.selectedIds) ? answer.selectedIds.map(String) : [])].sort(); const expectedIds = [...data.answerIds].sort(); const correct = selectedIds.length === expectedIds.length && selectedIds.every((id, index) => id === expectedIds[index]); const selectedFeedback = data.options.filter(({ id }) => selectedIds.includes(id)).map(({ id, feedback, misconceptionId }) => ({ id, feedback: feedback || "", misconceptionId: misconceptionId || "" })); return { correct, selectedIds, expectedIds, selectedFeedback }; }
});
