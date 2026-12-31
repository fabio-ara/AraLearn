import { containsPassage } from "./courseAuthoringRevision.js";
import { choiceClue } from "./courseAuthoringSolution.js";
import { projectAttempt } from "./courseAuthoringAttempt.js";

const text = value => typeof value === "string" && value.trim();
const numbers = node => new Set(JSON.stringify(node).match(/\d+(?:[.,]\d+)?/gu));

// The overlap is a reason to compare decisions. Reusing a table to ask a
// different question, or rehearsing a worked example on request, is valid.
export function transferCheck(unit, chapter, earlier, request) {
  if (unit?.response?.package !== "aralearn.response.choice") return;
  const clue = choiceClue(unit);
  const data = unit.content?.map(block => block.data);
  const values = numbers([data, unit.response.data.question]);
  const examples = [];
  if (!clue && values.size > 1) {
    for (const screen of [chapter, ...earlier]) {
      const content = screen?.content?.map(block => block.data);
      if (!content) continue;
      const shared = [...numbers(content)].filter(value => values.has(value));
      if (shared.length > 1) examples.push({ titulo: screen.title, conteudo: content, comuns: shared });
    }
  }
  if (!clue && !examples.length) return;
  const { antes } = projectAttempt(unit);
  if (!antes.response) return;
  const alternatives = [...antes.response.alternativas].sort();
  // Preserve the general rule available to the learner. An unknown rule
  // can make a revealing answer set look safe. Withhold the case itself.
  const teaching = clue && [...new Set(earlier.filter(item => item.role === "theory")
    .flatMap(item => item.content ?? []).flatMap(block => block.data?.text?.split(/(?<=[.!?])\s+/u) ?? [])
    .map(sentence => sentence.trim()).filter(sentence => sentence && !/\p{N}/u.test(sentence)))];
  return { etapa: "revisao", proximoPasso: { operacao: "testar_transferencia" },
    pista: clue, exemplos: examples, alternativas: alternatives, ...(teaching?.length && { ensinoAnterior: teaching }),
    ...(examples.length && { dados: data, titulo: antes.title, pergunta: antes.response.pergunta, pedido: request }),
    tarefa: "Procure um atalho antes da tentativa, sem gabarito. Se há pista, ignore os dados do caso. Tente apostar no único grupo de alternativas com conclusões concorrentes e aplicar uma regra geral para isolar uma resposta. Uma frequência sozinha não basta. Explique a regra e mude o dado que ela não usa. Se há exemplos, confira se algum já calculou e decidiu exatamente o que se pede com os mesmos dados. A mesma regra, os mesmos números para outra decisão ou uma repetição solicitada não bastam. Retorne {tipo:'sem_atalho'} ou {tipo:'pista'|'resolvido',escolha,motivo,variacao,trecho}. Copie em escolha o texto exato da alternativa obtida sem executar a operação. Descreva em variacao uma mudança que exija outra resposta. Para resolvido, copie em trecho a passagem literal do exemplo que já resolve a atividade." };
}

export async function testTransfer(unit, query, send) {
  const answer = await send(query);
  if (answer?.tipo === "sem_atalho") return { ok: true };
  const solved = answer?.tipo === "resolvido" && text(answer.trecho) &&
    query.exemplos.some(item => containsPassage(item.conteudo, answer.trecho));
  const clue = answer?.tipo === "pista" && query.pista;
  if (!(solved || clue) || !text(answer.motivo) || !text(answer.variacao) || !text(answer.escolha) ||
      !query.alternativas.includes(answer.escolha)) {
    throw Object.assign(new Error("Demonstre o atalho pela alternativa exata e pela mudança que exigiria outra escolha."),
      { code: "invalid_turn" });
  }
  const { options, answerIds } = unit.response.data;
  if (answerIds.length !== 1 || options.find(item => item.id === answerIds[0])?.text !== answer.escolha) {
    return { ok: true };
  }
  return { problema: (solved ? "O exemplo já resolve a mesma tarefa. " : "A distribuição das opções sugere a chave sem os dados. ") +
    answer.motivo + " Confira a variação. " + answer.variacao, trecho: solved ? answer.trecho : answer.escolha };
}
