import test from "node:test";
import assert from "node:assert/strict";

import { createCourseCopyRequestIdentity } from "../../src/domain/courseCopy.js";
import { createCourseCopyDialog } from "../../src/ui/CourseCopyDialog.js";

const SOURCE = "10000000-0000-4000-8000-000000000001";
const TARGET = "20000000-0000-4000-8000-000000000002";
const ACTOR = "30000000-0000-4000-8000-000000000003";
const GENERATION = "40000000-0000-4000-8000-000000000004";
const OTHER_GENERATION = "50000000-0000-4000-8000-000000000005";

class FakeElement {
  constructor() {
    this.value = "";
    this.readOnly = false;
    this.disabled = false;
    this.textContent = "";
    this.focusCalls = [];
  }

  focus(options) {
    this.focusCalls.push(options);
  }
}

class FakeDialog {
  constructor(documentValue) {
    this.ownerDocument = documentValue;
    this.open = false;
    this.className = "";
    this.innerHTML = "";
    this.attributes = new Map();
    this.listeners = new Map();
    this.queryMap = new Map();
    this.removed = false;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }

  dispatch(type, event = {}) {
    const prepared = { preventDefault() {}, ...event };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(prepared);
  }

  querySelector(selector) {
    if (!this.queryMap.has(selector)) {
      if (selector === "form") {
        const title = new FakeElement();
        const objective = new FakeElement();
        this.queryMap.set("title", title);
        this.queryMap.set("objective", objective);
        this.queryMap.set(selector, {
          onsubmit: null,
          elements: {
            namedItem(name) {
              if (name === "title") return title;
              if (name === "objective") return objective;
              return null;
            }
          }
        });
      } else {
        this.queryMap.set(selector, new FakeElement());
      }
    }
    return this.queryMap.get(selector);
  }

  showModal() {
    this.open = true;
  }

  close() {
    if (!this.open) return false;
    this.open = false;
    return true;
  }

  remove() {
    this.removed = true;
  }
}

class FakeDocument {
  constructor() {
    this.activeElement = null;
    this.dialogs = [];
  }

  createElement() {
    const dialog = new FakeDialog(this);
    this.dialogs.push(dialog);
    return dialog;
  }
}

class FakeRoot {
  constructor(documentValue) {
    this.ownerDocument = documentValue;
    this.children = [];
  }

  append(...nodes) {
    this.children.push(...nodes);
  }
}

async function waitFor(predicate, label = "condição") {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Tempo esgotado aguardando " + label + ".");
}

function createCopyController({
  pending = null,
  generation = GENERATION,
  generationError = null
} = {}) {
  const calls = {
    generation: 0,
    loadPending: 0,
    loadSource: 0,
    copies: []
  };
  let pendingValue = pending ? structuredClone(pending) : null;
  let currentGeneration = generation;
  let currentGenerationError = generationError;
  let copyBehavior = null;
  const controller = {
    calls,
    get pending() {
      return pendingValue ? structuredClone(pendingValue) : null;
    },
    set pending(value) {
      pendingValue = value ? structuredClone(value) : null;
    },
    set generation(value) {
      currentGeneration = value;
    },
    set generationError(value) {
      currentGenerationError = value;
    },
    set copyBehavior(value) {
      copyBehavior = value;
    },
    async getCourseCreationGeneration() {
      calls.generation += 1;
      if (currentGenerationError) throw currentGenerationError;
      return currentGeneration;
    },
    async loadPendingCourseCopy(sourceCourseId) {
      assert.equal(sourceCourseId, SOURCE);
      calls.loadPending += 1;
      return pendingValue ? structuredClone(pendingValue) : null;
    },
    async loadCourseCopySource(sourceCourseId) {
      assert.equal(sourceCourseId, SOURCE);
      calls.loadSource += 1;
      return {
        courseId: SOURCE,
        revision: 4,
        title: "Curso sintético",
        canCopy: true
      };
    },
    async copyCourse(request) {
      const command = structuredClone(request);
      calls.copies.push(command);
      pendingValue = command;
      if (copyBehavior) {
        const result = await copyBehavior(command, calls);
        pendingValue = null;
        return result;
      }
      pendingValue = null;
      return {
        course: { courseId: TARGET, revision: 1, title: command.title }
      };
    }
  };
  return controller;
}

function createCopyHarness({ controller }) {
  const documentValue = new FakeDocument();
  const root = new FakeRoot(documentValue);
  const copied = [];
  const api = createCourseCopyDialog({
    root,
    controller,
    onCopied: (course) => { copied.push(course); }
  });
  const dialog = documentValue.dialogs[0];
  return { api, dialog, copied };
}

