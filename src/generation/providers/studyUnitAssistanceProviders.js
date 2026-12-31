import { STUDY_MODEL_BUDGETS, studyModelBudget, modelReasoning, assistanceTokenLimit } from "../../domain/studyModelBudgets.js";
import { assertAssistProviderEndpointAllowed } from "../../assist/providerRuntimeSecurity.js";

const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const DEFAULT_TIMEOUT_MS = 150_000;
const MAX_TIMEOUT_MS = 270_000;
const MAX_PROVIDER_RESPONSE_BYTES = 256 * 1024;
const APP_SESSION_FAILURE_CODES = new Set([
  "authentication_required", "invalid_application_token", "invalid_oauth_token"
]);

export const STUDY_UNIT_PROVIDER_LIMITS = Object.freeze({
  maximumResponseBytes: MAX_PROVIDER_RESPONSE_BYTES
});

function modelLabels(provider) {
  return Object.freeze(Object.fromEntries(Object.entries(STUDY_MODEL_BUDGETS[provider])
    .map(([id, settings]) => [id, settings.label])));
}

export const STUDY_PROVIDERS = Object.freeze({
  deepseek: Object.freeze({
    label: "DeepSeek",
    endpoint: "https://api.deepseek.com/chat/completions",
    models: modelLabels("deepseek")
  }),
  "opencode-go": Object.freeze({
    label: "OpenCode Go",
    endpoint: "https://opencode.ai/inference/go/v1/chat/completions",
    models: modelLabels("opencode-go")
  }),
  vercel: Object.freeze({
    label: "Vercel Token Pass",
    endpoint: "https://ai-gateway.vercel.sh/v1/chat/completions",
    models: modelLabels("vercel")
  })
});

// Restrict the provider on every request. An order alone permits paid failover.
export function providerRouting(providerId) {
  return providerId === "vercel" ? { providerOptions: { gateway: { only: ["token-pass"] } } } : {};
}

export function checkGatewayRoute(config, data) {
  if (config.providerId !== "vercel") return;
  const gateway = data?.provider_metadata?.gateway ?? data?.providerMetadata?.gateway;
  const provider = gateway?.routing?.finalProvider;
  if ((provider != null && provider !== "token-pass") || (data?.model && data.model !== config.model)) {
    throw new StudyUnitProviderError("provider_route_changed",
      "O serviço retornou outra rota ou outro modelo. O envio foi interrompido.");
  }
}

