// The request selects positions. The saved map supplies identities. Produced
// content is never the source of the denominator, even on a resumed job.
const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });
const changed = () => Object.assign(new Error("O recorte do curso mudou. Confira o novo plano."), { code: "course_revision_conflict" });

// A fixed division is a promise about the whole plan, even when only one
// lesson is to be produced. Never infer it from the number of topics or from
// the course that the author happened to save.
const quantityWords = new Map([
  ["um", 1], ["uma", 1], ["dois", 2], ["duas", 2], ["tres", 3], ["quatro", 4],
  ["cinco", 5], ["seis", 6], ["sete", 7], ["oito", 8], ["nove", 9], ["dez", 10],
  ["onze", 11], ["doze", 12], ["treze", 13], ["quatorze", 14], ["catorze", 14],
  ["quinze", 15], ["dezesseis", 16], ["dezasseis", 16], ["dezessete", 17],
  ["dezassete", 17], ["dezoito", 18], ["dezenove", 19], ["dezanove", 19],
  ["vinte", 20], ["trinta", 30], ["quarenta", 40], ["cinquenta", 50],
  ["cincoenta", 50], ["sessenta", 60], ["setenta", 70], ["oitenta", 80], ["noventa", 90],
  ["cem", 100], ["cento", 100], ["duzentos", 200], ["duzentas", 200],
  ["trezentos", 300], ["trezentas", 300], ["quatrocentos", 400], ["quatrocentas", 400],
  ["quinhentos", 500], ["quinhentas", 500], ["seiscentos", 600], ["seiscentas", 600],
  ["setecentos", 700], ["setecentas", 700], ["oitocentos", 800], ["oitocentas", 800],
  ["novecentos", 900], ["novecentas", 900]
]);
// The structured card is authoritative for open or unusual phrasing.
// A small, conservative check also protects older cards and explicit totals
// that the model overlooked. Never interpret an ordinal or a range as a cap.
function cardinal(text) {
  if (/^\d+$/u.test(text)) return Number(text);
  const words = text.split(" e ");
  let count = 0;
  let place = 1000;
  for (const word of words) {
    const value = quantityWords.get(word);
    if (!value || value >= place || (word === "cem" && words.length > 1)) return;
    count += value;
    place = value >= 100 ? 100 : value >= 20 ? 10 : 1;
  }
  return count;
}

// Only enforce an unambiguous division requested for each lesson. A new
// concept may still require more than one teaching unit within that focus.
export function checkRequestedDivision(request, modules) {
  if (!Array.isArray(modules) || !modules.length || !request) return;
  const lessons = modules.flatMap(item => Array.isArray(item?.licoes) ? item.licoes : []);
  const phrases = request.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase()
    .replace(/\s+/gu, " ").match(/[^.!?;\n]+[.!?;]*/gu) ?? [];
  const fixed = new Set();
  for (const text of phrases) {
    if (text.endsWith("?") || /\b(?:nao|nem|sug\w*|talvez|se|caso|poderia|seria|minimo|maximo|cerca|menos|mais|ate|ou|preferencia)\b/u.test(text)) continue;
    const clause = text.match(/\b(\d+|[a-z]+)(?: unica| so)? microssequencias?\b/u);
    if (!clause || !/\b(?:por licao|em cada licao|cada uma com)\b/u.test(text) &&
        !(lessons.length === 1 && /\b(?:uma|1)(?: unica| so)? licao\b/u.test(text))) continue;
    const total = cardinal(clause[1]);
    if (total && !/\b(?:de|a) \d+ a \d+\b/u.test(text)) fixed.add(total);
  }
  if (fixed.size !== 1) return;
  const [size] = fixed;
  if (lessons.some(item => item?.microssequencias?.length !== size)) {
    throw invalid("O pedido fixa " + size + " microssequência(s) por lição. Preserve a extensão combinada, reunindo as operações encadeadas no mesmo foco e desdobrando seu ensino em unidades. Não corte condições nem práticas.");
  }
}

