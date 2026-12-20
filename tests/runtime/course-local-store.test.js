import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";

import {
  CourseLocalStore,
  COURSE_LOCAL_DATABASE_PREFIX
} from "../../src/persistence/CourseLocalStore.js";
import { AuthSessionStore } from "../../src/persistence/AuthSessionStore.js";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const OTHER_USER_ID = "10000000-0000-4000-8000-000000000002";

test("leitura por prefixo devolve snapshot isolado somente do compartimento aberto", async () => {
  const indexedDb = new IDBFactory();
  const visitor = await CourseLocalStore.open(indexedDb, { visitor: true });
  const account = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  await visitor.putCache("study:a", { count: 1 });
  await visitor.putCache("other:a", { count: 2 });
  await account.putCache("study:b", { count: 3 });
  const rows = await visitor.readCachePrefix("study:");
  assert.deepEqual(rows, [{ key: "study:a", value: { count: 1 } }]);
  rows[0].value.count = 999;
  assert.deepEqual(await visitor.getCache("study:a"), { count: 1 });
  visitor.close();
  account.close();
});

test("visitante usa compartimento próprio e mantém o estado ao entrar e sair de uma conta", async () => {
  const indexedDb = new IDBFactory();
  const guest = await CourseLocalStore.open(indexedDb, { visitor: true });
  const account = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  assert.equal(guest.name, `${COURSE_LOCAL_DATABASE_PREFIX}-visitor`);
  await guest.putCache("progress", { completed: ["guest-unit"] });
  assert.equal(await account.getCache("progress"), null);
  await account.putCache("progress", { completed: ["account-unit"] });
  guest.close();
  const reopened = await CourseLocalStore.open(indexedDb, { visitor: true });
  assert.deepEqual(await reopened.getCache("progress"), { completed: ["guest-unit"] });
  assert.deepEqual(await account.getCache("progress"), { completed: ["account-unit"] });
  assert.throws(() => CourseLocalStore.open(indexedDb, { visitor: true, userId: USER_ID }), /visitante/u);
  reopened.close();
  await CourseLocalStore.deleteDatabase(indexedDb, { visitor: true });
  assert.deepEqual(await account.getCache("progress"), { completed: ["account-unit"] });
  account.close();
});

test("abre namespace novo por usuário sem ler o banco relacional anterior", async () => {
  const indexedDb = new IDBFactory();
  const old = indexedDb.open("aralearn-relational-v4-r3");
  await new Promise((resolve, reject) => {
    old.onupgradeneeded = () => old.result.createObjectStore("syncState");
    old.onsuccess = resolve;
    old.onerror = reject;
  });
  old.result.close();

  const store = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  assert.equal(store.name, `${COURSE_LOCAL_DATABASE_PREFIX}-${USER_ID}`);
  assert.equal(await store.getCache("course.v1.list:start"), null);
  store.close();
});

test("grava, lê e invalida apenas o prefixo solicitado", async () => {
  const indexedDb = new IDBFactory();
  const store = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  await store.putCache("course.v1.header:a", { revision: 1 });
  await store.putCache("course.v1.entities:a:1:start", { items: [] });
  await store.putCache("course.v1.header:b", { revision: 2 });

  assert.deepEqual(await store.getCache("course.v1.header:a"), { revision: 1 });
  await store.deleteCachePrefix("course.v1.entities:a:");
  assert.equal(await store.getCache("course.v1.entities:a:1:start"), null);
  assert.deepEqual(await store.getCache("course.v1.header:b"), { revision: 2 });
  store.close();
});

