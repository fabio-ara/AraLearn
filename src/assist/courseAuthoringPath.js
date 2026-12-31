import { completeContent } from "./courseAuthoringRepairCatalog.js";
import { encodeEvidenceDescription } from "../domain/courseDesignParameters.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../resources/catalog/resourceCatalog.js";
import { bindUnitGuide, chapterLocalIndex, unitGuideForChapter } from "./courseAuthoringGuide.js";

export { bindUnitGuide };

// Decide a group together. Each record still goes through its own
// authorized human task. Only a confirmed receipt advances the group.
const idea = "manter_unidade_analise";
const evidence = "manter_requisito_evidencia";
const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });
const representationGuidance = "Corrija somente representacoes, conservando o item: mantenha enunciado e descrição literais. " +
  "Copie do catálogo uma referência exata de recurso de conteúdo, com versão; não invente nomes nem substituições fora do catálogo.";
const contentReferences = new Set(RESOURCE_PACKAGE_REGISTRY.listCatalog({ slot: "content" })
  .filter(item => item.authoringEligibility === "current")
  .map(item => item.id + "@" + item.version));

function representationError(detail) {
  return invalid(detail + " " + representationGuidance);
}

function validDesignItem(item, { direct = false, evidenceItem = false } = {}) {
  return typeof item?.enunciado === "string" && item.enunciado.trim() &&
    typeof item?.descricao === "string" && item.descricao.trim() && Object.keys(item).every(key =>
      key === "enunciado" || key === "descricao" || evidenceItem && key === "representacoes" ||
      direct && key === "operacao");
}

function designItem(item) {
  return { enunciado: item.enunciado, descricao: item.descricao,
    ...(Object.hasOwn(item, "representacoes") && { representacoes: structuredClone(item.representacoes) }) };
}

function queuedItemError() {
  return invalid("Há um item da fila aguardando aplicação. Preserve a fila e corrija primeiro o itemPendente, " +
    "conservando o enunciado e a descrição; não crie nem edite outro item antes de concluí-la.");
}

function queryOnly(answer) {
  return ["guia", "pagina", "ler", "original", "pendencia", "responder"].includes(answer?.acao) ||
    answer?.acao === "operar" && typeof answer.operacao === "string" && answer.operacao.startsWith("consultar_");
}

function queuedCommand(job, step, answer) {
  const pending = job.sequence?.items?.[0];
  const args = answer?.argumentos;
  return Boolean(pending && answer?.acao === "operar" && answer.operacao === step.operacao &&
    args && typeof args === "object" && !Array.isArray(args) && args.operacao === "criar" && args.item == null &&
    args.enunciado === pending.enunciado && args.descricao === pending.descricao);
}

// Confere o contrato estruturado e as referências instaladas antes de uma
// escrita. `current`, quando informado, é o item pendente cujos campos podem
// ser conferidos antes de substituí-lo na fila.
export function validateDesignRepresentations(item, current) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw representationError("O item precisa ser um objeto com representacoes.");
  }
  if (current) {
    for (const field of ["enunciado", "descricao"]) {
      if (item[field] !== current[field]) {
        throw representationError("Não altere o enunciado nem a descrição do item da fila.");
      }
    }
  }
  if (!Object.hasOwn(item, "representacoes") && ["editar", "remover"].includes(item.operacao)) return;
  const representacoes = item.representacoes;
  if (!representacoes || typeof representacoes !== "object" || Array.isArray(representacoes)) {
    throw representationError("representacoes precisa ser um objeto com explicacao e/ou unidades em listas.");
  }
  if (Object.keys(representacoes).every(key => ["explicacao", "unidades"].includes(key)) &&
      Object.values(representacoes).every(Array.isArray)) {
    for (const refs of Object.values(representacoes)) {
      for (const ref of refs) {
        if (!contentReferences.has(ref)) {
          throw representationError("A representação " + JSON.stringify(ref) +
            " não é uma referência exata de recurso de conteúdo elegível do catálogo.");
        }
      }
    }
  }
  if (!representacoes.explicacao?.length && !representacoes.unidades?.length &&
      !["editar", "remover"].includes(item.operacao)) {
    throw representationError("Escolha ao menos uma referência de conteúdo para o ensino, inclusive quando é apenas prosa.");
  }
  try {
    encodeEvidenceDescription("", representacoes);
  } catch {
    throw representationError("Em representacoes use somente explicacao e unidades, sem duplicar referências completas.");
  }
}

