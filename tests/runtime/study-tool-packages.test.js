import assert from "node:assert/strict";
import test from "node:test";
import { calculatorPackage, normalizeCalculatorMemory, restoreCalculatorMemory } from "../../src/resources/packages/calculator/index.js";
import { CalculatorError, evaluateCalculatorExpression } from "../../src/resources/packages/calculator/expression.js";
import { createPackageRegistry } from "../../src/resources/kernel/packageRegistry.js";

const definitions = [calculatorPackage];
const registry = createPackageRegistry(definitions);
const instance = (definition, data = definition.authoringContract.example) => ({
  id: `${definition.manifest.id}-instance`, package: definition.manifest.id, version: definition.manifest.version, data: structuredClone(data)
});
const failure = (code) => (error) => error instanceof CalculatorError && error.code === code;

test("calculadora usa o registro comum e exemplos válidos no conteúdo, sem outro slot", () => {
  for (const definition of definitions) {
    const value = instance(definition);
    assert.deepEqual(registry.validateInstance(value, "content"), { valid: true, errors: [] });
    assert.equal(registry.validateInstance(value, "feedback").valid, false);
    assert.deepEqual(registry.normalizeInstance(value, "content"), value);
    assert.equal(registry.get(definition.manifest.id, "1.0.0").toolInteraction, definition.toolInteraction);
    assert(definition.accessibleText(value.data).includes(value.data.title));
    assert(definition.editableTargets(value.data).length > 0);
    assert.deepEqual(definition.practiceTargets(value.data), []);
  }
});

test("calculadora respeita precedência matemática, sinal, potência à direita e decimais explícitos", () => {
  for (const [expression, expected] of [
    ["2 + 3 * 4", 14], ["(2+3)*4", 20], ["2^3^2", 512], ["-2^2", -4], ["(-2)^2", 4],
    ["2^-2", 0.25], ["3--2", 5], ["1,5 + .25", 1.75], ["2e3/4", 500], ["6 ÷ 2 × 3 − 1", 8],
    ["sqrt(3^2+4^2)", 5], ["abs(-4)", 4], ["log(100)", 2], ["ln(e)", 1], ["exp(0)", 1]
  ]) assert.equal(evaluateCalculatorExpression(expression).value, expected, expression);
  assert.equal(evaluateCalculatorExpression("0.1+0.2").text, "0.3");
  assert.equal(evaluateCalculatorExpression("-0").text, "0");
  assert.equal(evaluateCalculatorExpression("1/3").text, "0.333333333333");
});

test("calculadora distingue graus de radianos e explica os polos trigonométricos", () => {
  assert(Math.abs(evaluateCalculatorExpression("sin(90)", { angleUnit: "degrees" }).value - 1) < 1e-12);
  assert(Math.abs(evaluateCalculatorExpression("sin(pi/2)", { angleUnit: "radians" }).value - 1) < 1e-12);
  assert(Math.abs(evaluateCalculatorExpression("cos(π)").value + 1) < 1e-12);
  assert(Math.abs(evaluateCalculatorExpression("tan(45)", { angleUnit: "degrees" }).value - 1) < 1e-12);
  assert.throws(() => evaluateCalculatorExpression("tan(90)", { angleUnit: "degrees" }), failure("outside_real_domain"));
  assert.throws(() => evaluateCalculatorExpression("sin(1e13)"), failure("angle_out_of_range"));
  assert.throws(() => evaluateCalculatorExpression("1", { angleUnit: "gradians" }), failure("invalid_angle_unit"));
});

test("calculadora recusa código, acessos, multiplicação implícita e expressões incompletas", () => {
  for (const expression of ["globalThis.alert(1)", "constructor(1)", "__proto__", "Math.sqrt(4)", "1;2", "1&&2",
    "[1][0]", "x=4", "2(3)", "2pi", "sqrt 4", "sqrt()", "2+", "(2+3", "2)", "1,2,3", "1 000", "NaN", "Infinity", "<img src=x>"]) {
    assert.throws(() => evaluateCalculatorExpression(expression), (error) => error instanceof CalculatorError, expression);
  }
  assert.throws(() => evaluateCalculatorExpression(""), failure("empty_expression"));
  assert.throws(() => evaluateCalculatorExpression("9".repeat(257)), failure("expression_too_long"));
  assert.throws(() => evaluateCalculatorExpression("1+".repeat(64) + "1"), failure("expression_too_complex"));
  assert.throws(() => evaluateCalculatorExpression("(".repeat(33) + "1" + ")".repeat(33)), failure("expression_too_deep"));
});

