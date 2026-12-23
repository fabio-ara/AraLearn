import { CALCULATOR_LIMITS, CalculatorError, evaluateCalculatorExpression } from "../resources/packages/calculator/expression.js";

const bindings = new WeakMap();

/** Valida apenas o estado simples da própria calculadora; dados do curso não entram aqui. */
export function normalizeCalculatorMemory(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { expression, result = null, angleUnit, mode } = value;
  if (typeof expression !== "string" || expression.length > CALCULATOR_LIMITS.characters) return null;
  if (angleUnit !== "radians" && angleUnit !== "degrees") return null;
  if (!["numeric", "scientific"].includes(mode)) return null;
  if (result !== null && (typeof result !== "string" || !result || result.length > 64)) return null;
  return { expression, result, angleUnit, mode };
}

/** Recalcula o resultado exato somente quando havia uma conta concluída guardada. */
export function restoreCalculatorMemory(value) {
  const memory = normalizeCalculatorMemory(value);
  if (!memory) return null;
  let result = null;
  if (memory.result !== null) {
    try {
      const calculated = evaluateCalculatorExpression(memory.expression, { angleUnit: memory.angleUnit });
      result = { value: calculated.value, text: calculated.text };
    } catch {
      result = null;
    }
  }
  return { expression: memory.expression, angleUnit: memory.angleUnit, mode: memory.mode, result };
}

