import assert from "node:assert/strict";
import test from "node:test";

import {
  COURSE_TURN_PREFIX,
  inferCourseTurn
} from "../../src/assist/courseAuthoringProvider.js";
import { courseAuthoringGo } from "../../supabase/functions/_shared/aralearn-authoring/courseAuthoringGo.js";
import { AuthoringApiError } from "../../supabase/functions/_shared/aralearn-authoring/errors.js";

const SECRET = "go-test-only-secret-0001";
const SESSION = "123e4567-e89b-42d3-a456-426614174000";
const SYSTEM = COURSE_TURN_PREFIX + "Oriente a autoria de uma unidade.";
const CONTEXT = { etapa: "producao", unidade: "fracoes" };
const GO_URL = "https://opencode.ai/inference/go/v1/chat/completions";

function validBody() {
  return {
    apiKey: SECRET,
    sessionId: SESSION,
    request: {
      model: "deepseek-v4.1-flash",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: JSON.stringify(CONTEXT) }
      ],
      max_tokens: 8192,
      response_format: { type: "json_object" },
      thinking: { type: "disabled" }
    }
  };
}

function upstreamPayload(overrides = {}) {
  return {
    id: "chatcmpl-test",
    model: "deepseek-v4.1-flash-2026",
    choices: [{
      finish_reason: "stop",
      message: {
        content: JSON.stringify({ resposta: "ok" }),
        reasoning_content: "RACIOCÍNIO INTERNO NÃO EXPOR"
      }
    }],
    usage: {
      prompt_tokens: 200,
      completion_tokens: 50,
      total_tokens: 250,
      prompt_cache_hit_tokens: 120,
      prompt_cache_miss_tokens: 80,
      extra: "nao repassar"
    },
    debug: SECRET,
    ...overrides
  };
}

function expectInvalid(body, fetchImpl) {
  return assert.rejects(
    () => courseAuthoringGo(body, new AbortController().signal, fetchImpl),
    (error) => {
      assert.ok(error instanceof AuthoringApiError);
      assert.equal(error.status, 422);
      assert.equal(error.code, "invalid_assistance_request");
      assert.equal(String(error.message).includes(SECRET), false);
      return true;
    }
  );
}

test("Go usa destino fixo, identidade AraLearn, sessão e corpo reconstruído", async () => {
  let captured;
  const body = validBody();
  body.request.tools = ["ignore"];
  body.request.url = "https://invalid.example/injetado";
  body.extra = "campo-ignorado";
  const result = await courseAuthoringGo(
    body,
    new AbortController().signal,
    async (url, init) => {
      captured = { url, init };
      return Response.json(upstreamPayload());
    }
  );

  assert.equal(result.status, 200);
  assert.deepEqual(result.payload, {
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ resposta: "ok" }) } }],
    model: "deepseek-v4.1-flash-2026",
    usage: {
      prompt_tokens: 200,
      completion_tokens: 50,
      prompt_cache_hit_tokens: 120,
      prompt_cache_miss_tokens: 80
    }
  });
  assert.equal(JSON.stringify(result).includes("RACIOCÍNIO INTERNO"), false);
  assert.equal(JSON.stringify(result).includes(SECRET), false);
  assert.equal(JSON.stringify(result).includes("total_tokens"), false);
  assert.equal(JSON.stringify(result).includes("invalid.example"), false);

  assert.equal(captured.url, GO_URL);
  assert.equal(captured.init.method, "POST");
  assert.equal(captured.init.redirect, "error");
  assert.equal(captured.init.credentials, "omit");
  assert.equal(captured.init.referrerPolicy, "no-referrer");
  assert.ok(captured.init.signal instanceof AbortSignal);
  assert.equal(captured.init.headers["Content-Type"], "application/json");
  assert.equal(captured.init.headers["User-Agent"], "AraLearn/1.0");
  assert.equal(captured.init.headers.Authorization, `Bearer ${SECRET}`);
  assert.equal(captured.init.headers["x-opencode-session"], SESSION);
  const sent = JSON.parse(captured.init.body);
  assert.deepEqual(sent, {
    model: "deepseek-v4.1-flash",
    messages: body.request.messages,
    response_format: { type: "json_object" },
    max_tokens: 8192
  });
  assert.equal(captured.init.body.includes(SECRET), false);
  assert.equal(captured.init.body.includes("invalid.example"), false);
  assert.equal(captured.init.body.includes("ignore"), false);
});

