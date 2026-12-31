import { PRACTICE_VARIATION_DIMENSIONS } from "../domain/courseDesignParameters.js";
import { shortenOpportunity } from "./courseAuthoringInspection.js";
import { RESOURCE_PACKAGE_REGISTRY } from "../resources/catalog/resourceCatalog.js";

const SLOTS = Object.freeze(["content", "feedback", "response"]);
const invalid = message => Object.assign(new Error(message), { code: "invalid_turn" });
const isPlain = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const packageKey = value => String(value ?? "").normalize("NFC").trim().toLocaleLowerCase("pt-BR");
const packageAliases = manifest => [
  manifest.id,
  manifest.id.replace(/^aralearn\.(resource|response)\./u, ""),
  manifest.label
];

function policyFrom(item, view) {
  const policy = item?.designSnapshot?.componentPolicy?.policy
    ?? item?.componentPolicy?.effectiveAssignment?.policy
    ?? item?.componentPolicy?.policy
    ?? item?.politicaDeComponentes?.politica
    ?? view?.componentPolicy?.effectiveAssignment?.policy
    ?? view?.componentPolicy?.policy
    ?? view?.politicaDeComponentes?.politica;
  return isPlain(policy) ? policy : null;
}

// preferredRefs orienta desempates no servidor, não reduz nem reordena o
// catálogo devolvido ao cliente. A elegibilidade segue a mesma precedência
// do backend: exclusão vence; allow_only exige a referência permitida.
function allowedByPolicy(manifest, policy) {
  if (!policy) return true;
  const reference = `${manifest.id}@${manifest.version}`;
  const excluded = Array.isArray(policy.excludedRefs) ? policy.excludedRefs : [];
  if (excluded.includes(reference)) return false;
  return policy.availability !== "allow_only" ||
    Array.isArray(policy.allowedRefs) && policy.allowedRefs.includes(reference);
}

function publicOption(manifest) {
  return {
    id: manifest.id,
    versao: manifest.version,
    finalidade: manifest.purpose,
    limites: [...(manifest.limitations ?? [])],
    evitar: [...(manifest.academic?.avoidWhen ?? [])]
  };
}

function requestedContracts(requested) {
  if (!Array.isArray(requested)) {
    throw invalid("Informe os contratos por uma lista de ids instalados.");
  }
  const catalog = RESOURCE_PACKAGE_REGISTRY.listCatalog()
    .filter(manifest => manifest.authoringEligibility === "current");
  const contracts = [];
  const requestedTexts = new Set();
  const included = new Set();
  for (const requestedValue of requested) {
    if (typeof requestedValue !== "string" || !requestedValue.trim()) {
      throw invalid("Informe os contratos por ids de pacotes instalados.");
    }
    const text = requestedValue.trim();
    if (requestedTexts.has(text)) continue;
    requestedTexts.add(text);
    const at = text.lastIndexOf("@");
    const exactVersion = at > 0 && at < text.length - 1;
    const id = exactVersion ? text.slice(0, at) : text;
    const version = exactVersion ? text.slice(at + 1) : null;
    const matches = catalog.filter(manifest => manifest.id === id &&
      (!exactVersion || manifest.version === version));
    if (!matches.length) {
      const shown = text.length > 120 ? `${text.slice(0, 119)}…` : text;
      throw invalid(`Contrato indisponível para “${shown}”; peça um id instalado.`);
    }
    if (matches.length > 1) {
      throw invalid(`Contrato ambíguo para “${id}”; informe id@versão.`);
    }
    const manifest = matches[0];
    const reference = `${manifest.id}@${manifest.version}`;
    if (included.has(reference)) continue;
    included.add(reference);
    contracts.push(RESOURCE_PACKAGE_REGISTRY.getAuthoringContract(manifest.id, manifest.version));
  }
  return contracts;
}

