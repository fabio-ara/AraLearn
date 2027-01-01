import { COURSE_SOURCE_MAX_OCCURRENCES, courseSourceOccurrenceResolves, locateCourseSourceOccurrenceTargets, listCourseSourceOccurrenceTargets } from "../domain/courseSourceOccurrences.js";

const roles = { technical_conceptual: "tecnica_conceitual", curricular_scope: "escopo_curricular",
  assessment_evidence: "evidencia_de_avaliacao", recommended_reading: "leitura_complementar" };
const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });

// A citation keeps its original leaf. The public request uses the position
// among matching leaves, not the position in the whole resource.
function locatePart(targets, field, occurrence) {
  const { trecho: quote, prefixo: prefix = null, sufixo: suffix = null } = occurrence;
  const matches = locateCourseSourceOccurrenceTargets(targets, { ...field, quote, prefix, suffix });
  const selected = matches.findIndex(item => item.path === field.path && item.matches === 1);
  if (selected < 0) throw invalid("Localize uma passagem ativa e um trecho inequívoco no campo corrigido.");
  if (matches.length > 1) occurrence.alvo = selected + 1;
  return occurrence;
}

function sameOccurrence(a, b) {
  return a.lugar === b.lugar && a.recurso === b.recurso && a.trecho === b.trecho &&
    a.alvo === b.alvo && a.prefixo === b.prefixo && a.sufixo === b.sufixo;
}

// The model chose a numbered sentence. Reconstruct that occurrence only,
// even if a different sentence has identical text.
function sentenceContext(text, sentences, number) {
  const quote = sentences[number - 1];
  if (!quote || text.indexOf(quote) === text.lastIndexOf(quote)) return {};
  let end = 0;
  for (const sentence of sentences.slice(0, number)) {
    const start = text.indexOf(sentence, end);
    if (start < 0) throw invalid("A passagem escolhida não pertence mais ao campo corrigido.");
    end = start + sentence.length;
  }
  const prefixo = [...text.slice(0, end - quote.length)].slice(-500).join("");
  const sufixo = [...text.slice(end)].slice(0, 500).join("");
  return { ...(prefixo && { prefixo }), ...(sufixo && { sufixo }) };
}

// An inserted block can take a positional ID from a paragraph that moved.
// Resolve the paragraph by surviving, unique citations in the same slot.
// This identifies a leaf only. Edited statements still need fresh support.
function movedParagraph(ref, links, before, content, targets) {
  if (!before || !["content", "feedback"].includes(ref.slot) || ref.path !== "text") return;
  const old = before[ref.slot] ?? [], blocks = content[ref.slot] ?? [];
  const paragraph = item => item.package === "aralearn.resource.paragraph";
  const prior = old.find(item => item.id === ref.resourceId);
  if (!prior || !paragraph(prior) || blocks.length <= old.length ||
      blocks.some(item => item.id === prior.id && paragraph(item))) return;
  const priorTargets = listCourseSourceOccurrenceTargets(before);
  const candidates = (items, all, cite) => items.filter(item => paragraph(item) &&
    courseSourceOccurrenceResolves(all, { ...cite, resourceId: item.id }));
  const matches = new Set();
  for (const link of links) for (const cite of link.occurrences) {
    if (cite.slot !== ref.slot || cite.path !== ref.path || cite.resourceId !== ref.resourceId) continue;
    const previous = candidates(old, priorTargets, cite);
    if (previous.length !== 1 || previous[0] !== prior) continue;
    for (const item of candidates(blocks, targets, cite)) matches.add(item.id);
  }
  if (matches.size !== 1) return;
  const [id] = matches;
  if (!id || old.some(item => item.id === id)) return;
  return { ...ref, resourceId: id };
}