function submitCopy(dialog) {
  dialog.dispatch("submit");
}

function pendingCopy({
  now = 1788610000000,
  randomUUID = ACTOR,
  ...overrides
} = {}) {
  return {
    sourceCourseId: SOURCE,
    expectedSourceRevision: 7,
    title: "Cópia pendente",
    confirmed: true,
    ...createCourseCopyRequestIdentity({ now, randomUUID: () => randomUUID }),
    ...overrides
  };
}

test("cópia nova captura geração uma vez e mantém o mesmo pedido na retomada", async () => {
  const controller = createCopyController();
  let failFirst = true;
  controller.copyBehavior = (command) => {
    if (failFirst) {
      failFirst = false;
      throw Object.assign(new TypeError("Failed to fetch"), { code: "network_error" });
    }
    return { course: { courseId: TARGET, revision: 1, title: command.title } };
  };
  const harness = createCopyHarness({ controller });
  await harness.api.open(SOURCE);
  assert.equal(controller.calls.generation, 0);
  assert.match(harness.dialog.innerHTML, /aria-label="Criar cópia"/u);

  submitCopy(harness.dialog);
  await waitFor(
    () => /aria-label="Repetir pedido"/u.test(harness.dialog.innerHTML),
    "cópia pendente"
  );
  assert.equal(controller.calls.generation, 1);
  assert.equal(controller.calls.copies.length, 1);
  const command = controller.calls.copies[0];
  assert.equal(command.creationGeneration, GENERATION);
  assert.match(command.requestId, /^copy:\d{13}:/u);
  assert.deepEqual(controller.pending, command);

  submitCopy(harness.dialog);
  await waitFor(() => harness.copied.length === 1, "cópia concluída");
  assert.equal(controller.calls.generation, 1);
  assert.equal(controller.calls.copies.length, 2);
  assert.deepEqual(controller.calls.copies[1], command);
  assert.equal(controller.pending, null);
  assert.equal(harness.dialog.open, false);
});

test("cópia sem corte omite creationGeneration do corpo normalizado", async () => {
  const controller = createCopyController({ generation: null });
  const harness = createCopyHarness({ controller });
  await harness.api.open(SOURCE);
  submitCopy(harness.dialog);
  await waitFor(() => harness.copied.length === 1, "cópia concluída");
  assert.equal(controller.calls.generation, 1);
  assert.equal(controller.calls.copies.length, 1);
  assert.equal(Object.hasOwn(controller.calls.copies[0], "creationGeneration"), false);
});

test("falha ao consultar geração de cópia não envia e permite tentar de novo", async () => {
  const controller = createCopyController({
    generationError: Object.assign(new TypeError("Failed to fetch"), { code: "network_error" })
  });
  const harness = createCopyHarness({ controller });
  await harness.api.open(SOURCE);
  submitCopy(harness.dialog);
  await waitFor(
    () => /Nada foi enviado/u.test(harness.dialog.innerHTML),
    "erro explícito de preparação"
  );
  assert.equal(controller.calls.generation, 1);
  assert.equal(controller.calls.copies.length, 0);
  assert.equal(controller.pending, null);
  assert.equal(harness.dialog.open, true);
  assert.match(harness.dialog.innerHTML, /aria-label="Criar cópia"/u);
  assert.doesNotMatch(harness.dialog.innerHTML, /<input[^>]*disabled/u);

  controller.generationError = null;
  controller.generation = GENERATION;
  submitCopy(harness.dialog);
  await waitFor(() => harness.copied.length === 1, "cópia concluída");
  assert.equal(controller.calls.generation, 2);
  assert.equal(controller.calls.copies.length, 1);
  assert.equal(controller.calls.copies[0].creationGeneration, GENERATION);
});

test("retomada de cópia sem geração não consulta o servidor", async () => {
  const pending = pendingCopy();
  const controller = createCopyController({
    pending,
    generation: OTHER_GENERATION
  });
  let failFirst = true;
  controller.copyBehavior = (command) => {
    if (failFirst) {
      failFirst = false;
      throw Object.assign(new TypeError("Failed to fetch"), { code: "network_error" });
    }
    return { course: { courseId: TARGET, revision: 1, title: command.title } };
  };
  const harness = createCopyHarness({ controller });
  await harness.api.open(SOURCE);
  assert.equal(controller.calls.loadSource, 0);
  assert.equal(controller.calls.generation, 0);
  assert.match(harness.dialog.innerHTML, /aria-label="Repetir pedido"/u);
  assert.match(harness.dialog.innerHTML, /<input[^>]*disabled/u);

  submitCopy(harness.dialog);
  await waitFor(
    () => /Cópia não confirmada/u.test(harness.dialog.innerHTML),
    "falha transitória da cópia"
  );
  assert.equal(controller.calls.generation, 0);
  assert.equal(controller.calls.copies.length, 1);
  assert.equal(Object.hasOwn(controller.calls.copies[0], "creationGeneration"), false);

  submitCopy(harness.dialog);
  await waitFor(() => harness.copied.length === 1, "cópia concluída");
  assert.equal(controller.calls.generation, 0);
  assert.equal(controller.calls.copies.length, 2);
  assert.deepEqual(controller.calls.copies[1], controller.calls.copies[0]);
  assert.equal(controller.pending, null);
});

