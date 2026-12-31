import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  createCourseSharingDialog,
  summarizeCourseAccess
} from "../../src/ui/CourseSharingDialog.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const OTHER_COURSE_ID = "10000000-0000-4000-8000-000000000002";
const OWNER_ID = "30000000-0000-4000-8000-000000000003";
const PERSON_ID = "40000000-0000-4000-8000-000000000004";
const OTHER_PERSON_ID = "50000000-0000-4000-8000-000000000005";
const THIRD_PERSON_ID = "60000000-0000-4000-8000-000000000006";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function selectorKind(selector) {
  const action = /^\[data-course-sharing-action="([^"]+)"\](?:\[data-user-id="([^"]+)"\])?/u
    .exec(selector);
  if (action) return { action: action[1], userId: action[2] || "" };
  return {};
}

function matchesSelector(element, selector) {
  if (element.id && selector === "#" + element.id) return true;
  const action = selectorKind(selector);
  if (action.action) {
    return element.dataset?.courseSharingAction === action.action &&
      (!action.userId || element.dataset?.userId === action.userId);
  }
  const data = {
    "[data-course-sharing-filter]": "courseSharingFilter",
    "[data-course-sharing-visibility]": "courseSharingVisibility",
    "[data-course-sharing-file-access]": "courseSharingFileAccess",
    "[data-course-sharing-people-list]": "courseSharingPeopleList"
  }[selector];
  return Boolean(data && Object.hasOwn(element.dataset || {}, data));
}

