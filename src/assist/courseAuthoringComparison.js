import { questionPassages } from "./courseAuthoringAttempt.js";

// Keep a practice and its consequences together. No title or teaching
// declaration can stand in for what the learner will actually encounter.
const encode = new TextEncoder();
const bytes = value => encode.encode(JSON.stringify(value)).length;
const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });
const tooLarge = message => Object.assign(new Error(message), { code: "assistance_input_too_large" });

export const FOCUS_BUDGET = 178 * 1024;
export function fitsFocus(context, system, limit) {
  return bytes(context) <= FOCUS_BUDGET && bytes([system, JSON.stringify(context)]) + 1024 <= limit;
}

function requirementNumber(ref, plan) {
  return plan.requisitos.find(r => ref === r.posicao || ref === r.enunciado)?.posicao;
}

function quotedIn(passages, quote) {
  return typeof quote === "string" && quote.trim().length >= 4 && passages.some(text => text.includes(quote));
}

export async function checkQuestionScope(choice, { pedido, mandato }, send) {
  const texts = [pedido, mandato].filter(text => typeof text === "string" && text.trim());
  if (choice?.acao || !Array.isArray(choice?.itens) || choice.itens.length < 2 || !texts.length) return;
  const tarefa = "Qual é o total de perguntas de prática acordado para este foco? Leia o pedido e a proposta. Uma quantidade de lições, exemplos, respostas por situação ou escolhas por questão não define o total de perguntas. Se a pessoa fixou um total, devolva {total,trecho} com o número inteiro e a passagem literal completa que o fixa. Caso contrário, devolva {total:null}.";
  const reply = await send({ etapa: "revisao", proximoPasso: { operacao: "conferir_extensao" }, pedido, mandato, tarefa });
  if (reply?.total === null) return;
  if (!Number.isSafeInteger(reply?.total) || reply.total < 1 || !quotedIn(texts, reply.trecho)) {
    throw invalid("Confira a quantidade acordada com a passagem literal do pedido ou da proposta.");
  }
  if (reply.total === 1) {
    throw invalid("O acordo “" + reply.trecho + "” prevê uma pergunta. Reúna a decisão solicitada em um único requisito. Preserve as ideias e as operações necessárias para ensiná-la, sem acrescentar exigências.");
  }
}

// A repeated set of choices can also describe two genuinely different
// cases. It selects a pair for inspection, never for automatic deletion.
function choices(unit) {
  const response = unit.conteudo?.response;
  const options = response?.data?.options;
  if (response?.package !== "aralearn.response.choice" || !Array.isArray(options) ||
      options.length < 2 || !options.every(o => (o?.kind == null || o.kind === "text") && o.text?.trim?.())) return;
  return { list: JSON.stringify(options.map(o => o.text.normalize("NFC").trim()).sort()),
    prompt: response.data.question?.trim(), resources: unit.conteudo.content?.filter(item =>
      !item.package?.startsWith("aralearn.resource.paragraph")).map(item => JSON.stringify([item.package, item.data])) };
}

export function practiceConflict(units, plan, confirmed = () => false) {
  const practices = units.flatMap(unit => {
    const entries = unit.aplicacaoPedagogica?.praticas;
    return !Array.isArray(entries) ? [] : entries.map(entry => ({
      unit, requisito: requirementNumber(entry?.requisito, plan), oportunidade: entry?.oportunidade?.trim?.()
    })).filter(p => p.requisito && p.oportunidade);
  });
  const exact = new Map();
  const prepared = practices.map(p => ({ ...p, key: p.oportunidade.normalize("NFC").toLocaleLowerCase("pt-BR"),
    answers: choices(p.unit) }));
  const candidates = [];
  for (const [i, p] of prepared.entries()) {
    const id = JSON.stringify([p.requisito, p.key]);
    const prior = exact.get(id);
    if (prior && prior.unit !== p.unit && !confirmed(prior.unit.posicao, p.unit.posicao)) {
      candidates.unshift([prior, p]);
      break;
    }
    exact.set(id, p);
    if (candidates.length) continue;
    const other = prepared.slice(0, i).find(q => q.unit !== p.unit &&
      (q.key === p.key || p.answers && q.answers?.list === p.answers.list &&
        (p.answers.prompt === q.answers.prompt || p.answers.resources?.some(item => q.answers.resources?.includes(item)))) &&
      !confirmed(q.unit.posicao, p.unit.posicao));
    if (other) candidates.push([other, p]);
  }
  if (candidates.length) {
    const [other, p] = candidates[0];
    const tarefas = [other, p].map(({ unit, requisito, oportunidade }) => ({
      posicao: unit.posicao, titulo: unit.conteudo.title, requisito, oportunidade,
      exclusivos: [...new Set(practices.filter(q => q.unit === unit && !practices.some(r =>
        r.unit !== unit && r.requisito === q.requisito)).map(q => q.requisito))]
    }));
    return { requisito: p.requisito, oportunidade: p.oportunidade, tarefas };
  }
}

// A label-only repair is appropriate only for two demonstrably different
// prompts. It is followed by a fresh comparison of both entire activities.
export function distinguishPractices(material, plan, conflict, choice, projected = material) {
  const changes = choice.distincoes;
  if (conflict?.tarefas.length !== 2 || !Array.isArray(changes) || changes.length !== 2) {
    throw invalid("Compare as duas tarefas do conflito ou refaça uma delas na própria posição.");
  }
  const draft = structuredClone(material);
  const pair = conflict.tarefas.map(t => draft.unidades[t.posicao - 1]);
  const prompts = pair.map(u => questionPassages(projected.unidades[u.posicao - 1].conteudo));
  const names = new Set();
  for (const [i, unit] of pair.entries()) {
    const change = changes.find(d => d?.posicao === unit.posicao);
    const quote = change?.trecho;
    const name = change?.oportunidade;
    if (!quotedIn(prompts[i], quote) || quotedIn(prompts[1 - i], quote) ||
        typeof name !== "string" || !name.trim() || [...name.trim()].length > 240 || names.has(name.trim())) {
      throw invalid("Demonstre cada decisão distinta com um trecho literal exclusivo do caso ou da pergunta antes da tentativa. Se são a mesma tarefa, corrija uma na própria posição.");
    }
    names.add(name.trim());
    const { requisito = conflict.requisito, oportunidade = conflict.oportunidade } = conflict.tarefas[i];
    const entry = unit.aplicacaoPedagogica.praticas.find(p =>
      requirementNumber(p.requisito, plan) === requisito && p.oportunidade.trim() === oportunidade);
    if (!entry) throw invalid("Confira os vínculos da dupla antes de distinguir.");
    entry.oportunidade = name.trim();
  }
  return draft;
}

// Exclusive wording only establishes where to look. Ask a second reader
// about the decisions without showing the proposed names or the key.
export async function confirmDifference(context, projected, send, replacing = false) {
  const { requisito, tarefas } = context.conflitoDePratica;
  const casos = tarefas.map(({ posicao, requisito: ref }) => ({
    posicao, requisito: context.planoDoFoco.requisitos.find(r => r.posicao === (ref ?? requisito))?.enunciado, leitura: questionPassages(projected.unidades[posicao - 1].conteudo)
  }));
  const last = projected.unidades[tarefas[1]?.posicao - 1];
  const application = last?.aplicacaoPedagogica;
  const redundant = tarefas.length === 2 && tarefas[0].requisito === tarefas[1].requisito && tarefas[1].posicao === last?.posicao &&
    !tarefas[1].exclusivos.length && !last.unidade && last.conteudo.role === "practice" &&
    application?.praticas?.length === 1 && !application.ideiasIntroduzidas?.length &&
    !application.explicacoes?.length && !application.sondagens?.length;
  if (replacing && !redundant) return;
  const { distintas, diferenca, retirar } = await send({ etapa: "revisao", proximoPasso: { operacao: "comparar_decisoes" },
    ...(redundant && { pedido: context.pedido, mandato: context.mandato }),
    requisito: context.planoDoFoco.requisitos.find(r => r.posicao === requisito)?.enunciado, casos,
    tarefa: "As tarefas exigem decisões distintas? Os números dos requisitos não provam diferença. Compare os dados que ele precisa usar e o que precisa concluir ou produzir. Nomes, títulos, ordem e redação diferentes não bastam. Se faltam dados para decidir ou a operação é a mesma nas mesmas condições, use false. Responda {distintas:true|false,diferenca} em uma frase que explicite a condição ou decisão que muda." +
      (redundant ? " Se as duas tarefas oferecem exatamente a mesma decisão, decida qual manter. Para uma duplicação dispensável, sem exigência de quantidade nem de treino adicional no pedido ou mandato, devolva {distintas:false,diferenca,retirar:" + last.posicao + "} para excluir a segunda tarefa da dupla do rascunho. Se faltar outra operação que deva ser ensinada nessa tarefa, omita retirar." : "") });
  const position = Array.isArray(retirar) && retirar.length === 1 ? retirar[0] : retirar;
  if (redundant && distintas === false && position === last.posicao && typeof diferenca === "string" && diferenca.trim()) {
    return { retirar: position, diferenca };
  }
  if (replacing) return;
  if (distintas !== true || typeof diferenca !== "string" || !diferenca.trim()) {
    throw invalid("Os casos não demonstraram decisões diferentes. Corrija uma das práticas no próprio lugar, preservando as demais tarefas.");
  }
  return diferenca;
}

