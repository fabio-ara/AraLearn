import { parseStudyDestination } from "../../src/domain/courseStudyRoute.js";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { CourseSupabaseAdapter } from "../functions/_shared/aralearn-authoring/courseSupabaseAdapter.js";
import { resolveHumanCourseContext } from "../functions/_shared/aralearn-authoring/courseHumanTaskExecutor.js";
import { humanMaterializationUnitPlan } from "../functions/_shared/aralearn-authoring/courseHumanMaterialization.js";
import { inspectExplanationReconciliation } from "../../src/domain/courseExplanationReconciliation.js";
import { canonicalAuthoringValue } from "../../src/domain/courseAuthoringBasis.js";
import { curricularMap, explanationUnit, practiceUnit, paragraph } from "./course-authoring-current-local-smoke.mjs";
import { localSupabaseConfiguration, createConfirmedLocalUser, signInLocalUser, removeLocalUser,
  createLocalFixtureClient, trackLocalFixtureCreation,
  authorizeLocalMcpSession, cleanupLocalMcpSession,
  LOCAL_APPLICATION_ORIGIN } from "../../tests/support/localSupabaseE2e.js";

const SOURCE = "Fonte sintética sobre sockets";
const CASES = ["navegador", "cliente de correio", "aplicativo de mensagens", "monitor de serviço", "cliente de arquivos", "aplicativo de agenda"];
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const size = text => ({ utf8Bytes: Buffer.byteLength(text, "utf8"), utf16CodeUnits: text.length,
  unicodeCodePoints: [...text].length });
const microsequences = exported => exported.artifact.document.courses[0].modules.flatMap(module =>
  module.lessons.flatMap(lesson => lesson.microsequences));

export function channelFixtures(course) {
  const map = curricularMap(course);
  const idea = explanationUnit().aplicacaoPedagogica.ideiasIntroduzidas[0];
  const names = CASES.map(label => `Socket no ${label}`);
  const coverage = CASES.map(label => `Identificar a interface local no ${label}.`);
  const detail = (index, field) => `${field} no ${CASES[index]}. ` +
    "Distinguir o processo em execução, sua interface local e a relação entre as pontas preserva as condições de cada caso. ".repeat(15).trimEnd();
  map.itensDeEscopo = coverage;
  map.modulos[0].licoes[0].microssequencias = names.map((titulo, index) => ({ titulo,
    objetivo: detail(index, "Objetivo"), dependencias: index ? [names[index - 1]] : [], cobertura: [coverage[index]],
    explicacao: { proposito: detail(index, "Propósito"),
      pressupostos: [1, 2, 3].map(position => detail(index, `Pressuposto ${position}`)),
      relacoes: [1, 2, 3].map(position => detail(index, `Relação ${position}`)),
      fontesPrevistas: [SOURCE] } }));
  assert.ok(JSON.stringify(map).length > 80_000, "A fixture exercita um mapa extenso com continuação.");
  for (const microsequence of map.modulos[0].licoes[0].microssequencias) {
    for (const text of [microsequence.objetivo, microsequence.explicacao.proposito,
      ...microsequence.explicacao.pressupostos, ...microsequence.explicacao.relacoes]) assert.ok(text.length <= 2000);
  }
  const links = content => [{ fonte: SOURCE, relacao: "supported_by", papeis: ["tecnica_conceitual"], ancoras: [1],
    ocorrencias: [{ lugar: "conteudo", recurso: 1, trecho: content.content[0].data.text }] }];
  const parts = [0, 1].map(lot => {
    const indexes = [lot * 3, lot * 3 + 1, lot * 3 + 2];
    const units = indexes.flatMap(index => {
      const theory = explanationUnit(); const practice = practiceUnit();
      for (const unit of [theory, practice]) {
        unit.microssequencia = names[index];
        unit.configuracao.parametros.alvo_microssequencias_por_parte = 3;
        unit.aplicacaoPedagogica.cobertura = [coverage[index]];
        unit.conteudo.title += ` — ${CASES[index]}`;
      }
      theory.conteudo.content[0].data.text += ` No ${CASES[index]}, o processo usa essa interface para entregar dados ao transporte.`;
      if (index > 0) {
        theory.aplicacaoPedagogica.ideiasIntroduzidas = [];
      }
      practice.posicao = 2;
      practice.conteudo.content[0].data.text = `Um ${CASES[index]} precisa entregar dados ao transporte. Identifique a interface local usada pelo processo; diferencie-a da relação entre as pontas da comunicação.`;
      practice.aplicacaoPedagogica.praticas[0].requisito = coverage[index];
      practice.aplicacaoPedagogica.praticas[0].oportunidade = `identificar-interface-caso-${index + 1}`;
      for (const unit of [theory, practice]) unit.fontes = links(unit.conteudo);
      return [theory, practice];
    });
    const explanations = indexes.map(index => ({ microssequencia: names[index], conteudo: {
      title: names[index],
      content: [paragraph(`support-${index + 1}`, `Um processo é um programa em execução. Para enviar dados, ele usa uma interface local chamada socket. Essa interface permite entregar dados ao transporte e receber os dados destinados ao processo. Uma conexão relaciona as pontas da comunicação; um socket representa a interface local de uma dessas pontas. No ${CASES[index]}, separe o programa em execução, a interface que ele usa e a relação entre os participantes. Um processo pode usar vários sockets. O socket pode existir antes de uma conexão. Esses papéis distintos explicam por que trocar o programa não equivale simplesmente a trocar a conexão.`)] } }));
    for (const [position, explanation] of explanations.entries()) {
      const index = indexes[position];
      if (index === 1) explanation.conteudo.content[0].data.text += " O processo usa o socket. Ele pode usar várias interfaces.";
      explanation.fontes = links(explanation.conteudo);
      explanation.reconciliacao = [{ recurso: 1, trecho: explanation.conteudo.content[0].data.text,
        papel: index === 0 ? "introduced" : "revisited", ideias: [idea.nome], requisitos: [coverage[index]],
        motivo: index === 0 ? "Introduz a interface local a partir dos pré-requisitos de processo e transporte."
          : "Retoma a interface local estabelecida no primeiro caso para uma aplicação distinta." }];
    }
    return {
      part: { curso: course, titulo: `Casos de comunicação ${lot + 1}`,
        intencao: "Distinguir processo, interface e relação entre participantes em três casos concretos.",
        microssequencias: indexes.map(index => names[index]), progressao: indexes.map(index => coverage[index]) },
      // A parte agrupa três casos; cada lote focal produz uma microssequência e
      // omite a referência à parte, derivada pelo contrato corrente.
      lots: indexes.map((index, position) => ({ materialization: { curso: course,
        microssequencia: names[index], unidades: units.slice(position * 2, position * 2 + 2),
        explicacoes: explanations.slice(position, position + 1) } }))
    };
  });
  const repertoire = [{ task: "manter_unidade_analise", args: {
    curso: course, operacao: "criar", enunciado: idea.nome, descricao: idea.descricao } },
  ...coverage.map(enunciado => ({ task: "manter_requisito_evidencia", args: { curso: course, operacao: "criar", enunciado,
    representacoes: { explicacao: ["aralearn.resource.paragraph@1.0.0"], unidades: ["aralearn.resource.paragraph@1.0.0"] } } })),
  ...names.map((microssequencia, index) => ({ task: "vincular_repertorio_instrucional", args: {
    curso: course, microssequencia, analise: [idea.nome], evidencias: [coverage[index]] } }))];
  return { map, parts, lots: parts.flatMap(({ lots }) => lots), repertoire };
}

