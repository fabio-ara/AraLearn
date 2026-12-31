import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { PGlite } from "@electric-sql/pglite";

const migrationUrl = new URL(
  "../../supabase/migrations/20261226000200_course_private_text.sql",
  import.meta.url
);

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const COURSE = "20000000-0000-4000-8000-000000000001";
const OTHER_COURSE = "20000000-0000-4000-8000-000000000002";
const COPY_COURSE = "20000000-0000-4000-8000-000000000003";
const MAX_TEXT_BYTES = 262144;
const MAX_SOURCE_BYTES = 8388608;
const MAX_COURSE_BYTES = 67108864;

const sha256 = (value) => createHash("sha256")
  .update(Buffer.from(value, "utf8")).digest("hex");
const bytes = (value) => Buffer.byteLength(value, "utf8");

async function fixture() {
  const database = new PGlite();
  await database.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;

    create table auth.users(id uuid primary key);
    create table public.courses(
      id uuid primary key,
      owner_id uuid not null references auth.users(id) on delete cascade,
      revision bigint not null default 1,
      updated_at timestamptz not null default now()
    );
    create table private.course_sources(
      course_id uuid not null references public.courses(id) on delete cascade,
      source_id text not null,
      revision bigint not null default 1,
      status text not null default 'active',
      primary key(course_id,source_id)
    );
    create table private.course_source_attachments(
      course_id uuid not null,
      source_id text not null,
      content_hash text not null,
      primary key(course_id,source_id,content_hash)
    );

    create function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('fixture.actor',true),'')::uuid
    $$;
    create function private.course_ownership_v1(
      p_course_id uuid,p_actor_id uuid
    ) returns text
    language sql stable security definer set search_path=pg_catalog,public as $$
      select 'owned'
      from public.courses course
      where course.id=p_course_id and course.owner_id=p_actor_id
        and p_actor_id is not null
    $$;
    create function private.require_service_role() returns void
    language plpgsql stable security definer set search_path=pg_catalog as $$
    begin
      if current_setting('request.jwt.claim.role',true)
           is distinct from 'service_role' then
        raise exception 'service role required' using errcode='42501';
      end if;
    end $$;
    create function private.require_course_access_v1(
      p_course_id uuid,p_actor_id uuid,p_require_owner boolean default false
    ) returns text
    language plpgsql stable security definer set search_path=pg_catalog,private as $$
    declare v_ownership text;
    begin
      if p_actor_id is null then
        raise exception 'Autenticação obrigatória.' using errcode='42501';
      end if;
      v_ownership:=private.course_ownership_v1(p_course_id,p_actor_id);
      if v_ownership is null then
        raise exception 'Curso inexistente ou inacessível.' using errcode='PT404';
      end if;
      if p_require_owner and v_ownership<>'owned' then
        raise exception 'Edição do Curso não autorizada.' using errcode='42501';
      end if;
      return v_ownership;
    end $$;
    create function public.get_aralearn_runtime_manifest() returns jsonb
    language sql stable security definer set search_path=pg_catalog as $$
      select '{"schemaRevision":"20261224000100","contractVersion":1,
        "features":["course-sources-v1"]}'::jsonb
    $$;

    insert into auth.users(id) values('${OWNER}'),('${OTHER}');
    insert into public.courses(id,owner_id) values
      ('${COURSE}','${OWNER}'),
      ('${OTHER_COURSE}','${OTHER}'),
      ('${COPY_COURSE}','${OWNER}');
    insert into private.course_sources(course_id,source_id,revision,status) values
      ('${COURSE}','source-a',1,'active'),
      ('${COURSE}','source-b',1,'active'),
      ('${COURSE}','source-retired',1,'retired'),
      ('${OTHER_COURSE}','source-a',1,'active'),
      ('${COPY_COURSE}','source-a',1,'active');
    insert into private.course_source_attachments values
      ('${COURSE}','source-a','${'f'.repeat(64)}');

    select set_config('request.jwt.claim.role','service_role',false);
  `);
  // A restore role can resolve uid() without its schema. Exercise this
  // spelling and verify the migration leaves the session unchanged.
  await database.exec("set search_path = public, auth, extensions");
  await database.exec(await readFile(migrationUrl, "utf8"));
  assert.equal((await database.query("show search_path")).rows[0].search_path, "public, auth, extensions");
  await database.exec("reset search_path");
  await database.exec("reset role");
  return database;
}

async function asService(database, callback) {
  await database.exec(`
    reset role;
    select set_config('request.jwt.claim.role','service_role',false);
    set role service_role;
  `);
  try {
    return await callback();
  } finally {
    await database.exec("reset role");
  }
}

async function rpcValue(database, sql, parameters) {
  const result = await database.query(sql, parameters);
  return result.rows[0].value;
}

function put(database, overrides = {}) {
  const value = {
    actor: OWNER,
    course: COURSE,
    courseRevision: 1,
    sourceId: "source-a",
    sourceRevision: 1,
    content: "Texto sintético da fonte.\n",
    contentHash: null,
    channel: "application",
    ...overrides
  };
  value.contentHash ??= sha256(value.content);
  return asService(database, () => rpcValue(database, `
    select public.put_course_source_private_text_for_actor_v1(
      $1::uuid,$2::uuid,$3::bigint,$4::text,$5::bigint,$6::text,$7::text,$8::text
    ) value
  `, [value.actor, value.course, value.courseRevision, value.sourceId,
    value.sourceRevision, value.content, value.contentHash, value.channel]));
}

function listTexts(database, overrides = {}) {
  const value = {
    actor: OWNER,
    course: COURSE,
    courseRevision: 1,
    sourceId: "source-a",
    sourceRevision: 1,
    channel: "application",
    after: null,
    limit: 50,
    ...overrides
  };
  return asService(database, () => rpcValue(database, `
    select public.list_course_source_private_texts_for_actor_v1(
      $1::uuid,$2::uuid,$3::bigint,$4::text,$5::bigint,$6::text,$7::text,$8::integer
    ) value
  `, [value.actor, value.course, value.courseRevision, value.sourceId,
    value.sourceRevision, value.channel, value.after, value.limit]));
}

function getText(database, overrides = {}) {
  const value = {
    actor: OWNER,
    course: COURSE,
    courseRevision: 1,
    sourceId: "source-a",
    sourceRevision: 1,
    contentHash: sha256("Texto sintético da fonte.\n"),
    channel: "application",
    ...overrides
  };
  return asService(database, () => rpcValue(database, `
    select public.get_course_source_private_text_for_actor_v1(
      $1::uuid,$2::uuid,$3::bigint,$4::text,$5::bigint,$6::text,$7::text
    ) value
  `, [value.actor, value.course, value.courseRevision, value.sourceId,
    value.sourceRevision, value.contentHash, value.channel]));
}

async function rejectsCode(operation, code, pattern) {
  await assert.rejects(operation, (error) => {
    assert.equal(error.code, code);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

async function currentRevision(database, course = COURSE) {
  await database.exec("reset role");
  return (await database.query(
    "select revision::integer value from public.courses where id=$1", [course]
  )).rows[0].value;
}

test("migração instala RLS forçada, ACL mínima e não altera anexos PDF", async () => {
  const database = await fixture();
  try {
    const relation = (await database.query(`
      select relrowsecurity,relforcerowsecurity
      from pg_class where oid='private.course_source_private_texts'::regclass
    `)).rows[0];
    assert.deepEqual(relation, { relrowsecurity: true, relforcerowsecurity: true });
    const policies = (await database.query(`
      select policyname,cmd,roles::text[] roles,qual
      from pg_policies
      where schemaname='private' and tablename='course_source_private_texts'
      order by policyname
    `)).rows;
    assert.equal(policies.length, 1);
    assert.equal(policies[0].policyname, "course_source_private_texts_owner_select_v1");
    assert.equal(policies[0].cmd, "SELECT");
    assert.deepEqual(policies[0].roles, ["authenticated"]);
    assert.match(policies[0].qual, /owner_id/u);
    assert.match(policies[0].qual, /auth\.uid\(\)/u);

    const privileges = (await database.query(`
      select
        has_table_privilege('anon','private.course_source_private_texts','SELECT') anon_read,
        has_table_privilege('authenticated','private.course_source_private_texts','SELECT') auth_read,
        has_table_privilege('service_role','private.course_source_private_texts','SELECT') service_read,
        has_function_privilege('service_role','public.put_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,text)','EXECUTE') service_put,
        has_function_privilege('service_role','public.list_course_source_private_texts_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,integer)','EXECUTE') service_list,
        has_function_privilege('service_role','public.get_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text)','EXECUTE') service_get,
        has_function_privilege('authenticated','public.put_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,text)','EXECUTE') auth_put,
        has_function_privilege('anon','public.list_course_source_private_texts_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text,integer)','EXECUTE') anon_list,
        has_function_privilege('authenticated','public.get_course_source_private_text_for_actor_v1(uuid,uuid,bigint,text,bigint,text,text)','EXECUTE') auth_get,
        has_function_privilege('service_role','private.course_source_private_text_utf8_v1(text)','EXECUTE') service_private,
        has_function_privilege('authenticated','private.course_source_private_texts_on_retire_v1()','EXECUTE') auth_private
    `)).rows[0];
    assert.deepEqual(privileges, {
      anon_read: false, auth_read: false, service_read: false,
      service_put: true, service_list: true, service_get: true,
      auth_put: false, anon_list: false, auth_get: false,
      service_private: false, auth_private: false
    });

    const columns = (await database.query(`
      select column_name from information_schema.columns
      where table_schema='private' and table_name='course_source_private_texts'
      order by ordinal_position
    `)).rows.map((row) => row.column_name);
    assert.deepEqual(columns, ["course_id","source_id","content_hash","byte_size","content","created_at"]);
    const manifest = await rpcValue(database, "select public.get_aralearn_runtime_manifest() value", []);
    assert.equal(manifest.schemaRevision, "20261226000200");
    assert.ok(manifest.features.includes("course-source-private-texts-v1"));

    await rejectsCode(() => put(database, { channel: "mcp" }), "42501", /sessão application/u);
    await rejectsCode(() => put(database, { actor: OTHER }), "PT404");
    await database.exec("select set_config('request.jwt.claim.role','authenticated',false); set role authenticated");
    try {
      await rejectsCode(() => database.query(
        "select public.put_course_source_private_text_for_actor_v1($1,$2,1,'source-a',1,'x',$3,'application')",
        [OWNER, COURSE, sha256("x")]
      ), "42501");
      await rejectsCode(() => database.query(
        "select * from private.course_source_private_texts"
      ), "42501");
    } finally {
      await database.exec("reset role");
    }
  } finally { await database.close(); }
});

test("put preserva UTF-8 original, valida ambos os IDs/revisões e deduplica por hash", async () => {
  const database = await fixture();
  try {
    const original = "\uFEFFOlá, açúcar!\r\nLinha com ação — 📘 e marcas e\u0301.\n  espaços finais  \n\n";
    const hash = sha256(original);
    const created = await put(database, { content: original });
    assert.equal(created.contract, "aralearn.course-source-private-text.v1");
    assert.equal(created.courseRevision, 2);
    assert.equal(created.sourceRevision, 1);
    assert.equal(created.contentHash, hash);
    assert.equal(created.byteSize, bytes(original));
    assert.equal(created.changed, true);
    assert.equal(created.idempotent, false);
    assert.equal(Object.hasOwn(created, "content"), false);

    const stored = (await database.query(`
      select content=$2::text original,
        octet_length(convert_to(content,'UTF8')) utf8_bytes,byte_size,
        encode(sha256(convert_to(content,'UTF8')),'hex') hash
      from private.course_source_private_texts where content_hash=$1
    `, [hash, original])).rows[0];
    // O parser do PGlite descarta um BOM no início de toda coluna text que
    // devolve; a igualdade é conferida dentro do PostgreSQL, sobre os bytes.
    assert.equal(stored.original, true);
    assert.equal(stored.utf8_bytes, bytes(original));
    assert.equal(stored.byte_size, bytes(original));
    assert.equal(stored.hash, hash);

    // Retry após o avanço da revisão do Curso continua idempotente pelo conteúdo.
    const replay = await put(database, { content: original, courseRevision: 1 });
    assert.equal(replay.changed, false);
    assert.equal(replay.idempotent, true);
    assert.equal(replay.courseRevision, 2);
    assert.equal(await currentRevision(database), 2);
    const originalRead = await getText(database, {
      courseRevision: 2, contentHash: hash
    });
    assert.equal(originalRead.content, original);
    assert.equal(originalRead.byteSize, bytes(original));

    const second = await put(database, { content: "Segundo texto da mesma fonte.", courseRevision: 2 });
    assert.equal(second.courseRevision, 3);
    assert.equal(second.changed, true);
    const secondStored = await getText(database, {
      courseRevision: 3, contentHash: second.contentHash
    });
    assert.equal(secondStored.content, "Segundo texto da mesma fonte.");

    await rejectsCode(() => put(database, { content: "Revisão de curso velha." }), "PT409");
    await rejectsCode(() => put(database, {
      content: "Revisão de fonte velha.", courseRevision: 3, sourceRevision: 9
    }), "PT409");
    await rejectsCode(() => put(database, {
      content: "Outro", courseRevision: 3, contentHash: "0".repeat(64)
    }), "22023", /hash SHA-256/u);
    await rejectsCode(() => put(database, {
      content: "Fonte ausente", courseRevision: 3, sourceId: "source-missing"
    }), "PT404");
    await rejectsCode(() => put(database, {
      content: "Fonte retirada", courseRevision: 3, sourceId: "source-retired"
    }), "23514", /ativa/u);
    await rejectsCode(() => put(database, {
      content: "Fonte malformada", courseRevision: 3, sourceId: " source-a "
    }), "22023");
    await rejectsCode(() => put(database, {
      content: "", courseRevision: 3
    }), "22023", /1 byte/u);
    const tooLarge = "x".repeat(MAX_TEXT_BYTES + 1);
    await rejectsCode(() => put(database, {
      content: tooLarge, courseRevision: 3
    }), "22023", /256 KiB/u);
    await rejectsCode(() => put(database, {
      actor: OTHER, content: "Intruso", courseRevision: 2
    }), "PT404");
    assert.equal(await currentRevision(database), 3);
  } finally { await database.close(); }
});

test("leitura pagina metadados, devolve conteúdo por hash e respeita limite de resposta", async () => {
  const database = await fixture();
  try {
    const texts = ["Alfa\n", "Beta\r\n", "Gama 📘\n", "Delta \u0000".replace("\u0000", "")];
    let revision = 1;
    const saved = [];
    for (const content of texts) {
      const result = await put(database, { content, courseRevision: revision });
      revision = result.courseRevision;
      saved.push(result);
    }
    const ordered = saved.map((item) => item.contentHash).sort();

    const first = await listTexts(database, { courseRevision: revision, limit: 2 });
    assert.equal(first.contract, "aralearn.course-source-private-texts.v1");
    assert.equal(first.courseRevision, revision);
    assert.deepEqual(first.items.map((item) => item.contentHash), ordered.slice(0, 2));
    assert.equal(first.nextCursor, ordered[1]);
    for (const item of first.items) {
      assert.deepEqual(Object.keys(item).sort(), ["byteSize", "contentHash", "createdAt"]);
      assert.equal(Object.hasOwn(item, "content"), false);
    }
    assert.deepEqual(first.quota, {
      courseUsedBytes: texts.reduce((total, value) => total + bytes(value), 0),
      courseMaxBytes: MAX_COURSE_BYTES,
      courseTextCount: 4,
      courseMaxTexts: 1024,
      sourceUsedBytes: texts.reduce((total, value) => total + bytes(value), 0),
      sourceMaxBytes: MAX_SOURCE_BYTES,
      sourceTextCount: 4,
      sourceMaxTexts: 128,
      maxTextBytes: MAX_TEXT_BYTES
    });

    const second = await listTexts(database, {
      courseRevision: revision, limit: 2, after: first.nextCursor
    });
    assert.deepEqual(second.items.map((item) => item.contentHash), ordered.slice(2));
    assert.equal(second.nextCursor, null);

    await rejectsCode(() => listTexts(database, { courseRevision: revision, limit: 0 }), "22023");
    await rejectsCode(() => listTexts(database, { courseRevision: revision, limit: 101 }), "22023");
    await rejectsCode(() => listTexts(database, { courseRevision: revision, after: "x" }), "22023");
    await rejectsCode(() => listTexts(database, { courseRevision: revision - 1 }), "PT409");
    await rejectsCode(() => listTexts(database, { courseRevision: revision, channel: "mcp" }), "42501");

    for (const content of texts) {
      const hash = sha256(content);
      const read = await getText(database, { courseRevision: revision, contentHash: hash });
      assert.equal(read.contract, "aralearn.course-source-private-text-content.v1");
      assert.equal(read.content, content);
      assert.equal(read.byteSize, bytes(content));
    }
    await rejectsCode(() => getText(database, {
      courseRevision: revision, contentHash: "a".repeat(64)
    }), "PT404");
    await rejectsCode(() => getText(database, {
      courseRevision: revision, contentHash: "bad"
    }), "22023");
    await rejectsCode(() => getText(database, {
      courseRevision: revision, contentHash: ordered[0], sourceId: "source-b"
    }), "PT404");

    const worst = "\u0001".repeat(MAX_TEXT_BYTES);
    const worstSaved = await put(database, {
      sourceId: "source-b", content: worst, courseRevision: revision
    });
    const worstRead = await getText(database, {
      sourceId: "source-b", contentHash: worstSaved.contentHash,
      courseRevision: worstSaved.courseRevision
    });
    assert.equal(worstRead.content, worst);
    assert.equal(worstRead.byteSize, MAX_TEXT_BYTES);
    assert.ok(Buffer.byteLength(JSON.stringify(worstRead), "utf8") < 2097152);
  } finally { await database.close(); }
});

test("quota explícita por fonte é aplicada sob a revisão do Curso", async () => {
  const database = await fixture();
  try {
    await database.exec(`
      insert into private.course_source_private_texts(
        course_id,source_id,content_hash,byte_size,content
      )
      select
        '${COURSE}','source-a',
        encode(sha256(convert_to(repeat(chr(64+g),${MAX_TEXT_BYTES}),'UTF8')),'hex'),
        ${MAX_TEXT_BYTES},
        repeat(chr(64+g),${MAX_TEXT_BYTES})
      from generate_series(1,32) g
    `);
    await rejectsCode(() => put(database, {
      courseRevision: 1, content: "excede a fonte"
    }), "23514", /8 MiB.*Fonte/u);
    assert.equal(await currentRevision(database), 1);
    assert.equal((await database.query(`
      select count(*)::integer value
      from private.course_source_private_texts where course_id='${COURSE}'
    `)).rows[0].value, 32);

    const allowedOnOtherSource = await put(database, {
      sourceId: "source-b", courseRevision: 1, content: "outra fonte ainda cabe"
    });
    assert.equal(allowedOnOtherSource.courseRevision, 2);
    const listing = await listTexts(database, {
      sourceId: "source-b", courseRevision: 2
    });
    assert.equal(listing.quota.courseUsedBytes, MAX_SOURCE_BYTES + allowedOnOtherSource.byteSize);
    assert.equal(listing.quota.sourceUsedBytes, allowedOnOtherSource.byteSize);
  } finally { await database.close(); }
});

test("retirada da Fonte, exclusão, cópia de Curso e RLS preservam o isolamento", async () => {
  const database = await fixture();
  try {
    const a1 = await put(database, { content: "primeiro texto A\n" });
    const a2 = await put(database, {
      content: "segundo texto A\n", courseRevision: a1.courseRevision
    });
    const b1 = await put(database, {
      sourceId: "source-b", content: "texto B\n", courseRevision: a2.courseRevision
    });
    const other = await put(database, {
      actor: OTHER, course: OTHER_COURSE, content: "texto de outra pessoa\n"
    });

    // Cópia recebe a Fonte, mas não recebe os originais privados.
    assert.equal((await database.query(`
      select count(*)::integer value
      from private.course_source_private_texts where course_id='${COPY_COURSE}'
    `)).rows[0].value, 0);

    // RLS: mesmo com SELECT concedido ao papel authenticated, só o titular vê suas linhas.
    await database.exec(`
      grant usage on schema private to authenticated;
      grant select on private.course_source_private_texts to authenticated;
      grant select on public.courses to authenticated;
      select set_config('fixture.actor','${OWNER}',false);
      set role authenticated;
    `);
    try {
      const ownRows = (await database.query(`
        select content_hash,source_id from private.course_source_private_texts
        order by content_hash
      `)).rows;
      assert.equal(ownRows.length, 3);
      assert.ok(ownRows.some((row) => row.source_id === "source-a"));
      assert.ok(ownRows.some((row) => row.source_id === "source-b"));
      assert.ok(ownRows.every((row) => row.content_hash !== other.contentHash));
      await database.exec(`select set_config('fixture.actor','${OTHER}',false)`);
      const otherRows = (await database.query(`
        select content_hash from private.course_source_private_texts
      `)).rows;
      assert.deepEqual(otherRows.map((row) => row.content_hash), [other.contentHash]);
    } finally {
      await database.exec("reset role; revoke select on private.course_source_private_texts from authenticated;");
    }

    // retire_source, inclusive pelo MCP, muda status/revisão; o gatilho limpa os textos da Fonte.
    await database.exec(`
      update private.course_sources
      set status='retired',revision=revision+1
      where course_id='${COURSE}' and source_id='source-a'
    `);
    const afterRetire = (await database.query(`
      select source_id,content_hash from private.course_source_private_texts
      where course_id='${COURSE}' order by source_id,content_hash
    `)).rows;
    assert.deepEqual(afterRetire, [{ source_id: "source-b", content_hash: b1.contentHash }]);
    assert.equal((await database.query(`
      select count(*)::integer value from private.course_source_attachments
      where course_id='${COURSE}' and source_id='source-a'
    `)).rows[0].value, 1);
    assert.deepEqual((await database.query(`
      select content_hash from private.course_source_private_texts
      where course_id='${OTHER_COURSE}'
    `)).rows, [{ content_hash: other.contentHash }]);

    // Reabertura não ressuscita originais retirados; exclusão direta da Fonte também limpa.
    await database.exec(`
      update private.course_sources
      set status='active',revision=revision+1
      where course_id='${COURSE}' and source_id='source-a'
    `);
    const reopened = await put(database, {
      sourceId: "source-a", courseRevision: b1.courseRevision, sourceRevision: 3,
      content: "terceiro A\n"
    });
    assert.equal((await database.query(`
      select count(*)::integer value from private.course_source_private_texts
      where course_id='${COURSE}' and source_id='source-a'
    `)).rows[0].value, 1);
    assert.notEqual(reopened.contentHash, a1.contentHash);
    assert.notEqual(reopened.contentHash, a2.contentHash);
    await database.exec(`
      delete from private.course_sources
      where course_id='${COURSE}' and source_id='source-a'
    `);
    assert.equal((await database.query(`
      select count(*)::integer value from private.course_source_private_texts
      where course_id='${COURSE}' and source_id='source-a'
    `)).rows[0].value, 0);

    // Exclusão do Curso cascateia Fonte e textos privados.
    await database.query("delete from public.courses where id=$1", [COURSE]);
    assert.equal((await database.query(`
      select count(*)::integer value from private.course_source_private_texts
      where course_id='${COURSE}'
    `)).rows[0].value, 0);
    assert.equal((await database.query(`
      select count(*)::integer value from private.course_source_private_texts
      where course_id='${OTHER_COURSE}'
    `)).rows[0].value, 1);
  } finally { await database.close(); }
});