export const CONFLICT_TASK = "Em conflitoDePratica, as tarefas repetem a oportunidade declarada ou as alternativas. Considere cada requisito separadamente. Consulte outrasPraticas antes de atribuir à dupla uma operação exercitada por outra atividade. Confira as tarefas nas posições indicadas. O mesmo requisito pode voltar em casos distintos. Verifique se os dados sustentam a solução e se cada operação declarada é exigida antes da resposta, inclusive justificar e separar o caso criado do que a obra sustenta quando exigido. Corrija a primeira tarefa deficiente com {acao:'completar',elemento:'pratica',posicao,motivo}. Se ambas falham, comece pela primeira. Preserve os requisitos exclusivos. Se uma competência sair, ela volta à produção. Só se as duas atividades já são válidas e distintas, identifique cada decisão com {acao:'distinguir',distincoes:[{posicao,trecho,oportunidade}]}, uma por tarefa. Copie em trecho uma passagem literal exclusiva da pergunta ou dos dados, nunca do título, das opções ou do retorno. Explique em oportunidade, até 240 caracteres, a decisão específica. Só há justificativa autônoma quando a instrução pede formulá-la antes de escolher e o retorno permite comparar as razões. Isso não exige escrita registrada a menos que solicitada. Distinguir a origem exige uma decisão sobre ela, não basta informar a origem. Mudar nomes, títulos, ordem ou rótulos não muda a decisão. Identifique o que o aluno precisa decidir de diferente. Use uma ação na raiz, sem listas de operações. Não acrescente outra posição para contornar o conflito.";

// Try to select a whole answer without the question, key or data. A
// single repeated quantity or one common column is not a demonstration.
function recurringAnswer(options) {
  if (!Array.isArray(options) || options.length < 3 || !options.every(o => o && (!o.kind || o.kind === "text") && typeof o.text === "string")) return;
  const quantity = /(?<![\p{L}\p{N}_])[+−-]?\d+(?:[.,]\d+)?%?/gu;
  const rows = options.map(o => o.text.match(quantity) ?? []);
  if (!rows[0].length || rows.some(row => row.length !== rows[0].length)) return;
  const columns = rows[0].flatMap((_, i) => rows.some(row => row[i] !== rows[0][i]) ? [i] : []);
  const mixed = columns.length === 1;
  if (mixed) {
    // Both the wording with quantities hidden and the number must
    // vary. A repeated value in a uniform phrase is still a tie.
    const wording = options.map(o => JSON.stringify(o.text.split(quantity)));
    if (new Set(wording).size === 1) return;
    columns.push(rows[0].length);
    rows.forEach((row, i) => row.push(wording[i]));
  }
  if (!columns.length) return;
  const matches = rows.flatMap((row, i) => columns.every(c =>
    rows.some((other, j) => i !== j && other[c] === row[c])) ? [i] : []);
  if (matches.length === 1) return { option: options[matches[0]], mixed };
}

// A match is a hypothesis for inspection, never a prohibition on
// repetition. A justified activity can survive a misleading pattern.
export function numericalClue(unit) {
  if (unit?.response?.package !== "aralearn.response.choice") return;
  const { selectionMode, selectionCriterion, answerIds, options } = unit.response.data ?? {};
  if (selectionMode !== "single" || selectionCriterion !== "correct" || answerIds?.length !== 1) return;
  const guess = recurringAnswer(options);
  if (guess?.option.id && guess.option.id === answerIds[0]) return {
    trecho: guess.option.text,
    motivo: (guess.mixed
      ? "Ao ocultar os números, uma frase se repete. Só uma opção combina uma frase repetida com um valor também repetido na mesma posição."
      : "Sem consultar a pergunta nem os dados, uma única opção reúne números que aparecem, um a um, na mesma posição em outras opções.") +
      " A escolha coincide com a chave. Verifique se essa regularidade permite dispensar a operação pedida. Altere uma condição e confira se a pista ainda escolhe a resposta anterior."
  };
}

// Use visible text, never the key's position or the option ID, to
// make each prediction. A run of hits warrants a check, not a finding.
// Only an editor or a reviewer after the blind attempt sees these hints.
export function choiceSignals(units) {
  const sizes = units.map(unit => {
    const block = unit?.response;
    if (block?.package !== "aralearn.response.choice") return;
    const { selectionMode, selectionCriterion, answerIds, options } = block.data ?? {};
    if (selectionMode !== "single" || selectionCriterion !== "correct" || answerIds?.length !== 1 ||
        !Array.isArray(options) || options.length < 3 ||
        !options.every(item => typeof item?.text === "string" && (!item.kind || item.kind === "text"))) return;
    const lengths = options.map(item => [...item.text.trim().replace(/\s+/gu, " ")].length);
    const index = options.findIndex(o => o.id === answerIds[0]);
    if (index < 0) return;
    const other = lengths.filter((_, i) => i !== index);
    const mode = lengths[index] > Math.max(...other) ? "longa" : lengths[index] < Math.min(...other) ? "curta" : null;
    if (mode) return { mode, lengths };
  });
  return units.map((unit, i) => {
    const indicioNumerico = numericalClue(unit);
    const size = sizes[i];
    const repeat = size && [sizes[i - 1], sizes[i + 1]].some(other => other?.mode === size.mode);
    if (!indicioNumerico && !repeat) return;
    return { ...(indicioNumerico && { indicioNumerico }), ...(repeat && {
      extensao: { caracteres: size.lengths, motivo: "Escolher a alternativa mais " + size.mode +
        " acerta esta e outra atividade vizinha sem consultar o caso. Verifique se a correta se destaca por acumular ressalvas ou explicações ausentes nas demais." }
    }) };
  });
}

export const CHECK_CLUES = " Teste os indícios de escolha sem os dados do caso. Verifique se a forma, a extensão, a maioria dos traços ou a repetição de valores permite acertar sem fazer a operação. Mude uma condição e verifique se o padrão continua apontando para a resposta antiga. A repetição ou a diferença de tamanho, isoladamente, não prova o atalho.";
export const FIX_CLUES = CHECK_CLUES + " Se houver pista, preserve os dados e o raciocínio correto. Use alternativas comparáveis, baseadas em erros plausíveis. Deixe para os comentários a explicação da escolha. Não iguale mecanicamente o tamanho das frases.";

const OPTION_DISPLAY = " No estudo, o aplicativo embaralha as opções de escolha. A posição na lista de autoria e os identificadores internos não aparecem como pistas. Não peça para reordenar essa lista. Teste a resposta pelo que o estudante lê em qualquer ordem.";

