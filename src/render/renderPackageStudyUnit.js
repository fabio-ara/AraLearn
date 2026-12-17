import { validateStudyUnitEnvelope } from "../resources/kernel/studyUnitEnvelope.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../resources/packages/index.js";
import { gapResponseLabels, gapResponsePrompt } from "../resources/packages/gap-response/index.js";
import { accessibleDelimitedTexText, stripLiteralMarkers } from "../resources/sdk/mathExpression.js";
import { escapePackageAttribute, escapePackageHtml } from "../resources/sdk/html.js";

function readPath(root, path) {
  const segments = String(path || "").match(/[^.[\]]+|\[(\d+)\]/gu) || [];
  return segments.reduce((value, segment) => {
    const key = segment.startsWith("[") ? Number(segment.slice(1, -1)) : segment;
    return value?.[key];
  }, root);
}

function responseBlockKey(studyUnit, prefix) {
  return studyUnit?.response?.id ? `${prefix}::response:${studyUnit.response.id}` : "";
}

function targetId(slot, instance) {
  return instance?.id ? `${slot}:${instance.id}` : "";
}

function manualTargets(instance, slot) {
  return RESOURCE_PACKAGE_REGISTRY.editableTargets(instance, slot)
    .map((target) => ({ ...target, value: readPath(instance.data, target.path) }))
    .filter(({ value }) => typeof value === "string");
}

function wrapInstance(instance, slot, html, options = {}, renderKey = "", editTargets = []) {
  const id = targetId(slot, instance);
  const selected = (options.selectedResourceTargetIds || []).includes(id);
  const inlineEditing = options.manualEditingTargetId === id;
  const encodedTargets = inlineEditing && editTargets.length
    ? encodeURIComponent(JSON.stringify(editTargets))
    : "";
  const group = slot === "content" && options.gapPromptId && options.gapTargets.has(instance.id)
    ? ` role="group" aria-labelledby="${escapePackageAttribute(options.gapPromptId)}"` : "";
  const packageHtml = `<section class="package-instance" data-package="${escapePackageAttribute(instance.package)}" data-package-version="${escapePackageAttribute(instance.version)}" data-package-instance-id="${escapePackageAttribute(instance.id)}" data-package-slot="${escapePackageAttribute(slot)}"${renderKey ? ` data-package-render-key="${escapePackageAttribute(renderKey)}"` : ""}${encodedTargets ? ` data-package-manual-targets="${escapePackageAttribute(encodedTargets)}"` : ""}${group}>${html}</section>`;
  if (!options.resourceSelectionEnabled || !id) return packageHtml;
  if (Array.isArray(options.resourceSelectionTargetIds) &&
      !options.resourceSelectionTargetIds.includes(id)) return packageHtml;
  const label = options.resourceSelectionLabels?.[id] || (selected ? "Retirar recurso da seleção" : "Selecionar recurso para edição");
  return `<section class="runtime-resource-edit-target${selected ? " is-selected" : ""}${inlineEditing ? " is-inline-editing" : ""}" data-resource-edit-target="${escapePackageAttribute(id)}" data-package-id="${escapePackageAttribute(instance.package)}"${inlineEditing ? ` data-manual-target-id="${escapePackageAttribute(id)}"` : ""}>${inlineEditing ? `<div class="runtime-resource-selection-content">${packageHtml}</div>` : `<button class="runtime-resource-selection-surface" type="button" data-action="toggle-study-unit-assistance-resource" data-resource-target-id="${escapePackageAttribute(id)}" aria-pressed="${selected ? "true" : "false"}" data-study-unit-authoring-focus="resource:${escapePackageAttribute(id)}" aria-label="${escapePackageAttribute(label)}" title="${escapePackageAttribute(label)}"${options.resourceSelectionDisabled ? " disabled aria-disabled=\"true\"" : ""}></button><div class="runtime-resource-selection-content">${packageHtml}</div>`}</section>`;
}