function focusableNode(documentValue, selector) {
  const node = {
    insideDialog: true,
    selector,
    focusCalls: [],
    attrs: new Map(),
    dataset: {},
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
    },
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    matches(candidate) {
      return matchesSelector(this, candidate);
    },
    focus(options) {
      this.focusCalls.push(options);
      documentValue.activeElement = this;
      documentValue.focusMoves.push({ selector: this.selector || this.id, options });
    }
  };
  const action = selectorKind(selector);
  if (action.action) {
    node.dataset.courseSharingAction = action.action;
    if (action.userId) node.dataset.userId = action.userId;
  }
  if (selector.startsWith("#")) node.id = selector.slice(1);
  if (selector === "[data-course-sharing-filter]") node.dataset.courseSharingFilter = "";
  if (selector === "[data-course-sharing-visibility]") {
    node.dataset.courseSharingVisibility = "";
  }
  if (selector === "[data-course-sharing-file-access]") {
    node.dataset.courseSharingFileAccess = "";
  }
  if (selector === "[data-course-sharing-people-list]") {
    node.dataset.courseSharingPeopleList = "";
  }
  node.selectionStart = 0;
  node.selectionEnd = 0;
  node.setSelectionRange = (start, end) => {
    node.selectionStart = start;
    node.selectionEnd = end;
  };
  return node;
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
    this.insideDialog = true;
    this.removed = false;
    this.bodyNode = { scrollTop: 0 };
    this.listNode = { scrollTop: 0 };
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

  hasSelector(selector) {
    if (selector === ".course-sharing-body") return this.innerHTML.includes("course-sharing-body");
    if (selector === "[data-course-sharing-people-list]") {
      return this.innerHTML.includes("data-course-sharing-people-list");
    }
    if (selector.startsWith("#")) {
      return this.innerHTML.includes('id="' + selector.slice(1) + '"');
    }
    const action = selectorKind(selector);
    if (action.action) {
      const actionNeedle = 'data-course-sharing-action="' + action.action + '"';
      if (!this.innerHTML.includes(actionNeedle)) return false;
      if (action.userId) {
        return this.innerHTML.includes('data-user-id="' + action.userId + '"');
      }
      return true;
    }
    if (selector.startsWith("[data-course-sharing-")) {
      const name = selector.slice(1, -1);
      return this.innerHTML.includes(name);
    }
    return this.innerHTML.includes(selector);
  }

  querySelector(selector) {
    if (this.queryMap.has(selector)) return this.queryMap.get(selector);
    if (selector === ".course-sharing-body") {
      return this.innerHTML.includes("course-sharing-body") ? this.bodyNode : null;
    }
    if (selector === "[data-course-sharing-people-list]") {
      return this.innerHTML.includes("data-course-sharing-people-list")
        ? this.listNode : null;
    }
    if (!this.hasSelector(selector)) return null;
    return focusableNode(this.ownerDocument, selector);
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

function courseDetail(overrides = {}) {
  return {
    courseId: COURSE_ID,
    title: "Fundamentos",
    revision: 5,
    ownership: "owned",
    canEdit: true,
    visibility: "private",
    publicFileAccess: "restricted",
    ownerId: OWNER_ID,
    ...overrides
  };
}

function ownerPerson(overrides = {}) {
  return { userId: OWNER_ID, username: "proprietario", ...overrides };
}

function accessPerson(overrides = {}) {
  return { userId: PERSON_ID, username: "estudante", canCopy: false, ...overrides };
}

function otherPerson(overrides = {}) {
  return { userId: OTHER_PERSON_ID, username: "outra.pessoa", ...overrides };
}

function makeController({
  course = courseDetail(),
  owner = ownerPerson(),
  people = [],
  directory = null,
  pageSize = 10,
  peopleList = null,
  grant = null,
  revoke = null,
  visibility = null,
  getCourse = null,
  listAccess = null
} = {}) {
  let currentCourse = structuredClone(course);
  let currentOwner = structuredClone(owner);
  let currentPeople = structuredClone(people);
  const currentDirectory = structuredClone(directory || [
    currentOwner,
    accessPerson(),
    otherPerson()
  ]);
  const calls = {
    getCourse: 0,
    listCourseAccess: 0,
    peopleList: [],
    grants: [],
    revokes: [],
    visibilities: [],
    order: []
  };
  const helpers = {
    get course() { return currentCourse; },
    set course(value) { currentCourse = value; },
    get owner() { return currentOwner; },
    set owner(value) { currentOwner = value; },
    get people() { return currentPeople; },
    set people(value) { currentPeople = value; }
  };
  const controller = {
    async getCourse(courseId) {
      calls.getCourse += 1;
      calls.order.push("getCourse");
      if (getCourse) return getCourse(courseId, calls.getCourse, helpers);
      return structuredClone(currentCourse);
    },
    async listCourseAccess(courseId) {
      calls.listCourseAccess += 1;
      calls.order.push("listCourseAccess");
      if (listAccess) return listAccess(courseId, calls.listCourseAccess, helpers);
      return {
        contract: "aralearn.course-people.v3",
        courseId,
        owner: structuredClone(currentOwner),
        people: structuredClone(currentPeople)
      };
    },
    async listCourseAccessPeople(courseId, options) {
      calls.peopleList.push({ courseId, options: structuredClone(options) });
      calls.order.push("peopleList");
      if (peopleList) return peopleList(courseId, options, calls.peopleList.length, helpers);
      const query = String(options.query || "").toLowerCase();
      const filtered = currentDirectory.filter((person) =>
        person.username.toLowerCase().includes(query));
      const start = options.cursor == null ? 0 : Number(options.cursor);
      const slice = filtered.slice(start, start + pageSize);
      const next = start + pageSize < filtered.length ? String(start + pageSize) : null;
      return { people: structuredClone(slice), nextCursor: next };
    },
    async grantCourseAccess(request) {
      calls.grants.push(structuredClone(request));
      calls.order.push("grant");
      if (grant) return grant(request, calls.grants.length, helpers);
      const existing = currentPeople.find((person) => person.userId === request.userId);
      if (existing) existing.canCopy = request.canCopy;
      else {
        currentPeople.push({
          userId: request.userId,
          username: request.handle,
          canCopy: request.canCopy
        });
      }
      return { changed: true };
    },
    async revokeCourseAccess(request) {
      calls.revokes.push(structuredClone(request));
      calls.order.push("revoke");
      if (revoke) return revoke(request, calls.revokes.length, helpers);
      currentPeople = currentPeople.filter((person) => person.userId !== request.userId);
      return { changed: true };
    },
    async setCourseVisibility(request) {
      calls.visibilities.push(structuredClone(request));
      calls.order.push("visibility");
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
  return { controller, calls, helpers, directory: currentDirectory };
}

function setup({ fake = makeController(), onChanged = null } = {}) {
  const documentValue = new FakeDocument();
  const opener = focusableNode(documentValue, "#open-sharing");
  opener.id = "open-sharing";
  opener.insideDialog = false;
  opener.isConnected = true;
  documentValue.activeElement = opener;
  const root = new FakeRoot(documentValue);
  const onChangedCalls = [];
  const api = createCourseSharingDialog({
    root,
    controller: fake.controller,
    onChanged: onChanged || ((change) => onChangedCalls.push(change))
  });
  const dialog = root.childNodes[0];
  const filterNode = focusableNode(documentValue, "[data-course-sharing-filter]");
  dialog.queryMap.set("[data-course-sharing-filter]", filterNode);
  return { api, dialog, documentValue, opener, root, onChangedCalls, fake, filterNode };
}

function clickAction(dialog, action, dataset = {}) {
  const node = { dataset: { courseSharingAction: action, ...dataset } };
  dialog.dispatch("click", {
    preventDefault() {},
    target: {
      closest(selector) {
        return selector === "[data-course-sharing-action]" ? node : null;
      },
      matches() { return false; }
    }
  });
}

function changeSelect(dialog, selector, value) {
  dialog.dispatch("change", {
    target: {
      value,
      matches(candidate) { return candidate === selector; }
    }
  });
}

function typeFilter(dialog, value) {
  dialog.dispatch("input", {
    target: {
      value,
      matches(candidate) { return candidate === "[data-course-sharing-filter]"; }
    }
  });
}

const settle = async (rounds = 7) => {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

test("abre o painel único privado, fixa Você e valida dependências e permissão", async () => {
  assert.throws(() => createCourseSharingDialog({}), TypeError);
  const documentValue = new FakeDocument();
  const broken = makeController();
  delete broken.controller.listCourseAccessPeople;
  assert.throws(() => createCourseSharingDialog({
    root: new FakeRoot(documentValue), controller: broken.controller
  }), /listCourseAccessPeople/u);
  assert.throws(() => createCourseSharingDialog({
    root: new FakeRoot(documentValue), controller: makeController().controller,
    onChanged: "x"
  }), /Observador/u);

  const fake = makeController({ people: [accessPerson()] });
  const { api, dialog, opener, documentValue: doc, filterNode } = setup({ fake });
  assert.equal(dialog.getAttribute("aria-labelledby"), "course-sharing-title");
  assert.equal(dialog.getAttribute("aria-describedby"), "course-sharing-description");
  await assert.rejects(api.open("inválido"), TypeError);
  assert.equal(await api.open(COURSE_ID), true);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /<h2 id="course-sharing-title"[^>]*>Acesso ao curso<\/h2>/u);
  assert.doesNotMatch(dialog.innerHTML, /Compartilhar curso/u);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="private" checked(?: disabled)?><span>Privado<\/span>/u);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="public"(?: disabled)?><span>Público<\/span>/u);
  assert.doesNotMatch(dialog.innerHTML, /type="radio"[^>]*><span>Outro/u);
  assert.match(dialog.innerHTML, /data-course-sharing-file-access[^>]*disabled/u);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="restricted" checked(?: disabled)?><span>Restritos<\/span>/u);
  assert.match(dialog.innerHTML, /data-course-sharing-self/u);
  assert.match(dialog.innerHTML, /<strong>Você<\/strong>/u);
  const selfRow = /<article class="course-sharing-person is-owner"[\s\S]*?<\/article>/u
    .exec(dialog.innerHTML)?.[0] || "";
  assert.ok(selfRow);
  assert.doesNotMatch(selfRow, /data-course-sharing-action="(?:revoke-access|grant-access)"/u);
  assert.equal((dialog.innerHTML.match(new RegExp('data-course-sharing-row="' + PERSON_ID + '"', "gu")) || []).length, 1);
  assert.equal(fake.calls.listCourseAccess, 1);
  assert.equal(fake.calls.peopleList.length, 1);
  assert.deepEqual(fake.calls.peopleList[0], {
    courseId: COURSE_ID,
    options: { cursor: null, limit: 10, query: "" }
  });
  assert.equal(filterNode.disabled, undefined);
  assert.equal(doc.activeElement.selector || doc.activeElement.id,
    "#course-sharing-title");
  assert.equal(api.handleBack(), true);
  assert.equal(dialog.open, false);
  assert.equal(opener.focusCalls.length, 1);
  assert.equal(api.handleBack(), false);
  api.destroy();
  assert.equal(dialog.removed, true);

  const shared = makeController({ course: courseDetail({
    ownership: "shared", canEdit: false
  }) });
  const blocked = setup({ fake: shared });
  assert.equal(await blocked.api.open(COURSE_ID), true);
  assert.match(blocked.dialog.innerHTML, /Somente o proprietário/u);
  assert.doesNotMatch(blocked.dialog.innerHTML, /data-course-sharing-visibility/u);
  assert.equal(shared.calls.peopleList.length, 0);
  assert.equal(shared.calls.listCourseAccess, 0);
  blocked.api.destroy();
});

