import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { createCourseSharingDialog } from "../../src/ui/CourseSharingDialog.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const OWNER_ID = "30000000-0000-4000-8000-000000000003";
const PERSON_ID = "40000000-0000-4000-8000-000000000004";
const OTHER_PERSON_ID = "50000000-0000-4000-8000-000000000005";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function bindFocusable(target, selector, documentValue) {
  target.insideDialog = true;
  target.selector = selector;
  target.focusCalls ||= [];
  target.focus = function focus(options) {
    this.focusCalls.push(options);
    documentValue.focusMoves.push({ selector: this.selector, options });
    documentValue.activeElement = this;
  };
  if (selector.startsWith("#") && selector.length > 1) target.id = selector.slice(1);
  const action = /^\[data-course-sharing-action="([^"]+)"\](?:\[data-user-id="([^"]+)"\])?/u
    .exec(selector);
  if (action) {
    target.dataset = {
      courseSharingAction: action[1],
      ...(action[2] ? { userId: action[2] } : {})
    };
  }
  if (selector === "[data-course-sharing-visibility]") {
    target.matches = (value) => value === "[data-course-sharing-visibility]";
  }
  return target;
}

class FakeDocument {
  constructor() {
    this.activeElement = null;
    this.focusMoves = [];
  }

  createElement(tag) {
    return new FakeDialog(tag, this);
  }
}

class FakeDialog {
  constructor(tag, documentValue) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = documentValue;
    this.open = false;
    this.innerHTML = "";
    this.className = "";
    this.attributes = new Map();
    this.listeners = new Map();
    this.queryMap = new Map();
    this.queryAllMap = new Map();
    this.queries = [];
    this.removed = false;
    this.insideDialog = true;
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
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
  }

  append(...nodes) {
    this.childNodes = [...(this.childNodes || []), ...nodes];
  }

  remove() {
    this.removed = true;
  }

  showModal() {
    this.open = true;
  }

  close() {
    if (!this.open) return false;
    this.open = false;
    this.dispatch("close", {});
    return true;
  }

  contains(node) {
    return Boolean(node?.insideDialog);
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  querySelector(selector) {
    this.queries.push(selector);
    if (this.queryMap.has(selector)) return this.queryMap.get(selector);
    if (selector.startsWith("#") || selector.startsWith("[data-course-sharing-action=") ||
        selector === "[data-course-sharing-visibility]") {
      return bindFocusable({}, selector, this.ownerDocument);
    }
    return null;
  }

  querySelectorAll(selector) {
    return this.queryAllMap.get(selector) || [];
  }
}

class FakeRoot {
  constructor(documentValue) {
    this.ownerDocument = documentValue;
    this.childNodes = [];
  }

  append(...nodes) {
    this.childNodes.push(...nodes);
  }
}

function inputStub(documentValue) {
  const stub = {
    id: "course-sharing-access-handle",
    value: "",
    attrs: new Map(),
    insideDialog: true,
    focusCalls: [],
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
    },
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    focus(options) {
      this.focusCalls.push(options);
      documentValue.focusMoves.push({ selector: "#course-sharing-access-handle", options });
      documentValue.activeElement = this;
    },
    matches(selector) {
      return selector === "#course-sharing-access-handle";
    }
  };
  return stub;
}

function courseDetail(overrides = {}) {
  return {
    courseId: COURSE_ID,
    title: "Fundamentos",
    goal: "Compreender relações essenciais.",
    revision: 5,
    ownership: "owned",
    canEdit: true,
    visibility: "private",
    publicFileAccess: "restricted",
    ...overrides
  };
}

function ownerPerson(overrides = {}) {
  return {
    userId: OWNER_ID,
    handle: "proprietario",
    avatarObjectKey: null,
    ...overrides
  };
}

function accessPerson(overrides = {}) {
  return {
    userId: PERSON_ID,
    handle: "estudante",
    canCopy: false,
    avatarObjectKey: null,
    grantedAt: "2026-09-05T12:00:00Z",
    ...overrides
  };
}