export const READING_TASK = " Em loteEmEdicao, leia os componentes completos em ordem. Título, content, pergunta e opções chegam antes de responder. Gabarito, comentários de opções e feedback só chegam depois. Julgue o capítulo e as teorias como caminhos independentes. Para cada passo confira qual dificuldade ainda em aberto ele resolve. Verifique a origem e as condições de cada afirmação. Na prática derive a resposta dos dados efetivamente dados, sem completar a situação por suposição. Teste se cada decisão pedida faz falta para acertar. Tente também acertar só pelo título e pelas opções. Se o título dá a decisão, reescreva o título sem revelar o resultado. Se puder ignorar parte delas, separe as decisões ou faça uma decisão integrada que dependa de todas as condições. Não converta mera escolha em exigência de escrita. Se a prática exige aplicação nova, compare seus dados e pergunta com os exemplos já resolvidos em qualquer percurso. O aluno pode abrir a Explicação durante a tentativa. Se ela ou uma teoria já deu a resposta dessa mesma situação, não grave. Preserve o caso que o pedido ou a proposta reservou para o aluno e corrija o exemplo que o resolveu. Compartilhar uma regra, um resultado possível ou um conjunto de dados para OUTRA decisão não é antecipar a solução. Um pedido explícito de refazer o exemplo permite repeti-lo." + OPTION_DISPLAY;

// For drafting, preserve the edited unit and nearby complete examples. The
// absolute index and explicit lookup remain available even for distant units.
export function fitDraft(context, job, slot, fits) {
  const batch = context.loteEmEdicao;
  if (!batch?.unidades?.length || slot.review) return;
  const positions = batch.unidades.map(unit => unit.posicao);
  const requested = job.readUnit;
  context.tarefa += " Para recuperar uma unidade anterior inteira, peça {acao:'unidade',posicao}.";
  const pageFits = () => bytes(context.loteEmEdicao.unidades) <= 48 * 1024 && fits(context);
  if (pageFits()) return;
  const target = slot.position;
  const selected = new Set([requested, target].filter(n => positions.includes(n)));
  const summary = batch.unidades.map(u => ({ posicao: u.posicao, titulo: u.conteudo.title, papel: u.conteudo.role,
    ensino: u.aplicacaoPedagogica }));
  const update = () => {
    context.loteEmEdicao = { ...batch, indiceDeUnidades: summary,
      unidades: batch.unidades.filter(u => selected.has(u.posicao)) };
  };
  update();
  const near = target ?? positions.at(-1);
  for (const n of positions.toSorted((a, b) => Math.abs(a - near) - Math.abs(b - near))) {
    if (selected.has(n)) continue;
    selected.add(n);
    update();
    if (!pageFits()) selected.delete(n);
  }
  update();
}

async function fingerprint(value) {
  const digest = await crypto.subtle.digest("SHA-256", encode.encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function pieces(batch) {
  const blocks = [];
  for (const chapter of batch.explicacoes) {
    const { content } = chapter.conteudo;
    for (const [i, recurso] of content.entries()) {
      const posicao = i + 1;
      const fontes = (chapter.fontes ?? []).map(link => ({ ...link,
        ocorrencias: link.ocorrencias?.filter(o => o.recurso === posicao) }))
        .filter(link => !link.ocorrencias || link.ocorrencias.length);
      blocks.push({ capitulo: posicao, titulo: chapter.conteudo.title, recurso, fontes, reconciliacao: chapter.reconciliacao?.[i] });
    }
  }
  for (const unidade of batch.unidades) blocks.push({ unidade });
  return blocks;
}

const partialTask = "Compare somente as relações observáveis neste recorte da mesma versão. A posição capitulo identifica um recurso da Explicação, unidade.posicao indica a ordem original. Pode haver intervalos. Não suponha que o material ausente deste recorte falte no curso. Examine também a dependência entre as duas partes. Retorne {achados:[]} ou, para cada erro demonstrado, {achados:[{posicao,trecho,motivo}]}. Para o capítulo posicao é sempre 0, nunca o número do recurso. Para unidade use a posicao absoluta. Em trecho copie poucas palavras consecutivas da tela afetada e em motivo explique a falha específica e como corrigi-la. Não cite o texto da obra, das instruções ou do parecer do leitor no lugar do texto da aula. Não relate acertos como achados. " +
  "Em questões, distinga o erro proposital de uma alternativa do erro da aula. Confira se a chave e o comentário de cada opção correspondem ao que ela de fato afirma. Confira se o comentário resolve a dúvida e distingue a tentativa do resultado correto. " +
  "Confira se a presença ou ausência de uma marca nas opções basta para acertar sem consultar o caso. Não confunda uma solução pelos dados com um atalho. " +
  "Compare as condições de casos diferentes sem transferir fatos de um para o outro. Só exija coerência dos dados locais quando forem o mesmo caso. " +
  "Para cada problema registre uma vez a premissa que precisa mudar e em motivo indique os usos afetados. Não trate preferência de estilo como erro." + READING_TASK;

function segmentContext(base, parts) {
  const tarefa = base.contestacao ? partialTask +
    " Reexamine a crítica contestada à luz do trecho e da justificativa em contestacao. Verifique os fatos por conta própria." : partialTask;
  // A blind solution is evidence about its own screen. A correction on a
  // different screen shouldn't invalidate a clean reading of this pair.
  const request = { ...base, tarefa, recorte: { partes: parts } };
  if (base.resolucoes?.atividades) {
    const positions = new Set(parts.flatMap(p => p.unidade ? [p.unidade.posicao] : []));
    request.resolucoes = { ...base.resolucoes,
      atividades: base.resolucoes.atividades.filter(a => positions.has(a.posicao)) };
  }
  return request;
}

// Each pair of blocks occurs in at least one request, including the
// beginning and end and premises separated from their later application.
export function comparisonWindows(base, batch, fits) {
  const blocks = pieces(batch);
  const groups = [];
  const baseline = bytes({ ...segmentContext(base, []), resolucoes: base.resolucoes });
  const soft = Math.max(0, (FOCUS_BUDGET - baseline) / 2);
  let group = [], used = 0;
  for (const block of blocks) {
    const size = bytes(block);
    if (group.length && (used + size > soft || !fits(segmentContext(base, [...group, block])))) {
      groups.push(group);
      group = [];
      used = 0;
    }
    group.push(block);
    used += size;
  }
  if (group.length) groups.push(group);
  const windows = [];
  function join(left, right) {
    const parts = left.concat(right);
    if (fits(segmentContext(base, parts))) {
      windows.push(parts);
      return;
    }
    if (left.length > 1 || right.length > 1) {
      const [a, b] = left.length >= right.length ? [left, right] : [right, left];
      const mid = Math.floor(a.length / 2);
      for (const half of [a.slice(0, mid), a.slice(mid)]) {
        if (a === left) join(half, b);
        else join(b, half);
      }
      return;
    }
    throw tooLarge("A comparação ainda está pendente. O componente ou o par necessário não cabe inteiro com as passagens.");
  }
  if (groups.length === 1) join(groups[0], []);
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) join(groups[i], groups[j]);
  }
  // A split necessitated by a particularly large neighbour must not
  // eliminate the internal comparisons within a group.
  for (const items of groups) {
    if (!windows.some(w => items.every(v => w.includes(v)))) join(items, []);
  }
  return windows;
}

// A property name, package, ID or marking key is not a passage. Look
// within a single field, including displayed code and later commentary.
function hasPassage(part, quote) {
  const includes = value => typeof value === "string" ? value.includes(quote) :
    value && typeof value === "object" && Object.entries(value).some(([key, item]) =>
      !/^(?:id|ids|package|version|kind|role)$|Ids?$/u.test(key) && includes(item));
  const screen = part.unidade?.conteudo;
  if (!screen) return includes([part.titulo, part.recurso]);
  const data = screen.response?.data;
  const response = screen.response?.package === "aralearn.response.choice"
    ? [data?.question, data?.options?.map(o => [o.text, o.code, o.feedback])]
    : screen.response;
  return includes([screen.title, screen.content, response, screen.feedback]);
}

