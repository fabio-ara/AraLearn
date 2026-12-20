import assert from "node:assert/strict";
import test from "node:test";

import { createCourseAudioPanel } from "../../src/ui/CourseAudioPanel.js";
import { createDefaultCourseAudioConfig, COURSE_MEDIA_COURSE_MAX_BYTES } from "../../src/domain/courseMedia.js";
import { renderStudyUnitObservationComposer, renderStudyUnitObservationSheet } from "../../src/ui/renderStudyUnitObservationSheet.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function settle() { await tick(); await tick(); }

test("helpers de origem bloqueiam lotes sem seleção elegível e preservam icon-only e perigo", () => {
  const eligible = { annotationId: "pending", targetSetVersion: 1, state: "open", category: "question",
    rawText: "Conferir argumento", targets: [{ kind: "study_unit", id: "unit", state: "pending", path: [] }] };
  const legacy = { ...eligible, annotationId: "legacy", targetSetVersion: null,
    target: { kind: "course", id: "course", currentPath: [] } };
  const scenarios = [
    { items: [], selectedObservationIds: ["stale"], all: true, selected: true },
    { items: [legacy], selectedObservationIds: ["legacy"], all: true, selected: true },
    { items: [eligible, legacy], selectedObservationIds: ["legacy"], all: false, selected: true },
    { items: [eligible], selectedObservationIds: ["pending"], all: false, selected: false },
    { items: [eligible], selectedObservationIds: ["pending"], filters: { category: "suggestion" }, all: true, selected: true },
    { items: [eligible], selectedObservationIds: ["pending"], saving: true, all: true, selected: true }
  ];
  const render = props => renderStudyUnitObservationSheet({ ...props, authoringQueue: true });
  {
    for (const scenario of scenarios) {
      const html = render(scenario);
      for (const action of ["approve-selected", "cancel-selected", "approve-all", "cancel-all"]) {
        const button = findButton(html, `data-observation-action="${action}"`);
        assert.ok(button, action);
        assert.equal(button.label, "", action);
        assert.equal(/ disabled(?:\s|>)/u.test(button.markup), action.endsWith("-all") ? scenario.all : scenario.selected, action);
        assert.equal(button.markup.includes("is-danger"), action.startsWith("cancel"), action);
        assert.match(button.markup, /aria-label="[^"]+"/u);
      }
    }
  }
});

test("compositor compartilhado deriva validade do texto sem perder rascunho nem estado de gravação", () => {
  for (const rawText of ["", " \n\t ", "Texto válido 😀", "😀".repeat(2001)]) {
    for (const editingId of [null, "annotation"]) {
      for (const saving of [false, true]) {
        const html = renderStudyUnitObservationComposer({ draft: { rawText, category: "question" }, editingId, saving });
        const button = findButton(html, 'data-observation-action="save"');
        assert.equal(button.label, "");
        assert.equal(/ disabled(?:\s|>)/u.test(button.markup), saving || !rawText.trim() || [...rawText].length > 2000);
        assert.ok(html.includes(rawText + "</textarea>"));
        assert.match(html, /value="question" selected/u);
        assert.ok(button.markup.includes(saving ? "Salvando observação" : editingId ? "Salvar edição" : "Enviar observação"));
      }
    }
  }
});

/** Localiza um botão pelo marcador no HTML renderizado e devolve marcação e texto aparente. */
function findButton(html, marker, from = 0) {
  const anchor = html.indexOf(marker, from);
  if (anchor < 0) return null;
  const open = html.lastIndexOf("<button", anchor);
  const close = html.indexOf("</button>", anchor);
  if (open < 0 || close < 0) return null;
  const markup = html.slice(open, close + "</button>".length);
  return { markup, label: markup.replaceAll(/<[^>]*>/gu, "").trim() };
}

function stubNode(selector, focused) {
  return { selector, scrollTop: 0, value: "", checked: false, innerHTML: "",
    focus: () => focused.push(selector), addEventListener: () => {}, close: () => {},
    showModal: () => {}, contains: () => false,
    querySelector: () => stubNode(selector, focused), querySelectorAll: () => [] };
}

class AudioRoot {
  constructor() {
    this.innerHTML = "";
    this.listeners = new Map();
    this.focused = [];
    this.ownerDocument = { activeElement: null, createElement: () => stubNode("created", this.focused) };
  }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  removeEventListener(type) { this.listeners.delete(type); }
  querySelector(selector) { return stubNode(selector, this.focused); }
  querySelectorAll() { return []; }
  emit(type, event) { return this.listeners.get(type)?.(event); }
}

const AUDIO_COURSE_ID = "e3060000-0000-4000-8000-000000000010";
const SMALL_HASH = "a".repeat(64);
const LARGE_HASH = "b".repeat(64);

