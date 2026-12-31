import test from "node:test";
import assert from "node:assert/strict";

import { CourseApiClient } from "../../src/supabase/CourseApiClient.js";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { executeCourseRoute } from "../../supabase/functions/_shared/aralearn-authoring/courseRouter.js";
import { routeCourseRequest } from "../../supabase/functions/_shared/aralearn-authoring/courseProtocol.js";

const COURSE = "10000000-0000-4000-8000-000000000001";
const PERSON = "20000000-0000-4000-8000-000000000002";
const OTHER_PERSON = "20000000-0000-4000-8000-000000000003";
const CURSOR = "dir_cursor_0123456789";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json" }
});

function client(fetchImpl, extra = {}) {
  return new CourseApiClient({
    projectUrl: "https://project.supabase.co",
    publishableKey: "sb_publishable_test",
    authClient: { getAccessToken: async () => "session" },
    fetchImpl,
    ...extra
  });
}

function adapter(fetchImpl) {
  return new CourseSupabaseAdapter({
    supabaseUrl: "https://project.example",
    serverApiKey: "sb_secret_test",
    publishableKey: "sb_publishable_test",
    publicAppUrl: "https://app.example/AraLearn/",
    fetchImpl,
    attempts: 1
  });
}

function request(path, query = "") {
  return new Request(`https://aralearn.invalid${path}${query ? `?${query}` : ""}`, {
    method: "GET"
  });
}

const applicationPrincipal = {
  actorId: PERSON,
  authenticationKind: "application",
  scopes: ["authoring:read"]
};

test("diretório público do cliente envia filtro opcional e cursor e devolve somente ID e username", async () => {
  const calls = [];
  const api = client(async url => {
    calls.push(new URL(url));
    const search = new URL(url).searchParams;
    if (search.get("cursor")) {
      return json({ ok: true, data: {
        people: [
          { userId: PERSON, username: "alice" },
          { userId: OTHER_PERSON, username: "alice.b" }
        ],
        nextCursor: CURSOR
      } });
    }
    return json({ ok: true, data: {
      people: [{ userId: PERSON, username: "alice" }],
      nextCursor: null
    } });
  });

  const first = await api.listCourseAccessPeople(COURSE);
  assert.deepEqual(first, {
    people: [{ userId: PERSON, username: "alice" }],
    nextCursor: null
  });
  assert.equal(calls[0].pathname,
    `/functions/v1/aralearn-course-api/v1/courses/${COURSE}/access/directory`);
  assert.equal(calls[0].searchParams.has("query"), false);
  assert.equal(calls[0].searchParams.has("cursor"), false);
  assert.equal(calls[0].searchParams.get("limit"), "10");

  const second = await api.listCourseAccessPeople(COURSE, {
    query: " @Al",
    cursor: CURSOR,
    limit: 2
  });
  assert.equal(calls[1].searchParams.get("query"), "al");
  assert.equal(calls[1].searchParams.get("cursor"), CURSOR);
  assert.equal(calls[1].searchParams.get("limit"), "2");
  assert.deepEqual(second.people.map((person) => Object.keys(person).sort()), [
    ["userId", "username"],
    ["userId", "username"]
  ]);
  assert.equal(second.nextCursor, CURSOR);
});

test("cliente rejeita dados extras, página incoerente e campos privados no diretório", async () => {
  const basePerson = { userId: PERSON, username: "alice" };
  for (const data of [
    { people: [{ ...basePerson, email: "private@example.test" }], nextCursor: null },
    { people: [{ ...basePerson, avatarUrl: "https://invalid" }], nextCursor: null },
    { people: [{ userId: PERSON, username: "Alice" }], nextCursor: null },
    { people: [basePerson, basePerson], nextCursor: null },
    { people: [basePerson], nextCursor: CURSOR },
    { people: [], nextCursor: null, rateLimited: false },
    { people: [], nextCursor: "short" }
  ]) {
    const api = client(async () => json({ ok: true, data }));
    await assert.rejects(api.listCourseAccessPeople(COURSE, {
      limit: data.nextCursor === CURSOR ? 2 : 1
    }), TypeError);
  }
  const api = client(async () => assert.fail("Sem rede para entrada inválida"));
  await assert.rejects(api.listCourseAccessPeople(COURSE, { query: "a" }), TypeError);
  await assert.rejects(api.listCourseAccessPeople(COURSE, { limit: 11 }), TypeError);
  await assert.rejects(api.listCourseAccessPeople(COURSE, { cursor: "bad cursor" }), TypeError);
  const visitor = client(async () => assert.fail("Visitante não consulta diretório"), {
    visitor: true,
    authClient: { getAccessToken: async () => "residual" }
  });
  await assert.rejects(visitor.listCourseAccessPeople(COURSE), { code: "AUTH_REQUIRED" });
});

