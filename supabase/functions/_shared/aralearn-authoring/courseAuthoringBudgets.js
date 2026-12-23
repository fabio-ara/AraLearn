// O cliente MCP não declara o modelo de forma confiável. O perfil do canal
// preserva o envelope testado no ChatGPT, inclusive quando o modelo muda.
// Estes limites regulam cada resposta. A continuação preserva o restante.
export const CHATGPT_AUTHORING_BUDGET = Object.freeze({
  contextCharacters: 12_000,
  contextBytes: 16 * 1024,
  creationIndexBytes: 8 * 1024,
  componentPageItems: 8,
  resultBytes: 500 * 1024,
  maximumReadPages: 100
});