export function plannedLessons(proposal, request) {
  const value = proposal.totalLicoes;
  if (value != null && (!Number.isSafeInteger(value) || value < 1)) {
    throw invalid("Informe o total de lições como inteiro positivo ou omita-o quando a divisão estiver aberta.");
  }
  const normalized = request.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase();
  const sizes = new Set();
  const fixed = /\b(curso (?:com(?: as)?|de|em)|planeje(?: as)?|as) (?:exatamente )?(\d+|[a-z]+(?: e [a-z]+){0,2}) lic(?:ao|oes)\b/gu;
  for (const raw of normalized.match(/[^.!?;\n]+[.!?;]*/gu) ?? []) {
    const sentence = raw.replace(/\s+/gu, " ").trim();
    if (sentence.endsWith("?")) continue;
    for (const match of sentence.matchAll(fixed)) {
      const before = sentence.slice(0, match.index);
      const after = sentence.slice(match.index + match[0].length);
      if (match[1] === "as" && !/^ do curso\b/u.test(after)) {
        const preserve = /^(?:mantenha|conserve|preserve) no plano (?:.*\be )?$/u.test(before);
        if (!preserve || !/^ do programa\b/u.test(after)) continue;
      }
      if (/\b(?:nao|nem|sug\w*|exemplo|talvez|se|caso|poderia|seria|minimo|maximo|cerca|menos|mais)\b|\bate (?:um )?$/u.test(before)) continue;
      if (/^,? (?:a|ate|ou|e mais|por (?!favor)|se|caso|seria\w*|iniciais|finais|no minimo|no maximo|pelo menos|aproximadamente)\b/u.test(after)) continue;
      const total = cardinal(match[2]);
      if (Number.isSafeInteger(total) && total > 0) sizes.add(total);
    }
  }
  const explicit = sizes.size === 1 ? [...sizes][0] : undefined;
  if (explicit && value && value !== explicit) throw invalid("Confira a divisão que a pessoa pediu para o curso inteiro.");
  return value ?? explicit;
}

export function checkLessonCount(job, map) {
  if (!job.totalLessons) return;
  const count = new Set(map.map(item => item.lesson)).size;
  if (count !== job.totalLessons) throw invalid("O plano aceito prevê " + job.totalLessons +
    (job.totalLessons === 1 ? " lição" : " lições") + " e o mapa contém " + count +
    " com focos. Complete o planejamento antes de produzir ou encerrar.");
}

// A proposed scope is still untrusted when the accompanying prose is correct.
// Ask for a new proposal. Never infer a position from the current order when
// the user explicitly names a lesson and the author can reorder the plan.
export function checkDeferredLessons(request, reach, existing) {
  const sentences = request.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase()
    .split(/[.!;\n]/u).map(line => line.trim().replace(/\s+/gu, " "));
  const deferred = /^(?:deixe|mantenha) as (?:outras|demais) licoes (?:(?:apenas|so|somente) )?(?:planejadas|no plano|para depois)$/u;
  if (!sentences.some(line => deferred.test(line))) return;
  if (reach.tipo === "curso") {
    throw invalid("O pedido deixa outras lições no plano. Delimite a produção pela lição ou pelos focos pedidos, sem autorizar o curso inteiro.");
  }
  const named = /\b(?:produza|crie|escreva)(?: e revise)?(?: agora)?(?: apenas| somente| so)? a licao (?:inteira|completa) (?:de|sobre) \S/u;
  if (existing || reach.titulos) return;
  const wholeLesson = sentences.some(line => {
    const start = line.search(named);
    return start >= 0 && !line.includes("?") && !/\b(?:nao|nem|se|caso|talvez)\b/u.test(line.slice(0, start));
  });
  if (wholeLesson) {
    throw invalid("O pedido identifica uma lição inteira pelo nome. Use alcance tipo licoes e titulos com o título solicitado. Preserve o total de lições do plano. A posição pode mudar.");
  }
}

