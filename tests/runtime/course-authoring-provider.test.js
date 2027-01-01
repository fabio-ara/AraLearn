import assert from "node:assert/strict";
import test from "node:test";

import {
  COURSE_TURN_PREFIX,
  inferCourseTurn
} from "../../src/assist/courseAuthoringProvider.js";
import { STUDY_UNIT_PROVIDER_LIMITS } from "../../src/generation/providers/studyUnitAssistanceProviders.js";

const SECRET = "sk-test-secret-course-authoring-0001";
const SESSION = "123e4567-e89b-42d3-a456-426614174000";
const SYSTEM = COURSE_TURN_PREFIX + "Oriente a escrita de uma unidade.";
const CONTEXT = { etapa: "planejamento", objetivo: "Explicar frações" };
const USAGE_KEYS = [
  "providerId", "model", "returnedModel", "input", "output",
  "cacheHit", "cacheMiss", "elapsedMs", "requestBytes", "responseBytes", "finishReason"
].sort();

function responseJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function successPayload(content = { resposta: "Pronto" }, model = "deepseek-flash-2026") {
  return {
    model,
    choices: [{
      finish_reason: "stop",
      message: {
        content: JSON.stringify(content),
        reasoning_content: "RACIOCÍNIO INTERNO NÃO EXPOR"
      }
    }],
    usage: {
      prompt_tokens: 120,
      completion_tokens: 45,
      prompt_cache_hit_tokens: 80,
      prompt_cache_miss_tokens: 40
    }
  };
}

function params(overrides = {}) {
  return {
    config: { providerId: "deepseek", model: "deepseek-flash", apiKey: SECRET },
    sessionId: SESSION,
    system: SYSTEM,
    context: CONTEXT,
    ...overrides
  };
}

test("o Flash 1214 usa somente Token Pass e não repete a chamada sem rede, credencial ou franquia", async () => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  for (const [status, code] of [[200], [0, "provider_network_failure"], [401, "provider_auth_failed"],
    [402, "provider_pass_unavailable"], [429, "provider_pass_unavailable"], [403, "provider_pass_unavailable"]]) {
    let calls = 0;
    const promise = inferCourseTurn(params({ config, requestGo: assert.fail, fetchImpl: async (url, init) => {
      calls++;
      assert.equal(url, "https://ai-gateway.vercel.sh/v1/chat/completions");
      assert.equal(init.redirect, "error");
      assert.equal(init.credentials, "omit");
      assert.equal(init.headers.authorization, "Bearer " + SECRET);
      assert.ok(!init.body.includes(SECRET));
      const body = JSON.parse(init.body);
      assert.equal(body.model, config.model);
      assert.deepEqual(body.providerOptions, { gateway: { only: ["token-pass"] } });
      assert.equal(body.service_tier, undefined);
      assert.deepEqual(body.reasoning, { effort: "max" });
      for (const name of ["thinking", "reasoning_effort", "temperature"]) assert.ok(!(name in body));
      if (!status) throw new TypeError("offline");
      return responseJson(status === 200 ? successPayload({ ok: true }, config.model)
        : { error: { code: "no_providers_available" } }, status);
    } }));
    if (code) await assert.rejects(promise, { code });
    else assert.deepEqual(await promise, { ok: true });
    assert.equal(calls, 1);
  }
});

test("a proposta com várias fontes ganha espaço sem ampliar perguntas e conferências", async () => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  const anexos = [{ numero: 1 }, { numero: 2 }];
  const budgets = [];
  for (const item of [{}, { anexos: anexos.slice(0, 1) }, { anexos }, { anexos, curso: { revisao: 1 } },
    { anexos, proximoPasso: { operacao: "conferir_fundamento" } }]) {
    await inferCourseTurn(params({ config, context: { etapa: "conversa", ...item },
      fetchImpl: async (_url, init) => {
        budgets.push(JSON.parse(init.body).max_tokens);
        return responseJson(successPayload({ ok: true }, config.model));
      } }));
  }
  assert.deepEqual(budgets, [8192, 8192, 16384, 8192, 8192]);
});