test("ações por conta disparam direto, confirmam por releitura e revogar/reconceder volta sem cópia", async () => {
  const fake = makeController({ people: [accessPerson({ canCopy: true })] });
  const { api, dialog, onChangedCalls, fake: fakeValue } = setup({ fake });
  await api.open(COURSE_ID);
  assert.match(dialog.innerHTML, /Estudo e cópia independente/u);
  assert.match(dialog.innerHTML, /aria-label="Retirar cópia de @estudante"/u);

  clickAction(dialog, "revoke-access", { userId: PERSON_ID });
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  assert.doesNotMatch(dialog.innerHTML, /<form/u);
  await settle();
  assert.equal(fake.calls.revokes.length, 1);
  const [revokeRequest] = fake.calls.revokes;
  assert.match(revokeRequest.requestId, UUID_PATTERN);
  assert.deepEqual({ ...revokeRequest, requestId: "<uuid>" }, {
    requestId: "<uuid>", courseId: COURSE_ID, userId: PERSON_ID, confirmed: true
  });
  assert.equal(fake.calls.listCourseAccess, 2);
  assert.match(dialog.innerHTML, /Acesso revogado; o estado pessoal foi preservado/u);
  assert.match(dialog.innerHTML, /@estudante/u);
  assert.match(dialog.innerHTML, new RegExp('data-course-sharing-action="grant-access" data-user-id="' + PERSON_ID + '"', "u"));
  assert.equal(onChangedCalls.at(-1).operation, "revoke_access");

  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 1);
  assert.deepEqual({ ...fake.calls.grants[0], requestId: "<uuid>" }, {
    requestId: "<uuid>",
    courseId: COURSE_ID,
    userId: PERSON_ID,
    handle: "estudante",
    canCopy: false,
    confirmed: true
  });
  assert.match(dialog.innerHTML, /aria-pressed="false"/u);
  assert.match(dialog.innerHTML, /aria-label="Permitir cópia para @estudante"/u);
  assert.equal(onChangedCalls.at(-1).operation, "grant_access");

  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 1, "Não duplica concessão já confirmada.");
  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 2);
  assert.equal(fake.calls.grants[1].canCopy, true);
  assert.match(dialog.innerHTML, /aria-pressed="true"/u);
  assert.match(dialog.innerHTML, /Estudo e cópia independente/u);
  assert.equal(onChangedCalls.at(-1).operation, "set_copy_permission");

  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 3);
  assert.equal(fake.calls.grants[2].canCopy, false);
  assert.match(dialog.innerHTML, /aria-pressed="false"/u);
  assert.match(dialog.innerHTML, /Cópia retirada de @estudante/u);
  assert.equal(fakeValue.calls.revokes.length, 1);
  api.destroy();
});