export class StudyUnitProviderError extends Error {
  constructor(code, message, { retryable = false } = {}) {
    super(message);
    this.name = "StudyUnitProviderError";
    this.code = code;
    this.retryable = retryable;
  }
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizedModel(value) {
  const model = text(value);
  if (!model || model.length > 160 || !/^[\p{L}\p{N}._:-]+(?:\/[\p{L}\p{N}._:-]+)?$/u.test(model)) {
    throw new StudyUnitProviderError(
      "provider_model_invalid",
      "Informe um modelo válido para a assistência."
    );
  }
  return model;
}

function normalizedTimeout(value) {
  const requested = Number(value);
  if (!Number.isFinite(requested)) return DEFAULT_TIMEOUT_MS;
  return Math.max(1_000, Math.min(MAX_TIMEOUT_MS, Math.floor(requested)));
}

export function normalizeStudyUnitProviderConfig(value = {}, runtimeConfig) {
  const providerId = text(value.providerId).toLowerCase();
  if (!Object.hasOwn(STUDY_PROVIDERS, providerId)) {
    throw new StudyUnitProviderError(
      "provider_not_selected",
      "Escolha explicitamente o serviço de linguagem."
    );
  }
  const model = normalizedModel(value.model);
  const provider = STUDY_PROVIDERS[providerId];
  if (!Object.hasOwn(provider.models, model)) {
    throw new StudyUnitProviderError("provider_model_invalid", "Escolha um modelo deste serviço.");
  }
  const endpoint = assertAssistProviderEndpointAllowed(provider.endpoint, runtimeConfig);
  const apiKey = text(value.apiKey);
  if (!apiKey) {
    throw new StudyUnitProviderError(
      "provider_credential_missing",
      "Informe a credencial do serviço de linguagem."
    );
  }
  return Object.freeze({
    providerId,
    model,
    endpoint,
    sessionId: text(value.sessionId) || globalThis.crypto.randomUUID(),
    apiKey,
    timeoutMs: normalizedTimeout(value.timeoutMs)
  });
}

export function buildStudyUnitProviderRequest(config, { system, prompt, schema, maxTokens = studyModelBudget(config).generationTokens }) {
  const { providerId, model, endpoint, apiKey, sessionId } = config;
  const provider = STUDY_PROVIDERS[providerId];
  if (!provider || endpoint !== provider.endpoint || !Object.hasOwn(provider.models, model)) {
    throw new StudyUnitProviderError("provider_endpoint_mismatch", "Revise o serviço e o modelo.");
  }
  const headers = { "content-type": "application/json", authorization: `Bearer ${apiKey}` };
  if (providerId === "opencode-go") headers["x-opencode-session"] = sessionId;
  const body = {
    model,
    ...providerRouting(providerId),
    ...modelReasoning(config),
    messages: [
      { role: "system", content: `${system}\n\nSchema JSON obrigatório:\n${JSON.stringify(schema)}` },
      { role: "user", content: prompt }
    ],
    response_format: { type: "json_object" },
    max_tokens: assistanceTokenLimit(config, maxTokens)
  };
  const serialized = JSON.stringify(body);
  if (new TextEncoder().encode(serialized).byteLength > studyModelBudget(config).requestBytes) {
    throw new StudyUnitProviderError("assistance_input_too_large",
      "O pedido completo excede o limite deste modelo. Reduza o escopo ou escolha outro modelo.");
  }
  return Object.freeze({
    url: endpoint,
    init: Object.freeze({
      method: "POST", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
      headers: Object.freeze(headers),
      body: serialized
    })
  });
}

function outputTextFromCompatible(data) {
  const choice = Array.isArray(data?.choices) ? data.choices[0] : null;
  const finishReason = text(choice?.finish_reason).toLowerCase();
  if (["length", "content_filter"].includes(finishReason)) {
    throw new StudyUnitProviderError(
      finishReason === "length" ? "provider_output_incomplete" : "provider_refusal",
      finishReason === "length"
        ? "O serviço interrompeu a sugestão antes de concluí-la."
        : "O serviço não produziu uma sugestão para este pedido."
    );
  }
  const content = choice?.message?.content;
  return typeof content === "string" ? content : "";
}

export function parseStudyUnitProviderOutput(providerId, data) {
  if (!plainObject(data)) {
    throw new StudyUnitProviderError(
      "provider_response_invalid",
      "O serviço devolveu uma resposta inválida."
    );
  }
  if (!Object.hasOwn(STUDY_PROVIDERS, providerId)) {
    throw new StudyUnitProviderError("provider_not_selected", "Escolha um serviço.");
  }
  const raw = outputTextFromCompatible(data);
  if (!text(raw)) {
    throw new StudyUnitProviderError(
      "provider_response_empty",
      "O serviço não devolveu uma sugestão."
    );
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new StudyUnitProviderError(
      "provider_structured_output_invalid",
      "A sugestão não respeitou o formato estruturado exigido."
    );
  }
}

function attemptSignal(parentSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromParent = () => controller.abort(parentSignal?.reason);
  if (parentSignal?.aborted) abortFromParent();
  else parentSignal?.addEventListener?.("abort", abortFromParent, { once: true });
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose() {
      globalThis.clearTimeout(timer);
      parentSignal?.removeEventListener?.("abort", abortFromParent);
    }
  };
}

function transientFetchFailure(error) {
  return error instanceof TypeError && error?.name !== "AbortError";
}

async function boundedProviderResponseJson(response) {
  const declaredLength = Number(response.headers?.get?.("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PROVIDER_RESPONSE_BYTES) {
    throw new StudyUnitProviderError(
      "provider_response_too_large",
      "O serviço devolveu uma resposta maior que o limite seguro."
    );
  }
  if (typeof response.body?.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    let source = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const bytes = value instanceof Uint8Array ? value : new Uint8Array(value || []);
        total += bytes.byteLength;
        if (total > MAX_PROVIDER_RESPONSE_BYTES) {
          await reader.cancel?.();
          throw new StudyUnitProviderError(
            "provider_response_too_large",
            "O serviço devolveu uma resposta maior que o limite seguro."
          );
        }
        source += decoder.decode(bytes, { stream: true });
      }
      source += decoder.decode();
      return JSON.parse(source);
    } finally {
      reader.releaseLock?.();
    }
  }
  if (typeof response.text === "function") {
    const source = await response.text();
    if (new TextEncoder().encode(source).byteLength > MAX_PROVIDER_RESPONSE_BYTES) {
      throw new StudyUnitProviderError(
        "provider_response_too_large",
        "O serviço devolveu uma resposta maior que o limite seguro."
      );
    }
    return JSON.parse(source);
  }
  return response.json();
}