test("rota de diretório exige aplicativo, normaliza consulta e preserva busca existente", async () => {
  const path = `/v1/courses/${COURSE}/access/directory`;
  assert.deepEqual(routeCourseRequest("GET", path), {
    name: "listCourseAccessPeople",
    courseId: COURSE
  });
  assert.deepEqual(routeCourseRequest("GET", `/v1/courses/${COURSE}/access/people`), {
    name: "searchCourseAccessPeople",
    courseId: COURSE
  });
  const calls = [];
  const adapterBody = {
    async listCourseAccessPeople(value) {
      calls.push(value);
      return { people: [], nextCursor: null };
    }
  };
  const response = await executeCourseRoute({
    request: request(path, `query=%40Ab&cursor=${CURSOR}&limit=7`),
    route: routeCourseRequest("GET", path),
    adapter: adapterBody,
    principal: applicationPrincipal
  });
  assert.deepEqual(response.data, { people: [], nextCursor: null });
  assert.equal(calls[0].query, "ab");
  assert.equal(calls[0].cursor, CURSOR);
  assert.equal(calls[0].limit, 7);
  assert.equal(calls[0].principal, applicationPrincipal);

  await executeCourseRoute({
    request: request(path),
    route: routeCourseRequest("GET", path),
    adapter: adapterBody,
    principal: applicationPrincipal
  });
  assert.equal(calls[1].query, "");
  assert.equal(calls[1].cursor, null);
  assert.equal(calls[1].limit, 10);

  for (const [query, code] of [
    ["query=a", "invalid_person_handle"],
    ["limit=11", "invalid_pagination"],
    ["cursor=short", "invalid_pagination"],
    ["cursor=bad%20cursor", "invalid_pagination"],
    ["extra=1", "invalid_people_search"],
    ["limit=2&limit=3", "invalid_people_search"]
  ]) {
    await assert.rejects(executeCourseRoute({
      request: request(path, query),
      route: routeCourseRequest("GET", path),
      adapter: adapterBody,
      principal: applicationPrincipal
    }), (error) => error.code === code);
  }
  await assert.rejects(executeCourseRoute({
    request: request(path),
    route: routeCourseRequest("GET", path),
    adapter: adapterBody,
    principal: { actorId: PERSON, authenticationKind: "oauth", scopes: ["authoring:read"] }
  }), { status: 403, code: "application_only_operation" });
  await assert.rejects(executeCourseRoute({
    request: request(path),
    route: routeCourseRequest("GET", path),
    adapter: adapterBody,
    principal: { actorId: null, authenticationKind: "public", scopes: [] }
  }), { status: 401 });
});

test("adaptador usa RPC paginada, valida projeção e sinaliza cota e cursor recusados", async () => {
  const calls = [];
  const valid = {
    contract: "aralearn.course-access-directory.v1",
    courseId: COURSE,
    people: [{ userId: PERSON, username: "alice" }],
    nextCursor: null
  };
  const value = adapter(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return json(valid);
  });
  const result = await value.listCourseAccessPeople({
    principal: { actorId: PERSON },
    courseId: COURSE,
    query: "al",
    cursor: null,
    limit: 10
  });
  assert.deepEqual(result, { people: [{ userId: PERSON, username: "alice" }], nextCursor: null });
  assert.match(calls[0].url, /\/rpc\/list_course_access_people_for_actor_v1$/u);
  assert.deepEqual(calls[0].body, {
    p_actor_id: PERSON,
    p_course_id: COURSE,
    p_query: "al",
    p_cursor: null,
    p_limit: 10
  });

  for (const response of [
    { ...valid, people: [{ ...valid.people[0], email: "private@example.test" }] },
    { ...valid, people: [{ userId: PERSON, username: "bob" }] },
    { ...valid, extra: true },
    { ...valid, nextCursor: CURSOR },
    { ...valid, rateLimited: true }
  ]) {
    const invalid = adapter(async () => json(response));
    await assert.rejects(invalid.listCourseAccessPeople({
      principal: { actorId: PERSON }, courseId: COURSE, query: "al", limit: 10
    }), (error) => error.status === 503 && error.code === "course_service_unavailable");
  }

  const limited = adapter(async () => json({
    contract: "aralearn.course-access-directory.v1",
    courseId: COURSE,
    people: [],
    nextCursor: null,
    rateLimited: true
  }));
  await assert.rejects(limited.listCourseAccessPeople({
    principal: { actorId: PERSON }, courseId: COURSE
  }), { status: 429, code: "course_access_rate_limited" });

  for (const message of [
    "Cursor de pessoas inválido.",
    "Cursor de pessoas pertence a outro Curso ou filtro."
  ]) {
    const rejected = adapter(async () => json({ code: "22023", message }, 400));
    await assert.rejects(rejected.listCourseAccessPeople({
      principal: { actorId: PERSON }, courseId: COURSE, cursor: CURSOR
    }), { status: 422, code: "invalid_course_people_cursor" });
  }
});

test("listCourseAccess devolve a lista inteira recebida do serviço", async () => {
  const people = Array.from({ length: 25 }, (_, index) => ({
    userId: `${String(index + 1).padStart(8, "0")}-0000-4000-8000-000000000001`,
    handle: `pessoa${String(index + 1).padStart(2, "0")}`,
    avatarObjectKey: null,
    grantedAt: "2026-12-26T12:00:00Z",
    canCopy: index % 2 === 0
  }));
  const payload = {
    contract: "aralearn.course-people.v3",
    courseId: COURSE,
    owner: { userId: PERSON, handle: "autor", avatarObjectKey: null, canCopy: true },
    people
  };
  const api = client(async (url) => {
    assert.match(url, new RegExp(`/v1/courses/${COURSE}/access$`, "u"));
    return json({ ok: true, data: payload });
  });
  assert.deepEqual(await api.listCourseAccess(COURSE), payload);
});