// Re-evaluate a proposed binding before any text is attached. Equivalent
// requirements may name different resources for the same decision.
export async function checkReusedDesign(choice, context, send) {
  const { indiceConfirmado: index, pedido, proximoPasso } = context;
  const { analise, evidencias } = choice;
  if (!Array.isArray(analise) || !Array.isArray(evidencias) || !analise.length || !evidencias.length ||
      ![...analise, ...evidencias].every(Number.isSafeInteger) ||
      analise.length === 1 && evidencias.length === 1) return choice;
  const selected = (list, ids) => list.filter(item => ids.includes(item.posicao));
  const response = await send({ etapa: "revisao", proximoPasso: { operacao: "conferir_vinculo" }, pedido,
    foco: proximoPasso.foco,
    ideias: selected(index.ideias, analise).map(item => ({ ...item,
      jaIntroduzida: index.introducoes?.some(row => row.ideia === item.posicao) })),
    tarefas: selected(index.requisitos, evidencias).map(item => ({ ...item,
      representacoes: index.representacoes?.[item.posicao - 1] })),
    tarefa: "Para cada operação nova deste foco, selecione a ideia necessária e a tarefa que efetivamente a verifica. " +
      "Se duas entradas pedem o mesmo desempenho, escolha a de representação mais completa e não cobre duas vezes. " +
      "Não repita como tarefa um pré-requisito já aprendido se a tarefa nova o mobiliza. " +
      "Preserve todos os desempenhos distintos, exceções e representações necessárias nos dois percursos. " +
      "Informe {motivo,analise:[posições das ideias],evidencias:[posições das tarefas]} usando os números exibidos. " +
      "Se houver perda, mantenha cada item necessário." });
  for (const key of ["analise", "evidencias"]) {
    const refs = response?.[key];
    if (!Array.isArray(refs) || !refs.length || new Set(refs).size !== refs.length ||
        refs.some(n => !choice[key].includes(n))) {
      throw invalid("Confira o vínculo com as posições exibidas de cada lista.");
    }
  }
  return { ...choice, analise: response.analise, evidencias: response.evidencias };
}

