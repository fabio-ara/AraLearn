import { UUID_PATTERN } from "../domain/identifiers.js";

const DATABASE_PREFIX = "aralearn-course-v1";
const DATABASE_VERSION = 4;
const CACHE_STORE = "course_cache";
const CACHE_INCOMPATIBLE_CODE = "course_local_cache_incompatible";

function isVisitorNavigationKey(key) {
  return key === "course.v1.accessible-course-ids" || key === "course.v1.study-navigation" ||
    key === "course.v1.review-page" || typeof key === "string" && key.startsWith("course.v1.list:");
}

function cacheCompatibilityError(message, cause = null) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = CACHE_INCOMPATIBLE_CODE;
  return error;
}

function requestPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Operação IndexedDB interrompida."));
  });
}

function databaseDeletionPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Não foi possível remover o cache de Cursos."));
    request.onblocked = () => reject(new Error(
      "O cache de Cursos ainda está aberto em outra aba. Feche-a e tente novamente."
    ));
  });
}

function transactionPromise(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("Transação IndexedDB abortada."));
    transaction.onerror = () => reject(transaction.error || new Error("Transação IndexedDB falhou."));
  });
}

function databaseName(userId, visitor = false) {
  if (visitor === true) {
    if (userId) throw new TypeError("O compartimento visitante não recebe identidade de conta.");
    return `${DATABASE_PREFIX}-visitor`;
  }
  const normalized = String(userId || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(normalized)) throw new TypeError("Identidade do usuário inválida.");
  return `${DATABASE_PREFIX}-${normalized}`;
}

function cacheKey(value) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > 1_000) throw new TypeError("Chave de cache inválida.");
  return normalized;
}