function renderInstance(studyUnit, instance, slot, index, options, dockExerciseParts) {
  const prefix = String(options.blockKeyPrefix || "runtime-study-unit");
  const blockKey = slot === "response"
    ? responseBlockKey(studyUnit, prefix)
    : `${prefix}::${slot}:${instance.id || index}`;
  const responseKey = responseBlockKey(studyUnit, prefix);
  const responseState = options.responseStateByBlockKey?.[responseKey] || null;
  const id = targetId(slot, instance);
  const inlineEditing = options.manualEditingTargetId === id;
  const editTargets = inlineEditing ? manualTargets(instance, slot) : [];
  const referenceTargets = (options.sourceTextTargets || []).filter(target => target.slot === slot && target.resourceId === instance.id);
  const html = RESOURCE_PACKAGE_REGISTRY.renderInstance(instance, slot, {
    ...options,
    studyUnit,
    instanceId: instance.id,
    blockKey,
    responseBlockKey: responseKey,
    responseState,
    activeTextGapPrompt: options.activeTextGapPrompt,
    studyUnitResponse: slot === "content" ? studyUnit.response : null,
    dockExerciseParts,
    manualEditing: inlineEditing,
    manualEditTargets: inlineEditing ? editTargets : referenceTargets
  });
  return wrapInstance(instance, slot, html, options, blockKey, editTargets);
}

function assertPackageStudyUnit(studyUnit) {
  const validation = validateStudyUnitEnvelope(studyUnit, RESOURCE_PACKAGE_REGISTRY);
  if (!validation.valid) throw new TypeError(validation.errors.join(" "));
}

// Só conta como orientação o que já se pode ler antes do primeiro campo.
function gapPlacement({ response, content }, heading = "") {
  const targets = new Set(response.data.blanks.map(blank => blank.targetInstanceId));
  const index = content.findIndex(instance => targets.has(instance.id));
  const comparable = value => stripLiteralMarkers(accessibleDelimitedTexText(value)).normalize("NFC").trim().replace(/\s+/gu, " ");
  const prompt = comparable(gapResponsePrompt(response.data));
  const matches = value => comparable(value) === prompt;
  const repeated = matches(heading) || content.slice(0, index + 1).some(instance => {
    if (matches(instance.data.prompt) || matches(instance.data.title)) return true;
    if (instance.package !== "aralearn.resource.paragraph") return false;
    const text = RESOURCE_PACKAGE_REGISTRY.accessibleText(instance, "content").split("[…]", 1)[0];
    return ` ${comparable(text)} `.includes(` ${prompt} `);
  });
  return { index, repeated, targets };
}

export function renderPackageStudyUnitBlocks(studyUnit, options = {}) {
  assertPackageStudyUnit(studyUnit);
  const content = studyUnit.content.filter((instance) => !options.toolsInActionBar ||
    !RESOURCE_PACKAGE_REGISTRY.get(instance.package, instance.version)?.manifest.tool);
  const gap = studyUnit.response?.package === "aralearn.response.gap"
    ? gapPlacement(RESOURCE_PACKAGE_REGISTRY.prepareStudyUnitForSemantics({ content, response: studyUnit.response }),
      options.omitRepeatedHeading ? studyUnit.title : "")
    : null;
  const showPrompt = gap && !gap.repeated && !options.authoringPracticeEditing &&
    options.manualEditingTargetId !== targetId("response", studyUnit.response);
  const gapPromptId = showPrompt
    ? encodeURIComponent(responseBlockKey(studyUnit, options.blockKeyPrefix || "runtime-study-unit")) + "-prompt" : "";
  // Os controles de autoria seguem os campos. Sem painel fixo, as alternativas e o retorno vêm a seguir.
  const inlineParts = [];
  const dockExerciseParts = Array.isArray(options.dockExerciseParts)
    ? options.dockExerciseParts
    : showPrompt ? inlineParts : null;
  const renderOptions = gap
    ? {
      ...options,
      gapPromptId,
      gapTargets: gap.targets,
      omitRepeatedPrompt: gap.repeated,
      ...(showPrompt ? { deferredAuthoringParts: inlineParts } : {})
    }
    : options;
  const parts = content.map((instance, index) =>
    renderInstance(studyUnit, instance, "content", index, renderOptions, dockExerciseParts)
  );
  const response = studyUnit.response
    ? renderInstance(studyUnit, studyUnit.response, "response", 0, renderOptions, dockExerciseParts)
    : "";
  parts.splice(showPrompt ? gap.index : parts.length, 0, response);
  const previewFeedback = options.authoringPracticePreview &&
    (options.authoringPracticeEditing || options.responseStateByBlockKey?.[responseBlockKey(studyUnit, String(options.blockKeyPrefix || "runtime-study-unit"))]?.feedback);
  const showFeedback = options.authoringPracticePreview
    ? previewFeedback
    : options.resourceSelectionEnabled || options.revealPracticeAnswers;
  const authoringFeedback = studyUnit.feedback.length && showFeedback
    ? '<section class="runtime-authoring-support-resources" aria-label="Comentário da resposta"><span class="runtime-authoring-support-title">Comentário da resposta</span>' +
      studyUnit.feedback.map((instance, index) => renderInstance(studyUnit, instance, "feedback", index, options, dockExerciseParts)).join("") +
      "</section>"
    : "";
  const blocks = parts.join("") + inlineParts.join("") + authoringFeedback;
  // A moldura de leitura é uma só: o host fornece rolagem e título, e recebe daqui o
  // ritmo entre recursos. Unidade de estudo e Explicação compartilham a mesma pilha.
  return blocks ? `<div class="runtime-resource-stack">${blocks}</div>` : "";
}