test("calculadora recusa divisão por zero, domínio não real, estouro e perda total por arredondamento", () => {
  assert.throws(() => evaluateCalculatorExpression("1/0"), failure("division_by_zero"));
  for (const expression of ["sqrt(-1)", "ln(0)", "log(-2)", "(-8)^(1/3)", "0^0", "0^-1"]) {
    assert.throws(() => evaluateCalculatorExpression(expression), failure("outside_real_domain"), expression);
  }
  for (const expression of ["1e309", "1e-999"]) assert.throws(() => evaluateCalculatorExpression(expression), failure("number_out_of_range"));
  for (const expression of ["1e308*10", "exp(1000)", "exp(-1000)", "1e-300*1e-300", "1e-300/1e300", "10^-1000"]) {
    assert.throws(() => evaluateCalculatorExpression(expression), failure("result_out_of_range"), expression);
  }
});

test("render de títulos e rótulos hostis não cria elementos ou atributos executáveis", () => {
  const hostile = '<img src=x onerror="alert(1)">';
  for (const definition of definitions) {
    const data = structuredClone(definition.authoringContract.example);
    data.title = hostile;
    if (data.items) data.items[0].label = hostile;
    const html = definition.render(data);
    assert(!html.includes("<img"));
    assert(html.includes("&lt;img"));
    assert(!html.includes(' onerror="'));
  }
});


test("controles das ferramentas têm nomes acessíveis sem confundir ações com conteúdo autoral", () => {
  const calculator = calculatorPackage.render(calculatorPackage.authoringContract.example);
  assert.match(calculator, /aria-label="Calcular" title="Calcular"><svg/u);
  assert.match(calculator, /data-calculator-clear aria-label="Limpar"/u);
  assert.match(calculator, /<label class="visually-hidden" for="[^"]+">Expressão<\/label>/u);
  assert.match(calculator, /<p>Até 12/u);
  assert.equal((calculator.match(/data-calculator-key="[0-9]"/gu) ?? []).length, 10);
  assert.match(calculator, /data-calculator-backspace/u);
  assert.match(calculator, /data-calculator-input[^>]*inputmode="none"/u);
  assert.match(calculator, /data-calculator-mode-toggle[^>]*aria-label="Teclado científico"[^>]*aria-pressed="false"/u);
  assert.match(calculator, /data-calculator-help[^>]*aria-label="Funções e precisão"[^>]*aria-expanded="false"/u);
  assert.match(calculator, /data-calculator-scientific[^>]*hidden/u);
  assert.match(calculator, /data-calculator-help-layer hidden/u);
  assert.doesNotMatch(calculator, /<details/u);
  assert.equal((calculator.match(/data-calculator-angle-unit=/gu) ?? []).length, 2);
  assert.ok((calculator.match(/<button type="button" data-calculator-key=/gu) ?? []).length >= 21);
});

test("calculadora encaixada oculta o título visual e leva a orientação à ajuda por ícone", () => {
  const data = structuredClone(calculatorPackage.authoringContract.example);
  const html = calculatorPackage.render(data, { instanceId: "docked", toolDocked: true });
  assert.match(html, /<h3 class="visually-hidden">Compare a estimativa com o cálculo<\/h3>/u);
  const promptPosition = html.indexOf("Estime a diagonal antes de calcular");
  const helpPosition = html.indexOf("data-calculator-help-layer");
  assert.ok(promptPosition > helpPosition, "A orientação fica na camada de ajuda quando encaixada");
  assert.equal((html.match(/Estime a diagonal antes de calcular/gu) ?? []).length, 1);
});