function audioFixture() {
  let revision = 1;
  const writes = [];
  return {
    courseId: AUDIO_COURSE_ID,
    writes,
    controller: {
      async loadCourseMedia() {
        return { contract: "aralearn.course-media.v1", courseId: AUDIO_COURSE_ID, courseRevision: revision,
          mode: "catalog", audioConfig: createDefaultCourseAudioConfig(),
          storage: { uniqueBytes: 512, maxUniqueBytes: COURSE_MEDIA_COURSE_MAX_BYTES },
          items: [{ contentHash: SMALL_HASH, byteSize: 48 * 1024, mediaType: "audio/wav", fileName: "Saída curta.wav" },
            { contentHash: LARGE_HASH, byteSize: 1572864, mediaType: "audio/mpeg", fileName: "Aula longa.mp3" }],
          nextCursor: null };
      },
      async mutateCourseMedia(request) {
        writes.push(request);
        const remove = request.command.type === "remove_media";
        return { contract: "aralearn.course-media-change.v1", courseId: AUDIO_COURSE_ID, courseRevision: ++revision,
          requestId: request.requestId, idempotent: false, changed: true,
          operation: remove ? "remove_media" : "set_audio_config",
          media: remove ? { contentHash: request.command.contentHash, byteSize: 48 * 1024, mediaType: "audio/wav" } : null,
          fileName: remove ? "Saída curta.wav" : null };
      }
    }
  };
}

function audioPanel(root, fixture) {
  return createCourseAudioPanel({ root, controller: fixture.controller, courseId: fixture.courseId,
    courseRevision: 1, loadSpeechProvider: async () => ({ GEMINI_SPEECH_VOICES: ["Kore"] }) });
}

function clickAudio(root, action, extra = {}) {
  return root.emit("click", { target: { closest: () => ({ dataset: { audioAction: action, ...extra } }) } });
}

test("tamanho de áudio pequeno não aparece como zero na biblioteca", async () => {
  const root = new AudioRoot();
  const fixture = audioFixture();
  const panel = audioPanel(root, fixture);
  await panel.open();
  assert.match(root.innerHTML, /48 KiB/u);
  assert.match(root.innerHTML, /1\.5 MiB/u);
  assert.doesNotMatch(root.innerHTML, /0\.0 MiB/u);
  clickAudio(root, "section", { section: "upload" });
  assert.match(root.innerHTML, /512 B/u);
  assert.doesNotMatch(root.innerHTML, /0\.0 MiB/u);
  panel.destroy();
});

test("remoção de áudio oferece cancelar explícito icon-only e retorno próprio", async () => {
  const root = new AudioRoot();
  const fixture = audioFixture();
  const panel = audioPanel(root, fixture);
  await panel.open();
  clickAudio(root, "remove", { mediaHash: SMALL_HASH });
  const cancel = findButton(root.innerHTML, 'data-audio-action="cancel-remove"');
  const confirm = findButton(root.innerHTML, 'data-audio-action="confirm-remove"');
  assert.ok(cancel, "a confirmação precisa do caminho seguro");
  assert.ok(confirm, "a remoção continua disponível");
  assert.equal(cancel.label, "");
  assert.equal(confirm.label, "");
  assert.match(cancel.markup, /aria-label="Cancelar remoção do áudio" title="Cancelar remoção do áudio"/u);
  assert.equal(root.focused.at(-1), "[data-audio-action='cancel-remove']");

  clickAudio(root, "cancel-remove");
  assert.equal(findButton(root.innerHTML, 'data-audio-action="confirm-remove"'), null);
  assert.equal(fixture.writes.length, 0);
  assert.equal(root.focused.at(-1), "[data-audio-action='remove'][data-media-hash='" + SMALL_HASH + "']");
  assert.match(root.innerHTML, /Saída curta\.wav/u);

  clickAudio(root, "remove", { mediaHash: SMALL_HASH });
  clickAudio(root, "confirm-remove");
  await settle();
  assert.equal(fixture.writes.length, 1);
  assert.deepEqual(fixture.writes[0].command, { type: "remove_media", contentHash: SMALL_HASH });
  assert.match(root.innerHTML, /Arquivo de áudio removido\./u);
  assert.doesNotMatch(root.innerHTML, /Áudio atualizado\./u);
  panel.destroy();
});

test("retorno de áudio identifica a operação concluída na configuração", async () => {
  const NativeFormData = globalThis.FormData;
  globalThis.FormData = class {
    constructor(target) { this.fields = target.fields; }
    get(name) { return this.fields[name] ?? null; }
    has(name) { return Object.hasOwn(this.fields, name); }
  };
  try {
    const root = new AudioRoot();
    const fixture = audioFixture();
    const panel = audioPanel(root, fixture);
    await panel.open();
    root.emit("submit", { preventDefault() {}, target: {
      fields: { locale: "pt-BR", rate: "1", nativeVoiceURI: "" },
      matches: (selector) => selector.includes("data-audio-config")
    } });
    await settle();
    assert.equal(fixture.writes.length, 1);
    assert.equal(fixture.writes[0].command.type, "set_audio_config");
    assert.match(root.innerHTML, /Configuração de áudio salva\./u);
    assert.doesNotMatch(root.innerHTML, /Áudio atualizado\./u);
    panel.destroy();
  } finally { globalThis.FormData = NativeFormData; }
});