export function wireClient(config, accessToken, measurements) {
  let serial = 0;
  const endpoint = `${config.projectUrl}/functions/v1/aralearn-authoring-mcp`;
  async function exchange(task, args, method = "tools/call") {
    const params = method === "tools/call" ? { name: task, arguments: args } : args;
    const body = JSON.stringify({ jsonrpc: "2.0", id: ++serial, method, params });
    const started = performance.now();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-11-25",
        Origin: LOCAL_APPLICATION_ORIGIN
      },
      body
    });
    const source = await response.text();
    measurements.push({ task, method, status: response.status,
      elapsedMs: Math.round((performance.now() - started) * 100) / 100,
      arguments: size(JSON.stringify(args)), request: size(body), response: size(source),
      contract: response.headers.get("x-aralearn-authoring-contract") });
    assert.equal(response.status, 200, `MCP/${task}: HTTP ${response.status}: ${source.slice(0, 2000)}`);
    const parsed = JSON.parse(source);
    assert.ok(!parsed.error && !parsed.result?.isError, `${task}: ${JSON.stringify(parsed).slice(0, 2200)}`);
    return method === "tools/call" ? parsed.result.structuredContent : parsed.result;
  }
  return { call: (task, args) => exchange(task, args), initialize: async () => {
    const initialized = await exchange("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: {
      name: "aralearn-synthetic-local-channel-proof", version: "1.0.0" } }, "initialize");
    assert.equal(initialized.protocolVersion, "2025-11-25");
    assert.match(initialized.instructions, /Criar inclui revisar após salvar/u);
    const listed = await exchange("tools/list", {}, "tools/list");
    assert.ok(listed.tools.find(tool => tool.name === "preparar_revisao").inputSchema.properties.percurso);
    for (const name of ["criar_curso", "materializar_parte", "exportar_autoria"]) {
      assert.ok(listed.tools.some(tool => tool.name === name), `Catálogo MCP sem ${name}.`);
    }
  } };
}

