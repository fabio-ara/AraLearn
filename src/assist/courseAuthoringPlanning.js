// A draft lives in the accepted job. No separate course, inferred title match
// or published curriculum is needed while the lessons are being planned.
const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });
const nonempty = value => typeof value === "string" && value.trim();
const titled = item => nonempty(item?.titulo) && nonempty(item?.objetivo);
const list = values => Array.isArray(values) && values.every(nonempty);
const lessons = draft => draft.modulos.flatMap(module => module.licoes);

// During incremental creation the parent can be empty after a restart.
// A title cannot unambiguously address two siblings in the next operation.
export function pendingBranch(modules) {
  for (const [m, module] of modules.entries()) {
    if (!module.lessons.length) return { tipo: "licao", destino: { modulo: m + 1 } };
    const l = module.lessons.findIndex(lesson => !lesson.microsequences.length);
    if (l >= 0) return { tipo: "microssequencia", destino: { modulo: m + 1, licao: l + 1 } };
  }
}

export function checkNewBranch(modules, branch) {
  if (branch.alvo) return;
  const select = (list, ref) => Number.isSafeInteger(ref) ? list[ref - 1] : list.find(item => item.title === ref);
  const module = select(modules, branch.destino?.modulo);
  const lesson = select(module?.lessons ?? [], branch.destino?.licao);
  const siblings = branch.tipo === "modulo" ? modules :
    branch.tipo === "licao" ? module?.lessons : lesson?.microsequences;
  if (nonempty(branch.titulo) && siblings?.some(item =>
    item.title.localeCompare(branch.titulo.trim(), "pt-BR", { sensitivity: "base" }) === 0)) {
    throw invalid("Este ramo já existe no destino. Confira os ramos salvos e continue pelo conteúdo que falta.");
  }
}

// Recognise an explicit two-level programme by its structure in the message
// or in short documents. A request keyword is neither necessary nor enough.
const fold = value => String(value ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/gu, "").toLocaleLowerCase("pt-BR")
  .replace(/\s+/gu, " ").trim();
const codeKey = value => fold(value).replace(/^[\s.)]+|[\s.):]+$/gu, "").replace(/\s+/gu, "");
const bareKey = value => {
  const key = codeKey(value);
  if (!key) return "";
  const parts = key.split(".");
  const head = parts[0].replace(/^[^\d]+/u, "");
  return parts.length > 1 ? [head || parts[0], ...parts.slice(1)].join(".") : head || key;
};
const tidy = value => String(value ?? "").replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
  .replace(/\u00A0/gu, " ").replace(/\s+/gu, " ").trim();
const phraseContains = (whole, part) => {
  const left = fold(whole), right = fold(part);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  if (shorter.length < 4) return false;
  for (let n = longer.indexOf(shorter); n >= 0; n = longer.indexOf(shorter, n + 1)) {
    if (!/[\p{L}\p{N}]$/u.test(longer.slice(0, n)) &&
        !/^[\p{L}\p{N}]/u.test(longer.slice(n + shorter.length))) return true;
  }
  return false;
};
const related = (a, b) => fold(a) !== "" && (fold(a) === fold(b) || phraseContains(a, b));
const samePhrase = (a, b) => fold(a) !== "" && fold(a) === fold(b);