export function designRequest(context, step, queue, refusal, requireCreation = false) {
  if (![idea, evidence].includes(step.operacao)) return;
  const isIdea = step.operacao === idea;
  // Creating an item assigns it to this one focus. In a longer mandate
  // distinguish the neighbouring objectives from the work being assigned.
  if (context.alvosConfirmados?.length > 1 && step.foco?.titulo) {
    context.outrosFocosDoPedido = context.alvosConfirmados.filter(title => title !== step.foco.titulo);
    context.alvosConfirmados = [step.foco.titulo];
    delete context.alcanceAceito;
  }
  const fields = isIdea ? "{enunciado,descricao}" : "{enunciado,descricao,representacoes:{explicacao:[...],unidades:[...]}}";
  if (!isIdea) {
    context.componentes = context.componentes.filter(item => item.lugares.includes("content"));
  }
  context.tarefa = "Use o objetivo e a cobertura de proximoPasso.foco como limite deste passo. Se o pedido global incluir metas de outro foco, reserve a operação nova para lá. Não transforme uma aplicação futura citada em relacoes em tarefa atual. Atenda a operação do foco e confira a cobertura, a ordem das dependências e a fonte. " +
    "Diferencie o que se pede ensinar do que se pede ao estudante demonstrar. Se só precisa decidir, ensine os motivos e avalie a decisão. Uma justificativa para autocorreção exige razão própria e critérios, nunca coleta implícita de texto. " +
    (isIdea ? "Quais decisões o aluno pode dominar separadamente? Se acertar uma delas ainda permite um erro conceitual distinto, planeje o que precisa ensinar antes de avançar. Ordene essas ideias do conhecido ao novo. Uma ideia é uma relação que se ensina, não uma atividade. Uma única regra de classificação com seus casos, fronteira e exemplos é uma ideia. Não desdobre casos da mesma regra, exercícios ou etapas de leitura em ideias artificiais. " :
      "Projete a tarefa antes de enumerar requisitos. Em cada descrição indique o que o aluno precisa obter e uma alteração concreta nos dados que mudaria sua resposta. Compare essa alteração à dos outros itens. Se a pergunta e o efeito da alteração coincidirem, descreva uma só tarefa com as condições necessárias. Exija ações diferentes para prever e para corrigir quando acertar uma não demonstrar a outra. Reúna numa mesma oportunidade operações que uma situação nova permite verificar juntas. Separe o que exige outra situação ou outra ação. Em enunciado identifique a operação sem fixar o exemplo. Em descricao, o dado decisivo, erro plausível e evidência do acerto. Em representacoes use somente referências exatas de conteúdo do catálogo necessárias em cada rota. Inclua ao menos uma referência de conteúdo, inclusive para prosa. Ao ensinar por texto, procure a referência de Texto explicado em componentes. Não inclua respostas nem recursos dispensáveis. ") +
    "Não crie exceções ou casos com rótulos fora dos existentes no documento para inventar dificuldade. Só ensine limites pertinentes ao pedido. Se o exercício e o feedback são os mesmos e a única diferença é trocar valores ou o sentido da classificação, conserve um item. Não invente casos externos ao domínio definido. Use português claro e nomes breves e específicos. Aponte o que será ensinado neste foco. Para criação responda {itens:[" + fields + "]}, na ordem didática. Para outro comando, use operar.";
  const index = context.indiceConfirmado;
  if (isIdea && !queue && !requireCreation && index?.requisitos?.length && index.ideias?.some((_, i) =>
    !index.introducoes?.some(entry => entry.ideia === i + 1))) {
    const number = list => list.map((enunciado, i) => ({ posicao: i + 1, enunciado }));
    context.indiceConfirmado = { ...index, ideias: number(index.ideias), requisitos: number(index.requisitos) };
    context.conferirRepertorio = true;
    context.tarefa = "Confira somente se as ideias e os requisitos já gravados permitem ensinar e exercitar todo o objetivo de proximoPasso.foco. " +
      "Examine as representações previstas em cada percurso. Não redija itens. Se o repertório já contempla o foco, " +
      "responda {acao:'vincular',analise:[posições das ideias],evidencias:[posições dos requisitos]}. " +
      "Use inteiros de cada lista de indiceConfirmado. Se houver enunciados equivalentes, escolha só o mais pertinente. " +
      "Não selecione tarefas reservadas a outros focos. Se precisar criar algo, devolva apenas {criar:true}.";
    return;
  }
  if (context.outrosFocosDoPedido?.length) {
    context.tarefa += " Cada item desta resposta ficará vinculado ao único foco de alvosConfirmados. " +
      "Exclua todos os itens de outrosFocosDoPedido. O aplicativo pedirá o plano de cada um deles separadamente.";
  }
  if (queue && refusal) {
    context.itemPendente = queue.items[0];
    context.tarefa += " A lista já foi planejada. Em vez dela devolva APENAS o itemPendente corrigido em " + fields +
      ". Preserve a competência e a descrição. Resolva a recusa sem recriar os itens já salvos.";
  }
  return queue && !refusal ? structuredClone(queue.items[0]) : undefined;
}

