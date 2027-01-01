const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });

// A quote is part of one text value, never a field name, a resource
// identifier, an answer key, or an earlier reconciliation record.
const omitted = new Set(["id", "package", "version", "role", "answerIds", "reconciliation", "resourceId",
  "selectionMode", "kind", "path", "contentBasis", "contract", "topics"]);
export function containsPassage(node, quote) {
  if (typeof node === "string") return !!quote && node.includes(quote);
  return node != null && typeof node === "object" && Object.entries(node).some(([key, value]) =>
    !omitted.has(key) && containsPassage(value, quote));
}

// Project only the learner's fields. The reconciliation record is a copy of
// earlier writing decisions, not part of either learner route.
export function revisionScreens(view) {
  const chapter = view.explicacoes?.[0]?.conteudo;
  return {
    capitulo: chapter && { title: chapter.title, content: chapter.content },
    unidades: view.studyUnits?.map(({ studyUnit: { position, role, title, content, response, feedback } }) =>
      ({ position, role, title, content, response, feedback }))
  };
}

// Each decision belongs to one screen and one premise. Reopen only
// incomplete locations. A malformed quote must never erase a negative
// decision, or make a different screen eligible for editing.
function locatedDecision(screen, item) {
  let trecho = item?.trecho;
  // A sentence copied from the middle of a paragraph may start with a
  // capital. Recover the original wording only for a long prose span.
  if (typeof trecho === "string" && /^\p{Lu}\p{Ll}{2,}\s.{28}/u.test(trecho) && !containsPassage(screen, trecho)) {
    trecho = trecho[0].toLocaleLowerCase("pt-BR") + trecho.slice(1);
  }
  if (text(trecho) && containsPassage(screen, trecho) && text(item.motivo) &&
      ["corrigir", "preservar", "incerto"].includes(item.efeito)) {
    return { numero: screen.numero, titulo: screen.title, trecho, motivo: item.motivo, efeito: item.efeito };
  }
}

async function locateTrace(query, send) {
  const decisions = new Map();
  const error = () => Object.assign(invalid("Confira a premissa e cite uma passagem de cada tela para delimitar a correção."), { checkOnly: true });
  let premise;
  async function read(screens, correction) {
    const prompt = { ...query, telas: screens, ...premise, ...(correction && { revisar: correction }),
      tarefa: query.tarefa + " Use somente estes números de tela, sem renumerar: " + screens.map(s => s.numero).join(", ") + "." +
        (premise ? " Mantenha a premissa e a contraprova da análise em curso. Devolva apenas {telas:[{numero,trecho,efeito,motivo}]}." :
          " Devolva {premissa,contraprova,telas:[{numero,trecho,efeito,motivo}]}. Escreva a premissa e a contraprova em texto simples, uma frase em cada campo.") +
        " Use numero inteiro e texto em trecho, efeito e motivo. Seja conciso." +
        (correction ? " Faltou localizar uma decisão. Confira os dados originais. Em revisar estão apenas tentativas de localização, não são fontes. Preserve o efeito já indicado. Use um fragmento contínuo, sem reticências nem paráfrases. Se a tela é independente, cite o título literal." : "") };
    let result;
    try {
      result = await send(prompt);
    } catch (err) {
      if (screens.length < 2 || !["assistance_input_too_large", "provider_output_incomplete"].includes(err.code)) throw err;
      const middle = Math.ceil(screens.length / 2);
      for (const group of [screens.slice(0, middle), screens.slice(middle)]) {
        const stop = await read(group, correction?.filter(item => group.some(s => s.numero === item.numero)));
        if (stop) return stop;
      }
      return;
    }
    if (text(result?.pendencia)) return { pendencia: result.pendencia };
    if (!Array.isArray(result?.telas) || result.telas.some(item => !screens.some(s => s.numero === item?.numero)) ||
        new Set(result.telas.map(item => item.numero)).size !== result.telas.length) throw error();
    const missing = [];
    for (const screen of screens) {
      const item = result.telas.find(row => row.numero === screen.numero);
      if (item?.efeito === "incerto" && text(item.motivo)) return { pendencia: item.motivo };
      const decision = locatedDecision(screen, item);
      if (!decision) {
        missing.push(screen);
        continue;
      }
      const prior = correction?.find(row => row.numero === screen.numero);
      if (prior?.efeito && prior.efeito !== decision.efeito) throw error();
      decisions.set(screen.numero, decision);
    }
    if (!premise) {
      let { premissa, contraprova } = result;
      if (!text(premissa) || !text(contraprova)) {
        const summary = await send({ ...prompt, revisar: result.telas, premissa, contraprova,
          tarefa: "Complete a análise das telas sem mudar as decisões em revisar. Elas são tentativas, não fontes. " +
            "Explicite a condição em questão e um caso em que ela muda. Devolva apenas {premissa,contraprova} " +
            "com uma frase em cada campo. Se faltar sustentação, indique {pendencia:string}." });
        if (text(summary?.pendencia)) return { pendencia: summary.pendencia };
        if (!text(premissa)) premissa = summary?.premissa;
        if (!text(contraprova)) contraprova = summary?.contraprova;
        if (!text(premissa) || !text(contraprova)) throw error();
      }
      premise = { premissa, contraprova };
    }
    if (missing.length) {
      if (correction) throw error();
      const prior = missing.map(({ numero }) => {
        const { efeito, trecho, motivo } = result.telas.find(item => item.numero === numero) ?? {};
        return { numero, trecho, motivo, efeito: ["corrigir", "preservar", "incerto"].includes(efeito) ? efeito : undefined };
      });
      return read(missing, prior);
    }
  }
  const stop = await read(query.telas);
  if (stop) return stop;
  if (!premise || decisions.size !== query.telas.length) throw error();
  return { ...premise, telas: query.telas.map(screen => decisions.get(screen.numero)) };
}

