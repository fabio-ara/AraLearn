import { STUDY_PROVIDERS } from "../generation/providers/studyUnitAssistanceProviders.js";

const CONNECTIONS = "study.assistance.connections.v1";
const EMPTY = Object.freeze({ providerId: "", model: "", apiKey: "", timeoutMs: 45_000 });
const text = (value) => typeof value === "string" ? value.trim() : "";
const known = (id) => Object.hasOwn(STUDY_PROVIDERS, id);

function algorithm(iv, id) {
  return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(id) };
}

async function seal(providerId, model, apiKey) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(algorithm(iv, providerId), key, new TextEncoder().encode(apiKey));
  return { model, key, iv, data };
}

// The store belongs to the signed-in account. Nothing here is a course or a sync intent.
export function createCourseProviderSession({ store = null } = {}) {
  let config = EMPTY;
  let destroyed = false;
  const remembered = new Map();
  function read() {
    if (destroyed) throw new Error("A sessão de assistência foi encerrada.");
    return Object.freeze({ ...config });
  }
  function update(value = {}) {
    read();
    const providerId = text(value.providerId);
    if (!known(providerId)) config = EMPTY;
    else {
      const { models } = STUDY_PROVIDERS[providerId];
      const model = text(value.model);
      config = {
        providerId,
        model: Object.hasOwn(models, model) ? model : Object.keys(models)[0],
        apiKey: text(value.apiKey),
        timeoutMs: Number(value.timeoutMs) || EMPTY.timeoutMs
      };
    }
    return read();
  }
  function select(providerId) {
    return update({ providerId, ...remembered.get(providerId) });
  }
  return Object.freeze({
    read, update, select,
    async restore() {
      if (!store || destroyed) return;
      const saved = await store.getCache(CONNECTIONS);
      if (!saved || destroyed) return;
      for (const id of Object.keys(STUDY_PROVIDERS)) {
        const row = saved[id];
        if (!row) continue;
        try {
          const bytes = await crypto.subtle.decrypt(algorithm(row.iv, id), row.key, row.data);
          if (destroyed) return;
          remembered.set(id, { model: row.model, apiKey: new TextDecoder().decode(bytes) });
        } catch { /* A damaged credential must be entered again for that service only. */ }
      }
      if (!destroyed) select(saved.selected);
    },
    async remember() {
      const { providerId, model, apiKey } = read();
      if (!providerId || !apiKey) return;
      if (store) {
        const sealed = await seal(providerId, model, apiKey);
        if (destroyed) return;
        await store.updateCache(CONNECTIONS, (previous) => ({
          ...previous, selected: providerId, [providerId]: sealed
        }));
      }
      if (!destroyed) remembered.set(providerId, { apiKey, model });
    },
    async forget() {
      const { providerId } = read();
      if (!providerId) return;
      if (store) await store.updateCache(CONNECTIONS, (previous) => {
        if (!previous) return null;
        delete previous[providerId];
        if (previous.selected === providerId) previous.selected = Object.keys(STUDY_PROVIDERS)
          .find(id => previous[id]) || "";
        return previous.selected ? previous : null;
      });
      remembered.delete(providerId);
      if (!destroyed && config.providerId === providerId) update({ ...config, apiKey: "" });
    },
    snapshot() {
      return Object.freeze({
        providerId: config.providerId, model: config.model, hasCredential: Boolean(config.apiKey), destroyed
      });
    },
    clear() {
      if (destroyed) return false;
      config = EMPTY;
      remembered.clear();
      return true;
    },
    destroy() {
      config = EMPTY;
      remembered.clear();
      destroyed = true;
    }
  });
}

export function createAssistanceFetch(courseApi, fetchImpl = globalThis.fetch) {
  return (url, init) => {
    if (url === STUDY_PROVIDERS.deepseek.endpoint) return fetchImpl(url, init);
    if (url !== STUDY_PROVIDERS["opencode-go"].endpoint) throw new Error("Serviço indisponível.");
    return courseApi.requestGoAssistance({
      apiKey: init.headers.authorization.slice("Bearer ".length),
      sessionId: init.headers["x-opencode-session"],
      request: JSON.parse(init.body),
      signal: init.signal
    });
  };
}
