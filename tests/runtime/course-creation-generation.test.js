import test from "node:test";
import assert from "node:assert/strict";

import {
  createCourseCopyRequestIdentity,
  normalizeCourseCopyRequest,
  sameCourseCopyRequest
} from "../../src/domain/courseCopy.js";
import { CourseApiClient } from "../../src/supabase/CourseApiClient.js";
import { CourseController } from "../../src/supabase/CourseController.js";

const SOURCE = "10000000-0000-4000-8000-000000000001";
const TARGET = "20000000-0000-4000-8000-000000000002";
const ACTOR = "30000000-0000-4000-8000-000000000003";
const GENERATION = "40000000-0000-4000-8000-000000000004";
const OTHER_GENERATION = "50000000-0000-4000-8000-000000000005";

function copyRequest({
  now = 1788610000000,
  randomUUID = ACTOR,
  ...overrides
} = {}) {
  return {
    sourceCourseId: SOURCE,
    expectedSourceRevision: 7,
    title: "Cópia",
    confirmed: true,
    ...createCourseCopyRequestIdentity({ now, randomUUID: () => randomUUID }),
    ...overrides
  };
}

function copyReceipt(command, idempotent = false) {
  return {
    contract: "aralearn.course-copy.v1",
    sourceCourseId: SOURCE,
    sourceCourseRevision: 7,
    targetCourseId: TARGET,
    initialCourseRevision: 1,
    copiedAt: command.requestedAt,
    requestId: command.requestId,
    idempotent
  };
}

class MemoryStateStore {
  values = new Map();

  async getCache(key) {
    return this.values.has(key) ? structuredClone(this.values.get(key)) : null;
  }

  async putCache(key, value) {
    if (value == null) this.values.delete(key);
    else this.values.set(key, structuredClone(value));
  }

  async updateCache(key, updater) {
    const current = this.values.has(key) ? structuredClone(this.values.get(key)) : null;
    const next = updater(current);
    if (next == null) this.values.delete(key);
    else this.values.set(key, structuredClone(next));
    return next == null ? null : structuredClone(next);
  }

  async deleteCachePrefix(prefix) {
    for (const key of [...this.values.keys()]) {
      if (key.startsWith(prefix)) this.values.delete(key);
    }
  }
}

function clientWithFetch(fetchImpl) {
  const calls = [];
  const client = new CourseApiClient({
    projectUrl: "https://project.invalid",
    publishableKey: "publishable",
    authClient: { async getAccessToken() { return "synthetic-token"; } },
    fetchImpl: async (url, init) => {
      calls.push({
        url,
        method: init.method,
        body: init.body ? JSON.parse(init.body) : null,
        headers: new Headers(init.headers)
      });
      return fetchImpl(url, init);
    }
  });
  return { client, calls };
}

function jsonResponse(data) {
  return Response.json({ ok: true, requestId: null, data });
}

test("normalização da cópia preserva criação opcional e recusa valor inválido", () => {
  const base = copyRequest();
  const normalized = normalizeCourseCopyRequest(base);
  assert.deepEqual(normalized, base);
  assert.equal(Object.hasOwn(normalized, "creationGeneration"), false);

  const withGeneration = copyRequest({ creationGeneration: GENERATION });
  const preserved = normalizeCourseCopyRequest(withGeneration);
  assert.deepEqual(preserved, withGeneration);
  assert.equal(preserved.creationGeneration, GENERATION);
  assert.equal(sameCourseCopyRequest(preserved, withGeneration), true);
  assert.equal(sameCourseCopyRequest(
    preserved,
    { ...withGeneration, creationGeneration: OTHER_GENERATION }
  ), false);
  assert.equal(sameCourseCopyRequest(
    preserved,
    copyRequest({ now: 1788610001000, creationGeneration: GENERATION })
  ), false);

  for (const creationGeneration of [null, "", "not-a-uuid", 7]) {
    assert.throws(
      () => normalizeCourseCopyRequest({ ...base, creationGeneration }),
      /Geração de criação da cópia inválida/u
    );
  }
});

test("cliente consulta geração autenticada e devolve UUID ou null", async () => {
  let response = { generation: GENERATION };
  const { client, calls } = clientWithFetch(async () => jsonResponse(response));

  assert.equal(await client.getCourseCreationGeneration(), GENERATION);
  assert.match(
    calls[0].url,
    /\/functions\/v1\/aralearn-course-api\/v1\/course-creation$/u
  );
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].headers.get("Authorization"), "Bearer synthetic-token");
  assert.equal(calls[0].body, null);

  response = { generation: null };
  assert.equal(await client.getCourseCreationGeneration(), null);

  for (const bad of [{}, { generation: "not-a-uuid" }, { generation: GENERATION, extra: true }]) {
    response = bad;
    await assert.rejects(
      client.getCourseCreationGeneration(),
      /Geração de criação de Curso inválid/u
    );
  }
});