export function repairCatalog(screen, requested = []) {
  const view = isPlain(screen)
    ? (Array.isArray(screen.studyUnits) ? screen : isPlain(screen.context) ? screen.context : screen)
    : {};
  const contracts = requestedContracts(requested);
  const catalog = RESOURCE_PACKAGE_REGISTRY.listCatalog()
    .filter(manifest => manifest.authoringEligibility === "current");
  const units = Array.isArray(view.studyUnits) ? view.studyUnits : [];
  const targets = units.length ? units.map((item, index) => ({
    posicao: Number.isSafeInteger(item?.studyUnit?.position) && item.studyUnit.position > 0
      ? item.studyUnit.position : index + 1,
    titulo: typeof item?.studyUnit?.title === "string" ? item.studyUnit.title : null,
    policy: policyFrom(item, view)
  })) : [{ posicao: null, titulo: null, policy: policyFrom(null, view) }];
  const groups = [];
  const byOptions = new Map();
  for (const target of targets) {
    const eligible = catalog.filter(manifest => allowedByPolicy(manifest, target.policy));
    const options = Object.fromEntries(SLOTS.map(slot => [slot,
      eligible.filter(manifest => manifest.slots.includes(slot)).map(publicOption)]));
    const signature = JSON.stringify(SLOTS.map(slot => options[slot].map(option =>
      `${option.id}@${option.versao}`)));
    let group = byOptions.get(signature);
    if (!group) {
      group = { unidades: [], opcoes: options };
      byOptions.set(signature, group);
      groups.push(group);
    }
    if (target.posicao !== null) {
      group.unidades.push({ posicao: target.posicao,
        ...(target.titulo ? { titulo: target.titulo } : {}) });
    }
  }
  return {
    aviso: "Não há componente para produção livre; gap verifica respostas curtas em alvos localizados do conteúdo, não prosa livre.",
    politicas: groups,
    contratos: contracts
  };
}

function failComponent(position, index, id, cause) {
  const shownId = String(id ?? "ausente").replace(/\s+/gu, " ").trim().slice(0, 120) || "ausente";
  const rawCause = String(cause || "instância inválida").replace(/\s+/gu, " ").trim();
  const shownCause = rawCause.length > 180 ? `${rawCause.slice(0, 179)}…` : rawCause.replace(/[.\s]+$/u, "");
  const guide = shownId.includes("'") ? JSON.stringify([shownId]) : `['${shownId}']`;
  throw invalid(`posição ${position}, índice ${index}, id “${shownId}”: ${shownCause}. ` +
    `Consulte {acao:'guia',componentes:${guide}}.`);
}

function knownPackageId(rawPackage, catalog) {
  const wanted = packageKey(rawPackage);
  const ids = [...new Set(catalog.filter(manifest =>
    packageAliases(manifest).some(alias => packageKey(alias) === wanted)).map(manifest => manifest.id))];
  return ids.length === 1 ? ids[0] : String(rawPackage ?? "ausente");
}

