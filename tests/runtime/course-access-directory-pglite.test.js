import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER_OWNER = "10000000-0000-4000-8000-000000000002";
const STUDENT = "10000000-0000-4000-8000-000000000003";
const NULL_HANDLE = "40000000-0000-4000-8000-000000000001";
const GONE = "40000000-0000-4000-8000-000000000002";
const ANONYMOUS = "40000000-0000-4000-8000-000000000003";
const BANNED_FUTURE = "40000000-0000-4000-8000-000000000004";
const RESTORED = "40000000-0000-4000-8000-000000000005";
const ALICE_A = "50000000-0000-4000-8000-000000000001";
const ALICE_B = "50000000-0000-4000-8000-000000000002";
const ALICE_BETA = "50000000-0000-4000-8000-000000000003";
const BOB = "50000000-0000-4000-8000-000000000004";
const CAROL = "50000000-0000-4000-8000-000000000005";
const DAVE = "50000000-0000-4000-8000-000000000006";
const ERICA = "50000000-0000-4000-8000-000000000007";
const FRANK = "50000000-0000-4000-8000-000000000008";
const GRACE = "50000000-0000-4000-8000-000000000009";
const HENRY = "50000000-0000-4000-8000-000000000010";
const IRIS = "50000000-0000-4000-8000-000000000011";
const COURSE = "60000000-0000-4000-8000-000000000001";
const OTHER_COURSE = "60000000-0000-4000-8000-000000000002";
const PUBLIC_COURSE = "60000000-0000-4000-8000-000000000003";
const FOREIGN_COURSE = "60000000-0000-4000-8000-000000000004";
const MIGRATION = "20261226000100_course_access_directory.sql";
const FUNCTION = "public.list_course_access_people_for_actor_v1(uuid,uuid,text,text,integer)";

const readMigration = (name) => fs.readFile(
  new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"
);