// A factual error may be part of the old quotation itself. A text amendment
// keeps component identities. Never transfer its source to another field or
// infer that the corrected statement still has support.
export async function relocateRepair(change, links, load, send, before, reuse = (_name, _data, run) => run()) {
  if (!links?.length) return;
  const targets = listCourseSourceOccurrenceTargets(change.conteudo);
  const edited = before && changedFields(before, targets);
  // A pending link without a location concerns the whole target. Proof
  // about the changed paragraph alone cannot settle it.
  const pendingWork = !change.fontes && links.length === 1 && links[0].relation === "needs_verification" &&
    links[0].roles.length === 1 && links[0].roles[0] === "technical_conceptual" &&
    !links[0].anchors.length && !links[0].occurrences.length && Boolean(edited?.length);
  const changed = pendingWork ? targets : edited;
  const intact = links.every(link => link.occurrences.every(ref => courseSourceOccurrenceResolves(targets, ref)));
  if (!changed?.length && (change.fontes || intact)) return;
  const passages = [];
  const seen = new Set();
  const next = [];
  const pending = new Map();
  for (const link of links) {
    const source = await load(link.sourceId);
    if (!source || source.sourceId !== link.sourceId) throw invalid("A obra mudou. Confira o vínculo salvo.");
    const anchors = link.anchors.map(ref => source.anchors.find(item => item.anchorId === ref.anchorId));
    const papeis = link.roles.map(role => roles[role]);
    if (changed?.length && papeis.includes("tecnica_conceitual")) {
      for (const anchor of source.anchors) {
        const text = anchor.selector?.exact ?? anchor.verificationExcerpt;
        if (anchor.status !== "active" || anchor.needsReverification || !anchor.humanLocator || !text?.trim()) continue;
        const id = JSON.stringify([source.sourceId, anchor.humanLocator, text]);
        if (seen.has(id)) continue;
        seen.add(id);
        passages.push({ fonte: source.numero, obra: source.title,
          local: anchor.humanLocator, trecho: text });
      }
    }
    if (anchors.some(item => item?.status !== "active" || item.needsReverification || !item.humanLocator) ||
        papeis.some(role => !role)) throw invalid("Confira novamente as âncoras e a função da obra antes de mudar a citação.");
    const ocorrencias = [];
    for (const original of link.occurrences) {
      const ref = movedParagraph(original, links, before, change.conteudo, targets) ?? original;
      const fields = targets.filter(item => item.slot === ref.slot && item.resourceId === ref.resourceId && item.path === ref.path);
      const blocks = ref.slot === "response" ? [change.conteudo.response] : change.conteudo[ref.slot];
      const recurso = blocks?.findIndex(item => item?.id === ref.resourceId) + 1;
      if (fields.length !== 1 || !recurso) throw invalid("O campo citado mudou. Confira o recurso e refaça os vínculos completos.");
      const lugar = { content: "conteudo", response: "resposta", feedback: "feedback" }[ref.slot];
      const occurrence = { lugar, recurso, trecho: ref.quote };
      ocorrencias.push(occurrence);
      if (courseSourceOccurrenceResolves(targets, ref)) {
        if (ref.prefix != null) occurrence.prefixo = ref.prefix;
        if (ref.suffix != null) occurrence.sufixo = ref.suffix;
        locatePart(targets, fields[0], occurrence);
        continue;
      }
      const field = fields[0];
      const key = JSON.stringify([field.slot, field.resourceId, field.path, link.sourceId,
        link.relation, link.roles, link.anchors]);
      if (!pending.has(key)) pending.set(key, { field, group: [] });
      pending.get(key).group.push({ ref, occurrence, link: next.length, obra: source.title, fonte: source.numero,
        passagens: anchors.map(item => item.selector?.exact ?? item.verificationExcerpt) });
    }
    next.push({ fonte: source.numero, relacao: link.relation, papeis,
      ancoras: anchors.map(item => item.humanLocator), ocorrencias });
  }
  const base = structuredClone(change.fontes ?? next);
  // A single request can verify all the technical claims in a changed
  // field. Never infer support from another field, role or work.
  const technical = link => link.relacao === "supported_by" && link.papeis.length === 1 &&
    link.papeis[0] === "tecnica_conceitual";
  const displaced = new Map();
  if (!change.fontes) for (const { field, group } of pending.values()) {
    for (const { ref, link: index } of group) {
      const link = next[index];
      if (!technical(link)) continue;
      if (!displaced.has(field)) displaced.set(field, []);
      displaced.get(field).push({ fonte: link.fonte, locais: link.ancoras, anterior: ref.quote });
    }
  }
  const retired = new Set();
  let approved;
  if (changed?.length) {
    approved = await reuse("fundamentar", [change.unidade, change.conteudo, changed, passages, base, changed.map(f => displaced.get(f)), pendingWork], async () => {
      const amended = structuredClone(base);
      const decisions = await checkNewClaims(change.conteudo, changed, targets, passages, amended, send, displaced, pendingWork);
      return { amended, decisions };
    });
  }
  for (const { field, group } of pending.values()) {
    const [prior] = group;
    const link = next[prior.link];
    if (approved && !change.fontes && technical(link) && approved.decisions.some(item =>
        changed[item.field] === field && (group.length === 1 && item.link === prior.link ||
          item.reviewed && technical(approved.amended[item.link]) && approved.amended[item.link].fonte === link.fonte))) {
      for (const item of group) {
        const original = next[item.link];
        original.ocorrencias.splice(original.ocorrencias.indexOf(item.occurrence), 1);
        retired.add(item.link);
      }
      continue;
    }
    const query = relocationRequest(field.text, group, change.conteudo.content?.map(item => item.data));
    const quotes = await reuse("relocalizar", [change.unidade, field, query, group.map(item => item.ref)], async () => {
      let response = await send(query);
      if (response.pendencia) throw invalid(response.pendencia);
      if (group.length === 1 && response.numero == null && response.trecho == null &&
          (response.vinculo || response.vinculos || response.relocalizacao || response.escolhas)) {
        response = await send({ ...query, recusa: "Devolva uma única escolha no objeto principal. Não use listas nem objetos aninhados. Se a regra anterior não tiver fundamento neste campo, devolva pendencia." });
        if (response.pendencia) throw invalid(response.pendencia);
      }
      const answers = group.length === 1 ? [response] : response.escolhas;
      if (!Array.isArray(answers) || answers.length !== group.length) throw invalid("Confira cada vínculo da passagem corrigida.");
      return answers.map((answer, i) => {
        const quote = Number.isSafeInteger(answer?.numero) && answer.trecho == null ? query.frases[answer.numero - 1]?.texto :
          answer?.numero == null ? answer?.trecho : undefined;
        const selected = Number.isSafeInteger(answer?.passagem) && query.originais?.[answer.passagem - 1];
        const support = answer?.apoio ?? selected?.texto;
        if (answer?.pendencia || group.length > 1 && (answer?.vinculo !== i + 1 ||
            answer?.passagem != null && (!selected || !selected.texto.includes(support)) ||
            typeof support !== "string" || !support.trim() ||
            !group[i].passagens.some(text => text?.includes(support))) || !answer?.motivo?.trim?.() ||
            typeof quote !== "string" || !quote.trim() ||
            !courseSourceOccurrenceResolves(targets, { ...group[i].ref, quote, prefix: null, suffix: null })) {
          throw invalid(answer?.pendencia || "Localize uma única passagem fundamentada no campo corrigido e confira a obra.");
        }
        return quote;
      });
    });
    quotes.forEach((quote, i) => {
      group[i].occurrence.trecho = quote;
      locatePart(targets, field, group[i].occurrence);
    });
  }
  if (approved) {
    const { amended } = approved;
    if (!change.fontes) {
      for (const [i, link] of next.entries()) {
        const additions = amended[i].ocorrencias.slice(base[i].ocorrencias.length);
        amended[i].ocorrencias = [...link.ocorrencias];
        for (const extra of additions) {
          if (!link.ocorrencias.some(old => sameOccurrence(old, extra))) amended[i].ocorrencias.push(extra);
        }
      }
      if (intact && JSON.stringify(amended) === JSON.stringify(next)) return;
    }
    // The limit is per link, not per screen. Keep every located passage
    // with the same source, roles and anchors, in order.
    const extra = [];
    const same = (left, right) => left.fonte === right.fonte && left.relacao === right.relacao &&
      JSON.stringify([...left.ancoras].sort()) === JSON.stringify([...right.ancoras].sort());
    const original = !change.fontes;
    // On the next amendment, fill the free positions of earlier continuations
    // before creating a link. Never move a surviving saved occurrence.
    if (original) for (const item of amended) {
      if (item.ocorrencias.length <= COURSE_SOURCE_MAX_OCCURRENCES) continue;
      for (const other of amended) {
        if (item === other || other.ocorrencias.length >= COURSE_SOURCE_MAX_OCCURRENCES ||
            !same(item, other) || JSON.stringify(item.papeis) !== JSON.stringify(other.papeis)) continue;
        const additions = item.ocorrencias.slice(COURSE_SOURCE_MAX_OCCURRENCES);
        for (const extra of additions) {
          if (other.ocorrencias.length >= COURSE_SOURCE_MAX_OCCURRENCES) break;
          if (!other.ocorrencias.some(old => sameOccurrence(old, extra))) other.ocorrencias.push(extra);
          item.ocorrencias.splice(item.ocorrencias.indexOf(extra), 1);
        }
        if (item.ocorrencias.length <= COURSE_SOURCE_MAX_OCCURRENCES) break;
      }
    }
    const resolved = pendingWork && amended.length === 2 && technical(amended[1]) &&
      amended[1].fonte === next[0].fonte && approved.decisions.some(item => item.link === 1);
    if (resolved) retired.add(0);
    change.fontes = amended.map((link, index) => {
      const overflow = link.ocorrencias?.length > COURSE_SOURCE_MAX_OCCURRENCES;
      const select = original && index < next.length &&
        (overflow || next.some((prior, i) => i !== index && same(prior, link)));
      const replacesPending = resolved && index === 1;
      if (!select && !overflow && !replacesPending) return link;
      const { vinculo, ...attributes } = link;
      for (let i = COURSE_SOURCE_MAX_OCCURRENCES; i < link.ocorrencias.length; i += COURSE_SOURCE_MAX_OCCURRENCES) {
        extra.push({ ...attributes, ocorrencias: link.ocorrencias.slice(i, i + COURSE_SOURCE_MAX_OCCURRENCES) });
      }
      return { ...attributes, vinculo: replacesPending ? 1 : select ? index + 1 : vinculo,
        ocorrencias: link.ocorrencias.slice(0, COURSE_SOURCE_MAX_OCCURRENCES) };
    }).filter((link, index) => !retired.has(index) || link.ocorrencias.length).concat(extra);
  } else change.fontes = next;
}