function makeController({
  course = courseDetail(),
  owner = ownerPerson(),
  people = [],
  contract = "aralearn.course-people.v3",
  search = null,
  grant = null,
  revoke = null,
  visibility = null,
  loadAvatar = null
} = {}) {
  let currentCourse = structuredClone(course);
  let currentPeople = structuredClone(people);
  const helpers = {
    get course() { return currentCourse; },
    set course(value) { currentCourse = value; },
    get people() { return currentPeople; },
    set people(value) { currentPeople = value; }
  };
  const calls = {
    getCourse: 0,
    listCourseAccess: 0,
    search: [],
    grants: [],
    revokes: [],
    visibilities: []
  };
  const controller = {
    async getCourse() {
      calls.getCourse += 1;
      return structuredClone(currentCourse);
    },
    async listCourseAccess(courseId) {
      calls.listCourseAccess += 1;
      return {
        contract,
        courseId,
        owner: structuredClone(owner),
        people: structuredClone(currentPeople)
      };
    },
    async searchCourseAccessPeople(courseId, options) {
      calls.search.push({ courseId, options: structuredClone(options) });
      return search
        ? search(courseId, options)
        : { items: [], rateLimited: false };
    },
    async grantCourseAccess(request) {
      calls.grants.push(structuredClone(request));
      if (grant) return grant(request, calls.grants.length, helpers);
      const existing = currentPeople.find((person) => person.userId === request.userId);
      if (existing) existing.canCopy = request.canCopy;
      else {
        currentPeople.push({
          userId: request.userId,
          handle: request.handle,
          canCopy: request.canCopy,
          avatarObjectKey: null,
          grantedAt: "2026-09-05T12:00:00Z"
        });
      }
      return { changed: true };
    },
    async revokeCourseAccess(request) {
      calls.revokes.push(structuredClone(request));
      if (revoke) return revoke(request, calls.revokes.length, helpers);
      currentPeople = currentPeople.filter((person) => person.userId !== request.userId);
      return { changed: true };
    },
    async setCourseVisibility(request) {
      calls.visibilities.push(structuredClone(request));
      if (visibility) return visibility(request, calls.visibilities.length, helpers);
      currentCourse = {
        ...currentCourse,
        visibility: request.visibility,
        publicFileAccess: request.publicFileAccess,
        revision: currentCourse.revision + 1
      };
      return { changed: true, courseRevision: currentCourse.revision };
    }
  };
  if (loadAvatar) controller.loadAvatar = loadAvatar;
  return { controller, calls, helpers };
}

function setup({ fake = makeController(), onChanged = null } = {}) {
  const documentValue = new FakeDocument();
  const opener = {
    id: "open-sharing",
    insideDialog: false,
    isConnected: true,
    focusCalls: [],
    focus(options) {
      this.focusCalls.push(options);
      documentValue.activeElement = this;
    }
  };
  documentValue.activeElement = opener;
  const root = new FakeRoot(documentValue);
  const onChangedCalls = [];
  const callback = onChanged || ((change) => onChangedCalls.push(change));
  const api = createCourseSharingDialog({
    root,
    controller: fake.controller,
    onChanged: callback
  });
  const dialog = root.childNodes[0];
  const input = inputStub(documentValue);
  const searchHost = { innerHTML: "" };
  const searchSubmit = { disabled: true };
  dialog.queryMap.set("#course-sharing-access-handle", input);
  dialog.queryMap.set("[data-sharing-search-results]", searchHost);
  dialog.queryMap.set("[data-course-sharing-grant] [type='submit']", searchSubmit);
  return {
    api, dialog, documentValue, opener, root, input, searchHost, searchSubmit,
    onChangedCalls, fake
  };
}

function clickAction(dialog, action, dataset = {}) {
  const node = { dataset: { courseSharingAction: action, ...dataset } };
  dialog.dispatch("click", {
    preventDefault() {},
    target: {
      closest(selector) {
        return selector === "[data-course-sharing-action]" ? node : null;
      },
      matches() {
        return false;
      }
    }
  });
}

function clickBackdrop(dialog) {
  dialog.dispatch("click", {
    target: {
      matches: (selector) => selector === "[data-course-sharing-confirm-backdrop]",
      closest: () => null
    }
  });
}

function submitGrant(dialog, handleValue) {
  dialog.dispatch("submit", {
    preventDefault() {},
    target: {
      matches: (selector) => selector === "[data-course-sharing-grant]",
      elements: { handle: { value: handleValue } }
    }
  });
}

function submitVisibility(dialog, { visibility, publicFileAccess } = {}) {
  dialog.dispatch("submit", {
    preventDefault() {},
    target: {
      matches: (selector) => selector === "[data-course-sharing-visibility-form]",
      elements: {
        visibility: { value: visibility },
        ...(publicFileAccess !== undefined ? { publicFileAccess: { value: publicFileAccess } } : {})
      }
    }
  });
}