// Espelha completeHumanContent apenas sobre uma cópia: listas e resposta são
// completadas, papel e tópicos derivados, e package/version/id resolvidos nas
// mesmas formas aceitas pelo backend. O payload recebido nunca é modificado.
export function completeContent(value, explanation, catalog = RESOURCE_PACKAGE_REGISTRY.listCatalog()) {
  if (!isPlain(value)) throw invalid("O conteúdo da correção precisa ser um objeto.");
  const content = structuredClone(value);
  for (const slot of ["content", ...(explanation ? [] : ["feedback"])]) {
    if (content[slot] !== undefined && !Array.isArray(content[slot])) {
      throw invalid(`posição ${slot}: informe uma lista de componentes.`);
    }
  }
  const identities = new Set([
    ...(Array.isArray(content.content) ? content.content : []),
    ...(Array.isArray(content.feedback) ? content.feedback : []),
    content.response
  ].filter(isPlain).map(entry => entry.id).filter(Boolean));
  const instance = (entry, slot, index) => {
    if (!isPlain(entry)) {
      failComponent(slot, index + 1, "ausente", "a instância precisa ser um objeto");
    }
    if (typeof entry.package === "string" && entry.package.includes("@")) {
      const at = entry.package.lastIndexOf("@");
      const version = entry.package.slice(at + 1);
      if (entry.version !== undefined && version !== entry.version) throw invalid("Há duas versões para o mesmo componente.");
      entry.version = version;
      entry.package = entry.package.slice(0, at);
    }
    const wanted = packageKey(entry.package);
    const aliases = catalog.filter(manifest =>
      packageAliases(manifest).some(alias => packageKey(alias) === wanted));
    const matches = aliases.filter(manifest => manifest.slots.includes(slot) &&
      (entry.version === undefined || manifest.version === entry.version));
    const ids = new Set(matches.map(manifest => manifest.id));
    if (ids.size !== 1 || !matches.length) {
      const knownIds = [...new Set(aliases.map(manifest => manifest.id))];
      const shownId = knownIds.length === 1 ? knownIds[0] : knownPackageId(entry.package, catalog);
      let cause;
      if (!aliases.length) cause = "pacote inexistente";
      else if (knownIds.length > 1) cause = "pacote ambíguo";
      else {
        const sameId = catalog.filter(manifest => manifest.id === knownIds[0]);
        if (!sameId.some(manifest => manifest.slots.includes(slot))) {
          cause = `incompatível com a posição ${slot}`;
        } else if (entry.version !== undefined) {
          cause = `versão ${String(entry.version)} não instalada ou incompatível com a posição ${slot}`;
        } else {
          cause = `incompatível com a posição ${slot}`;
        }
      }
      failComponent(slot, index + 1, shownId, cause);
    }
    matches.sort((left, right) => right.version.localeCompare(left.version, "en", { numeric: true }));
    let id = entry.id;
    if (id === undefined) {
      let ordinal = index + 1;
      do { id = `${slot}-${ordinal++}`; } while (identities.has(id));
      identities.add(id);
    }
    return { ...entry, id, package: matches[0].id,
      version: entry.version ?? matches[0].version };
  };
  content.content = (content.content ?? []).map((entry, index) => instance(entry, "content", index));
  if (!explanation) {
    content.response = content.response ? instance(content.response, "response", 0) : null;
    content.feedback = (content.feedback ?? []).map((entry, index) => instance(entry, "feedback", index));
    content.role ??= content.response ? "practice" : "theory";
    content.topics ??= [];
  }
  return content;
}

function validateInstances(content, explanation) {
  const ids = new Set();
  for (const slot of explanation ? ["content"] : SLOTS) {
    const resources = slot === "response" ? (content.response ? [content.response] : []) : content[slot] ?? [];
    for (const [index, instance] of resources.entries()) {
      if (instance.id && ids.has(instance.id)) {
        failComponent(slot, index + 1, instance.package, `id de instância repetido: ${instance.id}`);
      }
      if (instance.id) ids.add(instance.id);
      const validation = RESOURCE_PACKAGE_REGISTRY.validateInstance(instance, slot);
      if (!validation.valid) {
        failComponent(slot, index + 1, instance.package, validation.errors[0] ?? "instância inválida");
      }
    }
  }
}

export function validateRepairComponents(args) {
  if (!isPlain(args)) throw invalid("Informe os argumentos da correção.");
  const catalog = RESOURCE_PACKAGE_REGISTRY.listCatalog();
  for (const [field, explanation] of [["correcoes", false], ["explicacoes", true]]) {
    if (args[field] === undefined) continue;
    if (!Array.isArray(args[field])) throw invalid(`posição ${field}: informe uma lista.`);
    for (const entry of args[field]) {
      if (!isPlain(entry) || !isPlain(entry.conteudo)) continue;
      const content = completeContent(entry.conteudo, explanation, catalog);
      validateInstances(content, explanation);
    }
  }
}