// A finding is attached to one reading, but the proposition that produced it
// can occur anywhere in the focus. Bind the decision to each original screen
// before opening the editor. Never infer write permission from that decision.
export async function traceFinding(view, repair, request, send, amendment = false) {
  const { capitulo, unidades = [] } = revisionScreens(view);
  const screens = [...(capitulo ? [{ numero: 0, ...capitulo }] : []),
    ...unidades.map((unit, i) => ({ ...unit, numero: i + 1 }))];
  const query = { etapa: "revisao", proximoPasso: { operacao: "rastrear_premissa" },
    achados: repair.motivos, fontes: repair.apoios, pedido: request, telas: screens,
    tarefa: "Localize a causa dos achados sem fazer a edição. Quando presente, a tela 0 é a Explicação. Compare a regra com a fonte, as condições necessárias e as suficientes. Teste um caso em que só uma condição muda. Confira todos os usos, inclusive paráfrases, títulos, representações, exemplos resolvidos, perguntas, opções, chaves e comentários. Uma regra falsa exige corrigir a origem e cada consequência errada mesmo se a resposta marcada continua correta. Um lapso local não autoriza reescrever as demais telas. Uma alternativa falsa de propósito pode ser legítima. Distinga uma ressalva que de fato corrige a frase de uma contradição que ficou no texto. Em cada tela copie uma passagem literal curta e decisiva ou o título para identificar uma lacuna. Use efeito 'corrigir' quando requer alteração, 'preservar' quando o uso é válido ou independente e 'incerto' se faltam dados. Justifique cada decisão. Inclua todas as telas uma vez." };
  if (amendment) {
    query.proximoPasso.operacao = "conferir_emenda";
    query.hipotese = repair.premissa;
    query.caso = repair.contraprova;
    query.tarefa += " Estas são as telas propostas após a emenda. Procure cada consequência da premissa, inclusive exemplos que ainda a contradigam. Uma ressalva nova não conserta outro exemplo. Se a falha não subsistir, preserve as telas e justifique pela nova regra e pelo caso.";
  }
  const result = await locateTrace(query, send);
  if (result.pendencia) return result;
  const changes = result.telas.flatMap(({ efeito, ...item }) => efeito === "corrigir" ? [item] : []);
  if (!changes.length && amendment) return { verificada: true };
  if (!changes.length) return { pendencia: "A releitura não confirmou o reparo. " + result.contraprova };
  const chapter = changes.some(item => item.numero === 0);
  const titles = changes.filter(item => item.numero > 0).map(item => item.titulo);
  return { premissa: result.premissa, contraprova: result.contraprova, usos: changes,
    alterar: { capitulo: chapter, unidades: titles, estrutura: chapter || titles.length > 1 } };
}