test("consulta de geração não repete leitura quando o dispositivo está offline", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: false },
    configurable: true
  });
  let requests = 0;
  try {
    const { client } = clientWithFetch(async () => {
      requests += 1;
      throw new TypeError("Failed to fetch");
    });
    client.setReadRecoveryEnabled(true);
    await assert.rejects(client.getCourseCreationGeneration(), /Failed to fetch/u);
    assert.equal(requests, 1);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
  }
});

test("criação e cópia enviam creationGeneration somente quando há UUID", async () => {
  const { client, calls } = clientWithFetch(async (url, init) => {
    const body = JSON.parse(init.body);
    return url.endsWith("/copies")
      ? jsonResponse(copyReceipt(body))
      : jsonResponse({ courseId: TARGET, revision: 1 });
  });

  await client.createCourse({
    requestId: ACTOR,
    title: "Curso",
    objective: "Objetivo",
    creationGeneration: GENERATION
  });
  assert.deepEqual(calls[0].body, {
    requestId: ACTOR,
    title: "Curso",
    objective: "Objetivo",
    creationGeneration: GENERATION
  });

  await client.createCourse({
    requestId: ACTOR,
    title: "Curso",
    objective: "Objetivo",
    creationGeneration: null
  });
  assert.deepEqual(calls[1].body, {
    requestId: ACTOR,
    title: "Curso",
    objective: "Objetivo"
  });

  await client.createCourse({ requestId: ACTOR, title: "Curso", objective: "Objetivo" });
  assert.equal(Object.hasOwn(calls[2].body, "creationGeneration"), false);

  const base = copyRequest();
  await client.copyCourse(base);
  assert.equal(Object.hasOwn(calls[3].body, "creationGeneration"), false);

  const withGeneration = { ...base, creationGeneration: GENERATION };
  await client.copyCourse(withGeneration);
  assert.deepEqual(calls[4].body, withGeneration);

  const before = calls.length;
  assert.throws(
    () => client.createCourse({
      requestId: ACTOR,
      title: "Curso",
      objective: "Objetivo",
      creationGeneration: "bad"
    }),
    /Geração de criação do Curso inválid/u
  );
  await assert.rejects(
    client.copyCourse({ ...base, creationGeneration: null }),
    /Geração de criação da cópia inválida/u
  );
  assert.equal(calls.length, before);
});

test("controlador expõe a consulta de geração e a encaminha à API", async () => {
  let calls = 0;
  const api = {
    listCourses() {},
    getCourse() {},
    async getCourseCreationGeneration() {
      calls += 1;
      return GENERATION;
    }
  };
  const controller = new CourseController({ api, store: new MemoryStateStore() });
  assert.equal(await controller.getCourseCreationGeneration(), GENERATION);
  assert.equal(calls, 1);

  const missing = new CourseController({
    api: { listCourses() {}, getCourse() {} },
    store: new MemoryStateStore()
  });
  await assert.rejects(
    missing.getCourseCreationGeneration(),
    /autorização de criação indisponível/u
  );
});

test("cópia persiste geração antes do envio e retomada não consulta nova geração", async () => {
  const store = new MemoryStateStore();
  const key = "course-copy.pending.v1:" + SOURCE;
  const sent = [];
  const dispatchedWith = [];
  let generationCalls = 0;
  let failFirst = true;
  const api = {
    listCourses() {},
    async getCourseCreationGeneration() {
      generationCalls += 1;
      throw new Error("Retomada não pode consultar geração.");
    },
    async copyCourse(command) {
      sent.push(structuredClone(command));
      dispatchedWith.push(await store.getCache(key));
      if (failFirst) {
        failFirst = false;
        throw Object.assign(new TypeError("Failed to fetch"), { code: "network_error" });
      }
      return copyReceipt(command, true);
    },
    async getCourse(id, options) {
      assert.equal(id, TARGET);
      assert.equal(options.ownerOnly, true);
      return {
        courseId: TARGET,
        ownership: "owned",
        canEdit: true,
        revision: 3,
        title: "Cópia"
      };
    }
  };

  const command = copyRequest({ creationGeneration: GENERATION });
  const controller = new CourseController({ api, store });
  await assert.rejects(controller.copyCourse(command), /Failed to fetch/u);
  assert.deepEqual(dispatchedWith[0], command);

  const reloaded = new CourseController({ api, store });
  const pending = await reloaded.loadPendingCourseCopy(SOURCE);
  assert.deepEqual(pending, command);

  const result = await reloaded.copyCourse(pending);
  assert.equal(generationCalls, 0);
  assert.deepEqual(sent, [command, command]);
  assert.deepEqual(dispatchedWith[1], command);
  assert.equal(result.course.courseId, TARGET);
  assert.equal(await reloaded.loadPendingCourseCopy(SOURCE), null);
});

