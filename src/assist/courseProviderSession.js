import { STUDY_PROVIDERS } from "../generation/providers/studyUnitAssistanceProviders.js";

const CONNECTIONS = "study.assistance.connections.v1";
const EMPTY = Object.freeze({ providerId: "", model: "", apiKey: "", timeoutMs: 150_000 });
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
export function createCourseProviderSession({ store = null, api = null } = {}) {
  let config = EMPTY;
  let destroyed = false;
  const remembered = new Map();
  const actor = api?.authClient?.getSession()?.user?.id;
  const account = async body => {
    const check = () => {
      if (destroyed || !actor || actor !== api.authClient.getSession()?.user?.id) {
        throw new Error("Entre novamente na sua conta.");
      }
    };
    check();
    const result = await api.requestCourseApi("/v1/account/deepseek", {
      method: "POST", body, timeoutMs: 12000
    });
    check();
    return result;
  };
  async function removeLocal(providerId) {
    if (store) await store.updateCache(CONNECTIONS, previous => {
      if (!previous) return null;
      delete previous[providerId];
      if (providerId === "deepseek") delete previous.accountChoice;
      if (previous.selected === providerId) previous.selected = Object.keys(STUDY_PROVIDERS)
        .find(id => previous[id]) || "";
      return previous.selected ? previous : null;
    });
  }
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
    connection(providerId) {
      read();
      if (!known(providerId)) return EMPTY;
      return Object.freeze({ ...EMPTY, providerId, ...remembered.get(providerId) });
    },
    async restore() {
      if (destroyed) return;
      const remote = actor ? await account({ action: "read" }).catch(() => null) : null;
      const saved = await store?.getCache(CONNECTIONS) ?? {};
      if (destroyed) return;
      for (const id of Object.keys(STUDY_PROVIDERS)) {
        const row = saved[id];
        if (!row) continue;
        try {
          const bytes = await crypto.subtle.decrypt(algorithm(row.iv, id), row.key, row.data);
          if (destroyed) return;
          remembered.set(id, { model: row.model, apiKey: new TextDecoder().decode(bytes), connectionId: row.connectionId });
        } catch { /* A damaged credential must be entered again for that service only. */ }
      }
      if (remote?.configured && remote.apiKey && remote.connectionId) {
        const model = saved.accountChoice?.connectionId === remote.connectionId
          ? saved.accountChoice.model : "deepseek-flash";
        remembered.set("deepseek", { apiKey: remote.apiKey, model,
          connectionId: remote.connectionId, account: true });
        if (saved.deepseek) await removeLocal("deepseek");
      }
      if (!destroyed) select(saved.selected || (remote?.configured ? "deepseek" : ""));
    },
    async remember({ sync = false } = {}) {
      const { providerId, model, apiKey } = read();
      if (!providerId || !apiKey) return;
      const previous = remembered.get(providerId);
      if (providerId === "deepseek" && (sync || previous?.account)) {
        if (!sync && previous?.apiKey !== apiKey) throw new Error("Altere a chave da conta na configuração do curso.");
        const result = previous?.account && previous.apiKey === apiKey
          ? { configured: true, connectionId: previous.connectionId } : await account({ action: "save", apiKey,
          connectionId: previous?.account ? previous.connectionId : null });
        if (!result.configured || !result.connectionId) throw new Error("Confirmação indisponível.");
        if (store) await store.updateCache(CONNECTIONS, saved => {
          const next = { ...saved, selected: providerId, accountChoice: { model, connectionId: result.connectionId } };
          delete next[providerId];
          return next;
        });
        if (!destroyed) remembered.set(providerId, { apiKey, model, connectionId: result.connectionId, account: true });
        return;
      }
      if (previous?.apiKey === apiKey && previous.model === model && previous.connectionId) return;
      const connectionId = crypto.randomUUID();
      if (store) {
        const sealed = await seal(providerId, model, apiKey);
        if (destroyed) return;
        await store.updateCache(CONNECTIONS, (previous) => ({
          ...previous, selected: providerId, [providerId]: { ...sealed, connectionId }
        }));
      }
      if (!destroyed) remembered.set(providerId, { apiKey, model, connectionId });
    },
    async forget(providerId = read().providerId) {
      if (!known(providerId)) return;
      const previous = remembered.get(providerId);
      if (previous?.account) await account({ action: "forget", connectionId: previous.connectionId });
      await removeLocal(providerId);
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
    if (url === STUDY_PROVIDERS.deepseek.endpoint || url === STUDY_PROVIDERS.vercel.endpoint) return fetchImpl(url, init);
    if (url !== STUDY_PROVIDERS["opencode-go"].endpoint) throw new Error("Serviço indisponível.");
    return courseApi.requestGoAssistance({
      apiKey: init.headers.authorization.slice("Bearer ".length),
      sessionId: init.headers["x-opencode-session"],
      request: JSON.parse(init.body),
      signal: init.signal
    });
  };
}