// A malformed component should not force another composition of the whole
// lesson. The model supplies the corrected data, including any answer key.
// Neither the component, its position nor the declared competency can change.
// Feedback, opportunity labels and titles cannot create a new attempt.
// Compare the masked tasks before spending a turn on a title collision.
async function checkAttempts(entries, material, catalog) {
  if (!entries?.some(entry => entry?.conteudo?.response)) return;
  const { projectAttempt } = await import("./courseAuthoringAttempt.js");
  const { canonicalAuthoringValue } = await import("../domain/courseAuthoringBasis.js");
  const attempts = new Map();
  const replacements = new Set(entries.map(unit => unit.posicao).filter(Number.isSafeInteger));
  const register = (unit, position, proposed) => {
    if (!unit?.response) return;
    const { antes } = projectAttempt(completeContent(unit, false, catalog));
    if (!antes.response || antes.pendencia) return;
    const key = canonicalAuthoringValue({
      content: antes.content.map(({ package: pkg, version, data }) => ({ package: pkg, version, data })),
      response: antes.response
    });
    if (proposed && attempts.has(key)) {
      throw invalid("A atividade repete a mesma tentativa da posição " + attempts.get(key) +
        ". Mantenha o requisito. Crie outra decisão que o estudante tenha de tomar antes da resposta. Mudar título ou comentário não basta.");
    }
    attempts.set(key, position);
  };
  const prior = material?.unidades ?? [];
  prior.forEach((entry, i) => {
    if (!replacements.has(entry.posicao ?? i + 1)) register(entry.conteudo, entry.posicao ?? i + 1, false);
  });
  entries.forEach((entry, i) => register(entry.conteudo, entry.posicao ?? prior.length + i + 1, true));
}