function cleanNumberedLine(raw) {
  let line = tidy(raw);
  if (!line || /^(?:`{3,}|~{3,})/u.test(line)) return "";
  let previous;
  do {
    previous = line;
    line = line.replace(/^>\s*/u, "").replace(/^#{1,6}\s+/u, "")
      .replace(/^[-*+•]\s+/u, "").replace(/^(?:\(\s*\p{L}\s*\)|\p{L}[.)])\s+[*_`]*(?=\p{L}*\d)/u, "")
      .replace(/^[*_`]+/u, "").trim();
  } while (line !== previous);
  return line;
}

function numberedLine(line) {
  const match = /^([\p{L}]*\d+)(?:\.([1-9]\d*|0[1-9]\d*))?[.):]?[*_`]*\s+(.+)$/u.exec(line);
  if (!match) return;
  const [, header, child, tail] = match;
  const text = tail.replace(/\*\*|__|`/gu, "").replace(/([*_]+)(\s*[:：])/gu, "$2")
    .replace(/^[*_]+|[*_]+$/gu, "")
    .replace(/^[\s\-–—:·]+/u, "").trim();
  if (!text) return;
  return { header, child, text };
}

function documentLines(passages = []) {
  const lines = [];
  let buffer = "";
  let previous = null;
  const flush = () => {
    if (buffer) lines.push(...buffer.split(/\r\n?|\n/u));
    buffer = "";
    previous = null;
  };
  for (const passage of Array.isArray(passages) ? passages : []) {
    let value;
    if (typeof passage?.trecho === "string") value = passage.trecho;
    else if (typeof passage?.texto === "string") value = passage.texto;
    else if (Array.isArray(passage?.trecho)) value = passage.trecho
      .map(item => typeof item === "string" ? item : item?.texto ?? item?.cabecalho ?? "").join("\n");
    else continue;
    const locator = JSON.stringify([passage?.pagina ?? null, passage?.linha ?? null, passage?.documento ?? null]);
    const start = Number.isFinite(passage?.inicio) ? passage.inicio : null;
    if (buffer && previous && previous.locator === locator && start != null && previous.end === start) {
      buffer += value;
      previous.end = start + value.length;
    } else {
      flush();
      buffer = value;
      previous = { locator, end: start != null ? start + value.length : null };
    }
  }
  flush();
  return lines;
}

function parseProgramme(lines) {
  const blocks = [];
  let block = null;
  let current = null;
  let item = null;
  let continuing = false;
  const openBlock = () => {
    block = { modules: [], hasLesson: false, invalid: false };
    blocks.push(block);
    current = null;
    item = null;
    continuing = false;
  };
  const numbered = lines.map(raw => numberedLine(cleanNumberedLine(raw)));
  for (const [i, raw] of lines.entries()) {
    const trimmed = tidy(raw);
    if (!trimmed || /^(?:`{3,}|~{3,})/u.test(trimmed)) {
      continuing = false;
      continue;
    }
    let parsed = numbered[i];
    // A wrapped citation, date or quantity can also begin with digits.
    // An unpunctuated number within a lesson is a heading only when a
    // subordinate item confirms it.
    if (continuing && parsed && !parsed.child && /^\d+\s/u.test(cleanNumberedLine(raw))) {
      const next = numbered.slice(i + 1).find(entry => entry?.child);
      if (next?.header !== parsed.header) parsed = undefined;
    }
    if (parsed) {
      const { header, child, text } = parsed;
      if (!child) {
        if (!block) openBlock();
        const key = codeKey(header);
        if (block.modules.some(module => codeKey(module.codigo) === key)) {
          if (/^\d+$/u.test(key) && Number(key) === 1) openBlock();
          else block.invalid = true;
        }
        const module = { codigo: header, titulo: text, licoes: [] };
        block.modules.push(module);
        current = module;
        item = null;
        continuing = false;
        continue;
      }
      if (!block || !current) {
        if (!block) openBlock();
        block.invalid = true;
        item = null;
        continuing = false;
        continue;
      }
      const exactHeader = codeKey(header) === codeKey(current.codigo);
      const inheritedHeader = /\p{L}/u.test(codeKey(current.codigo)) &&
        !/\p{L}/u.test(codeKey(header)) && bareKey(header) === bareKey(current.codigo);
      if (!exactHeader && !inheritedHeader) {
        block.invalid = true;
        item = null;
        continuing = false;
        continue;
      }
      const code = (inheritedHeader ? current.codigo : header) + "." + child;
      if (current.licoes.some(lesson => codeKey(lesson.codigo) === codeKey(code))) {
        block.invalid = true;
        item = null;
        continuing = false;
        continue;
      }
      const lesson = { codigo: code, pauta: text };
      current.licoes.push(lesson);
      block.hasLesson = true;
      item = { target: lesson, field: "pauta" };
      continuing = true;
    } else if (continuing && item) {
      const marker = trimmed.replace(/^>\s*/u, "");
      const startsOtherBlock = /^(?:#{1,6}\s+|[-*+•]\s+|\(?\p{L}\)\s+|\p{L}[.)]\s+|[-*_]{3,}\s*$)/u.test(marker);
      if (/^[-–—]?\s*\d+\s*[-–—]?$/u.test(trimmed)) continue;
      if (startsOtherBlock) continuing = false;
      else item.target[item.field] = tidy(item.target[item.field] + " " + trimmed);
    } else {
      continuing = false;
    }
  }
  return blocks;
}

function programmeFromLines(lines) {
  const blocks = parseProgramme(lines).filter(block => block.hasLesson);
  if (!blocks.length) return;
  if (blocks.some(block => block.invalid)) return;
  const modules = blocks.flatMap(block => block.modules).filter(module => module.licoes.length);
  if (!modules.length) return;
  const qualifiedModules = new Set();
  const qualifiedLessons = new Set();
  for (const module of modules) {
    const key = codeKey(module.codigo);
    if (/\p{L}/u.test(key)) {
      if (qualifiedModules.has(key)) return;
      qualifiedModules.add(key);
    }
    for (const lesson of module.licoes) {
      const lessonCode = codeKey(lesson.codigo);
      if (/\p{L}/u.test(lessonCode)) {
        if (qualifiedLessons.has(lessonCode)) return;
        qualifiedLessons.add(lessonCode);
      }
    }
  }
  return modules.map(module => ({
    codigo: module.codigo, titulo: module.titulo,
    licoes: module.licoes.map(lesson => ({ codigo: lesson.codigo, pauta: lesson.pauta }))
  }));
}

function programmeCandidates(job) {
  const sources = [];
  if (typeof job?.request === "string" && job.request.trim()) sources.push(job.request.split(/\r\n?|\n/u));
  for (const doc of job?.analysis?.short ?? []) sources.push(documentLines(doc?.passagens));
  return sources.map(programmeFromLines).filter(Boolean);
}

const programmeSignature = programme => JSON.stringify(programme.map(module => [
  bareKey(module.codigo), fold(module.titulo),
  module.licoes.map(lesson => [bareKey(lesson.codigo), fold(lesson.pauta)])
]));

// Use explicit two-level identifiers only when one candidate matches the
// accepted count (or one unambiguous candidate supplies the numbered items).
// Neither the subject nor a fixed number of modules identifies a programme.
export function indexedProgramme(job) {
  if (job.programme?.length) return job.programme;
  const unique = new Map();
  for (const candidate of programmeCandidates(job)) {
    const signature = programmeSignature(candidate);
    if (!unique.has(signature) || candidate.every(module => /\p{L}/u.test(module.codigo))) unique.set(signature, candidate);
  }
  const candidates = [...unique.values()];
  if (!candidates.length) return;
  const count = programme => programme.reduce((sum, module) => sum + module.licoes.length, 0);
  if (job?.totalLessons) {
    const exact = candidates.filter(candidate => count(candidate) === job.totalLessons);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return;
    const possible = candidates.filter(candidate => count(candidate) <= job.totalLessons);
    if (possible.length === 1) return possible[0];
    return;
  }
  if (candidates.length === 1) return candidates[0];
}

