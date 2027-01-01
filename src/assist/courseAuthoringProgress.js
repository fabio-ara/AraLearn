// Keep only fingerprints and measurements with the local job. A fresh
// rendering of a refusal, or a new operation ID, is not new evidence.
export async function fingerprint(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function state(job) {
  return job.progress ??= { reads: [], issues: [], costs: {}, tokens: 0 };
}

export function recordUsage(job, role, usage) {
  const count = (usage.input ?? 0) + (usage.output ?? 0);
  if (!count) return;
  const data = state(job);
  data.tokens += count;
  const cost = data.costs[role] ??= { tokens: 0, samples: 0 };
  cost.tokens += count;
  cost.samples++;
}

export function advance(job) {
  if (job.progress) job.progress = { reads: [], issues: [], costs: job.progress.costs, tokens: 0 };
}

// An older client can have stopped after trying the entire chapter twice.
// Offer a different operation only for an identified, unwritten chapter.
export function canDivideChapter(job, usage) {
  const last = usage?.at(-1);
  return Boolean(job?.progress?.halted && !job.chapterSections && !job.material &&
    !job.pending && !job.uncertain && !job.correction && !job.reapply && !job.inspectionTarget &&
    job.scope === "producao" && job.progress.refusal?.codigo === "provider_output_incomplete" &&
    last?.operation === "materializar_parte" && last.finishReason === "length" &&
    job.teachingBasis?.basis?.passos?.length > 1 && job.bound?.some(target =>
      target.number === job.teachingBasis.target && target.title === job.design?.focus));
}

// A confirmed cut during a correction leaves the original chapter intact.
// A request to rebuild after the text editor has already run is different.
export function canAmendChapter(job, usage) {
  const last = usage?.at(-1);
  const focus = job?.material?.microssequencia;
  const cut = job?.progress?.refusal?.codigo === "provider_output_incomplete" && last?.finishReason === "length";
  // Older comparisons treated every correction in the chapter as one
  // problem. Only a completed comparison can supply a more specific target.
  const review = job?.comparison;
  const located = !review?.targetChecked && review?.version && review.reviews?.length &&
    review.reviews.every(r => r?.inputs && Array.isArray(r.checked)) &&
    review.reviews.some(r => r.checked.some(f => f.posicao === 0 && f.trecho?.trim().length >= 4)) &&
    last?.finishReason === "stop" && !job.progress?.refusal && job.progress?.issues?.length;
  return Boolean(focus && job.progress?.halted && (cut || located) &&
    job.scope === "producao" && job.extension?.elemento === "capitulo" && !job.attemptedTextRepair &&
    !job.pending && !job.uncertain && !job.correction && !job.reapply && !job.inspectionTarget &&
    job.bound?.some(t => t.title === focus) && job.design?.focus === focus &&
    job.material.explicacoes?.[0]?.conteudo?.content?.length &&
    last?.operation === "materializar_parte");
}

// The former transfer check used the conversation contract. Only resume
// that interrupted blind read, never a write or a second identical review.
export function canRecheckPractice(job, usage) {
  const last = usage?.at(-1);
  const focus = job?.material?.microssequencia;
  return Boolean(focus && job.progress?.halted && job.progress.refusal?.codigo === "invalid_turn" &&
    !job.transferReviewVersion && !job.pending && !job.uncertain && !job.correction && !job.reapply &&
    !job.inspectionTarget && job.scope === "producao" && last?.stage === "revisao" &&
    last.operation === "testar_transferencia" && last.finishReason === "stop" &&
    job.bound?.some(item => item.title === focus) && job.design?.focus === focus &&
    job.material.unidades?.some(item => item.conteudo?.response?.package === "aralearn.response.choice"));
}

// A user pause, an uncertain write and a final check of saved work can
// all resume. A stopped draft needs an instruction before another attempt.
export function needsCourseRequest(job) {
  if (!job?.progress?.halted || job.pending || job.uncertain || job.reapply) return false;
  return !job.saved || !job.finished?.includes("materializar_parte") || Boolean(job.material || job.correction);
}

export function halt(job, message) {
  job.blocked = message;
  state(job).halted = message;
}

// Compare the result of a read, not the arbitrary filters used to get it.
// Give the author the first duplicate as feedback before stopping a cycle.
export async function observe(job, operation, result) {
  const data = state(job);
  const key = await fingerprint([job.revision, operation, result]);
  if (data.reads.includes(key)) {
    if (data.warned) return "cycle";
    data.warned = true;
    return "repeat";
  }
  data.reads.push(key);
  data.warned = false;
  return "new";
}

export async function stalled(job, role, cause, attempt, evidence) {
  const data = state(job);
  const key = await fingerprint([job.revision, role, cause, evidence]);
  const version = await fingerprint(attempt);
  const issue = data.issues.find(item => item.key === key);
  const typical = data.costs[role];
  const spent = typical?.tokens ?? 0;
  if (!issue) {
    data.issues.push({ key, versions: [version], spent });
    return false;
  }
  if (issue.versions.includes(version)) return true;
  // A different proposal can merit a new check. Rephrasing the same
  // unsuccessful remedy should not keep spending indefinitely.
  // A directed correction and a substantively different remedy can both
  // be useful. Count unsuccessful remedies even without provider telemetry.
  if (issue.versions.length >= 3 ||
      (typical && spent - (issue.spent ?? spent) > 2 * typical.tokens / typical.samples)) return true;
  issue.versions.push(version);
  return false;
}

// Independent controls see only their explicit inputs. A receipt changes
// the course revision but can leave those inputs intact. All judgments
// about the teaching as a whole still expire on a write. Never replay a
// blind reading, an unverified provider reply or a pending verdict.
const isolatedChecks = new Set(["calculos", "controle", "comentarios", "transferencia"]);
export function reviewCheckpoint(job, identity, save) {
  return async (step, inputs, evaluate) => {
    const isolated = isolatedChecks.has(step);
    const key = await fingerprint(["review-v3", identity, job.id, job.pair, isolated ? null : job.revision,
      job.scope, job.bound, job.request, job.mandate, job.reviewLimit, step, inputs]);
    const results = isolated ? (job.controls ??= {}) : (state(job).verified ??= {});
    if (Object.hasOwn(results, key)) return structuredClone(results[key]);
    const value = await evaluate();
    if (value != null && !value.pendencia) {
      results[key] = structuredClone(value);
      await save();
    }
    return value;
  };
}

// A new location must be demonstrated on the current learner screen.
// Neither the wording of a criticism nor a different substring of the
// same field can provide a fresh retry allowance.
export function repairLocation(unit, quote) {
  if (!unit || typeof quote !== "string" || quote.trim().length < 4) return;
  const places = new Set();
  const match = (field, value) => {
    if (typeof value === "string" && value.includes(quote)) places.add(field);
    else if (value && typeof value === "object") {
      for (const item of Object.values(value)) match(field, item);
    }
  };
  match("title", unit.title);
  for (const block of unit.content ?? []) match("content", block.data);
  match("question", unit.response?.data?.question);
  for (const option of unit.response?.data?.options ?? []) {
    match("options", option.text);
    match("comments", option.feedback);
  }
  for (const block of unit.feedback ?? []) match("feedback", block.data);
  if (places.size === 1) return [...places][0];
}