async function completeRead(client, task, args) {
  let continuation; let literal = ""; let pages = 0; let result;
  do {
    result = await client.call(task, { ...args, ...(continuation ? { continuacao: continuation } : {}) });
    if (result.context.fragmento) {
      const fragment = result.context.fragmento;
      assert.equal(fragment.inicio, literal.length); literal += fragment.texto;
      assert.equal(fragment.fim, literal.length);
    }
    continuation = result.context.continuacao;
    assert.ok(++pages < 80, "A leitura integral não terminou em 80 páginas.");
  } while (continuation);
  return { context: literal ? { ...JSON.parse(literal), ...(result.context.referencia
    ? { referencia: result.context.referencia } : {}) } : result.context, pages };
}

// Um lote focal materializa uma microssequência; a parte é derivada no servidor.
// `concluir` falso conserva a produção parcial de uma parte com vários focos.
export async function materializeChannelPart(client, lot, { concluir = true } = {}) {
  const { curso, microssequencia, unidades, explicacoes } = lot.materialization;
  const prepared = await completeRead(client, "preparar_materializacao", {
    curso, microssequencia, concluir,
    unidades: unidades.map(humanMaterializationUnitPlan), explicacoes
  });
  assert.equal(prepared.context.preflight.state, "ready", JSON.stringify(prepared.context.preflight.blockers));
  const saved = await client.call("materializar_parte", { ...lot.materialization, concluir,
    preparationReference: prepared.context.preflight.referencia });
  return { ...prepared, saved };
}

// Full migrated DB through the canonical adapter; no SQL fixture substitutions.
async function savedClosureState(adapter, principal, courseId, revision) {
  const rows = []; let cursor = null;
  do {
    const page = await adapter.listCourseEntities({ principal, courseId, expectedRevision: revision,
      limit: 50, afterEntityType: cursor?.entityType ?? null, afterEntityId: cursor?.entityId ?? null });
    assert.equal(page.revision, revision);
    rows.push(...page.items);
    cursor = page.hasMore ? page.nextCursor : null;
    assert.ok(!page.hasMore || cursor);
  } while (cursor);
  const inspections = [];
  for (const row of rows.filter(row => row.entityType === "study_unit")) {
    const value = await adapter.getCourseContentInspection({ principal, courseId,
      targetKind: "study_unit", targetId: row.entityId });
    inspections.push({ targetId: row.entityId, inspection: value.inspection, basisHash: value.basisHash });
  }
  return { rows, inspections };
}

