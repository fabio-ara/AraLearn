import { preparedReadFixture } from "../support/preparedReadFixture.js";
import assert from "node:assert/strict";
import test from "node:test";
import { COURSE_DESIGN_PARAMETER_DEFINITIONS } from "../../src/domain/courseDesignParameters.js";
import { courseDesignFixture } from "../helpers/courseDesignFixture.js";

import {
  ARALEARN_ACTION_CONTRACT_HEADER,
  createAuthoringActionHandler
} from "../../supabase/functions/_shared/aralearn-authoring/courseActionServer.js";
import {
  COURSE_HUMAN_TASK_CATALOG_HEADER,
  COURSE_HUMAN_TASKS,
  courseHumanTaskDefinition
} from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  COURSE_ACTION_TASK_GROUPS,
  encodeCourseActionTaskRequest
} from "../../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js";
import { AuthoringApiError } from
  "../../supabase/functions/_shared/aralearn-authoring/errors.js";
import { courseAuthoringGuidanceForCall } from
  "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import { createContentReviewReference } from
  "../../supabase/functions/_shared/aralearn-authoring/courseContentReviewReference.js";

const ORIGIN = "https://chatgpt.com";
const CHAT_OPENAI_ORIGIN = "https://chat.openai.com";
const BASE_URL = "https://project.example/functions/v1/aralearn-authoring-action";
const APP_URL = "https://app.example/";
const ACTOR_ID = "10000000-0000-4000-8000-000000000001";

function coursePage(items = [{
  courseId: ACTOR_ID,
  title: "Redes para iniciantes",
  goal: "Explicar serviços em rede.",
  revision: 3,
  updatedAt: "2026-09-02T10:00:00Z",
  deepLink: `${APP_URL}#/estudo/${ACTOR_ID}?revisao=3`
}]) {
  return { items, hasMore: false, nextCursor: null };
}

function adapterFixture(overrides = {}, scopes = ["authoring:read", "authoring:write"]) {
  return {
    publicAppUrl: APP_URL,
    async resolveActionPrincipal(hash) {
      assert.match(hash, /^[0-9a-f]{64}$/u);
      return { actorId: ACTOR_ID, authenticationKind: "action", scopes };
    },
    async getCourseCreationGeneration() {
      return null;
    },
    ...preparedReadFixture(),
    async listCourses() {
      return coursePage();
    },
    async getCourseDesign({ courseId, scopeKind }) {
      return courseDesignFixture({ courseId }, { scope: scopeKind, revision: 3 });
    },
    async listCourseStudyUnits() {
      return { items: [], hasMore: false, nextCursor: null };
    },
    async getCourseAnchoredAnnotations() {
      return { items: [], annotationSetVersion: 1, hasMore: false, nextCursor: null };
    },
    async getCourse({ courseId }) {
      return {
        courseId,
        title: "Redes para iniciantes",
        revision: 3,
        deepLink: `${APP_URL}#/estudo/${courseId}?revisao=3`
      };
    },
    async getCourseReviewPlan(request) { return this.getCourseInstructionalPlan(request); },
    async getCourseInstructionalPlan() {
      return {
        courseRevision: 3,
        plan: {
          version: 1,
          title: "Redes para iniciantes",
          objective: "Explicar serviços em rede.",
          parts: [],
          instructionalAnalysisUnits: [],
          evidenceRequirements: []
        }
      };
    },
    async getCourseInstructionalRepertoire({ expectedRevision }) {
      assert.equal(expectedRevision, 3);
      return this.getCourseInstructionalPlan();
    },
    ...overrides
  };
}

function appliedDesignBatch(input) {
  return {
    contract: "aralearn.course-design-batch-change.v1",
    courseId: input.courseId,
    courseRevision: input.expectedCourseRevision + input.commands.length,
    requestId: input.requestId,
    idempotent: false,
    changed: true,
    changes: input.commands.map(command => ({
      type: command.type,
      scope: command.scope,
      parameterId: command.parameterId ?? null
    }))
  };
}

function createHandler(overrides = {}, scopes) {
  return createAuthoringActionHandler({
    adapter: adapterFixture(overrides, scopes),
    allowedOrigins: new Set([ORIGIN, CHAT_OPENAI_ORIGIN, "https://app.example"]),
    actionBaseUrl: BASE_URL,
    publicAppUrl: APP_URL
  });
}

function wireRequest(path, body = {}, headers = {}) {
  return new Request(`${BASE_URL}/${path}`, {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      Authorization: "Bearer action-token",
      "Content-Type": "application/json",
      ...headers
    },
    body: JSON.stringify(body)
  });
}

function request(taskName, taskArguments = {}, headers = {}) {
  if (!courseHumanTaskDefinition(taskName)) return wireRequest(taskName, taskArguments, headers);
  const encoded = encodeCourseActionTaskRequest(taskName, taskArguments);
  return wireRequest(encoded.operationName, encoded.arguments, headers);
}

function objectKeys(value) {
  if (Array.isArray(value)) return value.flatMap(objectKeys);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, entry]) => [key, ...objectKeys(entry)]);
}

