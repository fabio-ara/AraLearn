import test from "node:test";
import assert from "node:assert/strict";

import {
  COURSE_HUMAN_TASKS
} from "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";
import {
  createAuthoringActionHandler
} from "../../supabase/functions/_shared/aralearn-authoring/courseActionServer.js";
import {
  encodeCourseActionTaskRequest
} from "../../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js";
import {
  ARALEARN_MCP_PROTOCOL_VERSION,
  createAuthoringMcpHandler
} from "../../supabase/functions/_shared/aralearn-authoring/mcpServer.js";

const ACTOR_ID = "20000000-0000-4000-8000-000000000001";
const OTHER_ACTOR_ID = "20000000-0000-4000-8000-000000000002";
const SOURCE_ID = "10000000-0000-4000-8000-000000000001";
const CREATED_ID = "10000000-0000-4000-8000-000000000002";
const COPY_ID = "10000000-0000-4000-8000-000000000003";
const GENERATION_ONE = "40000000-0000-4000-8000-000000000001";
const GENERATION_TWO = "40000000-0000-4000-8000-000000000002";
const ORIGIN = "https://chatgpt.com";
const ACTION_URL = "https://project.example/functions/v1/aralearn-authoring-action";
const MCP_URL = "https://project.example/functions/v1/aralearn-authoring-mcp";
const PRINCIPAL = Object.freeze({
  actorId: ACTOR_ID,
  authenticationKind: "oauth",
  scopes: Object.freeze(["authoring:read", "authoring:write"])
});
const SOURCE_COURSE = Object.freeze({ title: "Curso origem", revision: 7 });
const CONFIRMATION_PREFIX = "aralearn.criar-curso.v1";

function adapterFixture({ generation = null, actorId = ACTOR_ID } = {}) {
  const state = { generation, actorId, generationCalls: [], createCalls: [], copyCalls: [] };
  const adapter = {
    publicAppUrl: "https://app.example/",
    async resolvePrincipal() {
      return { ...PRINCIPAL, actorId: state.actorId };
    },
    async resolveActionPrincipal() {
      return { ...PRINCIPAL, actorId: state.actorId, authenticationKind: "action" };
    },
    async getCourseCreationGeneration({ principal, deadlineAt }) {
      state.generationCalls.push({ principal, deadlineAt });
      return state.generation;
    },
    async listCourses({ query }) {
      const matches = !query || SOURCE_COURSE.title.toLocaleLowerCase("pt-BR")
        .includes(String(query).toLocaleLowerCase("pt-BR"));
      return {
        items: matches ? [{
          courseId: SOURCE_ID,
          title: SOURCE_COURSE.title,
          revision: SOURCE_COURSE.revision
        }] : [],
        hasMore: false,
        nextCursor: null
      };
    },
    async getCourse({ courseId }) {
      return {
        courseId,
        title: SOURCE_COURSE.title,
        revision: SOURCE_COURSE.revision,
        deepLink: `https://app.example/#/estudo/${courseId}?revisao=7`
      };
    },
    async createCourse(input) {
      const call = structuredClone(input);
      state.createCalls.push(call);
      const idempotent = state.createCalls.slice(0, -1)
        .some(previous => previous.requestId === call.requestId);
      return { courseId: CREATED_ID, title: call.title, revision: 1, idempotent };
    },
    async copyCourse(input) {
      const call = structuredClone(input);
      state.copyCalls.push(call);
      const idempotent = state.copyCalls.slice(0, -1)
        .some(previous => previous.requestId === call.requestId);
      return { targetCourseId: COPY_ID, initialCourseRevision: 1, idempotent };
    }
  };
  return { adapter, state };
}

