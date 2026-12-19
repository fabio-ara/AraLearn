import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { CourseLocalStore, COURSE_LOCAL_DATABASE_PREFIX } from "../../src/persistence/CourseLocalStore.js";
import { CourseController } from "../../src/supabase/CourseController.js";
import {
  STUDY_DRAFT_RECOVERY_CACHE_KEY,
  STUDY_DRAFT_RECOVERY_CONTRACT,
  readStudyDraftRecoveries,
  serializeStudyDraftSnapshot
} from "../../src/persistence/studyDraftRecovery.js";

const USER = "10000000-0000-4000-8000-000000000001";
const OTHER_COURSE = "20000000-0000-4000-8000-000000000002";
const NAME = `${COURSE_LOCAL_DATABASE_PREFIX}-${USER}`;
const PREVIOUS_KEYS = ["course.v1.study-draft-recovery", "aralearn.personal-course-copy-edit-pending.v1"];

function draft(requestId, sourceCourseId = USER) {
  return {
    sourceCourseId,
    requestId,
    studyUnit: { title: `Texto ${requestId}`, unknown: { preserve: "Integral" } },
    sourceSelection: { courseId: sourceCourseId, studyUnitId: "unit-a" },
    extra: [1, 2, 3]
  };
}

function currentEntry(recoveryId, originalSnapshot, fields = {}) {
  return {
    recoveryId,
    sourceCourseId: null,
    requestId: null,
    command: null,
    studyUnit: null,
    targetId: null,
    originalSnapshot,
    ...fields
  };
}

async function rawDatabase(indexedDb, version, rows) {
  await new Promise((resolve, reject) => {
    const request = indexedDb.open(NAME, version);
    request.onupgradeneeded = () => request.result.createObjectStore("course_cache", { keyPath: "key" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction("course_cache", "readwrite");
      for (const [key, value] of rows) transaction.objectStore("course_cache").put({ key, value });
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onabort = () => reject(transaction.error);
    };
  });
}

async function readRows(indexedDb, version) {
  return new Promise((resolve, reject) => {
    const request = indexedDb.open(NAME, version);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction("course_cache", "readonly")
        .objectStore("course_cache").getAll();
      read.onsuccess = () => {
        const rows = read.result;
        database.close();
        resolve(rows);
      };
      read.onerror = () => {
        database.close();
        reject(read.error);
      };
    };
  });
}

async function currentStore(t, entries = []) {
  const indexedDb = new IDBFactory();
  await rawDatabase(indexedDb, 4, entries.length ? [[STUDY_DRAFT_RECOVERY_CACHE_KEY, {
    contract: STUDY_DRAFT_RECOVERY_CONTRACT,
    entries
  }]] : []);
  const store = await CourseLocalStore.open(indexedDb, { userId: USER });
  t.after(() => store.close());
  const calls = [];
  const controller = new CourseController({
    store,
    api: {
      listCourses: async () => ({}),
      getCourse: async () => ({}),
      recoverOwnedCourseCopy: async (input) => {
        calls.push(input);
        return { status: "confirmed" };
      }
    }
  });
  return { store, indexedDb, controller, calls };
}

test("instalação nova mantém coleção de recuperação ausente sem migrar chaves antigas", async (t) => {
  const fresh = await CourseLocalStore.open(new IDBFactory(), { userId: USER });
  t.after(() => fresh.close());
  assert.equal(fresh.database.version, 4);
  assert.equal(await fresh.getCache(STUDY_DRAFT_RECOVERY_CACHE_KEY), null);
  assert.equal(typeof fresh.moveCacheValue, "undefined");
});

test("banco anterior com rascunhos legados é recusado sem apagar nenhuma chave", async () => {
  const indexedDb = new IDBFactory();
  const rows = PREVIOUS_KEYS.map((key, index) => [key, draft(index ? "two" : "one", index ? OTHER_COURSE : USER)]);
  rows.push(["course.v1.header:useful", { revision: 9 }]);
  await rawDatabase(indexedDb, 1, rows);

  await assert.rejects(
    CourseLocalStore.open(indexedDb, { userId: USER }),
    (error) => error.code === "course_local_cache_incompatible" &&
      /preservados/u.test(error.message)
  );
  assert.deepEqual(
    (await readRows(indexedDb, 1)).map(({ key, value }) => [key, value])
      .sort(([left], [right]) => left.localeCompare(right)),
    [...rows].sort(([left], [right]) => left.localeCompare(right))
  );
});

test("recuperação corrente consulta snapshots preservados e descarta apenas a identidade exata", async (t) => {
  const first = currentEntry(
    "draft-1",
    draft("one"),
    { sourceCourseId: USER, requestId: "request-one" }
  );
  const second = currentEntry(
    "draft-2",
    draft("two", OTHER_COURSE),
    { sourceCourseId: OTHER_COURSE, requestId: "request-two" }
  );
  const { store, controller, calls } = await currentStore(t, [first, second]);

  assert.deepEqual(await controller.loadStudyDraftRecovery(USER), first);
  assert.deepEqual(await controller.loadStudyDraftRecovery(OTHER_COURSE), second);
  assert.equal(await controller.clearStudyDraftRecovery(USER, "request-one", "draft-1"), true);
  assert.deepEqual(readStudyDraftRecoveries(await store.getCache(STUDY_DRAFT_RECOVERY_CACHE_KEY)), [second]);
  assert.equal(await controller.clearStudyDraftRecovery(USER, "request-one", "draft-1"), false);
  assert.equal(await controller.recoverStudyDraft(USER, "draft-1"), null);
  assert.equal(calls.length, 0);
  assert.equal(await controller.clearStudyDraftRecovery(OTHER_COURSE, "request-two", "draft-2"), true);
  assert.equal(await controller.loadStudyDraftRecovery(), null);
});