test("Actions conserva 49 tarefas em 28 operações e retira as rotas diretas substituídas", async () => {
  const operations = new Set(COURSE_HUMAN_TASKS.map(task => encodeCourseActionTaskRequest(task.name, {}).operationName));
  assert.equal(COURSE_HUMAN_TASKS.length, 49);
  assert.equal(operations.size, 28);
  let authenticated = 0;
  const handler = createHandler({ async resolveActionPrincipal() { authenticated += 1; throw new Error("Não deve autenticar rota inexistente"); } });
  for (const task of Object.values(COURSE_ACTION_TASK_GROUPS).flat()) {
    const response = await handler(wireRequest(task));
    assert.equal(response.status, 404, task);
    assert.equal((await response.json()).error.code, "unknown_human_task", task);
  }
  for (const removed of ["perfis_de_autoria", "preferencias_de_autoria", "consultar_perfis",
    "consultar_preferencias_autoria"]) {
    const response = await handler(wireRequest(removed));
    assert.equal(response.status, 404, removed);
    assert.equal((await response.json()).error.code, "unknown_human_task", removed);
  }
  assert.equal(authenticated, 0);
});

test("Actions rejeita tarefa externa ao grupo, cruzamento e campos extras antes de executar", async () => {
  let authenticated = 0;
  const handler = createHandler({ async resolveActionPrincipal() { authenticated += 1; throw new Error("Não deve resolver tarefa inválida"); } });
  const valid = { tarefa: "consultar_acesso", argumentos: { curso: "Redes para iniciantes" } };
  for (const payload of [null, [], {}, { ...valid, sql: "SELECT 1" }, { tarefa: valid.tarefa },
    { tarefa: "criar_curso", argumentos: { titulo: "Novo curso" } },
    { tarefa: "tarefa_inexistente", argumentos: {} },
    { tarefa: "definir_visibilidade", argumentos: valid.argumentos },
    { tarefa: "consultar_acesso", argumentos: { ...valid.argumentos, visibilidade: "public" } },
    { ...valid, argumentos: [] }]) {
    const response = await handler(wireRequest("acesso_do_curso", payload));
    const objectPayload = payload !== null && !Array.isArray(payload);
    assert.equal(response.status, objectPayload ? 422 : 400, JSON.stringify(payload));
    const result = await response.json();
    assert.equal(result.error.code, !objectPayload ? "invalid_json"
      : payload.tarefa === "definir_visibilidade" ? "missing_human_task_argument" : "invalid_action_task_binding");
    assert.equal(result.error.retryable, false);
  }
  assert.equal(authenticated, 0);
});

test("Actions explica os argumentos canônicos quando a tarefa válida recebe campo de outra", async () => {
  let authenticated = 0;
  const handler = createHandler({ async resolveActionPrincipal() {
    authenticated += 1;
    throw new Error("Não deve autenticar envelope inválido");
  } });
  const reference = "referencia-opaca-da-base-inspecionada";
  const response = await handler(wireRequest("observacoes_autorais", {
    tarefa: "registrar_inspecao",
    argumentos: { curso: "C404 — Comparar dois planos — 20261003", referencia: reference,
      parecer: { summary: "Base conferida.", outcome: "consistent", findings: [], checks: [] } }
  }));
  assert.equal(response.status, 422);
  const error = (await response.json()).error;
  assert.equal(error.code, "invalid_action_task_binding");
  assert.match(error.message, /registrar_inspecao/u);
  assert.match(error.message, /aceita somente os argumentos: confronto, leitura, parecer, referencia/u);
  assert.doesNotMatch(error.message, /Escolha uma tarefa deste grupo/u);
  assert.doesNotMatch(error.message, /C404/u);
  assert.doesNotMatch(error.message, new RegExp(reference, "u"));
  assert.equal(authenticated, 0);
});

test("Actions exige repertório com curso e argumentos válidos sem reparar envelopes incompletos", async () => {
  let authenticated = 0;
  const handler = createHandler({
    async resolveActionPrincipal() {
      authenticated += 1;
      return { actorId: ACTOR_ID, authenticationKind: "action", scopes: ["authoring:read"] };
    }
  });
  for (const [operationName, payload] of [
    ["desenho_instrucional", { tarefa: "consultar_repertorio_instrucional", argumentos: {} }],
    ["desenho_instrucional", { tarefa: "consultar_repertorio_instrucional",
      argumentos: { curso: "Redes para iniciantes", operacao: "criar" } }]
  ]) {
    const response = await handler(wireRequest(operationName, payload));
    assert.equal(response.status, 422, JSON.stringify(payload));
    assert.equal((await response.json()).error.code,
      payload.tarefa === "consultar_repertorio_instrucional" && Object.keys(payload.argumentos).length === 0
        ? "missing_human_task_argument" : "invalid_action_task_binding");
  }
  assert.equal(authenticated, 0);
  const repertoire = await handler(wireRequest("desenho_instrucional", {
    tarefa: "consultar_repertorio_instrucional", argumentos: { curso: "Redes para iniciantes" }
  }));
  assert.equal(repertoire.status, 200);
  assert.equal(authenticated, 1);
});

test("#377 Actions identifica confirmação ausente sem declarar a tarefa indisponível", async () => {
  const writes = [];
  const handler = createHandler({
    async setCourseVisibility(value) {
      writes.push(value);
      return { contract: "aralearn.course-visibility-change.v1", courseId: value.courseId,
        visibility: value.visibility, publicFileAccess: value.publicFileAccess, changed: true, idempotent: false };
    }
  });
  for (const policy of [{}, { arquivos: "available" }]) {
    const args = { curso: "Redes para iniciantes", visibilidade: "public", ...policy };
    const response = await handler(request("definir_visibilidade", args));
    assert.equal(response.status, 422);
    const error = (await response.json()).error;
    assert.equal(error.code, "missing_human_task_argument");
    assert.match(error.message, /confirmado/u);
    assert.equal(writes.length, 0);
  }
  const saved = await handler(request("definir_visibilidade", {
    curso: "Redes para iniciantes", visibilidade: "public", confirmado: true
  }));
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).context, { visibilidade: "public", arquivos: "available" });
  assert.equal(writes.length, 1);
});