async function channelCall(channel, adapter, name, args) {
  const handler = channel === "actions"
    ? createAuthoringActionHandler({
        adapter,
        allowedOrigins: new Set([ORIGIN]),
        actionBaseUrl: ACTION_URL,
        publicAppUrl: adapter.publicAppUrl
      })
    : createAuthoringMcpHandler({
        adapter,
        allowedOrigins: new Set([ORIGIN]),
        resourceUrl: MCP_URL,
        authorizationServer: "https://project.example/auth/v1"
      });
  const action = channel === "actions" ? encodeCourseActionTaskRequest(name, args) : null;
  const response = await handler(new Request(
    channel === "actions" ? `${ACTION_URL}/${action.operationName}` : MCP_URL,
    {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        Authorization: "Bearer synthetic-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(channel === "mcp" ? { "MCP-Protocol-Version": ARALEARN_MCP_PROTOCOL_VERSION } : {})
      },
      body: JSON.stringify(channel === "actions"
        ? action.arguments
        : { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
    }
  ));
  const payload = await response.json();
  return {
    channel,
    status: response.status,
    payload,
    result: channel === "actions" ? payload : payload.result?.structuredContent
  };
}

function expectSuccess(response) {
  assert.equal(response.status, 200, JSON.stringify(response.payload));
  assert.equal(response.result?.error, undefined, JSON.stringify(response.payload));
  assert.equal(typeof response.result?.result, "string", JSON.stringify(response.payload));
  return response.result;
}

function expectFailure(response, code) {
  const error = response.result?.error;
  assert.ok(error, JSON.stringify(response.payload));
  if (code) assert.equal(error.code, code, JSON.stringify(error));
  if (response.channel === "mcp") {
    assert.equal(response.payload.result.isError, true);
  } else {
    assert.notEqual(response.status, 200);
  }
  return error;
}

function decodeCopyToken(token) {
  assert.match(token, /^[A-Za-z0-9_-]+$/u);
  return JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
}

function encodeCopyToken(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function creationTokenParts(token) {
  assert.ok(token.startsWith(`${CONFIRMATION_PREFIX}:`));
  const [requestId, digest, ...extra] = token.slice(CONFIRMATION_PREFIX.length + 1).split(":");
  assert.equal(extra.length, 0);
  assert.match(requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  assert.match(digest, /^[a-f0-9]{64}$/u);
  return { requestId, digest };
}

test("catálogo de criação aceita confirmação compacta e não expõe controles do payload", () => {
  const create = COURSE_HUMAN_TASKS.find(({ name }) => name === "criar_curso");
  const copy = COURSE_HUMAN_TASKS.find(({ name }) => name === "copiar_curso");
  assert.deepEqual(Object.keys(create.inputSchema.properties).sort(),
    ["confirmacao", "objetivo", "titulo"]);
  assert.deepEqual(Object.keys(copy.inputSchema.properties).sort(),
    ["confirmacao", "curso", "titulo"]);
  assert.match(create.description, /conta protegida/iu);
  assert.match(create.inputSchema.properties.confirmacao.description, /não editar/iu);
});

for (const channel of ["mcp", "actions"]) {
  test(`${channel} conta sem corte cria diretamente sem creationGeneration`, async () => {
    const { adapter, state } = adapterFixture({ generation: null });
    const created = expectSuccess(await channelCall(channel, adapter, "criar_curso", {
      titulo: "Novo curso",
      objetivo: "Ensinar redes."
    }));
    assert.equal(state.createCalls.length, 1);
    const command = state.createCalls[0];
    assert.equal(command.principal.actorId, ACTOR_ID);
    assert.equal(command.title, "Novo curso");
    assert.equal(command.objective, "Ensinar redes.");
    assert.match(command.requestId, /^[a-z0-9-]{36}$/u);
    assert.equal(Object.hasOwn(command, "creationGeneration"), false);
    assert.equal(Object.hasOwn(command, "sessionId"), false);
    assert.equal(Object.hasOwn(created.context, "confirmacao"), false);
    assert.equal(state.generationCalls.length, 1);
    assert.ok(Number.isFinite(state.generationCalls[0].deadlineAt));
  });

  test(`${channel} cópia sem corte prepara e confirma sem expor geração`, async () => {
    const { adapter, state } = adapterFixture({ generation: null });
    const prepared = expectSuccess(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Minha cópia"
    }));
    assert.equal(state.copyCalls.length, 0);
    const token = prepared.context.confirmacao;
    const decoded = decodeCopyToken(token);
    assert.deepEqual(Object.keys(decoded).sort(), ["actor", "binding", "courseTitle", "request"]);
    assert.match(decoded.binding, /^[a-f0-9]{64}$/u);
    assert.equal(Object.hasOwn(decoded.request, "creationGeneration"), false);
    assert.equal(JSON.stringify(decoded).includes("creationGeneration"), false);
    assert.equal(state.generationCalls.length, 1);

    const confirmed = expectSuccess(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Minha cópia",
      confirmacao: token
    }));
    assert.equal(state.copyCalls.length, 1);
    const command = state.copyCalls[0];
    assert.equal(Object.hasOwn(command, "creationGeneration"), false);
    assert.equal(Object.hasOwn(command, "sessionId"), false);
    assert.equal(command.requestId, decoded.request.requestId);
    assert.equal(command.confirmed, true);
    assert.equal(confirmed.context.confirmacao, token);
    assert.equal(state.generationCalls.length, 2);
  });

  test(`${channel} conta protegida prepara criar_curso e nunca cria com payload antigo`, async () => {
    const { adapter, state } = adapterFixture({ generation: GENERATION_ONE });
    const oldPayload = { titulo: "Curso protegido", objetivo: "Ensinar com segurança." };
    const first = expectSuccess(await channelCall(channel, adapter, "criar_curso", oldPayload));
    const second = expectSuccess(await channelCall(channel, adapter, "criar_curso", oldPayload));
    assert.equal(state.createCalls.length, 0);
    assert.equal(state.generationCalls.length, 2);
    assert.ok(first.context.confirmacao && second.context.confirmacao);
    assert.notEqual(first.context.confirmacao, second.context.confirmacao);
    for (const response of [first, second]) {
      assert.equal(response.deepLink, null);
      assert.match(response.nextDecision, /pessoa titular/iu);
      assert.match(response.nextDecision, /não confirme por iniciativa própria/iu);
      const token = response.context.confirmacao;
      assert.ok(token.length <= 512 && token.length < 200);
      for (const secret of [ACTOR_ID, GENERATION_ONE, oldPayload.titulo, oldPayload.objetivo]) {
        assert.equal(token.includes(secret), false, `token não deve conter ${secret}`);
      }
      creationTokenParts(token);
    }
  });

  test(`${channel} conta protegida só cria na chamada seguinte e reutiliza o requestId`, async () => {
    const { adapter, state } = adapterFixture({ generation: GENERATION_ONE });
    const payload = { titulo: "Curso protegido", objetivo: "Ensinar com segurança." };
    const prepared = expectSuccess(await channelCall(channel, adapter, "criar_curso", payload));
    const token = prepared.context.confirmacao;
    const { requestId } = creationTokenParts(token);
    assert.equal(state.createCalls.length, 0);

    const created = expectSuccess(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: token
    }));
    assert.equal(state.createCalls.length, 1);
    const first = state.createCalls[0];
    assert.equal(first.principal.actorId, ACTOR_ID);
    assert.equal(first.creationGeneration, GENERATION_ONE);
    assert.equal(first.requestId, requestId);
    assert.equal(first.title, payload.titulo);
    assert.equal(first.objective, payload.objetivo);
    assert.equal(Object.hasOwn(first, "sessionId"), false);
    assert.equal(created.context.confirmacao, token);

    expectSuccess(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: token
    }));
    assert.equal(state.createCalls.length, 2);
    const { deadlineAt: firstDeadline, ...firstReplay } = state.createCalls[0];
    const { deadlineAt: replayDeadline, ...secondReplay } = state.createCalls[1];
    assert.ok(Number.isFinite(firstDeadline) && Number.isFinite(replayDeadline));
    assert.deepEqual(secondReplay, firstReplay, "o replay conserva a mesma intenção e o mesmo requestId");

    const otherRequestId = "99999999-9999-4999-8999-999999999999";
    const changedRequest = `${CONFIRMATION_PREFIX}:${otherRequestId}:${creationTokenParts(token).digest}`;
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: changedRequest
    }), "invalid_human_creation_confirmation");
    const { requestId: originalRequestId, digest } = creationTokenParts(token);
    const changedDigest = digest.slice(0, -1) + (digest.endsWith("0") ? "1" : "0");
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: `${CONFIRMATION_PREFIX}:${originalRequestId}:${changedDigest}`
    }), "invalid_human_creation_confirmation");
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      titulo: "Outro título",
      confirmacao: token
    }), "invalid_human_creation_confirmation");
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      objetivo: "Outro objetivo.",
      confirmacao: token
    }), "invalid_human_creation_confirmation");
    assert.equal(state.createCalls.length, 2);

    state.generation = GENERATION_TWO;
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: token
    }), "invalid_human_creation_confirmation");
    state.generation = null;
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: token
    }), "invalid_human_creation_confirmation");
    assert.equal(state.createCalls.length, 2, "mudança de geração não promove token antigo");

    const other = adapterFixture({ generation: GENERATION_ONE, actorId: OTHER_ACTOR_ID });
    const otherToken = expectSuccess(await channelCall(channel, other.adapter, "criar_curso", payload))
      .context.confirmacao;
    state.generation = GENERATION_ONE;
    expectFailure(await channelCall(channel, adapter, "criar_curso", {
      ...payload,
      confirmacao: otherToken
    }), "invalid_human_creation_confirmation");
    assert.equal(state.createCalls.length, 2, "token de outra conta não cria");
  });

  test(`${channel} objetivo de 2.000 caracteres permanece compacto e sem PII`, async () => {
    const { adapter, state } = adapterFixture({ generation: GENERATION_ONE });
    const title = "Curso com objetivo longo";
    const objective = "Explicar relações, condições e consequências com clareza em português. "
      .repeat(30).slice(0, 2000);
    assert.equal(objective.length, 2000);
    const prepared = expectSuccess(await channelCall(channel, adapter, "criar_curso", {
      titulo: title,
      objetivo: objective
    }));
    const token = prepared.context.confirmacao;
    assert.ok(token.length <= 512);
    assert.ok(token.length < 200, "confirmação compacta independe do tamanho do objetivo");
    assert.equal(token.includes(title), false);
    assert.equal(token.includes("Explicar relações"), false);
    assert.equal(token.includes(ACTOR_ID), false);
    assert.equal(token.includes(GENERATION_ONE), false);
    creationTokenParts(token);

    expectSuccess(await channelCall(channel, adapter, "criar_curso", {
      titulo: title,
      objetivo: objective,
      confirmacao: token
    }));
    assert.equal(state.createCalls.length, 1);
    assert.equal(state.createCalls[0].objective, objective);
    assert.equal(state.createCalls[0].creationGeneration, GENERATION_ONE);
  });

  test(`${channel} cópia protegida vincula geração sem expor e recusa token antigo ou alterado`, async () => {
    const { adapter, state } = adapterFixture({ generation: GENERATION_ONE });
    const prepared = expectSuccess(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida"
    }));
    assert.equal(state.copyCalls.length, 0);
    assert.equal(state.generationCalls.length, 1);
    const token = prepared.context.confirmacao;
    const decoded = decodeCopyToken(token);
    assert.deepEqual(Object.keys(decoded).sort(), ["actor", "binding", "courseTitle", "request"]);
    assert.match(decoded.binding, /^[a-f0-9]{64}$/u);
    assert.equal(token.includes(GENERATION_ONE), false);
    assert.equal(JSON.stringify(decoded).includes(GENERATION_ONE), false);
    assert.equal(JSON.stringify(decoded).includes("creationGeneration"), false);
    assert.equal(Object.hasOwn(decoded.request, "creationGeneration"), false);

    const confirmed = expectSuccess(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida",
      confirmacao: token
    }));
    assert.equal(state.copyCalls.length, 1);
    const command = state.copyCalls[0];
    assert.equal(command.creationGeneration, GENERATION_ONE);
    assert.equal(command.requestId, decoded.request.requestId);
    assert.equal(command.sourceCourseId, SOURCE_ID);
    assert.equal(command.confirmed, true);
    assert.equal(Object.hasOwn(command, "sessionId"), false);
    assert.equal(confirmed.context.confirmacao, token);

    state.generation = GENERATION_TWO;
    expectFailure(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida",
      confirmacao: token
    }), "invalid_human_course_operation");
    assert.equal(state.copyCalls.length, 1, "token da geração anterior não cria cópia");

    state.generation = GENERATION_ONE;
    const tamperedRequest = {
      ...decoded,
      request: {
        ...decoded.request,
        requestId: "copy:1788610000001:99999999-9999-4999-8999-999999999999",
        requestedAt: new Date(1788610000001).toISOString()
      }
    };
    expectFailure(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida",
      confirmacao: encodeCopyToken(tamperedRequest)
    }), "invalid_human_course_operation");
    const wrongBinding = {
      ...decoded,
      binding: "0".repeat(64)
    };
    expectFailure(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida",
      confirmacao: encodeCopyToken(wrongBinding)
    }), "invalid_human_course_operation");
    const { binding, ...legacyToken } = decoded;
    void binding;
    expectFailure(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida",
      confirmacao: encodeCopyToken(legacyToken)
    }), "invalid_human_course_operation");
    assert.equal(state.copyCalls.length, 1);

    const oldAccount = adapterFixture({ generation: null });
    const oldToken = expectSuccess(await channelCall(channel, oldAccount.adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida"
    })).context.confirmacao;
    oldAccount.state.generation = GENERATION_ONE;
    expectFailure(await channelCall(channel, oldAccount.adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia protegida",
      confirmacao: oldToken
    }), "invalid_human_course_operation");
    assert.equal(oldAccount.state.copyCalls.length, 0,
      "token preparado antes do corte não é promovido à geração corrente");
  });

  test(`${channel} rejeita sessionId, ator ou geração no payload`, async () => {
    const { adapter, state } = adapterFixture({ generation: GENERATION_ONE });
    for (const extra of [
      { sessionId: "50000000-0000-4000-8000-000000000001" },
      { ator: ACTOR_ID },
      { creationGeneration: GENERATION_ONE }
    ]) {
      expectFailure(await channelCall(channel, adapter, "criar_curso", {
        titulo: "Curso",
        objetivo: "Objetivo.",
        ...extra
      }), "unknown_human_task_argument");
    }
    expectFailure(await channelCall(channel, adapter, "copiar_curso", {
      curso: SOURCE_COURSE.title,
      titulo: "Cópia",
      sessionId: "50000000-0000-4000-8000-000000000001"
    }), "unknown_human_task_argument");
    assert.equal(state.createCalls.length, 0);
    assert.equal(state.copyCalls.length, 0);
    assert.equal(state.generationCalls.length, 0);
  });
}