function typeHandle(dialog, value) {
  dialog.dispatch("input", {
    type: "input",
    target: {
      value,
      matches: (selector) => selector === "#course-sharing-access-handle"
    }
  });
}

function changeVisibility(dialog, value, formElements) {
  const form = { elements: formElements };
  dialog.dispatch("change", {
    type: "change",
    target: {
      value,
      matches: (selector) => selector === "[data-course-sharing-visibility]",
      closest: (selector) =>
        selector === "[data-course-sharing-visibility-form]" ? form : null
    }
  });
}

function pressEscape(dialog) {
  let prevented = false;
  dialog.dispatch("cancel", { preventDefault() { prevented = true; } });
  return prevented;
}

const settle = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

test("valida dependências, abre o curso próprio e restringe o compartilhamento ao titular", async () => {
  assert.throws(() => createCourseSharingDialog({}), TypeError);
  const documentValue = new FakeDocument();
  const broken = makeController();
  delete broken.controller.listCourseAccess;
  assert.throws(
    () => createCourseSharingDialog({
      root: new FakeRoot(documentValue), controller: broken.controller
    }),
    /listCourseAccess/u
  );
  assert.throws(
    () => createCourseSharingDialog({
      root: new FakeRoot(documentValue), controller: makeController().controller,
      onChanged: "não é função"
    }),
    /Observador/u
  );

  const fake = makeController({ people: [accessPerson()] });
  const { api, dialog, opener } = setup({ fake });
  assert.equal(dialog.getAttribute("aria-labelledby"), "course-sharing-title");
  assert.equal(dialog.getAttribute("aria-describedby"), "course-sharing-description");
  assert.equal(await api.open(COURSE_ID), true);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /<h2 id="course-sharing-title"[^>]*>Compartilhar curso<\/h2>/u);
  assert.match(dialog.innerHTML, /id="course-sharing-description"[^>]*>Fundamentos</u);
  assert.match(dialog.innerHTML, /@proprietario/u);
  assert.match(dialog.innerHTML, /@estudante/u);
  assert.match(dialog.innerHTML, /Acesso ao Estudo/u);
  assert.match(dialog.innerHTML, /<details class="course-sharing-settings" data-course-sharing-settings>/u);
  assert.match(dialog.innerHTML, /data-course-sharing-visibility-form/u);
  assert.match(dialog.innerHTML, /Acesso ao Estudo não permite copiar ou editar o original/u);
  assert.equal(fake.calls.getCourse, 1);
  assert.equal(fake.calls.listCourseAccess, 1);

  assert.equal(api.handleBack(), true);
  assert.equal(dialog.open, false);
  assert.equal(opener.focusCalls.length, 1);
  assert.equal(api.handleBack(), false);
  api.destroy();
  assert.equal(dialog.removed, true);

  const shared = makeController({
    course: courseDetail({ ownership: "shared", canEdit: false })
  });
  const blocked = setup({ fake: shared });
  assert.equal(await blocked.api.open(COURSE_ID), true);
  assert.match(blocked.dialog.innerHTML, /Somente o proprietário pode compartilhar este curso/u);
  assert.doesNotMatch(blocked.dialog.innerHTML, /data-course-sharing-action="open-grant"/u);
  assert.doesNotMatch(blocked.dialog.innerHTML, /data-course-sharing-visibility-form/u);
  assert.equal(shared.calls.listCourseAccess, 0);
  blocked.api.destroy();
});