test("Actions aplica o escopo da tarefa escolhida dentro de um grupo com escrita", async () => {
  const writes = [];
  const overrides = {
    async listCourseAccess({ courseId, principal }) {
      assert.equal(principal.actorId, ACTOR_ID);
      return { contract: "aralearn.course-people.v3", courseId, people: [] };
    },
    async setCourseVisibility(value) {
      writes.push(value);
      return { contract: "aralearn.course-visibility-change.v1", courseId: value.courseId,
        visibility: value.visibility, publicFileAccess: value.publicFileAccess, changed: true, idempotent: false };
    }
  };
  const reader = createHandler(overrides, ["authoring:read"]);
  const read = await reader(request("consultar_acesso", { curso: "Redes para iniciantes" }));
  assert.equal(read.status, 200);
  assert.match((await read.json()).result, /Li os acessos/u);
  const argumentsForWrite = { curso: "Redes para iniciantes", visibilidade: "public", arquivos: "restricted", confirmado: true };
  const forbidden = await reader(request("definir_visibilidade", argumentsForWrite));
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error.code, "insufficient_scope");
  assert.equal(writes.length, 0);
  const writer = createHandler(overrides);
  const unconfirmed = await writer(request("definir_visibilidade", { ...argumentsForWrite, confirmado: false }));
  assert.equal(unconfirmed.status, 422);
  assert.equal(writes.length, 0);
  const saved = await writer(request("definir_visibilidade", argumentsForWrite));
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).context, { visibilidade: "public", arquivos: "restricted" });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].principal.actorId, ACTOR_ID);
  assert.equal(writes[0].courseId, ACTOR_ID);
  assert.equal(writes[0].expectedRevision, 3);
  assert.match(writes[0].requestId, /^[A-Za-z0-9_-]{8,128}$/u);
  const publish = { ...argumentsForWrite };
  delete publish.arquivos;
  const publicByDefault = await writer(request("definir_visibilidade", publish));
  assert.equal(publicByDefault.status, 200);
  assert.deepEqual((await publicByDefault.json()).context, { visibilidade: "public", arquivos: "available" });
  const invalidPolicy = await writer(request("definir_visibilidade", { ...publish, arquivos: "inherit" }));
  assert.equal(invalidPolicy.status, 422);
  assert.equal(writes.length, 2);
});

test("#272 Action executa a tarefa humana e devolve resultado sem wrapper técnico", async () => {
  const response = await createHandler()(request("retomar_curso", {
    titulo: "Redes para iniciantes"
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(
    response.headers.get("x-aralearn-authoring-contract"),
    COURSE_HUMAN_TASK_CATALOG_HEADER
  );
  const payload = await response.json();
  assert.match(payload.result, /Retomei o curso “Redes para iniciantes”/u);
  assert.equal(payload.deepLink, `${APP_URL}#/estudo/${ACTOR_ID}?revisao=3`);
  assert.equal(payload.nextDecision, "Confira o planejamento antes de continuar.");
  assert.deepEqual(payload.context.processoCorrente.pontosDeRevisao,
    ["curricular_map", "explanation", "study_unit"]);
  assert.match(payload.context.referenciaProcesso, /^mandato-v2:[a-f0-9]{64}$/u);
  assert.equal(Object.hasOwn(payload.context, "observations"), false);
  assert.deepEqual(Object.keys(payload).sort(), ["context", "deepLink", "links", "nextDecision", "result"]);
  assert.equal(payload.links[0].url, payload.deepLink);
  assert.equal(payload.links[0].relation, "content");
  assert.doesNotMatch(JSON.stringify({
    result: payload.result,
    context: payload.context
  }), new RegExp(ACTOR_ID, "u"));
  assert.deepEqual(
    objectKeys(payload.context).filter((key) =>
      /^(?:requestId|revision|version|hash|path|resultFacts|cursor)$/u.test(key)
    ),
    []
  );
});

test("#272 preflight, OAuth e erros preservam o catálogo humano", async () => {
  const handler = createHandler();
  for (const origin of [ORIGIN, CHAT_OPENAI_ORIGIN]) {
    const preflight = await handler(new Request(`${BASE_URL}/retomar_curso`, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "POST" }
    }));
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal(preflight.headers.get("access-control-allow-methods"), "POST, OPTIONS");
    assert.equal(ARALEARN_ACTION_CONTRACT_HEADER, COURSE_HUMAN_TASK_CATALOG_HEADER);
    assert.equal(
      preflight.headers.get("x-aralearn-authoring-contract"),
      COURSE_HUMAN_TASK_CATALOG_HEADER
    );
  }

  const rejectedPreflight = await handler(new Request(`${BASE_URL}/retomar_curso`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://actions.example",
      "Access-Control-Request-Method": "POST"
    }
  }));
  assert.equal(rejectedPreflight.status, 403);
  assert.equal(rejectedPreflight.headers.get("access-control-allow-origin"), null);
  assert.equal((await rejectedPreflight.json()).error.code, "origin_not_allowed");

  const oauth = await handler(new Request(`${BASE_URL}/oauth/unknown`, {
    method: "GET",
    headers: { Origin: ORIGIN }
  }));
  assert.equal(oauth.status, 404);
  assert.equal(oauth.headers.get("x-aralearn-authoring-contract"), (
    COURSE_HUMAN_TASK_CATALOG_HEADER
  ));

  const unknown = await handler(request("tarefa_inexistente"));
  assert.equal(unknown.status, 404);
  assert.deepEqual(await unknown.json(), {
    error: {
      code: "unknown_human_task",
      message: "Operação de autoria inexistente.",
      retryable: false
    },
    nextDecision: null
  });
});