test("o Flash 1214 abre espaço extra só ao recuperar uma resposta de autoria truncada", async () => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  const budgets = [];
  for (const codigo of ["invalid_turn", "provider_output_incomplete"]) {
    await inferCourseTurn(params({ config, context: { etapa: "producao", resultados: [{ resultado: { codigo } }] },
      fetchImpl: async (_url, init) => {
        budgets.push(JSON.parse(init.body).max_tokens);
        return responseJson(successPayload({ ok: true }, config.model));
      } }));
  }
  assert.deepEqual(budgets, [16384, 24576]);
});

test("a reescrita de uma tela recebe espaço de produção e a conferência conserva o limite focal", async () => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  const sent = [];
  for (const operacao of ["editar_tela", "fundamentar_emenda"]) {
    await inferCourseTurn(params({ config, context: { etapa: "revisao", proximoPasso: { operacao } },
      fetchImpl: async (_url, init) => {
        const request = JSON.parse(init.body);
        sent.push([request.max_tokens, request.reasoning.effort]);
        return responseJson(successPayload({ ok: true }, config.model));
      } }));
  }
  assert.deepEqual(sent, [[16384, "max"], [8192, "max"]]);
});

test("uma conferência interrompida por comprimento preserva os dados e o esforço no reenvio focal", async () => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  const sent = [];
  for (const recoverLength of [false, true]) {
    await inferCourseTurn({ ...params({ config, context: { etapa: "revisao", proximoPasso: { operacao: "conferir_comentarios" } },
      fetchImpl: async (_url, init) => {
        sent.push(JSON.parse(init.body));
        return responseJson(successPayload({ ok: true }, config.model));
      } }), recoverLength });
  }
  assert.equal(sent[0].max_tokens, 8192);
  assert.deepEqual(sent[1], { ...sent[0], max_tokens: 24576 });
});

test("a escolha explícita do Pro chega ao serviço e à medição sem fallback", async () => {
  const usages = [];
  const model = "deepseek-v4-pro";
  await inferCourseTurn(params({
    config: { providerId: "deepseek", model, apiKey: SECRET },
    fetchImpl: async (_url, init) => {
      assert.equal(JSON.parse(init.body).model, model);
      return responseJson(successPayload({ resposta: "Certo" }, model));
    }, onUsage: usage => usages.push(usage)
  }));
  assert.equal(usages[0].model, model);
  assert.equal(usages[0].returnedModel, model);
});

test("DeepSeek direto monta o contrato fechado e comprova o uso", async () => {
  let captured;
  const usages = [];
  let callbackFinished = false;
  const result = await inferCourseTurn(params({
    config: {
      providerId: "deepseek",
      model: "deepseek-flash",
      apiKey: SECRET,
      endpoint: "https://invalid.example/chat",
      timeoutMs: 1
    },
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return responseJson(successPayload());
    },
    onUsage: async (usage) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      usages.push(usage);
      callbackFinished = true;
    }
  }));

  assert.deepEqual(result, { resposta: "Pronto" });
  assert.equal(callbackFinished, true);
  assert.equal(JSON.stringify(result).includes("RACIOCÍNIO INTERNO"), false);
  assert.equal(captured.url, "https://api.deepseek.com/chat/completions");
  assert.equal(captured.init.method, "POST");
  assert.equal(captured.init.redirect, "error");
  assert.equal(captured.init.credentials, "omit");
  assert.equal(captured.init.referrerPolicy, "no-referrer");
  assert.ok(captured.init.signal instanceof AbortSignal);
  assert.equal(captured.init.headers.authorization, `Bearer ${SECRET}`);
  assert.equal(captured.init.headers["content-type"], "application/json");
  assert.equal(captured.url.includes(SECRET) || captured.init.body.includes(SECRET), false);

  const body = JSON.parse(captured.init.body);
  assert.deepEqual(Object.keys(body).sort(), [
    "max_tokens", "messages", "model", "reasoning_effort", "response_format", "thinking"
  ]);
  assert.equal(body.model, "deepseek-flash");
  assert.equal(body.max_tokens, 16384);
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.deepEqual(body.thinking, { type: "enabled" });
  assert.equal(body.reasoning_effort, "max");
  assert.deepEqual(body.messages, [
    { role: "system", content: SYSTEM },
    { role: "user", content: JSON.stringify(CONTEXT) }
  ]);

  assert.equal(usages.length, 1);
  const usage = usages[0];
  assert.deepEqual(Object.keys(usage).sort(), USAGE_KEYS);
  assert.ok(usage.responseBytes > 0);
  assert.equal(usage.providerId, "deepseek");
  assert.equal(usage.model, "deepseek-flash");
  assert.equal(usage.returnedModel, "deepseek-flash-2026");
  assert.equal(usage.input, 120);
  assert.equal(usage.output, 45);
  assert.equal(usage.cacheHit, 80);
  assert.equal(usage.cacheMiss, 40);
  assert.equal(usage.requestBytes, new TextEncoder().encode(captured.init.body).byteLength);
  assert.equal(usage.finishReason, "stop");
  assert.equal(typeof usage.elapsedMs, "number");
  assert.ok(usage.elapsedMs >= 0);
  assert.equal(JSON.stringify(usage).includes(SECRET), false);
});