test("busca pessoa, exige seleção encontrada e concede acesso idempotente após confirmação", async () => {
  const fake = makeController({
    search: async () => ({
      items: [{ userId: PERSON_ID, handle: "estudante", avatarObjectKey: null }],
      rateLimited: false
    })
  });
  const { api, dialog, input, searchHost, searchSubmit, documentValue, onChangedCalls } = setup({ fake });
  await api.open(COURSE_ID);
  clickAction(dialog, "open-grant");
  await settle();
  assert.match(dialog.innerHTML, /data-course-sharing-grant/u);
  assert.equal(searchSubmit.disabled, true);
  assert.equal(documentValue.focusMoves.at(-1).selector, "#course-sharing-access-handle");

  typeHandle(dialog, "e");
  assert.match(searchHost.innerHTML, /Digite pelo menos dois caracteres/u);
  assert.equal(fake.calls.search.length, 0);

  typeHandle(dialog, "@ES");
  assert.match(searchHost.innerHTML, /Buscando identificadores/u);
  await wait(280);
  assert.deepEqual(fake.calls.search, [{ courseId: COURSE_ID, options: { query: "es", limit: 10 } }]);
  assert.match(searchHost.innerHTML, /role="listbox"/u);
  assert.match(searchHost.innerHTML, /@estudante/u);
  assert.equal(input.attrs.get("aria-expanded"), "true");
  assert.equal(searchSubmit.disabled, true);

  submitGrant(dialog, "@estudante");
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  assert.match(searchHost.innerHTML, /Escolha uma pessoa entre os identificadores encontrados/u);

  clickAction(dialog, "select-access-person", { userId: PERSON_ID });
  assert.equal(input.value, "@estudante");
  assert.equal(searchSubmit.disabled, false);
  assert.equal(searchHost.innerHTML, "");

  submitGrant(dialog, "@estudante");
  assert.match(dialog.innerHTML, /role="alertdialog"/u);
  assert.match(dialog.innerHTML, /Conceder a @estudante acesso para estudo neste curso/u);
  assert.equal(fake.calls.grants.length, 0);

  clickAction(dialog, "cancel-action-confirmation");
  await settle();
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  assert.equal(fake.calls.grants.length, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector, "#course-sharing-grant-submit");

  submitGrant(dialog, "@estudante");
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.grants.length, 1);
  const [request] = fake.calls.grants;
  assert.match(request.requestId, UUID_PATTERN);
  assert.deepEqual({ ...request, requestId: "<uuid>" }, {
    requestId: "<uuid>",
    courseId: COURSE_ID,
    userId: PERSON_ID,
    handle: "estudante",
    canCopy: false,
    confirmed: true
  });
  assert.match(dialog.innerHTML, /Acesso concedido a @estudante/u);
  assert.match(dialog.innerHTML, /data-user-id="40000000-0000-4000-8000-000000000004"/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-grant>/u);
  assert.equal(onChangedCalls.length, 1);
  assert.equal(onChangedCalls[0].operation, "grant_access");
  assert.equal(onChangedCalls[0].courseId, COURSE_ID);
  assert.equal(onChangedCalls[0].course.title, "Fundamentos");
  api.destroy();
});

