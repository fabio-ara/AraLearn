import { canonicalAuthoringValue } from "../domain/courseAuthoringBasis.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../resources/catalog/resourceCatalog.js";

const GUIDE_FIELDS = Object.freeze(["termos", "relacoes", "premissas", "exemplos"]);
const CHAPTER_FIELD = "capitulo";

function plainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function dedupeKey(value) {
  return value.normalize("NFC").replace(/\s+/gu, " ");
}

function uniqueStrings(values) {
  if (!Array.isArray(values)) return [];
  const result = [];
  const seen = new Set();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const text = value.trim();
    const key = dedupeKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function normalizeGuide(guide) {
  if (!plainObject(guide)) return undefined;
  const normalized = {};
  let count = 0;
  for (const field of GUIDE_FIELDS) {
    normalized[field] = uniqueStrings(guide[field]);
    count += normalized[field].length;
  }
  return count ? normalized : undefined;
}

async function chapterVersion(chapter) {
  if (!plainObject(chapter)) return undefined;
  const data = new TextEncoder().encode(canonicalAuthoringValue(chapter));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return "capitulo-v1-" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

// O guia persistido é pequeno e vinculado ao conteúdo exato do capítulo aceito.
export async function bindUnitGuide(guide, chapter) {
  if (!plainObject(guide)) return undefined;
  const version = await chapterVersion(chapter);
  if (!version) return undefined;
  if (Object.hasOwn(guide, CHAPTER_FIELD) && guide[CHAPTER_FIELD] !== version) return undefined;
  const normalized = normalizeGuide(guide);
  return normalized ? { [CHAPTER_FIELD]: version, ...normalized } : undefined;
}

export async function unitGuideForChapter(guide, chapter) {
  if (!plainObject(guide)) return undefined;
  const version = await chapterVersion(chapter);
  if (!version || guide[CHAPTER_FIELD] !== version) return undefined;
  return normalizeGuide(guide);
}

function resourceReference(instance) {
  if (!plainObject(instance)) return undefined;
  const packageName = typeof instance.package === "string" ? instance.package.trim() : "";
  const version = typeof instance.version === "string" ? instance.version.trim() : "";
  if (packageName && version) return packageName + "@" + version;
  return packageName || undefined;
}

function collectLiteralStrings(value, result, seen) {
  if (typeof value === "string") {
    const text = value.trim();
    const key = dedupeKey(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(text);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectLiteralStrings(item, result, seen);
    return;
  }
  if (!plainObject(value)) return;
  for (const key of Object.keys(value)) collectLiteralStrings(value[key], result, seen);
}

function componentText(instance) {
  if (!plainObject(instance)) return "";
  try {
    const readable = RESOURCE_PACKAGE_REGISTRY.accessibleText(instance, "content");
    if (typeof readable === "string" && readable.trim()) return readable.trim();
  } catch {
    // Um componente ainda não normalizado continua acessível pelas folhas literais.
  }
  const values = [];
  collectLiteralStrings(instance.data, values, new Set());
  return values.join("\n");
}

// Índice sem seleção semântica: todo texto aprovado entra, com posição e sem repetições.
export function chapterLocalIndex(chapter) {
  const content = Array.isArray(chapter?.conteudo?.content) ? chapter.conteudo.content : [];
  const byText = new Map();
  const excerpts = [];
  for (const [index, instance] of content.entries()) {
    const text = componentText(instance);
    const key = dedupeKey(text);
    if (!key) continue;
    let entry = byText.get(key);
    if (!entry) {
      entry = { posicoes: [], recursos: [], texto: text };
      byText.set(key, entry);
      excerpts.push(entry);
    }
    const position = index + 1;
    if (!entry.posicoes.includes(position)) entry.posicoes.push(position);
    const resource = resourceReference(instance);
    if (resource && !entry.recursos.includes(resource)) entry.recursos.push(resource);
  }
  const title = typeof chapter?.conteudo?.title === "string" ? chapter.conteudo.title.trim() : "";
  return { ...(title ? { titulo: title } : {}), totalComponentes: content.length, trechos: excerpts };
}

// Bind the common premises to the original excerpts, before either route
// has been composed. The optional chapter is never a source of authority.
export async function teachingBasis(focus, plan, library, send, refusal, solicitacao) {
  const trechos = (library ?? []).flatMap(book => (book.trechos ?? []).filter(item =>
    item.trecho && !item.rever).flatMap(item =>
      item.trecho.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])|\n{2,}/u).map(part => part.trim()).filter(Boolean)
        .map(texto => ({ obra: book.numero, local: item.local, texto }))));
  if (!trechos.length) return;
  const result = await send({ etapa: "producao", proximoPasso: { operacao: "conferir_premissas" },
    foco: focus, ideias: plan.ideias, requisitos: plan.requisitos, recusa: refusal, solicitacao,
    trechos: trechos.map((item, i) => ({ ...item, numero: i + 1 })),
    tarefa: "Prepare só a base factual para ensinar o objetivo nos dois percursos. Distinga ensinar a resolver um tipo de problema de analisar um caso específico da pessoa. Para ensinar, é possível construir exemplos hipotéticos compatíveis com as regras documentadas, identificados como didáticos e separados do que a obra afirma. A falta dos dados de um exemplo a criar não impede o ensino. Para interpretar um caso específico solicitado, não invente dados ausentes nem atribua hipóteses ao material. Confira cada condição no trecho original e faça a contraprova antes de generalizar. Distinga regra, resultado efetivamente observado, hipótese e limite. Para uma tabela cruze os valores com as colunas e teste a busca ou a transformação alegada. Não atribua à representação poderes que não decorrem das regras. Identifique os pré-requisitos que o iniciante precisará efetivamente usar. Não escreva a aula. Retorne {premissas:[{numero,consequencia,limite}],passos:[strings]}. Selecione em numero o número inteiro do trecho (não o da obra). Não transcreva a citação. O aplicativo recuperará o texto exato da obra. Use só as premissas necessárias a este foco, sem antecipar outros objetivos. Em passos indique com frases simples, uma por item, as decisões observáveis distintas, incluindo as que mudam de resultado se uma condição mudar. Só se faltar informação indispensável ao objetivo, devolva exclusivamente {pendencia} com a pergunta necessária. Nunca inclua pendencia junto de premissas." });
  if (typeof result.pendencia === "string" && result.pendencia.trim()) {
    if (!result.premissas?.length || !result.passos?.length) return { pendencia: result.pendencia };
    const decision = await send({ etapa: "producao", proximoPasso: { operacao: "esclarecer_premissa" },
      solicitacao, foco: focus, duvida: result.pendencia, premissas: result.premissas, passos: result.passos,
      tarefa: "A dúvida impede atender ao pedido? Se depende de dados reais ausentes ou de regra sem fundamento, retorne {pendencia} com a pergunta à pessoa. Se o pedido permite construir exemplos hipotéticos com as premissas fornecidas e isso resolve integralmente a dúvida, retorne apenas {suficiente:true,motivo} justificando." });
    if (decision.pendencia || decision.suficiente !== true || !decision.motivo?.trim?.()) {
      return { pendencia: typeof decision.pendencia === "string" && decision.pendencia.trim() || result.pendencia };
    }
  }
  if (!Array.isArray(result.premissas) || !result.premissas.length ||
      !Array.isArray(result.passos) || !result.passos.length || result.passos.some(item => typeof item !== "string" || !item.trim())) {
    throw Object.assign(new Error("Indique as premissas e os passos de aplicação."), { code: "invalid_turn" });
  }
  const premissas = result.premissas.map(item => {
    const source = Number.isSafeInteger(item?.numero) && trechos[item.numero - 1];
    const citacao = item?.citacao ?? source?.texto;
    if (!source || [citacao, item.consequencia, item.limite].some(x => typeof x !== "string" || !x.trim()) ||
        !source.texto.includes(citacao.trim())) {
      throw Object.assign(new Error("Localize literalmente a premissa no trecho indicado e explicite o limite da conclusão."), { code: "invalid_turn" });
    }
    return { obra: source.obra, local: source.local, citacao, consequencia: item.consequencia, limite: item.limite };
  });
  return { premissas, passos: result.passos };
}