test("visibilidade e arquivos disparam direto, preservam política e suspendem gestão em público", async () => {
  const fake = makeController();
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  const peopleCalls = fake.calls.peopleList.length;
  changeSelect(dialog, "[data-course-sharing-visibility]", "public");
  assert.doesNotMatch(dialog.innerHTML, /role="alertdialog"/u);
  await settle();
  assert.equal(fake.calls.visibilities.length, 1);
  assert.match(fake.calls.visibilities[0].requestId, UUID_PATTERN);
  assert.deepEqual({ ...fake.calls.visibilities[0], requestId: "<uuid>" }, {
    requestId: "<uuid>",
    courseId: COURSE_ID,
    expectedRevision: 5,
    visibility: "public",
    publicFileAccess: "restricted",
    confirmed: true
  });
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="public" checked(?: disabled)?><span>Público<\/span>/u);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="restricted" checked(?: disabled)?><span>Restritos<\/span>/u);
  assert.match(dialog.innerHTML, /role="radiogroup" aria-label="Arquivos para visitantes">/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-file-access[^>]*disabled/u);
  assert.match(dialog.innerHTML, /data-course-sharing-public-note/u);
  assert.match(dialog.innerHTML, /gestão individual fica suspensa/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-action="grant-access"/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-action="set-copy-permission"/u);
  assert.equal(fake.calls.peopleList.length, peopleCalls);
  assert.equal(fake.calls.getCourse, 2);
  assert.match(dialog.innerHTML, /Acesso ao curso atualizado/u);

  changeSelect(dialog, "[data-course-sharing-file-access]", "available");
  await settle();
  assert.equal(fake.calls.visibilities.length, 2);
  assert.deepEqual({ ...fake.calls.visibilities[1], requestId: "<uuid>" }, {
    requestId: "<uuid>",
    courseId: COURSE_ID,
    expectedRevision: 6,
    visibility: "public",
    publicFileAccess: "available",
    confirmed: true
  });
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="available" checked(?: disabled)?><span>Disponíveis<\/span>/u);

  changeSelect(dialog, "[data-course-sharing-visibility]", "private");
  await settle();
  assert.equal(fake.calls.visibilities.length, 3);
  assert.equal(fake.calls.visibilities[2].visibility, "private");
  assert.equal(fake.calls.visibilities[2].publicFileAccess, "available");
  assert.equal(fake.calls.visibilities[2].expectedRevision, 7);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="private" checked(?: disabled)?><span>Privado<\/span>/u);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="available" checked(?: disabled)?><span>Disponíveis<\/span>/u);
  assert.match(dialog.innerHTML, /data-course-sharing-file-access[^>]*disabled/u);
  assert.equal(fake.calls.peopleList.length, peopleCalls + 1);
  assert.match(dialog.innerHTML, /data-course-sharing-action="grant-access"/u);
  api.destroy();
});