export function designBatch(job, step, answer, plan) {
  if (![idea, evidence].includes(step?.operacao)) return answer;
  const isEvidence = step.operacao === evidence;
  if (answer?.acao === "criar" && Array.isArray(answer.itens) &&
      Object.keys(answer).length === 2) answer = { itens: answer.itens };
  const direct = answer && typeof answer === "object" && !Array.isArray(answer) &&
    !answer.argumentos && (!answer.operacao || answer.operacao === "criar") &&
    ["enunciado", "descricao", "representacoes"].some(key => Object.hasOwn(answer, key));
  if (job.sequence && !Array.isArray(answer?.itens) && !direct && !queryOnly(answer) &&
      !queuedCommand(job, step, answer)) throw queuedItemError();
  if (answer?.acao === "operar") {
    if (isEvidence && answer.operacao === evidence) {
      const args = answer.argumentos;
      if (args && typeof args === "object" && !Array.isArray(args)) {
        validateDesignRepresentations(args, job.sequence?.items?.[0]);
        if (job.sequence) job.sequence.items[0] = designItem(args);
      }
    }
    return answer;
  }
  if (answer?.acao) return answer;
  if (direct) {
    if (isEvidence) validateDesignRepresentations(answer, job.sequence?.items?.[0]);
    if (job.sequence) {
      if (!validDesignItem(answer, { direct: true, evidenceItem: isEvidence })) {
        throw invalid("Cada item precisa de enunciado, descrição e representacoes quando houver.");
      }
      job.sequence.items[0] = designItem(answer);
    }
    return answer;
  }
  if (!Array.isArray(answer?.itens)) {
    if (!isEvidence && !answer?.operacao && !answer?.argumentos) {
      throw invalid("Esta etapa registra as ideias do foco, uma por item. Devolva {itens:[{enunciado,descricao}]} diretamente. Só as ideias solicitadas, sem outra camada, comandos ou redação da aula.");
    }
    return answer;
  }
  if (job.sequence || !answer.itens.length || !answer.itens.every(item =>
      validDesignItem(item, { evidenceItem: isEvidence })) ||
      new Set(answer.itens.map(item => item.enunciado.trim())).size !== answer.itens.length) {
    throw invalid("Cada novo item precisa de enunciado próprio e descrição. Não inclua comandos, índices ou duplicatas.");
  }
  if (isEvidence) {
    for (const item of answer.itens) validateDesignRepresentations(item);
  }
  job.sequence = { focus: step.foco.titulo, name: step.operacao, items: structuredClone(answer.itens) };
  // Retain the identities of namesakes before dispatch. The receipt can
  // arrive after restart, and titles alone do not identify a new record.
  const list = isEvidence ? plan?.evidenceRequirements : plan?.instructionalAnalysisUnits;
  const earlier = list?.filter(row => answer.itens.some(item => item.enunciado.trim() === row.statement));
  if (earlier?.length) job.sequence.earlier = earlier.map(row => row.id);
  return answer.itens[0];
}