function functionSql(source, name, delimiter = "$function$") {
  const start = new RegExp(
    `create(?: or replace)? function ${name.replaceAll(".", "\\.")}\\(`, "u"
  ).exec(source);
  assert.ok(start, `Função precursora ${name}`);
  const end = source.indexOf(`${delimiter};`, start.index);
  assert.ok(end > start.index, `Fim da função ${name}`);
  return source.slice(start.index, end + delimiter.length + 1);
}

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    create table auth.users(
      id uuid primary key,
      deleted_at timestamptz,
      is_anonymous boolean default false,
      banned_until timestamptz
    );
    create table public.person_profiles(
      user_id uuid primary key,
      handle text,
      avatar_object_key text
    );
    create table public.courses(
      id uuid primary key,
      owner_id uuid,
      visibility text not null default 'private',
      revision bigint not null default 1
    );
    create table public.course_access(
      course_id uuid,
      user_id uuid,
      can_copy boolean not null default false,
      primary key(course_id, user_id)
    );
    create function private.require_service_role() returns void
      language sql as $$ select $$;
    create function public.get_aralearn_runtime_manifest() returns jsonb
      language sql stable security definer set search_path = pg_catalog as $$
        select '{"schemaRevision":"20261224000100","contractVersion":1,"features":[]}'::jsonb
      $$;
  `);

  const lifecycle = await readMigration("20260821191340_harden_current_data_lifecycle.sql");
  const tableStart = lifecycle.indexOf("create table private.course_access_grant_rate_limits(");
  assert.ok(tableStart > 0);
  await db.exec(lifecycle.slice(tableStart, lifecycle.indexOf("\n);", tableStart) + 3));
  await db.exec(`
    alter table private.course_access_grant_rate_limits
      add column search_attempt_count bigint not null default 0
      check(search_attempt_count >= 0);
  `);

  const identity = await readMigration("20260905062817_public_course_access_and_identity.sql");
  for (const name of [
    "private.normalize_person_handle_v1",
    "private.course_ownership_v1",
    "private.consume_course_people_rate_v1"
  ]) {
    await db.exec(functionSql(identity, name));
  }
  const cutover = await readMigration("20260817140000_course_identity_cutover.sql");
  await db.exec(functionSql(cutover, "private.require_course_access_v1"));
  await db.exec(await readMigration(MIGRATION));

  await db.exec(`
    insert into auth.users(id, deleted_at, is_anonymous, banned_until) values
      ('${OWNER}', null, false, null),
      ('${OTHER_OWNER}', null, false, null),
      ('${STUDENT}', null, false, null),
      ('${NULL_HANDLE}', null, false, null),
      ('${GONE}', now(), false, null),
      ('${ANONYMOUS}', null, true, null),
      ('${BANNED_FUTURE}', null, false, now() + interval '1 hour'),
      ('${RESTORED}', null, false, now() - interval '1 hour'),
      ('${ALICE_A}', null, false, null),
      ('${ALICE_B}', null, false, null),
      ('${ALICE_BETA}', null, false, null),
      ('${BOB}', null, false, null),
      ('${CAROL}', null, false, null),
      ('${DAVE}', null, false, null),
      ('${ERICA}', null, false, null),
      ('${FRANK}', null, false, null),
      ('${GRACE}', null, false, null),
      ('${HENRY}', null, false, null),
      ('${IRIS}', null, false, null);
    insert into public.person_profiles(user_id, handle) values
      ('${OWNER}', 'titular'),
      ('${OTHER_OWNER}', 'autor2'),
      ('${STUDENT}', 'estudante'),
      ('${NULL_HANDLE}', null),
      ('${GONE}', 'gone'),
      ('${ANONYMOUS}', 'anon'),
      ('${BANNED_FUTURE}', 'banned'),
      ('${RESTORED}', 'restored'),
      ('${ALICE_A}', 'alice'),
      ('${ALICE_B}', 'alice'),
      ('${ALICE_BETA}', 'alice.beta'),
      ('${BOB}', 'bob'),
      ('${CAROL}', 'carol'),
      ('${DAVE}', 'dave'),
      ('${ERICA}', 'erica'),
      ('${FRANK}', 'frank'),
      ('${GRACE}', 'grace'),
      ('${HENRY}', 'henry'),
      ('${IRIS}', 'iris');
    insert into public.courses(id, owner_id, visibility) values
      ('${COURSE}', '${OWNER}', 'private'),
      ('${OTHER_COURSE}', '${OWNER}', 'private'),
      ('${PUBLIC_COURSE}', '${OWNER}', 'public'),
      ('${FOREIGN_COURSE}', '${OTHER_OWNER}', 'private');
    insert into public.course_access(course_id, user_id, can_copy) values
      ('${COURSE}', '${STUDENT}', false),
      ('${FOREIGN_COURSE}', '${STUDENT}', false);
  `);
  return db;
}

async function directory(db, {
  actor = OWNER,
  course = COURSE,
  query = "",
  cursor = null,
  limit = 10
} = {}) {
  const result = await db.query(
    `select public.list_course_access_people_for_actor_v1($1,$2,$3,$4,$5) value`,
    [actor, course, query, cursor, limit]
  );
  return result.rows[0].value;
}

async function rejectsWith(promise, code, messagePattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    if (messagePattern) assert.match(error.message, messagePattern);
    return true;
  });
}

test("diretório SQL pagina todas as contas elegíveis com ordem estável e desempate", async () => {
  const db = await fixture();
  try {
    const expected = [
      [ALICE_A, "alice"],
      [ALICE_B, "alice"],
      [ALICE_BETA, "alice.beta"],
      [OTHER_OWNER, "autor2"],
      [BOB, "bob"],
      [CAROL, "carol"],
      [DAVE, "dave"],
      [ERICA, "erica"],
      [STUDENT, "estudante"],
      [FRANK, "frank"],
      [GRACE, "grace"],
      [HENRY, "henry"],
      [IRIS, "iris"],
      [RESTORED, "restored"]
    ];
    const pages = [];
    let cursor = null;
    let guard = 0;
    do {
      const page = await directory(db, { limit: 3, cursor });
      assert.equal(page.contract, "aralearn.course-access-directory.v1");
      assert.equal(page.courseId, COURSE);
      assert.ok(Array.isArray(page.people));
      assert.ok(page.people.length <= 3);
      for (const person of page.people) {
        assert.deepEqual(Object.keys(person).sort(), ["userId", "username"]);
      }
      pages.push(page.people);
      cursor = page.nextCursor;
      assert.ok(cursor === null || /^[A-Za-z0-9_-]+={0,2}$/u.test(cursor));
      guard += 1;
      assert.ok(guard < 10, "A paginação precisa avançar sem repetir páginas.");
    } while (cursor !== null);
    assert.deepEqual(
      pages.flat().map(({ userId, username }) => [userId, username]),
      expected
    );
    const text = JSON.stringify(pages);
    for (const forbidden of [OWNER, NULL_HANDLE, GONE, ANONYMOUS, BANNED_FUTURE]) {
      assert.equal(text.includes(forbidden), false);
    }
    assert.equal(text.includes("@"), false);
    assert.equal(text.includes("avatar"), false);
    assert.equal(text.includes("email"), false);
  } finally {
    await db.close();
  }
});

test("filtro opcional usa prefixo normalizado e cursor fica vinculado ao curso e ao filtro", async () => {
  const db = await fixture();
  try {
    const first = await directory(db, { query: " @AL ", limit: 1 });
    assert.deepEqual(first.people, [{ userId: ALICE_A, username: "alice" }]);
    assert.equal(typeof first.nextCursor, "string");
    const second = await directory(db, {
      query: "al",
      cursor: first.nextCursor,
      limit: 1
    });
    assert.deepEqual(second.people, [{ userId: ALICE_B, username: "alice" }]);
    const third = await directory(db, {
      query: "al",
      cursor: second.nextCursor,
      limit: 1
    });
    assert.deepEqual(third.people, [{ userId: ALICE_BETA, username: "alice.beta" }]);
    assert.equal(third.nextCursor, null);

    const noPrefixMatches = await directory(db, { query: "zz", limit: 10 });
    assert.deepEqual(noPrefixMatches.people, []);
    assert.equal(noPrefixMatches.nextCursor, null);

    await rejectsWith(directory(db, {
      course: OTHER_COURSE,
      query: "al",
      cursor: first.nextCursor,
      limit: 1
    }), "22023", /outro Curso ou filtro/u);
    await rejectsWith(directory(db, {
      query: "alice",
      cursor: first.nextCursor,
      limit: 1
    }), "22023", /outro Curso ou filtro/u);
    for (const invalid of ["short", "bad cursor", `${first.nextCursor}!`]) {
      await rejectsWith(directory(db, { cursor: invalid }), "22023", /Cursor de pessoas inválido/u);
    }
    await rejectsWith(directory(db, { limit: 11 }), "22023", /Limite/u);
    await rejectsWith(directory(db, { query: "a" }), "22023", /Identificador inválido/u);
  } finally {
    await db.close();
  }
});

test("somente proprietário em curso privado alcança cada página", async () => {
  const db = await fixture();
  try {
    await rejectsWith(directory(db, { actor: STUDENT }), "42501");
    await rejectsWith(directory(db, { actor: null }), "42501");
    await rejectsWith(directory(db, { actor: OTHER_OWNER }), "PT404");
    await rejectsWith(directory(db, { actor: OWNER, course: FOREIGN_COURSE }), "PT404");
    await rejectsWith(directory(db, { course: PUBLIC_COURSE }), "42501", /somente em Curso privado/u);

    const first = await directory(db, { limit: 1 });
    await rejectsWith(directory(db, { actor: STUDENT, cursor: first.nextCursor, limit: 1 }), "42501");
    await rejectsWith(directory(db, { course: PUBLIC_COURSE, cursor: first.nextCursor, limit: 1 }), "42501");
  } finally {
    await db.close();
  }
});

test("diretório reutiliza a cota de sessenta buscas sem consumir concessões e tem ACL fechada", async () => {
  const db = await fixture();
  try {
    await directory(db, { limit: 1 });
    const rate = (await db.query(`
      select search_attempt_count, attempt_count, granted_count
      from private.course_access_grant_rate_limits where actor_id = $1
    `, [OWNER])).rows[0];
    assert.equal(rate.search_attempt_count, 1);
    assert.equal(rate.attempt_count, 0);
    assert.equal(rate.granted_count, 0);

    await db.query(`
      update private.course_access_grant_rate_limits
      set search_attempt_count = 60 where actor_id = $1
    `, [OWNER]);
    const limited = await directory(db, { limit: 1 });
    assert.equal(limited.rateLimited, true);
    assert.deepEqual(limited.people, []);
    assert.equal(limited.nextCursor, null);
    const after = (await db.query(`
      select search_attempt_count, attempt_count
      from private.course_access_grant_rate_limits where actor_id = $1
    `, [OWNER])).rows[0];
    assert.equal(after.search_attempt_count, 61);
    assert.equal(after.attempt_count, 0);

    for (const role of ["anon", "authenticated"]) {
      const allowed = (await db.query(
        `select has_function_privilege($1, $2, 'execute') value`,
        [role, FUNCTION]
      )).rows[0].value;
      assert.equal(allowed, false, `${role} não executa o diretório diretamente`);
    }
    const service = (await db.query(
      `select has_function_privilege('service_role', $1, 'execute') value`,
      [FUNCTION]
    )).rows[0].value;
    assert.equal(service, true);
    assert.equal(
      (await db.query(`select public.get_aralearn_runtime_manifest()->>'schemaRevision' value`)).rows[0].value,
      "20261226000100"
    );
  } finally {
    await db.close();
  }
});
