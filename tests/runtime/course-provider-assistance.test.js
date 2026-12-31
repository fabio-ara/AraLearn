import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildStudyUnitProviderRequest,
  callStudyUnitProvider,
  normalizeStudyUnitProviderConfig,
  parseStudyUnitProviderOutput,
  STUDY_UNIT_PROVIDER_LIMITS
} from "../../src/generation/providers/studyUnitAssistanceProviders.js";
import {
  COURSE_ASSISTANCE_MODEL_PRESETS,
  createCourseProviderSession
} from "../../src/ui/CourseProviderAssistance.js";

const RUNTIME = Object.freeze({
  developmentRuntime: true,
  assistAllowedOrigins: Object.freeze([
    "https://opencode.ai",
    "https://api.deepseek.com",
    "https://ai-gateway.vercel.sh"
  ])
});

function jsonResponse(data, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return data; }
  };
}

function providerOutput(providerId, value) {
  const content = JSON.stringify(value);
  return { choices: [{ finish_reason: "stop", message: { content } }] };
}

test("sessão contextual mantém configuração em memória e zera a credencial ao destruir", () => {
  const session = createCourseProviderSession();
  session.update({
    providerId: "deepseek",
    model: "deepseek-flash",
    apiKey: "segredo-da-sessao",
    timeoutMs: 45_000
  });
  assert.equal(session.read().apiKey, "segredo-da-sessao");
  assert.deepEqual(session.snapshot(), {
    providerId: "deepseek",
    model: "deepseek-flash",
    hasCredential: true,
    destroyed: false
  });
  assert.doesNotMatch(JSON.stringify(session.snapshot()), /segredo-da-sessao/u);
  assert.deepEqual([...new Set(COURSE_ASSISTANCE_MODEL_PRESETS.map(item => item.providerId))],
    ["deepseek", "opencode-go", "vercel"]);
  session.destroy();
  assert.equal(session.snapshot().hasCredential, false);
  assert.equal(session.snapshot().destroyed, true);
  assert.throws(() => session.read(), /sessão de assistência foi encerrada/u);
});

test("runtime autenticado oferece assistência no Estudo sem carregar a antiga superfície", () => {
  const source = readFileSync(new URL("../../public/main.js", import.meta.url), "utf8");
  assert.match(source, /courseProviderSession\s*=\s*visitor\s*\?\s*null\s*:\s*createCourseProviderSession\(\{ store: courseLocalStore, api: courseApi \}\)/u);
  assert.match(source,
    /createCourseStudyApplication\(\{[\s\S]*?providerAssistanceSession:\s*courseProviderSession/u);
  assert.doesNotMatch(source, /createCourseAuthoringSurface|onOpenStudyContent/u);
  assert.match(source,
    /function quiesceAraLearnAuthenticatedInteractions\(\)[\s\S]*?courseProviderSession\?\.destroy\?\.\(\)/u);
});

test("cada modelo usa somente a origem oficial, credencial separada, JSON e teto por operação", () => {
  for (const { providerId, value: model } of COURSE_ASSISTANCE_MODEL_PRESETS) {
    const config = normalizeStudyUnitProviderConfig({ providerId, model, apiKey: "secret-test" }, RUNTIME);
    const schema = { type: "object" };
    const request = buildStudyUnitProviderRequest(config, {
      system: "Sistema", prompt: "Pedido", schema, maxTokens: 1200
    });
    assert.equal(request.url, providerId === "vercel" ? "https://ai-gateway.vercel.sh/v1/chat/completions"
      : providerId === "deepseek" ? "https://api.deepseek.com/chat/completions"
      : "https://opencode.ai/inference/go/v1/chat/completions");
    assert.equal(request.init.headers.authorization, "Bearer secret-test");
    assert.equal(request.init.redirect, "error");
    assert.equal(request.init.credentials, "omit");
    assert.doesNotMatch(request.url + request.init.body, /secret-test/u);
    const body = JSON.parse(request.init.body);
    if (providerId === "vercel") assert.deepEqual(body.providerOptions, { gateway: { only: ["token-pass"] } });
    assert.equal(body.response_format.type, "json_object");
    assert.ok(body.messages[0].content.endsWith(JSON.stringify(schema)));
    if (providerId === "vercel") {
      assert.deepEqual(body.reasoning, { effort: "max" });
      assert.ok(!("thinking" in body || "reasoning_effort" in body));
    }
    if (providerId === "deepseek") {
      assert.equal(body.reasoning_effort, "max");
      assert.deepEqual(body.thinking, { type: "enabled" });
    }
    assert.ok(!("temperature" in body));
    assert.ok(body.max_tokens > 1200);
    assert.equal(body.model, model);
    assert.equal(body.messages[1].content, "Pedido");
    assert.deepEqual(parseStudyUnitProviderOutput(providerId,
      providerOutput(providerId, { message: "Olá" })), { message: "Olá" });
    assert.throws(() => buildStudyUnitProviderRequest({ ...config, endpoint: "https://example.org" }, {}),
      error => error.code === "provider_endpoint_mismatch");
  }
  for (const providerId of ["gemini", "openai", "__proto__"]) {
    assert.throws(() => normalizeStudyUnitProviderConfig({
      providerId, model: "deepseek-flash", apiKey: "secret-test"
    }, RUNTIME), error => error.code === "provider_not_selected");
  }
  assert.throws(() => normalizeStudyUnitProviderConfig({
    providerId: "deepseek", model: "qwen3.7-plus", apiKey: "secret-test"
  }, RUNTIME), error => error.code === "provider_model_invalid");
});

test("adaptadores distinguem recusa, credencial, cota e chave ausente sem chamadas reais", async () => {
  assert.throws(() => normalizeStudyUnitProviderConfig({
    providerId: "deepseek", model: "deepseek-flash", apiKey: ""
  }, RUNTIME), (error) => error.code === "provider_credential_missing");
  for (const providerId of ["opencode-go", "deepseek"]) {
    for (const reason of ["content_filter", "length"]) {
      assert.throws(() => parseStudyUnitProviderOutput(providerId,
        { choices: [{ finish_reason: reason, message: { content: "" } }] }),
      error => error.code === (reason === "length" ? "provider_output_incomplete" : "provider_refusal"));
    }
  }
  const config = normalizeStudyUnitProviderConfig({
    providerId: "deepseek",
    model: "deepseek-v4-pro",
    apiKey: "stub"
  }, RUNTIME);
  const request = buildStudyUnitProviderRequest(config, {
    system: "Sistema",
    prompt: "Pedido",
    schema: { type: "object", properties: {} }
  });
  for (const [status, code, calls] of [
    [401, "provider_auth_failed", 1],
    [403, "provider_auth_failed", 1],
    [429, "provider_temporarily_unavailable", 1]
  ]) {
    let count = 0;
    await assert.rejects(callStudyUnitProvider({
      config,
      request,
      fetchImpl: async () => {
        count += 1;
        return jsonResponse({}, { status });
      }
    }), (error) => error.code === code);
    assert.equal(count, calls);
  }
});

test("relay diferencia sessão, permissão, credencial e timeout sem repetir a chamada", async () => {
  const config = normalizeStudyUnitProviderConfig({
    providerId: "deepseek", model: "deepseek-v4-pro", apiKey: "stub-credential"
  }, RUNTIME);
  const request = buildStudyUnitProviderRequest(config, {
    system: "Sistema", prompt: "Pedido", schema: { type: "object", properties: {} }
  });
  for (const [status, body, expectedCode, message] of [
    [401, { error: { code: "provider_auth_failed" } }, "provider_auth_failed", /credencial/u],
    [403, { error: { code: "provider_auth_failed" } }, "provider_auth_failed", /credencial/u],
    [401, { ok: false, error: { code: "authentication_required" } },
      "provider_session_invalid", /sessão/u],
    [403, { ok: false, error: { code: "insufficient_scope" } },
      "provider_request_rejected", /permissão/u],
    [504, { error: { code: "provider_timeout" } }, "provider_timeout", /limite/u]
  ]) {
    let calls = 0;
    await assert.rejects(callStudyUnitProvider({
      config,
      request,
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify(body), {
          status, headers: { "Content-Type": "application/json" }
        });
      }
    }), (error) => error.code === expectedCode && message.test(error.message) &&
      !error.message.includes("stub-credential"));
    assert.equal(calls, 1);
  }
});