test("snapshots idênticos continuam entradas distintas e preservam estado sem comando", async (t) => {
  const snapshot = draft("same");
  const first = currentEntry("draft-1", snapshot, { sourceCourseId: USER, requestId: "same" });
  const second = currentEntry("draft-2", snapshot, { sourceCourseId: USER, requestId: "same" });
  const { store, controller } = await currentStore(t, [first, second]);

  assert.equal(await controller.clearStudyDraftRecovery(USER, "same", "draft-1"), true);
  assert.deepEqual(
    readStudyDraftRecoveries(await store.getCache(STUDY_DRAFT_RECOVERY_CACHE_KEY)),
    [second]
  );
  assert.deepEqual((await controller.recoverStudyDraft()).pending.originalSnapshot, snapshot);
});

test("formatos desconhecidos, falsy e cíclicos permanecem até descarte explícito sem rede", async (t) => {
  const cycle = { useful: "Não apagar" };
  cycle.self = cycle;
  for (const snapshot of [{ unknown: ["preservar", { useful: true }] }, ["array"], "texto", false, 0, null, cycle]) {
    const entry = currentEntry("draft-cycle", snapshot);
    const { controller, calls } = await currentStore(t, [entry]);
    const result = await controller.recoverStudyDraft();
    assert.equal(result.status, "unresolved");
    assert.deepEqual(result.pending.originalSnapshot, snapshot);
    assert.equal(result.pending.command, null);
    assert.equal(calls.length, 0);
    assert.equal(await controller.clearStudyDraftRecovery(null, null, result.pending.recoveryId), true);
    assert.equal(await controller.loadStudyDraftRecovery(), null);
  }
});

test("coleção corrente inválida falha fechada sem apagar os dados guardados", async () => {
  const indexedDb = new IDBFactory();
  const key = STUDY_DRAFT_RECOVERY_CACHE_KEY;
  const unknown = { arbitrary: "recuperar fora do leitor corrente" };
  await rawDatabase(indexedDb, 4, [[key, unknown]]);
  const store = await CourseLocalStore.open(indexedDb, { userId: USER });
  try {
    const controller = new CourseController({
      store,
      api: { listCourses: async () => ({}), getCourse: async () => ({}) }
    });
    await assert.rejects(controller.loadStudyDraftRecovery(), /dados foram preservados/u);
    assert.deepEqual(await store.getCache(key), unknown);
  } finally {
    store.close();
  }
});

test("exportação mantém JSON original e reconstrói conteúdo e identidade de snapshot cíclico", () => {
  const plain = draft("one");
  assert.deepEqual(JSON.parse(serializeStudyDraftSnapshot(plain)), plain);
  const snapshot = { text: "Rascunho integral", values: [undefined, 2n, -0, Infinity] };
  snapshot.self = snapshot;
  snapshot.alias = snapshot.values;
  snapshot.values.push(snapshot);
  const exported = JSON.parse(serializeStudyDraftSnapshot(snapshot));
  assert.equal(exported.contract, "aralearn.study-draft-snapshot-graph.v1");
  const nodes = exported.nodes.map((node) => node.type === "array" ? new Array(node.length) : {});
  const decode = (value) => {
    if (value === null || typeof value !== "object") return value;
    if (Object.hasOwn(value, "ref")) return nodes[value.ref];
    if (value.scalar === "undefined") return undefined;
    if (value.scalar === "bigint") return BigInt(value.value);
    if (value.scalar === "number") return Number(value.value);
    throw new Error("Formato de referência desconhecido.");
  };
  exported.nodes.forEach((node, index) => {
    for (const [key, value] of node.properties) Object.defineProperty(nodes[index], key,
      { value: decode(value), writable: true, enumerable: true, configurable: true });
  });
  const restored = decode(exported.root);
  assert.deepEqual(restored, snapshot);
  assert.equal(restored.self, restored);
  assert.equal(restored.alias, restored.values);
  assert.equal(restored.values[4], restored);
  const array = [1];
  array.note = "Propriedade útil";
  const arrayExport = JSON.parse(serializeStudyDraftSnapshot(array));
  assert.equal(arrayExport.contract, "aralearn.study-draft-snapshot-graph.v1");
  const restoredArray = new Array(arrayExport.nodes[0].length);
  for (const [key, value] of arrayExport.nodes[0].properties) restoredArray[key] = value;
  assert.deepEqual(restoredArray, array);
});

test("tipo fora da exportação suportada falha explicitamente sem produzir JSON parcial", () => {
  assert.throws(() => serializeStudyDraftSnapshot({ useful: new Map([["key", "value"]]) }),
    { code: "DRAFT_EXPORT_FORMAT_UNSUPPORTED", message: /original continua guardado/u });
});
