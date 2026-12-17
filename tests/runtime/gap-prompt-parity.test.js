import assert from "node:assert/strict";
import test from "node:test";
import { projectLearnerView } from "../../src/domain/courseLearnerView.js";
import {
  readPackageStudyUnitText, renderPackageStudyUnitBlocks, renderPackageStudyUnitBlocksWithDock
} from "../../src/render/renderPackageStudyUnit.js";
import { RESOURCE_PACKAGE_REGISTRY as registry } from "../../src/resources/packages/index.js";
import { renderCourseStudyScreen } from "../../src/study/CourseStudyScreen.js";

const resource = (id, kind, data) => ({ id, package: "aralearn.resource." + kind, version: "1.0.0", data });
const paragraph = (id, text) => resource(id, "paragraph", { text });
const blockKey = "runtime-study-unit::response:registro";

function archive() {
  return {
    id: "acervo", position: 1, title: "Fichas de cerâmica", role: "practice", topics: [],
    content: [
      paragraph("contexto", "O jarro de número 74 tem esmalte opaco. Os números das peças são completados com zeros à esquerda."),
      resource("fichas", "table", { columns: ["Peça", "Código", "Material"], rows: [["Jarro", "0074", "faiança"]] })
    ],
    response: { id: "registro", package: "aralearn.response.gap", version: "1.0.0", data: {
      prompt: "Escreva o número com quatro dígitos e identifique o material.",
      blanks: [
        { id: "chave-interna", targetInstanceId: "fichas", targetPath: "rows[0][1]", responseMode: "text",
          answer: "0074", feedback: "Confira a quantidade de dígitos." },
        { id: "massa", targetInstanceId: "fichas", targetPath: "rows[0][2]", responseMode: "text",
          label: "Material do jarro", answer: "faiança", acceptedAnswers: ["Faiança"], feedback: "Confira o acabamento." }
      ]
    } },
    feedback: [paragraph("comentario", "A solução completa está na ficha de inventário.")]
  };
}

function screen(unit, packageStudyUnitOptions = {}) {
  return renderCourseStudyScreen({
    view: "microsequence", selection: { studyUnitIndex: 0 }, course: { title: "Museologia" },
    lesson: {}, microsequence: { title: "Inventário", studyUnits: [unit],
      explanation: { content: [paragraph("apoio", "Consulta reservada às etiquetas.")] } },
    studyUnit: unit, packageStudyUnitOptions
  });
}

function projected(unit) {
  const view = projectLearnerView({ targetKind: "study_unit", targetId: unit.id,
    studyUnits: [{ id: unit.id, content: unit }] });
  assert.deepEqual(view.limitations, []);
  return view.screen;
}

const text = html => html.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim();

test("a tela de digitação mostra o enunciado projetado entre o contexto e a tabela, com a ajuda fechada", () => {
  const unit = archive();
  const view = projected(unit);
  const prompt = view.atividade.enunciado;
  assert.equal(prompt, unit.response.data.prompt);
  const html = screen(unit, { sourceTextTargets: [
    { slot: "content", resourceId: "fichas", path: "rows[0][0]" },
    { slot: "response", resourceId: "registro", path: "prompt" }
  ] });
  assert.equal((html.match(/role="textbox"/gu) || []).length, 2);
  assert.match(html, /data-action="open-explanation"[^>]*aria-expanded="false"/u);
  const before = text(html.slice(0, html.indexOf("<table")));
  assert.ok(before.includes(unit.content[0].data.text));
  assert.ok(before.endsWith(prompt), before);
  assert.match(html, /data-package-manual-field-path="prompt"/u);
  const group = html.match(/role="group" aria-labelledby="([^"]+)"/u);
  assert.ok(group && html.slice(0, group.index).includes(`id="${group[1]}"`));
  assert.equal(text(html).split(prompt).length, 2);
  const reading = readPackageStudyUnitText(unit);
  assert.ok(reading.indexOf(prompt) >= 0 && reading.indexOf(prompt) < reading.indexOf("Jarro"));
  assert.match(reading, /Material do jarro/u);
  for (const output of [html, reading, JSON.stringify(view)]) {
    assert.doesNotMatch(output, /0074|faiança|chave-interna|Confira|solução completa|Consulta reservada|complete-view-answer/iu);
  }
});