test("curso público não consulta pessoas nem mostra ações individuais e preserva política", async () => {
  const fake = makeController({
    course: courseDetail({ visibility: "public", publicFileAccess: "available" }),
    people: [accessPerson({ canCopy: true })]
  });
  const { api, dialog } = setup({ fake });
  assert.equal(await api.open(COURSE_ID), true);
  assert.equal(fake.calls.listCourseAccess, 0);
  assert.equal(fake.calls.peopleList.length, 0);
  assert.match(dialog.innerHTML, /data-course-sharing-public-note/u);
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="available" checked(?: disabled)?><span>Disponíveis<\/span>/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-action="revoke-access"/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-filter/u);
  changeSelect(dialog, "[data-course-sharing-file-access]", "restricted");
  await settle();
  assert.equal(fake.calls.visibilities.length, 1);
  assert.equal(fake.calls.visibilities[0].publicFileAccess, "restricted");
  assert.equal(fake.calls.visibilities[0].expectedRevision, 5);
  assert.equal(fake.calls.listCourseAccess, 0);
  api.destroy();
});

test("pagina por gesto preservando rolagem e foco e não duplica pessoas entre páginas", async () => {
  const directory = [ownerPerson()];
  for (let index = 1; index <= 11; index += 1) {
    directory.push({
      userId: "70000000-0000-4000-8000-" + String(index).padStart(12, "0"),
      username: "pessoa" + String(index).padStart(2, "0")
    });
  }
  const fake = makeController({ directory, pageSize: 10 });
  const { api, dialog, documentValue } = setup({ fake });
  await api.open(COURSE_ID);
  assert.equal(fake.calls.peopleList.length, 1);
  assert.match(dialog.innerHTML, /pessoa09/u);
  assert.match(dialog.innerHTML, /data-course-sharing-action="load-more-people"/u);
  dialog.listNode.scrollTop = 84;
  focusableNode(documentValue, '[data-course-sharing-action="load-more-people"]').focus();

  clickAction(dialog, "load-more-people");
  await settle();
  assert.equal(fake.calls.peopleList.length, 2);
  assert.deepEqual(fake.calls.peopleList[1].options, {
    cursor: "10", limit: 10, query: ""
  });
  assert.match(dialog.innerHTML, /pessoa10/u);
  assert.match(dialog.innerHTML, /pessoa11/u);
  assert.equal(dialog.listNode.scrollTop, 84);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-action="load-more-people"/u);
  assert.ok(documentValue.focusMoves.length > 0);
  const lastFocus = documentValue.focusMoves.at(-1).selector;
  assert.match(lastFocus, /data-course-sharing-action="(?:grant-access|set-copy-permission)"/u);
  api.destroy();
});

test("filtra pelo servidor após gesto, preserva foco e ignora resposta obsoleta de filtro", async () => {
  let resolveOld = null;
  const fake = makeController({
    peopleList: async (courseId, options) => {
      if (options.query === "") {
        return { people: [ownerPerson(), accessPerson(), otherPerson()], nextCursor: null };
      }
      if (options.query === "es") {
        return new Promise((resolve) => { resolveOld = resolve; });
      }
      return { people: [otherPerson()], nextCursor: null };
    }
  });
  const { api, dialog, filterNode, documentValue } = setup({ fake });
  await api.open(COURSE_ID);
  assert.equal(fake.calls.peopleList.length, 1);
  dialog.listNode.scrollTop = 64;
  filterNode.focus();
  typeFilter(dialog, "@ES");
  await settle(2);
  assert.equal(dialog.listNode.scrollTop, 0);
  assert.equal(documentValue.focusMoves.at(-1).selector, "[data-course-sharing-filter]");
  await wait(280);
  assert.equal(fake.calls.peopleList.length, 2);
  assert.deepEqual(fake.calls.peopleList[1].options, {
    cursor: null, limit: 10, query: "es"
  });
  typeFilter(dialog, "ou");
  await wait(280);
  await settle();
  assert.equal(fake.calls.peopleList.length, 3);
  assert.deepEqual(fake.calls.peopleList[2].options, {
    cursor: null, limit: 10, query: "ou"
  });
  assert.match(dialog.innerHTML, /@outra\.pessoa/u);
  assert.doesNotMatch(dialog.innerHTML, /@estudante/u);
  resolveOld({ people: [accessPerson()], nextCursor: "antigo" });
  await settle();
  assert.doesNotMatch(dialog.innerHTML, /@estudante/u);
  assert.doesNotMatch(dialog.innerHTML, /Carregar mais pessoas/u);
  assert.equal(documentValue.focusMoves.at(-1).selector, "[data-course-sharing-filter]");
  api.destroy();
});