test("exclusão do namespace é explícita e isolada", async () => {
  const indexedDb = new IDBFactory();
  const sessionStore = await AuthSessionStore.open(indexedDb);
  const store = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  const otherStore = await CourseLocalStore.open(indexedDb, { userId: OTHER_USER_ID });
  await sessionStore.putSyncState("auth.session", {
    access_token: "token-local",
    user: { id: USER_ID }
  });
  await store.putCache("course.v1.header:a", { revision: 1 });
  await otherStore.putCache("course.v1.header:b", { revision: 7 });
  sessionStore.close();
  store.close();
  otherStore.close();
  await CourseLocalStore.deleteDatabase(indexedDb, { userId: USER_ID });
  const reopenedSession = await AuthSessionStore.open(indexedDb);
  const reopened = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  const otherReopened = await CourseLocalStore.open(indexedDb, { userId: OTHER_USER_ID });
  assert.deepEqual(await reopenedSession.getSyncState("auth.session"), {
    access_token: "token-local",
    user: { id: USER_ID }
  });
  assert.equal(await reopened.getCache("course.v1.header:a"), null);
  assert.deepEqual(await otherReopened.getCache("course.v1.header:b"), { revision: 7 });
  reopenedSession.close();
  reopened.close();
  otherReopened.close();
});

test("exclusão avisa quando outra aba ainda mantém o cache aberto", async () => {
  const indexedDb = new IDBFactory();
  const blocked = await CourseLocalStore.open(indexedDb, { userId: USER_ID });
  blocked.database.onversionchange = () => undefined;

  await assert.rejects(
    CourseLocalStore.deleteDatabase(indexedDb, { userId: USER_ID }),
    /ainda está aberto em outra aba/u
  );
  blocked.close();
});

test("notifica quando outra versão substitui a conexão", async () => {
  const store = await CourseLocalStore.open(new IDBFactory(), { userId: USER_ID });
  let invalidation = null;
  store.onConnectionInvalidated((error) => { invalidation = error; });
  store.database.onversionchange();

  assert.match(invalidation.message, /substituído/u);
  await assert.rejects(() => store.getCache("course.v1.list:start"), /substituído/u);
});

test("atualiza uma chave em transação única sem perder escrita concorrente", async () => {
  const store = await CourseLocalStore.open(new IDBFactory(), { userId: USER_ID });
  await store.putCache("annotation:outbox", { commands: [] });

  await Promise.all([
    store.updateCache("annotation:outbox", (current) => ({
      commands: [...current.commands, { id: "a" }]
    })),
    store.updateCache("annotation:outbox", (current) => ({
      commands: [...current.commands, { id: "b" }]
    }))
  ]);

  assert.deepEqual((await store.getCache("annotation:outbox")).commands.map(({ id }) => id), ["a", "b"]);
  store.close();
});

test("move valores entre chaves atomicamente", async () => {
  const store = await CourseLocalStore.open(new IDBFactory(), { userId: USER_ID });
  await store.putCache("personal:v1", { observation: "texto" });
  const result = await store.updateCaches(["personal:v1", "annotation:handoff"], (records) => ({
    "personal:v1": null,
    "annotation:handoff": { source: records["personal:v1"] }
  }));

  assert.equal(result["personal:v1"], null);
  assert.deepEqual(await store.getCache("annotation:handoff"), {
    source: { observation: "texto" }
  });
  assert.equal(await store.getCache("personal:v1"), null);
  store.close();
});

test("atualiza todas as projeções de um prefixo sem tocar outros registros", async () => {
  const store = await CourseLocalStore.open(new IDBFactory(), { userId: USER_ID });
  await store.putCache("course.v1.list:a", { revision: 1 });
  await store.putCache("course.v1.list:b", { revision: 2 });
  await store.putCache("course.v1.header:a", { preserve: true });

  const updated = await store.updateCachePrefix("course.v1.list:", (value, key) =>
    key.endsWith(":a") ? { revision: value.revision + 4 } : null
  );

  assert.equal(updated, 2);
  assert.deepEqual(await store.getCache("course.v1.list:a"), { revision: 5 });
  assert.equal(await store.getCache("course.v1.list:b"), null);
  assert.deepEqual(await store.getCache("course.v1.header:a"), { preserve: true });
  store.close();
});