test("abrir uma lacuna de escolha só acrescenta as alternativas daquela lacuna", () => {
  const unit = archive();
  const { data } = unit.response;
  data.prompt = "Escolha o material de cada peça.";
  data.blanks = [data.blanks[1], { id: "outra", targetInstanceId: "fichas", targetPath: "rows[1][2]",
    answer: "grés", responseMode: "choice", distractors: ["porcelana"] }];
  Object.assign(data.blanks[0], { responseMode: "choice", distractors: ["terracota"] });
  unit.content[1].data.rows.push(["Vaso", "0096", "grés"]);
  const closed = screen(unit);
  assert.doesNotMatch(closed, /faiança|grés|terracota|porcelana|text-gap-set-choice|runtime-authoring-gap-options/iu);
  assert.equal((closed.match(/data-action="text-gap-open-choice"/gu) || []).length, 2);
  const { bodyHtml, dockHtml } = renderPackageStudyUnitBlocksWithDock(unit, {
    activeTextGapPrompt: { blockKey, blankIndex: 0 }
  });
  for (const html of [closed, bodyHtml]) {
    assert.ok(text(html.slice(0, html.indexOf("<table"))).endsWith(data.prompt));
    assert.equal(text(html).split(data.prompt).length, 2);
  }
  assert.match(dockHtml, /aria-label="Alternativas para Material do jarro"/u);
  assert.deepEqual([...dockHtml.matchAll(/data-text-gap-value="([^"]+)"/gu)].map(match => match[1]),
    projected(unit).atividade.lacunas[0].aoAbrir);
  assert.doesNotMatch(dockHtml, /Escolha o material|grés|porcelana|Faiança|Confira/u);
  const inline = renderPackageStudyUnitBlocks(unit, { activeTextGapPrompt: { blockKey, blankIndex: 0 } });
  assert.ok(inline.indexOf("text-gap-set-choice") > inline.indexOf("</table>"));
});

test("a correção preserva zeros, distingue grafias e mostra apenas o retorno do erro parcial", () => {
  const unit = archive();
  const state = registry.createResponseState(unit.response);
  function attempt(values) {
    state.values = values;
    return registry.submitResponseState(unit.response, state, { studyUnit: unit });
  }
  assert.equal(attempt(["74", "Faiança"]), false);
  assert.deepEqual(state.results.map(item => item.correct), [false, true]);
  const html = screen(unit, { responseStateByBlockKey: { [blockKey]: state } });
  assert.match(html, />74<\/span>/u);
  assert.match(html, />Faiança<\/span>/u);
  assert.match(html, /Confira a quantidade de dígitos/u);
  assert.doesNotMatch(html, /0074|Confira o acabamento|solução completa/u);
  assert.ok(text(html.slice(0, html.indexOf("<table"))).endsWith(unit.response.data.prompt));
  assert.equal(attempt(["0074", "faianca"]), false);
  assert.deepEqual(state.results.map(item => item.correct), [true, false]);
  assert.equal(attempt(["0074", "Faiança"]), true);
  assert.equal(attempt(["0074", "faiança"]), true);
  assert.match(screen(unit, { responseStateByBlockKey: { [blockKey]: state } }), />0074<\/span>/u);
});

test("a orientação já visível no parágrafo, no título ou no próprio recurso aparece uma vez", () => {
  const unit = archive();
  const prompt = unit.response.data.prompt;
  unit.content[0].data.text = prompt.replace("quatro", "quatro  ");
  assert.equal(text(screen(unit)).split(prompt).length, 2);
  assert.equal(readPackageStudyUnitText(unit).split(prompt).length, 2);
  unit.content[0].data.text = "Consulte a etiqueta. " + prompt;
  assert.equal(text(screen(unit)).split(prompt).length, 2);
  unit.content.shift();
  unit.title = prompt;
  assert.equal(text(screen(unit)).split(prompt).length, 2);
  unit.title = "Arquivo de impressão";
  unit.content = [resource("modelo", "code", { prompt: "Complete o prefixo da gravura.", language: "text", code: "série=000" })];
  unit.response.data = { prompt: unit.content[0].data.prompt, blanks: [
    { id: "prefixo", targetInstanceId: "modelo", targetPath: "code", responseMode: "text", answer: "000" }
  ] };
  assert.equal(text(screen(unit)).split(unit.response.data.prompt).length, 2);
  assert.equal(registry.evaluateResponse(unit.response, { values: { prefixo: "0" } }, unit).correct, false);
  assert.equal(registry.evaluateResponse(unit.response, { values: { prefixo: "000" } }, unit).correct, true);
});

test("só o texto anterior ao campo no próprio parágrafo pode fazer o papel do enunciado", () => {
  const unit = archive();
  const prompt = "Indique a duração do ensaio.";
  unit.response.data = { prompt, blanks: [
    { id: "tempo", targetInstanceId: "agenda", targetPath: "text", responseMode: "text", answer: "45" }
  ] };
  unit.content = [paragraph("agenda", `Quarteto de cordas. ${prompt} Serão 45 minutos.`)];
  assert.equal(text(screen(unit)).split(prompt).length, 2);
  assert.equal(readPackageStudyUnitText(unit).split(prompt).length, 2);
  unit.content[0].data.text = `Serão 45 minutos. ${prompt}`;
  assert.ok(text(screen(unit).split('role="textbox"')[0]).includes(prompt));
  assert.ok(readPackageStudyUnitText(unit).split("[…]")[0].includes(prompt));
});