test("limite de concessões não vira sucesso e recuperação de concessão reutiliza o pedido", async () => {
  const limited = makeController({
    search: async () => ({
      items: [{ userId: PERSON_ID, handle: "estudante", avatarObjectKey: null }],
      rateLimited: false
    }),
    grant: async () => ({ changed: false, rateLimited: true })
  });
  const first = setup({ fake: limited });
  await first.api.open(COURSE_ID);
  clickAction(first.dialog, "open-grant");
  typeHandle(first.dialog, "es");
  await wait(280);
  clickAction(first.dialog, "select-access-person", { userId: PERSON_ID });
  submitGrant(first.dialog, "@estudante");
  clickAction(first.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(limited.calls.grants.length, 1);
  assert.match(first.dialog.innerHTML, /Limite de concessões atingido/u);
  assert.doesNotMatch(first.dialog.innerHTML, /Acesso concedido a/u);
  first.api.destroy();

  const recovered = makeController({
    search: async () => ({
      items: [{ userId: PERSON_ID, handle: "estudante", avatarObjectKey: null }],
      rateLimited: false
    }),
    grant: async (request, attempt, helpers) => {
      if (attempt === 1) {
        helpers.people = [accessPerson({ canCopy: request.canCopy })];
        throw Object.assign(new Error("Resposta perdida."), { code: "network_error" });
      }
      return { changed: true, idempotent: true };
    }
  });
  const second = setup({ fake: recovered });
  await second.api.open(COURSE_ID);
  clickAction(second.dialog, "open-grant");
  typeHandle(second.dialog, "es");
  await wait(280);
  clickAction(second.dialog, "select-access-person", { userId: PERSON_ID });
  submitGrant(second.dialog, "@estudante");
  clickAction(second.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(recovered.calls.grants.length, 1);
  assert.match(second.dialog.innerHTML, /Tente novamente para confirmar a mesma operação/u);
  assert.equal(second.api.handleBack(), true);
  assert.equal(second.dialog.open, true);

  submitGrant(second.dialog, "@estudante");
  clickAction(second.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(recovered.calls.grants.length, 2);
  assert.deepEqual(recovered.calls.grants[1], recovered.calls.grants[0]);
  assert.match(second.dialog.innerHTML, /Acesso concedido a @estudante/u);
  second.api.destroy();
});

test("revoga acesso somente após confirmação e preserva o estado pessoal", async () => {
  const fake = makeController({ people: [accessPerson()] });
  const { api, dialog, documentValue } = setup({ fake });
  await api.open(COURSE_ID);
  clickAction(dialog, "revoke-access", {
    userId: PERSON_ID, displayName: "@estudante"
  });
  assert.match(dialog.innerHTML, /Revogar o acesso de @estudante\? O estado pessoal de Estudo será preservado/u);
  assert.equal(fake.calls.revokes.length, 0);
  clickAction(dialog, "cancel-action-confirmation");
  await settle();
  assert.equal(fake.calls.revokes.length, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector,
    `[data-course-sharing-action="revoke-access"][data-user-id="${PERSON_ID}"]`);

  clickAction(dialog, "revoke-access", {
    userId: PERSON_ID, displayName: "@estudante"
  });
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.revokes.length, 1);
  const [request] = fake.calls.revokes;
  assert.match(request.requestId, UUID_PATTERN);
  assert.deepEqual({ ...request, requestId: "<uuid>" }, {
    requestId: "<uuid>", courseId: COURSE_ID, userId: PERSON_ID, confirmed: true
  });
  assert.match(dialog.innerHTML, /Acesso revogado; o estado pessoal foi preservado/u);
  assert.match(dialog.innerHTML, /Somente você tem acesso/u);
  assert.doesNotMatch(dialog.innerHTML, /@estudante/u);
  assert.equal(documentValue.focusMoves.at(-1).selector,
    '[data-course-sharing-action="open-grant"]');
  api.destroy();
});

test("permissão de cópia explica o alcance e alterna apenas o grant sem revogar estudo", async () => {
  const fake = makeController({
    course: courseDetail({ visibility: "public", publicFileAccess: "restricted" }),
    people: [accessPerson()]
  });
  const { api, dialog, documentValue } = setup({ fake });
  await api.open(COURSE_ID);
  assert.match(dialog.innerHTML, /Acesso ao Estudo não permite copiar ou editar o original/u);
  assert.match(dialog.innerHTML, /data-course-sharing-action="set-copy-permission"[^>]*aria-pressed="false"/u);
  assert.match(dialog.innerHTML, /aria-label="Permitir cópia para @estudante"/u);

  clickAction(dialog, "set-copy-permission", { userId: OWNER_ID });
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  assert.match(dialog.innerHTML, /curso privado independente/u);
  assert.match(dialog.innerHTML, /Cópias já criadas permanecem/u);
  assert.match(dialog.innerHTML, /aria-label="Permitir cópia"/u);
  const copySelector =
    `[data-course-sharing-action="set-copy-permission"][data-user-id="${PERSON_ID}"]`;
  assert.equal(pressEscape(dialog), true);
  await settle();
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  assert.equal(fake.calls.grants.length, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector, copySelector);

  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  clickBackdrop(dialog);
  await settle();
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  assert.equal(fake.calls.grants.length, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector, copySelector);

  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  clickAction(dialog, "cancel-action-confirmation");
  await settle();
  assert.equal(fake.calls.grants.length, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector, copySelector);

  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.grants.length, 1);
  assert.match(fake.calls.grants[0].requestId, UUID_PATTERN);
  assert.deepEqual({ ...fake.calls.grants[0], requestId: "<uuid>" }, {
    requestId: "<uuid>",
    courseId: COURSE_ID,
    userId: PERSON_ID,
    handle: "estudante",
    canCopy: true,
    confirmed: true
  });
  assert.match(dialog.innerHTML, /aria-pressed="true"/u);
  assert.match(dialog.innerHTML, /Estudo e cópia independente/u);
  assert.match(dialog.innerHTML, /Cópia permitida para @estudante/u);
  assert.equal(fake.calls.revokes.length, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector,
    `[data-course-sharing-action="set-copy-permission"][data-user-id="${PERSON_ID}"]`);

  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  assert.match(dialog.innerHTML, /continuará com acesso ao Estudo/u);
  assert.match(dialog.innerHTML, /Cópias independentes já criadas e seus arquivos permanecem/u);
  assert.match(dialog.innerHTML, /aria-label="Revogar permissão de cópia"/u);
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.grants.length, 2);
  assert.equal(fake.calls.grants[1].canCopy, false);
  assert.notEqual(fake.calls.grants[1].requestId, fake.calls.grants[0].requestId);
  assert.equal(fake.helpers.people[0].grantedAt, "2026-09-05T12:00:00Z");
  assert.equal(fake.calls.revokes.length, 0);
  assert.match(dialog.innerHTML, /aria-pressed="false"/u);
  assert.match(dialog.innerHTML, /Permissão de cópia revogada; o acesso ao Estudo de @estudante foi preservado/u);
  api.destroy();
});