test("memória da calculadora valida entradas e recalcula só conta concluída", () => {
  for (const invalid of [null, undefined, "texto", [], { expression: "1" },
    { expression: 1, result: null, angleUnit: "radians", mode: "numeric" },
    { expression: "9".repeat(257), result: null, angleUnit: "radians", mode: "numeric" },
    { expression: "1", result: null, angleUnit: "gradians", mode: "numeric" },
    { expression: "1", result: null, angleUnit: "radians", mode: "help" },
    { expression: "1", result: 5, angleUnit: "radians", mode: "numeric" },
    { expression: "1", result: "", angleUnit: "radians", mode: "numeric" },
    { expression: "1", result: "9".repeat(65), angleUnit: "radians", mode: "numeric" }]) {
    assert.equal(normalizeCalculatorMemory(invalid), null);
    assert.equal(restoreCalculatorMemory(invalid), null);
  }
  assert.deepEqual(normalizeCalculatorMemory({ expression: "", result: null, angleUnit: "degrees", mode: "scientific" }),
    { expression: "", result: null, angleUnit: "degrees", mode: "scientific" });

  const partial = restoreCalculatorMemory({ expression: "2+3", result: null, angleUnit: "radians", mode: "numeric" });
  assert.deepEqual(partial, { expression: "2+3", angleUnit: "radians", mode: "numeric", result: null },
    "Expressão sem conta concluída não é recalculada nem anunciada");
  const exact = restoreCalculatorMemory({ expression: "1/3", result: "0.333333333333", angleUnit: "radians", mode: "scientific" });
  assert.equal(exact.result.value, 1 / 3, "Recalcula o resultado exato para continuar a conta");
  assert.equal(exact.result.text, "0.333333333333");
  assert.equal(evaluateCalculatorExpression(`${String(exact.result.value)} * 3`).value, 1);
  const recomputed = restoreCalculatorMemory({ expression: "2+2", result: "999", angleUnit: "radians", mode: "numeric" });
  assert.equal(recomputed.result.text, "4", "O texto guardado não substitui a conta concluída");
  assert.equal(recomputed.result.value, 4);
  const degrees = restoreCalculatorMemory({ expression: "sin(90)", result: "1", angleUnit: "degrees", mode: "numeric" });
  assert.equal(degrees.result.text, "1");
  const failed = restoreCalculatorMemory({ expression: "1/0", result: "erro", angleUnit: "radians", mode: "numeric" });
  assert.equal(failed.expression, "1/0");
  assert.equal(failed.result, null, "Conta inválida não é recalculada automaticamente");
});

function calculatorDom(data = calculatorPackage.authoringContract.example) {
  const matches = (node, selector) => selector.split(",").some(part => {
    const value = part.trim();
    if (value === "[data-calculator-angle-unit]") return node.dataset.calculatorAngleUnit !== undefined;
    if (value === "[data-calculator-key]") return node.dataset.calculatorKey !== undefined;
    if (value === "[data-calculator-backspace]") return node.attributes.has("data-calculator-backspace");
    if (value === ".package-calculator-scientific") return node.classes?.includes("package-calculator-scientific") === true;
    return false;
  });
  const make = (name, properties = {}) => Object.assign({
    name, dataset: {}, attributes: new Map(), listeners: new Map(), hidden: false, textContent: "",
    getAttribute(attribute) { return this.attributes.get(attribute) ?? null; },
    setAttribute(attribute, value) { this.attributes.set(attribute, String(value)); },
    removeAttribute(attribute) { this.attributes.delete(attribute); },
    hasAttribute(attribute) { return this.attributes.has(attribute); },
    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(listener);
    },
    removeEventListener(type, listener) {
      const list = this.listeners.get(type);
      const index = list ? list.indexOf(listener) : -1;
      if (index >= 0) list.splice(index, 1);
    },
    dispatch(type, event = {}) {
      const payload = { type, target: this, preventDefault() {}, ...event };
      for (const listener of [...(this.listeners.get(type) || [])]) listener(payload);
      return payload;
    },
    closest(selector) {
      if (matches(this, selector)) return this;
      return this.parent?.closest?.(selector) ?? null;
    },
    contains(node) {
      for (let current = node; current; current = current.parent) if (current === this) return true;
      return false;
    }
  }, properties);

  const form = make("form");
  const initial = data?.initialExpression || "";
  const input = make("input", { parent: form, value: initial, selectionStart: initial.length, selectionEnd: initial.length,
    focused: false, focus() { this.focused = true; },
    setRangeText(value, start, end) {
      this.value = this.value.slice(0, start) + value + this.value.slice(end);
      this.selectionStart = this.selectionEnd = start + value.length;
    } });
  const output = make("output", { parent: form });
  const clear = make("clear", { parent: form });
  const modeToggle = make("mode", { parent: form });
  const helpToggle = make("help", { parent: form });
  const keypad = make("keypad", { parent: form });
  const scientific = make("scientific", { parent: form, classes: ["package-calculator-scientific"], hidden: true });
  const helpLayer = make("help-layer", { parent: form, hidden: true });
  const calculator = make("calculator", { parent: form });
  const angle = (unit) => {
    const button = make(unit, { parent: form, dataset: { calculatorAngleUnit: unit } });
    button.setAttribute("aria-pressed", String(data?.angleUnit === unit));
    return button;
  };
  const radians = angle("radians");
  const degrees = angle("degrees");
  const angleButtons = [radians, degrees];
  const root = {
    querySelector(selector) {
      return {
        "[data-calculator-form]": form, "[data-calculator-input]": input, "[data-calculator-output]": output,
        "[data-calculator-clear]": clear, "[data-calculator-mode-toggle]": modeToggle,
        "[data-calculator-help]": helpToggle, "[data-calculator-help-layer]": helpLayer,
        ".package-calculator-keypad": keypad, "[data-calculator-scientific]": scientific,
        ".package-calculator": calculator
      }[selector] || null;
    },
    querySelectorAll(selector) { return selector === "[data-calculator-angle-unit]" ? angleButtons : []; }
  };
  const scientificKeys = new Set(["sqrt(", "^", "^2", "abs(", "sin(", "cos(", "tan(", "pi", "ln(", "log(", "exp(", "e"]);
  const key = (value, backspace = false) => {
    const node = make(`key-${value}`, { parent: value && scientificKeys.has(value) ? scientific : keypad });
    if (backspace) node.setAttribute("data-calculator-backspace", "");
    else node.dataset.calculatorKey = value;
    return node;
  };
  return {
    root, input, output, radians, degrees, modeToggle, helpToggle, helpLayer, keypad, scientific,
    setValue(value) {
      input.value = value; input.selectionStart = input.selectionEnd = value.length; input.dispatch("input");
    },
    submit() { form.dispatch("submit"); },
    press(value) { form.dispatch("click", { target: key(value) }); },
    backspace() { form.dispatch("click", { target: key("", true) }); },
    chooseAngle(unit) { form.dispatch("click", { target: unit === "degrees" ? degrees : radians }); },
    clear() { clear.dispatch("click"); },
    toggleMode() { modeToggle.dispatch("click"); },
    toggleHelp() { helpToggle.dispatch("click"); }
  };
}