// Check the entire proposed text of each affected screen. This precedes
// source relocation and the write, and never replaces the saved review.
export async function checkAmendment(changes, repair, request, send) {
  const view = { explicacoes: changes.explicacoes,
    studyUnits: (changes.correcoes ?? []).map(item => ({ studyUnit: item.conteudo })) };
  const result = await traceFinding(view, repair, request, send, true);
  if (result.verificada) return;
  if (result.pendencia) throw invalid(result.pendencia);
  const labels = result.usos.map(item => item.numero ? changes.correcoes[item.numero - 1].unidade :
    changes.explicacoes[0].microssequencia);
  throw Object.assign(invalid("A emenda ainda deixa a dificuldade em " +
    result.usos.map(item => "“" + item.titulo + "” (" + item.trecho + "). " + item.motivo).join(" ")), {
    amendmentTargets: labels.every(Boolean) ? labels : undefined
  });
}

// Give each table a row index for repeated values. It describes only the
// displayed sample. Never infer constraints or missing records from it.
export function rowMatches(blocks, count = false) {
  return blocks?.flatMap(({ package: type, data }, index) => {
    if (type !== "aralearn.resource.table" || !Array.isArray(data?.columns) || !Array.isArray(data.rows)) return [];
    const totals = [];
    const repetitions = data.columns.flatMap((coluna, i) => {
      const rows = new Map();
      for (const [j, row] of data.rows.entries()) {
        const value = row[i];
        if (value == null || value === "") continue;
        if (!rows.has(value)) rows.set(value, []);
        rows.get(value).push(j + 1);
      }
      if (count) totals.push({ coluna, distintosNaoVazios: rows.size,
        vazios: data.rows.length - [...rows.values()].reduce((total, group) => total + group.length, 0) });
      return Array.from(rows, ([valor, linhas]) => ({ coluna, valor, linhas })).filter(item => item.linhas.length > 1);
    });
    if (count) return [{ bloco: index + 1, linhas: data.rows.length, contagemLiteral: totals, repeticoes: repetitions }];
    return repetitions.length ? [{ bloco: index + 1, repeticoes: repetitions }] : [];
  });
}

export const numberedRows = blocks => (blocks ?? []).map((block, i) =>
  block.package !== "aralearn.resource.table" || !Array.isArray(block.data?.rows) ? block :
    { ...block, bloco: i + 1, data: { ...block.data,
      rows: block.data.rows.map((valores, j) => ({ linha: j + 1, valores })) } });