test("confirmação de cópia rejeita pendência removida ou substituída sem chamar a escrita", async () => {
  const presented = pendingCopy();
  const replacement = pendingCopy({
    now: 1788610001000,
    randomUUID: TARGET
  });
  for (const nextCache of [null, replacement]) {
    const controller = createCopyController({
      pending: presented,
      generation: OTHER_GENERATION
    });
    const harness = createCopyHarness({ controller });
    await harness.api.open(SOURCE);
    assert.match(harness.dialog.innerHTML, /aria-label="Repetir pedido"/u);

    controller.pending = nextCache;
    submitCopy(harness.dialog);
    await waitFor(
      () => /removido ou substituído/u.test(harness.dialog.innerHTML),
      "rejeição da pendência divergente"
    );

    assert.equal(controller.calls.generation, 0);
    assert.equal(controller.calls.copies.length, 0);
    assert.deepEqual(controller.pending, nextCache);
    assert.match(harness.dialog.innerHTML, /aria-label="Repetir pedido"/u);
    assert.match(harness.dialog.innerHTML, /<input[^>]*disabled/u);
  }
});

test("HTTP 410 de cópia exige nova leitura e novo pedido com nova geração", async () => {
  const controller = createCopyController();
  let firstRequestId = null;
  controller.copyBehavior = (command) => {
    firstRequestId = command.requestId;
    controller.pending = null;
    throw Object.assign(new Error("Este pedido perdeu a validade."), {
      status: 410,
      code: "course_creation_expired"
    });
  };
  const harness = createCopyHarness({ controller });
  await harness.api.open(SOURCE);
  assert.equal(controller.calls.loadSource, 1);

  submitCopy(harness.dialog);
  await waitFor(
    () => /expirou/u.test(harness.dialog.innerHTML),
    "expiração da cópia"
  );
  assert.equal(controller.calls.generation, 1);
  assert.equal(controller.calls.copies.length, 1);
  assert.equal(controller.pending, null);
  assert.equal(harness.dialog.open, true);
  assert.doesNotMatch(harness.dialog.innerHTML, /aria-label="Criar cópia"/u);
  assert.match(harness.dialog.innerHTML, /data-copy-reload/u);

  harness.dialog.dispatch("click", {
    target: {
      closest(selector) {
        return selector === "[data-copy-reload]" ? {} : null;
      }
    }
  });
  await waitFor(
    () => controller.calls.loadSource === 2 &&
      /aria-label="Criar cópia"/u.test(harness.dialog.innerHTML),
    "releitura do curso"
  );

  controller.copyBehavior = null;
  controller.generation = OTHER_GENERATION;
  submitCopy(harness.dialog);
  await waitFor(() => harness.copied.length === 1, "nova cópia concluída");
  assert.equal(controller.calls.generation, 2);
  assert.equal(controller.calls.copies.length, 2);
  assert.notEqual(controller.calls.copies[1].requestId, firstRequestId);
  assert.equal(controller.calls.copies[1].creationGeneration, OTHER_GENERATION);
  assert.equal(controller.pending, null);
});

test("cópia recusa confirmação pendente quando a leitura do cache falha", async () => {
  const controller = createCopyController({ pending: pendingCopy() });
  const original = controller.loadPendingCourseCopy;
  let reads = 0;
  controller.loadPendingCourseCopy = async function load(sourceCourseId) {
    reads += 1;
    if (reads > 1) throw new Error("Cache indisponível.");
    return original.call(this, sourceCourseId);
  };
  const harness = createCopyHarness({ controller });
  await harness.api.open(SOURCE);
  submitCopy(harness.dialog);
  await waitFor(
    () => /removido ou substituído/u.test(harness.dialog.innerHTML),
    "rejeição por cache indisponível"
  );
  assert.equal(controller.calls.generation, 0);
  assert.equal(controller.calls.copies.length, 0);
});
