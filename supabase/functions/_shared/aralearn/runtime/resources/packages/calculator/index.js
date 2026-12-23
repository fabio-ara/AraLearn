import { academicProfile } from "../../sdk/academic.js";
import { escapePackageAttribute as attr, renderPackageLiteral as literal, renderPackageProse as prose } from "../../sdk/html.js";
import { evaluateCalculatorExpression } from "./expression.js";

const isEdgeMirror = import.meta.url.includes("/runtime/resources/");
const client = isEdgeMirror
  ? { bindCalculatorTool() { throw new Error("A interação da calculadora existe somente no cliente."); } }
  : await import(new URL("../../../study/calculatorInteraction.js", import.meta.url).href);
export const { normalizeCalculatorMemory, restoreCalculatorMemory } = client;
const limitations = "Cálculo real aproximado, com até 12 algarismos significativos na exibição. Não resolve equações nem calcula com unidades ou números complexos.";
const text = value => String(value ?? "").trim();
const svg = content => `<svg class="home-tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${content}</svg>`;
const icon = path => svg(`<path d="${path}"/>`);
const button = (content, attributes) => `<button type="button" ${attributes}>${content}</button>`;
const keyButton = (value, label = value, glyph = value) =>
  button(literal(glyph), `data-calculator-key="${attr(value)}" aria-label="${attr(label)}"`);
const SCIENTIFIC_KEYS = [
  ["sqrt(", "Raiz quadrada", "√"], ["^", "Potência", "xʸ"], ["^2", "Ao quadrado", "x²"], ["abs(", "Valor absoluto", "|x|"],
  ["sin(", "Seno", "sin"], ["cos(", "Cosseno", "cos"], ["tan(", "Tangente", "tan"], ["pi", "Pi", "π"],
  ["ln(", "Logaritmo natural", "ln"], ["log(", "Logaritmo de base dez", "log"], ["exp(", "Exponencial", "eˣ"], ["e", "Número de Euler"]
];