test("cadastro e vínculo OAuth usam somente o titular autenticado e nunca retornam hash ou guardam segredo cru", async () => {
  const stored = [];
  const handler = createHandler({
    async resolveApplicationUser(token) { assert.equal(token, "application-session"); return { id: ACTOR_ID }; },
    async createActionOAuthClientSetup(command) {
      stored.push(command);
      assert.equal(command.creatorUserId, ACTOR_ID);
      assert.match(command.clientSecretHash, /^[0-9a-f]{64}$/u);
      assert.equal(Object.hasOwn(command, "clientSecret"), false);
      return { clientId: ACTOR_ID };
    },
    async linkActionOAuthClient(command) {
      stored.push(command);
      assert.equal(command.creatorUserId, ACTOR_ID);
      return { clientId: command.clientId, gptId: command.gptId, linked: true };
    }
  });
  const post = (path, body) => handler(new Request(`${BASE_URL}/oauth/${path}`, {
    method: "POST", headers: { Origin: ORIGIN, Authorization: "Bearer application-session", "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }));
  const registered = await post("clients/register", { creatorUserId: "another-user" });
  assert.equal(registered.status, 201);
  assert.equal(registered.headers.get("Cache-Control"), "no-store");
  const credentials = await registered.json();
  assert.match(credentials.client_secret, /^ars_[A-Za-z0-9_-]{40,}$/u);
  assert.equal(credentials.authorization_url, `${BASE_URL}/oauth/authorize`);
  assert.equal(credentials.token_url, `${BASE_URL}/oauth/token`);
  assert.equal(JSON.stringify(credentials).includes(stored[0].clientSecretHash), false);
  assert.equal(JSON.stringify(stored).includes(credentials.client_secret), false);
  const linked = await post(`clients/${ACTOR_ID}/link`, { gptId: "g-synthetic-assistant", creatorUserId: "another-user" });
  assert.equal(linked.status, 200);
  assert.equal((await linked.json()).linked, true);
  assert.equal(stored.length, 2);
});

test("cadastro OAuth não aceita visitante e vínculo conserva a recusa de titularidade", async () => {
  let writes = 0;
  const handler = createHandler({
    async resolveApplicationUser() { return { id: ACTOR_ID }; },
    async createActionOAuthClientSetup() { writes += 1; return { clientId: ACTOR_ID }; },
    async linkActionOAuthClient() { throw new AuthoringApiError(403, "forbidden", "Cliente de outra conta."); }
  });
  const anonymous = await handler(new Request(`${BASE_URL}/oauth/clients/register`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "{}"
  }));
  assert.equal(anonymous.status, 401);
  assert.equal(writes, 0);
  const forbidden = await handler(new Request(`${BASE_URL}/oauth/clients/${ACTOR_ID}/link`, {
    method: "POST", headers: { Origin: ORIGIN, Authorization: "Bearer session", "Content-Type": "application/json" },
    body: JSON.stringify({ gptId: "g-synthetic-assistant" })
  }));
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error, "forbidden");
});

test("OAuth nunca publica invalid_course_command durante autorização ou token", async () => {
  const leakedCourseError = new AuthoringApiError(
    422,
    "invalid_course_command",
    "Os dados do Curso são inválidos."
  );
  const handler = createHandler({
    async createActionOAuthAuthorization() {
      throw leakedCourseError;
    },
    async exchangeActionOAuthCode() {
      throw leakedCourseError;
    }
  });
  const redirectUri = "https://chat.openai.com/aip/g-real-callback/oauth/callback";
  const authorizeUrl = new URL(`${BASE_URL}/oauth/authorize`);
  authorizeUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: ACTOR_ID,
    redirect_uri: redirectUri,
    state: "estado-oauth-actions",
    scope: "openid email"
  }).toString();
  const authorize = await handler(new Request(authorizeUrl, {
    headers: { Origin: ORIGIN }
  }));
  assert.equal(authorize.status, 400);
  assert.deepEqual(await authorize.json(), {
    error: "invalid_request",
    error_description: "A solicitação OAuth é inválida."
  });

  const token = await handler(new Request(`${BASE_URL}/oauth/token`, {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: ACTOR_ID,
      client_secret: `ars_${"a".repeat(32)}`,
      code: `arc_${"b".repeat(32)}`,
      redirect_uri: redirectUri
    })
  }));
  assert.equal(token.status, 400);
  assert.deepEqual(await token.json(), {
    error: "invalid_grant",
    error_description: "As credenciais ou a concessão OAuth são inválidas."
  });

  const unavailableHandler = createHandler({
    async createActionOAuthAuthorization() {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O serviço de Cursos não concluiu a operação."
      );
    }
  });
  const unavailable = await unavailableHandler(new Request(authorizeUrl, {
    headers: { Origin: ORIGIN }
  }));
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), {
    error: "temporarily_unavailable",
    error_description: "O serviço OAuth está temporariamente indisponível."
  });
});

