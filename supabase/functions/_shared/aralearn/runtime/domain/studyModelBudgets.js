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

// Chat Completions. A reserva é folga de saída compartilhada com o
// processamento interno. O tamanho desejado do texto continua no contrato.
const gateway = Object.freeze({ control: "gateway", effort: "max", reserve: 4096, recoveryTokens: 24576 });
const direct = Object.freeze({ control: "deepseek", effort: "max", reserve: 4096 });
const unspecified = Object.freeze({ control: "unknown", reserve: 4096 });
const model = (label, reasoning = unspecified) => Object.freeze({ ...DEFAULTS, label, reasoning });

export function modelReasoning(config) {
  const { control, effort } = studyModelBudget(config).reasoning ?? unspecified;
  if (control === "gateway") return { reasoning: { effort } };
  if (control === "deepseek") return { thinking: { type: "enabled" }, reasoning_effort: effort };
  // O Go não declara um controle por modelo. Não forçar parâmetros da
  // API direta, uma chave liga/desliga ou um orçamento não documentado.
  return {};
}

export function assistanceTokenLimit(config, visible) {
  const { generationTokens, reasoning } = studyModelBudget(config);
  const limit = config.providerId === "opencode-go" ? generationTokens : generationTokens + reasoning.reserve;
  return Math.min(limit, Math.max(1, Math.floor(visible)) + reasoning.reserve);
}
export const STUDY_MODEL_BUDGETS = Object.freeze({
  deepseek: Object.freeze({
    "deepseek-flash": model("DeepSeek V4.1 Flash", direct),
    "deepseek-v4-pro": model("DeepSeek V4 Pro", direct)
  }),
  "opencode-go": Object.freeze({
    "deepseek-v4.1-flash": model("DeepSeek V4.1 Flash"),
    "deepseek-v4-pro": model("DeepSeek V4 Pro"),
    "glm-5.3-flash": model("GLM 5.3 Flash"),
    "qwen3.7-plus": model("Qwen 3.7 Plus")
  }),
  vercel: Object.freeze({
    "deepseek/deepseek-v4.1-flash-1214": model("DeepSeek V4.1 Flash 1214", gateway)
  })
});

export function studyModelBudget({ providerId, model } = {}) {
  return Object.hasOwn(STUDY_MODEL_BUDGETS, providerId) && Object.hasOwn(STUDY_MODEL_BUDGETS[providerId], model)
    ? STUDY_MODEL_BUDGETS[providerId][model] : DEFAULTS;
}