export function renderPackageStudyUnitBlocksWithDock(studyUnit, options = {}) {
  const dockExerciseParts = [];
  const bodyHtml = renderPackageStudyUnitBlocks(studyUnit, { ...options, dockExerciseParts });
  return {
    bodyHtml,
    dockHtml: dockExerciseParts.length
      ? `<section class="card-answer-dock" data-study-unit-answer-dock="true">${dockExerciseParts.join("")}</section>`
      : ""
  };
}

export function getPackageStudyUnitFeedbackEntry(studyUnit) {
  if (!Array.isArray(studyUnit?.feedback) || !studyUnit.feedback.length) return null;
  return { instances: studyUnit.feedback, index: 0 };
}

export function renderPackageStudyUnitFeedback(entry, options = {}) {
  const studyUnit = options.studyUnit;
  if (!studyUnit || !Array.isArray(entry?.instances)) return { bodyHtml: "", dockHtml: "" };
  const dockExerciseParts = [];
  const bodyHtml = entry.instances.map((instance, index) =>
    renderInstance(studyUnit, instance, "feedback", index, options, dockExerciseParts)
  ).join("");
  return {
    bodyHtml,
    dockHtml: dockExerciseParts.length
      ? `<section class="card-answer-dock" data-study-unit-answer-dock="true">${dockExerciseParts.join("")}</section>`
      : ""
  };
}

export function renderPackageStudyUnitArticle(studyUnit, options = {}) {
  assertPackageStudyUnit(studyUnit);
  const blockKeyPrefix = `study-unit:${studyUnit.id}`;
  return `<article class="card card-package" data-study-unit-id="${escapePackageAttribute(studyUnit.id)}"><header class="card-head"><h4>${escapePackageHtml(studyUnit.title || "Unidade de estudo")}</h4></header><div class="card-body">${renderPackageStudyUnitBlocks(studyUnit, { ...options, blockKeyPrefix, omitRepeatedHeading: true })}</div></article>`;
}

export function readPackageStudyUnitText(studyUnit) {
  assertPackageStudyUnit(studyUnit);
  const visibleStudyUnit = RESOURCE_PACKAGE_REGISTRY.prepareStudyUnitForSemantics(studyUnit);
  if (visibleStudyUnit.response?.package === "aralearn.response.gap") {
    const { response } = visibleStudyUnit;
    const content = visibleStudyUnit.content.filter(instance =>
      !RESOURCE_PACKAGE_REGISTRY.get(instance.package, instance.version).manifest.tool);
    const parts = content.map(instance => RESOURCE_PACKAGE_REGISTRY.accessibleText(instance, "content"));
    const { index, repeated } = gapPlacement({ content, response });
    if (!repeated) parts.splice(index, 0, stripLiteralMarkers(accessibleDelimitedTexText(gapResponsePrompt(response.data))));
    return [...parts, accessibleDelimitedTexText(gapResponseLabels(response.data))].join(" ");
  }
  return [
    ...visibleStudyUnit.content.map((instance) => RESOURCE_PACKAGE_REGISTRY.accessibleText(instance, "content")),
    ...(visibleStudyUnit.response ? [RESOURCE_PACKAGE_REGISTRY.accessibleText(visibleStudyUnit.response, "response")] : []),
    ...visibleStudyUnit.feedback.map((instance) => RESOURCE_PACKAGE_REGISTRY.accessibleText(instance, "feedback"))
  ].filter(Boolean).join(" ");
}

export function getPackageStudyUnitResponseEntry(studyUnit, blockKeyPrefix) {
  if (!studyUnit?.response) return null;
  return {
    instance: studyUnit.response,
    block: studyUnit.response.data,
    blockKey: responseBlockKey(studyUnit, blockKeyPrefix)
  };
}