test("um apoio fechado não substitui o enunciado e a orientação padrão segue a projeção", () => {
  const unit = archive();
  const prompt = "Use o campo `lote` se a série for < 10.";
  unit.response.data.prompt = prompt;
  unit.content.unshift(resource("auxiliar", "calculator", { title: "Calculadora", angleUnit: "degrees", prompt }));
  assert.match(screen(unit), /Use o campo <code>lote<\/code> se a série for &lt; 10\./u);
  delete unit.response.data.prompt;
  assert.ok(text(screen(unit).split("<table")[0]).endsWith(projected(unit).atividade.enunciado));
});

test("lacunas em recursos distintos seguem a ordem de leitura mesmo se a escolha vier primeiro na resposta", () => {
  const unit = archive();
  const { data } = unit.response;
  const [code, material] = data.blanks;
  unit.content[1].data.columns.pop();
  unit.content[1].data.rows[0].pop();
  unit.content.push(paragraph("laudo", "O material é faiança."));
  data.blanks = [{ ...material, targetInstanceId: "laudo", targetPath: "text",
    responseMode: "choice", distractors: ["argila"] }, code];
  const state = registry.createResponseState(unit.response);
  state.values = ["argila", "0074"];
  assert.equal(registry.submitResponseState(unit.response, state, { studyUnit: unit }), false);
  const html = screen(unit, { responseStateByBlockKey: { [blockKey]: state } });
  assert.ok(text(html.split("<table")[0]).endsWith(data.prompt));
  assert.equal(text(html).split(data.prompt).length, 2);
  assert.match(html, />0074<\/span>.*>argila<\/span>.*Confira o acabamento/u);
  assert.doesNotMatch(html, /quantidade de dígitos|faiança|solução completa/iu);
});

test("na autoria, editar o enunciado continua oferecendo um único campo", () => {
  const unit = archive();
  const html = renderPackageStudyUnitBlocks(unit, {
    resourceSelectionEnabled: true, manualEditingTargetId: "response:registro"
  });
  assert.equal(html.match(/data-package-manual-field-path="prompt"/gu)?.length, 1);
  assert.equal(text(html).split(unit.response.data.prompt).length, 2);
});

test("na edição de título ou conteúdo, a instrução antecede a tabela e os controles de autoria a sucedem", () => {
  const unit = archive();
  const prompt = unit.response.data.prompt;
  const resourceSelectionTargetIds = ["content:contexto", "content:fichas", "response:registro"];
  for (const manualEditingTargetId of ["", "study_unit", "content:fichas"]) {
    const html = renderPackageStudyUnitBlocks(unit, {
      resourceSelectionEnabled: true,
      resourceSelectionTargetIds,
      selectedResourceTargetIds: manualEditingTargetId.startsWith("content:")
        ? [manualEditingTargetId] : [],
      manualEditingTargetId
    });
    const tableStart = html.indexOf("<table");
    const tableEnd = html.indexOf("</table>");
    const controls = html.indexOf("runtime-authoring-practice-controls");
    assert.ok(html.indexOf(prompt) >= 0 && html.indexOf(prompt) < tableStart);
    assert.ok(tableStart >= 0 && tableStart < tableEnd && tableEnd < controls, html);
    assert.ok(text(html.slice(0, tableStart)).endsWith(prompt));
    assert.equal(text(html).split(prompt).length, 2);
    assert.equal((html.match(/data-package="aralearn\.response\.gap"/gu) || []).length, 1);
    assert.equal((html.match(/data-resource-edit-target="response:registro"/gu) || []).length, 1);
    assert.equal((html.match(/data-resource-target-id="response:registro"/gu) || []).length, 1);
  }
  const withoutPrompt = archive();
  delete withoutPrompt.response.data.prompt;
  const defaultPrompt = projected(withoutPrompt).atividade.enunciado;
  const html = renderPackageStudyUnitBlocks(withoutPrompt, {
    resourceSelectionEnabled: true,
    resourceSelectionTargetIds,
    selectedResourceTargetIds: ["content:fichas"],
    manualEditingTargetId: "content:fichas"
  });
  assert.ok(html.indexOf(defaultPrompt) >= 0 && html.indexOf(defaultPrompt) < html.indexOf("<table"));
  assert.ok(html.indexOf("</table>") < html.indexOf("runtime-authoring-practice-controls"));
  assert.equal(text(html).split(defaultPrompt).length, 2);
});