test("#272 autenticação e autorização são aplicadas pelo servidor, não pelo modelo", async () => {
  const anonymous = await createHandler()(new Request(`${BASE_URL}/retomar_curso`, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ titulo: "Redes para iniciantes" })
  }));
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get("www-authenticate"), "Bearer");

  const forbidden = await createHandler({}, ["authoring:read"])(request("criar_curso", {
    titulo: "Novo Curso",
    objetivo: "Objetivo do Curso."
  }));
  assert.equal(forbidden.status, 403);
  const payload = await forbidden.json();
  assert.equal(payload.error.code, "insufficient_scope");
  assert.equal(payload.error.retryable, false);
  assert.equal(payload.nextDecision, null);
});

test("#272 referência ambígua e indisponibilidade devolvem retomadas diferentes", async () => {
  const duplicate = {
    courseId: "20000000-0000-4000-8000-000000000002",
    title: "Redes para iniciantes",
    revision: 2,
    updatedAt: "2026-09-01T10:00:00Z"
  };
  const ambiguous = await createHandler({
    ...preparedReadFixture(),
    async listCourses() {
      return coursePage([...coursePage().items, duplicate]);
    }
  })(request("retomar_curso", { titulo: "Redes para iniciantes" }));
  assert.equal(ambiguous.status, 409);
  const ambiguousPayload = await ambiguous.json();
  assert.equal(ambiguousPayload.error.code, "ambiguous_human_reference");
  assert.equal(ambiguousPayload.error.retryable, false);
  assert.match(ambiguousPayload.nextDecision, /título completo e único ou qualifique o escopo pai/iu);
  assert.doesNotMatch(ambiguousPayload.nextDecision, /ou a posição/iu);

  const unavailable = await createHandler({
    ...preparedReadFixture(),
    async listCourses() {
      throw new AuthoringApiError(503, "course_service_unavailable", "Cursos indisponíveis.");
    }
  })(request("retomar_curso", { titulo: "Redes para iniciantes" }));
  assert.equal(unavailable.status, 503);
  const unavailablePayload = await unavailable.json();
  assert.equal(unavailablePayload.error.retryable, true);
  assert.match(
    unavailablePayload.nextDecision,
    /Refaça a mesma etapa em silêncio, sem mudar a intenção/iu
  );
});

test("Actions reduz falha transitória de leitura a impacto e retomada sem expor transporte", async () => {
  const response = await createHandler({
    ...preparedReadFixture(),
    async listCourses() {
      throw new AuthoringApiError(
        503,
        "network_error",
        "Falha transitória de conexão ao ler o curso no servidor."
      );
    }
  })(request("retomar_curso", { titulo: "Redes para iniciantes" }));
  const payload = await response.json();
  const publicText = `${payload.error.message} ${payload.nextDecision}`;

  assert.equal(response.status, 503);
  assert.equal(payload.error.retryable, true);
  assert.equal(payload.error.code, "temporarily_unavailable");
  assert.equal(payload.error.message, "Não consegui concluir esta etapa.");
  assert.match(publicText, /Refaça a mesma etapa em silêncio, sem mudar a intenção/iu);
  assert.doesNotMatch(
    JSON.stringify(payload),
    /network_error|conexão|escrita|confirmação|servidor|ferramenta|request|schema|contrato/iu
  );
});

test("Actions não apresenta falha interna como indisponibilidade temporária", async () => {
  const response = await createHandler({
    ...preparedReadFixture(),
    async listCourses() {
      throw new Error("defeito sintético interno");
    }
  })(request("retomar_curso", { titulo: "Redes para iniciantes" }));
  const payload = await response.json();

  assert.equal(response.status, 500);
  assert.equal(payload.error.code, "internal_error");
  assert.equal(payload.error.retryable, false);
  assert.equal(payload.nextDecision, null);
  assert.doesNotMatch(JSON.stringify(payload), /defeito sintético|temporarily_unavailable/iu);
});

test("Actions preserva a identidade quando a escrita foi confirmada e a leitura falhou", async () => {
  const definition = COURSE_DESIGN_PARAMETER_DEFINITIONS[0];
  let batches = 0;
  let committed = null;
  const response = await createHandler({
    async applyCourseDesignCommandBatch(input) {
      batches += 1;
      committed = appliedDesignBatch(input);
      return structuredClone(committed);
    },
    async getCourseDesign() {
      throw new AuthoringApiError(503, "course_service_unavailable",
        "Leitura posterior indisponível.");
    }
  })(request("ajustar_configuracao", {
    curso: "Redes para iniciantes",
    condicao: "fixada_pelo_autor",
    parametros: { [definition.humanField]: definition.defaultValue }
  }));
  const payload = await response.json();
  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "course_write_confirmed_read_pending");
  assert.match(payload.error.message, /confirmada e está salva.*releitura.*não reenvie/iu);
  assert.deepEqual(payload.error.recovery, {
    requestId: committed.requestId,
    operation: "apply_course_design_command_batch_v3",
    courseId: ACTOR_ID
  });
  assert.match(payload.nextDecision, /não reenvie o ajuste/iu);
  assert.equal(batches, 1);
});