test("pendência antiga sem geração é retomada fielmente sem nova consulta", async () => {
  const store = new MemoryStateStore();
  const key = "course-copy.pending.v1:" + SOURCE;
  const command = copyRequest();
  await store.putCache(key, command);
  let generationCalls = 0;
  const sent = [];
  const api = {
    listCourses() {},
    async getCourseCreationGeneration() {
      generationCalls += 1;
      return GENERATION;
    },
    async copyCourse(input) {
      sent.push(structuredClone(input));
      return copyReceipt(input, true);
    },
    async getCourse() {
      return {
        courseId: TARGET,
        ownership: "owned",
        canEdit: true,
        revision: 1,
        title: "Cópia"
      };
    }
  };
  const controller = new CourseController({ api, store });
  const pending = await controller.loadPendingCourseCopy(SOURCE);
  assert.equal(Object.hasOwn(pending, "creationGeneration"), false);
  await controller.copyCourse(pending);
  assert.equal(generationCalls, 0);
  assert.deepEqual(sent, [command]);
  assert.equal(await controller.loadPendingCourseCopy(SOURCE), null);
});

test("HTTP 410 limpa o pedido obsoleto e permite iniciar nova cópia", async () => {
  const store = new MemoryStateStore();
  const sent = [];
  let expire = true;
  const api = {
    listCourses() {},
    async copyCourse(command) {
      sent.push(structuredClone(command));
      if (expire) {
        throw Object.assign(new Error("Este pedido perdeu a validade."), {
          status: 410,
          code: "course_creation_expired"
        });
      }
      return copyReceipt(command);
    },
    async getCourse() {
      return {
        courseId: TARGET,
        ownership: "owned",
        canEdit: true,
        revision: 1,
        title: "Cópia nova"
      };
    }
  };
  const controller = new CourseController({ api, store });
  const obsolete = copyRequest({ creationGeneration: GENERATION });
  await assert.rejects(controller.copyCourse(obsolete), { status: 410 });
  assert.equal(await controller.loadPendingCourseCopy(SOURCE), null);

  expire = false;
  const fresh = copyRequest({
    now: 1788610001000,
    randomUUID: TARGET,
    creationGeneration: OTHER_GENERATION
  });
  const result = await controller.copyCourse(fresh);
  assert.equal(result.course.title, "Cópia nova");
  assert.equal(sent.length, 2);
  assert.equal(sent[0].requestId === sent[1].requestId, false);
  assert.equal(sent[1].creationGeneration, OTHER_GENERATION);
  assert.equal(await controller.loadPendingCourseCopy(SOURCE), null);
});

test("limpeza defensiva por 410 não apaga uma pendência mais nova", async () => {
  const store = new MemoryStateStore();
  const key = "course-copy.pending.v1:" + SOURCE;
  let rejectCopy;
  const api = {
    listCourses() {},
    copyCourse() {
      return new Promise((_resolve, reject) => { rejectCopy = reject; });
    },
    async getCourse() {
      throw new Error("Não deve reler o alvo.");
    }
  };
  const controller = new CourseController({ api, store });
  const obsolete = copyRequest({ creationGeneration: GENERATION });
  const inFlight = controller.copyCourse(obsolete);
  for (let attempt = 0; attempt < 20 && !rejectCopy; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.equal(typeof rejectCopy, "function");
  const newer = copyRequest({
    now: 1788610001000,
    randomUUID: TARGET,
    creationGeneration: OTHER_GENERATION
  });
  await store.putCache(key, newer);
  rejectCopy(Object.assign(new Error("Pedido expirou."), {
    status: 410,
    code: "course_creation_expired"
  }));
  await assert.rejects(inFlight, { status: 410 });
  assert.deepEqual(await controller.loadPendingCourseCopy(SOURCE), newer);
});