// One field may carry several different source links. Present its context
// once, but never carry a decision from one anchor to another.
export function relocationRequest(text, group, exemplo) {
  const frases = text.split(/(?<=[.!?])\s+|(?<=;)\s+(?=\(?\d+\))|\n+/u).map(s => s.trim())
    .filter(part => part && part.length <= 4000 && text.indexOf(part) === text.lastIndexOf(part))
    .map((texto, i) => ({ numero: i + 1, texto }));
  const { obra, fonte, passagens } = group[0];
  const originais = passagens.flatMap(item => item?.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])|\n{2,}/u) ?? [])
    .map(part => part.trim()).filter(Boolean).map((texto, i) => ({ passagem: i + 1, texto }));
  const vinculos = group.map(({ ref }, i) => ({ vinculo: i + 1, anterior: ref.quote }));
  return { etapa: "producao", proximoPasso: { operacao: "relocalizar" },
    campoCorrigido: text, exemplo, frases, obra, fonte, ...(group.length > 1 ? { vinculos, originais } : { passagens, ...vinculos[0] }),
    tarefa: "Confira separadamente se cada passagem da obra ainda sustenta a afirmação corrigida. Distinga regra e exemplo criado. Para cada vínculo escolha o número da frase de campoCorrigido que aplica a regra ou copie em trecho o fragmento literal inequívoco que ela sustenta. Não atribua à fonte dados criados. " +
      (group.length === 1 ? "Há UM vínculo. Selecione só a afirmação mais representativa que ele fundamenta. O restante será avaliado à parte. Retorne diretamente {numero,motivo} ou {trecho,motivo}, sem lista." :
        "Retorne {escolhas:[{vinculo,numero,passagem,motivo}]} na ordem de vinculos. Para cada relação, indique em passagem o número inteiro do trecho da obra em originais que autoriza a relação. Em numero use o número da frase da aula em frases. Não transcreva o original. Para apoio parcial use trecho em vez de numero.") +
      " Se faltar apoio, devolva apenas {pendencia} com o motivo." };
}