test("Go aceita o formato fixo omitido e devolve corte e recusa ao cliente", async () => {
  const minimal = validBody();
  minimal.request = {
    model: "deepseek-v4.1-flash",
    messages: minimal.request.messages,
    max_tokens: 1200
  };
  let sent;
  const ok = await courseAuthoringGo(minimal, new AbortController().signal,
    async (_url, init) => {
      sent = JSON.parse(init.body);
      return Response.json(upstreamPayload());
    });
  assert.equal(ok.status, 200);
  assert.equal(sent.max_tokens, 1200);
  assert.deepEqual(sent.response_format, { type: "json_object" });
  assert.deepEqual(sent.thinking, undefined);

  for (const reason of ["length", "content_filter"]) {
    const result = await courseAuthoringGo(validBody(), new AbortController().signal,
      async () => Response.json({
        choices: [{ finish_reason: reason, message: { content: "{}" } }]
      }));
    assert.equal(result.status, 200);
    assert.equal(result.payload.choices[0].finish_reason, reason);
    assert.equal("model" in result.payload, false);
    assert.equal("usage" in result.payload, false);
  }
});

test("Go valida tudo antes de consumir o destino fixo", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return Response.json(upstreamPayload());
  };
  const withRequest = (patch) => {
    const body = validBody();
    body.request = { ...body.request, ...patch };
    return body;
  };
  const hugeContext = JSON.stringify({
    etapa: "conversa", texto: "x".repeat(225 * 1024)
  });
  const invalids = [
    undefined,
    null,
    [],
    "texto",
    { ...validBody(), apiKey: "short" },
    { ...validBody(), apiKey: "tem espaco aqui" },
    { ...validBody(), apiKey: SECRET + "\n" },
    { ...validBody(), apiKey: 12345678 },
    { ...validBody(), sessionId: "nao-uuid" },
    { ...validBody(), sessionId: "123e4567-e89b-42d3-a456-42661417400" },
    { ...validBody(), sessionId: SESSION + "\n" },
    { ...validBody(), request: null },
    withRequest({ model: "deepseek-flash" }),
    withRequest({ model: "glm-desconhecido" }),
    withRequest({ model: "deepseek-v4-pro-outro" }),
    withRequest({ max_tokens: 0 }),
    withRequest({ max_tokens: 8193 }),
    withRequest({ max_tokens: 1.5 }),
    withRequest({ max_tokens: "8192" }),
    withRequest({ messages: [] }),
    withRequest({ messages: [{ role: "system", content: SYSTEM }] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "assistant", content: JSON.stringify(CONTEXT) }
    ] }),
    withRequest({ messages: [
      { role: "user", content: SYSTEM },
      { role: "user", content: JSON.stringify(CONTEXT) }
    ] }),
    withRequest({ messages: [
      { role: "system", content: "Sistema arbitrário." },
      { role: "user", content: JSON.stringify(CONTEXT) }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: "não é json" }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: "[]" }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: JSON.stringify({ etapa: "fora_da_lista" }) }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: JSON.stringify({ etapa: 1 }) }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: JSON.stringify({ sem: "etapa" }) }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: hugeContext }
    ] }),
    withRequest({ messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: JSON.stringify({ etapa: "conversa", valor: SECRET }) }
    ] }),
    withRequest({ response_format: { type: "text" } }),
    withRequest({ response_format: { type: "json_object", extra: true } }),
    withRequest({ thinking: { type: "enabled" } }),
    withRequest({ thinking: { type: "disabled", budget: 10 } })
  ];
  for (const body of invalids) {
    await expectInvalid(body, fetchImpl);
  }
  assert.equal(calls, 0);
});

test("Go não repete falhas, não reflete corpo nem segredo e preserva o status seguro", async () => {
  const cases = [
    [401, SECRET, 401, { error: { code: "provider_auth_failed" } }],
    [403, SECRET, 403, { error: { code: "provider_auth_failed" } }],
    [504, SECRET, 504, { error: { code: "provider_timeout" } }],
    [429, JSON.stringify({ error: { message: SECRET } }), 429, {}],
    [500, SECRET, 500, {}],
    [502, SECRET, 502, {}],
    [503, SECRET, 503, {}],
    [400, SECRET, 400, {}],
    [422, SECRET, 422, {}]
  ];
  for (const [upstreamStatus, text, status, payload] of cases) {
    let calls = 0;
    const result = await courseAuthoringGo(validBody(), new AbortController().signal,
      async () => {
        calls += 1;
        return new Response(text, {
          status: upstreamStatus,
          headers: { "Content-Type": "application/json" }
        });
      });
    assert.deepEqual(result, { status, payload });
    assert.equal(calls, 1);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  }
});