// Never silently reassign a criticism. A chapter resource number is not
// a unit number. Accept it only if the quoted passage identifies exactly
// that one chapter block, without any possible unit match.
export function locateFinding(parts, item) {
  const { posicao, trecho, motivo } = item ?? {};
  if (Number.isSafeInteger(posicao) && typeof trecho === "string" && trecho.trim() &&
      typeof motivo === "string" && motivo.trim()) {
    const matches = parts.filter(p => hasPassage(p, trecho));
    if (matches.some(p => (p.unidade?.posicao ?? 0) === posicao)) return { posicao, trecho, motivo };
    if (matches.length === 1 && matches[0].capitulo === posicao) return { posicao: 0, trecho, motivo };
  }
  throw invalid("Localize o achado no componente enviado, com posição, trecho literal e motivo.");
}

// A reviewer may number a table cell, a task or a section instead of the
// absolute unit position. Keep valid findings and request only the
// missing locations. Never move a criticism by fuzzy text matching.
export async function verifyFindings(parts, findings, send, fits) {
  const checked = [], pending = [];
  for (const finding of findings) {
    try { checked.push(locateFinding(parts, finding)); }
    catch (error) {
      if (error.code !== "invalid_turn" || typeof finding?.motivo !== "string" || !finding.motivo.trim()) throw error;
      pending.push(finding);
    }
  }
  if (!pending.length) return checked;
  const telas = parts.map(p => ({ posicao: p.unidade?.posicao ?? 0, recurso: p.capitulo,
    titulo: p.titulo, conteudo: p.unidade?.conteudo ?? p.recurso }));
  const context = { etapa: "revisao", proximoPasso: { operacao: "localizar_achados" }, telas, pendentes: pending,
    tarefa: "Conserve cada crítica, na ordem. Localize o trecho citado nas telas, antes e depois da resposta. Devolva {locais:[{posicao,trecho}]} na mesma ordem. Use posicao da tela. Para qualquer recurso da Explicação use 0. Copie poucas palavras consecutivas exatamente como na tela, sem aspas adicionais. Não copie a fonte externa nem as próprias críticas. Se não houver como localizar, indique {pendencia}." };
  if (!fits(context)) throw tooLarge("A localização das críticas ainda não cabe com as telas completas.");
  const { locais } = await send(context);
  if (!Array.isArray(locais) || locais.length !== pending.length) throw invalid("Localize cada crítica pendente na tela.");
  for (const [i, achado] of pending.entries()) {
    const tentativa = locais[i];
    const locate = result => locateFinding(parts, { posicao: result?.posicao, trecho: result?.trecho, motivo: achado.motivo });
    try { checked.push(locate(tentativa)); }
    catch (error) {
      if (error.code !== "invalid_turn" || !tentativa?.trecho) throw error;
      const request = { etapa: "revisao", proximoPasso: { operacao: "conferir_local" }, telas, achado, tentativa,
        tarefa: "A última tentativa não existe na posição indicada. Examine um único achado. Confira em que tela ele se sustenta, inclusive se errou a posição. Devolva {posicao,trecho} com a posição da tela e um trecho distintivo, curto, literal e contínuo de um único campo do conteúdo estudado, mantendo maiúsculas e pontuação. Se a crítica não tiver apoio nas telas, explique em {pendencia}. Não mude o motivo." };
      if (!fits(request)) throw error;
      const answer = await send(request);
      if (answer?.pendencia) throw error;
      checked.push(locate(answer));
    }
  }
  return checked;
}

// Only narrow an oversized library when all citations identify a work.
// Keep every referenced passage, including the ones at the end of a book.
// If the citations alone do not fit we must stop, not judge a preview.
function citedLibrary(base, batch) {
  const items = [...batch.explicacoes, ...batch.unidades];
  const citations = items.flatMap(item => item.fontes ?? []);
  if (!citations.length || citations.some(ref => !base.biblioteca.some(work => work.numero === ref.fonte))) return base;
  const biblioteca = base.biblioteca.flatMap(work => {
    const refs = citations.filter(ref => ref.fonte === work.numero);
    if (!refs.length) return [];
    if (!work.trechos || refs.some(ref => !ref.ancoras?.length)) return [work];
    const anchors = new Set(refs.flatMap(ref => ref.ancoras));
    const trechos = work.trechos.filter(entry => anchors.has(entry.local));
    if (new Set(trechos.map(entry => entry.local)).size !== anchors.size) return [work];
    return [{ ...work, trechos, locais: work.locais?.filter(local => anchors.has(local)) }];
  });
  return { ...base, biblioteca, selecaoDaBiblioteca: "Obras e passagens citadas no lote. Para ler além da seleção use original." };
}

// Two passages in one chapter can require unrelated corrections. Use the
// field in the rendered resource, never the wording of the criticism. A
// repeated or unverified quote cannot buy another attempt.
export async function chapterIssue(comparison, material, quote) {
  const findings = comparison?.reviews?.flatMap(r => r?.checked ?? [])
    .filter(f => f.posicao === 0 && typeof f.trecho === "string" && f.trecho.trim().length >= 4);
  const finding = quote ? findings?.find(f => f.trecho === quote) : findings?.[0];
  const chapter = material?.explicacoes?.[0]?.conteudo;
  if (!finding || !chapter?.content?.length) return;
  const { listCourseSourceOccurrenceTargets } = await import("../domain/courseSourceOccurrences.js");
  const hits = listCourseSourceOccurrenceTargets(chapter, { targetKind: "microsequence_explanation" })
    .filter(field => field.text.includes(finding.trecho));
  if (hits.length !== 1) return;
  const [field] = hits;
  const position = chapter.content.findIndex(block => block.id === field.resourceId);
  if (position < 0) return;
  return { evidence: ["capitulo", position + 1, field.path], attempt: field.text };
}

// Only the criticisms travel to the editor across mandates. Neither
// approval nor a prior inspection can be inferred from this list.
export function draftFindings(comparison) {
  return comparison?.pending ?? comparison?.reviews?.flatMap(r => r?.checked ?? []) ?? [];
}