test("ignora resposta de pessoas que chega depois de mudar o modo", async () => {
  let pendingResolve = null;
  let listCall = 0;
  const fake = makeController({
    peopleList: async () => {
      listCall += 1;
      if (listCall === 1) {
        return { people: [ownerPerson(), otherPerson()], nextCursor: null };
      }
      return new Promise((resolve) => { pendingResolve = resolve; });
    }
  });
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  assert.equal(listCall, 1);
  changeSelect(dialog, "[data-course-sharing-visibility]", "public");
  await settle();
  assert.match(dialog.innerHTML, /data-course-sharing-public-note/u);
  changeSelect(dialog, "[data-course-sharing-visibility]", "private");
  await settle();
  assert.equal(listCall, 2);
  changeSelect(dialog, "[data-course-sharing-visibility]", "public");
  await settle();
  pendingResolve({
    people: [{
      userId: THIRD_PERSON_ID,
      username: "fantasma"
    }],
    nextCursor: null
  });
  await settle();
  assert.match(dialog.innerHTML, /data-course-sharing-public-note/u);
  assert.doesNotMatch(dialog.innerHTML, /@fantasma/u);
  api.destroy();
});

test("serializa gestos rápidos e ação inversa sem enviar a segunda escrita antes da primeira", async () => {
  let resolveRevoke = null;
  const fake = makeController({
    people: [accessPerson({ canCopy: true })],
    revoke: (request, attempt, helpers) => new Promise((resolve) => {
      resolveRevoke = () => {
        helpers.people = [];
        resolve({ changed: true });
      };
    })
  });
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  clickAction(dialog, "revoke-access", { userId: PERSON_ID });
  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle(2);
  assert.equal(fake.calls.revokes.length, 1);
  assert.equal(fake.calls.grants.length, 0);
  assert.match(dialog.innerHTML, /data-course-sharing-pending/u);
  assert.match(dialog.innerHTML, /aguardando envio em sequência/u);
  resolveRevoke();
  await settle(12);
  assert.equal(fake.calls.revokes.length, 1);
  assert.equal(fake.calls.grants.length, 1);
  assert.equal(fake.calls.grants[0].canCopy, false);
  assert.equal(fake.calls.grants[0].handle, "estudante");
  assert.ok(fake.calls.order.indexOf("revoke") < fake.calls.order.indexOf("grant"));
  assert.match(dialog.innerHTML, /Acesso concedido a @estudante/u);
  api.destroy();
});

test("serializa alternância pública/privada rápida usando revisão relida entre os pedidos", async () => {
  let resolvePublic = null;
  const fake = makeController({
    visibility: (request, attempt, helpers) => {
      if (attempt === 1) {
        return new Promise((resolve) => {
          resolvePublic = () => {
            helpers.course = {
              ...helpers.course,
              visibility: request.visibility,
              publicFileAccess: request.publicFileAccess,
              revision: request.expectedRevision + 1
            };
            resolve({ changed: true, courseRevision: helpers.course.revision });
          };
        });
      }
      helpers.course = {
        ...helpers.course,
        visibility: request.visibility,
        publicFileAccess: request.publicFileAccess,
        revision: request.expectedRevision + 1
      };
      return Promise.resolve({ changed: true, courseRevision: helpers.course.revision });
    }
  });
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  changeSelect(dialog, "[data-course-sharing-visibility]", "public");
  changeSelect(dialog, "[data-course-sharing-visibility]", "private");
  await settle(2);
  assert.equal(fake.calls.visibilities.length, 1);
  resolvePublic();
  await settle(12);
  assert.equal(fake.calls.visibilities.length, 2);
  assert.equal(fake.calls.visibilities[1].visibility, "private");
  assert.equal(fake.calls.visibilities[1].expectedRevision, 6);
  assert.equal(fake.calls.visibilities[1].publicFileAccess, "restricted");
  assert.match(dialog.innerHTML, /type="radio"[^>]*value="private" checked(?: disabled)?><span>Privado<\/span>/u);
  api.destroy();
});

test("falha ambígua permanece pendente e distinta da falha, confirma por releitura e não reenvia se aplicada", async () => {
  const fake = makeController({
    grant: async () => {
      throw Object.assign(new Error("Failed to fetch"), { code: "network_error" });
    }
  });
  const { api, dialog, onChangedCalls } = setup({ fake });
  await api.open(COURSE_ID);
  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 1);
  assert.match(dialog.innerHTML, /data-course-sharing-pending/u);
  assert.match(dialog.innerHTML, /Alteração pendente de confirmação/u);
  assert.match(dialog.innerHTML, /data-course-sharing-failure[^>]*>[\s\S]*role="alert"|role="alert" data-course-sharing-failure/u);
  assert.match(dialog.innerHTML, /Falha na alteração/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-notice/u);
  assert.equal(onChangedCalls.length, 0);
  assert.match(dialog.innerHTML, /data-course-sharing-action="confirm-pending"/u);

  fake.helpers.people = [accessPerson({ canCopy: false })];
  clickAction(dialog, "confirm-pending");
  await settle(12);
  assert.equal(fake.calls.grants.length, 1, "Não reenvia depois de confirmar que já foi aplicada.");
  assert.equal(onChangedCalls.length, 1);
  assert.match(dialog.innerHTML, /Acesso concedido a @estudante/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-pending/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-failure/u);
  api.destroy();
});