// A preflight can reject a valid lesson because of a single binding.
// Ask only for the missing choice. Neither the chapter nor the exercise
// is regenerated, and the server still checks the complete draft.
export async function repairBindings(material, plan, faults, send) {
  const units = material.unidades ?? [];
  // Earlier chapters may supply context without belonging to this unit's
  // repertoire. Preserve their teaching and ask only about the bad reference.
  if (plan?.ideias?.length && plan.retomadas?.length) {
    const refers = (item, ref) => item.posicao === ref || item.enunciado === ref;
    for (const [index, unit] of units.entries()) {
      const app = unit.aplicacaoPedagogica;
      const refs = app?.ideiasUtilizadas;
      if (!Array.isArray(refs)) continue;
      const foreign = refs.filter(id => !plan.ideias.some(item => refers(item, id)) &&
        plan.retomadas.some(item => refers(item, id)));
      if (!foreign.length) continue;
      const retained = refs.filter(id => !foreign.includes(id));
      const used = [...retained, ...app.ideiasIntroduzidas ?? [], ...app.explicacoes?.map(item => item.ideia) ?? []];
      const options = plan.ideias.filter(item => !used.some(id => refers(item, id)));
      const { ideias, motivo } = await send({ etapa: "producao", proximoPasso: { operacao: "conferir_uso" },
        unidade: unit.conteudo, preservadas: retained, opcoes: options,
        tarefa: "A unidade recebeu um vínculo exclusivo de outro foco. O texto e as dependências continuam disponíveis. Qual ideia de opcoes o aluno realmente usa nesta unidade sem nova explicação? Devolva {ideias:[inteiros],motivo:string} usando as posições indicadas em opcoes. Mostre a operação do aluno em motivo. Se não houver uso adicional, devolva ideias vazio e explique. Se o plano ou o ensino for insuficiente, devolva {pendencia:string}." });
      if (!Array.isArray(ideias) || new Set(ideias).size !== ideias.length ||
          ideias.some(id => !Number.isSafeInteger(id) || !options.some(i => i.posicao === id)) ||
          typeof motivo !== "string" || !motivo.trim()) {
        throw invalid("Confira a operação ensinada e os usos adicionais da unidade nas posições disponíveis do foco.");
      }
      const draft = structuredClone(material);
      draft.unidades[index].aplicacaoPedagogica.ideiasUtilizadas = [...retained, ...ideias];
      return { material: draft, ajuste: "uso", unidade: index + 1 };
    }
  }
  const dimensions = PRACTICE_VARIATION_DIMENSIONS;
  const allowed = value => dimensions.includes(value);
  for (const fault of faults) {
    if (fault.code !== "invalid_human_materialization") continue;
    const i = units.findIndex((unit, index) => (unit.posicao ?? index + 1) === fault.unit);
    const practices = units[i]?.aplicacaoPedagogica?.praticas;
    if (!Array.isArray(practices)) continue;
    for (const [index, task] of practices.entries()) {
      const before = task?.dimensoesVariadas;
      if (!Array.isArray(before) || before.every(allowed) && new Set(before).size === before.length) continue;
      const retained = [...new Set(before.filter(allowed))];
      const remaining = dimensions.filter(value => !retained.includes(value));
      const { adicionais, motivo } = await send({ etapa: "producao", proximoPasso: { operacao: "conferir_variacao" },
        atividade: units[i].conteudo, oportunidade: task.oportunidade, preservadas: retained,
        opcoes: remaining.map((nome, i) => ({ numero: i + 1, nome })),
        tarefa: "A lista preservadas já vale para esta prática. Releia a atividade. Além das dimensões preservadas, há outra variação em relação à tarefa que esteja comprovada na tela? Selecione só os números de opcoes em adicionais. Devolva {adicionais:[inteiros],motivo:string}. Se o caso está totalmente descrito pelas preservadas, use adicionais vazio e explique por quê. Não tente repetir a classificação anterior." });
      if (!Array.isArray(adicionais) || new Set(adicionais).size !== adicionais.length ||
          adicionais.some(i => !Number.isSafeInteger(i) || !remaining[i - 1]) ||
          !adicionais.length && !retained.length || typeof motivo !== "string" || !motivo.trim()) {
        throw invalid("Identifique a variação por números distintos da lista e justifique o que muda.");
      }
      const dimensoes = [...retained, ...adicionais.map(i => remaining[i - 1])];
      const draft = structuredClone(material);
      draft.unidades[i].aplicacaoPedagogica.praticas[index].dimensoesVariadas = dimensoes;
      return { material: draft, ajuste: "variacao", unidade: i + 1 };
    }
  }
  for (const fault of faults) {
    if (fault.code !== "human_materialization_incomplete_analysis_inventory" || !fault.idea) continue;
    const matches = plan?.ideias?.filter(item => item.enunciado === fault.idea);
    if (matches?.length !== 1 || !matches[0].ensinadaNoFoco) continue;
    const idea = matches[0];
    if (!Number.isSafeInteger(idea.posicao) || units.some(unit => {
      const applied = unit.aplicacaoPedagogica;
      return [...applied?.ideiasUtilizadas ?? [], ...applied?.ideiasIntroduzidas ?? []]
        .some(ref => ref === idea.posicao || ref === idea.enunciado);
    })) continue;
    const screens = units.map(({ conteudo }, index) => ({ unidade: index + 1,
      blocos: conteudo.content?.filter(block => block.package === "aralearn.resource.paragraph")
        .map(block => block.data?.text).filter(text => typeof text === "string") ?? [],
      pergunta: conteudo.response?.data?.question }));
    const choice = await send({ etapa: "producao", proximoPasso: { operacao: "localizar_uso" },
      ideia: idea, telas: screens,
      tarefa: "A ideia indicada já foi ensinada antes. Em qual unidade o aluno precisa usá-la de novo? Exija uma aplicação concreta do conceito, não apenas uma menção. Responda {unidade,trecho}, citando literalmente a passagem de blocos ou pergunta que comprova esse uso. Se não houver, responda {ausente:true} para rever a aula." });
    if (choice?.ausente === true) continue;
    const index = choice?.unidade - 1;
    const screen = screens[index];
    if (!screen || choice.unidade !== screen.unidade || typeof choice.trecho !== "string" || !choice.trecho.trim() ||
        ![...screen.blocos, screen.pergunta].some(text => typeof text === "string" && text.includes(choice.trecho))) {
      throw invalid("Indique uma unidade e uma passagem exata que demonstre o uso anterior à resposta.");
    }
    const draft = structuredClone(material);
    const application = draft.unidades[index].aplicacaoPedagogica;
    if (!application) continue;
    (application.ideiasUtilizadas ??= []).push(idea.posicao);
    return { material: draft, ajuste: "uso", unidade: index + 1 };
  }
}