// A finding on a long draft should not require another transcription of the
// chapter. Let the author edit existing text on the affected screens together.
// Only the ordinary composition path may accept the result for another review.
export async function amendDraft(context, job, material, send, fits) {
  const edit = job.extension;
  const target = edit.elemento === "capitulo" ? 0 : edit.posicao;
  const entries = [material.explicacoes[0], ...material.unidades];
  if (!Number.isSafeInteger(target) || !entries[target]?.conteudo || edit.antesDe != null) return;
  const { listCourseSourceOccurrenceTargets } = await import("../domain/courseSourceOccurrences.js");
  const { amendTextFields } = await import("./courseAuthoringInspection.js");
  const findings = draftFindings(job.comparison);
  const signals = choiceSignals(entries.map(item => item?.conteudo));
  const screens = [];
  for (const posicao of new Set([target, ...findings.map(f => f.posicao)])) {
    const item = entries[posicao];
    if (!item?.conteudo || posicao && item.posicao !== posicao) continue;
    const fields = listCourseSourceOccurrenceTargets(item.conteudo);
    const achados = findings.filter(f => f.posicao === posicao).map(f => ({ ...f,
      campos: fields.flatMap((field, i) => field.text.includes(f.trecho) ? [i + 1] : [])
    })).filter(f => f.campos.length);
    if (!fields.length || posicao !== target && !achados.length) continue;
    const data = item.conteudo.response?.data;
    screens.push({ posicao, titulo: item.conteudo.title, achados, ...signals[posicao],
      campos: fields.map((f, i) => [i + 1, f.resourceId, f.label, f.text]),
      corretas: data?.options?.filter(o => data.answerIds?.includes(o.id)).map(o => o.text) });
  }
  if (screens[0]?.posicao !== target) return;
  const task = { etapa: "producao", proximoPasso: { operacao: "emendar_rascunho" },
    pedido: context.pedido, mandato: context.mandato, plano: context.planoDoFoco,
    posicaoPrincipal: target, motivo: edit.motivo, telas: screens, biblioteca: context.biblioteca,
    recusa: job.progress?.refusal?.codigo === "invalid_turn" ? job.progress.refusal.motivo : undefined,
    tarefa: "Corrija o problema principal e os demais achados confirmados destas telas juntos. Confira as premissas nas fontes e os usos derivados. " +
      "Um achado é uma hipótese. Preserve o que estiver correto. Revise também as consequências nos exemplos, tabelas, opções e comentários. " +
      "Cada caso tem seus próprios dados. Ao mudar uma premissa comum, resolva cada caso com os participantes, condições e valores dele. " +
      "Se a decisão exige combinar resultados, tente escolher tendo só um deles. Se bastar, crie alternativas plausíveis que exijam verificar também os demais. " +
      "Para cada erro atribuído ao aluno, execute o procedimento descrito no comentário. Ele precisa produzir exatamente o resultado da opção incorreta antes de você explicar a solução certa. " +
      "Preserve um erro plausível nas alternativas incorretas. Refaça o comentário de cada opção alterada. Explique em linguagem direta onde a tentativa errou e como chegar à conclusão correta com os dados. Confira as contas e o sentido das frases. Não deixe a solução em aberto nem apresente o cálculo errado como orientação. " +
      "Confira se cada opção continua certa ou errada conforme a chave e se continua distinta das demais. " +
      "Oculte os dados e tente adivinhar a chave pelas opções finais. Teste tanto a presença quanto a ausência de uma marca, inclusive na combinação das corretas. " +
      "Se isso revelar a solução, reconstrua os distratores com erros plausíveis que só os dados permitam distinguir. Não inverta a pista." + OPTION_DISPLAY +
      FIX_CLUES + " Se houver indicioNumerico, confira todos os valores das opções finais lado a lado. Quando a pista funcionar, mantenha os resultados do caso e refaça as opções incorretas e seus comentários até o padrão deixar de isolar a resposta. " +
      "Cada campo traz [número,recurso,rótulo,texto]. A posição 0 é a Explicação. A numeração dos campos recomeça em cada tela. " +
      "Retorne somente {trocas:[{posicao,campo,texto}]} com o texto final inteiro de cada campo alterado, uma única vez por campo. " +
      "Use os números da tela e do campo. Não devolva as telas nem transcreva campos inalterados. Preserve as decisões e o gabarito. " +
      "Se a correção principal exigir outro componente, uma chave diferente ou outra organização do ensino, retorne somente {recompor:true}." };
  let request = task;
  if (!fits(task) && task.biblioteca?.length) request = citedLibrary(task, material);
  while (screens.length > 1 && !fits(request)) screens.pop();
  if (!fits(request)) {
    // Keep the complete affected resources together, including table headers.
    const screen = screens[0];
    const found = screen.achados.flatMap(f => f.campos);
    const resources = new Set(screen.campos.filter(([n]) => found.includes(n)).map(([, id]) => id));
    screen.campos = screen.campos.filter(([, id]) => resources.has(id));
    if (!screen.campos.length || !fits(request)) return;
  }
  const result = await send(request);
  if (result?.recompor === true && Object.keys(result).length === 1) return;
  if (!Array.isArray(result?.trocas) || Object.keys(result).length !== 1 ||
      !result.trocas.some(change => change?.posicao === target)) {
    throw invalid("Indique as trocas de texto da tela principal usando as posições e os campos apresentados.");
  }
  const args = { microssequencia: material.microssequencia };
  for (const posicao of new Set(result.trocas.map(change => change?.posicao))) {
    const screen = screens.find(s => s.posicao === posicao);
    const changes = result.trocas.filter(change => change?.posicao === posicao);
    if (!screen || changes.some(change => !screen.campos.some(([n]) => n === change.campo) ||
        Object.keys(change).some(key => !["posicao", "campo", "texto"].includes(key)))) {
      throw invalid("Escolha apenas uma posição e um campo que apareçam juntos na mesma tela enviada.");
    }
    const entry = structuredClone(entries[posicao]);
    const count = await amendTextFields(entry.conteudo, changes.map(({ campo, texto }) => ({ campo, texto, modo: "substituir" })));
    if (!count && posicao === target) throw invalid("O texto da tela principal não mudou. Corrija o campo afetado.");
    if (count) (args[posicao ? "unidades" : "explicacoes"] ??= []).push(entry);
  }
  return { acao: "compor", argumentos: args };
}

// Reuse only successful reads of this exact material, source set, model
// and plan. No partial judgment authorizes a write.
export async function compareFocus(context, job, send, fits, save) {
  const batch = context.loteEmEdicao;
  const { loteEmEdicao, tarefa, ...rest } = context;
  const version = await fingerprint([job.revision, job.pair, batch, rest.planoDoFoco,
    rest.pedido, rest.mandato, rest.biblioteca, rest.evidencias, rest.proximoPasso, rest.resolucoes, rest.contratos]);
  let base = { ...rest, versaoDoLote: version };
  // A library smaller than half a request can still force many extra
  // pairs. Keep the cited editions and passages before partitioning.
  if (base.biblioteca?.length && !fits({ ...base, loteEmEdicao, tarefa })) base = citedLibrary(base, batch);
  // Resolve a collision with the two complete practices first. This
  // operation cannot commit. The whole focus is compared after the edit.
  const conflict = context.conflitoDePratica;
  if (conflict) {
    const unidades = batch.unidades.filter(u => conflict.tarefas.some(t => t.posicao === u.posicao));
    const pair = { ...base, loteEmEdicao: { unidades }, tarefa: tarefa.replace(READING_TASK, "") };
    const other = batch.unidades.filter(u => u.conteudo?.response && !unidades.includes(u)).map(u => ({
      posicao: u.posicao, tarefa: questionPassages(u.conteudo), requisitos: u.aplicacaoPedagogica?.praticas
    }));
    if (other.length && fits({ ...pair, outrasPraticas: other })) pair.outrasPraticas = other;
    if (!fits(pair)) throw tooLarge("Falta comparar as duas atividades completas com as passagens.");
    return send(pair);
  }
  const complete = { ...base, loteEmEdicao, tarefa };
  if (fits(complete)) return send(complete);
  const state = job.comparison?.version === version ? job.comparison :
    { version, reviews: [], reusable: job.comparison?.reusable };
  if (state.contestacao) base.contestacao = state.contestacao;
  const windows = comparisonWindows(base, batch, fits);
  job.comparison = state;
  const findings = new Map();
  for (const [i, parts] of windows.entries()) {
    const key = await fingerprint(parts);
    let result = state.reviews[i];
    if (result?.key !== key) {
      const request = segmentContext(base, parts);
      // Between edits only a clean reading of these exact inputs survives.
      // A new full-draft identifier alone does not change a pair of screens.
      const inputs = await fingerprint([job.revision, job.pair, { ...request, versaoDoLote: undefined }]);
      result = state.reusable?.find(r => r.key === key && r.inputs === inputs && !r.checked.length);
      if (!result) {
        const { achados } = await send(request);
        if (!Array.isArray(achados)) throw invalid("Confira o recorte e retorne a lista achados.");
        const checked = await verifyFindings(parts, achados, send, fits);
        result = { key, inputs, checked };
      }
      state.reviews[i] = result;
      await save();
    }
    for (const entry of result.checked) findings.set(JSON.stringify(entry), entry);
  }
  delete state.reusable;
  const decision = { ...base, comparacao: { leituras: windows.length, achados: [...findings.values()],
    ordem: batch.unidades.map(u => ({ posicao: u.posicao, titulo: u.conteudo.title, ensino: u.aplicacaoPedagogica })) },
    tarefa: "Você já leu todos os componentes desta versão em recortes cruzados. Reúna os achados em comparacao. Resolva o primeiro erro demonstrado antes de gravar. " + (findings.size
      ? "Há achados pendentes. Responda {acao:'completar',elemento:'capitulo'|'teoria'|'pratica',posicao,trecho,motivo}. Copie trecho do achado principal. Se o achado é da posição 0 corrija o capítulo e omita posicao. Se é de unidade indique exatamente sua posição existente. Não transfira o achado para outra tela. Se o diagnóstico não se sustenta, peça nova verificação com {acao:'pendencia',texto} e fundamente a divergência."
      : tarefa) };
  if (!fits(decision)) throw tooLarge("A síntese completa das leituras ainda não cabe na decisão.");
  // A disputed blind solution requires a literal citation from the task.
  // The table of contents and the reader's account are not the task.
  if (findings.size) {
    const requested = [...findings.values()];
    const screens = pieces(batch).filter(part => requested.some(item =>
      (part.unidade?.posicao ?? 0) === item.posicao && hasPassage(part, item.trecho)));
    if (screens.length && fits({ ...decision, telasEmDiscussao: screens })) {
      decision.telasEmDiscussao = screens;
    }
  } else if (base.resolucoes?.atividades?.length) {
    const pending = base.resolucoes.atividades.filter(needsExplanation);
    const unidades = batch.unidades.filter(u => pending.some(a => a.posicao === u.posicao))
      .map(u => ({ posicao: u.posicao, conteudo: u.conteudo }));
    if (unidades.length && fits({ ...decision, atividadesEmDiscussao: unidades })) {
      decision.atividadesEmDiscussao = unidades;
    }
  }
  const choice = await send(decision);
  if (findings.size && choice.acao === "pendencia" && typeof choice.texto === "string" && choice.texto.trim()) {
    state.contestacao = choice.texto;
    state.reviews = state.reviews.map(review => review?.checked.length ? null : review);
    await save();
  }
  if (choice.acao === "gravar" && findings.size) throw invalid("Há achados da versão atual a resolver antes da gravação.");
  return choice;
}