test("OpenCode Go passa somente pelo requestGo autenticado", async () => {
  let directCalls = 0;
  let received;
  let usage;
  const result = await inferCourseTurn(params({
    config: {
      providerId: "opencode-go",
      model: "deepseek-v4.1-flash",
      apiKey: SECRET
    },
    fetchImpl: async () => {
      directCalls += 1;
      throw new Error("O Go não pode chamar o fetch direto.");
    },
    requestGo: async (args) => {
      received = args;
      return responseJson(successPayload({ ok: true }, "deepseek-v4.1-flash-rc"));
    },
    onUsage: (value) => { usage = value; }
  }));

  assert.deepEqual(result, { ok: true });
  assert.equal(directCalls, 0);
  assert.equal(received.apiKey, SECRET);
  assert.equal(received.sessionId, SESSION);
  assert.ok(received.signal instanceof AbortSignal);
  assert.equal(received.request.model, "deepseek-v4.1-flash");
  assert.equal(received.request.max_tokens, 8192);
  assert.deepEqual(received.request.response_format, { type: "json_object" });
  assert.deepEqual(received.request.thinking, undefined);
  assert.deepEqual(received.request.messages, [
    { role: "system", content: SYSTEM },
    { role: "user", content: JSON.stringify(CONTEXT) }
  ]);
  assert.equal(usage.providerId, "opencode-go");
  assert.equal(usage.model, "deepseek-v4.1-flash");
  assert.equal(usage.returnedModel, "deepseek-v4.1-flash-rc");
  assert.equal(usage.input, 120);
  assert.equal(usage.finishReason, "stop");
});

test("valida pares, sessão, prefixo, etapa e tamanho antes do transporte", async () => {
  let transportCalls = 0;
  const fetchImpl = async () => {
    transportCalls += 1;
    return responseJson(successPayload());
  };
  const requestGo = async () => {
    transportCalls += 1;
    return responseJson(successPayload());
  };
  const cases = [
    [{ config: null }, "provider_not_selected"],
    [{ config: { providerId: "__proto__", model: "deepseek-flash", apiKey: SECRET } },
      "provider_not_selected"],
    [{ config: { providerId: "gemini", model: "deepseek-flash", apiKey: SECRET } },
      "provider_not_selected"],
    [{ config: { providerId: "deepseek", model: "deepseek-v4-pro-invalido", apiKey: SECRET } },
      "provider_model_invalid"],
    [{ config: { providerId: "deepseek", model: "deepseek-v4.1-flash", apiKey: SECRET } },
      "provider_model_invalid"],
    [{ config: { providerId: "opencode-go", model: "deepseek-flash", apiKey: SECRET } },
      "provider_model_invalid"],
    [{ config: { providerId: "deepseek", model: "deepseek-flash", apiKey: "" } },
      "provider_credential_missing"],
    [{ config: { providerId: "deepseek", model: "deepseek-flash", apiKey: "chave\nmaliciosa" } },
      "provider_credential_missing"],
    [{ sessionId: "sessao-1" }, "provider_request_invalid"],
    [{ sessionId: SESSION + "\n" }, "provider_request_invalid"],
    [{ system: "Sistema sem o prefixo fixo." }, "provider_request_invalid"],
    [{ context: { etapa: "outra" } }, "provider_request_invalid"],
    [{ context: { objetivo: "sem etapa" } }, "provider_request_invalid"],
    [{ context: [] }, "provider_request_invalid"],
    [{ context: { etapa: "conversa", invalido: 1n } }, "provider_request_invalid"],
    [{ context: { etapa: "conversa", texto: SECRET } }, "provider_request_invalid"]
  ];
  for (const [override, code] of cases) {
    const usages = [];
    await assert.rejects(
      () => inferCourseTurn(params({
        ...override,
        fetchImpl,
        requestGo,
        onUsage: (usage) => usages.push(usage)
      })),
      (error) => error.code === code && !error.message.includes(SECRET)
    );
    assert.equal(usages.length, 1);
    assert.equal(usages[0].returnedModel, null);
    assert.equal(usages[0].input, null);
    assert.equal(usages[0].finishReason, null);
    assert.equal(typeof usages[0].elapsedMs, "number");
  }
  const invalidContextUsage = [];
  await assert.rejects(() => inferCourseTurn(params({
    context: { etapa: "inexistente" },
    fetchImpl,
    requestGo,
    onUsage: (usage) => invalidContextUsage.push(usage)
  })), (error) => error.code === "provider_request_invalid");
  assert.equal(invalidContextUsage[0].providerId, "deepseek");
  assert.equal(invalidContextUsage[0].model, "deepseek-flash");
  assert.equal(invalidContextUsage[0].requestBytes, null);

  const hugeUsage = [];
  await assert.rejects(() => inferCourseTurn(params({
    context: { etapa: "conversa", texto: "x".repeat(225 * 1024) },
    fetchImpl,
    requestGo,
    onUsage: (usage) => hugeUsage.push(usage)
  })), (error) => error.code === "assistance_input_too_large");
  assert.ok(hugeUsage[0].requestBytes > 225 * 1024);
  assert.equal(transportCalls, 0);
});