// Work from the originals before they are divided into retrieval windows.
// In a conversation a later attachment can supply references for an
// already specified programme. A newly enumerated request supersedes it.
export function requestedProgramme(history, documents) {
  for (const message of [...history].reverse()) {
    if (message.role !== "user") continue;
    const programme = indexedProgramme({ request: message.text });
    if (programme) return programme;
  }
  return indexedProgramme({ analysis: { short: documents.map(doc => ({ passagens: doc.passages })) } });
}

// Match the freshly written outline once, then follow stable lesson IDs.
// A title (possibly shared by unrelated lessons) is never a lookup key.
export function bindReadings(readings, plan) {
  const saved = (plan?.curriculum?.modules ?? []).flatMap(module =>
    module.lessons.map(lesson => ({ module, lesson })));
  const matches = readings.map((reading, position) => {
    const found = reading.id ? saved.find(item => item.lesson.id === reading.id) : saved[position];
    const { module, lesson } = found ?? {};
    if (!lesson?.id || !samePhrase(module.title, reading.modulo) ||
        !samePhrase(lesson.title, reading.titulo) ||
        !samePhrase(lesson.objective, reading.objetivo) ||
        !reading.id && (reading.focos.length !== lesson.microsequences.length ||
          reading.focos.some((title, k) => !samePhrase(title, lesson.microsequences[k].title)))) {
      throw invalid("A lição salva diverge do planejamento de “" + reading.modulo + " / " + reading.titulo +
        "”. Confira o mapa antes de prosseguir.");
    }
    return { ...reading, id: lesson.id };
  });
  if (new Set(matches.map(item => item.id)).size !== matches.length) throw invalid("As lições salvas não são distintas.");
  return matches;
}

const splitPauta = pauta => {
  const text = String(pauta ?? "").trim();
  const match = /^([^:：]+?)\s*[:：]\s*(.+)$/u.exec(text);
  return match ? { tema: match[1].trim(), objetivo: match[2].trim() } : { tema: text, objetivo: null };
};

function programmeIndex(programme) {
  return programme.map((section, index) => ({
    section, index, key: codeKey(section.codigo), bare: bareKey(section.codigo),
    titulo: section.titulo, used: false,
    lessons: section.licoes.map((lesson, lessonIndex) => {
      const parsed = splitPauta(lesson.pauta);
      return { lesson, lessonIndex, key: codeKey(lesson.codigo), bare: bareKey(lesson.codigo),
        tema: parsed.tema, objetivo: parsed.objetivo, used: false };
    })
  }));
}

const lessonSimilarity = (outlineLesson, sourceLesson) => {
  let score = 0;
  if (related(outlineLesson.titulo, sourceLesson.tema)) score += 8;
  if (related(outlineLesson.titulo, sourceLesson.lesson.pauta)) score += 6;
  if (sourceLesson.objetivo && related(outlineLesson.objetivo, sourceLesson.objetivo)) score += 4;
  if (sourceLesson.objetivo && related(outlineLesson.objetivo, sourceLesson.tema)) score += 1;
  return score;
};

function validateModuleIdentity(outlineModule, source, allSources) {
  const own = related(outlineModule.titulo, source.titulo);
  const exactOwn = samePhrase(outlineModule.titulo, source.titulo);
  const other = allSources.find(candidate => candidate !== source &&
    (samePhrase(outlineModule.titulo, candidate.titulo) || related(outlineModule.titulo, candidate.titulo)));
  if (other && samePhrase(outlineModule.titulo, other.titulo) && !exactOwn) {
    throw invalid("O tema da área " + other.section.codigo + " foi deslocado para o código " + source.section.codigo + ". Preserve o tema de cada área da ementa.");
  }
  if (other && !own) {
    throw invalid("O tema da área " + other.section.codigo + " foi deslocado para o código " + source.section.codigo + ". Preserve o tema de cada área da ementa.");
  }
}

function lessonConflict(current, source, allLessons) {
  const ownTheme = source.tema;
  const ownObjective = source.objetivo;
  const ownPauta = source.lesson.pauta;
  const title = current.titulo;
  const objective = current.objetivo;
  const titleOwn = samePhrase(title, ownTheme) || samePhrase(title, ownPauta);
  if (ownObjective) {
    if ((samePhrase(title, ownObjective) || (phraseContains(title, ownObjective) && !phraseContains(title, ownTheme) && !titleOwn)) &&
        !samePhrase(title, ownTheme)) {
      return "O objetivo de " + source.lesson.codigo + " ocupou o lugar do tema. Preserve tema e objetivo de cada item da ementa.";
    }
    if (samePhrase(objective, ownTheme) && !samePhrase(objective, ownObjective)) {
      return "O tema de " + source.lesson.codigo + " ocupou o lugar do objetivo. Preserve tema e objetivo de cada item da ementa.";
    }
  }
  for (const other of allLessons) {
    if (other === source) continue;
    const otherTema = other.tema;
    const exactOther = samePhrase(title, otherTema) || samePhrase(title, other.lesson.pauta);
    const titleInOther = exactOther || (phraseContains(title, otherTema) && !phraseContains(title, ownTheme));
    if (titleInOther && !titleOwn) {
      return "O tema de " + other.lesson.codigo + " foi deslocado para o código " + source.lesson.codigo + ". Preserve o tema de cada item da ementa.";
    }
    if (ownObjective && samePhrase(objective, otherTema) &&
        !samePhrase(objective, ownObjective) && !samePhrase(objective, ownTheme)) {
      return "O tema de " + other.lesson.codigo + " foi deslocado para o objetivo de " + source.lesson.codigo + ".";
    }
    if (other.objetivo) {
      const objectiveOwnExact = ownObjective && samePhrase(objective, ownObjective);
      const objectiveOtherExact = samePhrase(objective, other.objetivo);
      if (objectiveOtherExact && !objectiveOwnExact) {
        return "O objetivo de " + other.lesson.codigo + " foi trocado com o de " + source.lesson.codigo + ". Preserve o objetivo de cada item da ementa.";
      }
      const objectiveOwn = ownObjective && (samePhrase(objective, ownObjective) || phraseContains(objective, ownObjective));
      const objectiveOther = samePhrase(objective, other.objetivo) ||
        (phraseContains(objective, other.objetivo) && !phraseContains(objective, ownObjective));
      if (objectiveOther && !objectiveOwn) {
        return "O objetivo de " + other.lesson.codigo + " foi trocado com o de " + source.lesson.codigo + ". Preserve o objetivo de cada item da ementa.";
      }
      const titleOtherObjective = samePhrase(title, other.objetivo) ||
        (phraseContains(title, other.objetivo) && !phraseContains(title, ownTheme));
      if (titleOtherObjective && !titleOwn) {
        return "O objetivo de " + other.lesson.codigo + " foi deslocado para o código " + source.lesson.codigo + ".";
      }
    }
  }
}