function selections(unit, library) {
  const refs = unit.fontes ?? [];
  return [...new Set(refs.flatMap(ref => {
    const work = library?.find(item => item.numero === ref.fonte);
    return (work?.trechos ?? []).filter(t => ref.ancoras?.includes(t.local)).map(t => t.trecho);
  }))];
}

// A solver sees only the attempted screen and its cited passages. Reuse
// its reading across a correction to another unit, never across changes to
// the visible task, its source, the key or the model.
export async function readPractices(context, job, material, send, save) {
  const practices = material.unidades.filter(u => u.conteudo.response?.package === "aralearn.response.choice");
  if (!practices.length) return;
  const { transferCheck, testTransfer } = await import("./courseAuthoringTransfer.js");
  const { solveChoice, checkMarking, reasonFromData, checkChoiceSupport, checkIndependentCases, checkRequiredChoices, checkExclusiveTasks } = await import("./courseAuthoringSolution.js");
  const all = [];
  const retained = {};
  const conflict = context.conflitoDePratica;
  const signals = choiceSignals(material.unidades.map(item => item.conteudo));
  for (const entry of practices) {
    const unit = entry.conteudo;
    const sources = selections(entry, context.biblioteca);
    const split = conflict?.tarefas.find(t => t.posicao === entry.posicao);
    if (conflict && !split) continue;
    const requirements = split ? context.planoDoFoco.requisitos.filter(r => split.exclusivos.includes(r.posicao))
      .map(({ posicao, enunciado }) => ({ posicao, enunciado })) : [];
    // Citation placement is checked on the full material, outside this blind read.
    const readingEntry = { ...entry, fontes: entry.fontes?.map(link => ({ ...link, ocorrencias: undefined })) };
    const key = await fingerprint(["decisoes.v5", job.revision, job.pair, readingEntry, sources, Boolean(split), requirements]);
    job.resolutions ??= {};
    const record = job.resolutions[key] ??= {};
    if (split && !record.prior) {
      record.prior = await reasonFromData(unit, sources, send);
      await save();
    }
    if (!record.answer) {
      record.answer = await solveChoice(unit, sources, send, record.prior);
      await save();
    }
    if (!record.checkedCases) {
      record.answer = await checkMarking(unit, record.answer, send);
      const multiple = await checkRequiredChoices(unit, send);
      if (multiple) Object.assign(record.answer, multiple);
      else {
        const dispensaveis = await checkIndependentCases(unit, record.answer, send);
        if (dispensaveis) record.answer.dispensaveis = dispensaveis;
      }
      record.checkedCases = true;
      await save();
    }
    if (split && !record.support) {
      record.support = await checkChoiceSupport(unit, sources, record.answer, send);
      if (record.support) await save();
    }
    if (requirements.length && record.answer.coincide && !record.tasks) {
      record.tasks = await checkExclusiveTasks(unit, requirements, send);
      await save();
    }
    const transfer = transferCheck(unit, material.explicacoes?.[0]?.conteudo,
      material.unidades.slice(0, material.unidades.indexOf(entry)).map(item => item.conteudo), context.pedido);
    if (transfer) {
      const stamp = await fingerprint(transfer);
      if (record.transfer?.stamp !== stamp) {
        record.transfer = { stamp, result: await testTransfer(unit, transfer, send) };
        await save();
      }
    } else delete record.transfer;
    retained[key] = record;
    all.push({ posicao: entry.posicao, semAlternativas: record.prior, solucaoIndependente: record.answer,
      apoio: record.support, tarefasExclusivas: record.tasks, atalho: record.transfer?.result.problema,
      ...signals[material.unidades.indexOf(entry)] });
  }
  job.resolutions = retained;
  context.resolucoes = { atividades: all };
  context.tarefa += " Em resolucoes, um leitor não viu gabarito nem comentários. A numeração de suas alternativas pode ser diferente. Confira o conteúdo escolhido. Se houve revisao da marcação, confira a decisão vinculada ao texto. A divergência do leitor consigo mesmo não prova erro na aula. Confronte a decisão com os dados antes de alterar a prática. Não confunda solução correta com exercício suficiente. Identifique o que a pergunta realmente exige antes da resposta. Uma definição que o aluno apenas reconhece não comprova que ele justificou a escolha ou distinguiu uma situação criada de uma proposição da fonte.";
  if (all.some(a => a.solucaoIndependente.distribuicao)) {
    context.tarefa += " Confira a distribuição das escolhas indicada em distribuicao. Se houver mistura de decisões incompatíveis, corrija a atividade nessa posição e mantenha as operações exigidas. Se a leitura estiver errada, fundamente a contestação.";
  }
  if (all.some(item => item.atalho)) {
    context.tarefa += " Um leitor chegou à chave pelo atalho descrito. Preserve a operação e mude os dados e a conclusão em relação ao exemplo resolvido. Quando o caso da prática foi reservado pelo pedido, substitua o exemplo. Retire a pista ou separe a classificação de sua consequência. Só conteste demonstrando qual operação ainda é indispensável.";
  }
  if (all.some(a => a.extensao)) context.tarefa += FIX_CLUES;
  if (all.some(a => a.indicioNumerico)) {
    context.tarefa += " Teste o indicioNumerico sem ver os dados. Se revelar a chave, corrija a prática no lugar. A repetição por si só é permitida. Se o indício não se sustenta, demonstre com a tarefa real por que os dados são indispensáveis.";
  }
  const shortcut = all.find(a => a.solucaoIndependente.dispensaveis?.length);
  if (shortcut) {
    context.tarefa += " Na posição " + shortcut.posicao +
      " há casos dispensaveis. Mesmo sem decidir um deles o estudante consegue isolar a resposta. Substitua na própria posição. Para decisões independentes, exercite uma de cada vez. Ao separar, planeje onde as outras serão trabalhadas. Não descarte nenhuma. Se a instrução exige uma opção para cada caso, nenhum pode ficar com uma única opção. Para uma decisão integrada, peça uma só decisão sobre um único caso com condições que precisam ser combinadas. Conserve cada operação e todos os dados necessários. Só conteste se a separação em casos estiver errada.";
  }
  if (all.some(entry => entry.tarefasExclusivas?.length)) {
    context.tarefa += " Em tarefasExclusivas, confronte cada ação exigida com a instrução que o aluno recebe. Se faltaFormulacao ou faltaOutraAcao, corrija a própria posição para exercitar também a ação ausente. Se o leitor errou, demonstre com a passagem literal que a tarefa já exige a ação. Um pedido para o aluno formular uma resposta mental por conta própria basta quando não se exige registro.";
  }
  const first = all.find(needsExplanation);
  if (first) {
    context.tarefa += " Antes de qualquer ajuste de oportunidade, verifique a divergência da posição " + first.posicao + ". Se confirmada, corrija essa posição com completar.";
    context.tarefa += " Para manter uma atividade sobre a qual o leitor não chegou à resposta prevista, acrescente ao objeto contestacoes:[{posicao,trecho,motivo}] com uma passagem literal da pergunta ou dos dados que resolva a divergência e a demonstração do erro de leitura. Caso contrário corrija a atividade.";
  }
}