// Recover a classification before the first write. A malformed reference
// does not authorize the model to replace the underlying exercise.
// Once a prose task has been formulated, check whether prose alone can
// exercise it. A convenient illustration is not a required operation.
async function requiredReading(item, context, send) {
  const routes = item.representacoes;
  const components = context.componentes;
  if (!context.pedido || !components?.length ||
      !Object.values(routes).flat().every(ref => ref.startsWith("aralearn.resource.paragraph@"))) return;
  const result = await send({ etapa: "producao", proximoPasso: { operacao: "conferir_representacao" },
    pedido: context.pedido, foco: context.proximoPasso.foco,
    item: { enunciado: item.enunciado, descricao: item.descricao }, componentes: components,
    tarefa: "A operação pede que o estudante extraia informação de uma representação com estrutura própria, ou só que decida a partir de dados que podem ser enunciados em linguagem comum? Uma representação apenas útil ou atraente não é obrigatória. Se o pedido e o foco não exigirem a leitura de uma estrutura específica, devolva {manter:true}. Se exigirem, copie em trecho a passagem literal de pedido que pede essa leitura. Identifique a relação mínima que o aluno precisa ler e escolha em componentes um único recurso de conteúdo capaz de mostrá-la. Retorne {trecho,relacao,recurso} com a referência exata. Se nenhum recurso for capaz, devolva {pendencia}. Não inclua respostas." });
  if (result?.manter === true) return;
  if (result?.pendencia) throw invalid(result.pendencia);
  const relacao = result?.relacao;
  let { trecho, recurso } = result ?? {};
  const literal = value => typeof value === "string" && value.trim() && context.pedido.includes(value);
  if (!literal(trecho)) {
    if (typeof relacao !== "string" || !relacao.trim()) return;
    // A proposed goal can be a paraphrase. Ask for evidence again without
    // the phrasing of the proposed goal or the earlier component selection.
    const reading = await send({ etapa: "producao", proximoPasso: { operacao: "localizar_representacao" },
      pedido: context.pedido, relacao, componentes: components,
      tarefa: "A relação é apenas uma hipótese do planejamento. Leia o pedido da pessoa. Se ela quer apenas decidir o caso e poderia fazê-lo em prosa, responda {manter:true}. Se a pessoa exige aprender a ler uma representação, confirme que a relação é pertinente. Copie em trecho uma passagem contínua e literal do pedido, sem ajustes. Selecione a referência de componente pela finalidade. Verifique se os elementos a mostrar são mesmo da natureza que o componente representa. Se importam apenas as ligações entre pontos, abstraia os objetos concretos. Responda {trecho,recurso} com a referência exata, sem objeto aninhado. Se não houver componente apto, responda {pendencia}." });
    if (reading?.manter === true) return;
    if (reading?.pendencia || !literal(reading?.trecho)) {
      throw invalid(reading?.pendencia || "Localize a leitura pretendida no pedido antes de escolher uma representação.");
    }
    ({ trecho, recurso } = reading);
  }
  const selected = components.find(entry => entry.referencia === recurso);
  if (!selected || !contentReferences.has(recurso) || typeof relacao !== "string" || !relacao.trim()) {
    throw invalid("Escolha uma referência de conteúdo instalada para a relação solicitada em “" + trecho + "”.");
  }
  if (recurso.startsWith("aralearn.resource.paragraph@")) return;
  const { academic } = RESOURCE_PACKAGE_REGISTRY.get(...recurso.split("@")).manifest;
  const proof = await send({ etapa: "producao", proximoPasso: { operacao: "confirmar_representacao" },
    trecho, relacao, recurso: selected, usos: academic?.appropriateWhen, evitar: academic?.avoidWhen,
    tarefa: "Pelo próprio trecho do pedido, é obrigatório que o aluno interprete a estrutura representada por este recurso, ou poderia tomar a mesma decisão com um enunciado comum? O recurso ser útil, poder ilustrar a relação ou organizar os dados não basta. Retorne {obrigatorio:false} se o pedido não exigir a representação ou se o recurso não puder atender à tarefa. Se a operação exigida se perder quando o texto substituir a estrutura, responda {obrigatorio:true,objeto} e copie em objeto apenas o nome literal da estrutura em trecho." });
  if (proof?.obrigatorio === false) return;
  if (proof?.obrigatorio !== true || typeof proof.objeto !== "string" || !proof.objeto.trim() || !trecho.includes(proof.objeto)) {
    throw invalid("Identifique literalmente no pedido a representação cuja leitura é indispensável.");
  }
  const representacoes = { explicacao: [...(routes.explicacao ?? []), recurso],
    unidades: [...(routes.unidades ?? []), recurso] };
  validateDesignRepresentations({ ...item, representacoes });
  item.representacoes = representacoes;
}

export async function refineRepresentations(answer, context, send) {
  if (answer?.acao || !Array.isArray(answer?.itens)) return;
  for (const item of answer.itens) {
    if (!item?.enunciado || !item.descricao) continue;
    try {
      validateDesignRepresentations(item);
    } catch (error) {
      if (error.code !== "invalid_turn") throw error;
      const result = await send({ etapa: "producao", proximoPasso: { operacao: "classificar_recurso" },
        item, pedido: context.pedido, foco: context.proximoPasso.foco, recusa: error.message,
        conteudoElegivel: context.componentes.map(entry => ({ referencia: entry.referencia, nome: entry.nome, uso: entry.usos })),
        tarefa: "Indique apenas {representacoes:{explicacao:[...],unidades:[...]}} com referências exatas do catálogo. Escolha no mínimo uma referência de conteúdo. Para prosa procure a referência de Texto explicado em conteudoElegivel. Preserve a operação. Se ela exige uma representação, indique-a nas duas rotas pertinentes. Não transforme uma resposta em recurso de conteúdo. Não retire uma representação exigida. Se faltar capacidade, informe {pendencia}." });
      if (!result?.representacoes || Object.keys(result).length !== 1) throw invalid(result?.pendencia || error.message);
      validateDesignRepresentations({ ...item, representacoes: result.representacoes });
      item.representacoes = result.representacoes;
      continue;
    }
    await requiredReading(item, context, send);
  }
}

