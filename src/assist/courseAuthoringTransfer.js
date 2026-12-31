import { containsPassage } from "./courseAuthoringRevision.js";
import { choiceClue } from "./courseAuthoringSolution.js";
import { projectAttempt } from "./courseAuthoringAttempt.js";
import { COURSE_FOCAL_CHECK } from "./courseAuthoringProvider.js";

const text = value => typeof value === "string" && value.trim();
// A date is a single observation. Internal IDs and the digits in row labels
// such as A1 must not bring an unrelated chapter into a blind reading.
function numbers(node, values = new Set()) {
  if (typeof node === "string" || typeof node === "number") {
    const tokens = String(node).match(/(?<![\p{L}\p{N}_])(?:\d{1,4}[/-]\d{1,2}[/-]\d{1,4}|\d{1,2} de \p{L}+ de \d{4}|\d+(?:[.,]\d+)?)/giu);
    for (const token of tokens ?? []) values.add(token);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (!/^(?:id|ids)$|Ids?$/u.test(key)) numbers(value, values);
    }
  }
  return values;
}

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
  const multiple = unit.response.data.selectionMode === "multiple";
  // Preserve the general rule available to the learner. An unknown rule
  // can make a revealing answer set look safe. Withhold the case itself.
  const teaching = clue && [...new Set(earlier.filter(item => item.role === "theory")
    .flatMap(item => item.content ?? []).flatMap(block => block.data?.text?.split(/(?<=[.!?])\s+/u) ?? [])
    .map(sentence => sentence.trim()).filter(sentence => sentence && !/\p{N}/u.test(sentence)))];
  return { etapa: "revisao", proximoPasso: { operacao: "testar_transferencia" },
    pista: clue, exemplos: examples, alternativas: alternatives, ...(teaching?.length && { ensinoAnterior: teaching }),
    ...(examples.length && { dados: data, titulo: antes.title, pergunta: antes.response.pergunta, pedido: request }),
    tarefa: (clue ?
      "Sem os dados do caso, tente isolar uma resposta aplicando uma regra ao único grupo com conclusões concorrentes. Uma frequência sozinha não basta. Explique a regra e mude o dado que ela não usa. " :
      "Confira se algum exemplo já calculou e decidiu exatamente o que se pede com os mesmos dados. A mesma regra, os mesmos números para outra decisão ou uma repetição solicitada não bastam. ") +
      "Se não houver demonstração completa de atalho, retorne {tipo:'sem_atalho'}. Se houver, retorne " +
      (clue ? "{tipo:'pista',escolhas,motivo,variacao}. " :
        "{tipo:'resolvido',escolhas,motivo,variacao,trecho}. Copie em trecho uma passagem literal do exemplo que já resolve a atividade. ") +
      (multiple ? "Seleção múltipla. Identifique o conjunto completo de alternativas que o exemplo permite marcar. " :
        "Escolha única. Identifique uma única alternativa. ") +
      "Em escolhas use uma lista de posições inteiras de alternativas, contadas a partir de 1 na ordem recebida. " +
      "Justifique em motivo como obteve a resposta sem executar a operação. Em variacao, mude um dado que exigiria outra resposta." };
}

export async function testTransfer(unit, query, send) {
  const answer = await send(query, COURSE_FOCAL_CHECK);
  if (answer?.tipo === "sem_atalho" && !answer.acao) return { ok: true };
  const solved = answer?.tipo === "resolvido" && text(answer.trecho) &&
    query.exemplos.some(item => containsPassage(item.conteudo, answer.trecho));
  const clue = answer?.tipo === "pista" && query.pista;
  const { options, answerIds, selectionMode } = unit.response.data;
  const picked = answer?.escolhas ?? (selectionMode !== "multiple" && text(answer?.escolha) &&
    [query.alternativas.indexOf(answer.escolha) + 1]);
  if (!(solved || clue) || answer.acao || !text(answer.motivo) || !text(answer.variacao) ||
      !Array.isArray(picked) || !picked.length || (selectionMode !== "multiple" && picked.length !== 1) ||
      new Set(picked).size !== picked.length ||
      picked.some(n => !Number.isSafeInteger(n) || n < 1 || n > query.alternativas.length)) {
    throw Object.assign(new Error("Demonstre o atalho com as posições exatas e a mudança que exigiria outra escolha."),
      { code: "invalid_turn" });
  }
  const choices = picked.map(n => query.alternativas[n - 1]).sort();
  const expected = options.filter(o => answerIds.includes(o.id)).map(o => o.text).sort();
  if (choices.length !== expected.length || choices.some((value, i) => value !== expected[i])) {
    return { ok: true };
  }
  return { problema: (solved ? "O exemplo já resolve a mesma tarefa. " : "A distribuição das opções sugere a chave sem os dados. ") +
    answer.motivo + " Confira a variação. " + answer.variacao, trecho: solved ? answer.trecho : choices[0] };
}