test("só devolve objeto JSON completo quando finish_reason é stop", async () => {
  const cut = await (async () => {
    let usage;
    await assert.rejects(() => inferCourseTurn(params({
      fetchImpl: async () => responseJson({
        model: "deepseek-flash-cortado",
        choices: [{ finish_reason: "length", message: { content: "{\"parcial\":" } }],
        usage: { prompt_tokens: 10, completion_tokens: 8 }
      }),
      onUsage: (value) => { usage = value; }
    })), (error) => error.code === "provider_output_incomplete");
    assert.equal(usage.finishReason, "length");
    assert.equal(usage.returnedModel, "deepseek-flash-cortado");
    assert.equal(usage.input, 10);
    assert.equal(usage.output, 8);
  });
  await cut;

  for (const [payload, code, finishReason] of [
    [{ choices: [{ finish_reason: "content_filter", message: { content: "" } }] },
      "provider_refusal", "content_filter"],
    [{ choices: [{ finish_reason: "tool_calls", message: { content: "{}" } }] },
      "provider_output_incomplete", "tool_calls"],
    [{ choices: [{ finish_reason: "stop", message: { content: "não é json" } }] },
      "provider_structured_output_invalid", "stop"],
    [{ choices: [{ finish_reason: "stop", message: { content: "[1,2]" } }] },
      "provider_structured_output_invalid", "stop"],
    [{ choices: [{ finish_reason: "stop", message: { content: "null" } }] },
      "provider_structured_output_invalid", "stop"],
    [{ choices: [{ finish_reason: "stop", message: { content: "" } }] },
      "provider_structured_output_invalid", "stop"],
    [{ choices: [] }, "provider_response_invalid", null]
  ]) {
    let usage;
    await assert.rejects(() => inferCourseTurn(params({
      fetchImpl: async () => responseJson(payload),
      onUsage: (value) => { usage = value; }
    })), (error) => error.code === code);
    assert.equal(usage.finishReason, finishReason);
    assert.equal(usage.input, null);
  }

  const reasoning = await inferCourseTurn(params({
    fetchImpl: async () => responseJson(successPayload({ ok: true }))
  }));
  assert.deepEqual(reasoning, { ok: true });
});