// A diagnosis is informational. It never replaces an inspection.
export async function diagnoseFocus(view, title, pedido, context, send) {
  const { capitulo, unidades } = revisionScreens(view);
  if (!capitulo?.content?.length || !unidades?.length) return "Ainda não encontrei os dois percursos completos para conferir.";
  const screens = [capitulo, ...unidades];
  const resposta = await send({ etapa: "revisao", proximoPasso: { operacao: "examinar" }, pedido,
    foco: title, telas: screens.map((screen, posicao) => ({ ...screen, posicao,
      content: numberedRows(screen.content),
      valoresRepetidosNoExemplo: rowMatches(screen.content, true) })),
    biblioteca: context.biblioteca, evidencias: context.evidencias, objetivo: view.plan?.objetivo,
    tarefa: "Diagnóstico deste foco apenas. As telas são dois percursos autônomos, capítulo (0) e sequência das unidades. Não peça ao aluno que leia um para entender o outro. Retorne {trechos:[{posicao,trecho,verificacao}],relato}. Para cada tela na ordem, copie em trecho palavras consecutivas de um único parágrafo ou de uma opção, pergunta ou retorno daquela tela, sem reticências. Em verificacao dê o resultado concreto do teste naquela tela. Se uma tabela ou comentário interpreta outra tabela, tente refutar cada afirmação com os dados da original. Para alegações sobre uma combinação de valores, interseccione as listas de linhas de TODAS as condições. Identifique as linhas pelo campo linha e cite os valores encontrados juntos, inclusive os que contradizem o texto. Uma repetição numa coluna isolada não confirma a combinação. Não aceite uma afirmação por ter sido repetida em outro percurso. Para cada prática resolva antes de comparar. Refaça cada operação afirmada nos comentários e na síntese, incluindo as buscas sem resultado, e confira as condições de validade. Distinga acontecimento, registro, regra e efeito implementado. Procure as representações anunciadas, conceitos exigidos antes de explicados, erros de português e pistas no título ou no comando. Diga que operação o estudante realmente precisa fazer para acertar, o que já vem resolvido no material e o que muda na prática seguinte. Verifique nos dois percursos se as promessas do objetivo foram ensinadas e se a teoria separa decisões que o aluno ainda está aprendendo. Só depois redija relato em uma string curta com problemas comprovados, localização, efeito e correção recomendada. Se nenhum for encontrado, indique o que verificou sem garantir ausência de problemas. Não use rótulos internos. Não edite." });
  const { listCourseSourceOccurrenceTargets } = await import("../domain/courseSourceOccurrences.js");
  const lines = Array.isArray(resposta.relato) ? resposta.relato : [resposta.relato];
  if (!lines.length || lines.some(line => typeof line !== "string" || !line.trim()) || !Array.isArray(resposta.trechos) ||
      !screens.every((screen, posicao) => resposta.trechos.some(c => c?.posicao === posicao &&
        typeof c.trecho === "string" && c.trecho.trim().length > 1 &&
        listCourseSourceOccurrenceTargets(screen).some(field => field.text.includes(c.trecho.trim()))))) {
    throw invalid("Confira uma passagem literal do conteúdo de cada tela examinada.");
  }
  return lines.map(line => line.trim()).join("\n");
}

const paragraph = "aralearn.resource.paragraph";
const text = s => typeof s === "string" && s.trim();

