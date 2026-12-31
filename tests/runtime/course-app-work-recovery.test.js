import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { PGlite } from "@electric-sql/pglite";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { courseConversation } from "../../supabase/functions/_shared/aralearn-authoring/courseConversation.js";
import { encodeHumanReadContinuation } from "../../supabase/functions/_shared/aralearn-authoring/courseHumanReadContext.js";
import { createContentReviewReference } from "../../supabase/functions/_shared/aralearn-authoring/courseContentReviewReference.js";
import { AuthoringApiError } from "../../supabase/functions/_shared/aralearn-authoring/errors.js";
import { sha256Hex } from "../../supabase/functions/_shared/aralearn-authoring/security.js";
import { canonicalAuthoringValue } from "../../supabase/functions/_shared/aralearn/runtime/domain/courseAuthoringBasis.js";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const COURSE = "20000000-0000-4000-8000-000000000001";
const OTHER_COURSE = "20000000-0000-4000-8000-000000000002";
const OWNER_COURSE_2 = "20000000-0000-4000-8000-000000000003";
const RUN_A = "40000000-0000-4000-8000-000000000001";
const RUN_B = "40000000-0000-4000-8000-000000000002";
const OP_A = "50000000-0000-4000-8000-000000000001";
const OP_B = "50000000-0000-4000-8000-000000000002";
const OP_C = "50000000-0000-4000-8000-000000000003";
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const WORK_MIGRATION = "20261226000300_course_app_work.sql";
const RECOVERY_MIGRATION = "20261226000500_course_app_work_recovery.sql";
const WORK_RPC = "public.course_app_work_for_actor_v1(uuid,uuid,uuid,text,uuid,text,bigint)";

const migration = name => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");

async function compositionWrapperSql() {
  const source = (await migration("20260905101903_contextual_course_sources.sql")).replaceAll("\r\n", "\n");
  const start = source.indexOf("CREATE OR REPLACE FUNCTION public.commit_course_composition_for_actor_v1(");
  assert.notEqual(start, -1);
  const bodyStart = source.indexOf("$function$", start);
  const end = source.indexOf("$function$", bodyStart + 10) + "$function$".length;
  assert.ok(bodyStart > start && end > bodyStart);
  const before = "v_application.value#>'{application,sourceLinks}',\n      v_state->>'hash'";
  const after = "v_application.value#>'{application,sourceLinks}',\n      case when coalesce((v_application.value#>>'{application,replaceExisting}')::boolean,false) then null else v_state->>'hash' end";
  const definition = source.slice(start, end);
  assert.ok(definition.includes(before));
  return definition.replace(before, after);
}