export function courseReach(value, existing) {
  if (value.escopo === "planejamento") return null;
  const reach = value.alcance ?? (existing || value.alvos?.length
    ? { tipo: "focos", numeros: value.alvos } : { tipo: "curso" });
  const { tipo, numeros = [], titulos } = reach;
  if (titulos != null) {
    if (tipo !== "licoes" || !Array.isArray(numeros) || numeros.length || !Array.isArray(titulos) || !titulos.length ||
        titulos.some(t => typeof t !== "string" || !t.trim() || t.trim().length > 300) ||
        new Set(titulos.map(t => t.trim())).size !== titulos.length) {
      throw invalid("Para lições nomeadas, use somente tipo licoes e titulos com os títulos completos e distintos.");
    }
    return { tipo, titulos: titulos.map(t => t.trim()) };
  }
  if (!["curso", "licoes", "focos"].includes(tipo) || !Array.isArray(numeros) ||
      (tipo === "curso") !== (numeros.length === 0) ||
      numeros.some((n, i) => !Number.isSafeInteger(n) || n < 1 || i && n <= numeros[i - 1])) {
    throw invalid("Delimite alcance por curso, licoes ou focos e números globais em ordem, iniciando em 1.");
  }
  return { tipo, numeros };
}

// A full map with a renamed path can replace the entity and strand
// work already linked to it. Keep that path, or use an addressed edit.
export function checkExistingPaths(original, modules) {
  const matches = (before, after) => (before ?? []).every(({ title, lessons, microsequences }, index) => {
    const current = after?.[index];
    return current?.titulo === title && matches(lessons, current?.licoes) &&
      matches(microsequences, current?.microssequencias);
  });
  if (!matches(original, modules)) {
    throw invalid("Para preservar os vínculos, altere o ramo existente por salvar_ramo_curricular com alvo. Para acrescentar um ramo use destino, sem alvo. Não recrie o mapa.");
  }
}

export function nextPlannedWork(targets, facts) {
  if (facts.materialized == null || facts.inspected == null || !targets.length) return "";
  const byId = new Map(facts.focuses.map(item => [item.id, item]));
  const pending = targets.filter(item => !byId.get(item.id)?.inspected);
  if (!pending.length) return " Todos os tópicos do plano estão revisados.";
  const next = pending[0];
  const count = pending.length === 1 ? "falta um tópico" : "faltam " + pending.length + " tópicos";
  const action = byId.get(next.id)?.materialized ? "retomar a revisão de" : "continuar com";
  return " Ainda " + count + " para concluir o plano. Sugiro " + action + " “" + next.title + "”.";
}

export function mapTargets(plan) {
  const targets = [];
  let lessonNumber = 0;
  for (const [m, module] of (plan.curriculum?.modules ?? []).entries()) {
    for (const [l, lesson] of (module.lessons ?? []).entries()) {
      lessonNumber++;
      for (const [f, micro] of (lesson.microsequences ?? []).entries()) {
        targets.push({ id: micro.id, lesson: lesson.id, lessonTitle: lesson.title, lessonNumber, number: targets.length + 1, title: micro.title,
          path: { modulo: m + 1, licao: l + 1, microssequencia: f + 1 } });
      }
    }
  }
  return targets;
}

// A planned focus is not evidence that its lessons can be studied. Resolve
// dependencies from the same revision as the map, including homonymous bases.
export function unproducedDependencies(plan) {
  const ready = new Set((plan.parts ?? []).flatMap(part => part.microsequences
    .filter(item => item.studyUnitCount > 0).map(item => item.id)));
  const missing = new Map();
  for (const module of plan.curriculum?.modules ?? []) {
    for (const lesson of module.lessons ?? []) {
      for (const focus of lesson.microsequences ?? []) {
        const ids = focus.dependencyMicrosequenceIds?.filter(id => !ready.has(id));
        if (ids?.length && !ready.has(focus.id)) missing.set(focus.id, ids);
      }
    }
  }
  return missing;
}

export function resolveTargets(reach, map) {
  const { tipo, numeros, titulos } = reach;
  if (titulos) {
    const numbers = titulos.map(title => {
      const matches = new Set(map.filter(item => typeof item.lessonTitle === "string" &&
        item.lessonTitle.trim() === title).map(item => item.lessonNumber));
      if (matches.size !== 1) throw invalid("O título “" + title + "” precisa identificar uma única lição no mapa.");
      return [...matches][0];
    });
    return resolveTargets({ tipo, numeros: numbers }, map);
  }
  const position = item => tipo === "licoes" ? item.lessonNumber : item.number;
  const chosen = tipo === "curso" ? map : map.filter(item => numeros.includes(position(item)));
  if (!chosen.length || numeros.some(n => !chosen.some(item => position(item) === n)) ||
      chosen.some(item => !item.id || !item.lesson || !item.title) ||
      new Set(chosen.map(item => item.id)).size !== chosen.length) {
    throw invalid("O mapa ainda não contém todo o alcance pedido. Confira as posições das lições e dos focos.");
  }
  return chosen;
}