function memoryHost(initial = null) {
  let stored = initial === null ? null : structuredClone(initial);
  const writes = [];
  return {
    writes,
    get stored() { return stored; },
    calculatorMemory: {
      read: () => stored === null ? null : structuredClone(stored),
      write: value => {
        stored = value === null ? null : structuredClone(value);
        writes.push(structuredClone(value));
      }
    }
  };
}

test("bind salva expressão vazia ao limpar, calcula em tempo real e sobrevive à troca de instância", () => {
  const data = structuredClone(calculatorPackage.authoringContract.example);
  const host = memoryHost();
  const first = calculatorDom(data);
  const cleanup = calculatorPackage.toolInteraction.bind(first.root, data, host);
  assert.equal(first.input.value, data.initialExpression, "Sem memória, usa a expressão autoral");
  assert.equal(host.writes.length, 0);
  first.clear();
  assert.equal(first.input.value, "");
  assert.deepEqual(host.stored, { expression: "", result: null, angleUnit: "radians", mode: "numeric" });
  assert.deepEqual(Object.keys(host.stored), ["expression", "result", "angleUnit", "mode"],
    "A memória não guarda dados do curso");
  cleanup();

  const second = calculatorDom(data);
  const cleanupSecond = calculatorPackage.toolInteraction.bind(second.root, data, host);
  assert.equal(second.input.value, "", "Expressão vazia explícita não volta ao exemplo autoral");
  second.setValue("2+3");
  assert.deepEqual(host.stored, { expression: "2+3", result: null, angleUnit: "radians", mode: "numeric" },
    "Teclado atualiza a memória em tempo real");
  second.submit();
  assert.equal(second.output.textContent, "5");
  assert.deepEqual(host.stored, { expression: "2+3", result: "5", angleUnit: "radians", mode: "numeric" });
  cleanupSecond();

  const changed = { ...data, angleUnit: "degrees", initialExpression: "9+9" };
  const third = calculatorDom(changed);
  const cleanupThird = calculatorPackage.toolInteraction.bind(third.root, changed, host);
  assert.equal(third.input.value, "2+3", "A memória prevalece sobre a inicial autoral");
  assert.equal(third.output.textContent, "5", "O resultado calculado é restituído");
  assert.equal(third.radians.getAttribute("aria-pressed"), "true");
  assert.equal(third.degrees.getAttribute("aria-pressed"), "false");
  third.press("×");
  assert.equal(third.input.value, "5×", "Continua a conta pelo resultado exato restaurado");
  assert.equal(third.output.textContent, "");
  third.press("3");
  third.submit();
  assert.equal(third.output.textContent, "15");
  assert.deepEqual(host.stored, { expression: "5×3", result: "15", angleUnit: "radians", mode: "numeric" });
  cleanupThird();

  const standalone = calculatorDom(data);
  calculatorPackage.toolInteraction.bind(standalone.root, data, {});
  standalone.setValue("7+8");
  standalone.submit();
  assert.equal(standalone.output.textContent, "15", "Sem host.calculatorMemory o pacote isolado continua operável");
});