test("429 e 5xx são transitórios, sem retry e sem refletir segredos", async () => {
  for (const status of [429, 500, 502, 503, 504]) {
    let calls = 0;
    let usage;
    await assert.rejects(() => inferCourseTurn(params({
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify({
          error: { message: SECRET, code: "codigo_hostil" }
        }), { status, headers: { "Content-Type": "application/json" } });
      },
      onUsage: (value) => { usage = value; }
    })), (error) => error.code === "provider_temporarily_unavailable" &&
      error.retryable === true && !error.message.includes(SECRET));
    assert.equal(calls, 1);
    assert.equal(JSON.stringify(usage).includes(SECRET), false);
    assert.equal(usage.input, null);
    assert.equal(usage.output, null);
    assert.equal(usage.cacheHit, null);
    assert.equal(usage.cacheMiss, null);
    assert.equal(usage.returnedModel, null);
    assert.equal(usage.finishReason, null);
    assert.equal(usage.providerId, "deepseek");
    assert.equal(usage.model, "deepseek-flash");
    assert.equal(typeof usage.requestBytes, "number");
    assert.equal(typeof usage.elapsedMs, "number");
  }
});

test("classifica autenticação, sessão, escopo, pedido e timeout sem vazar", async () => {
  const cases = [
    [402, { error: { message: SECRET } }, "provider_insufficient_balance", false],
    [401, { error: { code: "provider_auth_failed" } }, "provider_auth_failed", false],
    [403, { error: { code: "provider_auth_failed" } }, "provider_auth_failed", false],
    [401, { ok: false, error: { code: "authentication_required" } },
      "provider_session_invalid", false],
    [403, { ok: false, error: { code: "insufficient_scope" } },
      "provider_request_rejected", false],
    [504, { error: { code: "provider_timeout" } }, "provider_timeout", false],
    [400, { error: { message: SECRET } }, "provider_request_rejected", false]
  ];
  for (const [status, body, code, retryable] of cases) {
    let calls = 0;
    let usage;
    await assert.rejects(() => inferCourseTurn(params({
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify(body), {
          status, headers: { "Content-Type": "application/json" }
        });
      },
      onUsage: (value) => { usage = value; }
    })), (error) => error.code === code && error.retryable === retryable &&
      !error.message.includes(SECRET));
    assert.equal(calls, 1);
    assert.equal(JSON.stringify(usage).includes(SECRET), false);
    assert.equal(usage.finishReason, null);
  }

  let networkCalls = 0;
  let networkUsage;
  await assert.rejects(() => inferCourseTurn(params({
    fetchImpl: async () => {
      networkCalls += 1;
      throw new TypeError(SECRET);
    },
    onUsage: (value) => { networkUsage = value; }
  })), (error) => error.code === "provider_network_failure" &&
    error.retryable === true && !error.message.includes(SECRET));
  assert.equal(networkCalls, 1);
  assert.equal(JSON.stringify(networkUsage).includes(SECRET), false);
});

test("limita o transporte da resposta, rejeita eco da chave e exige requestGo no Go", async () => {
  let cancelled = false;
  await assert.rejects(() => inferCourseTurn(params({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(
            STUDY_UNIT_PROVIDER_LIMITS.maximumResponseBytes + 1
          ));
        },
        cancel() { cancelled = true; }
      })
    })
  })), (error) => error.code === "provider_response_too_large");
  assert.equal(cancelled, true);

  for (const payload of [
    { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ eco: SECRET }) } }] },
    { model: SECRET, choices: [{ finish_reason: "stop", message: { content: "{}" } }] }
  ]) {
    let usage;
    await assert.rejects(() => inferCourseTurn(params({
      fetchImpl: async () => responseJson(payload),
      onUsage: (value) => { usage = value; }
    })), (error) => error.code === "provider_response_invalid" &&
      !error.message.includes(SECRET));
    assert.equal(JSON.stringify(usage).includes(SECRET), false);
  }

  await assert.rejects(() => inferCourseTurn(params({
    fetchImpl: async () => new Response("{", { status: 200 })
  })), (error) => error.code === "provider_response_invalid");

  let goCalls = 0;
  await assert.rejects(() => inferCourseTurn(params({
    config: { providerId: "opencode-go", model: "deepseek-v4.1-flash", apiKey: SECRET },
    fetchImpl: async () => { goCalls += 1; return responseJson(successPayload()); }
  })), (error) => error.code === "provider_fetch_unavailable");
  assert.equal(goCalls, 0);

  await assert.rejects(() => inferCourseTurn(params({
    fetchImpl: null
  })), (error) => error.code === "provider_fetch_unavailable");
});

