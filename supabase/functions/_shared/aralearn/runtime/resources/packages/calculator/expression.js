export const CALCULATOR_LIMITS = Object.freeze({ characters: 256, tokens: 128, depth: 32, significantDigits: 12 });
export const CALCULATOR_FUNCTIONS = Object.freeze(["abs", "sqrt", "ln", "log", "exp", "sin", "cos", "tan"]);
const NAMES = new Set(["pi", "e", ...CALCULATOR_FUNCTIONS]);
const SYMBOLS = { "−": "-", "×": "*", "÷": "/", "π": "pi" };
const PRECEDENCE = { "+": 10, "-": 10, "*": 20, "/": 20, "^": 30 };
const FUNCTIONS = { abs: Math.abs, sqrt: Math.sqrt, ln: Math.log, log: Math.log10 };
const TRIG = { sin: Math.sin, cos: Math.cos, tan: Math.tan };
const TOKEN = /\s+|(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?|[a-z]+|[−×÷π+\-*/^()]/iuy;

export class CalculatorError extends Error {
  constructor(code, message, position = null) {
    super(message);
    this.name = "CalculatorError";
    this.code = code;
    this.position = position;
  }
}

const fail = (code, message, position) => { throw new CalculatorError(code, message, position); };
const finite = value => {
  if (!Number.isFinite(value)) fail("result_out_of_range", "O resultado não é um número real finito representável nesta calculadora.");
  return value === 0 ? 0 : value;
};
const small = () => fail("result_out_of_range", "O resultado é pequeno demais para ser representado sem se tornar zero.");

function apply(name, value, angleUnit) {
  if (name === "sqrt" && value < 0) fail("outside_real_domain", "A raiz quadrada exige um número maior ou igual a zero.");
  if ((name === "ln" || name === "log") && value <= 0) fail("outside_real_domain", "O logaritmo exige um número maior que zero.");
  if (FUNCTIONS[name]) return FUNCTIONS[name](value);
  if (name === "exp") {
    const result = finite(Math.exp(value));
    if (result === 0) small();
    return result;
  }
  if (Math.abs(value) > 1e12) fail("angle_out_of_range", "Use um ângulo entre −10¹² e 10¹² para limitar a perda de precisão.");
  const radians = angleUnit === "degrees" ? value / 180 * Math.PI : value;
  if (name === "tan" && Math.abs(Math.cos(radians)) < 1e-12)
    fail("outside_real_domain", "A tangente está indefinida ou perto demais de um polo para este cálculo aproximado.");
  return TRIG[name](radians);
}

// Descida recursiva numa gramática numérica explícita, sem propriedades, variáveis,
// atribuição, multiplicação implícita ou nós executáveis da linguagem.
export function evaluateCalculatorExpression(expression, { angleUnit = "radians" } = {}) {
  if (angleUnit !== "radians" && angleUnit !== "degrees") fail("invalid_angle_unit", "Escolha radianos ou graus.");
  if (typeof expression !== "string" || !expression.trim()) fail("empty_expression", "Digite uma expressão para calcular.");
  if (expression.length > 256) fail("expression_too_long", "Use uma expressão de até 256 caracteres.");
  let cursor = 0, count = 0, current;
  const read = () => {
    while (cursor < expression.length && /\s/u.test(expression[cursor])) cursor += 1;
    if (cursor >= expression.length) return current = null;
    TOKEN.lastIndex = cursor;
    const raw = TOKEN.exec(expression)?.[0], at = cursor;
    if (!raw) fail("invalid_character", "A expressão contém um símbolo não aceito. Use os operadores indicados.", at);
    cursor += raw.length;
    if (/\s/u.test(raw[0])) return read();
    let kind = "operator", value = SYMBOLS[raw] ?? raw;
    if (/[.,\d]/u.test(raw[0])) {
      kind = "number"; value = Number(raw.replace(",", "."));
      if (!Number.isFinite(value) || value === 0 && /[1-9]/u.test(raw.split(/[eE]/u)[0]))
        fail("number_out_of_range", "O número está fora do intervalo representável.", at);
    } else if (/[a-z]/iu.test(raw[0])) {
      kind = "name"; value = raw.toLowerCase();
      if (!NAMES.has(value)) fail("unknown_name", "Use somente pi, e e as funções indicadas na calculadora.", at);
    } else if (value === "pi") kind = "name";
    if (++count > 128) fail("expression_too_complex", "Divida o cálculo em expressões menores.");
    return current = { kind, value, at };
  };
  const accept = expected => current?.value === expected ? (read(), true) : false;
  const depth = level => { if (level > 32) fail("expression_too_deep", "Use até 32 níveis de parênteses, sinais e potências."); };
  const primary = level => {
    const token = current;
    if (!token) fail("incomplete_expression", "Complete a expressão antes de calcular.");
    read();
    if (token.kind === "number") return token.value;
    if (token.value === "(") {
      const value = parse(level + 1);
      if (!accept(")")) fail("unclosed_parenthesis", "Feche os parênteses da expressão.", token.at);
      return value;
    }
    if (token.kind === "name") {
      if (token.value === "pi") return Math.PI;
      if (token.value === "e") return Math.E;
      if (!accept("(")) fail("function_parenthesis", "Escreva o argumento da função entre parênteses.", token.at);
      const value = parse(level + 1);
      if (!accept(")")) fail("unclosed_parenthesis", "Feche os parênteses da função.", token.at);
      return finite(apply(token.value, value, angleUnit));
    }
    fail("unexpected_operator", "Há um operador sem número ou expressão correspondente.", token.at);
  };
  const parse = (level, minimum = 0) => {
    depth(level);
    let left = accept("+") ? parse(level + 1, 25)
      : accept("-") ? finite(-parse(level + 1, 25)) : primary(level);
    while (true) {
      const operator = current?.value, precedence = PRECEDENCE[operator] || 0;
      if (!precedence || precedence < minimum) return left;
      read();
      if (operator === "^") {
        const base = left, right = parse(level + 1, 30);
        if (base === 0 && right <= 0) fail("outside_real_domain", "Zero exige expoente positivo nesta calculadora.");
        if (base < 0 && !Number.isInteger(right)) fail("outside_real_domain", "Uma base negativa exige expoente inteiro nesta calculadora real.");
        left = finite(base ** right);
        if (left === 0 && base !== 0) small();
        continue;
      }
      const right = parse(level, precedence + 1);
      if (operator === "/" && right === 0) fail("division_by_zero", "Não é possível dividir por zero.");
      const value = finite(operator === "+" ? left + right : operator === "-" ? left - right : operator === "*" ? left * right : left / right);
      if ((operator === "*" || operator === "/") && value === 0 && left !== 0 && right !== 0) small();
      left = value;
    }
  };
  read();
  const value = finite(parse(0));
  if (current) fail("unexpected_token", "Separe números e expressões com um operador explícito; confira os parênteses.", current.at);
  return { value, text: String(Number(value.toPrecision(12))) };
}