test("Actions conserva a tentativa de criação incerta e não recomenda outra escrita", async () => {
  const writes = [];
  const response = await createHandler({ async createCourse(input) {
    writes.push(structuredClone(input));
    throw new AuthoringApiError(503, "network_error", "Resposta de gravação perdida.");
  } })(request("criar_curso", { titulo: "Novo curso", objetivo: "Ensinar redes." }));
  const payload = await response.json();
  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "course_write_uncertain");
  assert.equal(payload.error.retryable, false);
  assert.match(payload.error.message, /mesma tentativa/iu);
  assert.doesNotMatch(payload.nextDecision ?? "", /refaça|tente novamente/iu);
  assert.equal(writes.length, 2, "a recuperação transacional é limitada ao replay suportado");
  assert.deepEqual(writes[1], writes[0], "o replay não cria uma nova identidade ou intenção");
});

test("Actions declara a recuperação da inspeção pela mesma referência e parecer", async () => {
  const read = { contract: "aralearn.course-ai-inspection.v1", courseId: ACTOR_ID, courseRevision: 3,
    targetKind: "microsequence_explanation", targetId: "micro", basisHash: "a".repeat(64),
    pedagogicalBasis: { targetKind: "microsequence_explanation", targetId: "micro",
      microsequence: { title: "Relações", goal: "Explicar relações", explanation: {
        title: "Relações", content: [{ id: "body", package: "aralearn.resource.paragraph", version: "1.0.0",
          data: { text: "A explicação desenvolve a relação solicitada." } }], feedback: [] } },
      planItems: [], studyUnits: [], dependencies: [] },
    inspection: { state: "unregistered", basisHash: "a".repeat(64) } };
  const parecer = { summary: "Base e relações examinadas.", outcome: "consistent", findings: [],
    checks: ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension => ({
      dimension, result: "sufficient", reason: "A explicação desenvolve a relação solicitada.",
      evidence: ["A explicação desenvolve a relação solicitada."] })) };
  const reference = await createContentReviewReference({ principal: { actorId: ACTOR_ID }, read });
  let writes = 0;
  const response = await createHandler({
    async getCourseContentInspectionReceipt() { return null; },
    async getCourseContentInspection() { return structuredClone(read); },
    async recordCourseContentInspection() { writes += 1;
      throw new AuthoringApiError(503, "network_error", "Resposta perdida."); }
  })(request("registrar_inspecao", { referencia: reference, parecer }));
  const payload = await response.json();
  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "course_write_uncertain");
  assert.equal(payload.error.retryable, false);
  assert.match(payload.error.message, /mesma referência e o mesmo parecer/u);
  assert.match(payload.nextDecision, /Repita registrar_inspecao com a mesma referência e o mesmo parecer/u);
  assert.match(payload.nextDecision, /com recibo, devolve o parecer salvo somente se a base e o parecer continuarem vigentes/u);
  assert.match(payload.nextDecision, /sem recibo, a base é validada antes de registrar/u);
  assert.equal(payload.error.recovery.operation, "course_ai_inspection");
  assert.equal(payload.error.recovery.courseId, ACTOR_ID);
  assert.equal(writes, 1);
});

test("Actions não manda repetir incorporação de PDF com escrita incerta", async () => {
  const response = await createHandler({
    ...preparedReadFixture(),
    async listCourses() {
      throw new AuthoringApiError(
        409,
        "course_source_pdf_write_uncertain",
        "A confirmação da ingestão do PDF ficou inconclusiva."
      );
    }
  })(request("retomar_curso", { titulo: "Redes para iniciantes" }));

  assert.equal(response.status, 409);
  const payload = await response.json();
  assert.equal(payload.error.code, "course_source_pdf_write_uncertain");
  assert.equal(payload.error.retryable, false);
  assert.equal(
    payload.nextDecision,
    "Releia as fontes antes de decidir se ainda precisa incorporar o PDF."
  );
});

test("Actions apresenta falha de calibração sem narrar a maquinaria", async () => {
  const response = await createHandler({
    ...preparedReadFixture(),
    async listCourses() {
      throw new AuthoringApiError(
        409,
        "human_materialization_contextual_calibration_required",
        "Uma unidade nova ainda está sem calibração contextual."
      );
    }
  })(request("retomar_curso", { titulo: "Redes para iniciantes" }));

  assert.equal(response.status, 409);
  const payload = await response.json();
  assert.equal(
    payload.error.message,
    "Ainda há uma dependência a resolver antes desta produção."
  );
  assert.match(
    payload.nextDecision,
    /Resolva autonomamente.*percurso de aprendizagem/iu
  );
  assert.doesNotMatch(
    `${payload.error.message} ${payload.nextDecision}`,
    /human_materialization|calibra[cç][aã]o|ferramenta|campo|schema|contrato|servidor|aprovad/iu
  );
});

test("#272 transporte de PDF exige o objeto oficial e rejeita origem não confiável", async () => {
  const invalid = await createHandler()(request("incorporar_pdf_como_fonte", {
    curso: "Redes para iniciantes",
    titulo: "Manual do proxy",
    intencao: "Manter o PDF como Fonte.",
    openaiFileIdRefs: [{
      id: "file-untrusted",
      name: "manual.pdf",
      mime_type: "application/pdf",
      download_link: "https://files.example.test/manual.pdf"
    }]
  }));
  assert.equal(invalid.status, 422);
  assert.equal((await invalid.json()).error.code, "invalid_openai_file");
});