export function bindCalculatorTool(root, data = {}, host = {}) {
  bindings.get(root)?.();
  const memory = host && typeof host === "object" ? host.calculatorMemory : null;
  const readMemory = () => {
    if (!memory || typeof memory.read !== "function") return null;
    try { return restoreCalculatorMemory(memory.read()); } catch { return null; }
  };
  const writeMemory = (value) => {
    if (!memory || typeof memory.write !== "function") return;
    try { memory.write(value); } catch { /* A ferramenta continua operável sem a memória do anfitrião. */ }
  };
  const form = root.querySelector("[data-calculator-form]");
  const input = root.querySelector("[data-calculator-input]");
  const angleButtons = [...root.querySelectorAll("[data-calculator-angle-unit]")];
  const output = root.querySelector("[data-calculator-output]");
  const clear = root.querySelector("[data-calculator-clear]");
  const modeToggle = root.querySelector("[data-calculator-mode-toggle]");
  const helpToggle = root.querySelector("[data-calculator-help]");
  const helpLayer = root.querySelector("[data-calculator-help-layer]");
  const keypad = root.querySelector(".package-calculator-keypad");
  const scientific = root.querySelector("[data-calculator-scientific]");
  const calculator = root.querySelector(".package-calculator");
  if (!form || !input || !angleButtons.length || !output || !clear) return () => {};
  let lastResult = null;
  let angleUnit = angleButtons.find(button => button.getAttribute("aria-pressed") === "true")
    ?.dataset.calculatorAngleUnit || data.angleUnit || "radians";
  let mode = "numeric";
  let lastKeypadMode = "numeric";
  let selection = [input.value.length, input.value.length];
  const persistState = () => {
    writeMemory({
      expression: input.value,
      result: lastResult === null ? null : output.textContent,
      angleUnit,
      mode: mode === "help" ? lastKeypadMode : mode
    });
  };
  const captureSelection = () => { selection = [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length]; };
  const calculate = (event) => {
    event.preventDefault();
    try {
      const result = evaluateCalculatorExpression(input.value, { angleUnit });
      lastResult = result.value;
      output.textContent = result.text;
      input.removeAttribute("aria-invalid");
    } catch (error) {
      lastResult = null;
      output.textContent = error instanceof CalculatorError ? error.message : "Não foi possível calcular. Confira a expressão.";
      input.setAttribute("aria-invalid", "true");
    }
    persistState();
  };
  const invalidate = ({ persist = true } = {}) => {
    lastResult = null; output.textContent = ""; input.removeAttribute("aria-invalid");
    if (persist) persistState();
  };
  const reset = () => {
    input.value = ""; selection = [0, 0];
    invalidate({ persist: false });
    persistState();
    input.focus({ preventScroll: true });
  };
  const applyMode = (nextMode, { persist = true } = {}) => {
    if (!["numeric", "scientific", "help"].includes(nextMode)) return;
    mode = nextMode;
    const isHelp = mode === "help";
    const isScientific = mode === "scientific";
    calculator?.setAttribute("data-calculator-mode", mode);
    if (helpLayer) helpLayer.hidden = !isHelp;
    if (scientific) scientific.hidden = !isScientific;
    if (keypad) keypad.hidden = mode !== "numeric";
    helpToggle?.setAttribute("aria-expanded", String(isHelp));
    modeToggle?.setAttribute("aria-pressed", String(isScientific));
    modeToggle?.setAttribute("title", isScientific ? "Voltar ao teclado numérico" : "Ativar teclado científico");
    if (persist) persistState();
  };
  const toggleScientific = () => applyMode(mode === "scientific" ? "numeric" : "scientific");
  const toggleHelp = () => {
    if (mode === "help") applyMode(lastKeypadMode);
    else { lastKeypadMode = mode; applyMode("help"); }
  };
  const enter = (event) => {
    const angleButton = event.target.closest("[data-calculator-angle-unit]");
    if (angleButton && form.contains(angleButton)) {
      angleUnit = angleButton.dataset.calculatorAngleUnit;
      angleButtons.forEach(button => button.setAttribute("aria-pressed", String(button === angleButton)));
      invalidate();
      return;
    }
    const button = event.target.closest("[data-calculator-key], [data-calculator-backspace]");
    if (!button || !form.contains(button)) return;
    const fromScientific = Boolean(button.closest(".package-calculator-scientific"));
    const value = button.dataset.calculatorKey ?? "";
    if (lastResult !== null && value) {
      input.value = value === "^2" ? `(${lastResult})` : /^[+−×÷^]$/u.test(value) ? String(lastResult) : "";
      selection = [input.value.length, input.value.length];
    }
    let [start, end] = selection;
    if (button.hasAttribute("data-calculator-backspace") && start === end) start = Math.max(0, start - 1);
    if (input.value.length - (end - start) + value.length > CALCULATOR_LIMITS.characters) return;
    input.setRangeText(value, start, end, "end");
    selection = [start + value.length, start + value.length];
    invalidate();
    if (fromScientific) {
      applyMode("numeric");
      input.focus({ preventScroll: true });
    }
  };
  const saved = readMemory();
  if (saved) {
    input.value = saved.expression;
    angleUnit = saved.angleUnit;
    angleButtons.forEach(button => button.setAttribute("aria-pressed",
      String(button.dataset.calculatorAngleUnit === angleUnit)));
    selection = [input.value.length, input.value.length];
    applyMode(saved.mode, { persist: false });
    if (saved.result) {
      lastResult = saved.result.value;
      output.textContent = saved.result.text;
    }
  } else {
    applyMode("numeric", { persist: false });
  }
  form.addEventListener("submit", calculate); clear.addEventListener("click", reset);
  modeToggle?.addEventListener("click", toggleScientific);
  helpToggle?.addEventListener("click", toggleHelp);
  form.addEventListener("click", enter);
  input.addEventListener("input", invalidate);
  for (const event of ["input", "keyup", "pointerup", "blur"]) input.addEventListener(event, captureSelection);
  const cleanup = () => {
    form.removeEventListener("submit", calculate); clear.removeEventListener("click", reset);
    modeToggle?.removeEventListener("click", toggleScientific);
    helpToggle?.removeEventListener("click", toggleHelp);
    form.removeEventListener("click", enter);
    input.removeEventListener("input", invalidate);
    for (const event of ["input", "keyup", "pointerup", "blur"]) input.removeEventListener(event, captureSelection);
    if (bindings.get(root) === cleanup) bindings.delete(root);
  };
  bindings.set(root, cleanup); return cleanup;
}