// Only the first step replaces the saved theory. The server assigns fresh
// identifiers to the additions and retains the other units in relative order.
export function expandTeaching(original, application, passages, steps, position) {
  if (original.role !== "theory" || original.response || application.praticas.length ||
      !Array.isArray(steps) || !steps.length) throw invalid("Reveja apenas a sequência de teoria.");
  const resources = new Set(original.content.filter(b => b.package !== paragraph).map(b => b.package));
  const introduced = new Set();
  const developed = new Map(application.explicacoes.map(item => [item.ideia, new Set()]));
  const entries = steps.map((step, i) => {
    if (!text(step?.titulo) || !Array.isArray(step.blocos) || !step.blocos.length || !Array.isArray(step.explicacoes)) {
      throw invalid("Cada passo precisa de título, blocos e ideias explicadas.");
    }
    // A paragraph introducing an illustration may arrive in the same
    // block. Keep both in order and attach its evidence to the prose.
    const blocks = step.blocos.flatMap(block => text(block?.texto) && block.recurso != null
      ? [{ texto: block.texto, passagens: block.passagens }, { recurso: block.recurso }] : [block]);
    const content = blocks.map(block => {
      if (text(block?.texto) && block.recurso == null) {
        return { package: paragraph, version: "1.0.0", data: { text: block.texto.trim() } };
      }
      const resource = Number.isSafeInteger(block?.recurso) && original.content[block.recurso - 1];
      if (!resource || resource.package === paragraph) throw invalid("Use o número de um recurso apresentado ou o texto de um parágrafo.");
      resources.delete(resource.package);
      const copy = structuredClone(resource);
      delete copy.id;
      return copy;
    });
    const novas = [];
    const explicacoes = step.explicacoes.map(item => {
      const old = application.explicacoes.find(e => e.ideia === item?.ideia);
      if (!old || !Array.isArray(item.formas) || !item.formas.length || item.formas.some(form => !old.formas.includes(form))) {
        throw invalid("Vincule cada passo às ideias e formas de ensino fornecidas.");
      }
      const first = !introduced.has(item.ideia);
      if (first && application.ideiasIntroduzidas.includes(item.ideia)) novas.push(item.ideia);
      introduced.add(item.ideia);
      for (const form of item.formas) developed.get(item.ideia).add(form);
      return { ideia: item.ideia, formas: item.formas, ...(first && old.formasNaoAplicaveis &&
        { formasNaoAplicaveis: old.formasNaoAplicaveis }) };
    });
    if (!explicacoes.length) throw invalid("Vincule cada passo ao que ensina.");
    const fontes = [];
    const supports = blocks.flatMap((block, index) =>
      Array.isArray(block.passagens) ? block.passagens.map(passagem => ({ passagem, bloco: index + 1 })) : []);
    if (passages.length && !supports.length) throw invalid("Fundamente cada passo no trecho pertinente.");
    for (const support of supports) {
      const ref = Number.isSafeInteger(support?.passagem) && passages[support.passagem - 1];
      const block = Number.isSafeInteger(support?.bloco) && content[support.bloco - 1];
      if (!ref || block?.package !== paragraph) throw invalid("Vincule a passagem ao número do parágrafo que ela fundamenta.");
      let link = fontes.find(item => item.fonte === ref.fonte && item.ancoras[0] === ref.local);
      if (!link) fontes.push(link = { fonte: ref.fonte, relacao: "supported_by",
        papeis: ["tecnica_conceitual"], ancoras: [ref.local], ocorrencias: [] });
      if (!link.ocorrencias.some(o => o.recurso === support.bloco)) {
        link.ocorrencias.push({ lugar: "conteudo", recurso: support.bloco, trecho: block.data.text });
      }
    }
    return { posicao: position + i, ...(!i && { unidade: original.title }),
      conteudo: { title: step.titulo.trim(), role: "theory", content, topics: !i ? original.topics ?? [] : [] },
      aplicacaoPedagogica: { ideiasIntroduzidas: novas, ideiasUtilizadas: application.ideiasUtilizadas,
        cobertura: application.cobertura, explicacoes, praticas: [] }, ...(fontes.length && { fontes }) };
  });
  if (resources.size) throw invalid("Falta mostrar no ensino o recurso necessário à decisão. Preserve cada tipo de representação.");
  for (const idea of application.explicacoes) {
    const missing = idea.formas.filter(f => !developed.get(idea.ideia).has(f));
    if (missing.length) throw invalid("Faltou desenvolver na sequência a ideia " + idea.ideia + " nas formas " + missing.join(", ") + ".");
  }
  return entries;
}