test("Go rejeita resposta inválida, excesso, eco da chave e campos fora do contrato", async () => {
  let cancelled = false;
  const oversized = await courseAuthoringGo(validBody(), new AbortController().signal,
    async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(256 * 1024 + 1));
        },
        cancel() { cancelled = true; }
      })
    }));
  assert.deepEqual(oversized, { status: 502, payload: {} });
  assert.equal(cancelled, true);

  for (const response of [
    new Response("{", { status: 200 }),
    Response.json([]),
    Response.json({ choices: [] }),
    Response.json({ choices: [{ finish_reason: "tool_calls", message: { content: "{}" } }] }),
    Response.json({ choices: [{ finish_reason: "stop", message: { content: SECRET } }] }),
    Response.json({ model: SECRET, choices: [{ finish_reason: "stop", message: { content: "{}" } }] }),
    new Response("x".repeat(256 * 1024 + 1), { status: 200 })
  ]) {
    const result = await courseAuthoringGo(validBody(), new AbortController().signal,
      async () => response);
    assert.deepEqual(result, { status: 502, payload: {} });
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  }

  const thrown = await courseAuthoringGo(validBody(), new AbortController().signal,
    async () => { throw new Error(SECRET); });
  assert.deepEqual(thrown, { status: 502, payload: {} });
  assert.equal(JSON.stringify(thrown).includes(SECRET), false);

  const sanitized = await courseAuthoringGo(validBody(), new AbortController().signal,
    async () => Response.json({
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
      model: " ",
      usage: { prompt_tokens: -1, completion_tokens: "5", prompt_cache_miss_tokens: 2 }
    }));
  assert.deepEqual(sanitized, {
    status: 200,
    payload: {
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
      usage: { prompt_cache_miss_tokens: 2 }
    }
  });
});

test("Go respeita prazo de 80s e cancelamento sem chamar o destino após aborto", async (t) => {
  const abort = new AbortController();
  let calls = 0;
  const pending = courseAuthoringGo(validBody(), abort.signal,
    async (_url, { signal }) => {
      calls += 1;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("abortado")), { once: true });
      });
    });
  abort.abort();
  assert.deepEqual(await pending, {
    status: 504,
    payload: { error: { code: "provider_timeout" } }
  });
  assert.equal(calls, 1);

  const before = new AbortController();
  before.abort();
  let beforeCalls = 0;
  assert.deepEqual(await courseAuthoringGo(validBody(), before.signal,
    async () => {
      beforeCalls += 1;
      return Response.json(upstreamPayload());
    }), {
    status: 504,
    payload: { error: { code: "provider_timeout" } }
  });
  assert.equal(beforeCalls, 0);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let timedCalls = 0;
    let requestSignal;
    const deadline = courseAuthoringGo(validBody(), new AbortController().signal,
      (_, { signal }) => {
        requestSignal = signal;
        timedCalls += 1;
        return new Promise(() => undefined);
      });
    assert.equal(timedCalls, 1);
    t.mock.timers.tick(40_000);
    assert.equal(requestSignal.aborted, false);
    t.mock.timers.tick(40_000);
    assert.equal(requestSignal.aborted, true);
    assert.deepEqual(await deadline, {
      status: 504,
      payload: { error: { code: "provider_timeout" } }
    });
    assert.equal(timedCalls, 1);
  } finally {
    t.mock.timers.reset();
  }
});

test("cliente e Go compartilham o prefixo e o contrato de ponta a ponta", async () => {
  let upstreamBody;
  let usage;
  const result = await inferCourseTurn({
    config: { providerId: "opencode-go", model: "deepseek-v4.1-flash", apiKey: SECRET },
    sessionId: SESSION,
    system: COURSE_TURN_PREFIX + "Oriente a revisão.",
    context: { etapa: "revisao" },
    requestGo: async ({ apiKey, sessionId, request, signal }) => {
      const relay = await courseAuthoringGo({ apiKey, sessionId, request }, signal,
        async (_url, init) => {
          upstreamBody = JSON.parse(init.body);
          return Response.json(upstreamPayload());
        });
      return new Response(JSON.stringify(relay.payload), {
        status: relay.status,
        headers: { "Content-Type": "application/json" }
      });
    },
    onUsage: (value) => { usage = value; }
  });
  assert.deepEqual(result, { resposta: "ok" });
  assert.equal(upstreamBody.model, "deepseek-v4.1-flash");
  assert.equal(upstreamBody.max_tokens, 8192);
  assert.deepEqual(upstreamBody.messages[1], {
    role: "user", content: JSON.stringify({ etapa: "revisao" })
  });
  assert.equal(usage.providerId, "opencode-go");
  assert.equal(usage.input, 200);
  assert.equal(usage.output, 50);
  assert.equal(usage.cacheHit, 120);
  assert.equal(usage.cacheMiss, 80);
  assert.equal(usage.returnedModel, "deepseek-v4.1-flash-2026");
  assert.equal(usage.finishReason, "stop");
});

test("cada modelo de autoria do Go preserva o nome e a sessão até o serviço", async () => {
  for (const model of ["glm-5.3-flash", "qwen3.7-plus", "deepseek-v4-pro", "deepseek-v4.1-flash"]) {
    const body = validBody();
    body.request.model = model;
    let sent;
    const result = await courseAuthoringGo(body, undefined, async (_, init) => {
      sent = init;
      return Response.json({ ...upstreamPayload(), model });
    });
    assert.equal(sent.headers["x-opencode-session"], body.sessionId);
    assert.equal(JSON.parse(sent.body).model, model);
    assert.equal(result.payload.model, model);
  }
});