test("pendência não aplicada só repete depois da releitura e reutiliza o mesmo pedido", async () => {
  const fake = makeController({
    grant: async (request, attempt, helpers) => {
      if (attempt === 1) {
        throw Object.assign(new Error("Failed to fetch"), { code: "network_error" });
      }
      helpers.people = [accessPerson({ canCopy: request.canCopy })];
      return { changed: true, idempotent: true };
    }
  });
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.match(dialog.innerHTML, /Alteração pendente de confirmação/u);
  const originalRead = fake.controller.listCourseAccess;
  fake.controller.listCourseAccess = async () => {
    throw Object.assign(new Error("Failed to fetch"), { code: "network_error" });
  };
  clickAction(dialog, "confirm-pending");
  await settle(8);
  assert.equal(fake.calls.grants.length, 1);
  assert.match(dialog.innerHTML, /Alteração pendente de confirmação/u);
  fake.controller.listCourseAccess = originalRead;

  clickAction(dialog, "confirm-pending");
  await settle(15);
  assert.equal(fake.calls.grants.length, 2);
  assert.deepEqual(fake.calls.grants[1], fake.calls.grants[0]);
  assert.match(dialog.innerHTML, /Acesso concedido a @estudante/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-pending/u);
  api.destroy();
});

test("falha definitiva e limite não viram sucesso nem pendência, e releitura falha mantém pendência", async () => {
  const forbidden = makeController({
    grant: async () => {
      throw Object.assign(new Error("Forbidden"), { status: 403, code: "forbidden" });
    }
  });
  const first = setup({ fake: forbidden });
  await first.api.open(COURSE_ID);
  clickAction(first.dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(forbidden.calls.grants.length, 1);
  assert.match(first.dialog.innerHTML, /data-course-sharing-failure/u);
  assert.doesNotMatch(first.dialog.innerHTML, /data-course-sharing-pending/u);
  assert.doesNotMatch(first.dialog.innerHTML, /Acesso concedido/u);
  assert.equal(first.onChangedCalls.length, 0);
  first.api.destroy();

  const limited = makeController({
    grant: async () => ({ changed: false, rateLimited: true })
  });
  const second = setup({ fake: limited });
  await second.api.open(COURSE_ID);
  clickAction(second.dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.match(second.dialog.innerHTML, /Limite de concessões atingido/u);
  assert.doesNotMatch(second.dialog.innerHTML, /data-course-sharing-pending/u);
  assert.equal(second.onChangedCalls.length, 0);
  second.api.destroy();

  let failRead = false;
  const reconcileLate = makeController({
    grant: async (request, attempt, helpers) => {
      helpers.people = [accessPerson({ canCopy: request.canCopy })];
      return { changed: true };
    },
    listAccess: async (courseId, attempt, helpers) => {
      if (failRead) throw Object.assign(new Error("Failed to fetch"), { code: "network_error" });
      return {
        contract: "aralearn.course-people.v3",
        courseId,
        owner: helpers.owner,
        people: helpers.people
      };
    }
  });
  const third = setup({ fake: reconcileLate });
  await third.api.open(COURSE_ID);
  failRead = true;
  clickAction(third.dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(reconcileLate.calls.grants.length, 1);
  assert.match(third.dialog.innerHTML, /data-course-sharing-pending/u);
  assert.match(third.dialog.innerHTML, /data-course-sharing-failure/u);
  assert.doesNotMatch(third.dialog.innerHTML, /data-course-sharing-notice/u);
  assert.equal(third.onChangedCalls.length, 0);
  failRead = false;
  clickAction(third.dialog, "confirm-pending");
  await settle(12);
  assert.equal(reconcileLate.calls.grants.length, 1);
  assert.match(third.dialog.innerHTML, /Acesso concedido a @estudante/u);
  assert.doesNotMatch(third.dialog.innerHTML, /data-course-sharing-pending/u);
  assert.equal(third.onChangedCalls.length, 1);
  third.api.destroy();
});

test("ignora resposta obsoleta depois de trocar o curso", async () => {
  let resolveOld = null;
  const a = courseDetail();
  const b = courseDetail({ courseId: OTHER_COURSE_ID, title: "Outro curso" });
  const fake = makeController({
    getCourse: async (courseId) => structuredClone(courseId === OTHER_COURSE_ID ? b : a),
    grant: async () => new Promise((resolve) => { resolveOld = resolve; })
  });
  const { api, dialog, onChangedCalls } = setup({ fake });
  await api.open(COURSE_ID);
  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle(2);
  assert.equal(fake.calls.grants.length, 1);
  await api.open(OTHER_COURSE_ID);
  assert.match(dialog.innerHTML, /Outro curso/u);
  assert.equal(fake.calls.grants.length, 1);
  resolveOld({ changed: true });
  await settle();
  assert.equal(onChangedCalls.length, 0);
  assert.match(dialog.innerHTML, /Outro curso/u);
  assert.doesNotMatch(dialog.innerHTML, /Acesso concedido a @estudante/u);
  assert.doesNotMatch(dialog.innerHTML, /data-course-sharing-pending/u);
  api.destroy();
});

test("resume acesso pelo titular uma vez e IDs confirmados únicos, ou nulo se incompleto/público", () => {
  assert.deepEqual(summarizeCourseAccess(null), { count: null, visibility: null });
  assert.deepEqual(summarizeCourseAccess({ visibility: "public", ownerId: OWNER_ID,
    people: [{ userId: PERSON_ID, canCopy: true }] }),
  { count: null, visibility: "public" });
  assert.deepEqual(summarizeCourseAccess({
    visibility: "private",
    owner: { userId: OWNER_ID },
    people: [
      { userId: OWNER_ID, canCopy: false },
      { userId: PERSON_ID, canCopy: false },
      { userId: PERSON_ID, canCopy: true },
      { userId: OTHER_PERSON_ID, canCopy: true },
      { userId: THIRD_PERSON_ID, canCopy: false, pending: true }
    ]
  }), { count: 3, visibility: "private" });
  assert.deepEqual(summarizeCourseAccess({
    visibility: "private",
    ownerId: OWNER_ID,
    confirmedStudyUserIds: [OWNER_ID, PERSON_ID, PERSON_ID, OTHER_PERSON_ID]
  }), { count: 3, visibility: "private" });
  for (const incomplete of [
    { visibility: "private", ownerId: OWNER_ID, people: [], nextCursor: "c2" },
    { visibility: "private", ownerId: OWNER_ID, people: [], complete: false },
    { visibility: "private", ownerId: OWNER_ID, people: [], loading: true },
    { visibility: "private", ownerId: OWNER_ID, people: [], peopleFailure: "erro" },
    { visibility: "private", ownerId: OWNER_ID, people: [], pendingCommands: [{}] }
  ]) {
    assert.deepEqual(summarizeCourseAccess(incomplete),
      { count: null, visibility: "private" });
  }
  assert.deepEqual(summarizeCourseAccess({
    visibility: "private",
    ownerId: OWNER_ID,
    directory: true,
    people: [{ userId: PERSON_ID, username: "sem.confirmacao" }]
  }), { count: 1, visibility: "private" });
});

test("painel mantém integração pública, sem confirmação/formulário e CSS centralizado sem cores literais", async () => {
  const [source, css] = await Promise.all([
    readFile(new URL("../../src/ui/CourseSharingDialog.js", import.meta.url), "utf8"),
    readFile(new URL("../../public/course-sharing.css", import.meta.url), "utf8")
  ]);
  assert.match(source, /export function createCourseSharingDialog/u);
  assert.match(source, /export function summarizeCourseAccess/u);
  assert.match(source, /return Object\.freeze\(\{ open, handleBack, destroy \}\);/u);
  assert.doesNotMatch(source, /CourseAuthoringSurface|courseAuthoringViewModel/u);
  assert.doesNotMatch(source, /globalThis\.confirm|role="alertdialog"|data-course-sharing-confirm/u);
  assert.doesNotMatch(source, /<form/u);
  assert.match(css, /dialog\.course-sharing-dialog/u);
  assert.match(css, /inset:/u);
  assert.match(css, /margin: auto;/u);
  assert.match(css, /\.course-sharing-people-scroll/u);
  assert.match(css, /overflow-y: auto;/u);
  assert.match(css, /var\(--tap\)/u);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu);
  assert.equal(typeof createCourseSharingDialog, "function");
});

test("sem listCourseAccess aplica a concessão localmente após reler a listagem sem metadados", async () => {
  const fake = makeController({ directory: [ownerPerson(), { userId: PERSON_ID, username: "estudante" }, otherPerson()] });
  delete fake.controller.listCourseAccess;
  const { api, dialog } = setup({ fake });
  await api.open(COURSE_ID);
  assert.match(dialog.innerHTML, /data-course-sharing-action="grant-access"/u);
  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 1);
  assert.match(dialog.innerHTML, /Acesso concedido a @estudante/u);
  assert.match(dialog.innerHTML, /aria-pressed="false"/u);
  clickAction(dialog, "set-copy-permission", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 2);
  assert.equal(fake.calls.grants[1].canCopy, true);
  assert.match(dialog.innerHTML, /aria-pressed="true"/u);
  clickAction(dialog, "revoke-access", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.revokes.length, 1);
  assert.doesNotMatch(dialog.innerHTML, /aria-pressed="true"/u);
  clickAction(dialog, "grant-access", { userId: PERSON_ID });
  await settle();
  assert.equal(fake.calls.grants.length, 3);
  assert.equal(fake.calls.grants[2].canCopy, false);
  api.destroy();
});