export async function refineDraft(args, material, plan, send) {
  const catalog = RESOURCE_PACKAGE_REGISTRY.listCatalog();
  await checkAttempts(args.unidades, material, catalog);
  const titles = material?.unidades?.map(item => item.conteudo.title) ?? [];
  for (const [key, explanation] of [["explicacoes", true], ["unidades", false], ["correcoes", false]]) {
    for (const entry of args[key] ?? []) {
      const body = entry?.conteudo;
      if (!body) continue;
      if (key === "unidades" && titles.some((title, i) => title === body.title && i + 1 !== entry.posicao)) {
        const next = await send({ etapa: "producao", proximoPasso: { operacao: "distinguir" }, titulosEmUso: titles,
          plano: plan, conteudo: body.content, atividade: body.response?.data?.question,
          tarefa: "A unidade nova repetiu um título anterior. Proponha apenas {title} com título específico desta unidade, distinto dos títulos em uso, sem pista da solução. Se a unidade for repetição desnecessária, responda {repeticao:true}." });
        if (!next.title?.trim?.() || titles.includes(next.title)) throw invalid("Distinga o novo ensino do anterior.");
        body.title = next.title;
      }
      const application = entry.aplicacaoPedagogica;
      if (key === "unidades" && Array.isArray(application?.praticas)) {
        for (const practice of application.praticas) {
          const value = practice?.oportunidade;
          if (typeof value === "string" && [...value.trim()].length > 240) {
            practice.oportunidade = await shortenOpportunity(send, body.title, value);
          }
        }
      }
      const coverage = plan?.cobertura;
      if (key === "unidades" && coverage?.length && Array.isArray(application?.cobertura)) {
        const valid = ref => coverage.some(item => item.posicao === ref || item.enunciado === ref);
        if (!application.cobertura.every(valid)) {
          const selection = await send({ etapa: "producao", proximoPasso: { operacao: "conferir_cobertura" },
            conteudo: body, itens: coverage,
            tarefa: "A cobertura indicou item de fora deste foco. Releia o material e indique apenas os itens que ele de fato ensina ou exercita. Responda {cobertura:[...]} usando posicao de itens. Não use números de ideias, de requisitos ou de unidades. Se nenhum corresponde, indique pendencia." });
          const refs = selection?.cobertura;
          if (!Array.isArray(refs) || !refs.length || refs.some(ref => !Number.isSafeInteger(ref) || !valid(ref))) {
            throw invalid("Em cobertura use apenas as posições do programa ligadas a este foco. Se nenhuma for pertinente, reveja o conteúdo.");
          }
          const kept = coverage.filter(item => application.cobertura.includes(item.posicao) || application.cobertura.includes(item.enunciado));
          if (kept.some(item => !refs.includes(item.posicao))) throw invalid("A revisão da cobertura perdeu um item já ligado à unidade.");
          application.cobertura = [...new Set(refs)];
        }
      }
      const completed = completeContent(body, explanation, catalog);
      for (const slot of explanation ? ["content"] : SLOTS) {
        const instances = slot === "response" ? [completed.response] : completed[slot];
        for (const [i, instance] of instances.entries()) {
          if (!instance) continue;
          const result = RESOURCE_PACKAGE_REGISTRY.validateInstance(instance, slot);
          if (result.valid) continue;
          const target = slot === "response" ? body.response : body[slot][i];
          const contract = RESOURCE_PACKAGE_REGISTRY.getAuthoringContract(instance.package, instance.version);
          const fix = await send({ etapa: "producao", proximoPasso: { operacao: "reparar_componente" },
            pacote: instance.package, posicao: slot, dados: instance.data, contrato: contract, recusa: result.errors,
            ...(slot === "response" && { conteudo: completed.content, retorno: completed.feedback }),
            plano: plan,
            tarefa: "Corrija somente os dados deste componente de acordo com o contrato e a causa da recusa. Preserve enunciado, dados, hipóteses, solução e finalidade da atividade. Responda {data} com os dados completos do componente, sem package, version ou id da instância. Não use TeX incompleto. Se a resposta não for dedutível, indique pendencia." });
          // Some providers return the data object itself. It still has to
          // match the complete existing schema for this instance and slot.
          if (fix?.data && Object.keys(fix).length !== 1) {
            failComponent(slot, i + 1, instance.package, "Envie apenas os dados corrigidos, sem outros campos.");
          }
          const data = fix?.data ?? fix;
          const check = RESOURCE_PACKAGE_REGISTRY.validateInstance({ ...instance, data }, slot);
          if (!check.valid) failComponent(slot, i + 1, instance.package, check.errors[0]);
          target.data = data;
        }
      }
    }
  }
}
