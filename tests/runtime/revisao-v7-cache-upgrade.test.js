import assert from "node:assert/strict";
import test from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { CourseLocalStore, COURSE_LOCAL_DATABASE_PREFIX } from "../../src/persistence/CourseLocalStore.js";
import { STUDY_DRAFT_RECOVERY_CACHE_KEY } from "../../src/persistence/studyDraftRecovery.js";

const NAME = `${COURSE_LOCAL_DATABASE_PREFIX}-visitor`;
const unit = {
  title: "Explique a relação",
  role: "practice",
  topics: [],
  feedback: [],
  content: [{
    id: "table",
    package: "aralearn.resource.table",
    version: "1.0.0",
    data: {
      columns: ["Termo"],
      rows: [["Causa"]],
      prompt: "Observe a relação.",
      caption: "Caso particular.",
      layout: "wide"
    }
  }, {
    id: "consult",
    package: "aralearn.resource.reading",
    version: "1.0.0",
    data: {
      title: "Leitura",
      items: [{
        id: "web",
        label: "Texto consultado",
        target: { kind: "url", url: "https://example.org/reading" }
      }]
    }
  }],
  response: {
    id: "answer",
    package: "aralearn.resource.open",
    version: "1.0.0",
    data: { prompt: "Relacione causa e efeito.", placeholder: "Use os dois termos." }
  }
};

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

for (const version of [1, 2]) {
  test(`cache v${version} incompatível não é convertido nem perde conteúdo estruturado`, async () => {
    const indexedDb = new IDBFactory();
    const original = {
      items: [{
        entityId: "unit",
        entityType: "study_unit",
        content: unit,
        contentReview: { state: "current", reviewedAt: "2026-09-01T00:00:00Z" }
      }]
    };
    const media = { bytes: new Uint8Array([1, 2, 3]), counter: 2n };
    media.self = media;
    const rows = [
      ["course.v1.entities:test:1", original],
      ["unrelated-structured-cache", media]
    ];
    if (version === 1) rows.push(["course.v1.study-draft-recovery", { studyUnit: unit }]);
    await seed(indexedDb, version, rows);

    await assert.rejects(
      CourseLocalStore.open(indexedDb, { visitor: true }),
      (error) => error.code === "course_local_cache_incompatible"
    );
    const raw = await readAll(indexedDb, version);
    assert.deepEqual(
      raw.map(({ key, value }) => [key, value]).sort(([left], [right]) => left.localeCompare(right)),
      [...rows].sort(([left], [right]) => left.localeCompare(right))
    );
    assert.equal(
      raw.some(({ key }) => key === STUDY_DRAFT_RECOVERY_CACHE_KEY),
      false
    );
  });
}

test("cache corrente conserva conteúdo de componentes e estado estruturado sem migração", async () => {
  const indexedDb = new IDBFactory();
  const original = {
    items: [{
      entityId: "unit",
      entityType: "study_unit",
      content: unit,
      contentReview: { state: "current", reviewedAt: "2026-09-01T00:00:00Z" }
    }]
  };
  const media = { bytes: new Uint8Array([1, 2, 3]), counter: 2n };
  media.self = media;
  await seed(indexedDb, 4, [
    ["course.v1.entities:test:1", original],
    ["progress", { completed: ["unit"], answer: { text: "Resposta pessoal preservada" } }],
    ["unrelated-structured-cache", media]
  ]);

  const store = await CourseLocalStore.open(indexedDb, { visitor: true });
  try {
    assert.deepEqual(await store.getCache("course.v1.entities:test:1"), original);
    assert.deepEqual(await store.getCache("progress"), {
      completed: ["unit"],
      answer: { text: "Resposta pessoal preservada" }
    });
    const loaded = await store.getCache("unrelated-structured-cache");
    assert.equal(loaded.self, loaded);
    assert.equal(loaded.counter, 2n);
    assert.deepEqual(loaded.bytes, new Uint8Array([1, 2, 3]));
    assert.equal(await store.getCache(STUDY_DRAFT_RECOVERY_CACHE_KEY), null);
  } finally {
    store.close();
  }
});