function needsExplanation(entry) {
  return entry.atalho || entry.indicioNumerico || entry.tarefasExclusivas?.some(t => t.faltaFormulacao || t.faltaOutraAcao) ||
    entry.solucaoIndependente.coincide !== true || entry.solucaoIndependente.distribuicao || entry.solucaoIndependente.dispensaveis?.length || entry.apoio && entry.apoio.parecer !== "responde";
}

export function checkResolution(context, choice, projected = context.loteEmEdicao) {
  if (!["gravar", "distinguir"].includes(choice.acao)) return;
  for (const entry of context.resolucoes?.atividades ?? []) {
    if (!needsExplanation(entry)) continue;
    const response = Array.isArray(choice.contestacoes) && choice.contestacoes.find(c => c?.posicao === entry.posicao);
    const unit = projected.unidades.find(u => u.posicao === entry.posicao);
    if (typeof response?.motivo !== "string" || !response.motivo.trim() ||
        !quotedIn(questionPassages(unit.conteudo), response.trecho)) {
      throw invalid("Confira a resolução independente e seu fundamento na posição " + entry.posicao +
        ". Corrija o caso ou demonstre pela pergunta ou pelos dados por que a resposta está sustentada.");
    }
  }
}

// The wording being challenged is evidence of what the lesson says,
// never evidence that the claim is true.
function teachingBasis(sources, reason, teoriaEmEdicao) {
  return { etapa: "revisao", proximoPasso: { operacao: "verificar_base" },
    proposta: reason, passagens: sources, teoriaEmEdicao,
    tarefa: "Compare a proposta com o texto atual em teoriaEmEdicao, quando disponível. Examine só o que ela acrescentaria. Corrigir o referente de uma frase, uma conta ou uma consequência lógica dos dados já fornecidos não introduz por si só uma norma. O texto da aula não é fonte. É uma regra geral ou convenção que precisaria ter sido dada pela obra? Responda {tipo,regra,trecho}. Se a proposta apenas muda a exposição, organiza, distingue ou explica o que já se ensina sem acrescentar uma regra, tipo 'editorial'. Se pretende acrescentar uma regra, leia as passagens e formule em regra a relação EXATA que precisa ter apoio. Use tipo 'fundamentada' e copie em trecho a frase literal da passagem que afirma essa relação se encontrada. Se falta a informação necessária para a associação exata, tipo 'sem_base'. A proposta é a hipótese a verificar. Não serve de fonte." };
}

function teachingConflict(sources, examples, reason, teoriaEmEdicao) {
  return { etapa: "revisao", proximoPasso: { operacao: "examinar_premissa" },
    proposta: reason, fontes: sources, atividades: examples, teoriaEmEdicao,
    tarefa: "O revisor propõe mudar a teoria. Verifique se isso transformaria uma regra inventada pela prática em matéria da aula. Diferencie uma ocorrência inventada para exercitar da convenção geral necessária para resolvê-la. Se a prática pressupõe ou declara como geral uma regra ausente das fontes, corrija primeiro essa prática. Responda {decisao:'pratica',posicao,trecho,motivo}, citando em trecho a frase literal da atividade que exige a regra indevida. Em motivo explicite o limite da obra e como resolver sem criar a regra. Se a obra dá a regra, responda {decisao:'ensino',tipo:'fundamentada',trecho,motivo}, citando a passagem literal de fontes. Se a proposta só corrige a exposição sem acrescentar uma regra, responda {decisao:'ensino',tipo:'editorial',trecho,motivo}, copiando a passagem problemática de teoriaEmEdicao. Explique como a correção decorre do que já está dado. A aula e os exemplos não fundamentam uma regra. Não atribua à obra os dados de um exemplo. Se as passagens forem insuficientes para distinguir os dois casos indique pendencia." };
}

async function checkExtraPractice(context, material, send, fits, job) {
  const { pedido, mandato } = context;
  const instructions = [pedido, mandato].filter(s => typeof s === "string" && s.trim());
  if (!instructions.length) return;
  const praticas = material.unidades.filter(u => u.conteudo?.role === "practice")
    .map(u => ({ posicao: u.posicao, titulo: u.conteudo.title }));
  if (!praticas.length) return;
  const query = { etapa: "revisao", proximoPasso: { operacao: "conferir_extensao" }, pedido, mandato, praticas,
    tarefa: "Uma prática a mais no mesmo foco respeita a quantidade de exercícios que a pessoa pediu ou aceitou? Consulte só pedido e mandato. Quantidade de lições, dados, componentes ou casos de uma regra não é quantidade de exercícios. Uma única escolha por questão não limita o número de questões. Se a nova prática ultrapassaria uma quantidade expressa de questões, responda {excede:true,trecho} copiando em trecho a passagem literal que fixa a quantidade. Se não há essa limitação ou se ainda cabe outra, responda {excede:false}. Não julgue o conteúdo." };
  // Repeating the same proposal cannot revoke a documented limit.
  // Never cache permission to expand, or an ungrounded refusal.
  const key = job && await fingerprint([job.revision, job.pair, context.proximoPasso?.foco, query]);
  const previous = job?.practiceLimit;
  const answer = previous && previous.key === key
    ? { excede: true, trecho: previous.trecho }
    : fits(query) && await send(query);
  if (answer?.excede === false) return;
  if (answer?.excede !== true || typeof answer.trecho !== "string" || !answer.trecho.trim() ||
      !instructions.some(s => s.includes(answer.trecho))) {
    throw invalid("Confira no pedido e na proposta se ainda cabe outra pergunta neste foco.");
  }
  if (job) job.practiceLimit = { key, trecho: answer.trecho };
  throw invalid("A prática a mais excede o combinado em “" + answer.trecho + "”. Já há prática nas posições " +
    praticas.map(u => u.posicao).join(", ") + ". Para corrigir use posicao. Preserve a operação pedida. " +
    "As variações da regra podem ser ensinadas por exemplos sem multiplicar perguntas.");
}