export class CourseLocalStore {
  static open(indexedDb, { userId, visitor = false } = {}) {
    if (!indexedDb || typeof indexedDb.open !== "function") {
      throw new TypeError("IndexedDB indisponível.");
    }
    const name = databaseName(userId, visitor);
    return new Promise((resolve, reject) => {
      let incompatibleError = null;
      let separatedVisitorCache = false;
      const request = indexedDb.open(name, DATABASE_VERSION);
      const refuseUpgrade = () => {
        incompatibleError = cacheCompatibilityError(
          "O cache local de Cursos pertence a uma versão anterior incompatível com este aplicativo. " +
          "Os dados foram preservados neste dispositivo."
        );
        request.transaction.abort();
      };
      request.onupgradeneeded = (event) => {
        const database = request.result;
        if (event.oldVersion === 0) {
          database.createObjectStore(CACHE_STORE, { keyPath: "key" });
          return;
        }
        if (visitor !== true || database.objectStoreNames.length !== 1 ||
            !database.objectStoreNames.contains(CACHE_STORE)) return refuseUpgrade();
        const store = request.transaction.objectStore(CACHE_STORE);
        if (store.keyPath !== "key" || store.autoIncrement) return refuseUpgrade();
        // Só o catálogo e a navegação de visitante podem ser separados.
        // Não abrir valores antigos nem avançar o banco se houver outros dados.
        const keys = store.openKeyCursor();
        keys.onsuccess = () => {
          const cursor = keys.result;
          if (cursor) {
            if (!isVisitorNavigationKey(cursor.key)) return refuseUpgrade();
            cursor.continue();
            return;
          }
          store.name = "incompatible_visitor_cache";
          database.createObjectStore(CACHE_STORE, { keyPath: "key" });
          separatedVisitorCache = true;
        };
      };
      request.onerror = () => {
        if (incompatibleError) {
          reject(incompatibleError);
          return;
        }
        if (request.error?.name === "VersionError") {
          reject(cacheCompatibilityError(
            "O cache local de Cursos pertence a uma versão mais nova, incompatível com este aplicativo. " +
            "Os dados foram preservados.",
            request.error
          ));
          return;
        }
        reject(new Error(
          "Não foi possível abrir os dados locais. Eles foram preservados; feche as outras abas e tente abrir o aplicativo novamente.",
          { cause: request.error }
        ));
      };
      request.onblocked = () => reject(new Error(
        "O cache de Cursos está aberto em outra versão do aplicativo. Feche a outra aba; os dados foram preservados."
      ));
      request.onsuccess = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(CACHE_STORE)) {
          database.close();
          reject(cacheCompatibilityError(
            "O cache local de Cursos está sem o armazenamento esperado por esta versão. " +
            "Os dados foram preservados."
          ));
          return;
        }
        resolve(new CourseLocalStore({
          indexedDb,
          database,
          name,
          separatedVisitorCache
        }));
      };
    });
  }

  static deleteDatabase(indexedDb, { userId, visitor = false } = {}) {
    if (!indexedDb || typeof indexedDb.deleteDatabase !== "function") {
      throw new TypeError("IndexedDB indisponível.");
    }
    return databaseDeletionPromise(indexedDb.deleteDatabase(databaseName(userId, visitor)));
  }

  constructor({ indexedDb, database, name, separatedVisitorCache = false }) {
    this.indexedDb = indexedDb;
    this.database = database;
    this.name = name;
    this.separatedVisitorCache = separatedVisitorCache;
    this.invalidated = false;
    this.invalidationListeners = new Set();
    database.onversionchange = () => {
      if (this.invalidated) return;
      this.invalidated = true;
      database.close();
      const error = new Error("O cache de Cursos foi substituído por outra versão.");
      for (const listener of this.invalidationListeners) {
        try {
          listener(error);
        } catch (listenerError) {
          console.error("Falha ao reagir à substituição do cache de Cursos.", listenerError);
        }
      }
    };
  }

  #store(mode) {
    if (this.invalidated) throw new Error("O cache de Cursos foi substituído por outra versão.");
    const transaction = this.database.transaction(CACHE_STORE, mode);
    return { transaction, store: transaction.objectStore(CACHE_STORE) };
  }

  async getCache(key) {
    const { transaction, store } = this.#store("readonly");
    const row = await requestPromise(store.get(cacheKey(key)));
    await transactionPromise(transaction);
    return row ? structuredClone(row.value) : null;
  }

  async putCache(key, value) {
    const normalizedKey = cacheKey(key);
    const { transaction, store } = this.#store("readwrite");
    if (value == null) store.delete(normalizedKey);
    else store.put({ key: normalizedKey, value: structuredClone(value) });
    await transactionPromise(transaction);
  }

  async readCachePrefix(prefix) {
    const normalizedPrefix = cacheKey(prefix);
    const { transaction, store } = this.#store("readonly");
    const rows = [];
    const request = store.openCursor();
    await new Promise((resolve, reject) => {
      request.onerror = () => reject(request.error || new Error("Não foi possível ler o cache de Cursos."));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve();
        if (String(cursor.key).startsWith(normalizedPrefix)) {
          rows.push({ key: String(cursor.key), value: structuredClone(cursor.value.value) });
        }
        cursor.continue();
      };
    });
    await transactionPromise(transaction);
    return rows;
  }

  async updateCache(key, updater) {
    if (typeof updater !== "function") throw new TypeError("Atualizador de cache inválido.");
    const normalizedKey = cacheKey(key);
    const { transaction, store } = this.#store("readwrite");
    const row = await requestPromise(store.get(normalizedKey));
    let next;
    try {
      next = updater(row ? structuredClone(row.value) : null);
      if (next && typeof next.then === "function") {
        throw new TypeError("O atualizador de cache precisa ser síncrono.");
      }
      if (next == null) store.delete(normalizedKey);
      else store.put({ key: normalizedKey, value: structuredClone(next) });
    } catch (error) {
      transaction.abort();
      throw error;
    }
    await transactionPromise(transaction);
    return next == null ? null : structuredClone(next);
  }

  async updateCaches(keys, updater) {
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > 64 ||
        typeof updater !== "function") {
      throw new TypeError("Atualização atômica de cache inválida.");
    }
    const normalizedKeys = keys.map(cacheKey);
    if (new Set(normalizedKeys).size !== normalizedKeys.length) {
      throw new TypeError("A atualização atômica repete uma chave de cache.");
    }
    const { transaction, store } = this.#store("readwrite");
    const rows = await Promise.all(normalizedKeys.map((key) => requestPromise(store.get(key))));
    const current = Object.fromEntries(normalizedKeys.map((key, index) => [
      key,
      rows[index] ? structuredClone(rows[index].value) : null
    ]));
    let next;
    try {
      next = updater(structuredClone(current));
      if (next && typeof next.then === "function") {
        throw new TypeError("O atualizador de cache precisa ser síncrono.");
      }
      if (!next || typeof next !== "object" || Array.isArray(next) ||
          Object.keys(next).some((key) => !normalizedKeys.includes(key))) {
        throw new TypeError("O atualizador devolveu um conjunto de cache inválido.");
      }
      for (const key of normalizedKeys) {
        const value = Object.hasOwn(next, key) ? next[key] : current[key];
        if (value == null) store.delete(key);
        else store.put({ key, value: structuredClone(value) });
        next[key] = value;
      }
    } catch (error) {
      transaction.abort();
      throw error;
    }
    await transactionPromise(transaction);
    return structuredClone(next);
  }

  async deleteCachePrefix(prefix) {
    const normalizedPrefix = cacheKey(prefix);
    const { transaction, store } = this.#store("readwrite");
    const request = store.openCursor();
    await new Promise((resolve, reject) => {
      request.onerror = () => reject(request.error || new Error("Não foi possível limpar o cache de Cursos."));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        if (String(cursor.key).startsWith(normalizedPrefix)) cursor.delete();
        cursor.continue();
      };
    });
    await transactionPromise(transaction);
  }

  async updateCachePrefix(prefix, updater) {
    const normalizedPrefix = cacheKey(prefix);
    if (typeof updater !== "function") throw new TypeError("Atualizador de cache inválido.");
    const { transaction, store } = this.#store("readwrite");
    const request = store.openCursor();
    let updated = 0;
    await new Promise((resolve, reject) => {
      request.onerror = () => reject(request.error || new Error(
        "Não foi possível atualizar o cache de Cursos."
      ));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        if (String(cursor.key).startsWith(normalizedPrefix)) {
          try {
            const next = updater(structuredClone(cursor.value.value), String(cursor.key));
            if (next && typeof next.then === "function") {
              throw new TypeError("O atualizador de cache precisa ser síncrono.");
            }
            if (next == null) cursor.delete();
            else cursor.update({ key: String(cursor.key), value: structuredClone(next) });
            updated += 1;
          } catch (error) {
            transaction.abort();
            reject(error);
            return;
          }
        }
        cursor.continue();
      };
    });
    await transactionPromise(transaction);
    return updated;
  }

  onConnectionInvalidated(listener) {
    if (typeof listener !== "function") throw new TypeError("Listener do cache de Cursos inválido.");
    this.invalidationListeners.add(listener);
    return () => this.invalidationListeners.delete(listener);
  }

  close() {
    this.database.close();
  }
}

export { DATABASE_PREFIX as COURSE_LOCAL_DATABASE_PREFIX };