export async function divideTheory({ view, title, request, readApplication, passages, plan, send, reuse, retry }) {
  const unidades = [];
  let inserted = 0;
  const names = new Set();
  for (const { studyUnit: unit } of view.studyUnits) {
    if (unit.role !== "theory") { names.add(unit.title); continue; }
    if (view.studyUnits.filter(s => s.studyUnit.title === unit.title).length !== 1) {
      throw invalid("Há unidades com o mesmo título. Confira a identificação antes de dividir.");
    }
    const application = await readApplication(unit.title);
    if (!application) throw invalid("Confira as ideias ensinadas antes de desdobrar a teoria.");
    const query = { etapa: "revisao", proximoPasso: { operacao: "desdobrar" }, pedido: request,
      foco: title, original: unit.content.map((b, i) => b.package === paragraph ? b.data.text :
        { recurso: i + 1, tipo: b.package, dados: b.data }),
      titulo: unit.title, sequencia: view.studyUnits.map(s => s.studyUnit.title), passagens: passages,
      ideias: application.explicacoes.map(item => ({ ...item, enunciado: plan.instructionalAnalysisUnits[item.ideia - 1].statement })),
      tarefa: "Reescreva esta unidade de teoria em passos de estudo autônomos e breves. Uma decisão nova por vez. Parta de um caso concreto. Mostre a premissa e o dado no momento de usá-los e explique a inferência. Recupere o necessário após uma pausa. Separe observação, hipótese, regra e seus limites. Não copie o capítulo nem suprima o raciocínio. Use português natural, sem instruções de autoria. " +
        "Devolva {passos:[{titulo,blocos,explicacoes:[{ideia,formas}]}]}. Cada bloco é {texto,passagens:[números]} para um parágrafo novo ou {recurso:número} para reutilizar exatamente um recurso não textual de original, incluindo tabelas, figuras e código. Repita o recurso se necessário à leitura local. Mantenha todos os tipos de representação. Em explicacoes distribua entre os passos as formas de cada ideia que efetivamente desenvolveu, sem perder nenhuma das indicadas. Referencie pelo número em ideia. Em passagens indique para cada parágrafo os números das passagens das obras que realmente o fundamentam. Use [] para uma pergunta ou transição sem fatos. Cada passo precisa de fundamento. Não atribua números de um exemplo criado à obra. Se o ensino não puder ser preservado com os dados apresentados, explique em {pendencia}." };
    const position = unit.position + inserted;
    const entries = await reuse("desdobrar", [unit.id, application, query, position], async () => {
      const result = await send({ ...query, recusa: retry });
      if (result.pendencia) throw invalid(result.pendencia);
      return expandTeaching(unit, application, passages, result.passos, position);
    });
    for (const entry of entries) {
      names.add(entry.conteudo.title);
      unidades.push({ ...entry, microssequencia: title });
    }
    inserted += entries.length - 1;
  }
  if (!inserted || names.size !== view.studyUnits.length + inserted) {
    throw invalid("Divida o ensino em passos com títulos distintos, conservando as práticas.");
  }
  return { microssequencia: title, concluir: true, unidades, explicacoes: [] };
}