// Moving a whole field retains its text. Consume matches once so a repeated
// field cannot conceal a new statement, even in an individual option.
function changedFields(before, targets) {
  const previous = listCourseSourceOccurrenceTargets(before);
  return targets.filter(item => {
    const index = previous.findIndex(old => old.slot === item.slot && old.resourceId === item.resourceId &&
      old.text === item.text && old.path.replace(/\d+/gu, "#") === item.path.replace(/\d+/gu, "#"));
    if (index < 0) return true;
    previous.splice(index, 1);
    return false;
  });
}

// The field number belongs to this exact screen, including any repeated
// text. Keep a partial answer only when it is an ordered subset. Never
// turn a negative decision into a missing field or renumber the evidence.
async function completeClaims(query, send) {
  const incomplete = () => Object.assign(invalid("Confira o fundamento de cada campo alterado na emenda."), { checkOnly: true });
  const rows = new Map();
  let pending = query.campos;
  while (pending.length) {
    const answer = await send(rows.size ? { ...query, campos: pending,
      tarefa: query.tarefa + " Complete só os campos que faltaram. Preserve a numeração original de campo, frase e passagem. Inclua também os campos sem afirmações técnicas, justificando apoios vazio." } : query);
    if (answer.pendencia) throw invalid(answer.pendencia);
    if (!Array.isArray(answer.campos) || !answer.campos.length) throw incomplete();
    let last = -1;
    for (const row of answer.campos) {
      const at = pending.findIndex(field => field.campo === row?.campo);
      if (row?.pendencia) throw invalid(row.pendencia);
      if (at <= last || !row.motivo?.trim?.() || !Array.isArray(row.apoios)) throw incomplete();
      const unsupported = row.apoios.find(item => item?.pendencia);
      if (unsupported) throw invalid("Confira a afirmação em “" + pending[at].rotulo + "”. " + String(unsupported.pendencia).slice(0, 400));
      last = at;
      rows.set(row.campo, row);
    }
    pending = pending.filter(field => !rows.has(field.campo));
  }
  return query.campos.map(field => rows.get(field.campo));
}