test("memória restitui unidade, teclado científico e erros sem reabrir ajuda ou recálculo", () => {
  const data = structuredClone(calculatorPackage.authoringContract.example);
  const host = memoryHost();
  const first = calculatorDom(data);
  const cleanup = calculatorPackage.toolInteraction.bind(first.root, data, host);
  first.toggleMode();
  assert.equal(first.modeToggle.getAttribute("aria-pressed"), "true");
  first.chooseAngle("degrees");
  first.setValue("sin(90)");
  first.submit();
  assert.equal(first.output.textContent, "1");
  assert.deepEqual(host.stored, { expression: "sin(90)", result: "1", angleUnit: "degrees", mode: "scientific" });
  cleanup();

  const second = calculatorDom({ ...data, angleUnit: "radians", initialExpression: "7" });
  const cleanupSecond = calculatorPackage.toolInteraction.bind(second.root, data, host);
  assert.equal(second.input.value, "sin(90)");
  assert.equal(second.output.textContent, "1", "Unidade de graus restaurada recalcula o resultado");
  assert.equal(second.degrees.getAttribute("aria-pressed"), "true");
  assert.equal(second.modeToggle.getAttribute("aria-pressed"), "true");
  assert.equal(second.scientific.hidden, false);
  assert.equal(second.keypad.hidden, true);
  assert.equal(second.helpLayer.hidden, true);
  second.toggleHelp();
  assert.equal(second.helpLayer.hidden, false);
  assert.equal(host.stored.mode, "scientific", "A ajuda não substitui o modo de teclado guardado");
  cleanupSecond();

  const third = calculatorDom({ ...data, angleUnit: "radians", initialExpression: "7" });
  const cleanupThird = calculatorPackage.toolInteraction.bind(third.root, data, host);
  assert.equal(third.helpLayer.hidden, true, "Ajuda não é restaurada aberta");
  assert.equal(third.scientific.hidden, false);
  assert.equal(third.output.textContent, "1");
  third.chooseAngle("radians");
  assert.equal(third.output.textContent, "", "Mudar ângulo invalida o resultado exibido");
  third.setValue("1/0");
  third.submit();
  assert.match(third.output.textContent, /dividir por zero/u);
  assert.deepEqual(host.stored, { expression: "1/0", result: null, angleUnit: "radians", mode: "scientific" },
    "Erro também atualiza a memória sem guardar resultado");
  cleanupThird();

  const fourth = calculatorDom(data);
  const cleanupFourth = calculatorPackage.toolInteraction.bind(fourth.root, data, host);
  assert.equal(fourth.input.value, "1/0");
  assert.equal(fourth.output.textContent, "", "Erro não é recalculado ao restaurar");
  assert.equal(fourth.input.getAttribute("aria-invalid"), null);
  cleanupFourth();
});

test("memória inválida ou falha do host não impede a calculadora de funcionar", () => {
  const data = structuredClone(calculatorPackage.authoringContract.example);
  const malformed = calculatorDom(data);
  const reads = [
    { expression: "9".repeat(257), result: null, angleUnit: "radians", mode: "numeric" },
    { expression: "2+2", result: 4, angleUnit: "radians", mode: "numeric" }
  ];
  const host = { calculatorMemory: { read: () => reads.shift(), write() { throw new Error("falha simulada"); } } };
  calculatorPackage.toolInteraction.bind(malformed.root, data, host);
  assert.equal(malformed.input.value, data.initialExpression, "Memória inválida é descartada");
  malformed.clear();
  assert.equal(malformed.input.value, "", "Falha de escrita não bloqueia o Limpar");

  const broken = calculatorDom(data);
  const failing = { calculatorMemory: { read() { throw new Error("falha simulada"); }, write() { throw new Error("falha simulada"); } } };
  calculatorPackage.toolInteraction.bind(broken.root, data, failing);
  assert.equal(broken.input.value, data.initialExpression);
  broken.setValue("2+3");
  broken.submit();
  assert.equal(broken.output.textContent, "5");
});