export function scopeLabel(reach) {
  if (!reach) return "Somente planejamento, sem produzir aulas";
  if (reach.tipo === "curso") return "o curso inteiro";
  if (reach.titulos) return (reach.titulos.length === 1 ? "a lição " : "as lições ") +
    reach.titulos.map(title => "“" + title + "”").join(", ");
  const lesson = reach.tipo === "licoes";
  const plural = reach.numeros.length > 1;
  const label = lesson ? (plural ? "as lições " : "a lição ") : (plural ? "os focos " : "o foco ");
  return label + reach.numeros.join(", ");
}

export function bindTargets(job, map) {
  if (!job.reach) throw invalid("Falta confirmar o alcance da proposta. Peça uma nova proposta para o recorte desejado.");
  checkLessonCount(job, map);
  const selected = resolveTargets(job.reach, map);
  if (job.bound && (job.bound.length !== selected.length || selected.some((item, n) =>
    item.id !== job.bound[n].id || item.lesson !== job.bound[n].lesson))) throw changed();
  job.bound = selected;
  job.permitted = selected.map(item => item.title);
  return selected;
}

export function targetArgs(target, map) {
  return map.filter(item => item.title === target.title).length === 1
    ? { microssequencia: target.title } : target.path;
}

export function allowedTarget(job, map, ref, args = {}) {
  const item = typeof ref === "number" ? map.find(item => item.path.modulo === args.modulo &&
    item.path.licao === args.licao && item.path.microssequencia === ref) :
    map.find(item => item.title === ref);
  if (typeof ref === "string" && map.filter(t => t.title === ref).length > 1) {
    throw invalid("O título se repete. Qualifique módulo, lição e posição local quando o contrato permitir.");
  }
  if (!item || !job.bound.some(target => target.id === item.id)) throw invalid("A operação ultrapassa o recorte aceito.");
  return item;
}

// The server describes assembly of the entire Part separately from the
// selected learner pass. Readiness also requires verifyProduction below.
export function reviewedFocus(status) {
  return status?.etapa === "concluida" || status?.etapa === "montagem" &&
    status.estruturaCompleta === false && Number.isSafeInteger(status.esperados) && status.esperados >= 2 &&
    status.leituras === status.esperados && status.revisados === status.esperados && status.falhas === 0;
}

// A long request can stop after an independently reviewed part. Report
// the saved result before attempting the next part in the same request.
export function availablePart(target, selected, facts) {
  const done = item => facts.focuses?.some(f => f.id === item.id && f.lesson === item.lesson &&
    f.inspected && f.materialized);
  const pending = selected.filter(item => !done(item));
  if (!pending.length || !target || !done(target)) return;
  return "Você já pode estudar “" + target.title + "”. " +
    (pending.length === 1 ? "Falta um foco" : "Faltam " + pending.length + " focos") +
    " deste pedido. Vou continuar com “" + pending[0].title + "”.";
}

export function verifyProduction(job, map, facts) {
  const selected = bindTargets(job, map);
  const produced = selected.filter(item => facts.focuses?.some(f => f.id === item.id && f.lesson === item.lesson && f.materialized));
  const inspected = produced.filter(item => facts.focuses.some(f => f.id === item.id && f.inspected));
  const missing = selected.find(item => !inspected.includes(item));
  if (missing) throw invalid("Foram produzidos " + produced.length + " de " + selected.length +
    " focos e inspecionados " + inspected.length + ". Falta " + (produced.includes(missing) ? "revisar " : "produzir ") +
    "“" + missing.title + "” na lição " + missing.lessonNumber + ". Continue pelo primeiro ponto pendente.");
  return selected;
}