export const calculatorPackage = Object.freeze({
  manifest: Object.freeze({
    id: "aralearn.resource.calculator", version: "1.0.0", label: "Calculadora",
    purpose: "Disponibilizar cálculo numérico real para verificar resultados, explorar valores e comparar uma previsão com um cálculo explícito.",
    slots: Object.freeze(["content"]), tool: Object.freeze({ label: "Calculadora", icon: "calculator" }),
    taskOperations: Object.freeze(["calculate", "compare-values", "check-prediction"]),
    academic: academicProfile({ domains: ["matemática", "estatística", "física", "engenharia"],
      knowledgeObjects: ["expressão numérica", "resultado aproximado", "ângulo"],
      conventions: ["precedência explícita", "unidade angular visível", "precisão limitada"],
      appropriateWhen: ["o cálculo apoia o raciocínio da tarefa, sem substituir a justificativa"],
      avoidWhen: ["a tarefa avalia cálculo mental sem apoio", "é necessário cálculo simbólico ou precisão arbitrária"],
      technologies: ["HTML semântico", "parser numérico delimitado"], practiceModes: ["exposition"],
      taxonomy: { primaryFamilyId: "family.quantitative_symbolic", familyIds: ["family.quantitative_symbolic"], structureIds: ["structure.symbolic"], specificity: "disciplinary" } }),
    responseCompatibility: Object.freeze([]), limitations: Object.freeze([limitations]),
    accessibility: "Expressão e unidade angular têm rótulos; Enter calcula e resultado ou erro é anunciado sem deslocar o foco."
  }),
  authoringContract: Object.freeze({
    intent: "Ofereça a calculadora quando o cálculo numérico é um apoio pertinente à tarefa.",
    required: Object.freeze(["title", "angleUnit"]), optional: Object.freeze(["prompt", "initialExpression"]),
    rules: Object.freeze(["Declare radians ou degrees; a escolha permanece visível.", "Não coloque uma resposta esperada em initialExpression quando ela revelaria o exercício.",
      "Use +, -, *, /, ^ e parênteses; multiplicação é explícita. Potências associam à direita e antecedem o sinal unário.",
      "Funções unárias: abs, sqrt, ln, log (base 10), exp, sin, cos, tan; constantes pi e e. Ponto ou vírgula decimal, sem separador de milhar.", limitations]),
    example: Object.freeze({ title: "Compare a estimativa com o cálculo", prompt: "Estime a diagonal antes de calcular a raiz da soma dos quadrados dos catetos.", initialExpression: "sqrt(3^2 + 4^2)", angleUnit: "radians" })
  }),
  schema: Object.freeze({ type: "object", additionalProperties: false, required: ["title", "angleUnit"], properties: {
    title: { type: "string", minLength: 1, maxLength: 300 }, prompt: { type: "string", maxLength: 2000 },
    initialExpression: { type: "string", maxLength: 256 }, angleUnit: { type: "string", enum: ["radians", "degrees"] }
  } }),
  normalize(data) {
    const prompt = text(data?.prompt), initialExpression = text(data?.initialExpression);
    return { title: text(data?.title), angleUnit: data?.angleUnit, ...(prompt ? { prompt } : {}), ...(initialExpression ? { initialExpression } : {}) };
  },
  validate(data) {
    const errors = [];
    if (!text(data.title)) errors.push("A calculadora precisa de um título legível.");
    if (data.initialExpression?.trim()) {
      try { evaluateCalculatorExpression(data.initialExpression, { angleUnit: data.angleUnit }); }
      catch (error) { errors.push(`Expressão inicial: ${error.message}`); }
    }
    return errors;
  },
  render(data, options = {}) {
    const instanceKey = options.instanceId || options.blockKey || "calculator";
    const key = attr(`${instanceKey}::expression`), helpId = attr(`${instanceKey}::help`);
    const docked = options.toolDocked === true, prompt = data.prompt ? prose(data.prompt) : "";
    const row = values => [...values].map(value => keyButton(value)).join("");
    const backspace = button(icon("M9 5H21V19H9L2 12ZM12 9l6 6m0-6-6 6"),
      'data-calculator-backspace aria-label="Apagar último caractere" title="Apagar último caractere"');
    const clear = button(icon("m4 14 8-9a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-6 7H9l-5-5a1 1 0 0 1 0-1ZM9 9l9 9M14 20h7"),
      'data-calculator-clear aria-label="Limpar" title="Limpar"');
    const submit = `<button type="submit" class="primary" aria-label="Calcular" title="Calcular">${icon("M5 9h14M5 15h14")}</button>`;
    const numeric = row("789") + keyButton("÷", "Dividir") + backspace + row("456") + keyButton("×", "Multiplicar") + clear +
      row("123") + keyButton("−", "Subtrair") + keyButton("(", "Abrir parênteses") + keyButton("0") +
      keyButton(",", "Separador decimal") + keyButton(")", "Fechar parênteses") + keyButton("+", "Somar") + submit;
    const angle = (value, label) => button(label, `class="package-calculator-angle-button" data-calculator-angle-unit="${value}" aria-pressed="${data.angleUnit === value}"`);
    const scientific = SCIENTIFIC_KEYS.map(key => keyButton(...key)).join("") +
      `<div class="package-calculator-angle" role="group" aria-label="Unidade dos ângulos">${angle("radians", "Radianos")}${angle("degrees", "Graus")}</div>`;
    const helpIcon = svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.5" r=".9" fill="currentColor" stroke="none"/>');
    return `<section class="runtime-block package-calculator${docked ? " is-docked-tool" : ""}"><h3${docked ? ' class="visually-hidden"' : ""}>${literal(data.title)}</h3>${docked ? "" : prompt}` +
      `<form data-calculator-form><div class="package-calculator-display"><div class="package-calculator-fields"><label class="visually-hidden" for="${key}">Expressão</label>` +
      `<input id="${key}" data-calculator-input type="text" dir="ltr" inputmode="none" maxlength="256" autocomplete="off" autocapitalize="off" spellcheck="false" value="${attr(data.initialExpression || "")}">` +
      '<output data-calculator-output role="status" aria-label="Resultado aproximado" aria-live="polite" aria-atomic="true"></output></div>' +
      '<button type="button" class="package-calculator-mode-toggle" data-calculator-mode-toggle aria-label="Teclado científico" aria-pressed="false" title="Ativar teclado científico">ƒx</button>' +
      `<button type="button" class="package-calculator-help-toggle" data-calculator-help aria-label="Funções e precisão" title="Funções e precisão" aria-expanded="false" aria-controls="${helpId}">${helpIcon}</button></div>` +
      `<div class="package-calculator-keypad-shell"><div class="package-calculator-keypad" role="group" aria-label="Teclado numérico">${numeric}</div>` +
      `<div class="package-calculator-scientific" role="group" aria-label="Teclado científico" data-calculator-scientific hidden>${scientific}</div>` +
      `<div class="package-calculator-limits" id="${helpId}" data-calculator-help-layer hidden>${docked && prompt ? `<div class="package-calculator-prompt">${prompt}</div>` : ""}` +
      '<p>Até 12 algarismos significativos. Ponto ou vírgula decimal, sem milhar. Multiplicação explícita; potências antes do sinal. Resultado aproximado.</p>' +
      '<p>Funções sqrt, abs, ln, log, exp, sin, cos, tan, pi e e. Toque numa função para voltar ao teclado numérico e digitar o argumento. Radianos ou graus ficam no teclado científico.</p></div></div></form></section>';
  },
  toolInteraction: Object.freeze({ bind: client.bindCalculatorTool }),
  accessibleText(data) { return `${data.title}. ${data.prompt || ""} Calculadora em ${data.angleUnit === "degrees" ? "graus" : "radianos"}. ${limitations}`; },
  editableTargets(data) { return [{ path: "title", label: "Editar título da calculadora" }, ...(data.prompt ? [{ path: "prompt", label: "Editar orientação da calculadora" }] : [])]; },
  practiceTargets() { return []; }
});