async function createRawDatabase(indexedDb, name, version, stores, rows = []) {
  await new Promise((resolve, reject) => {
    const request = indexedDb.open(name, version);
    request.onupgradeneeded = () => {
      for (const [storeName, keyPath] of stores) {
        request.result.createObjectStore(storeName, { keyPath });
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      if (!rows.length) {
        database.close();
        resolve();
        return;
      }
      const transaction = database.transaction(stores[0][0], "readwrite");
      for (const row of rows) transaction.objectStore(stores[0][0]).put(row);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onabort = () => reject(transaction.error);
    };
  });
}

async function readRawDatabase(indexedDb, name, version, storeName) {
  return new Promise((resolve, reject) => {
    const request = indexedDb.open(name, version);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction(storeName, "readonly").objectStore(storeName).getAll();
      read.onsuccess = () => {
        const version = database.version;
        database.close();
        resolve({ version, rows: read.result });
      };
      read.onerror = () => {
        database.close();
        reject(read.error);
      };
    };
  });
}

for (const previousVersion of [1, 2, 3]) {
  test(`recusa cache v${previousVersion} incompatível sem atualizar nem apagar registros`, async () => {
    const indexedDb = new IDBFactory();
    const name = `${COURSE_LOCAL_DATABASE_PREFIX}-${USER_ID}`;
    const rows = [
      { key: "course.v1.header:preservado", value: { revision: 7 } },
      { key: "unrelated:bytes", value: { useful: ["manter"] } }
    ];
    await createRawDatabase(indexedDb, name, previousVersion,
      [["course_cache", "key"]], rows);

    await assert.rejects(
      CourseLocalStore.open(indexedDb, { userId: USER_ID }),
      (error) => error.code === "course_local_cache_incompatible" &&
        /preservados/u.test(error.message)
    );
    const raw = await readRawDatabase(indexedDb, name, previousVersion, "course_cache");
    assert.equal(raw.version, previousVersion);
    assert.deepEqual(raw.rows, rows);
  });
}

test("visitante com pendência junto ao catálogo mantém o banco intacto", async () => {
  const indexedDb = new IDBFactory();
  const name = `${COURSE_LOCAL_DATABASE_PREFIX}-visitor`;
  const rows = [
    { key: "course.v1.list::start", value: { items: [] } },
    { key: "pending", value: { requestId: "nao-reenviar" } }
  ];
  await createRawDatabase(indexedDb, name, 2, [["course_cache", "key"]], rows);
  await assert.rejects(CourseLocalStore.open(indexedDb, { visitor: true }),
    error => error.code === "course_local_cache_incompatible");
  assert.deepEqual(await readRawDatabase(indexedDb, name, 2, "course_cache"), { version: 2, rows });
});

test("recusa banco de versão mais nova sem alterar versão ou registros", async () => {
  const indexedDb = new IDBFactory();
  const name = `${COURSE_LOCAL_DATABASE_PREFIX}-${USER_ID}`;
  const rows = [{ key: "course.v1.header:futuro", value: { revision: 9 } }];
  await createRawDatabase(indexedDb, name, 5,
    [["course_cache", "key"]], rows);

  await assert.rejects(
    CourseLocalStore.open(indexedDb, { userId: USER_ID }),
    (error) => error.code === "course_local_cache_incompatible" &&
      /preservados/u.test(error.message)
  );
  const raw = await readRawDatabase(indexedDb, name, 5, "course_cache");
  assert.equal(raw.version, 5);
  assert.deepEqual(raw.rows, rows);
});

test("recusa banco corrente sem o armazenamento de Cursos sem apagar dados alheios", async () => {
  const indexedDb = new IDBFactory();
  const name = `${COURSE_LOCAL_DATABASE_PREFIX}-${USER_ID}`;
  const rows = [{ key: "other:key", value: { preserve: true } }];
  await createRawDatabase(indexedDb, name, 4,
    [["other_store", "key"]], rows);

  await assert.rejects(
    CourseLocalStore.open(indexedDb, { userId: USER_ID }),
    (error) => error.code === "course_local_cache_incompatible" &&
      /preservados/u.test(error.message)
  );
  const raw = await readRawDatabase(indexedDb, name, 4, "other_store");
  assert.equal(raw.version, 4);
  assert.deepEqual(raw.rows, rows);
});
