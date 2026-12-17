import test from "node:test";
import assert from "node:assert/strict";
import { CourseSupabaseAdapter } from "../../supabase/functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";

const principal = { actorId: "10000000-0000-4000-8000-000000000001" };
const courseId = "20000000-0000-4000-8000-000000000001";
const input = { principal, courseId, scopeKind: "didactic_microsequence", scopeId: "ramo-a" };
const snapshot = { courseId, courseRevision: 12, targets: [], structureComplete: false };
const get = (rpc, request = input) => CourseSupabaseAdapter.prototype.getCourseLearnerPass.call({ rpc }, request);

test("o percurso completa as bases do mesmo recorte sem expor cobertura parcial", async () => {
  const responses = [{ pendingBases: 320 }, { pendingBases: 304 }, snapshot];
  const deadlineAt = Date.now() + 24000;
  const value = await get(async (name, args, options) => {
    assert.equal(name, "get_course_learner_pass_for_actor_v2");
    assert.deepEqual(args, { p_actor_id: principal.actorId, p_course_id: courseId,
      p_scope_kind: input.scopeKind, p_scope_id: input.scopeId });
    assert.equal(options.deadlineAt, deadlineAt);
    return responses.shift();
  }, { ...input, deadlineAt });
  assert.deepEqual(value, snapshot);
  assert.equal(responses.length, 0);
});

test("o percurso para sem progresso, recusa identidades alheias e retoma após resposta perdida", async () => {
  for (const state of [{ pendingBases: -1 }, { pendingBases: "2" }, { pendingBases: 0 },
    { pendingBases: 16 }, { pendingBases: 20 }, { ...snapshot, courseId: "outro" }]) {
    const queue = [{ pendingBases: 16 }, state, snapshot];
    await assert.rejects(get(async () => queue.shift()), { code: "course_service_unavailable" });
    assert.equal(queue.length, 1);
  }
  let attempts = 0;
  const interrupted = async () => {
    attempts++;
    if (attempts === 1) return { pendingBases: 16 };
    if (attempts === 2) throw new Error("resposta perdida");
    return snapshot;
  };
  await assert.rejects(get(interrupted), /resposta perdida/u);
  assert.deepEqual(await get(interrupted), snapshot);
  assert.equal(attempts, 3);
});