test("recuperação de cópia conserva intenção original e pode ser encerrada com releitura", async () => {
  let rejectPending = null;
  const inFlight = makeController({
    people: [accessPerson()],
    grant: (request, attempt, helpers) => {
      if (attempt === 1) {
        return new Promise((resolve, reject) => {
          rejectPending = reject;
        });
      }
      helpers.people = [accessPerson({ canCopy: request.canCopy })];
      return Promise.resolve({ changed: true });
    }
  });
  const first = setup({ fake: inFlight });
  await first.api.open(COURSE_ID);
  clickAction(first.dialog, "set-copy-permission", { userId: PERSON_ID });
  clickAction(first.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(inFlight.calls.grants.length, 1);
  clickAction(first.dialog, "set-copy-permission", { userId: PERSON_ID });
  clickAction(first.dialog, "revoke-access", { userId: PERSON_ID, displayName: "@estudante" });
  clickAction(first.dialog, "open-grant");
  clickAction(first.dialog, "cancel-grant");
  assert.equal(inFlight.calls.grants.length, 1, "Escrita em andamento não pode ser reenviada.");
  assert.doesNotMatch(first.dialog.innerHTML, /data-course-sharing-grant>/u);
  assert.equal(first.api.handleBack(), true);
  assert.equal(first.dialog.open, true);
  rejectPending(Object.assign(new Error("Failed to fetch"), { code: "network_error" }));
  await settle();
  assert.match(first.dialog.innerHTML, /Confirmar permissão de cópia de @estudante/u);
  assert.match(first.dialog.innerHTML, /Use o botão de cópia da pessoa para confirmar o mesmo pedido/u);
  assert.match(first.dialog.innerHTML, /Encerrar recuperação da permissão de cópia/u);
  assert.equal(first.api.handleBack(), true);
  assert.equal(first.dialog.open, true);
  clickAction(first.dialog, "revoke-access", { userId: PERSON_ID, displayName: "@estudante" });
  clickAction(first.dialog, "open-grant");
  clickAction(first.dialog, "cancel-grant");
  clickAction(first.dialog, "set-copy-permission", { userId: OTHER_PERSON_ID });
  assert.equal(inFlight.calls.grants.length, 1);

  clickAction(first.dialog, "set-copy-permission", { userId: PERSON_ID });
  assert.match(first.dialog.innerHTML, /aria-label="Permitir cópia"/u);
  clickAction(first.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(inFlight.calls.grants.length, 2);
  assert.deepEqual(inFlight.calls.grants[1], inFlight.calls.grants[0]);
  assert.equal(inFlight.calls.grants[1].canCopy, true);
  assert.match(first.dialog.innerHTML, /aria-pressed="true"/u);
  assert.doesNotMatch(first.dialog.innerHTML, /Encerrar recuperação da permissão de cópia/u);
  first.api.destroy();

  const losing = makeController({
    people: [accessPerson()],
    grant: async (request, attempt, helpers) => {
      helpers.people = [accessPerson({ canCopy: request.canCopy })];
      throw Object.assign(new Error("Failed to fetch"), { code: "network_error" });
    }
  });
  const second = setup({ fake: losing });
  await second.api.open(COURSE_ID);
  clickAction(second.dialog, "set-copy-permission", { userId: PERSON_ID });
  clickAction(second.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(losing.calls.grants.length, 1);
  const readsBefore = losing.calls.listCourseAccess;
  clickAction(second.dialog, "cancel-copy-permission");
  assert.match(second.dialog.innerHTML, /não desfaz a permissão nem apaga cópias existentes/u);
  assert.match(second.dialog.innerHTML, /aria-label="Encerrar e reler"/u);
  clickAction(second.dialog, "cancel-action-confirmation");
  await settle();
  assert.equal(losing.calls.listCourseAccess, readsBefore);

  clickAction(second.dialog, "cancel-copy-permission");
  clickAction(second.dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(losing.calls.listCourseAccess, readsBefore + 1);
  assert.equal(losing.calls.grants.length, 1);
  assert.match(second.dialog.innerHTML, /aria-pressed="true"/u);
  assert.doesNotMatch(second.dialog.innerHTML, /Encerrar recuperação da permissão de cópia/u);
  clickAction(second.dialog, "set-copy-permission", { userId: PERSON_ID });
  assert.match(second.dialog.innerHTML, /Revogar a permissão de cópia/u);
  assert.equal(losing.calls.grants.length, 1);
  second.api.destroy();
});

test("recusa contrato substituído ou canCopy ausente", async () => {
  const cases = [
    { people: [(() => {
      const person = accessPerson();
      delete person.canCopy;
      return person;
    })()] },
    { people: [accessPerson({ canCopy: null })] },
    { people: [accessPerson({ canCopy: "true" })] },
    { contract: "aralearn.course-people.v2" }
  ];
  for (const options of cases) {
    const fake = makeController(options);
    const { api, dialog } = setup({ fake });
    assert.equal(await api.open(COURSE_ID), true);
    assert.match(dialog.innerHTML, /Pessoas indisponíveis/u);
    assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-action="set-copy-permission"/u);
    api.destroy();
  }
});

test("visibilidade confirma política, exceções e repete pedido idêntico após perda de resposta", async () => {
  const fake = makeController({
    visibility: async (request, attempt, helpers) => {
      if (attempt === 1) {
        throw Object.assign(new TypeError("Failed to fetch"), { code: "network_error" });
      }
      helpers.course = {
        ...helpers.course,
        visibility: request.visibility,
        publicFileAccess: request.publicFileAccess,
        revision: request.expectedRevision + 1
      };
      return { changed: true, courseRevision: helpers.course.revision };
    }
  });
  const { api, dialog, documentValue, onChangedCalls } = setup({ fake });
  await api.open(COURSE_ID);
  assert.match(dialog.innerHTML, /<option value="private" selected>Privado<\/option>/u);
  dialog.queryMap.set("[data-course-sharing-settings]", { open: true });

  changeVisibility(dialog, "public", { visibility: { value: "public" } });
  await settle();
  assert.match(dialog.innerHTML, /<details class="course-sharing-settings" data-course-sharing-settings open>/u);
  assert.match(dialog.innerHTML, /<option value="public" selected>Público<\/option>/u);
  assert.match(dialog.innerHTML, /name="publicFileAccess"/u);
  assert.match(dialog.innerHTML, /<option value="available" selected>Disponíveis para estudo<\/option>/u);
  assert.match(dialog.innerHTML, /As exceções de cada fonte continuam valendo\. Arquivos já abertos ou baixados não podem ser recolhidos/u);
  assert.equal(documentValue.focusMoves.at(-1).selector, "[data-course-sharing-visibility]");

  changeVisibility(dialog, "public", {
    visibility: { value: "public" }, publicFileAccess: { value: "restricted" }
  });
  await settle();
  assert.match(dialog.innerHTML, /<option value="restricted" selected>Restritos a pessoas autorizadas<\/option>/u);
  submitVisibility(dialog, { visibility: "public", publicFileAccess: "restricted" });
  assert.match(dialog.innerHTML, /restritos a pessoas autorizadas/u);
  assert.match(dialog.innerHTML, /respeitando as exceções de cada fonte/u);
  assert.match(dialog.innerHTML, /Observações e dados de autoria continuam privados/u);
  assert.match(dialog.innerHTML, /aria-label="Tornar público"/u);
  assert.equal(fake.calls.visibilities.length, 0);

  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.visibilities.length, 1);
  const [firstRequest] = fake.calls.visibilities;
  assert.match(firstRequest.requestId, UUID_PATTERN);
  assert.deepEqual({ ...firstRequest, requestId: "<uuid>" }, {
    requestId: "<uuid>",
    courseId: COURSE_ID,
    expectedRevision: 5,
    visibility: "public",
    publicFileAccess: "restricted",
    confirmed: true
  });
  assert.match(dialog.innerHTML, /Tente novamente para confirmar a mesma operação/u);
  assert.match(dialog.innerHTML, /data-course-sharing-action="cancel-pending-recovery"/u);
  assert.equal(api.handleBack(), true);
  assert.equal(dialog.open, true);

  submitVisibility(dialog, { visibility: "public", publicFileAccess: "restricted" });
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.visibilities.length, 2);
  assert.deepEqual(fake.calls.visibilities[1], fake.calls.visibilities[0]);
  assert.match(dialog.innerHTML, /Acesso ao curso atualizado/u);
  assert.match(dialog.innerHTML, /<option value="public" selected>Público<\/option>/u);
  assert.match(dialog.innerHTML, /<option value="restricted" selected>Restritos a pessoas autorizadas<\/option>/u);
  assert.doesNotMatch(dialog.innerHTML, /Encerrar recuperação/u);
  assert.equal(fake.calls.getCourse, 2);
  assert.equal(fake.calls.listCourseAccess, 2);
  assert.equal(onChangedCalls.length, 1);
  assert.equal(onChangedCalls[0].operation, "set_visibility");

  changeVisibility(dialog, "private", { visibility: { value: "private" } });
  await settle();
  submitVisibility(dialog, { visibility: "private" });
  assert.match(dialog.innerHTML, /Tornar este curso privado\?/u);
  assert.match(dialog.innerHTML, /Conteúdo já baixado não pode ser recolhido/u);
  assert.match(dialog.innerHTML, /aria-label="Tornar privado"/u);
  clickAction(dialog, "cancel-action-confirmation");
  await settle();
  assert.equal(fake.calls.visibilities.length, 2);
  api.destroy();
});

test("encerra recuperação de visibilidade com releitura sem reaplicar a escrita", async () => {
  const fake = makeController({
    visibility: async (request, attempt, helpers) => {
      helpers.course = {
        ...helpers.course,
        visibility: request.visibility,
        publicFileAccess: request.publicFileAccess,
        revision: request.expectedRevision + 1
      };
      throw Object.assign(new Error("Failed to fetch"), { code: "network_error" });
    }
  });
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  submitVisibility(dialog, { visibility: "public", publicFileAccess: "available" });
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.visibilities.length, 1);
  assert.match(dialog.innerHTML, /data-course-sharing-action="cancel-pending-recovery"/u);
  clickAction(dialog, "cancel-pending-recovery");
  assert.match(dialog.innerHTML, /Encerrar a recuperação deste pedido e reler os dados/u);
  clickAction(dialog, "confirm-action-confirmation");
  await settle();
  assert.equal(fake.calls.visibilities.length, 1);
  assert.equal(fake.calls.getCourse, 2);
  assert.equal(fake.calls.listCourseAccess, 2);
  assert.match(dialog.innerHTML, /<option value="public" selected>Público<\/option>/u);
  assert.match(dialog.innerHTML, /<option value="available" selected>Disponíveis para estudo<\/option>/u);
  assert.doesNotMatch(dialog.innerHTML, /Encerrar recuperação/u);
  api.destroy();
});

