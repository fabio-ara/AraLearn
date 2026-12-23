// Limites do produto, não estimativas da janela anunciada pelo provedor.
// Compartilhados entre o compositor de pedidos e a rota autenticada.
const DEFAULTS = Object.freeze({
  messageCharacters: 4000,
  requestBytes: 224 * 1024,
  readingPageBytes: 48 * 1024,
  notesBytes: 16 * 1024,
  notesCharacters: 4500,
  readingTokens: 1800,
  planningTokens: 2400,
  contextBytes: 96 * 1024,
  conversationTurns: 8,
  historyCharacters: 1400,
  discussionTokens: 1200,
  selectionTokens: 420,
  checksPerRequest: 16,
  generationTokens: 8000,
  repairAttempts: 2
});

const model = (label, adjustments) => Object.freeze({ ...DEFAULTS, label, ...adjustments });
export const STUDY_MODEL_BUDGETS = Object.freeze({
  deepseek: Object.freeze({
    "deepseek-flash": model("DeepSeek V4.1 Flash"),
    "deepseek-v4-pro": model("DeepSeek V4 Pro")
  }),
  "opencode-go": Object.freeze({
    "deepseek-v4.1-flash": model("DeepSeek V4.1 Flash"),
    "deepseek-v4-pro": model("DeepSeek V4 Pro"),
    "glm-5.3-flash": model("GLM 5.3 Flash"),
    "qwen3.7-plus": model("Qwen 3.7 Plus")
  })
});

export function studyModelBudget({ providerId, model } = {}) {
  return Object.hasOwn(STUDY_MODEL_BUDGETS, providerId) && Object.hasOwn(STUDY_MODEL_BUDGETS[providerId], model)
    ? STUDY_MODEL_BUDGETS[providerId][model] : DEFAULTS;
}