// Scripted judgments exercise the transport and state changes, not the
// linguistic ability of a model. No answer data is read in the first phase.
async function verifyFocus(client, course, lot, indexInCourse, defect = false) {
  const { microssequencia, explicacoes } = lot.materialization;
  const focus = { curso: course, percurso: true, microssequencia };
  const scenario = CASES[indexInCourse];
  const theoryEvidence = `No ${scenario}, o processo usa essa interface para entregar dados ao transporte.`;
  const practiceEvidence = `Um ${scenario} precisa entregar dados ao transporte.`;
  const explanationEvidence = `No ${scenario}, separe o programa em execução, a interface que ele usa e a relação entre os participantes.`;
  const read = async (args = focus) => (await completeRead(client, "preparar_revisao", args)).context;
  let practice = await read();
  if (practice.revisaoPedagogica.leituras === 0) {
    assert.match(JSON.stringify(practice.tela), /Ele usa um socket/u);
    await client.call("registrar_inspecao", { referencia: practice.referencia, leitura: {
      trecho: theoryEvidence, interpretacao: "No " + scenario + ", o socket permite ao processo entregar dados.",
      premissa: "O processo usa uma interface de transporte local.", origem: "tela" } });
    practice = await read();
  }
  assert.equal(practice.revisaoPedagogica.leituras, 1);
  assert.equal(practice.revisaoPedagogica.esperados, 3);
  assert.deepEqual([...practice.tela.atividade.alternativas].sort(), ["Conexão", "Socket"]);
  assert.doesNotMatch(JSON.stringify(practice), /answerIds|feedback|expected|conexão relaciona/u);
  await client.call("registrar_inspecao", { referencia: practice.referencia, leitura: {
    trecho: practiceEvidence, interpretacao: "Escolho socket, pois a pergunta se refere a uma ponta no " + scenario + ".",
    premissa: "O processo entrega seus dados ao transporte por uma interface local.", origem: "percurso", posicao: indexInCourse * 3 + 1,
    apoio: "Ele usa um socket" } });
  const support = await read();
  assert.equal(support.consultaFacultativa, true);
  if (indexInCourse === 1) assert.equal(JSON.stringify(support.tela).includes("Ele pode usar várias interfaces"), defect);
  await client.call("registrar_inspecao", { referencia: support.referencia, leitura: defect ? {
    trecho: "Ele pode usar várias interfaces", interpretacao: "Ele pode ser o processo ou o socket.",
    premissa: "Os dois nomes da frase anterior admitem o mesmo pronome.", origem: "lacuna" } : {
    trecho: "Um processo pode usar vários sockets", interpretacao: "O processo do " + scenario + " pode usar várias interfaces.",
    premissa: "Cada socket representa a interface local de uma ponta.", origem: "tela" } });
  const pending = await read();
  assert.equal(pending.revisaoPedagogica.etapa, "confronto");
  assert.equal(pending.referencia, undefined);
  let final; const evidenceUsed = [];
  for (const [index, explanation] of [
    "O primeiro exemplo distingue a interface de uma conexão inteira.",
    "A previsão coincide com o gabarito. O retorno de Conexão explica que ela relaciona pontas.",
    "A consulta detalha por que um programa pode usar várias interfaces e retoma o exemplo."
  ].entries()) {
    const audit = await read({ ...focus, auditoria: true });
    assert.ok(audit.auditoriaPedagogica.basis.citations.length);
    assert.match(JSON.stringify(audit.auditoriaPedagogica), /É a relação de comunicação/u);
    const quote = audit.leitura.trecho;
    // O parecer compacto mantém a conclusão de conjunto; cada tela fornece
    // evidência literal própria, sem gerar seis motivos artificiais.
    const evidence = index === 0 ? null
      : index === 1 ? [quote, "interface local usada pelo processo", "É a relação de comunicação"]
      : [quote, explanationEvidence, practiceEvidence, "É a relação de comunicação"];
    const entry = { referencia: audit.referencia, confronto: "“" + quote + "” no " + scenario + ". " + explanation,
      parecer: { outcome: "consistent", verified: true, ...(evidence ? { evidence } : {}) } };
    if (defect && index === 2) {
      entry.confronto = "“" + quote + "” permite atribuir ao socket uma ação do processo.";
      const reason = "O processo e o socket podem ser o antecedente de Ele. Nomeie o processo.";
      entry.parecer = { outcome: "needs_attention", findings: [{ dimension: "representation", reason }] };
      const failed = await client.call("registrar_inspecao", entry);
      assert.equal(failed.context.revisaoPedagogica.etapa, "correcao");
      assert.ok((await read()).falha.parecer.findings.some(item => item.includes(reason)));
      const resume = await completeRead(client, "retomar_curso", { titulo: course, microssequencia, autonomo: true });
      assert.equal(resume.context.revisaoPedagogica.etapa, "correcao");
      const fixed = structuredClone(explicacoes[0]);
      const block = fixed.conteudo.content[0].data;
      block.text = block.text.replace(" O processo usa o socket. Ele pode usar várias interfaces.", "");
      fixed.reconciliacao[0].trecho = block.text;
      fixed.fontes[0].ocorrencias[0].trecho = block.text;
      const result = await client.call("aplicar_correcoes", { curso: course, explicacoes: [fixed] });
      assert.equal(result.context.revisaoPedagogicaDoCurso.revisados, 3);
      assert.equal(result.context.revisaoPedagogicaDoCurso.leituras, 3);
      assert.equal((await read()).revisaoPedagogica.etapa, "leitura");
      return failed.context.revisaoPedagogica;
    }
    if (index === 0) assert.ok(quote.includes(scenario), "O trecho da teoria cita o cenário literal da tela.");
    assert.equal(entry.parecer.outcome, "consistent", "As três telas preservam o mesmo julgamento de conjunto.");
    const submitted = entry.parecer.evidence ?? [quote];
    assert.ok(submitted.some(text => text.includes(scenario)),
      "O parecer compacto cita uma passagem própria da tela com o cenário literal.");
    evidenceUsed.push(submitted);
    final = await client.call("registrar_inspecao", entry);
    assert.equal(final.context.revisaoPedagogica.revisados, index + 1);
    if (index === 0) assert.deepEqual((await client.call("registrar_inspecao", entry)).context, final.context);
  }
  assert.equal(evidenceUsed.length, 3);
  assert.equal(new Set(evidenceUsed.map(evidence => JSON.stringify(evidence))).size, 3,
    "As três telas mantêm passagens diferentes com o mesmo julgamento de conjunto.");
  assert.equal(final.context.revisaoPedagogica.etapa, "concluida");
  return final.context.revisaoPedagogica;
}

async function verifySavedPass(client, course, fixture) {
  const coverage = async () => (await completeRead(client, "preparar_revisao", { curso: course, percurso: true })).context.revisaoPedagogica;
  const focal = await verifyFocus(client, course, fixture.lots[0], 0);
  const partial = await coverage();
  assert.equal(partial.etapa, "leitura");
  assert.equal(partial.esperados, 18);
  assert.equal(partial.revisados, 3);
  const failure = await verifyFocus(client, course, fixture.lots[1], 1, true);
  for (let index = 1; index < fixture.lots.length; index++) {
    await verifyFocus(client, course, fixture.lots[index], index);
  }
  const complete = await coverage();
  assert.equal(complete.etapa, "concluida");
  assert.equal(complete.revisados, 18);
  return { focal, partial, failure, complete };
}