async function providerResponseError(response) {
  let failureCode = "";
  try {
    const payload = await boundedProviderResponseJson(response);
    failureCode = text(payload?.error?.code || payload?.code).toLowerCase();
  } catch {
    await response.body?.cancel?.().catch(() => undefined);
  }
  const status = Number(response.status);
  if (failureCode === "provider_timeout") {
    return new StudyUnitProviderError(
      "provider_timeout",
      "O serviço demorou além do limite configurado."
    );
  }
  if (failureCode === "provider_auth_failed") {
    return new StudyUnitProviderError(
      "provider_auth_failed",
      "O serviço recusou a credencial informada."
    );
  }
  if (APP_SESSION_FAILURE_CODES.has(failureCode)) {
    return new StudyUnitProviderError(
      "provider_session_invalid",
      "Sua sessão expirou. Entre novamente para usar a assistência."
    );
  }
  if (failureCode === "insufficient_scope") {
    return new StudyUnitProviderError(
      "provider_request_rejected",
      "Sua conta não tem permissão para usar a assistência."
    );
  }
  const retryable = RETRYABLE_HTTP_STATUS.has(status);
  return new StudyUnitProviderError(
    retryable ? "provider_temporarily_unavailable" :
      status === 401 || status === 403
        ? "provider_auth_failed"
        : "provider_request_rejected",
    retryable
      ? "O serviço de linguagem está temporariamente indisponível."
      : status === 401 || status === 403
        ? "O serviço recusou a credencial informada."
        : "O serviço recusou o pedido de assistência.",
    { retryable }
  );
}

async function fetchAttempt(fetchImpl, request, config, parentSignal) {
  const scoped = attemptSignal(parentSignal, config.timeoutMs);
  try {
    const response = await fetchImpl(request.url, { ...request.init, signal: scoped.signal });
    if (!response || typeof response.ok !== "boolean" ||
        (typeof response.json !== "function" && typeof response.text !== "function" &&
         typeof response.body?.getReader !== "function")) {
      throw new StudyUnitProviderError(
        "provider_response_invalid",
        "O serviço devolveu uma resposta inválida."
      );
    }
    if (!response.ok) {
      throw await providerResponseError(response);
    }
    try {
      return await boundedProviderResponseJson(response);
    } catch (error) {
      if (error instanceof StudyUnitProviderError) throw error;
      throw new StudyUnitProviderError(
        "provider_response_invalid",
        "O serviço devolveu uma resposta inválida."
      );
    }
  } catch (error) {
    if (parentSignal?.aborted) {
      throw new StudyUnitProviderError("provider_cancelled", "O pedido foi cancelado.");
    }
    if (scoped.timedOut()) {
      throw new StudyUnitProviderError(
        "provider_timeout",
        "O serviço demorou além do limite configurado."
      );
    }
    if (error instanceof StudyUnitProviderError) throw error;
    if (transientFetchFailure(error)) {
      throw new StudyUnitProviderError(
        "provider_network_failure",
        "Não foi possível alcançar o serviço de linguagem.",
        { retryable: true }
      );
    }
    throw new StudyUnitProviderError(
      "provider_request_failed",
      "Não foi possível concluir o pedido de assistência."
    );
  } finally {
    scoped.dispose();
  }
}

export async function callStudyUnitProvider({
  config,
  request,
  fetchImpl = globalThis.fetch,
  signal
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new StudyUnitProviderError(
      "provider_fetch_unavailable",
      "Este dispositivo não oferece conexão com serviços de linguagem."
    );
  }
  if (globalThis.navigator?.onLine === false) {
    throw new StudyUnitProviderError(
      "provider_offline",
      "A Assistência por IA fica disponível quando a conexão voltar."
    );
  }
  // Uma conexão interrompida pode já ter gerado cobrança. Só o usuário repete o envio.
  const data = await fetchAttempt(fetchImpl, request, config, signal);
  checkGatewayRoute(config, data);
  return parseStudyUnitProviderOutput(config.providerId, data);
}
