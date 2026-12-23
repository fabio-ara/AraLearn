import { STUDY_MODEL_BUDGETS } from "../aralearn/runtime/domain/studyModelBudgets.js";
import { AuthoringApiError } from "./errors.js";

const GO_URL = "https://opencode.ai/inference/go/v1/chat/completions";
export const GO_STUDY_MODELS = Object.freeze(Object.keys(STUDY_MODEL_BUDGETS["opencode-go"]));
const MAX_BYTES = 256 * 1024;

function failure(status, code = "") {
  return { status, payload: code ? { error: { code } } : {} };
}

function upstreamFailure(status) {
  const code = status === 401 || status === 403
    ? "provider_auth_failed"
    : status === 504 ? "provider_timeout" : "";
  return failure(status, code);
}

function invalid() {
  throw new AuthoringApiError(422, "invalid_assistance_request", "Pedido de assistência inválido.");
}

async function readChoice(response, apiKey) {
  const reader = response.body.getReader();
  let total = 0;
  let source = "";
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) throw new Error();
      source += decoder.decode(value, { stream: true });
    }
    const choice = JSON.parse(source + decoder.decode()).choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== "string" || content.includes(apiKey)) throw new Error();
    const reason = choice.finish_reason;
    if (!["stop", "length", "content_filter"].includes(reason)) throw new Error();
    return { choices: [{ finish_reason: reason, message: { content } }] };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

// Only the app session reaches this handler. No course access, storage, or forwarding of client headers.
export async function studyAssistanceGo({ apiKey, sessionId, request }, signal, fetchImpl) {
  if (typeof apiKey !== "string" || !/^[!-~]{8,512}$/u.test(apiKey) ||
      typeof sessionId !== "string" || !/^[a-f0-9-]{36}$/iu.test(sessionId) ||
      !GO_STUDY_MODELS.includes(request?.model) ||
      !Number.isSafeInteger(request.max_tokens) || request.max_tokens < 1 || request.max_tokens > STUDY_MODEL_BUDGETS["opencode-go"][request.model].generationTokens ||
      !Array.isArray(request.messages) || request.messages.length !== 2) invalid();
  const messages = ["system", "user"].map((role, index) => {
    const message = request.messages[index];
    if (message?.role !== role || typeof message.content !== "string" || !message.content) invalid();
    return { role, content: message.content };
  });
  const limits = STUDY_MODEL_BUDGETS["opencode-go"][request.model];
  if (new TextEncoder().encode(JSON.stringify(request)).length > limits.requestBytes) invalid();
  let context;
  try { context = JSON.parse(messages[1].content); } catch { invalid(); }
  if (context?.contract !== "aralearn.course-contextual-assistance.v1" ||
      !["study_unit", "didactic_microsequence", "lesson"].includes(context.scope)) invalid();
  if (typeof context.message === "string" && context.message.length > limits.messageCharacters) invalid();
  const { model, max_tokens } = request;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 40_000);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const response = await fetchImpl(GO_URL, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: {
        "Content-Type": "application/json", "User-Agent": "AraLearn/1.0",
        Authorization: `Bearer ${apiKey}`, "x-opencode-session": sessionId
      },
      body: JSON.stringify({
        model, messages, max_tokens, temperature: 0.1, response_format: { type: "json_object" },
        ...(model.startsWith("deepseek-") ? { thinking: { type: "disabled" } } : {})
      })
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return upstreamFailure(response.status);
    }
    return { status: 200, payload: await readChoice(response, apiKey) };
  } catch {
    return controller.signal.aborted
      ? failure(504, "provider_timeout")
      : failure(502);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