export function settleDesign(job, name) {
  if (job.sequence?.name !== name) return;
  const { focus } = job.sequence;
  const item = job.sequence.items.shift();
  // Only the confirmed batch belongs to this focus. The repertoire is
  // course-wide and may contain tasks designed for unrelated lessons.
  if ([idea, evidence].includes(name) && focus && item?.enunciado) {
    const key = name === idea ? "createdIdeas" : "createdEvidence";
    if (job[key]?.focus !== focus) job[key] = { focus, statements: [] };
    job[key].statements.push(item.enunciado.trim());
    if (job.sequence.earlier) job[key].earlier = job.sequence.earlier;
  }
  if (!job.sequence.items.length) delete job.sequence;
}

export function confirmedIdeas(job, focus, index, selected, plan) {
  return confirmedPositions(job.createdIdeas, focus, index.ideias, "ideias", selected, plan?.instructionalAnalysisUnits);
}

export function confirmedRequirements(job, focus, index, selected, plan) {
  return confirmedPositions(job.createdEvidence, focus, index.requisitos, "requisitos", selected, plan?.evidenceRequirements);
}

function confirmedPositions(batch, focus, statements, field, selected, records) {
  if (!focus || batch?.focus !== focus) return [];
  const required = batch.statements.map(text => {
    const matches = statements.flatMap((statement, i) =>
      statement === text && !batch.earlier?.includes(records?.[i]?.id) ? [i + 1] : []);
    if (matches.length !== 1) throw invalid("Confira o enunciado salvo em " + field + " antes de vincular o foco.");
    return matches[0];
  });
  if (selected !== undefined) {
    const missing = required.filter(n => !Array.isArray(selected) ||
      !selected.includes(n) && (!selected.includes(statements[n - 1]) ||
        statements.indexOf(statements[n - 1]) !== statements.lastIndexOf(statements[n - 1])));
    if (missing.length) throw invalid("A seleção perdeu itens deste foco. Confira as posições " +
      missing.join(", ") + " em indiceConfirmado." + field + ". Se não forem pertinentes, indique a pendência.");
  }
  return required;
}