// Coverage is a property of the focus. An editor proposing an additional
// opportunity must distinguish it from an edit to a task already there.
export async function reviewExtension(choice, context, material, send, fits) {
  if (choice?.acao !== "completar" || choice.elemento !== "pratica" ||
      choice.antesDe != null || context.conflitoDePratica || context.planoDoFoco?.aindaSemPratica?.length) return choice;
  const tasks = material.unidades.filter(item => item.conteudo?.role === "practice").map(item => ({
    posicao: item.posicao, tarefa: item.conteudo.content, pergunta: item.conteudo.response?.data?.question,
    requisitos: item.aplicacaoPedagogica?.praticas
  }));
  const requisitos = context.planoDoFoco?.requisitos;
  if (!tasks.length || !requisitos?.length) return choice;
  const replacing = choice.posicao != null;
  if (replacing) {
    // A second exercise can claim the same requirement while asking
    // for a different decision. Compare the questions before deciding
    // which operation the replacement needs to preserve or restore.
    const current = tasks.find(t => t.posicao === choice.posicao);
    if (current?.requisitos?.length === 1) {
      const number = requirementNumber(current.requisitos[0].requisito, context.planoDoFoco);
      return number ? { ...choice, requisito: number } : choice;
    }
    if (!current?.requisitos?.some(p => tasks.some(t => t !== current &&
        t.requisitos?.some(other => other.requisito === p.requisito)))) return choice;
    for (const item of tasks) {
      const unit = material.unidades.find(u => u.posicao === item.posicao);
      item.alternativas = unit.conteudo.response?.data?.options?.map(o => o.text ?? o.code);
      delete item.requisitos;
    }
  }
  const query = { etapa: "revisao", proximoPasso: { operacao: "avaliar_lacuna" },
    objetivo: context.proximoPasso.foco.objetivo, pedido: context.pedido, mandato: context.mandato, requisitos, tarefas: tasks, proposta: choice.motivo,
    tarefa: "Julgue a necessidade da operação proposta só pelos requisitos deste foco e pelas tarefas em conjunto. " +
      "Se ela já é exercitada, pertence a outro foco ou só varia o formato e os valores, responda {decisao:'suficiente'}. " +
      "Sem exigência expressa de escrita, corrigir ou prever não implica digitar a solução. Se uma questão precisa mudar, responda {decisao:'corrigir',posicao,motivo}. " +
      "Só se faltar uma decisão independente exigida aqui e ausente de todas as tarefas, responda {decisao:'incluir',requisito,motivo} com o número do requisito e a diferença concreta." };
  if (replacing) {
    query.posicao = choice.posicao;
    query.tarefa = "A correção da tarefa na posição indicada é necessária. Compare as decisões exigidas pelas perguntas e alternativas antes de qualquer explicação. Desconsidere promessas sobre o que a atividade cobre. Qual operação ficaria sem uma tarefa própria se esta fosse trocada por mais uma das demais? Se já houver lacuna, priorize a decisão ausente. Diferencie decidir uma alteração de apenas prever um resultado pronto. Responda {decisao:'corrigir',posicao,requisito,motivo}, com a posição indicada e o número do requisito que precisa ser exercitado diretamente nessa tarefa. Em motivo descreva como resolver a falha sem perder essa operação.";
  }
  if (!fits(query)) {
    const { tarefas, ...common } = query;
    const decisions = [];
    const review = async group => {
      const page = { ...common, tarefas: group,
        tarefa: "Examine cada tarefa em ordem antes da solução. Devolva {decisoes:[{posicao,operacao,trecho,efeito}]} com a decisão realmente exigida, um trecho literal da pergunta ou dos dados e a condição que muda o resultado. Distinga o que só se explica depois. A comparação final usará todas as tarefas." };
      if (!fits(page)) {
        if (group.length === 1) throw tooLarge("Recupere a tarefa completa antes de decidir se falta prática.");
        const middle = Math.ceil(group.length / 2);
        await review(group.slice(0, middle));
        await review(group.slice(middle));
        return;
      }
      const { decisoes } = await send(page);
      if (!Array.isArray(decisoes) || decisoes.length !== group.length || !group.every((task, i) => {
        const answer = decisoes[i];
        return answer?.posicao === task.posicao && answer.operacao?.trim?.() && answer.efeito?.trim?.() &&
          quotedIn([task.pergunta, ...questionPassages({ content: task.tarefa })].filter(Boolean), answer.trecho);
      })) throw invalid("Localize em cada tarefa a operação que ela exige.");
      decisions.push(...decisoes);
    };
    await review(tarefas);
    delete query.tarefas;
    query.decisoes = decisions;
    if (!fits(query)) throw tooLarge("A comparação das decisões ainda não cabe. Preserve as práticas até conferi-las.");
  }
  const check = await send(query);
  if (replacing) {
    if (check.decisao !== "corrigir" || check.posicao !== choice.posicao ||
        !requisitos.some(r => r.posicao === check.requisito) || !check.motivo?.trim?.()) {
      throw invalid("Identifique a operação a preservar na correção e a posição da tarefa.");
    }
    return { ...choice, requisito: check.requisito, motivo: choice.motivo + " " + check.motivo };
  }
  if (check.decisao === "suficiente") return { acao: "gravar" };
  if (typeof check.motivo === "string" && check.motivo.trim()) {
    if (check.decisao === "corrigir" && tasks.some(t => t.posicao === check.posicao)) {
      return { ...choice, posicao: check.posicao, motivo: check.motivo };
    }
    if (check.decisao === "incluir" && requisitos.some(r => r.posicao === check.requisito)) {
      return { ...choice, motivo: check.motivo, requisito: check.requisito };
    }
  }
  throw invalid("Vincule a nova operação ao requisito deste foco ou corrija a tarefa na posição existente.");
}

// Promoting a premise from an exercise to the theory can make an invented
// convention look authoritative. Test the proposed rule without the example
// first. Redirect only after locating it in a specific, still-current task.
export async function teachingRepair(proposal, context, material, send, fits, job) {
  // A replacement addresses the absolute unit, not an ordinal within the
  // practices. Resolve a conflict before asking for incompatible content.
  const wanted = { teoria: "theory", pratica: "practice" }[proposal.elemento];
  if (wanted === "practice" && proposal.posicao == null) await checkExtraPractice(context, material, send, fits, job);
  if (wanted && proposal.posicao) {
    const unit = material.unidades.find(item => item.posicao === proposal.posicao);
    const previous = unit?.conteudo?.role;
    const teaching = unit?.aplicacaoPedagogica;
    if (previous && previous !== wanted && (teaching?.ideiasIntroduzidas?.length || teaching?.praticas?.length)) {
      const positions = material.unidades.filter(item => item.conteudo?.role === wanted).map(item => item.posicao);
      throw invalid("A posição " + proposal.posicao + " é de " + (previous === "theory" ? "teoria" : "prática") +
        " e perderia o ensino ou a tarefa. Para corrigir " + proposal.elemento + ", confira as posições existentes (" +
        (positions.join(", ") || "nenhuma") + "). Só se faltar uma operação, omita posicao para acrescentar ou use antesDe para inserir.");
    }
  }
  if (proposal.elemento !== "teoria" || !proposal.posicao || !context.biblioteca?.length) return proposal;
  const examples = material.unidades.filter(item => item.conteudo?.role === "practice")
    .map(({ posicao, conteudo }) => ({ posicao, conteudo }));
  if (!examples.length) return proposal;
  const sources = context.biblioteca.flatMap(book => book.trechos?.map(item => item.trecho) ?? [])
    .filter(value => typeof value === "string" && value.trim());
  if (!sources.length) return proposal;
  const theory = material.unidades.find(u => u.posicao === proposal.posicao && u.conteudo?.role === "theory")?.conteudo;
  const query = teachingBasis(sources, proposal.motivo, theory);
  if (theory && !fits(query)) delete query.teoriaEmEdicao;
  // The ordinary large-document review uses the complete pairs in their
  // windows. A partial source cannot establish that a convention is absent.
  if (!fits(query)) return proposal;
  const result = await send(query);
  if (result?.tipo === "editorial") return proposal;
  if (result?.tipo === "fundamentada" && typeof result.trecho === "string" &&
      result.trecho.trim() && sources.some(text => text.includes(result.trecho))) return proposal;
  const issue = "Confira a regra proposta na obra antes de mudar a teoria. Se a premissa foi criada para o exercício, reveja o exercício sem convertê-la em regra geral.";
  if (result?.tipo !== "sem_base") throw invalid(issue);
  const check = teachingConflict(sources, examples, proposal.motivo, theory);
  if (theory && !fits(check)) delete check.teoriaEmEdicao;
  if (!fits(check)) throw invalid(issue);
  const next = await send(check);
  // A second reader can dispute the first reader's classification. Require
  // evidence from the right surface. This only allows a draft correction.
  if (next?.decisao === "ensino" && typeof next.motivo === "string" && next.motivo.trim() &&
      typeof next.trecho === "string" && next.trecho.trim().length >= 4) {
    if (next.tipo === "fundamentada" && quotedIn(sources, next.trecho)) return proposal;
    if (next.tipo === "editorial" && check.teoriaEmEdicao &&
        hasPassage({ unidade: { conteudo: theory } }, next.trecho)) return proposal;
  }
  const entry = examples.find(item => item.posicao === next?.posicao);
  if (next?.decisao !== "pratica" || !entry || typeof next.trecho !== "string" || !next.trecho.trim() ||
      typeof next.motivo !== "string" || !next.motivo.trim() ||
      !hasPassage({ unidade: entry }, next.trecho)) throw invalid(issue);
  return { elemento: "pratica", posicao: entry.posicao, motivo: next.motivo };
}