async function sqlFixture() {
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
    create function private.require_course_access_v1(
      p_course_id uuid, p_actor_id uuid, p_require_owner boolean default false
    ) returns text language plpgsql stable security definer set search_path = pg_catalog, public as $$
    begin
      if p_require_owner and not exists(
        select 1 from public.courses where id = p_course_id and owner_id = p_actor_id
      ) then
        raise exception 'Curso inexistente ou inacessível.' using errcode = 'PT404';
      end if;
      return 'owned';
    end $$;
    create table private.course_change_receipts(
      actor_id uuid not null,
      request_id text not null,
      operation text not null,
      course_id uuid not null references public.courses(id) on delete cascade,
      request_hash text not null,
      result jsonb not null,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null default now() + interval '14 days',
      primary key(actor_id, request_id),
      constraint course_change_receipts_operation_fixture check(operation in (
        'save_course_curricular_map_v1', 'materialize_course_authoring_part_v2', 'record_ai_inspection',
        'commit_course_composition'
      ))
    );
    create table private.course_source_attributions(
      course_id uuid not null, id uuid primary key, target_kind text not null, target_id text not null
    );
    create table private.course_entities(
      course_id uuid not null, entity_type text not null, entity_id text not null,
      version bigint not null default 1, parent_type text, parent_id text, position integer,
      content jsonb not null, primary key(course_id,entity_type,entity_id)
    );
    create function public.get_aralearn_runtime_manifest() returns jsonb
    language sql stable security definer set search_path = pg_catalog as $$
      select '{"schemaRevision":"20261224000100","contractVersion":1,"features":[]}'::jsonb
    $$;
    create function private.course_source_json_hash_v1(p_value jsonb) returns text
    language sql immutable set search_path = pg_catalog as $$
      select md5(p_value::text) || md5(p_value::text)
    $$;
    create function private.require_service_role() returns void language sql as $$select$$;
    create function private.valid_course_source_links_shape_v2(p_links jsonb) returns boolean
    language sql immutable as $$select jsonb_typeof(p_links) = 'array'$$;
    create function private.course_source_target_state_v1(p_course uuid,p_kind text,p_id text)
    returns jsonb language sql immutable as $$
      select jsonb_build_object('version',1,'hash',repeat('c',64))
    $$;
    create function private.apply_course_source_attribution_v2(
      p_course uuid,p_kind text,p_id text,p_version bigint,p_links jsonb,p_hash text
    ) returns jsonb language sql immutable as $$select '{"changed":true}'::jsonb$$;
    create function private.assert_course_source_target_citation_budget_v1(uuid,text,text)
    returns void language sql as $$select$$;
    create function private.course_source_links_v1(uuid,uuid) returns jsonb
    language sql immutable as $$select '[]'::jsonb$$;
    create function private.commit_course_composition_core_v1(
      p_actor_id uuid,p_course_id uuid,p_expected_revision bigint,
      p_upserts jsonb,p_deletes jsonb,p_request_id text,p_course_metadata jsonb
    ) returns jsonb language plpgsql as $$
    declare course public.courses%rowtype; result jsonb;
    begin
      select * into course from public.courses where id=p_course_id;
      if course.revision is distinct from p_expected_revision then
        raise exception 'revisão divergente' using errcode='40001';
      end if;
      result := jsonb_build_object('courseId',p_course_id,'revision',course.revision,
        'operation','commit_course_composition','createdCount',0,'updatedCount',0,'upsertedCount',0,
        'deletedCount',0,'idempotent',false,'updatedAt',course.updated_at);
      insert into private.course_change_receipts(
        actor_id,request_id,operation,course_id,request_hash,result
      ) values(p_actor_id,p_request_id,'commit_course_composition',p_course_id,repeat('d',64),result);
      return result;
    end $$;
    create function public.record_course_learner_pass_for_actor_v1(
      p_actor_id uuid, p_course_id uuid, p_expected_revision bigint,
      p_target_kind text, p_target_id text, p_basis_hash text, p_path_hash text,
      p_reading jsonb, p_report jsonb, p_request_id text
    ) returns jsonb language plpgsql security definer
    set search_path = pg_catalog, public, private as $$
    declare
      normalized_premissa text;
    begin
      if p_reading is not null then
        update public.courses set revision=revision+1,updated_at=clock_timestamp() where id=p_course_id;
        return jsonb_build_object('idempotent',false);
      end if;
      return jsonb_build_object('idempotent',false);
    end $$;
    insert into auth.users(id) values ('${OWNER}'), ('${OTHER}');
    insert into public.courses(id,owner_id,revision) values
      ('${COURSE}','${OWNER}',1), ('${OTHER_COURSE}','${OTHER}',1), ('${OWNER_COURSE_2}','${OWNER}',1);
  `);
  await database.exec(await migration(WORK_MIGRATION));
  await database.exec(await compositionWrapperSql());
  await database.exec(await migration(RECOVERY_MIGRATION));
  return database;
}

async function work(database, {
  actor = OWNER, course = COURSE, run = RUN_A, action,
  operation = null, hash = null, revision = null
}) {
  const result = await database.query(`
    select public.course_app_work_for_actor_v1(
      $1::uuid,$2::uuid,$3::uuid,$4::text,$5::uuid,$6::text,$7::bigint
    ) value
  `, [actor, course, run, action, operation, hash, revision]);
  return result.rows[0].value;
}

function receipt(op, { course = COURSE, operation = "save_course_curricular_map_v1",
  revision = 2, changed = true, expires = null, result = null, advanced = null } = {}) {
  return {
    actor: OWNER, op, course, operation,
    hash: HASH_B,
    advanced,
    result: result ?? {
      contract: "aralearn.course-curricular-map-change.v1", courseId: course,
      courseRevision: revision, planVersion: 2, approval: "draft", changed, idempotent: false
    },
    expires: expires ?? new Date(Date.now() + 86_400_000).toISOString()
  };
}

async function putReceipt(database, value) {
  await database.query(`
    insert into private.course_change_receipts(
      actor_id,request_id,operation,course_id,request_hash,result,expires_at,
      composition_revision_advanced
    ) values($1,$2,$3,$4,$5,$6::jsonb,$7::timestamptz,$8)
    on conflict(actor_id,request_id) do update
      set operation=excluded.operation,course_id=excluded.course_id,
          request_hash=excluded.request_hash,result=excluded.result,expires_at=excluded.expires_at,
          composition_revision_advanced=excluded.composition_revision_advanced
  `, [value.actor, value.op, value.operation, value.course, value.hash,
    JSON.stringify(value.result), value.expires, value.advanced]);
}

async function courseRevision(database) {
  return (await database.query(
    "select revision::integer value from public.courses where id=$1", [COURSE]
  )).rows[0].value;
}

test("PGlite: tentativa sem efeito permanece incerta, protege a operação ativa e só sai por abandono confirmado", async () => {
  const database = await sqlFixture();
  try {
    assert.deepEqual(await work(database, { action: "acquire" }), { status: "held" });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_A,
      hash: HASH_A, revision: 1
    }), { status: "started" });
    assert.deepEqual(await work(database, { action: "release" }), { status: "released" });
    assert.deepEqual(await work(database, { action: "acquire", run: RUN_B }), { status: "held" });

    // A retomada não reaplica a escrita nem presume sucesso pela revisão.
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_A,
      hash: HASH_A, revision: 1
    }), { status: "uncertain" });
    assert.equal(await courseRevision(database), 1);
    assert.equal((await database.query(
      "select count(*)::integer value from private.course_change_receipts"
    )).rows[0].value, 0);

    // Outra operação não sobrescreve uma tentativa ainda não resolvida.
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_B,
      hash: HASH_B, revision: 1
    }), { status: "uncertain" });
    assert.equal((await database.query(`
      select operation_id::text value from private.course_app_work where course_id=$1
    `, [COURSE])).rows[0].value, OP_A);

    assert.deepEqual(await work(database, {
      action: "abandon", run: RUN_B, operation: OP_A
    }), { status: "conflict" });
    assert.deepEqual(await work(database, {
      action: "abandon:confirmed", run: RUN_B, operation: OP_A
    }), { status: "abandoned", operationId: OP_A, baseRevision: 1 });

    // A identidade abandonada não é reaberta; uma nova tentativa começa limpa.
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_A,
      hash: HASH_A, revision: 1
    }), { status: "abandoned", operationId: OP_A, baseRevision: 1 });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_B,
      hash: HASH_B, revision: 1
    }), { status: "started" });
    assert.equal((await database.query(`
      select status from private.course_app_operations where actor_id=$1 and operation_id=$2
    `, [OWNER, OP_A])).rows[0].status, "abandoned");
    assert.equal((await database.query(`
      select status from private.course_app_operations where actor_id=$1 and operation_id=$2
    `, [OWNER, OP_B])).rows[0].status, "started");
  } finally { await database.close(); }
});

test("PGlite: efeito antes da confirmação reconcilia pelo recibo exato e confirmação persistida sobrevive à resposta perdida", async () => {
  const first = await sqlFixture();
  const second = await sqlFixture();
  try {
    await work(first, { action: "acquire" });
    await work(first, {
      action: "begin:save_course_curricular_map_v1", operation: OP_A, hash: HASH_A, revision: 1
    });
    await first.query("update public.courses set revision=2 where id=$1", [COURSE]);
    await putReceipt(first, receipt(OP_A));
    await work(first, { action: "release" });
    await work(first, { action: "acquire", run: RUN_B });
    assert.deepEqual(await work(first, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_A, hash: HASH_A, revision: 1
    }), { status: "confirmed", revision: 2 });
    assert.equal((await first.query(`
      select status, confirmed_revision::integer confirmed_revision
      from private.course_app_operations where actor_id=$1 and operation_id=$2
    `, [OWNER, OP_A])).rows[0].confirmed_revision, 2);
    assert.deepEqual(await work(first, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_A, hash: HASH_A, revision: 1
    }), { status: "confirmed", revision: 2 });
    assert.equal((await first.query(
      "select count(*)::integer value from private.course_change_receipts"
    )).rows[0].value, 1);

    await work(second, { action: "acquire" });
    await work(second, {
      action: "begin:save_course_curricular_map_v1", operation: OP_B, hash: HASH_A, revision: 1
    });
    await second.query("update public.courses set revision=2 where id=$1", [COURSE]);
    await putReceipt(second, receipt(OP_B));
    assert.deepEqual(await work(second, {
      action: "confirm", operation: OP_B, hash: HASH_A, revision: 2
    }), { status: "confirmed", revision: 2 });
    await work(second, { action: "release" });
    await work(second, { action: "acquire", run: RUN_B });
    assert.deepEqual(await work(second, {
      action: "begin:save_course_curricular_map_v1", run: RUN_B, operation: OP_B, hash: HASH_A, revision: 1
    }), { status: "confirmed", revision: 2 });
    assert.equal((await second.query(
      "select count(*)::integer value from private.course_change_receipts"
    )).rows[0].value, 1);
  } finally { await first.close(); await second.close(); }
});

test("PGlite: revisão avançada sem recibo exato não confirma e recibo incompatível ou expirado permanece incerto", async () => {
  const database = await sqlFixture();
  try {
    await work(database, { action: "acquire" });
    await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_C, hash: HASH_A, revision: 1
    });
    await database.query("update public.courses set revision=2 where id=$1", [COURSE]);
    assert.deepEqual(await work(database, {
      action: "confirm", operation: OP_C, hash: HASH_A, revision: 2
    }), { status: "uncertain" });
    assert.equal((await database.query(`
      select status from private.course_app_operations where actor_id=$1 and operation_id=$2
    `, [OWNER, OP_C])).rows[0].status, "started");

    const variants = [
      receipt(OP_C, { operation: "materialize_course_authoring_part_v2" }),
      receipt(OP_C, { result: {
        contract: "aralearn.course-curricular-map-change.v1", courseId: COURSE,
        courseRevision: 2, planVersion: 2, approval: "draft", changed: false, idempotent: false
      } }),
      receipt(OP_C, { result: {
        contract: "aralearn.course-curricular-map-change.v1", courseId: OTHER_COURSE,
        courseRevision: 2, planVersion: 2, approval: "draft", changed: true, idempotent: false
      } }),
      receipt(OP_C, { expires: new Date(Date.now() - 60_000).toISOString() })
    ];
    for (const variant of variants) {
      await putReceipt(database, variant);
      assert.deepEqual(await work(database, {
        action: "begin:save_course_curricular_map_v1", operation: OP_C, hash: HASH_A, revision: 1
      }), { status: "uncertain" });
    }
    await putReceipt(database, receipt(OP_C));
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_C, hash: HASH_A, revision: 1
    }), { status: "confirmed", revision: 2 });
    assert.deepEqual(await work(database, {
      action: "abandon:confirmed", operation: OP_C
    }), { status: "confirmed", revision: 2, abandoned: false });
  } finally { await database.close(); }
});

test("PGlite: atomicidade, escopo do titular, ACL e cancelamento de validação", async () => {
  const database = await sqlFixture();
  try {
    const privileges = (await database.query(`
      select
        has_function_privilege('service_role',$1,'EXECUTE') service_execute,
        has_function_privilege('authenticated',$1,'EXECUTE') auth_execute,
        has_table_privilege('authenticated','private.course_app_operations','SELECT') auth_read,
        (select relrowsecurity from pg_class where oid='private.course_app_operations'::regclass) rls
    `, [WORK_RPC])).rows[0];
    assert.deepEqual(privileges, {
      service_execute: true, auth_execute: false, auth_read: false, rls: true
    });
    await assert.rejects(work(database, { action: "acquire", actor: OTHER }), { code: "PT404" });
    await assert.rejects(work(database, { action: "acquire", course: OTHER_COURSE }), { code: "PT404" });

    assert.deepEqual(await work(database, { action: "acquire" }), { status: "held" });
    assert.deepEqual(await work(database, { action: "acquire", run: RUN_B }), { status: "busy" });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_A, hash: HASH_A, revision: 99
    }), { status: "stale" });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_A, hash: HASH_A, revision: 1
    }), { status: "started" });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_A, hash: HASH_B, revision: 1
    }), { status: "conflict" });

    assert.deepEqual(await work(database, {
      action: "cancel:validation", operation: OP_A, hash: HASH_A
    }), { status: "cancelled", operationId: OP_A });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_A, hash: HASH_A, revision: 1
    }), { status: "cancelled" });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", operation: OP_B, hash: HASH_A, revision: 1
    }), { status: "started" });

    await work(database, { action: "release" });
    await work(database, { action: "acquire", course: OWNER_COURSE_2 });
    assert.deepEqual(await work(database, {
      action: "begin:save_course_curricular_map_v1", course: OWNER_COURSE_2,
      operation: OP_B, hash: HASH_A, revision: 1
    }), { status: "conflict" });
  } finally { await database.close(); }
});

test("PGlite: chave natural preserva a descoberta do recibo e permite retomada idempotente com nova operação", async () => {
  const database = await sqlFixture();
  try {
    const naturalKey = "natural-inspection-0001";
    await work(database, { action: "acquire" });
    await work(database, {
      action: "begin:record_ai_inspection", operation: OP_A, hash: HASH_A, revision: 1
    });
    assert.deepEqual(await work(database, {
      action: `bind-receipt:${naturalKey}`, operation: OP_A, hash: HASH_A
    }), { status: "bound" });
    await database.query("update public.courses set revision=2 where id=$1", [COURSE]);
    await putReceipt(database, receipt(naturalKey, {
      operation: "record_ai_inspection",
      result: {
        contract: "aralearn.course-ai-inspection-change.v1", courseId: COURSE,
        courseRevision: 2, changed: true, idempotent: false
      }
    }));
    assert.deepEqual(await work(database, {
      action: "confirm", operation: OP_A, hash: HASH_A, revision: 2
    }), { status: "confirmed", revision: 2 });

    await work(database, { action: "release" });
    await work(database, { action: "acquire", run: RUN_B });
    assert.deepEqual(await work(database, {
      action: "begin:record_ai_inspection", run: RUN_B, operation: OP_B, hash: HASH_B, revision: 2
    }), { status: "started" });
    assert.deepEqual(await work(database, {
      action: `bind-observed:${naturalKey}`, run: RUN_B, operation: OP_B, hash: HASH_B
    }), { status: "observed", revision: 2 });
    assert.deepEqual(await work(database, {
      action: "confirm", run: RUN_B, operation: OP_B, hash: HASH_B, revision: 2
    }), { status: "confirmed", revision: 2 });
    assert.equal((await database.query(
      "select count(*)::integer value from private.course_change_receipts"
    )).rows[0].value, 1);
    assert.equal((await database.query(`
      select reuses_receipt from private.course_app_operations
      where actor_id=$1 and operation_id=$2
    `, [OWNER, OP_B])).rows[0].reuses_receipt, true);

    await work(database, { action: "release" });
    await work(database, { action: "acquire", run: RUN_B });
    assert.deepEqual(await work(database, {
      action: "begin:record_ai_inspection", run: RUN_B, operation: OP_B, hash: HASH_B, revision: 2
    }), { status: "confirmed", revision: 2 });
  } finally { await database.close(); }
});

test("PGlite: leitura de percurso grava recibo próprio e a migração aceita o formato de função do banco local", async () => {
  const database = await sqlFixture();
  try {
    await work(database, { action: "acquire" });
    await work(database, {
      action: "begin:record_course_learner_pass", operation: OP_C, hash: HASH_A, revision: 1
    });
    await database.query(`
      select public.record_course_learner_pass_for_actor_v1(
        $1::uuid,$2::uuid,1::bigint,'study_unit'::text,'unit-1'::text,
        $3::text,'path-hash'::text,$4::jsonb,null::jsonb,$5::text
      )
    `, [OWNER, COURSE, "c".repeat(64), JSON.stringify({
      trecho: "Trecho sintético", interpretacao: "Interpretação sintética",
      premissa: "Premissa sintética", origem: "tela"
    }), OP_C]);
    const saved = (await database.query(`
      select operation, request_id, result from private.course_change_receipts
      where actor_id=$1 and request_id=$2
    `, [OWNER, OP_C])).rows[0];
    assert.equal(saved.operation, "record_course_learner_pass");
    assert.equal(saved.request_id, OP_C);
    assert.equal(saved.result.courseRevision, 2);
    assert.deepEqual(await work(database, {
      action: "confirm", operation: OP_C, hash: HASH_A, revision: 2
    }), { status: "confirmed", revision: 2 });
  } finally { await database.close(); }
});

test("PGlite: composição só de proveniência confirma pelo indicador privado sem mudar o JSON do cliente", async () => {
  const database = await sqlFixture();
  try {
    const upserts = [{ entityType: "study_unit", entityId: "unit-1", parentType: "microsequence",
      parentId: "micro-1", position: 0, content: { title: "Unidade sintética" } }];
    const applications = [{ studyUnitId: "unit-1", sourceLinks: [] }];
    const commit = async () => (await database.query(`
      select public.commit_course_composition_for_actor_v1(
        $1::uuid,$2::uuid,1::bigint,$3::jsonb,'[]'::jsonb,$4::jsonb,$5::text,null::jsonb
      ) value
    `, [OWNER, COURSE, JSON.stringify(upserts), JSON.stringify(applications), OP_A])).rows[0].value;

    await work(database, { action: "acquire" });
    await work(database, {
      action: "begin:commit_course_composition", operation: OP_A, hash: HASH_A, revision: 1
    });
    const written = await commit();
    assert.equal(written.revision, 2);
    assert.equal(written.createdCount + written.updatedCount + written.deletedCount, 0);
    assert.equal(Object.hasOwn(written, "composition_revision_advanced"), false);
    const replayed = await commit();
    assert.equal(replayed.idempotent, true);
    assert.equal(replayed.revision, 2);
    assert.equal(Object.hasOwn(replayed, "composition_revision_advanced"), false);
    const stored = (await database.query(`
      select result, composition_revision_advanced
      from private.course_change_receipts where actor_id=$1 and request_id=$2
    `, [OWNER, OP_A])).rows[0];
    assert.equal(stored.composition_revision_advanced, true);
    assert.equal(Object.hasOwn(stored.result, "composition_revision_advanced"), false);
    assert.deepEqual(await work(database, {
      action: "confirm", operation: OP_A, hash: HASH_A, revision: 2
    }), { status: "confirmed", revision: 2 });

    // Sem o indicador, recibos antigos preservam a prova anterior. Os novos
    // indicadores precisam concordar com contagens e revisão.
    const oldResult = (revision, updatedCount = 0) => ({
      courseId: OWNER_COURSE_2, revision, operation: "commit_course_composition",
      createdCount: 0, updatedCount, upsertedCount: updatedCount, deletedCount: 0,
      idempotent: false, updatedAt: new Date().toISOString()
    });
    await work(database, { action: "acquire", course: OWNER_COURSE_2 });
    await work(database, {
      action: "begin:commit_course_composition", course: OWNER_COURSE_2,
      operation: OP_B, hash: HASH_B, revision: 1
    });
    await database.query("update public.courses set revision=2 where id=$1", [OWNER_COURSE_2]);
    for (const variant of [
      receipt(OP_B, { course: OWNER_COURSE_2, operation: "commit_course_composition",
        result: oldResult(1), advanced: true }),
      receipt(OP_B, { course: OWNER_COURSE_2, operation: "commit_course_composition",
        result: oldResult(2), advanced: false }),
      receipt(OP_B, { course: OWNER_COURSE_2, operation: "commit_course_composition",
        result: oldResult(2), advanced: null })
    ]) {
      await putReceipt(database, variant);
      assert.deepEqual(await work(database, {
        action: "begin:commit_course_composition", course: OWNER_COURSE_2,
        operation: OP_B, hash: HASH_B, revision: 1
      }), { status: "uncertain" });
    }
    await putReceipt(database, receipt(OP_B, { course: OWNER_COURSE_2,
      operation: "commit_course_composition", result: oldResult(2, 1), advanced: null }));
    assert.deepEqual(await work(database, {
      action: "begin:commit_course_composition", course: OWNER_COURSE_2,
      operation: OP_B, hash: HASH_B, revision: 1
    }), { status: "confirmed", revision: 2 });
  } finally { await database.close(); }
});

function applyWorkFixture(state, payload) {
  const { p_run_id: run, p_action: action, p_operation_id: op,
    p_operation_hash: hash, p_revision: revision } = payload;
  if (action === "acquire") {
    if (!state.leaseActive || state.leaseRun === run) {
      state.leaseRun = run;
      state.leaseActive = true;
      return { status: "held" };
    }
    return { status: "busy" };
  }
  if (action === "release") {
    if (state.leaseRun === run) state.leaseActive = false;
    return { status: "released" };
  }
  if (!state.leaseActive || state.leaseRun !== run || !op) return { status: "busy" };
  const current = state.currentId === null ? null : state.operations.get(state.currentId);
  const provenRevision = operation => {
    const receipt = state.receipts.get(operation.receiptId ?? operation.id);
    if (!receipt) return null;
    return operation.reuses
      ? receipt.result.courseRevision === operation.base ? receipt.result.courseRevision : null
      : receipt.result.courseRevision;
  };
  if (action === "abandon:confirmed") {
    if (!current || current.id !== op) return { status: "conflict" };
    if (current.status === "confirmed") {
      return { status: "confirmed", revision: current.revision, abandoned: false };
    }
    if (current.status === "abandoned") {
      return { status: "abandoned", operationId: op, baseRevision: current.base };
    }
    const proven = provenRevision(current);
    if (proven !== null) {
      current.status = "confirmed";
      current.revision = proven;
      return { status: "confirmed", revision: current.revision, abandoned: false };
    }
    current.status = "abandoned";
    state.currentId = null;
    return { status: "abandoned", operationId: op, baseRevision: current.base };
  }
  if (action === "begin" || action.startsWith("begin:")) {
    const expected = action === "begin" ? null : action.slice(6);
    const existing = state.operations.get(op);
    if (existing) {
      if (existing.courseId !== payload.p_course_id || existing.hash !== hash ||
          existing.base !== revision || existing.expected !== expected) return { status: "conflict" };
      if (existing.status === "abandoned") {
        return { status: "abandoned", operationId: op, baseRevision: existing.base };
      }
      if (existing.status === "cancelled") return { status: "cancelled" };
      if (current && current.id !== op) return { status: "conflict" };
      if (existing.status === "confirmed") return { status: "confirmed", revision: existing.revision };
      const proven = provenRevision(existing);
      if (proven !== null) {
        existing.status = "confirmed";
        existing.revision = proven;
        state.currentId = op;
        return { status: "confirmed", revision: existing.revision };
      }
      return { status: "uncertain" };
    }
    if (current && !["confirmed", "abandoned", "cancelled"].includes(current.status)) {
      return { status: "uncertain" };
    }
    if (state.revision !== revision) return { status: "stale" };
    state.operations.set(op, { id: op, courseId: payload.p_course_id, hash, base: revision,
      expected, status: "started", revision: null, receiptId: null, reuses: false });
    state.currentId = op;
    return { status: "started" };
  }
  if (action.startsWith("bind-receipt:") || action.startsWith("bind-observed:")) {
    const observed = action.startsWith("bind-observed:");
    const receiptId = action.slice((observed ? "bind-observed:" : "bind-receipt:").length);
    if (!current || current.id !== op || current.hash !== hash || current.expected !== "record_ai_inspection") {
      return { status: "conflict" };
    }
    if (current.receiptId !== null && current.receiptId !== receiptId) return { status: "conflict" };
    if (current.reuses && !observed) return { status: "conflict" };
    if (observed) {
      const natural = state.receipts.get(receiptId);
      if (!natural || natural.operation !== "record_ai_inspection" ||
          natural.result.courseRevision !== current.base) return { status: "conflict" };
      current.receiptId = receiptId;
      current.reuses = true;
      return { status: "observed", revision: natural.result.courseRevision };
    }
    current.receiptId = receiptId;
    return { status: "bound" };
  }
  if (action === "cancel:validation") {
    if (!current || current.id !== op || current.hash !== hash) return { status: "conflict" };
    const proven = provenRevision(current);
    if (proven !== null) {
      current.status = "confirmed";
      current.revision = proven;
      return { status: "confirmed", revision: current.revision };
    }
    if (current.status === "cancelled") return { status: "cancelled", operationId: op };
    if (current.status !== "started") return { status: "conflict" };
    current.status = "cancelled";
    state.currentId = null;
    return { status: "cancelled", operationId: op };
  }
  if (action === "confirm") {
    if (!current || current.id !== op || current.hash !== hash) return { status: "conflict" };
    if (current.status === "confirmed") return { status: "confirmed", revision: current.revision };
    if (current.status === "abandoned") {
      return { status: "abandoned", operationId: op, baseRevision: current.base };
    }
    const proven = provenRevision(current);
    if (proven === null) return { status: "uncertain" };
    current.status = "confirmed";
    current.revision = proven;
    return { status: "confirmed", revision: current.revision };
  }
  return { status: "conflict" };
}

function apiFixture(behavior = {}) {
  const { courseId = COURSE, principal = {
    actorId: OWNER, authenticationKind: "application",
    scopes: ["authoring:read", "authoring:write"]
  } } = {};
  const plan = { version: 1, title: "Curso sintético", parts: [], curriculum: { modules: [] },
    instructionalAnalysisUnits: [], evidenceRequirements: [], curriculumScopeItems: [] };
  const state = { revision: 1, leaseRun: null, leaseActive: false, currentId: null,
    operations: new Map(), receipts: new Map(), applyCalls: [], workCalls: [],
    lostConfirm: false };
  const adapter = new CourseSupabaseAdapter({
    supabaseUrl: "https://database.invalid", publicAppUrl: "https://app.invalid",
    serverApiKey: "synthetic-service", publishableKey: "synthetic-public", attempts: 1,
    fetchImpl: async () => { throw new Error("A fixture deve usar o RPC em memória."); }
  });
  const restoreId = (value, original, operationId) => {
    const restore = item => item?.requestId === operationId ? { ...item, requestId: original } : item;
    return Array.isArray(value) ? value.map(restore) : restore(value);
  };
  adapter.rpc = async (name, payload) => {
    if (name === "course_app_work_for_actor_v1") {
      state.workCalls.push(structuredClone(payload));
      const result = applyWorkFixture(state, payload);
      if (payload.p_action === "confirm" && behavior.loseConfirmResponse && !state.lostConfirm) {
        state.lostConfirm = true;
        throw new TypeError("resposta da confirmação perdida");
      }
      return result;
    }
    if (name === "apply_course_design_command_for_actor_v3") {
      const original = payload.p_request_id;
      assert.ok(state.currentId !== null, "A escrita exige uma operação iniciada.");
      const requestPayload = payload.p_request_id === state.currentId
        ? payload : { ...payload, p_request_id: state.currentId };
      assert.equal(payload.p_request_id, state.currentId,
        "O RPC de escrita precisa receber o operationId externo como requestId.");
      state.applyCalls.push(structuredClone(payload));
      if (behavior.failBefore) throw new TypeError("fetch failed before effect");
      state.revision += 1;
      const result = {
        contract: "aralearn.course-instructional-design-change.v1", courseId,
        courseRevision: state.revision, planVersion: plan.version + 1, requestId: payload.p_request_id,
        changed: true, idempotent: false,
        commandType: payload.p_command.type, scope: structuredClone(payload.p_command.scope)
      };
      plan.version += 1;
      if (payload.p_command.type === "save_plan_item") {
        plan.instructionalAnalysisUnits.push({
          id: payload.p_command.itemId, position: 0, version: 1,
          statement: payload.p_command.statement, description: payload.p_command.description ?? ""
        });
      }
      state.receipts.set(payload.p_request_id, {
        operation: "apply_course_design_command_v3", courseId,
        requestHash: requestPayload.p_request_hash, result: structuredClone(result)
      });
      if (behavior.loseAfterEffect) throw new TypeError("fetch failed after effect");
      return restoreId(result, original, state.currentId);
    }
    if (name === "get_course_change_receipt_for_actor_v1") {
      const found = state.receipts.get(payload.p_request_id);
      return found && payload.p_request_hash === found.requestHash
        ? { status: "confirmed", result: { ...found.result, idempotent: true } }
        : { status: "absent" };
    }
    throw new Error(`RPC sintético inesperado: ${name}`);
  };
  adapter.listCourses = async () => ({
    items: [{ courseId, title: "Curso sintético" }], hasMore: false, nextCursor: null
  });
  adapter.getCourse = async () => ({ courseId, title: "Curso sintético", revision: state.revision });
  adapter.getCourseInstructionalPlan = async () => {
    if (behavior.unknownReference) {
      behavior.unknownReference = false;
      throw new AuthoringApiError(404, "human_reference_not_found", "A âncora não foi localizada.");
    }
    if (behavior.conflictBeforeWrite) {
      behavior.conflictBeforeWrite = false;
      throw new AuthoringApiError(409, "stale_course_state", "A base mudou antes da escrita.");
    }
    return { courseId, courseRevision: state.revision, plan: structuredClone(plan) };
  };
  adapter.getCourseContentInspection = async () => inspectionFixture(state.revision);
  adapter.getCourseContentInspectionReceipt = async input => {
    const found = state.receipts.get(input.requestId);
    if (!found || found.operation !== "record_ai_inspection" ||
        found.result.courseRevision !== state.revision) return null;
    return { ...structuredClone(found.result), idempotent: true };
  };
  adapter.recordCourseContentInspection = async input => {
    state.recordInspectionCalls = (state.recordInspectionCalls ?? 0) + 1;
    assert.equal(input.requestId, state.naturalInspectionId);
    state.revision += 1;
    const saved = {
      contract: "aralearn.course-ai-inspection-change.v1", courseId,
      courseRevision: state.revision, targetKind: input.targetKind, targetId: input.targetId,
      basisHash: input.expectedBasisHash,
      inspection: { state: "current", basisHash: input.expectedBasisHash,
        inspectedAt: new Date().toISOString(), inspectedBy: OWNER, report: input.report },
      changed: true, idempotent: false
    };
    state.receipts.set(input.requestId, { operation: "record_ai_inspection", result: structuredClone(saved) });
    return saved;
  };
  return { adapter, state, plan, behavior, courseId, principal };
}

function inspectionFixture(revision) {
  const basisHash = "a".repeat(64);
  return {
    contract: "aralearn.course-ai-inspection.v1", courseId: COURSE, courseRevision: revision,
    targetKind: "microsequence_explanation", targetId: "micro", basisHash,
    pedagogicalBasis: { targetKind: "microsequence_explanation", targetId: "micro",
      microsequence: { title: "Relações", goal: "Explicar relações",
        explanation: { content: [{ id: "p", package: "aralearn.resource.paragraph", version: "1.0.0",
          data: { text: "O nome identifica o destino." } }] } },
      planItems: [], studyUnits: [], dependencies: [] },
    inspection: { state: "pending", basisHash }
  };
}

const inspectionReport = {
  summary: "Base e relações examinadas.", outcome: "consistent", findings: [],
  checks: ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"]
    .map(dimension => ({ dimension, result: "sufficient",
      reason: "A explicação desenvolve a relação solicitada.", evidence: ["O nome identifica o destino."] }))
};

function conversationBody({ operationId = randomUUID(), runId = RUN_A } = {}) {
  return {
    courseId: COURSE, runId, revision: 1, operationId, scope: "planejamento",
    args: { curso: "Curso sintético", operacao: "criar", enunciado: "Relação sintética" }
  };
}

async function learnerReadingReference(principal, { courseId, scopeKind, scopeId, target, revision }) {
  const payload = [courseId, scopeKind, scopeId, target.pathHash, "leitura", revision];
  const fingerprint = await sha256Hex(canonicalAuthoringValue([
    principal.actorId, payload, target.basisHash, null
  ]));
  return "lp." + encodeHumanReadContinuation([...payload, fingerprint]);
}

async function writeCommand(fixture, body, overrides = {}) {
  const deadlineAt = Date.now() + 30_000;
  await courseConversation({
    adapter: fixture.adapter, principal: fixture.principal, command: "acquire",
    body: { courseId: body.courseId, runId: body.runId }, deadlineAt
  });
  return courseConversation({
    adapter: fixture.adapter, principal: fixture.principal,
    command: "manter_unidade_analise", body, deadlineAt, ...overrides
  });
}

test("API app: escrita usa o operationId como requestId interno e a repetição recupera sem reaplicar", async () => {
  const fixture = apiFixture();
  const body = conversationBody();
  const first = await writeCommand(fixture, body);
  assert.equal(first.revision, 2);
  assert.equal(fixture.state.applyCalls.length, 1);
  assert.equal(fixture.state.applyCalls[0].p_request_id, body.operationId);
  assert.equal(fixture.state.operations.get(body.operationId).status, "confirmed");
  assert.deepEqual(fixture.state.workCalls.map(item => item.p_action), [
    "acquire", "begin:apply_course_design_command_v3", "confirm"
  ]);

  const repeated = await writeCommand(fixture, body);
  assert.deepEqual(repeated, { revision: 2, recovered: true });
  assert.equal(fixture.state.applyCalls.length, 1);
  assert.equal(fixture.state.revision, 2);
});

test("API app: as três interrupções têm saídas seguras sem segunda escrita", async () => {
  // 1. Interrupção antes do efeito: não há recibo; repetir não reaplica.
  const before = apiFixture({ failBefore: true });
  const beforeBody = conversationBody();
  await assert.rejects(writeCommand(before, beforeBody), error => error.code === "course_write_uncertain");
  assert.equal(before.state.applyCalls.length, 1);
  assert.equal(before.state.revision, 1);
  before.behavior.failBefore = false;
  await assert.rejects(writeCommand(before, beforeBody), error => error.code === "course_write_uncertain");
  assert.equal(before.state.applyCalls.length, 1, "a retomada não repete a escrita");
  assert.equal(before.state.operations.get(beforeBody.operationId).status, "started");

  // O abandono confirmado libera o pedido para uma nova identidade.
  const abandoned = await courseConversation({
    adapter: before.adapter, principal: before.principal, command: "abandon",
    body: { courseId: COURSE, runId: RUN_A, operationId: beforeBody.operationId, confirmed: true },
    deadlineAt: Date.now() + 30_000
  });
  assert.deepEqual(abandoned, {
    status: "abandoned", operationId: beforeBody.operationId, baseRevision: 1
  });
  const retriedRequest = conversationBody();
  const completed = await writeCommand(before, retriedRequest);
  assert.equal(completed.revision, 2);
  assert.equal(before.state.applyCalls.length, 2);

  // 2. Interrupção após o efeito e antes da confirmação: recupera pelo recibo.
  const afterEffect = apiFixture({ loseAfterEffect: true });
  const effectBody = conversationBody();
  await assert.rejects(writeCommand(afterEffect, effectBody), error => error.code === "course_write_uncertain");
  assert.equal(afterEffect.state.revision, 2);
  assert.equal(afterEffect.state.operations.get(effectBody.operationId).status, "started");
  afterEffect.behavior.loseAfterEffect = false;
  assert.deepEqual(await writeCommand(afterEffect, effectBody), { revision: 2, recovered: true });
  assert.equal(afterEffect.state.applyCalls.length, 1);
  assert.equal(afterEffect.state.operations.get(effectBody.operationId).status, "confirmed");

  // 3. Interrupção após a confirmação e antes da resposta: só relê a confirmação.
  const afterConfirm = apiFixture({ loseConfirmResponse: true });
  const confirmBody = conversationBody();
  await assert.rejects(writeCommand(afterConfirm, confirmBody), /confirmação perdida/u);
  assert.equal(afterConfirm.state.operations.get(confirmBody.operationId).status, "confirmed");
  assert.equal(afterConfirm.state.revision, 2);
  assert.deepEqual(await writeCommand(afterConfirm, confirmBody), { revision: 2, recovered: true });
  assert.equal(afterConfirm.state.applyCalls.length, 1);
});

test("API app: inspeção mantém a chave natural e reenvio com nova operação recupera sem nova escrita", async () => {
  const fixture = apiFixture();
  const naturalId = "60000000-0000-4000-8000-000000000009";
  fixture.state.naturalInspectionId = naturalId;
  const reference = await createContentReviewReference({
    principal: fixture.principal, read: inspectionFixture(1), requestId: naturalId
  });
  const firstBody = {
    courseId: COURSE, runId: RUN_A, revision: 1, operationId: randomUUID(), scope: "producao",
    args: { referencia: reference, parecer: inspectionReport }
  };
  const first = await writeCommand(fixture, firstBody, { command: "registrar_inspecao" });
  assert.equal(first.revision, 2);
  assert.equal(fixture.state.recordInspectionCalls, 1);
  assert.ok(fixture.state.workCalls.some(item => item.p_action === `bind-receipt:${naturalId}`));
  assert.ok(fixture.state.receipts.has(naturalId), "o recibo precisa continuar descoberto pela chave natural");

  const retryBody = { ...firstBody, operationId: randomUUID(), revision: 2 };
  const retry = await writeCommand(fixture, retryBody, { command: "registrar_inspecao" });
  assert.equal(retry.revision, 2);
  assert.match(retry.result, /Recuperei/u);
  assert.equal(fixture.state.recordInspectionCalls, 1, "a nova operação não repete a inspeção já persistida");
  assert.ok(fixture.state.workCalls.some(item => item.p_action === `bind-observed:${naturalId}`));
  assert.equal(fixture.state.operations.get(retryBody.operationId).reuses, true);
  assert.equal(fixture.state.operations.get(retryBody.operationId).status, "confirmed");
});

test("API app: leitura de percurso já registrada encerra sem nova escrita e só aceita replay com a mesma revisão", async () => {
  const reading = {
    trecho: "Trecho sintético", interpretacao: "Leitura sintética do trecho.",
    premissa: "A relação local decorre do trecho.", origem: "tela"
  };
  const target = {
    ordinal: 1, targetId: "unit-1", targetKind: "study_unit", inScope: true,
    basisHash: "b".repeat(64), pathHash: "1".padStart(64, "0"),
    reading, reviewed: false, failed: false
  };
  const snapshot = {
    courseId: COURSE, courseRevision: 1, structureComplete: true, targets: [target]
  };
  const fixture = apiFixture();
  let learnerReads = 0;
  fixture.adapter.getCourseLearnerPass = async input => {
    assert.equal(input.courseId, COURSE);
    learnerReads++;
    return structuredClone(snapshot);
  };
  const reference = await learnerReadingReference(fixture.principal, {
    courseId: COURSE, scopeKind: "didactic_microsequence", scopeId: "micro-1", target, revision: 1
  });
  const body = {
    courseId: COURSE, runId: RUN_A, revision: 1, operationId: randomUUID(), scope: "producao",
    args: { referencia: reference, leitura: reading }
  };
  const replayed = await writeCommand(fixture, body, { command: "registrar_inspecao" });
  assert.equal(replayed.revision, 1);
  assert.equal(replayed.result, "Recuperei o registro sem duplicá-lo.");
  assert.equal(replayed.context.leituraRegistrada, true);
  assert.equal(learnerReads, 1);
  assert.equal(fixture.state.revision, 1);
  assert.equal(fixture.state.applyCalls.length, 0);
  assert.equal(fixture.state.currentId, null);
  assert.equal(fixture.state.operations.get(body.operationId).status, "cancelled");
  assert.deepEqual(fixture.state.workCalls.map(item => item.p_action), [
    "acquire", "begin:record_course_learner_pass", "cancel:validation"
  ]);

  const concurrent = apiFixture();
  concurrent.adapter.getCourseLearnerPass = async () => {
    const value = structuredClone(snapshot);
    concurrent.state.revision = 2;
    return value;
  };
  const concurrentBody = { ...body, operationId: randomUUID() };
  await assert.rejects(writeCommand(concurrent, concurrentBody, { command: "registrar_inspecao" }),
    error => error.code === "course_revision_conflict");
  assert.equal(concurrent.state.revision, 2);
  assert.equal(concurrent.state.currentId, concurrentBody.operationId);
  assert.equal(concurrent.state.operations.get(concurrentBody.operationId).status, "started");
  assert.equal(concurrent.state.workCalls.some(item => item.p_action === "cancel:validation"), false);
});

test("API app: recusa de validação antes do despacho libera nova operação; comando de abandono exige confirmação e não chega ao modelo", async () => {
  const fixture = apiFixture();
  const rejected = conversationBody();
  rejected.args = { curso: "Curso sintético", operacao: "criar" };
  await assert.rejects(writeCommand(fixture, rejected), error => error.status === 422);
  assert.equal(fixture.state.applyCalls.length, 0);
  assert.equal(fixture.state.operations.get(rejected.operationId).status, "cancelled");
  assert.equal(fixture.state.currentId, null);
  assert.ok(fixture.state.workCalls.some(item => item.p_action === "cancel:validation"));

  const correctedSameIdentity = { ...conversationBody({ operationId: rejected.operationId }) };
  await assert.rejects(writeCommand(fixture, correctedSameIdentity), error => error.code === "course_write_conflict");
  assert.equal(fixture.state.applyCalls.length, 0);

  const corrected = conversationBody();
  assert.equal((await writeCommand(fixture, corrected)).revision, 2);
  assert.equal(fixture.state.applyCalls.length, 1);

  const callsBeforeInvalid = fixture.state.workCalls.length;
  await assert.rejects(courseConversation({
    adapter: fixture.adapter, principal: fixture.principal, command: "abandon",
    body: { courseId: COURSE, runId: RUN_A, operationId: corrected.operationId, confirmed: false }
  }), error => error.status === 422);
  assert.equal(fixture.state.workCalls.length, callsBeforeInvalid);

  const guides = await courseConversation({
    adapter: fixture.adapter, principal: fixture.principal, command: "guides",
    body: { operations: ["salvar_mapa_curricular"] }
  });
  assert.equal(JSON.stringify(guides).includes("\"abandon\""), false);
  await assert.rejects(courseConversation({
    adapter: fixture.adapter, principal: fixture.principal, command: "guides",
    body: { operations: ["abandon"] }
  }), error => error.status === 422);

  const alreadyConfirmed = await courseConversation({
    adapter: fixture.adapter, principal: fixture.principal, command: "abandon",
    body: { courseId: COURSE, runId: RUN_A, operationId: corrected.operationId, confirmed: true }
  });
  assert.deepEqual(alreadyConfirmed, { status: "confirmed", revision: 2, abandoned: false });

  const conflictFixture = apiFixture({ conflictBeforeWrite: true });
  const conflictBody = conversationBody();
  await assert.rejects(writeCommand(conflictFixture, conflictBody),
    error => error.status === 409 && error.code === "stale_course_state");
  assert.equal(conflictFixture.state.applyCalls.length, 0);
  assert.equal(conflictFixture.state.operations.get(conflictBody.operationId).status, "cancelled");
  assert.equal(conflictFixture.state.currentId, null);
  assert.ok(conflictFixture.state.workCalls.some(item => item.p_action === "cancel:validation"));
  assert.equal((await writeCommand(conflictFixture, conversationBody())).revision, 2);
});

test("uma âncora recusada antes da escrita libera a correção por outra identidade", async () => {
  const fixture = apiFixture({ unknownReference: true });
  const refused = conversationBody();
  await assert.rejects(writeCommand(fixture, refused), error => error.code === "human_reference_not_found");
  assert.equal(fixture.state.applyCalls.length, 0);
  assert.equal(fixture.state.operations.get(refused.operationId).status, "cancelled");
  assert.equal((await writeCommand(fixture, conversationBody())).revision, 2);
  assert.equal(fixture.state.applyCalls.length, 1);
});