export async function unitContext(context, job, slot) {
  if (!slot || slot.review) return;
  if (slot.key === "explicacoes") return;
  const appendTask = text => {
    context.tarefa = (typeof context.tarefa === "string" ? context.tarefa : "") + text;
  };
  const current = context.loteEmEdicao && typeof context.loteEmEdicao === "object" &&
    !Array.isArray(context.loteEmEdicao) ? { ...context.loteEmEdicao } : {};
  const chapter = job?.material?.explicacoes?.[0];
  if (chapter) {
    const guide = await unitGuideForChapter(job.unitGuide, chapter);
    if (Object.hasOwn(job, "unitGuide") && !guide) delete job.unitGuide;
    if (job.readChapter) {
      delete current.guiaDaUnidade;
      delete current.indiceDoCapitulo;
      delete current.fontes;
      delete current.representacoes;
      context.loteEmEdicao = { ...current, explicacoes: [chapter] };
      appendTask(" O capítulo integral está disponível em loteEmEdicao.explicacoes. Use-o como apoio aprovado.");
    } else {
      delete current.explicacoes;
      delete current.guiaDaUnidade;
      delete current.indiceDoCapitulo;
      const complete = guide && ["termos", "relacoes", "premissas", "exemplos"].every(k => guide[k].length);
      // Resolve the catalogue before numbering. A paragraph with its
      // version in the package name must not be reusable as an image,
      // table or code sample in place of the resource it introduces.
      const resolved = completeContent(chapter.conteudo, true);
      const index = chapterLocalIndex({ ...chapter, conteudo: resolved });
      const words = new Set((guide?.premissas ?? []).map(text => text.trim()));
      // Missing clauses stay recoverable at their original positions. A
      // complete set of verbatim conditions needs no repeated prose.
      const missing = complete && context.baseComum?.premissas?.length ? [] :
        index.trechos.filter(t => !complete || !words.has(t.texto));
      context.loteEmEdicao = { ...current, ...(guide && { guiaDaUnidade: guide }),
        indiceDoCapitulo: { ...index, trechos: missing },
        fontes: chapter.fontes?.map(({ fonte, relacao, papeis, ancoras }) => ({ fonte, ...(relacao && { relacao }), ...(papeis && { papeis }), ancoras })) ?? [],
        representacoes: (resolved.content ?? []).filter(item => item.package !== "aralearn.resource.paragraph") };
      appendTask(" Reconstrua o raciocínio em passos concretos a partir das fontes. O índice conserva as posições dos componentes. As premissas e o guia são recortes. Se faltar uma relação, consulte a versão integral antes de dar algo por ausente. Confira as condições decisivas, sem inferi-las por palavras de assunto. Para consultar o capítulo completo peça {acao:'capitulo'}.");
    }
    if (!context.aplicacaoAnterior) appendTask(" Construa nesta unidade um avanço demonstrável além das unidades anteriores, sem repetir o capítulo todo.");
    appendTask(" Escreva em português natural, com referentes claros, e deixe as orientações ao autor fora da aula.");
  } else if (job && Object.hasOwn(job, "unitGuide")) {
    delete job.unitGuide;
  }
  const replaced = context.aplicacaoAnterior?.ideiasIntroduzidas;
  if (Array.isArray(replaced) && replaced.length && slot.position) {
    appendTask(" Você vai substituir por inteiro a posição " + slot.position +
      ", não acrescentar outra unidade depois dela. Nesta posição começa o ensino das ideias " + JSON.stringify(replaced) +
      ". Ensine-as pela primeira vez. Inclua obrigatoriamente em aplicacaoPedagogica ideiasIntroduzidas:" + JSON.stringify(replaced) +
      " e uma explicação para cada uma em explicacoes. A versão antiga será descartada. O que ela ensina não é conhecimento prévio do aluno. Se faltar apoio para introduzir a ideia, consulte o original antes de redigir.");
  }
  // Binding order need not be prerequisite order. After a rejected draft,
  // teach its missing premise first, but only if it belongs to this step.
  const history = context.resultados ?? [];
  const prerequisite = history.slice(history.findLastIndex(r => r.operacao === "compor") + 1)
    .findLast(r => r.operacao === "recusa" && r.resultado?.premissa)?.resultado.premissa;
  const next = slot.teach?.find(item => item.posicao === prerequisite) ?? slot.teach?.[0] ?? slot.practice?.[0];
  if (!next) return;
  context.avanco = next;
  const field = slot.teach?.length ? "ideiasIntroduzidas" : "praticas[].requisito";
  appendTask(" Neste passo " + field + " precisa incluir o número " + next.posicao +
    " de avanco. Este é o alvo a desenvolver agora. Confira que o texto realmente o ensina ou exercita. Não repita o alvo anterior.");
  appendTask(slot.teach?.length ?
    " Ao reunir ideias, desenvolva uma forma de explicação comum a todas, como um exemplo que mostre de fato cada relação. Se forem independentes, deixe as demais para os passos seguintes. Desenvolva agora a ideia de avanco, partindo somente das premissas já ensinadas. Faça o aluno entender uma situação concreta antes da generalização. Deixe o próximo raciocínio independente para outra unidade. Declare apenas as ideias realmente ensinadas. Não refaça toda a aula." :
    " Exercite agora o requisito de avanco. Se envolver justificar ou explicar, peça explicitamente ao aluno que raciocine e formule a razão antes de consultar as alternativas e explicite no retorno os critérios de comparação. Não prometa validar uma elaboração pessoal por seleção. Se outros forem exercitados na mesma atividade, informe-os em praticas, descrevendo cada oportunidade em até 240 caracteres.");
}