function checkedProgramme(outline, programme) {
  const sourceModules = programmeIndex(programme);
  const allSourceLessons = sourceModules.flatMap(source => source.lessons);
  const bareModuleCounts = new Map();
  for (const source of sourceModules) {
    bareModuleCounts.set(source.bare, (bareModuleCounts.get(source.bare) ?? 0) + 1);
    source.bareLessons = new Map();
    for (const lesson of source.lessons) {
      source.bareLessons.set(lesson.bare, (source.bareLessons.get(lesson.bare) ?? 0) + 1);
    }
  }
  const moduleCandidates = outlineModule => {
    const key = codeKey(outlineModule.codigo);
    if (!key) return sourceModules.filter(source => related(outlineModule.titulo, source.titulo));
    const exact = sourceModules.filter(source => source.key === key);
    if (exact.length) return exact;
    const bare = bareKey(outlineModule.codigo);
    if (key !== bare) {
      return sourceModules.filter(source => source.key === bare && related(outlineModule.titulo, source.titulo));
    }
    if (!/\p{L}/u.test(key) && bareModuleCounts.get(bare) === 1) {
      return sourceModules.filter(source => source.bare === bare);
    }
    return [];
  };
  const pairs = [];
  for (const [outlineIndex, outlineModule] of outline.modulos.entries()) {
    for (const source of moduleCandidates(outlineModule)) {
      const key = codeKey(outlineModule.codigo);
      let score = key && source.key === key ? 1000 : key ? 500 : 0;
      if (related(outlineModule.titulo, source.titulo)) score += 100;
      for (const outlineLesson of outlineModule.licoes) {
        const lessonCode = codeKey(outlineLesson.codigo);
        if (lessonCode) {
          if (source.lessons.some(item => item.key === lessonCode)) score += 10;
          else {
            const bare = bareKey(outlineLesson.codigo);
            if (!/\p{L}/u.test(lessonCode) && source.bareLessons.get(bare) === 1 &&
                source.lessons.some(item => item.bare === bare)) score += 8;
          }
        }
        for (const sourceLesson of source.lessons) score += lessonSimilarity(outlineLesson, sourceLesson);
      }
      pairs.push({ outlineIndex, source, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.outlineIndex - b.outlineIndex);
  const matched = new Map();
  for (const pair of pairs) {
    if (matched.has(pair.outlineIndex) || pair.source.used) continue;
    matched.set(pair.outlineIndex, pair.source);
    pair.source.used = true;
  }
  const missingModules = sourceModules.filter(source => !source.used);
  if (missingModules.length) {
    throw Object.assign(invalid("Faltam as áreas " + missingModules.map(source =>
      source.section.codigo + " (" + source.section.titulo + ")").join(", ") + " da ementa."), {
      missingModules: missingModules.map(source => ({ codigo: source.section.codigo, titulo: source.section.titulo }))
    });
  }
  for (const [outlineIndex, source] of matched) {
    validateModuleIdentity(outline.modulos[outlineIndex], source, sourceModules);
  }
  const rows = new Map();
  const missingItems = [];
  const missingCodes = [];
  const extraModuleCodes = new Set();
  const extraLessonCodes = new Set();
  const checkExtraLesson = lesson => {
    const key = codeKey(lesson.codigo);
    if (!key) return;
    const bare = bareKey(lesson.codigo);
    const belongsToSource = allSourceLessons.some(source => source.key === key) ||
      (!/\p{L}/u.test(key) && allSourceLessons.some(source => source.bare === bare));
    if (belongsToSource) {
      throw invalid("Cada código de lição pertence a uma única área. Reveja " + lesson.codigo + ".");
    }
    if (extraLessonCodes.has(key)) throw invalid("Código de lição duplicado na ementa: " + lesson.codigo + ".");
    extraLessonCodes.add(key);
  };
  for (const [outlineIndex, outlineModule] of outline.modulos.entries()) {
    const source = matched.get(outlineIndex);
    if (!source) {
      const key = codeKey(outlineModule.codigo);
      if (key) {
        if (sourceModules.some(item => item.key === key)) {
          throw invalid("A área de código " + outlineModule.codigo + " aparece mais de uma vez na ementa.");
        }
        if (extraModuleCodes.has(key)) throw invalid("Código de área duplicado na ementa: " + outlineModule.codigo + ".");
        extraModuleCodes.add(key);
      }
      for (const lesson of outlineModule.licoes) checkExtraLesson(lesson);
      continue;
    }
    for (const lesson of outlineModule.licoes) {
      const key = codeKey(lesson.codigo);
      if (!key) continue;
      const bare = bareKey(lesson.codigo);
      let target = source.lessons.find(item => item.key === key);
      if (!target && source.key === source.bare && key.split(".")[0] === codeKey(outlineModule.codigo)) {
        target = source.lessons.find(item => item.key === bare);
      }
      if (target && target.used) throw invalid("Código de lição duplicado na ementa: " + lesson.codigo + ".");
      if (!target && !/\p{L}/u.test(key) && source.bareLessons.get(bare) === 1) {
        const byBare = source.lessons.find(item => item.bare === bare);
        if (byBare) {
          if (byBare.used) throw invalid("Código de lição duplicado na ementa: " + lesson.codigo + ".");
          target = byBare;
        }
      }
      if (!target) {
        checkExtraLesson(lesson);
        continue;
      }
      target.used = true;
      rows.set(lesson, { conflict: lessonConflict(lesson, target, allSourceLessons),
        row: { area: source.section.titulo, ramo: source.index + 1,
          codigo: target.lesson.codigo, pauta: target.lesson.pauta } });
    }
    for (const sourceLesson of source.lessons) {
      if (sourceLesson.used) continue;
      missingItems.push({ sectionIndex: source.index, moduleIndex: outlineIndex, section: source.section,
        lessonIndex: sourceLesson.lessonIndex, item: sourceLesson.lesson });
      if (!missingCodes.includes(sourceLesson.lesson.codigo)) missingCodes.push(sourceLesson.lesson.codigo);
    }
  }
  if (missingItems.length) {
    const error = invalid("Faltam as lições " + missingCodes.join(", ") + ".");
    error.missing = missingCodes;
    error.missingItems = missingItems;
    throw error;
  }
  return rows;
}

export function acceptOutline(result, job, verified = new Set()) {
  const { publico, preRequisitos, modulos } = result;
  if (!nonempty(publico) || !list(preRequisitos) || !Array.isArray(modulos) || !modulos.length ||
      !modulos.every(module => titled(module) && Array.isArray(module.licoes) &&
        module.licoes.length && module.licoes.every(titled))) {
    throw invalid("Indique o público, os pré-requisitos e os módulos com lições. Dê um título e um objetivo a cada módulo e lição.");
  }
  const programme = indexedProgramme(job);
  const rows = programme && checkedProgramme(result, programme);
  const titles = lessons(result).map(item => item.titulo.trim());
  if (job.totalLessons != null && titles.length !== job.totalLessons) throw invalid("O plano aceito prevê " + job.totalLessons +
    " lições. A distribuição trouxe " + titles.length + ". Refaça a distribuição integral.");
  const repeated = modulos.some(module =>
    new Set(module.licoes.map(item => fold(item.titulo))).size !== module.licoes.length);
  if (repeated || job.reach?.titulos?.some(title => titles.filter(item => item === title).length !== 1)) {
    throw invalid("Mantenha os títulos solicitados. Identifique uma lição homônima pelo número global, sem trocar os títulos do programa.");
  }
  // A matching number and title do not establish that an objective belongs
  // here. Absence of shared terms calls for a semantic check, not rejection
  // of a paraphrase. Keep the untouched programme in every lesson.
  const doubts = [];
  const terms = value => fold(value).match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  for (const [item, { row, conflict }] of rows ?? []) {
    const { tema, objetivo } = splitPauta(row.pauta);
    const source = new Set(terms(objetivo || row.pauta));
    // A colon can introduce a list of requirements, not a verbatim objective.
    // A mention of the heading alone cannot prove or disprove alignment.
    const mentions = objetivo && phraseContains(item.objetivo, tema) && !fold(item.objetivo).includes(fold(objetivo));
    const unrelated = source.size > 1 && !terms(item.objetivo).some(term => source.has(term));
    if (conflict || (!verified.has(item) && (mentions || unrelated))) doubts.push({ item, row, conflict });
  }
  if (doubts.length) throw Object.assign(invalid(doubts[0].conflict ||
    "Confira o vínculo entre a pauta e o objetivo da lição."), { doubts });
  return { publico, preRequisitos, modulos: modulos.map(module => ({
    titulo: module.titulo.trim(), objetivo: module.objetivo,
    licoes: module.licoes.map(item => {
      const janelas = item.janelas ?? [];
      if (!Array.isArray(janelas) || janelas.some(n => !Number.isSafeInteger(n) || n < 1 ||
          job.analysis?.extracts && n > job.analysis.extracts.length)) {
        throw Object.assign(invalid("Em janelas use as posições de evidencias ou uma lista vazia."), { invalidWindows: true });
      }
      const row = rows?.get(item)?.row;
      return { titulo: item.titulo.trim(), objetivo: item.objetivo, janelas: [...new Set(janelas)],
        ...(row && { programa: row }) };
    })
  })) };
}

// Keep the proposed order across targeted checks. Only the fields used by
// planning belong in the working set, never the complete provider response.
function pendingDistribution(draft) {
  return { publico: draft.publico, preRequisitos: draft.preRequisitos,
    modulos: draft.modulos.map(({ codigo, titulo, objetivo, licoes }) => ({
      codigo, titulo, objetivo, licoes: licoes.map(({ codigo, titulo, objetivo, janelas }) =>
        ({ codigo, titulo, objetivo, janelas }))
    })) };
}

export async function resolveOutline(result, job, request, send, { checkpoint, reuse } = {}) {
  const verified = new Set();
  async function compare(item, row) {
    const input = { ...row, titulo: item.titulo, objetivo: item.objetivo };
    const check = async () => {
      const reply = await send({ etapa: "planejamento", proximoPasso: { operacao: "conferir_objetivo" },
        ...input, tarefa: "O título e a operação que o objetivo ensina pertencem à pauta deste ramo? Confira o objeto, as condições e a extensão. Mencionar o tema não basta. Aceite paráfrases que preservem o conteúdo. Responda {compativel:boolean,trecho,motivo} citando em trecho a passagem literal decisiva do objetivo." });
      if (typeof reply?.compativel !== "boolean" || !nonempty(reply.motivo) || !nonempty(reply.trecho) ||
          !item.objetivo.includes(reply.trecho) || reply.compativel && samePhrase(reply.trecho, splitPauta(row.pauta).tema)) {
        throw invalid("Confira a operação de “" + item.titulo + "” com uma citação literal do objetivo além do tema.");
      }
      return reply.compativel ? { ok: true } : { motivo: reply.motivo };
    };
    return reuse ? reuse("objetivo", input, check) : check();
  }

  const check = async draft => {
    try { return acceptOutline(draft, job, verified); }
    catch (error) {
      if (!error.doubts) throw error;
      if (checkpoint) await checkpoint(pendingDistribution(draft));
      for (const { item, row, conflict } of error.doubts) {
        const reason = conflict || (await compare(item, row)).motivo;
        if (reason) {
          const fix = await send({ etapa: "planejamento", proximoPasso: { operacao: "rever_licao" },
            ...row, titulo: item.titulo, objetivo: item.objetivo, motivo: reason,
            tarefa: "Corrija somente esta lição em {titulo,objetivo}. Preserve o tema e todo o alcance da pauta. Formule uma operação observável com seu objeto. Não troque de área, não copie apenas o tema." });
          if (!titled(fix)) throw invalid("Faltam título e objetivo da lição “" + item.titulo + "”.");
          const repaired = { ...item, titulo: fix.titulo.trim(), objetivo: fix.objetivo.trim() };
          Object.assign(item, repaired);
          // A revision of one item cannot change the identity of another or
          // introduce duplicate titles, even if a model would approve it.
          try { acceptOutline(draft, job, verified); }
          catch (problem) {
            if (!problem.doubts || problem.doubts.some(entry => entry.item === item && entry.conflict)) throw problem;
          }
          if (!(await compare(item, row)).ok) throw invalid("O objetivo revisto ainda diverge da pauta “" + row.pauta + "”.");
          if (checkpoint) await checkpoint(pendingDistribution(draft));
        }
        verified.add(item);
      }
      // Re-run structural and exact identity checks even after a positive judgment.
      return acceptOutline(draft, job, verified);
    }
  };
  let draft = structuredClone(result);
  let error;
  try {
    return await check(draft);
  } catch (caught) {
    error = caught;
  }
  if (error.missing && Array.isArray(error.missingItems)) {
    // Match each missing item by its branch and explicit code. Leave every
    // existing lesson, transversal and source window intact.
    const missing = [...error.missingItems]
      .sort((a, b) => a.sectionIndex - b.sectionIndex || a.lessonIndex - b.lessonIndex);
    for (const entry of missing) {
      const { section, item, moduleIndex, lessonIndex } = entry;
      const module = draft.modulos?.[moduleIndex];
      if (!module || !Array.isArray(module.licoes)) throw error;
      const answer = await send({ etapa: "planejamento", proximoPasso: { operacao: "completar_ementa" },
        pedido: job.request, area: section.titulo, item, evidencias: request.evidencias,
        tarefa: "Este item explícito da ementa não foi incluído. Proponha somente a lição ausente em {titulo,objetivo,janelas}. Preserve o alcance da pauta, com números de janelas de evidências pertinentes ou lista vazia." });
      if (!titled(answer)) throw error;
      const after = section.licoes.slice(lessonIndex + 1);
      const position = module.licoes.findIndex(other => {
        const key = codeKey(other.codigo);
        if (!key) return false;
        return after.some(later => key === codeKey(later.codigo) ||
          (!/\p{L}/u.test(key) && bareKey(other.codigo) === bareKey(later.codigo)));
      });
      module.licoes.splice(position < 0 ? module.licoes.length : position, 0, {
        codigo: item.codigo, titulo: answer.titulo, objetivo: answer.objetivo, janelas: answer.janelas
      });
    }
    try {
      return await check(draft);
    } catch (caught) {
      error = caught;
      if (!error.invalidWindows) throw error;
    }
  }
  const windows = request.evidencias;
  if (!error.invalidWindows || !job.analysis?.extracts?.length || !Array.isArray(windows) ||
      windows.length !== job.analysis.extracts.length || !windows.every((v, i) => v.janela === i + 1)) throw error;
  for (const item of lessons(draft)) {
    if (item.janelas == null || Array.isArray(item.janelas) &&
        item.janelas.every(n => Number.isSafeInteger(n) && n >= 1 && n <= windows.length)) continue;
    const { janelas } = await send({ etapa: "planejamento", proximoPasso: { operacao: "rever_janelas" },
      licao: item, evidencias: windows, tarefa: "A seleção contém referência inválida. Releia a finalidade desta lição e devolva somente {janelas:[...]}. " +
        "Use os valores de janela das evidências pertinentes, números inteiros de 1 a " + windows.length +
        ". Não use números de página, capítulo ou documento. Se nenhuma servir, devolva a lista vazia." });
    if (!Array.isArray(janelas)) throw error;
    item.janelas = janelas;
  }
  return check(draft);
}

export function nextLesson(draft) {
  const sequence = lessons(draft);
  const next = sequence.findIndex(item => !item.microssequencias);
  if (next < 0) return;
  return { numero: next + 1, total: sequence.length, atual: sequence[next],
    percurso: sequence.map(item => item.titulo),
    anteriores: sequence.slice(0, next).flatMap(item => item.microssequencias.map(focus => focus.titulo)) };
}

export function developLesson(draft, result, sources) {
  const lesson = nextLesson(draft);
  if (result.licao !== lesson.atual.titulo) {
    throw invalid("Desenvolva somente a lição “" + lesson.atual.titulo + "”. Repita o seu título exato em licao.");
  }
  const known = new Set(lesson.anteriores);
  if (!result.microssequencias?.length || !Array.isArray(result.microssequencias)) {
    throw invalid("Faltam as microssequências desta lição.");
  }
  const focuses = result.microssequencias.map(item => {
    const chapter = item?.explicacao;
    if (titled(item) && known.has(item.titulo.trim())) {
      throw invalid("O foco “" + item.titulo + "” já existe. Use dependencias, sem repetir o ensino anterior.");
    }
    if (!titled(item) || !list(item.cobertura) || !item.cobertura.length ||
        !list(item.dependencias) || !nonempty(chapter?.proposito) || !list(chapter.pressupostos) ||
        !list(chapter.relacoes) || !Array.isArray(chapter.fontesPrevistas)) {
      throw invalid("Cada foco da lição precisa de título distinto, objetivo, cobertura, dependências e plano da explicação completos.");
    }
    const dependencies = item.dependencias.map(name => {
      const ref = /^#([1-9]\d*)$/u.exec(name);
      const resolved = ref ? lesson.anteriores[Number(ref[1]) - 1] : name;
      if (!known.has(resolved)) {
        throw invalid("A dependência “" + name + "” não é um foco já ensinado. Use apenas referências de anteriores. " +
          "Se a base pertence a uma lição futura, desenvolva a premissa necessária antes do uso nesta lição.");
      }
      return resolved;
    });
    const names = chapter.fontesPrevistas.map(ref => {
      const source = Number.isSafeInteger(ref) ? sources[ref - 1] : sources.find(entry => entry.title === ref);
      if (!source) throw invalid("Confira a posição ou o título da obra na biblioteca.");
      return source.title;
    });
    const titulo = item.titulo.trim();
    known.add(titulo);
    return { titulo, objetivo: item.objetivo, cobertura: [...new Set(item.cobertura)],
      dependencias: [...new Set(dependencies)], explicacao: { proposito: chapter.proposito,
        pressupostos: chapter.pressupostos, relacoes: chapter.relacoes, fontesPrevistas: [...new Set(names)] } };
  });
  // Commit this lesson only after validating its entire sequence.
  lesson.atual.microssequencias = focuses;
}

// The map contract limits the number of scope statements per write. Merge
// only obligations with the *same* set of targets. Each original statement
// survives verbatim and no dependency, lesson or coverage edge is discarded.
function packCoverage(focuses, limit) {
  const targets = new Map();
  for (const [i, focus] of focuses.entries()) {
    for (const statement of focus.cobertura) {
      if (!targets.has(statement)) targets.set(statement, []);
      targets.get(statement).push(i);
    }
  }
  if (targets.size <= limit.maxItems) return;
  const groups = new Map();
  for (const [statement, ids] of targets) {
    const key = ids.join(",");
    if (!groups.has(key)) groups.set(key, { ids, lines: [] });
    const lines = groups.get(key).lines;
    const joined = lines.length ? lines.at(-1) + "\n" + statement : "";
    if (joined && joined.length <= limit.items.maxLength && !targets.has(joined)) lines[lines.length - 1] = joined;
    else lines.push(statement);
  }
  const packed = focuses.map(() => []);
  const labels = new Set();
  for (const { ids, lines } of groups.values()) {
    for (const line of lines) {
      if (labels.has(line)) return;
      labels.add(line);
    }
    for (const id of ids) packed[id].push(...lines);
  }
  for (const [i, focus] of focuses.entries()) focus.cobertura = packed[i];
}

export function finishPlan(draft, limit) {
  if (nextLesson(draft)) throw invalid("Complete as lições que ainda não têm focos.");
  const modulos = draft.modulos.map(module => ({ ...module,
    licoes: module.licoes.map(({ titulo, objetivo, microssequencias }) => ({ titulo, objetivo,
      microssequencias: microssequencias.map(item => ({ ...item })) })) }));
  const focuses = lessons({ modulos }).flatMap(lesson => lesson.microssequencias);
  if (limit?.items?.maxLength) packCoverage(focuses, limit);
  const coverage = [...new Set(focuses.flatMap(item => item.cobertura))];
  // The database also aggregates scope statements in a single 8000-character
  // field. Keep the syllabus as that index, and every finer-grained objective
  // in the explanation plan of exactly the focus that must develop it.
  const fits = items => items.length <= (limit?.maxItems ?? 256) && items.join("\n").length <= 8000;
  if (limit && !fits(coverage)) {
    const original = lessons(draft);
    const groups = original.map(item => item.programa?.pauta ?? item.objetivo);
    const programme = [...new Set(groups)];
    if (fits(programme) && programme.length === groups.length &&
        focuses.every(focus => focus.explicacao.relacoes.length + focus.cobertura.length <= 64)) {
      for (const [n, lesson] of lessons({ modulos }).entries()) {
        for (const [k, focus] of lesson.microssequencias.entries()) {
          const specific = original[n].microssequencias[k].cobertura;
          const relations = [...new Set([...focus.explicacao.relacoes, ...specific])];
          if (relations.length > 64) throw invalid("Redistribua a cobertura e as relações deste foco.");
          focus.explicacao = { ...focus.explicacao, relacoes: relations };
          focus.cobertura = [groups[n]];
        }
      }
      return { ...draft, modulos, itensDeEscopo: programme };
    }
  }
  return { ...draft, modulos, itensDeEscopo: coverage };
}

export const FOCUS_SCOPE = "Leia cada divisão pelo que ela entrega ao aluno. Um foco tem uma conclusão própria, um capítulo que a ensina e uma situação em que se pode exercitá-la por inteiro. Quando várias condições são necessárias para a mesma conclusão, mantenha-as juntas nesse foco. Uma lista de passos ou de unidades do percurso orienta a sequência interna dessa aprendizagem. Não crie um capítulo para cada passo. Abra outro foco quando houver outra competência a ensinar e verificar separadamente. Dê às dependências o título da competência anterior de que de fato se precisa. Respeite a divisão expressamente solicitada. ";

export function planRequest(job, context, lesson) {
  // The decision to produce one lesson does not narrow the curriculum.
  // At this stage the accepted objective, short originals and the author's
  // selected source windows take precedence over a book about another topic.
  const programme = !lesson && indexedProgramme(job);
  const input = { etapa: "planejamento", proximoPasso: { operacao: lesson ? "licao" : "distribuir" },
    ...(lesson ? { publico: job.outline.publico, preRequisitos: job.outline.preRequisitos } :
      { pedido: job.request, mandato: job.mandate, exemplosParaConferir: job.examples, totalLicoes: job.totalLessons, alcanceDaProducaoPosterior: job.reach }),
    biblioteca: context.biblioteca.map(({ numero, titulo, citacao }) => ({ numero, titulo, citacao })),
    ...(programme && { programa: programme }),
    ...(job.analysis?.short?.length && { documentos: job.analysis.short }),
    evidencias: context.evidencias.flatMap((item, n) => {
      if (lesson && !lesson.atual.janelas?.includes(n + 1)) return [];
      if (programme) return [{ janela: n + 1, documento: item.documento, inicio: item.inicio, fim: item.fim,
        passagens: item.citacoes?.map(entry => entry.trecho) }];
      return [item.resumo ? { janela: n + 1, documento: item.documento, inicio: item.inicio, fim: item.fim, resumo: item.resumo } :
        { ...item, janela: n + 1 }];
    }),
    guias: context.guias, licao: lesson && { numero: lesson.numero, total: lesson.total, atual: lesson.atual,
      anteriores: lesson.anteriores.map((titulo, n) => ({ referencia: "#" + (n + 1), titulo })) } };
  input.tarefa = programme ?
    "O programa enumerado corresponde à extensão aceita. Preserve cada área como módulo e cada código de lição na sua área, uma vez. Quando dois blocos repetirem a numeração, mantenha cada área como ramo próprio, com o seu título e as suas lições, sem trocar temas ou objetivos entre códigos. Conserve texto livre, transversais e itens complementares sem atribuí-los a códigos da ementa. Ordene pelas bases necessárias antes de aplicar conceitos. A prioridade de produção não determina a ordem de ensino. Não transforme instruções administrativas nem a produção posterior em lições. Pode reordenar, sem fundir ou dividir itens. Mantenha os títulos solicitados em alcanceDaProducaoPosterior. Responda {publico,preRequisitos:[...],modulos:[{codigo,titulo,objetivo,licoes:[{codigo,titulo,objetivo,janelas:[...]}]}]}. Em janelas indique números das evidências pertinentes para o planejamento de cada lição. Preserve as condições das retificações." :
    !lesson ?
    "Distribua o currículo completo. Preserve as áreas, lições, títulos expressos e finalidades. Escolha a ordem pelas dependências. Mesmo com prazo curto, priorize sem eliminar assuntos. Entregue só {publico,preRequisitos:[...],modulos:[{titulo,objetivo,licoes:[{titulo,objetivo,janelas:[...]}]}]}. Em cada lição indique em janelas os números das evidências relevantes, inclusive exceções e retificações. Os documentos curtos estarão sempre disponíveis. Separe a produção pedida para depois. A próxima etapa desenvolverá cada lição na ordem." :
    "Planeje apenas “" + lesson.atual.titulo + "” para atingir este objetivo: " + lesson.atual.objetivo + ". Não desenvolva outra lição do programa. " + FOCUS_SCOPE + "Cada foco reúne conceito, exemplo e prática da mesma operação. Ensine as bases ausentes antes de usá-las. Considere os limites da bibliografia e diferencie programa de ensino técnico. Retorne {licao:\"" + lesson.atual.titulo + "\",microssequencias:[{titulo,objetivo,cobertura:[...],dependencias:[...],explicacao:{proposito,pressupostos:[...],relacoes:[...],fontesPrevistas:[...]}}]}. Declare em cobertura o que será aprendido, reunindo as condições de uma mesma competência no mesmo enunciado. Em dependencias use somente as referências # de anteriores ou o título exato de um foco que acabou de desenvolver nesta mesma lição. Nunca use títulos de lições. Inclua o ensino de toda base necessária que ainda não foi tratada. Se não houver dependência use uma lista vazia. Em fontesPrevistas use números da biblioteca. Use lista vazia se faltar obra pertinente.";
  if (lesson && job.scope === "producao" && job.reach?.tipo === "licoes") {
    const selected = (title, number) => job.reach.titulos?.includes(title) || job.reach.numeros?.includes(number) || false;
    if (selected(lesson.atual.titulo, lesson.numero)) {
      const prior = lessons(job.outline).slice(0, lesson.numero - 1).flatMap((item, i) =>
        item.microssequencias.map(() => selected(item.titulo, i + 1)));
      input.licao.anteriores.forEach((item, i) => { item.producaoPrevista = prior[i]; });
      input.tarefa += " Esta lição será produzida agora. Um foco anterior com producaoPrevista falsa está apenas planejado e ainda não poderá ser estudado. Para cada base necessária, verifique o conhecimento de entrada. Ensine nesta lição as premissas que faltam antes de usá-las, sem tomar para ela o programa das demais. Se uma dependência anterior for indispensável, preserve o vínculo mesmo que seja preciso aguardar sua produção. Não omita uma base para viabilizar a entrega.";
    }
  }
  return input;
}