test("#272 transporte de PDF aceita as origens oficiais sem expor a URL", async () => {
  for (const downloadLink of [
    "https://files.oaiusercontent.com/manual.pdf?token=temporary",
    "https://oaisdmntprbrazilsouth.blob.core.windows.net/manual.pdf?token=temporary"
  ]) {
    let receiptInput = null;
    let receiptSourceId = null;
    const response = await createHandler({
      async ingestCourseSourcePdf() {
        throw new Error("O recibo existente deve impedir nova ingestão.");
      },
      async getCourseSourcePdfIngestionReceipt(value) {
        receiptInput = value;
        receiptSourceId = value.sourceIntent.sourceId;
        return {
          stored: true,
          source: { sourceId: receiptSourceId, sourceRevision: 1 }
        };
      },
      async getCourseSources({ mode, sourceId }) {
        const source = {
          sourceId: receiptSourceId,
          revision: 1,
          title: "Manual do proxy",
          citationText: "Manual do proxy"
        };
        return {
          items: mode !== "source" || sourceId === receiptSourceId ? [source] : [],
          nextCursor: null
        };
      }
    })(request("incorporar_pdf_como_fonte", {
      curso: "Redes para iniciantes",
      titulo: "Manual do proxy",
      papeisSugeridos: ["tecnica_conceitual"],
      intencao: "Manter o PDF como Fonte.",
      openaiFileIdRefs: [{
        id: "file-official",
        name: "manual.pdf",
        mime_type: "application/pdf",
        download_link: downloadLink
      }]
    }));
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal(receiptInput.fileIdentity.fileId, "file-official");
    const serialized = JSON.stringify(await response.json());
    assert.doesNotMatch(serialized, /oaiusercontent|blob\.core|file-official|token=temporary/iu);
  }
});

test("#272 payload e método inválidos falham antes da tarefa", async () => {
  const wrongMethod = await createHandler()(new Request(`${BASE_URL}/retomar_curso`, {
    method: "GET",
    headers: { Origin: ORIGIN }
  }));
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get("allow"), "POST, OPTIONS");

  const wrongType = await createHandler()(new Request(`${BASE_URL}/retomar_curso`, {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      Authorization: "Bearer action-token",
      "Content-Type": "text/plain"
    },
    body: "Redes para iniciantes"
  }));
  assert.equal(wrongType.status, 415);

  const oversized = await createHandler()(request("retomar_curso", {
    titulo: "x".repeat(513 * 1024)
  }));
  assert.equal(oversized.status, 413);
  const payload = await oversized.json();
  assert.equal(payload.error.retryable, false);
  assert.match(payload.nextDecision, /Divida a tarefa/iu);
});

test("Actions mantém recusa operacional da cópia em 403 sem pedir nova autenticação", async () => {
  for (const [status, code] of [[403, "not_authorized"], [401, "authentication_required"]]) {
    const handler = createHandler({ async listCourses() {
      throw new AuthoringApiError(status, code, "Recusa sintética.");
    } });
    const response = await handler(request("copiar_curso", {
      curso: "Redes para iniciantes", titulo: "Cópia sintética"
    }));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("WWW-Authenticate"), status === 401 ? "Bearer" : null);
    assert.equal((await response.json()).error.code, code);
  }
});

test("Actions devolve todos os bloqueios previsíveis sem transportar conteúdo privado do erro", async () => {
  const blockers = Array.from({ length: 24 }, (_, index) => ({ code: "human_reference_not_found",
    message: `Vínculo persistido ausente ${index + 1}.`, unit: index + 1, microsequence: "DNS",
    ...(index === 23 ? { requirement: "Classificar casos de rede." } : {}),
    rawSnapshot: "PRIVATE_SENTINEL" }));
  const handler = createHandler({ async listCourses() {
    throw new AuthoringApiError(422, "human_materialization_preflight_blocked", "Resolva os bloqueios antes de produzir.",
      { preflight: { state: "blocked", referencia: null, completion: "complete", blockers,
        reconciliations: [{ content: "PRIVATE_SENTINEL" }] } });
  } });
  const response = await handler(request("retomar_curso", { titulo: "Redes para iniciantes" }));
  assert.equal(response.status, 422);
  const payload = await response.json();
  assert.equal(payload.error.details.preflight.blockers.length, 24);
  assert.deepEqual(payload.error.details.preflight.blockers.at(-1), {
    code: "human_reference_not_found", message: "Vínculo persistido ausente 24.", unit: 24, microsequence: "DNS",
    requirement: "Classificar casos de rede." });
  assert.equal(payload.error.message, "Ainda há uma dependência a resolver antes desta produção.");
  assert.match(payload.nextDecision, /Resolva autonomamente.*percurso de aprendizagem/iu);
  assert.doesNotMatch(payload.nextDecision,
    /human_materialization|preparar_materializacao|materializar_parte|blocker|preflight|state/iu);
  assert.doesNotMatch(JSON.stringify(payload), /PRIVATE_SENTINEL|rawSnapshot|reconciliations/u);
});