export async function runLocalAuthoringChannels(environment = process.env) {
  const config = localSupabaseConfiguration(environment);
  const marker = randomUUID(); const password = `Channels-${marker}-Aa1!`;
  const email = `channels-${marker}@example.test`; const courses = []; const measurements = [];
  const mcpLifecycle = {}; let userId; let primaryError; let ownerClient;
  const adapter = new CourseSupabaseAdapter({ supabaseUrl: config.projectUrl, publicSupabaseUrl: config.projectUrl,
    serverApiKey: config.adminKey, publishableKey: config.publishableKey,
    publicAppUrl: environment.ARALEARN_LOCAL_APPLICATION_ORIGIN || LOCAL_APPLICATION_ORIGIN, attempts: 1 });
  const results = [];
  try {
    const created = await createConfirmedLocalUser(config, { email, password, marker });
    assert.equal(created.response.status, 200);
    userId = created.payload.id;
    const signIn = await signInLocalUser(config, { email, password });
    assert.equal(signIn.response.status, 200);
    const userAccessToken = signIn.payload.access_token;
    ownerClient = await createLocalFixtureClient(config, { ownerId: userId, accessToken: userAccessToken,
      origin: environment.ARALEARN_LOCAL_APPLICATION_ORIGIN || LOCAL_APPLICATION_ORIGIN });
    const principal = { actorId: userId, authenticationKind: "oauth", scopes: ["authoring:read", "authoring:write"] };
    await authorizeLocalMcpSession(config, { userAccessToken, userId, lifecycle: mcpLifecycle });
    const client = wireClient(config, mcpLifecycle.accessToken, measurements);
    await client.initialize();
    const title = `Fixture canais MCP ${marker.slice(0, 8)}`;
    const fixture = channelFixtures(title);
    await trackLocalFixtureCreation(config, { ownerId: userId,
      courseIdFromResult: result => { const id = parseStudyDestination(new URL(result.deepLink).hash)?.entityPath[0]; if (id) courses.push(id); return id; },
      create: () => client.call("criar_curso", { titulo: title, objetivo: "Distinguir processo, socket e conexão em seis casos sintéticos." }) });
    const initial = await resolveHumanCourseContext({ adapter, principal, course: title });
    const courseId = initial.course.id; assert.ok(courses.includes(courseId));
    await client.call("manter_fonte", { curso: title, metadados: { titulo: SOURCE,
      papeisSugeridos: ["tecnica_conceitual"], citacao: "AraLearn. Fonte sintética sobre sockets para testes locais. 2026.",
      verificacao: "nao_verificada", visibilidadeNoEstudo: "citacao" }, ancoras: [{
      seletor: { tipo: "paginas", paginaInicial: 1, paginaFinal: 1 }, localizadorHumano: "p. 1 da fixture",
      trechoDeVerificacao: "Um socket liga o processo ao transporte." }] });
    const confirmation = await client.call("salvar_mapa_curricular", fixture.map);
    assert.ok(measurements.at(-1).response.utf8Bytes < 4000, "A confirmação de escrita não deve repetir o mapa.");
    const recovered = await client.call("consultar_planejamento", { curso: title, resumo: true });
    assert.ok(measurements.at(-1).response.utf8Bytes < 4000, "A recuperação deve permanecer pequena.");
    assert.equal(recovered.context.referenciaParaAprovar, confirmation.context.referenciaParaAprovar);
    assert.equal(recovered.context.revisaoDoCurso, confirmation.context.revisaoDoCurso);
    assert.ok(recovered.context.referenciaParaAprovar);
    assert.ok(Number.isInteger(recovered.context.revisaoDoCurso));
    const savedMap = await completeRead(client, "consultar_planejamento", { curso: title });
    assert.ok(savedMap.pages > 1, "O planejamento extenso precisa de continuação.");
    assert.equal(savedMap.context.referenciaParaAprovar, recovered.context.referenciaParaAprovar);
    const expectedMicros = fixture.map.modulos[0].licoes[0].microssequencias;
    const savedMicros = savedMap.context.mapaCurricular.modulos[0].licoes[0].microssequencias;
    assert.equal(savedMicros.length, expectedMicros.length);
    for (const [index, expected] of expectedMicros.entries()) {
      assert.equal(savedMicros[index].objetivo, expected.objetivo);
      for (const field of ["proposito", "pressupostos", "relacoes"]) {
        assert.deepEqual(savedMicros[index].explicacao[field], expected.explicacao[field]);
      }
    }
    for (const task of ["consultar_planejamento", "retomar_curso"]) {
      const start = measurements.length;
      const focused = await completeRead(client, task, { ...(task === "retomar_curso" ? { titulo: title } : { curso: title }),
        microssequencia: expectedMicros[0].titulo });
      const focalLiteral = JSON.stringify(focused.context);
      assert.ok(focalLiteral.includes(expectedMicros[0].objetivo), "O foco conserva seu objetivo integral.");
      assert.ok(!focalLiteral.includes(expectedMicros.at(-1).titulo), "A retomada focal não inclui o último ramo do curso.");
      assert.ok(focused.pages < savedMap.pages, "O foco não deve transportar o mapa completo.");
      for (const measurement of measurements.slice(start)) {
        assert.ok(measurement.response.utf8Bytes < 20_000, "Cada resposta focal deve caber no orçamento de transporte.");
      }
    }
    await client.call("aprovar_mapa_curricular", { referencia: savedMap.context.referenciaParaAprovar });
    for (const entry of fixture.repertoire) await client.call(entry.task, entry.args);
    let firstLot; let firstSourceLinks; const lots = [];
    for (const [index, group] of fixture.parts.entries()) {
      const part = await client.call("salvar_parte", group.part);
      let { revisaoDoCurso } = part.context;
      assert.ok(Number.isSafeInteger(revisaoDoCurso));
      let preparePages = 0;
      for (const [position, lot] of group.lots.entries()) {
        // A última sequência exercita a conferência opcional dos clientes anteriores.
        if (position === group.lots.length - 1) {
          const prepared = await materializeChannelPart(client, lot, { concluir: false });
          assert.equal(prepared.context.preflight.completion, "partial");
          assert.equal(prepared.context.parte.titulo, group.part.titulo);
          assert.equal(prepared.saved.context.revisaoPedagogicaDoCurso.etapa, "leitura");
          preparePages += prepared.pages;
          continue;
        }
        const unidades = lot.materialization.unidades.map(unit => {
          const copy = structuredClone(unit);
          delete copy.configuracao;
          return copy;
        });
        const saved = await client.call("materializar_parte", { ...lot.materialization, unidades, revisaoDoCurso });
        assert.equal(saved.context.revisaoPedagogicaDoCurso.etapa, "leitura");
        assert.ok(saved.context.revisaoDoCurso > revisaoDoCurso);
        revisaoDoCurso = saved.context.revisaoDoCurso;
      }
      const pass = { curso: title, parte: index + 1, percurso: true };
      const first = (await completeRead(client, "preparar_revisao", pass)).context;
      assert.equal(first.revisaoPedagogica.etapa, "leitura");
      assert.equal(first.revisaoPedagogica.esperados, 9);
      assert.equal(first.revisaoPedagogica.estruturaCompleta, false);
      assert.doesNotMatch(JSON.stringify(first.tela), /answerIds|feedback|misconceptionId|explanationPlan/u);
      const entry = { referencia: first.referencia, leitura: {
        trecho: `No ${CASES[index * 3]}, o processo usa essa interface para entregar dados ao transporte.`,
        interpretacao: "O processo usa o socket para entregar dados ao transporte no " + CASES[index * 3] + ".",
        premissa: "O socket identifica uma ponta e a conexão relaciona duas pontas.", origem: "tela" } };
      for (let attempt = 0; attempt < 2; attempt++) {
        const saved = await client.call("registrar_inspecao", entry);
        assert.equal(saved.context.leituraRegistrada, true);
        assert.equal(saved.context.revisaoPedagogica.leituras, 1);
      }
      const second = (await completeRead(client, "preparar_revisao", pass)).context;
      assert.ok(second.tela.atividade);
      assert.doesNotMatch(JSON.stringify(second), /answerIds|misconceptionId|auditoriaPedagogica/u);
      // Register a deliberately unresolved synthetic inspection before closure.
      const reviewContext = await resolveHumanCourseContext({ adapter, principal, course: title, part: index + 1 });
      const reviewState = await savedClosureState(adapter, principal, courseId, reviewContext.course.revision);
      const reviewTarget = reviewState.rows.find(row => row.entityType === "study_unit" && row.content.role === "theory");
      assert.ok(reviewTarget);
      const reviewBasis = await adapter.getCourseContentInspection({ principal, courseId,
        targetKind: "study_unit", targetId: reviewTarget.entityId });
      const quote = reviewTarget.content.content.find(block => block.package === "aralearn.resource.paragraph").data.text;
      await adapter.recordCourseContentInspection({ principal, courseId, targetKind: "study_unit",
        targetId: reviewTarget.entityId, expectedBasisHash: reviewBasis.basisHash,
        requestId: randomUUID(), report: { summary: "Parecer sintético conservador para a prova de preservação.",
          outcome: "needs_attention", findings: ["Esta Unidade expositiva não recolhe justificativa independente do aluno."],
          checks: ["alignment", "evidence", "representation", "feedback", "sufficiency", "configuration"].map(dimension => ({
            dimension, result: "insufficient", reason: "A passagem expositiva isolada não demonstra domínio pelo aluno; a prova não concede aprovação pedagógica.", evidence: [quote] })) } });
      const beforeClose = await resolveHumanCourseContext({ adapter, principal, course: title, part: index + 1 });
      const beforeExport = await adapter.getCourseAuthoringExport({ principal, courseId,
        expectedRevision: beforeClose.course.revision, scope: { kind: "course", ref: null } });
      const savedBefore = await savedClosureState(adapter, principal, courseId, beforeClose.course.revision);
      const inspectedBefore = savedBefore.inspections.find(row => row.targetId === reviewTarget.entityId);
      assert.equal(inspectedBefore.inspection.state, "current");
      assert.equal(inspectedBefore.inspection.report.outcome, "needs_attention");
      const emptyClosure = { curso: title, microssequencia: group.lots.at(-1).materialization.microssequencia,
        unidades: [], concluir: true, autonomo: true };
      const ready = await client.call("preparar_materializacao", emptyClosure);
      assert.equal(ready.context.preflight.state, "ready", JSON.stringify(ready.context.preflight.blockers));
      assert.equal(ready.context.preflight.completion, "complete");
      const afterPrepare = await resolveHumanCourseContext({ adapter, principal, course: title, part: index + 1 });
      assert.equal(afterPrepare.course.revision, beforeClose.course.revision, "Preparo vazio deve ser read-only.");
      await client.call("materializar_parte", emptyClosure);
      const afterClose = await resolveHumanCourseContext({ adapter, principal, course: title, part: index + 1 });
      assert.equal(afterClose.course.revision, beforeClose.course.revision + 1);
      const savedAfter = await savedClosureState(adapter, principal, courseId, afterClose.course.revision);
      assert.deepEqual(savedAfter, savedBefore, "Fechamento preserva entidades, bases, aplicações, fontes, timestamps e inspeções atuais.");
      const afterExport = await adapter.getCourseAuthoringExport({ principal, courseId,
        expectedRevision: afterClose.course.revision, scope: { kind: "course", ref: null } });
      assert.deepEqual(microsequences(afterExport), microsequences(beforeExport),
        "Fechar sem produção preserva todas as unidades e Explicações.");
      const sourceState = values => values.map(value => Object.fromEntries(Object.entries(value).filter(([key]) => key !== "courseRevision")));
      assert.deepEqual(sourceState(afterExport.artifact.explanationSources), sourceState(beforeExport.artifact.explanationSources),
        "Fechamento vazio preserva as fontes.");
      const read = await completeRead(client, "exportar_autoria", { recorte: { curso: title } });
      const exported = read.context.authoringExport;
      const context = await resolveHumanCourseContext({ adapter, principal, course: title, part: index + 1 });
      const independentlyRead = await adapter.getCourseAuthoringExport({ principal, courseId,
        expectedRevision: context.course.revision, scope: { kind: "course", ref: null } });
      assert.deepEqual(exported, independentlyRead, "O canal deve devolver o mesmo export integral da revisão corrente.");
      const all = microsequences(exported); const materialized = all.filter(ms => ms.explanation);
      assert.equal(materialized.length, (index + 1) * 3);
      assert.equal(materialized.reduce((total, ms) => total + ms.studyUnits.length, 0), (index + 1) * 6);
      assert.equal(exported.artifact.explanationSources.length, (index + 1) * 3);
      for (const expected of group.lots.flatMap(entry => entry.materialization.explicacoes)) {
        const actual = all.find(ms => ms.title === expected.microssequencia).explanation;
        assert.deepEqual({ title: actual.title, content: actual.content }, expected.conteudo);
        const reconciliation = actual.reconciliation;
        const checked = inspectExplanationReconciliation(actual, {
          contentBasis: createHash("sha256").update(canonicalAuthoringValue(expected.conteudo)).digest("hex"),
          analysisUnitIds: context.plan.plan.instructionalAnalysisUnits.map(item => item.id),
          evidenceRequirementIds: context.plan.plan.evidenceRequirements.map(item => item.id),
          microsequenceIds: all.map(item => item.id) });
        assert.equal(checked.ready, true, JSON.stringify(checked.blockers));
        assert.equal(reconciliation.entries.length, 1);
        assert.equal(reconciliation.entries[0].quote, expected.reconciliacao[0].trecho);
        assert.equal(reconciliation.entries[0].role, expected.reconciliacao[0].papel);
        assert.deepEqual(reconciliation.entries[0].analysisUnitIds, expected.reconciliacao[0].ideias.map(statement =>
          context.plan.plan.instructionalAnalysisUnits.find(item => item.statement === statement).id));
        assert.deepEqual(reconciliation.entries[0].evidenceRequirementIds, expected.reconciliacao[0].requisitos.map(statement =>
          context.plan.plan.evidenceRequirements.find(item => item.statement === statement).id));
      }
      const stableSourceLinks = all.slice(0, 3).map(ms => {
        const read = exported.artifact.explanationSources.find(item => item.query.targetId === ms.id);
        assert.ok(read, "A Explicação do primeiro lote perdeu sua leitura de proveniência.");
        return { microsequenceId: read.query.targetId, items: read.items };
      });
      if (index === 0) { firstLot = structuredClone(all.slice(0, 3)); firstSourceLinks = structuredClone(stableSourceLinks); }
      else {
        assert.deepEqual(all.slice(0, 3), firstLot, "O segundo lote alterou o conteúdo do primeiro.");
        assert.deepEqual(stableSourceLinks, firstSourceLinks, "O segundo lote alterou as fontes do apoio do primeiro.");
      }
      lots.push({ lot: index + 1, revision: context.course.revision, preparePages,
        exportPages: read.pages, studyUnits: (index + 1) * 6, explanations: materialized.length,
        emptyClosure: { ready: true, revisionBefore: beforeClose.course.revision, revisionAfter: afterClose.course.revision, contentPreserved: true, sourcesPreserved: true },
        firstLotContentSha256: digest(firstLot), firstLotSourceLinksSha256: digest(firstSourceLinks) });
    }
    const review = await verifySavedPass(client, title, fixture);
    // Exercita a composição SQL depois da revisão, sem preparar dados por fora do MCP.
    const { microssequencia, unidades } = fixture.lots[0].materialization;
    const revision = async () => (await completeRead(client, "retomar_curso",
      { titulo: title, microssequencia, autonomo: true })).context.revisaoDoCurso;
    const first = (await adapter.listCourseStudyUnits({ principal, courseId,
      expectedRevision: await revision(), scopeKind: "course", limit: 1 })).items[0].studyUnit;
    assert.equal(first.title, unidades[0].conteudo.title);
    const readLinks = async () => (await adapter.getCourseSources({ principal, courseId,
      expectedRevision: await revision(), mode: "target", sourceId: null, targetKind: "study_unit",
      targetId: first.id, cursor: null, limit: 1 })).items[0].sourceLinks;
    const initialLinks = await readLinks();
    assert.equal(initialLinks.length, 1);
    const unit = { ...structuredClone(unidades[0]), unidade: first.id };
    delete unit.configuracao;
    const replace = () => materializeChannelPart(client, { materialization: {
      curso: title, microssequencia, unidades: [unit] } });
    await replace();
    assert.deepEqual(await readLinks(), initialLinks);
    delete unit.fontes;
    await replace();
    assert.deepEqual(await readLinks(), initialLinks);
    unit.fontes = [];
    await replace();
    assert.deepEqual(await readLinks(), []);
    results.push({ protocol: "mcp", lots, firstLotPreserved: true, independentExportMatches: true, review });
  } catch (error) { primaryError = error; }
  const cleanupErrors = [];
  for (const courseId of courses) {
    await ownerClient.maintainCourse({ courseId,
      operation: "delete_owned_course", confirmed: true, requestId: randomUUID() })
      .then(result => assert.equal(result.fileCleanupPending, false, "A limpeza do curso sintético deve terminar antes da conta."))
      .catch(error => cleanupErrors.push(error));
  }
  await cleanupLocalMcpSession(config, mcpLifecycle).catch(error => cleanupErrors.push(error));
  if (userId && cleanupErrors.length === 0) await removeLocalUser(config, userId).then(result => {
    assert.ok([200, 204, 404].includes(result.response.status), `Limpeza de usuário: HTTP ${result.response.status}`);
  }).catch(error => cleanupErrors.push(error));
  if (cleanupErrors.length) throw new AggregateError(primaryError ? [primaryError, ...cleanupErrors] : cleanupErrors,
    "Falha na limpeza sintética dos canais; identidades pendentes foram preservadas.");
  if (primaryError) throw primaryError;
  return { contract: "aralearn.local-authoring-channels-proof.v1", recordedAt: new Date().toISOString(),
    evidence: "HTTP Edge + OAuth + PostgREST/Auth/Postgres locais reais; cliente Node sintético",
    notProven: ["cliente MCP externo", "ambiente hospedado", "eficácia pedagógica"],
    cleanup: { completed: true, coursesRemoved: courses.length, syntheticUserRemoved: true, mcpClientRemoved: true }, results, measurements };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${JSON.stringify(await runLocalAuthoringChannels())}\n`);
}