test("cancelamento e prazo interrompem o transporte e esperam onUsage", async () => {
  const abort = new AbortController();
  let calls = 0;
  let usage;
  const pending = inferCourseTurn(params({
    signal: abort.signal,
    fetchImpl: (_url, { signal }) => {
      calls += 1;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(new DOMException("abortado", "AbortError"));
        }, { once: true });
      });
    },
    onUsage: async (value) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      usage = value;
    }
  }));
  abort.abort();
  await assert.rejects(pending, (error) => error.code === "provider_cancelled");
  assert.equal(calls, 1);
  assert.equal(usage.returnedModel, null);
  assert.equal(usage.input, null);
  assert.equal(typeof usage.requestBytes, "number");
  assert.equal(typeof usage.elapsedMs, "number");

  const before = new AbortController();
  before.abort();
  let beforeCalls = 0;
  await assert.rejects(() => inferCourseTurn(params({
    signal: before.signal,
    fetchImpl: async () => {
      beforeCalls += 1;
      return responseJson(successPayload());
    }
  })), (error) => error.code === "provider_cancelled");
  assert.equal(beforeCalls, 0);
});

test("a recuperação longa pode completar após 270 s, com cancelamento e prazo finito", async (t) => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (const end of ["stop", "cancel", "timeout"]) {
      let finish, active;
      const cancel = new AbortController();
      const answer = inferCourseTurn(params({ config, recoverLength: true, signal: cancel.signal,
        fetchImpl: (_url, { signal }) => {
          active = signal;
          return new Promise(resolve => { finish = resolve; });
        } }));
      t.mock.timers.tick(300_000);
      assert.equal(active.aborted, false);
      if (end === "stop") {
        finish(responseJson(successPayload({ ok: true }, config.model)));
        assert.deepEqual(await answer, { ok: true });
      } else {
        if (end === "cancel") cancel.abort();
        else t.mock.timers.tick(105_000);
        await assert.rejects(answer, { code: end === "cancel" ? "provider_cancelled" : "provider_timeout" });
        assert.equal(active.aborted, true);
      }
    }
  } finally {
    t.mock.timers.reset();
  }
});

test("o prazo da autoria no gateway acompanha a saída sem repetir a solicitação", async (t) => {
  const config = { providerId: "vercel", model: "deepseek/deepseek-v4.1-flash-1214", apiKey: SECRET };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (const [etapa, tokens, elapsed, end] of [
      ["conversa", 8192, 270_000, "timeout"],
      ["planejamento", 16384, 315_000, "stop"],
      ["producao", 16384, 305_000, "cancel"],
      ["producao", 16384, 330_000, "timeout"]
    ]) {
      let finish, active;
      let calls = 0;
      const cancel = new AbortController();
      const answer = inferCourseTurn(params({
        config, context: { etapa }, signal: cancel.signal,
        fetchImpl: (_url, { body, signal }) => {
          active = signal;
          calls += 1;
          assert.equal(JSON.parse(body).max_tokens, tokens);
          return new Promise(resolve => { finish = resolve; });
        }
      }));
      t.mock.timers.tick(elapsed);
      assert.equal(active.aborted, end === "timeout");
      if (end === "stop") {
        finish(responseJson(successPayload({ ok: true }, config.model)));
        assert.deepEqual(await answer, { ok: true });
      } else {
        if (end === "cancel") cancel.abort();
        await assert.rejects(answer, { code: end === "cancel" ? "provider_cancelled" : "provider_timeout" });
      }
      assert.equal(calls, 1);
    }
  } finally {
    t.mock.timers.reset();
  }
});

test("o prazo local de 270s vira provider_timeout sem retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let calls = 0;
    let usage;
    const pending = inferCourseTurn(params({
      fetchImpl: () => {
        calls += 1;
        return new Promise(() => undefined);
      },
      onUsage: (value) => { usage = value; }
    }));
    assert.equal(calls, 1);
    t.mock.timers.tick(270_000);
    await assert.rejects(pending, (error) => error.code === "provider_timeout");
    assert.equal(calls, 1);
    assert.equal(usage.finishReason, null);
  } finally {
    t.mock.timers.reset();
  }
});