test("produção rejeita relay local como provider da assistência", () => {
  const production = {
    assistAllowedOrigins: [
      "https://opencode.ai",
      "https://generativelanguage.googleapis.com",
      "https://api.deepseek.com"
    ]
  };
  assert.throws(() => normalizeStudyUnitProviderConfig({
    providerId: "local", model: "deepseek-flash",
    endpoint: "http://127.0.0.1:4183/v1/chat/completions"
  }, production), /serviço|provider|origem/iu);
});

test("falha transitória não repete um envio cobrável nem reflete dados sensíveis", async () => {
  const secret = "segredo-nao-vaza-em-erro";
  const config = normalizeStudyUnitProviderConfig({
    providerId: "deepseek", model: "deepseek-flash", apiKey: secret
  }, RUNTIME);
  const request = buildStudyUnitProviderRequest(config, {
    system: "Sistema", prompt: "Pedido",
    schema: { type: "object", properties: {} }
  });
  let calls = 0;
  await assert.rejects(callStudyUnitProvider({
    config,
    request,
    fetchImpl: async () => {
      calls += 1;
      throw new TypeError(secret);
    }
  }), (error) => error.code === "provider_network_failure" && !error.message.includes(secret));
  assert.equal(calls, 1);
});

test("resposta acima do teto, timeout e cancelamento interrompem o transporte", async () => {
  const config = normalizeStudyUnitProviderConfig({
    providerId: "deepseek", model: "deepseek-flash", apiKey: "stub-credential"
  }, RUNTIME);
  const request = buildStudyUnitProviderRequest(config, {
    system: "Sistema", prompt: "Pedido", schema: { type: "object", properties: {} }
  });
  let cancelled = false;
  await assert.rejects(callStudyUnitProvider({
    config,
    request,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(STUDY_UNIT_PROVIDER_LIMITS.maximumResponseBytes + 1));
        },
        cancel() { cancelled = true; }
      })
    })
  }), /maior que o limite seguro/u);
  assert.equal(cancelled, true);

  await assert.rejects(callStudyUnitProvider({
    config: { ...config, timeoutMs: 1 },
    request,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    })
  }), (error) => error.code === "provider_timeout");

  const abort = new AbortController();
  const pending = callStudyUnitProvider({
    config: { ...config, timeoutMs: 10_000 },
    request,
    signal: abort.signal,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    })
  });
  abort.abort();
  await assert.rejects(pending, (error) => error.code === "provider_cancelled");
});
