import assert from "node:assert/strict";
import test from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { CourseLocalStore, COURSE_LOCAL_DATABASE_PREFIX } from "../../src/persistence/CourseLocalStore.js";
import { STUDY_DRAFT_RECOVERY_CACHE_KEY } from "../../src/persistence/studyDraftRecovery.js";

const COURSE = "10000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const NAME = `${COURSE_LOCAL_DATABASE_PREFIX}-visitor`;
const LEGACY_PENDING_PREFIX = "course.v1.pending-authoring-observation";

function pending(courseId, annotationId) {
  return {
    requestId: `request-${annotationId}`,
    courseId,
    expectedCourseRevision: 7,
    command: {
      type: "create_anchored_annotation",
      annotationId,
      target: { kind: "study_unit", id: "unit-a" },
      rawText: `Texto ${annotationId}`,
      category: null,
      briefSummary: null,
      capturedAt: "2026-09-20T00:00:00.000Z"
    }
  };
}

function entityPage(courseId, revision) {
  return {
    savedAt: "2026-09-08T00:00:00.000Z",
    data: {
      contract: "aralearn.course-entities.v1",
      courseId,
      revision,
      items: [{
        entityType: "microsequence",
        entityId: "micro-a",
        parentType: "lesson",
        parentId: "lesson-a",
        position: 0,
        content: { title: "Microssequência" },
        contentReview: { state: "unregistered" },
        legacyMicrosequenceReview: {
          state: "current",
          approvedAt: "2026-09-07T12:00:00Z"
        }
      }],
      hasMore: false,
      nextCursor: null
    }
  };
}

function legacyRows() {
  const legacyKey = `${LEGACY_PENDING_PREFIX}:${COURSE}:study_unit:unit-a`;
  return [
    [legacyKey, pending(COURSE, "annotation-a")],
    [`${LEGACY_PENDING_PREFIX}:${OTHER}:microsequence_explanation:micro-b`, pending(OTHER, "annotation-b")],
    [`course.v1.entities:${COURSE}:4:500:start`, entityPage(COURSE, 4)],
    ["progress", { completed: ["unit-a"] }]
  ];
}

async function seed(indexedDb, version, rows) {
  await new Promise((resolve, reject) => {
    const request = indexedDb.open(NAME, version);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("course_cache", { keyPath: "key" });
      for (const [key, value] of rows) store.put({ key, value });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  });
}

async function readAll(indexedDb, version) {
  return new Promise((resolve, reject) => {
    const request = indexedDb.open(NAME, version);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction("course_cache", "readonly")
        .objectStore("course_cache").getAll();
      read.onsuccess = () => {
        const result = read.result;
        database.close();
        resolve(result);
      };
      read.onerror = () => {
        database.close();
        reject(read.error);
      };
    };
  });
}

test("banco anterior falha explicitamente sem migrar nem apagar filas, páginas ou chaves alheias", async () => {
  const indexedDb = new IDBFactory();
  const rows = legacyRows();
  await seed(indexedDb, 3, rows);

  await assert.rejects(
    CourseLocalStore.open(indexedDb, { visitor: true }),
    (error) => error.code === "course_local_cache_incompatible" &&
      /preservados/u.test(error.message)
  );
  const raw = await readAll(indexedDb, 3);
  assert.deepEqual(
    raw.map(({ key, value }) => [key, value]).sort(([left], [right]) => left.localeCompare(right)),
    [...rows].sort(([left], [right]) => left.localeCompare(right))
  );
});

test("banco corrente não executa migrações: filas, páginas e histórico permanecem literais", async () => {
  const indexedDb = new IDBFactory();
  const rows = legacyRows();
  await seed(indexedDb, 4, rows);

  const store = await CourseLocalStore.open(indexedDb, { visitor: true });
  try {
    for (const [key, value] of rows) {
      assert.deepEqual(await store.getCache(key), value);
    }
    assert.equal(await store.getCache(`${LEGACY_PENDING_PREFIX}:${COURSE}:central`), null);
    assert.equal(await store.getCache(STUDY_DRAFT_RECOVERY_CACHE_KEY), null);
  } finally {
    store.close();
  }
  assert.deepEqual(
    (await readAll(indexedDb, 4)).map(({ key, value }) => [key, value])
      .sort(([left], [right]) => left.localeCompare(right)),
    [...rows].sort(([left], [right]) => left.localeCompare(right))
  );
});

test("cache corrente preserva valores estruturados sem conversão silenciosa", async () => {
  const indexedDb = new IDBFactory();
  const media = { bytes: new Uint8Array([1, 2, 3]), counter: 2n };
  media.self = media;
  await seed(indexedDb, 4, [["unrelated-structured-cache", media]]);

  let store = await CourseLocalStore.open(indexedDb, { visitor: true });
  const loaded = await store.getCache("unrelated-structured-cache");
  assert.equal(loaded.self, loaded);
  assert.equal(loaded.counter, 2n);
  assert.deepEqual(loaded.bytes, new Uint8Array([1, 2, 3]));
  store.close();
  store = await CourseLocalStore.open(indexedDb, { visitor: true });
  assert.deepEqual(await store.getCache("unrelated-structured-cache"), loaded);
  store.close();
});