async function checkNewClaims(content, fields, targets, passages, links, send, displaced, pendingWork) {
  // Keep a numbered clause addressable even when the list is one sentence.
  const sentences = fields.map(field => field.text.split(/(?<=[.!?])\s+|(?<=;)\s+(?=\(?\d+\))|\n+/u)
    .map(text => text.trim()).filter(Boolean));
  const rows = await completeClaims({ etapa: "revisao", proximoPasso: { operacao: "fundamentar_emenda" },
    campos: fields.map(({ slot, label, text }, i) => ({ campo: i + 1, lugar: slot, rotulo: label, texto: text,
      ...(displaced.has(fields[i]) && { anteriores: displaced.get(fields[i]) }),
      frases: sentences[i].map((texto, j) => ({ frase: j + 1, texto })) })),
    passagens: passages.map((entry, i) => ({ ...entry, numero: i + 1 })),
    tarefa: (pendingWork ? "Para cada campo da tela inteira, inclusive os que não mudaram" : "Para cada campo alterado") +
      ", examine as afirmações que dependem de fonte, inclusive novas condições em comentários. Uma alternativa errada não é afirmação do autor. Não atribua os valores de exemplos à fonte. Responda {campos:[{campo,motivo,apoios:[{frase,passagem}]}]} em ordem. Cada apoio selecionado vincula a passagem como fundamento técnico da afirmação, mesmo se antes a obra apenas orientava o exemplo. Para cada regra indique em frase o número da frase dentro desse campo da aula e em passagem o número da passagem da obra que a sustenta. Use apenas os índices de frases e passagens fornecidos. Se a mudança é apenas editorial ou não há afirmação factual, justifique e use apoios vazio. Se uma afirmação não tem apoio, devolva {pendencia} explicando a lacuna." +
      (displaced.size ? " Onde houver anteriores, também examine cada citação deslocada. Refaça a fundamentação do campo inteiro na obra indicada. Não force uma passagem antiga se ela não sustenta a nova afirmação. Inclua revisou:true nesse campo apenas se conferiu todas as anteriores e apoios contém a fundamentação completa do novo texto, incluindo as ressalvas que continuam valendo." : "") }, send);
  const decisions = [];
  for (const [index, row] of rows.entries()) {
    const field = fields[index];
    const lugar = { content: "conteudo", response: "resposta", feedback: "feedback" }[field.slot];
    const blocks = field.slot === "response" ? [content.response] : content[field.slot];
    const recurso = blocks?.findIndex(block => block.id === field.resourceId) + 1;
    for (const support of row.apoios) {
      const ref = Number.isSafeInteger(support?.passagem) && passages[support.passagem - 1];
      const trecho = Number.isSafeInteger(support?.frase) && support.trecho == null ?
        sentences[index][support.frase - 1] : support?.trecho;
      if (!ref || !recurso || typeof trecho !== "string" || !trecho.trim()) {
        throw invalid("Localize uma passagem ativa e um trecho inequívoco no campo corrigido.");
      }
      const location = support.trecho == null ? sentenceContext(field.text, sentences[index], support.frase) : {};
      const occurrence = locatePart(targets, field, { lugar, recurso, trecho, ...location });
      // The original link may describe inspiration or a different passage.
      // Only the explicit support decision above creates a new association.
      let link = links.find(item => item.fonte === ref.fonte && item.relacao === "supported_by" &&
        item.papeis?.includes("tecnica_conceitual") && item.ancoras?.includes(ref.local));
      if (!link) {
        link = { fonte: ref.fonte, relacao: "supported_by", papeis: ["tecnica_conceitual"],
          ancoras: [ref.local], ocorrencias: [] };
        links.push(link);
      }
      decisions.push({ field: index, link: links.indexOf(link), reviewed: row.revisou === true && displaced.has(field) });
      link.ocorrencias ??= [];
      if (!link.ocorrencias.some(item => sameOccurrence(item, occurrence))) link.ocorrencias.push(occurrence);
    }
  }
  return decisions;
}