test("#305 Actions recusa 100.000 caracteres antes da autenticação remota e de qualquer escrita", async () => {
  for (const length of [99_999, 100_000]) {
    let principals = 0, writes = 0;
    const before = Date.now();
    const handler = createHandler({
      async resolveActionPrincipal(_hash, { deadlineAt }) {
        principals++;
        assert.ok(deadlineAt >= before + 39_000 && deadlineAt <= Date.now() + 40_000);
        return { actorId: ACTOR_ID, scopes: ["authoring:read", "authoring:write"] };
      },
      async createCourse({ title, objective }) {
        writes++;
        assert.equal(title, "Texto literal 漢𝄞"); assert.equal(objective, "Objetivo preservado.");
        return { courseId: ACTOR_ID, title };
      }
    });
    const json = JSON.stringify({ titulo: "Texto literal 漢𝄞", objetivo: "Objetivo preservado." });
    const response = await handler(new Request(`${BASE_URL}/criar_curso`, { method: "POST",
      headers: { Origin: ORIGIN, Authorization: "Bearer action-token", "Content-Type": "application/json" },
      body: json + " ".repeat(length - json.length) }));
    assert.equal(response.status, length === 99_999 ? 200 : 413);
    assert.equal(principals, Number(length === 99_999));
    assert.equal(writes, Number(length === 99_999));
    if (length === 100_000) {
      const payload = await response.json();
      assert.equal(payload.error.code, "action_payload_too_large");
      assert.equal(payload.error.retryable, false);
      assert.match(payload.nextDecision, /sem resumir nem descartar/u);
      assert.doesNotMatch(JSON.stringify(payload), /Texto literal|Objetivo preservado|action-token/u);
    }
  }
});

test("#305 Actions aplica o teto à resposta serializada e devolve orientação focal sem vazar contexto", async () => {
  for (const character of ["x", "漢", "𝄞"]) {
    let description = "";
    // Inject an oversized adapter response on a non-paginated read to exercise
    // the last transport guard independently of normal bounded projections.
    const handler = createHandler({ async listCourseAccess({ courseId }) {
      return { contract: "aralearn.course-people.v3", courseId,
        people: [{ handle: `Pessoa sintética ${description}`, canCopy: false }] };
    } });
    const accessRequest = () => request("consultar_acesso", { curso: "Redes para iniciantes" });
    const empty = await handler(accessRequest());
    assert.equal(empty.status, 200);
    const emptyText = await empty.text();
    const available = 99_999 - emptyText.length;
    description = character.repeat(Math.floor(available / character.length)) + "x".repeat(available % character.length);
    const exact = await handler(accessRequest());
    assert.equal(exact.status, 200);
    const exactText = await exact.text();
    assert.equal(exactText.length, 99_999);
    assert.equal(JSON.parse(exactText).context.pessoas[0].identificador, `Pessoa sintética ${description}`);
    description += "x";
    const oversized = await handler(accessRequest());
    assert.equal(oversized.status, 413);
    const payload = await oversized.json();
    assert.equal(payload.error.code, "action_response_too_large");
    assert.equal(payload.error.retryable, false);
    assert.match(payload.nextDecision, /recorte|específica/u);
    assert.match(payload.nextDecision, /literal/u);
    assert.equal(Object.hasOwn(payload, "context"), false);
    assert.doesNotMatch(JSON.stringify(payload), /Pessoa sintética/u);
  }
});

test("#305 resultado grande após entrar na escrita exige releitura, sem nova tentativa automática", async () => {
  for (const code of ["action_response_too_large", "human_task_result_too_large"]) {
    let writes = 0;
    const response = await createHandler({ async createCourse() {
      writes++;
      throw new AuthoringApiError(413, code, "sentinel-private-result");
    } })(request("criar_curso", { titulo: "Curso sintético", objetivo: "Objetivo sintético." }));
    assert.equal(response.status, 413);
    assert.equal(writes, 1);
    const payload = await response.json();
    assert.equal(payload.error.retryable, false);
    assert.match(payload.error.message, /pode ter sido concluída/u);
    assert.match(payload.nextDecision, /Releia o curso/u);
    assert.doesNotMatch(JSON.stringify(payload), /sentinel-private-result/u);
  }
});

test("#275 Actions entrega a orientação e a mesma projeção humana de componentes", async () => {
  const handler = createHandler();
  const discovered = await handler(request("consultar_componentes", { busca: "pilha de chamadas" }));
  assert.equal(discovered.status, 200);
  const found = await discovered.json();
  assert.deepEqual(found.context.orientacao.instructions,
    courseAuthoringGuidanceForCall("consultar_componentes").instructions,
    "o guia de componentes alcança o canal de Actions");
  assert.equal(found.context.components.candidates[0].referencia,
    "aralearn.resource.call_stack@1.0.0");
  assert.equal(Object.hasOwn(found.context.components.candidates[0], "score"), false);
  assert.equal(typeof found.context.components.candidates[0].finalidade, "string");
  assert.equal(Object.hasOwn(found.context.components.candidates[0], "limitacoes"), false);

  const inspected = await handler(request("consultar_componentes", {
    componente: "aralearn.resource.memory_layout"
  }));
  assert.equal(inspected.status, 200);
  const inspectedContext = (await inspected.json()).context;
  const contract = inspectedContext.componentAuthoringContract;
  assert.equal(Object.hasOwn(contract.contrato, "example"), false);
  assert.equal(Object.hasOwn(inspectedContext, "orientacao"), false,
    "o guia de descoberta não se repete a cada contrato escolhido");
  assert.ok(contract.modeloDeInstancia.data.segments.length > 0,
    "o exemplo preenchido continua disponível como modelo de instância");
  assert.ok(contract.limitacoes.length > 0);
  assert.equal(typeof contract.contrato.intent, "string");
  assert.deepEqual(contract.slots, ["conteudo", "feedback"]);
  assert.deepEqual(contract.compatibilidadeDeResposta, ["Lacuna", "Escolha"]);
});