test("diálogo não depende da Autoria, mantém CSS sem cores literais e libera objetos de avatar", async () => {
  const [source, css] = await Promise.all([
    readFile(new URL("../../src/ui/CourseSharingDialog.js", import.meta.url), "utf8"),
    readFile(new URL("../../public/course-sharing.css", import.meta.url), "utf8")
  ]);
  assert.doesNotMatch(
    source,
    /CourseAuthoringSurface|courseAuthoringViewModel|courseAuthoringRoute|courseAuthoringConfirmation/u
  );
  assert.doesNotMatch(source, /globalThis\.confirm|confirmValue/u);
  assert.match(css, /\.course-sharing-dialog/u);
  assert.match(css, /\.course-sharing-person/u);
  assert.match(css, /\.course-sharing-confirm-dialog/u);
  assert.match(css, /var\(--tap\)/u);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu);

  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const created = [];
  const revoked = [];
  URL.createObjectURL = () => {
    const value = `blob:sharing-${created.length + 1}`;
    created.push(value);
    return value;
  };
  URL.revokeObjectURL = (value) => { revoked.push(value); };
  try {
    const fake = makeController({
      people: [accessPerson({ avatarObjectKey: `${PERSON_ID}/avatar.png` })],
      loadAvatar: async () => new Blob(["avatar"], { type: "image/png" })
    });
    const { api, dialog } = setup({ fake });
    await api.open(COURSE_ID);
    assert.deepEqual(created, ["blob:sharing-1"]);
    assert.match(dialog.innerHTML, /src="blob:sharing-1"/u);
    api.destroy();
    assert.deepEqual(revoked, ["blob:sharing-1"]);
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  }
});