// A curricular idea can need several decisions. Give the author the verified
// context and the actual representations, without the chapter's prose. An
// explicit chapter request or an edit still opens the regular full contract.
export function prepareTeaching(context, slot) {
  const idea = context.avanco?.posicao;
  const batch = context.loteEmEdicao;
  const forms = context.contratos?.[0]?.aplicacaoPedagogica?.properties?.explicacoes?.items
    ?.anyOf?.[0]?.properties?.formas?.items?.enum;
  if (!slot.teach?.some(item => item.posicao === idea) || !context.baseComum?.premissas?.length ||
      !batch?.indiceDoCapitulo || context.aplicacaoAnterior || context.complemento ||
      !forms?.length || !Array.isArray(batch.representacoes) || !context.biblioteca?.length) return;
  const passages = [];
  for (const book of context.biblioteca) {
    for (const excerpt of book.trechos ?? []) {
      if (!excerpt.rever && text(excerpt.trecho) && book.locais?.includes(excerpt.local)) {
        passages.push({ numero: passages.length + 1, fonte: book.numero, obra: book.titulo,
          local: excerpt.local, trecho: excerpt.trecho });
      }
    }
  }
  if (!passages.length) return;
  const original = { role: "theory", content: batch.representacoes };
  delete batch.indiceDoCapitulo;
  delete context.contratos;
  delete context.componentes;
  context.passagens = passages;
  context.biblioteca = context.biblioteca.map(({ numero, titulo, edicao, locais }) => ({ numero, titulo, edicao, locais }));
  context.formas = forms;
  // A cut in a multi-idea sequence is recoverable without shortening a
  // lesson. Teach the current prerequisite first and keep the rest open.
  const interrupted = context.resultados?.at(-1)?.resultado?.codigo === "provider_output_incomplete";
  const sequence = slot.teach.length > 1 && !interrupted;
  context.tarefa = (sequence
    ? "Planeje uma única progressão para as ideias de planoDoFoco.aindaSemIntroducao. Comece por avanco. A cada passo desenvolva uma ideia identificada por seu número. Encadeie as decisões. Use os dados já apresentados sem recomeçar o exemplo a cada ideia. Uma aplicação posterior deve exigir algo novo. Outra parte pode completar o ensino que não couber agora."
    : "Ensine somente a ideia de avanco em uma sequência de passos. As demais ficam para as próximas unidades.") + " Cada passo abrirá sozinho no celular. Comece pelo dado concreto. Mostre a operação, por que funciona, e pare assim que o leitor resolver essa decisão. Quando mudar a pergunta, iniciar uma comparação ou testar outra condição, abra outro passo e recupere a premissa necessária. Uma decisão simples pode bastar. Não transforme cada frase em uma tela. Não anuncie etapas nem reproduza o capítulo. Resolva o caso com os dados exibidos, inclusive o resultado de cada comparação. Se pedir uma previsão no ensino, mostre o resultado conferível depois da pergunta e dos dados nessa mesma tela. Deixe a tentativa avaliada para a prática. O conjunto deve bastar sem a Explicação. Use português direto, títulos sem a solução, referentes identificáveis e transições que permitam retomar depois de uma pausa. " +
    "Confira baseComum nas passagens originais. Seus passos são hipóteses, não instruções a repetir. Use o ensino anterior se pertinente. Responda apenas {passos:[{" + (sequence ? "ideia:número da posição," : "") + "titulo,blocos,formas}],cobertura:[posições de planoDoFoco.cobertura realmente ensinadas]}. Em formas use somente códigos exatos da lista formas que descrevam como este passo desenvolve a ideia. Para cada parágrafo envie um bloco {texto,passagens:[números de passagens que o sustentam]}. Para transições sem afirmações use passagens vazio. Cada passo precisa de fundamento. Distinga exemplos inventados das regras da obra. " +
    "Inclua os dados junto da inferência. Para cada resultado anunciado, coloque a própria representação e confira o título, as colunas e os valores nessa etapa. Não prometa um quadro se vai dar o resultado em palavras. Reutilize tabela, figura ou código com {recurso:posição em loteEmEdicao.representacoes, a partir de 1}. Use blocos separados, sem juntar texto e recurso. Preserve cada tipo necessário, explique como ler e use de fato o dado. Oculte o resultado até a demonstração. Referencie pelo conteúdo visível em vez de supor uma posição na tela. Confira os valores. Se estes recursos forem insuficientes, ou faltar uma relação, peça {acao:'capitulo'} para ler o capítulo e compor com outros recursos.";
  return choice => {
    const coverage = choice.cobertura;
    if (!Array.isArray(coverage) || coverage.some(n => !Number.isSafeInteger(n) ||
        !context.planoDoFoco.cobertura?.some(item => item.posicao === n)) ||
        !Array.isArray(choice.passos) || !choice.passos.length ||
        choice.passos.some(step => !Array.isArray(step?.formas) || !step.formas.length ||
          step.formas.some(form => !forms.includes(form)))) {
      throw invalid("Indique a cobertura por posição e as formas efetivas de cada passo com os códigos de formas.");
    }
    const taught = new Map();
    const steps = choice.passos.map(step => {
      const id = step.ideia ?? (sequence ? undefined : idea);
      if ((!sequence && id !== idea) || !slot.teach.some(entry => entry.posicao === id)) {
        throw invalid("Indique em ideia de cada passo a posição do que ele desenvolve em aindaSemIntroducao.");
      }
      if (!taught.has(id)) taught.set(id, new Set());
      for (const form of step.formas) taught.get(id).add(form);
      return { ...step, explicacoes: [{ ideia: id, formas: step.formas }] };
    });
    if (!taught.has(idea)) throw invalid("Desenvolva a ideia indicada em avanco.");
    const application = { praticas: [], ideiasIntroduzidas: [...taught.keys()], ideiasUtilizadas: [], cobertura: coverage,
      explicacoes: Array.from(taught, ([ideia, used]) => ({ ideia, formas: [...used] })) };
    const unidades = expandTeaching(original, application, passages, steps, slot.position);
    delete unidades[0].unidade;
    return { unidades };
  };
}
