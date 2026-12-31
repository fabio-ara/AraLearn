import { preparedReadFixture } from "../support/preparedReadFixture.js";
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { canonicalAuthoringValue } from "../../src/domain/courseAuthoringBasis.js";
import { bpmnInstance } from "../helpers/bpmnFixture.js";
import { tablePackage } from "../../src/resources/packages/table/index.js";

import { applyHumanCourseCorrections } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanCorrections.js";
import { UNIT_WRITING_GUIDANCE } from "../../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js";
import { COURSE_HUMAN_TASKS, executeHumanCourseTask } from
  "../../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";

test("salvar explicações conserva o aviso de base compartilhada na orientação final", async () => {
  const adapter = adapterFixture();
  const { title, content } = correctedContent("Explicação revista");
  const receipt = await executeHumanCourseTask({ adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth", scopes: ["authoring:read", "authoring:write"] },
    name: "salvar_explicacoes", rawArguments: { curso: "Curso de Redes",
      explicacoes: [{ microssequencia: "Microssequência A", conteudo: { title, content } }] } });
  assert.deepEqual(receipt.context.criteriosDeEntrega, [UNIT_WRITING_GUIDANCE]);
  assert.match(receipt.nextDecision, /base compartilhada.*microssequência inteira.*auditoria: true.*pareceres atuais completos/iu);
  assert.equal(adapter.commits.length, 1);
});

test("salvar_explicacoes recusa papel sem ideia antes de gravar e o mesmo roteiro válido grava uma vez", async () => {
  const adapter = adapterFixture();
  const plan = await adapter.getCourseInstructionalPlan();
  plan.plan.instructionalAnalysisUnits = [{ id: "idea-dns", statement: "DNS resolve nomes" }];
  plan.plan.evidenceRequirements = [];
  adapter.getCourseInstructionalPlan = async () => structuredClone(plan);
  const { title, content } = correctedContent("Explicação com reconciliação");
  const principal = { actorId: COURSE_ID, authenticationKind: "oauth", scopes: ["authoring:read", "authoring:write"] };
  const call = reconciliacao => executeHumanCourseTask({ adapter, principal, name: "salvar_explicacoes",
    rawArguments: { curso: "Curso de Redes", explicacoes: [{ microssequencia: "Microssequência A",
      conteudo: { title, content }, reconciliacao }] } });
  const declaration = { recurso: 1, papel: "introduced", motivo: "Classifica a passagem.", ideias: [], requisitos: [] };
  const before = structuredClone(content);
  for (const [reconciliacao, expected] of [
    [[declaration], "explanation_reconciliation_missing_idea"],
    [[{ ...declaration, motivo: "   ", ideias: ["DNS resolve nomes"] }], "explanation_reconciliation_invalid_entry"]
  ]) {
    await assert.rejects(() => call(reconciliacao), error => {
      assert.equal(error.code, "invalid_explanation_reconciliation");
      assert.equal(error.status, 422);
      assert.equal(error.details.blockers[0].code, expected);
      assert.equal(error.details.blockers[0].entry, 1);
      return true;
    });
  }
  assert.equal(adapter.commits.length, 0, "nenhuma gravação antes da recusa");
  assert.deepEqual(content, before, "a recusa não altera o conteúdo enviado");

  // Mesmo roteiro com a ideia presente: grava uma vez e preserva conteúdo e identidades.
  const receipt = await call([{ ...declaration, ideias: ["DNS resolve nomes"] }]);
  assert.equal(adapter.commits.length, 1);
  const written = adapter.commits[0].upserts[0].content.explanation;
  assert.equal(written.content[0].id, content[0].id);
  assert.equal(written.content[0].data.text, content[0].data.text);
  assert.equal(written.reconciliation.entries.length, 1);
  assert.deepEqual(written.reconciliation.entries[0].analysisUnitIds, ["idea-dns"]);
  assert.ok(receipt.result.length > 0);
});

test("salvar_explicacoes recusa conjunto acima do contrato humano sem gravar", async () => {
  const adapter = adapterFixture();
  const plan = await adapter.getCourseInstructionalPlan();
  plan.plan.instructionalAnalysisUnits = [{ id: "idea-dns", statement: "DNS resolve nomes" }];
  plan.plan.evidenceRequirements = [];
  adapter.getCourseInstructionalPlan = async () => structuredClone(plan);
  // Três tabelas no limite do contrato produzem 248 folhas cada (8 colunas + 240 células),
  // ultrapassando o teto de 512 passagens montadas por declaração de recurso inteiro.
  const table = index => ({ id: `tabela-${index}`, package: tablePackage.manifest.id,
    version: tablePackage.manifest.version, data: {
      columns: Array.from({ length: 8 }, (_, column) => `Coluna ${column + 1}`),
      rows: Array.from({ length: 30 }, () => Array.from({ length: 8 }, () => "Célula verificável")) } });
  const content = [table(1), table(2), table(3)];
  const before = structuredClone(content);
  await assert.rejects(() => executeHumanCourseTask({ adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth", scopes: ["authoring:read", "authoring:write"] },
    name: "salvar_explicacoes", rawArguments: { curso: "Curso de Redes",
      explicacoes: [{ microssequencia: "Microssequência A", conteudo: { title: "Base composta", content },
        reconciliacao: content.map((_, index) => ({ recurso: index + 1, papel: "introduced",
          motivo: "Classifica a tabela inteira.", ideias: ["DNS resolve nomes"], requisitos: [] })) }] } }),
    error => {
      assert.equal(error.code, "invalid_explanation_reconciliation");
      assert.equal(error.status, 422);
      assert.equal(error.details.blockers[0].code, "explanation_reconciliation_too_large");
      assert.equal(Object.hasOwn(error.details.blockers[0], "entry"), false);
      return true;
    });
  assert.equal(adapter.commits.length, 0, "nenhuma gravação antes da recusa");
  assert.deepEqual(content, before, "a recusa não altera o conteúdo enviado");
});

test("BPMN nas correções recusa legado preservado e nova estrutura em Unidade, feedback e Explicação", async () => {
  for (const slot of ["content", "feedback", "explanation"]) {
    const adapter = adapterFixture();
    const candidate = correctedContent("Revisão BPMN");
    const instance = bpmnInstance({ invalid: true });
    let prior = null;
    if (slot === "explanation") {
      candidate.content = [instance];
      const read = adapter.listCourseEntities;
      adapter.listCourseEntities = async () => {
        const page = await read();
        if (prior) page.items[0].content.explanation = prior;
        return page;
      };
    } else {
      candidate[slot].push(instance);
      const read = adapter.listCourseStudyUnits;
      adapter.listCourseStudyUnits = async () => {
        const page = await read();
        if (prior) page.items[0].studyUnit = { ...prior, id: "unit-1", position: 1 };
        return page;
      };
    }
    const input = { adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" }, course: "Curso de Redes",
      ...(slot === "explanation" ? { explanations: [{ microssequencia: "Microssequência A", conteudo: { title: candidate.title, content: candidate.content } }] }
        : { corrections: [{ unidade: 1, conteudo: candidate }] }) };
    await assert.rejects(() => applyHumanCourseCorrections(input), error => error.code === "bpmn_semantics_invalid" && error.status === 422);
    assert.equal(adapter.commits.length, 0);
    prior = structuredClone(slot === "explanation" ? input.explanations[0].conteudo : candidate);
    instance.data.nodes[1].label = "Texto revisto";
    await assert.rejects(() => applyHumanCourseCorrections(input), error => error.code === "bpmn_semantics_invalid");
    assert.equal(adapter.commits.length, 0);
    instance.data.flows = instance.data.flows.filter(flow => flow.id !== "legacy");
    const result = await applyHumanCourseCorrections(input);
    assert.equal(Object.hasOwn(result.context, "bpmnReview"), false);
    assert.equal(adapter.commits.length, 1);
  }
});

// O seletor posicional s? vale na corre??o focal de conte?do.
function focalCorrection(input) {
  return applyHumanCourseCorrections({ allowSourceLinkSelector: true, ...input });
}

const CORRECTION_PRINCIPAL = Object.freeze({ actorId: COURSE_ID, authenticationKind: "oauth",
  scopes: ["authoring:read", "authoring:write"] });

function existingSourceLink(linkId, sourceId, anchorId, occurrenceId, resourceId, quote) {
  return { linkId, sourceId, relation: "supported_by", roles: ["technical_conceptual"],
    anchors: [{ anchorId }],
    occurrences: [{ occurrenceId, slot: "content", resourceId, path: "text", quote, prefix: null, suffix: null }] };
}

// Fixture com estado: a escrita atualiza os vínculos correntes e a revisão,
// como o alvo real faria, para que o replay leia o resultado anterior.
function consolidationAdapter(current) {
  const adapter = adapterFixture();
  const sources = [...new Set(current.map(link => link.sourceId))]
    .map((sourceId, index) => ({ sourceId, revision: 1, title: `Fonte ${index + 1}` }));
  let links = structuredClone(current);
  let revision = 7;
  const readPlan = adapter.getCourseInstructionalPlan;
  adapter.getCourse = async () => ({ courseId: COURSE_ID, title: "Curso de Redes", revision });
  adapter.getCourseInstructionalPlan = async (...args) =>
    ({ ...await readPlan(...args), courseRevision: revision });
  adapter.getCourseSources = async ({ mode, sourceId }) => {
    if (mode === "target") return { items: [{ effective: true, sourceLinks: structuredClone(links) }] };
    if (mode === "catalog") return { items: structuredClone(sources), nextCursor: null };
    return { items: [{ sourceId, revision: 1, anchors: links.find(link => link.sourceId === sourceId)
      .anchors.map(anchor => ({ ...anchor, revision: 1, status: "active", humanLocator: "Seção 1",
        verificationExcerpt: "Hosts usam nomes e endereços." })) }] };
  };
  const commit = adapter.commitCourseComposition;
  adapter.commitCourseComposition = async request => {
    const receipt = await commit(request);
    for (const application of request.sourceAttributionApplications ?? []) {
      links = structuredClone(application.sourceLinks);
    }
    revision = receipt.revision;
    return receipt;
  };
  return adapter;
}

function correctionSource({ fonte = "Fonte 1", vinculo, quotes } = {}) {
  return { fonte, relacao: "supported_by", papeis: ["tecnica_conceitual"], ancoras: [1],
    ...(vinculo === undefined ? {} : { vinculo }),
    ...(quotes === undefined ? {}
      : { ocorrencias: quotes.map(trecho => ({ lugar: "conteudo", recurso: 1, trecho })) }) };
}

for (const target of ["unidade", "explicação"]) {
  test(`correção de ${target} consolida dois vínculos do mesmo binding numa escrita com o seletor vinculo`,
    async () => {
      const { title, content } = correctedContent("Apoio consolidado");
      const resourceId = content[0].id;
      const current = [
        existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1", resourceId, "Conteúdo corrigido"),
        existingSourceLink("link-O2", "source-1", "anchor-1", "occ-O2", resourceId, "percurso necessário")
      ];
      const adapter = consolidationAdapter(current);
      const quotes = ["Conteúdo corrigido", "percurso necessário", "sem comprimir"];
      const fontes = [correctionSource({ vinculo: 1, quotes })];
      const input = { adapter, principal: CORRECTION_PRINCIPAL, course: "Curso de Redes",
        ...(target === "unidade"
          ? { corrections: [{ unidade: 1, conteudo: correctedContent("Apoio consolidado"), fontes }] }
          : { explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content }, fontes }] }) };
      const receipt = await focalCorrection(input);
      assert.equal(adapter.commits.length, 1, "uma única escrita atômica");
      const [application] = adapter.commits[0].sourceAttributionApplications;
      assert.equal(application.replaceExisting, true);
      assert.equal(application.sourceLinks.length, 1, "os dois vínculos viram o conjunto final de um");
      const [link] = application.sourceLinks;
      assert.equal(link.linkId, "link-O1", "preserva a identidade do vínculo selecionado");
      assert.deepEqual(link.anchors, [{ anchorId: "anchor-1" }]);
      assert.deepEqual(link.occurrences.map(({ quote }) => quote), quotes);
      assert.equal(link.occurrences[0].occurrenceId, "occ-O1",
        "a ocorrência equivalente à seleção conserva a identidade");
      const identities = { linkId: link.linkId,
        occurrences: link.occurrences.map(({ occurrenceId }) => occurrenceId) };
      assert.equal(new Set(identities.occurrences).size, 3,
        "a ocorrência nova recebe identidade própria em vez de herdar a do vínculo descartado");
      assert.equal(receipt.context.sourceMode, "explicit");

      // Replay sobre o estado salvo pela primeira escrita: nenhuma identidade muda.
      const replay = await focalCorrection(input);
      assert.equal(replay.context.sourceMode, "explicit");
      assert.equal(adapter.commits.length, 2);
      const [replayed] = adapter.commits[1].sourceAttributionApplications[0].sourceLinks;
      assert.equal(replayed.linkId, identities.linkId);
      assert.deepEqual(replayed.occurrences.map(({ occurrenceId }) => occurrenceId), identities.occurrences);
    });
}

test("seletor vinculo fora de 1..32 é recusado antes de qualquer leitura ou escrita", async () => {
  const { title, content } = correctedContent("Apoio consolidado");
  const adapter = consolidationAdapter([existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1",
    content[0].id, "Conteúdo corrigido")]);
  for (const vinculo of [0, -1, 1.5, 33]) {
    await assert.rejects(() => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
      course: "Curso de Redes",
      corrections: [{ unidade: 1, conteudo: correctedContent("Apoio consolidado"),
        fontes: [correctionSource({ vinculo })] }] }),
      error => error.code === "invalid_human_corrections" && error.status === 422);
    await assert.rejects(() => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
      course: "Curso de Redes",
      explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content },
        fontes: [correctionSource({ vinculo })] }] }),
      error => error.code === "invalid_human_explanation" && error.status === 422);
  }
  assert.equal(adapter.commits.length, 0);
});

test("vínculo de fonte que não é objeto é recusado com erro tipado, sem escrita", async () => {
  const { title, content } = correctedContent("Apoio consolidado");
  const adapter = consolidationAdapter([existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1",
    content[0].id, "Conteúdo corrigido")]);
  for (const fontes of [[null], ["Fonte 1"]]) {
    await assert.rejects(() => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
      course: "Curso de Redes", corrections: [{ unidade: 1, conteudo: correctedContent("Apoio consolidado"),
        fontes }] }),
      error => error.code === "invalid_human_corrections" && error.status === 422);
    await assert.rejects(() => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
      course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A",
        conteudo: { title, content }, fontes }] }),
      error => error.code === "invalid_human_explanation" && error.status === 422);
  }
  assert.equal(adapter.commits.length, 0);
  // O transporte da tarefa devolve o mesmo erro tipado, nunca uma falha interna.
  await assert.rejects(() => executeHumanCourseTask({ adapter, principal: CORRECTION_PRINCIPAL,
    name: "aplicar_correcoes", rawArguments: { curso: "Curso de Redes",
      explicacoes: [{ microssequencia: "Microssequência A", conteudo: { title, content },
        fontes: [null] }] } }),
    error => error.code === "invalid_human_explanation" && error.status === 422);
  assert.equal(adapter.commits.length, 0, "nenhuma escrita parcial");
});

test("seletor vinculo exige posição corrente, fonte coerente e uso único, sem gravar", async () => {
  const { title, content } = correctedContent("Apoio consolidado");
  const resourceId = content[0].id;
  const twoOfOneSource = [
    existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1", resourceId, "Conteúdo corrigido"),
    existingSourceLink("link-O2", "source-1", "anchor-1", "occ-O2", resourceId, "percurso necessário")
  ];
  const call = (adapter, fontes) => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
    course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A",
      conteudo: { title, content }, fontes }] });

  const absent = consolidationAdapter(twoOfOneSource);
  await assert.rejects(() => call(absent,
    [correctionSource({ vinculo: 3, quotes: ["Conteúdo corrigido"] })]),
    error => error.code === "ambiguous_human_source_link" && error.status === 422);
  assert.equal(absent.commits.length, 0, "posição ausente não grava");

  const divergent = consolidationAdapter([
    existingSourceLink("link-A", "source-1", "anchor-1", "occ-A", resourceId, "Conteúdo corrigido"),
    existingSourceLink("link-B", "source-2", "anchor-2", "occ-B", resourceId, "percurso necessário")
  ]);
  await assert.rejects(() => call(divergent, [correctionSource({ fonte: "Fonte 2", vinculo: 1,
    quotes: ["percurso necessário"] })]), error => error.code === "ambiguous_human_source_link");
  assert.equal(divergent.commits.length, 0, "posição de outra fonte não grava");

  const duplicated = consolidationAdapter(twoOfOneSource);
  await assert.rejects(() => call(duplicated, [correctionSource({ vinculo: 1, quotes: ["Conteúdo corrigido"] }),
    correctionSource({ vinculo: 1, quotes: ["percurso necessário"] })]),
    error => error.code === "ambiguous_human_source_link");
  assert.equal(duplicated.commits.length, 0, "a mesma posição não pode ser usada duas vezes");
});

test("sem o seletor o mesmo conjunto permanece ambíguo e não grava", async () => {
  const { title, content } = correctedContent("Apoio consolidado");
  const resourceId = content[0].id;
  const adapter = consolidationAdapter([
    existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1", resourceId, "Conteúdo corrigido"),
    existingSourceLink("link-O2", "source-1", "anchor-1", "occ-O2", resourceId, "percurso necessário")
  ]);
  await assert.rejects(() => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
    course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A",
      conteudo: { title, content },
      fontes: [correctionSource({ quotes: ["Conteúdo corrigido", "percurso necessário"] })] }] }),
    error => error.code === "ambiguous_human_source_link" && error.status === 422);
  assert.equal(adapter.commits.length, 0);
});

test("replay do seletor após consolidar exige releitura: a posição escolhida deixa de existir", async () => {
  const { title, content } = correctedContent("Apoio consolidado");
  const resourceId = content[0].id;
  const adapter = consolidationAdapter([
    existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1", resourceId, "Conteúdo corrigido"),
    existingSourceLink("link-O2", "source-1", "anchor-1", "occ-O2", resourceId, "percurso necessário")
  ]);
  const fontes = [correctionSource({ vinculo: 2, quotes: ["percurso necessário"] })];
  const call = () => focalCorrection({ adapter, principal: CORRECTION_PRINCIPAL,
    course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A",
      conteudo: { title, content }, fontes }] });
  await call();
  const [consolidated] = adapter.commits[0].sourceAttributionApplications[0].sourceLinks;
  assert.equal(consolidated.linkId, "link-O2", "a posição 2 seleciona o segundo vínculo");
  assert.equal(consolidated.occurrences[0].occurrenceId, "occ-O2");
  await assert.rejects(() => call(),
    error => error.code === "ambiguous_human_source_link" && error.status === 422);
  assert.equal(adapter.commits.length, 1,
    "o replay não grava nem reaponta a posição 2 para o vínculo sobrevivente");
});

test("seletor vinculo mantém a invalidação instrucional e não reinterpreta a posição na corrida", async () => {
  const { title, content } = correctedContent("Apoio consolidado");
  const current = [existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1",
    content[0].id, "Conteúdo corrigido")];
  const invalidation = consolidationAdapter(current);
  const receipt = await focalCorrection({ adapter: invalidation, principal: CORRECTION_PRINCIPAL,
    course: "Curso de Redes", corrections: [{ unidade: 1, conteudo: correctedContent("Apoio consolidado"),
      fontes: [correctionSource({ vinculo: 1, quotes: ["Conteúdo corrigido"] })] }] });
  assert.equal(receipt.context.aplicacaoInstrucional.estado, "invalidada_por_conteudo");
  assert.equal(invalidation.commits.length, 1);

  // Corrida: a posição é lida uma vez; nenhuma recarga automática a reinterpreta.
  const twoLinks = [
    existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1", content[0].id, "Conteúdo corrigido"),
    existingSourceLink("link-O2", "source-1", "anchor-2", "occ-O2", content[0].id, "percurso necessário")
  ];
  const race = consolidationAdapter(twoLinks);
  const read = race.getCourseSources;
  let targetReads = 0;
  race.getCourseSources = async args => {
    if (args.mode === "target") targetReads += 1;
    // Uma recarga veria a lista reordenada e a posição 1 passaria a outro vínculo.
    if (args.mode === "target" && targetReads > 1) {
      return { items: [{ effective: true,
        sourceLinks: [structuredClone(twoLinks[1]), structuredClone(twoLinks[0])] }] };
    }
    return read(args);
  };
  const commit = race.commitCourseComposition;
  let attempts = 0;
  race.commitCourseComposition = async request => {
    if (attempts++ === 0) {
      throw Object.assign(new Error("Estado do curso obsoleto"), { code: "stale_course_state", status: 409 });
    }
    return commit(request);
  };
  await assert.rejects(() => focalCorrection({ adapter: race, principal: CORRECTION_PRINCIPAL,
    course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A",
      conteudo: { title, content },
      fontes: [correctionSource({ vinculo: 1, quotes: ["Conteúdo corrigido"] })] }] }),
    error => error.code === "stale_course_state" && error.status === 409);
  assert.equal(targetReads, 1, "a posição não é relida às cegas");
  assert.equal(race.commits.length, 0, "nada é gravado quando a posição poderia mudar de dono");

  // Sem seletor, a releitura automática do CAS continua recompondo a escrita.
  const plain = consolidationAdapter(twoLinks);
  const plainCommit = plain.commitCourseComposition;
  let plainAttempts = 0;
  plain.commitCourseComposition = async request => {
    if (plainAttempts++ === 0) {
      throw Object.assign(new Error("Estado do curso obsoleto"), { code: "stale_course_state", status: 409 });
    }
    return plainCommit(request);
  };
  await focalCorrection({ adapter: plain, principal: CORRECTION_PRINCIPAL, course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content },
      fontes: [correctionSource({ quotes: ["Conteúdo corrigido"] })] }] });
  assert.equal(plainAttempts, 2, "sem seletor o CAS continua com uma releitura");
  assert.equal(plain.commits.length, 1);
  assert.equal(plain.commits[0].sourceAttributionApplications[0].sourceLinks[0].linkId, "link-O1");
});

test("o seletor vinculo pertence às correções; preparo e materialização seguem sem ele", async () => {
  const tasks = new Map(COURSE_HUMAN_TASKS.map(definition => [definition.name, definition]));
  const explanationSelector = name => tasks.get(name).inputSchema.properties.explicacoes
    .items.properties.fontes.items.properties.vinculo;
  for (const name of ["preparar_materializacao", "materializar_parte", "salvar_explicacoes"]) {
    assert.equal(explanationSelector(name), undefined, `${name} não publica o seletor`);
  }
  assert.ok(explanationSelector("aplicar_correcoes"), "a correção focal publica o seletor na Explicação");
  assert.ok(tasks.get("aplicar_correcoes").inputSchema.properties.correcoes.items.properties.fontes
    .items.properties.vinculo, "a correção focal publica o seletor na unidade");

  const { title, content } = correctedContent("Apoio consolidado");
  const adapter = consolidationAdapter([
    existingSourceLink("link-O1", "source-1", "anchor-1", "occ-O1", content[0].id, "Conteúdo corrigido"),
    existingSourceLink("link-O2", "source-1", "anchor-1", "occ-O2", content[0].id, "percurso necessário")
  ]);
  const invoke = (name, vinculo) => executeHumanCourseTask({ adapter, principal: CORRECTION_PRINCIPAL, name,
    rawArguments: { curso: "Curso de Redes",
      explicacoes: [{ microssequencia: "Microssequência A", conteudo: { title, content },
        fontes: [correctionSource({ vinculo, quotes: ["Conteúdo corrigido", "percurso necessário"] })] }] } });
  await assert.rejects(() => invoke("salvar_explicacoes", 1),
    error => error.code === "invalid_human_explanation" && error.status === 422);
  assert.equal(adapter.commits.length, 0,
    "a ferramenta que reenvia a seleção completa recusa o seletor sem gravar");
  const receipt = await invoke("aplicar_correcoes", 1);
  assert.equal(adapter.commits.length, 1, "a correção focal grava uma vez");
  assert.equal(adapter.commits[0].sourceAttributionApplications[0].sourceLinks[0].linkId, "link-O1");
  assert.equal(adapter.commits[0].sourceAttributionApplications[0].sourceLinks.length, 1);
  assert.equal(receipt.context.sourceMode, "explicit");
});

function sourceLink(suffix) {
  return {
    linkId: `link-${suffix}`,
    sourceId: `source-${suffix}`,
    relation: "supported_by",
    roles: ["technical_conceptual"],
    occurrences: [],
    anchors: [{ anchorId: `anchor-${suffix}` }]
  };
}

function adapterFixture() {
  const commits = [];
  const units = [1, 2].map((position) => ({
    ordinal: position,
    version: position + 1,
    studyUnit: {
      id: `unit-${position}`,
      position,
      title: `Unidade ${position}`,
      role: "theory"
    },
    curriculumPath: {
      didacticMicrosequence: { id: "micro-a", title: "Microssequência A" }
    }
  }));
  return {
    commits,
    publicAppUrl: "https://app.example/",
    ...preparedReadFixture(),
    async listCourses() {
      return {
        items: [{ courseId: COURSE_ID, title: "Curso de Redes" }],
        hasMore: false,
        nextCursor: null
      };
    },
    async getCourse() {
      return { courseId: COURSE_ID, title: "Curso de Redes", revision: 7 };
    },
    async getCourseAnchoredAnnotations() {
      return { items: [], annotationSetVersion: 0, hasMore: false, nextCursor: null };
    },
    async listCourseStudyUnits() {
      return { items: units, hasMore: false, nextCursor: null };
    },
    async getCourseReviewPlan(request) { return this.getCourseInstructionalPlan(request); },
    async getCourseInstructionalPlan() {
      return { courseRevision: 7, plan: { title: "Curso de Redes", parts: [{ id: "part-a", position: 0,
        title: "Parte A", microsequences: [{ id: "micro-a", title: "Microssequência A", position: 0 }] }] } };
    },
    async listCourseEntities() {
      return { items: [{ entityType: "microsequence", entityId: "micro-a", parentType: "lesson", parentId: "lesson-a",
        position: 0, version: 2, contentReview: { state: "current" }, content: { title: "Microssequência A",
          goal: "Distinguir nomes e endereços", role: "explain", dependsOn: [], covers: [], checks: [], errors: [] } }],
      hasMore: false, nextCursor: null };
    },
    async getCourseSources({ mode, targetId }) {
      if (mode === "target") {
        return {
          items: [{
            effective: true,
            sourceLinks: [sourceLink(targetId)]
          }]
        };
      }
      if (mode === "catalog") {
        return {
          items: [{
            sourceId: "source-rfc",
            revision: 2,
            title: "Domain names — implementation and specification",
            citationText: "RFC 1035"
          }],
          nextCursor: null
        };
      }
      return {
        items: [{
          sourceId: "source-rfc",
          revision: 2,
          anchors: [{
            anchorId: "anchor-rfc-section-2",
            revision: 3,
            status: "active",
            humanLocator: "Seção 2",
            verificationExcerpt: "Hosts usam nomes e endereços."
          }]
        }]
      };
    },
    async commitCourseComposition(request) {
      commits.push(structuredClone(request));
      return {
        revision: request.expectedRevision + 1,
        deepLink: `#/estudo/${COURSE_ID}?revisao=${request.expectedRevision + 1}`
      };
    }
  };
}

function correctedContent(title) {
  return {
    title,
    role: "theory",
    content: [{
      id: `${title.toLocaleLowerCase("pt-BR").replace(/\s+/gu, "-")}-paragraph`,
      package: "aralearn.resource.paragraph",
      version: "1.0.0",
      data: { text: "Conteúdo corrigido sem comprimir o percurso necessário." }
    }],
    response: null,
    feedback: [],
    topics: ["DNS"]
  };
}

test("correção oauth reutiliza vínculos explícitos e ocorrência sem duplicar âncoras", async () => {
    const adapter = adapterFixture();
    const { title, content } = correctedContent("Apoio com fontes");
    const occurrence = { occurrenceId: "occ-existing", slot: "content", resourceId: content[0].id,
      path: "text", quote: "Conteúdo corrigido", prefix: null, suffix: null };
    const current = [
      { ...sourceLink("rfc"), occurrences: [occurrence] },
      { ...sourceLink("second"), relation: "quoted_from", roles: ["recommended_reading"],
        occurrences: [{ ...occurrence, occurrenceId: "occ-second" }] }
    ];
    adapter.getCourseSources = async ({ mode, sourceId }) => {
      if (mode === "target") return { items: [{ sourceLinks: structuredClone(current) }] };
      if (mode === "catalog") return { items: current.map((link, i) => ({ sourceId: link.sourceId,
        revision: 1, title: `Fonte ${i + 1}` })), nextCursor: null };
      return { items: [{ sourceId, revision: 1, anchors: current.find(link => link.sourceId === sourceId)
        .anchors.map(anchor => ({ ...anchor, status: "active", humanLocator: "p. 1" })) }] };
    };
    const fontes = current.map((link, i) => ({ fonte: `Fonte ${i + 1}`, relacao: link.relation,
      papeis: i === 0 ? ["tecnica_conceitual"] : ["leitura_complementar"], ancoras: [1],
      ...(i === 0 ? { ocorrencias: [{ lugar: "conteudo", recurso: 1, trecho: occurrence.quote }] } : {}) }));
    const input = { adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" }, course: "Curso de Redes",
      explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content }, fontes }] };
    const result = await applyHumanCourseCorrections(input);
    assert.deepEqual(adapter.commits[0].sourceAttributionApplications[0].sourceLinks, current);
    assert.equal(result.context.sourceMode, "explicit");
    assert.deepEqual(adapter.commits[0].upserts[0].content.explanation, { title, content });

    fontes[0].papeis = ["leitura_complementar"];
    fontes[0].ocorrencias[0].trecho = "percurso necessário";
    await applyHumanCourseCorrections(input);
    const changed = adapter.commits[1].sourceAttributionApplications[0].sourceLinks;
    assert.equal(changed[0].linkId, current[0].linkId);
    assert.deepEqual(changed[0].roles, ["recommended_reading"]);
    assert.equal(changed[0].occurrences[0].quote, "percurso necessário");
    assert.notEqual(changed[0].occurrences[0].occurrenceId, occurrence.occurrenceId);
    assert.deepEqual(changed[1], current[1]);

    delete fontes[0].ocorrencias;
    await applyHumanCourseCorrections(input);
    assert.deepEqual(adapter.commits[2].sourceAttributionApplications[0].sourceLinks[0].occurrences,
      current[0].occurrences, "Ocorrências omitidas no vínculo correspondente permanecem intactas.");
    fontes[0].ocorrencias = [];
    await assert.rejects(() => applyHumanCourseCorrections(input), error =>
      error.code === "incomplete_course_source_evidence" && error.details.issues.includes("missing_occurrence"));
    assert.equal(adapter.commits.length, 3, "Remover a ocorrência não pode conservar uma alegação de sustentação.");
    delete fontes[0].ocorrencias;
    fontes.splice(1);
    await applyHumanCourseCorrections(input);
    const replacement = adapter.commits[3].sourceAttributionApplications[0];
    assert.equal(replacement.replaceExisting, true);
    assert.equal(replacement.sourceLinks.length, 1);
    assert.equal(replacement.sourceLinks[0].linkId, current[0].linkId);
    fontes.splice(0);
    await applyHumanCourseCorrections(input);
    assert.deepEqual(adapter.commits[4].sourceAttributionApplications[0].sourceLinks, []);
    assert.equal(adapter.commits[4].sourceAttributionApplications[0].replaceExisting, true);
    delete input.explanations[0].fontes;
    await applyHumanCourseCorrections(input);
    assert.deepEqual(adapter.commits[5].sourceAttributionApplications[0].sourceLinks, current);
    assert.equal(adapter.commits[5].sourceAttributionApplications[0].replaceExisting, undefined);
});

test("correção só do apoio preserva percurso e fontes, sem transportar aprovação", async () => {
  const adapter = adapterFixture();
  const { title, content } = correctedContent("Apoio revisto");
  const receipt = await applyHumanCourseCorrections({ adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content } }] });
  assert.equal(adapter.commits.length, 1);
  const write = adapter.commits[0];
  assert.equal(write.upserts.length, 1);
  assert.equal(write.upserts[0].entityType, "microsequence");
  assert.deepEqual(write.upserts[0].content.explanation, { title, content });
  assert.equal(write.upserts[0].content.goal, "Distinguir nomes e endereços");
  assert.equal(Object.hasOwn(write.upserts[0].content, "contentReview"), false);
  assert.deepEqual(write.sourceAttributionApplications, [{ targetKind: "microsequence_explanation", targetId: "micro-a",
    sourceLinks: [sourceLink("micro-a")] }]);
  assert.equal(receipt.context.explanationCorrectionCount, 1);
});

test("Explicação nova sem título usa o título da microssequência sem alterar o pedido", async () => {
  const adapter = adapterFixture();
  const { content } = correctedContent("Outro título");
  const explanation = { microssequencia: "Microssequência A", conteudo: { content } };
  const input = { adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes", explanations: [explanation] };
  const before = structuredClone(input.explanations);
  const receipt = await applyHumanCourseCorrections(input);
  assert.deepEqual(input.explanations, before, "a leitura não completa o pedido recebido");
  assert.deepEqual(adapter.commits[0].upserts[0].content.explanation,
    { title: "Microssequência A", content });
  assert.equal(receipt.context.explicacoes[0].titulo, "Microssequência A");
  assert.equal(receipt.context.explicacoes[0].deepLink,
    `https://app.example/#/estudo/${COURSE_ID}?alvo=microsequence_explanation&id=micro-a`);
});

test("regravação e renomeação preservam título salvo; alteração explícita continua válida", async () => {
  const adapter = adapterFixture();
  const existing = { title: "Título anterior da autoria",
    content: correctedContent("Base anterior").content };
  const readPlan = adapter.getCourseInstructionalPlan.bind(adapter);
  adapter.getCourseInstructionalPlan = async (...args) => {
    const plan = await readPlan(...args);
    plan.plan.parts[0].microsequences[0].title = "Microssequência renomeada";
    return plan;
  };
  const readEntities = adapter.listCourseEntities.bind(adapter);
  adapter.listCourseEntities = async (...args) => {
    const page = await readEntities(...args);
    page.items[0].content.title = "Microssequência renomeada";
    page.items[0].content.explanation = structuredClone(existing);
    return page;
  };
  const principal = { actorId: COURSE_ID, authenticationKind: "oauth" };
  const revised = correctedContent("Base revista").content;
  const omitted = await applyHumanCourseCorrections({ adapter, principal, course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência renomeada", conteudo: { content: revised } }] });
  assert.equal(adapter.commits[0].upserts[0].content.explanation.title, existing.title);
  assert.deepEqual(adapter.commits[0].upserts[0].content.explanation.content, revised);
  assert.equal(omitted.context.explicacoes[0].titulo, existing.title);

  const explicit = await applyHumanCourseCorrections({ adapter, principal, course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência renomeada",
      conteudo: { title: "Título alterado expressamente", content: revised } }] });
  assert.equal(adapter.commits[1].upserts[0].content.explanation.title, "Título alterado expressamente");
  assert.equal(explicit.context.explicacoes[0].titulo, "Título alterado expressamente");

  const fresh = adapterFixture();
  const readFreshPlan = fresh.getCourseInstructionalPlan.bind(fresh);
  fresh.getCourseInstructionalPlan = async (...args) => {
    const plan = await readFreshPlan(...args);
    plan.plan.parts[0].microsequences[0].title = "Microssequência renomeada";
    return plan;
  };
  const readFreshEntities = fresh.listCourseEntities.bind(fresh);
  fresh.listCourseEntities = async (...args) => {
    const page = await readFreshEntities(...args);
    page.items[0].content.title = "Microssequência renomeada";
    return page;
  };
  await applyHumanCourseCorrections({ adapter: fresh, principal, course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência renomeada", conteudo: { content: revised } }] });
  assert.equal(fresh.commits[0].upserts[0].content.explanation.title, "Microssequência renomeada");
});

test("correção estrutural expõe a invalidação da aplicação e orienta a retomada sobre a base atual", async () => {
  const adapter = adapterFixture();
  const receipt = await applyHumanCourseCorrections({
    adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes",
    corrections: [{ unidade: 1, conteudo: correctedContent("Unidade estruturalmente revista") }]
  });
  assert.deepEqual(receipt.context.aplicacaoInstrucional, {
    estado: "invalidada_por_conteudo",
    recorte: "unidades com conteúdo estrutural alterado",
    retomada: "Leia o conteúdo atual, verifique e reaplique as escolhas instrucionais sobre essa base e depois registre a inspeção."
  });
  assert.match(receipt.result, /aplicação instrucional.*reaplicada.*conteúdo atual/iu);
  assert.match(receipt.nextDecision, /conteúdo atual.*reaplique.*inspeção/iu);
  assert.match(receipt.nextDecision, /outras unidades pela base compartilhada.*microssequência inteira.*sem seleção de unidades/iu);
});

test("fonte-only e mudança de título não são reportadas como invalidação estrutural", async () => {
  const adapter = adapterFixture();
  const stable = correctedContent("Título anterior");
  adapter.listCourseStudyUnits = async () => ({
    items: [{ ordinal: 1, version: 2, studyUnit: { ...stable, id: "unit-1", position: 1 },
      curriculumPath: { didacticMicrosequence: { id: "micro-a", title: "Microssequência A" } } }],
    hasMore: false, nextCursor: null
  });
  const titleOnly = await applyHumanCourseCorrections({
    adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes",
    corrections: [{ unidade: 1, conteudo: { ...structuredClone(stable), title: "Título novo" } }]
  });
  assert.equal(titleOnly.context.aplicacaoInstrucional.estado, "preservada");
  assert.equal(titleOnly.context.aplicacaoInstrucional.recorte, "conteúdo corrigido sem alteração estrutural da aplicação");
  assert.doesNotMatch(titleOnly.nextDecision, /reapliqu/iu);

  const explanationContent = correctedContent("Apoio preservado");
  const explanation = { title: explanationContent.title, content: explanationContent.content };
  const listEntities = adapter.listCourseEntities;
  adapter.listCourseEntities = async () => {
    const page = await listEntities();
    page.items[0].content.explanation = structuredClone(explanation);
    return page;
  };
  const sourceOnly = await applyHumanCourseCorrections({
    adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência A", conteudo: explanation, fontes: [] }]
  });
  assert.equal(sourceOnly.context.aplicacaoInstrucional.estado, "preservada");
  assert.equal(sourceOnly.context.aplicacaoInstrucional.recorte, "somente vínculos de fontes");
  assert.doesNotMatch(sourceOnly.nextDecision, /reapliqu/iu);
  assert.match(sourceOnly.nextDecision, /fontes alterados.*base compartilhada.*pareceres atuais completos/iu);
});

test("Explicações oauth devolvem todos os destinos de conteúdo sem herdar revisão do recibo", async () => {
    const adapter = adapterFixture();
    const originalListEntities = adapter.listCourseEntities;
    const originalCommit = adapter.commitCourseComposition;
    adapter.listCourseStudyUnits = async () => ({ items: [], hasMore: false, nextCursor: null });
    adapter.getCourseInstructionalPlan = async () => ({ courseRevision: 7, plan: {
      title: "Curso de Redes", parts: [{ id: "part-a", position: 0, title: "Parte A",
        microsequences: ["A", "B"].map((suffix, position) => ({
          id: `micro-${suffix.toLowerCase()}`, title: `Microssequência ${suffix}`, position
        })) }]
    } });
    adapter.listCourseEntities = async () => {
      const page = await originalListEntities();
      return { ...page, items: [page.items[0], { ...structuredClone(page.items[0]),
        entityId: "micro-b", position: 1,
        content: { ...structuredClone(page.items[0].content), title: "Microssequência B" } }] };
    };
    adapter.commitCourseComposition = async request => ({ ...await originalCommit(request),
      deepLink: `https://app.example/#/estudo/${COURSE_ID}?alvo=module&id=module-receipt&revisao=99` });
    const explanations = ["A", "B"].map(suffix => {
      const { title, content } = correctedContent(`Base ${suffix}`);
      return { microssequencia: `Microssequência ${suffix}`, conteudo: { title, content } };
    });
    const receipt = await applyHumanCourseCorrections({ adapter,
      principal: { actorId: COURSE_ID, authenticationKind: "oauth" }, course: "Curso de Redes", explanations });
    const expected = ["A", "B"].map(suffix => ({ titulo: `Base ${suffix}`,
      deepLink: `https://app.example/#/estudo/${COURSE_ID}` +
        `?alvo=microsequence_explanation&id=micro-${suffix.toLowerCase()}` }));
    assert.equal(receipt.deepLink, expected[0].deepLink);
    assert.deepEqual(receipt.context.explicacoes, expected);
    assert.deepEqual(receipt.links.map(link => ({ relation: link.relation, target: link.target, url: link.url })),
      expected.map((entry, index) => ({ relation: "content", target: { kind: "microsequence_explanation", id: `micro-${index ? "b" : "a"}` }, url: entry.deepLink })));
    assert.equal(adapter.commits.length, 1);
    assert.deepEqual(adapter.commits[0].upserts.map(({ entityId }) => entityId), ["micro-a", "micro-b"]);
    assert.deepEqual(adapter.commits[0].upserts.map(({ content }) => content.explanation),
      explanations.map(({ conteudo }) => conteudo));
    assert.doesNotMatch(JSON.stringify(receipt), /module-receipt|revisao=99|#\/authoring/u);
});

test("correção conjunta escreve unidade e apoio atomicamente e recusa resposta no apoio", async () => {
  const adapter = adapterFixture();
  const { title, content } = correctedContent("Apoio conjunto");
  const input = { adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" }, course: "Curso de Redes",
    corrections: [{ unidade: 1, conteudo: correctedContent("Unidade revista") }],
    explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content }, fontes: [] }] };
  const receipt = await applyHumanCourseCorrections(input);
  assert.equal(adapter.commits.length, 1);
  assert.deepEqual(adapter.commits[0].upserts.map(row => row.entityType), ["study_unit", "microsequence"]);
  assert.equal(receipt.deepLink, `https://app.example/#/estudo/${COURSE_ID}?alvo=study_unit&id=unit-1`);
  assert.deepEqual(receipt.context.explicacoes, [{ titulo: title,
    deepLink: `https://app.example/#/estudo/${COURSE_ID}?alvo=microsequence_explanation&id=micro-a` }]);
  assert.deepEqual(receipt.links.map(link => link.target), [
    { kind: "study_unit", id: "unit-1" }, { kind: "microsequence_explanation", id: "micro-a" }
  ]);
  input.explanations[0].conteudo.response = {};
  await assert.rejects(() => applyHumanCourseCorrections(input), { code: "invalid_human_explanation" });
  assert.equal(adapter.commits.length, 1);
});

test("#272 correções MCP multi-Unit preservam Fontes e usam composição genérica atômica", async () => {
  const adapter = adapterFixture();
  const receipt = await applyHumanCourseCorrections({
    adapter,
    principal: {
      actorId: "20000000-0000-4000-8000-000000000001",
      authenticationKind: "oauth",
      scopes: ["authoring:read", "authoring:write"]
    },
    course: "Curso de Redes",
    corrections: [{
      unidade: 1,
      conteudo: correctedContent("Unidade 1 corrigida")
    }, {
      unidade: "Unidade 2",
      conteudo: correctedContent("Unidade 2 corrigida")
    }]
  });

  assert.equal(adapter.commits.length, 1);
  const commit = adapter.commits[0];
  assert.equal(commit.expectedRevision, 7);
  assert.equal(Object.hasOwn(commit, "expectedStudyUnitVersion"), false);
  assert.equal(Object.hasOwn(commit, "applicationOrigin"), false);
  assert.deepEqual(commit.upserts.map(({ entityId, parentId, position }) => ({
    entityId, parentId, position
  })), [{ entityId: "unit-1", parentId: "micro-a", position: 1 }, {
    entityId: "unit-2", parentId: "micro-a", position: 2
  }]);
  assert.deepEqual(commit.sourceAttributionApplications, [{
    studyUnitId: "unit-1",
    sourceLinks: [sourceLink("unit-1")]
  }, {
    studyUnitId: "unit-2",
    sourceLinks: [sourceLink("unit-2")]
  }]);
  assert.match(commit.requestId, /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u);
  assert.equal(receipt.context.correctionCount, 2);
  assert.equal(receipt.context.sourceMode, "preserved");
  assert.match(receipt.nextDecision, /conteúdo atual.*reaplique.*observações/iu);
  assert.equal(
    receipt.deepLink,
    `https://app.example/#/estudo/${COURSE_ID}` +
      "?alvo=study_unit&id=unit-1"
  );
  assert.deepEqual(receipt.links.map(link => link.target), [
    { kind: "study_unit", id: "unit-1" }, { kind: "study_unit", id: "unit-2" }
  ]);
  assert.equal(JSON.stringify({ ...receipt, deepLink: null, links: [] }).includes("unit-"), false);
});

test("correção da explicação persiste reconciliação humana ligada à base exata", async () => {
  const adapter = adapterFixture();
  const readPlan = adapter.getCourseInstructionalPlan;
  adapter.getCourseInstructionalPlan = async () => {
    const result = await readPlan();
    result.plan.instructionalAnalysisUnits = [{ id: "idea-dns", statement: "DNS resolve nomes" }];
    result.plan.evidenceRequirements = [{ id: "evidence-dns", statement: "Distinguir nome de endereço" }];
    return result;
  };
  const { title, content } = correctedContent("Explicação reconciliada");
  await applyHumanCourseCorrections({ adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes", explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content },
      reconciliacao: [{ recurso: 1, trecho: content[0].data.text, papel: "introduced",
        ideias: ["DNS resolve nomes"], requisitos: ["Distinguir nome de endereço"], motivo: "Este trecho ensina a relação central." }] }] });
  const saved = adapter.commits[0].upserts[0].content.explanation;
  assert.deepEqual(saved.reconciliation, { contract: "aralearn.explanation-reconciliation.v1",
    contentBasis: createHash("sha256").update(canonicalAuthoringValue({ title, content })).digest("hex"), entries: [{
      resourceId: content[0].id, path: "text", quote: content[0].data.text, prefix: null, suffix: null,
      role: "introduced", analysisUnitIds: ["idea-dns"], evidenceRequirementIds: ["evidence-dns"],
      destinationMicrosequenceId: null, reason: "Este trecho ensina a relação central." }] });
});

test("nova reconciliação incompleta é recusada antes de qualquer escrita", async () => {
  const adapter = adapterFixture();
  const readPlan = adapter.getCourseInstructionalPlan;
  adapter.getCourseInstructionalPlan = async () => {
    const result = await readPlan();
    result.plan.instructionalAnalysisUnits = [{ id: "idea-dns", statement: "DNS resolve nomes" }];
    result.plan.evidenceRequirements = [];
    return result;
  };
  const { title, content } = correctedContent("Explicação incompleta");
  await assert.rejects(() => applyHumanCourseCorrections({
    adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes",
    explanations: [{
      microssequencia: "Microssequência A",
      conteudo: { title, content },
      reconciliacao: [{
        recurso: 1,
        trecho: "Conteúdo corrigido",
        papel: "introduced",
        ideias: ["DNS resolve nomes"],
        requisitos: [],
        motivo: "Classificação parcial que não cobre a base."
      }]
    }]
  }), { code: "invalid_explanation_reconciliation" });
  assert.deepEqual(adapter.commits, []);
});

test("alteração apenas de fontes preserva literalmente a reconciliação da mesma base", async () => {
  const adapter = adapterFixture();
  const { title, content } = correctedContent("Base já reconciliada");
  const reconciliation = {
    contract: "aralearn.explanation-reconciliation.v1",
    contentBasis: createHash("sha256").update(canonicalAuthoringValue({ title, content })).digest("hex"),
    entries: [{
      resourceId: content[0].id,
      path: "text",
      quote: content[0].data.text,
      prefix: null,
      suffix: null,
      role: "support",
      analysisUnitIds: [],
      evidenceRequirementIds: [],
      destinationMicrosequenceId: null,
      reason: "Contexto já classificado."
    }]
  };
  const original = adapter.listCourseEntities;
  adapter.listCourseEntities = async () => {
    const page = await original();
    page.items[0].content.explanation = { title, content, reconciliation };
    return page;
  };
  await applyHumanCourseCorrections({
    adapter,
    principal: { actorId: COURSE_ID, authenticationKind: "oauth" },
    course: "Curso de Redes",
    explanations: [{ microssequencia: "Microssequência A", conteudo: { title, content }, fontes: [] }]
  });
  assert.deepEqual(adapter.commits[0].upserts[0].content.explanation.reconciliation, reconciliation);
});

test("correção rejeita componente removido e exige feedback ao substituir a prática", async () => {
  const adapter = adapterFixture();
  const legacy = { ...correctedContent("Prática anterior"), role: "practice", response: {
    id: "legacy-response", package: "aralearn.response.open", version: "1.0.0", data: { prompt: "Explique o DNS." }
  } };
  adapter.listCourseStudyUnits = async () => ({ items: [{ ordinal: 1, version: 2,
    studyUnit: { ...legacy, id: "unit-1", position: 1 }, curriculumPath: { didacticMicrosequence: { id: "micro-a" } }
  }], hasMore: false });
  const input = { adapter, principal: { actorId: COURSE_ID, authenticationKind: "oauth" }, course: "Curso de Redes",
    corrections: [{ unidade: 1, conteudo: { ...legacy, title: "Prática anterior com título corrigido" } }] };
  await assert.rejects(applyHumanCourseCorrections(input), { code: "human_component_not_found" });
  assert.equal(adapter.commits.length, 0);
  input.corrections[0].conteudo.response = { id: "response", package: "aralearn.response.choice", version: "1.0.0",
    data: { question: "Qual elemento é um nome?", selectionMode: "single", selectionCriterion: "correct",
      options: [{ id: "name", text: "example.org" }, { id: "address", text: "192.0.2.1" }], answerIds: ["name"] } };
  await assert.rejects(applyHumanCourseCorrections(input), { code: "practice_offline_feedback_required" });
  input.corrections[0].conteudo.feedback = [{ id: "feedback", package: "aralearn.resource.paragraph", version: "1.0.0",
    data: { text: "example.org é o nome; 192.0.2.1 é o endereço IP." } }];
  await applyHumanCourseCorrections(input);
  assert.equal(adapter.commits.length, 1);
  assert.equal(adapter.commits[0].upserts[0].content.response.package, "aralearn.response.choice");
});

test("#272 correção application focal resolve Fonte/Âncora e marca provider_assistance", async () => {
  const adapter = adapterFixture();
  const receipt = await applyHumanCourseCorrections({
    adapter,
    principal: {
      actorId: "20000000-0000-4000-8000-000000000001",
      authenticationKind: "application",
      scopes: ["authoring:read", "authoring:write"]
    },
    course: "Curso de Redes",
    corrections: [{
      unidade: "Unidade 1",
      conteudo: correctedContent("Unidade 1 com Fonte revista"),
      fontes: [{
        fonte: "RFC 1035",
        relacao: "supported_by",
        papeis: ["tecnica_conceitual"],
        ancoras: ["Seção 2"],
        ocorrencias: [{ lugar: "conteudo", recurso: 1, trecho: "Conteúdo corrigido" }]
      }]
    }]
  });

  const commit = adapter.commits[0];
  assert.equal(commit.expectedStudyUnitVersion, 2);
  assert.equal(commit.applicationOrigin, "provider_assistance");
  const [link] = commit.sourceAttributionApplications[0].sourceLinks;
  assert.equal(typeof link.linkId, "string");
  assert.deepEqual(commit.sourceAttributionApplications[0].sourceLinks, [{
    linkId: link.linkId,
    sourceId: "source-rfc",
    relation: "supported_by",
    roles: ["technical_conceptual"],
    occurrences: [{ occurrenceId: link.occurrences[0].occurrenceId, slot: "content",
      resourceId: correctedContent("Unidade 1 com Fonte revista").content[0].id, path: "text",
      quote: "Conteúdo corrigido", prefix: null, suffix: null }],
    anchors: [{ anchorId: "anchor-rfc-section-2" }]
  }]);
  assert.equal(receipt.context.sourceMode, "explicit");
});

test("#274 correção preserva a atribuição corrente quando Fontes não foram alteradas", async () => {
  const adapter = adapterFixture();
  adapter.getCourseSources = async ({ mode }) => {
    assert.equal(mode, "target");
    return {
      items: [{
        sourceLinks: [sourceLink("retired")]
      }]
    };
  };
  await applyHumanCourseCorrections({
    adapter,
    principal: {
      actorId: "20000000-0000-4000-8000-000000000001",
      authenticationKind: "oauth",
      scopes: ["authoring:read", "authoring:write"]
    },
    course: "Curso de Redes",
    corrections: [{
      unidade: 1,
      conteudo: correctedContent("Unidade sem vínculo aposentado")
    }]
  });
  assert.deepEqual(adapter.commits[0].sourceAttributionApplications, [{
    studyUnitId: "unit-1",
    sourceLinks: [sourceLink("retired")]
  }]);
});

test("#275 correção focal exige rematerialização para mudar teoria em prática", async () => {
  const adapter = adapterFixture();
  await assert.rejects(() => applyHumanCourseCorrections({
    adapter,
    principal: {
      actorId: "20000000-0000-4000-8000-000000000001",
      authenticationKind: "oauth",
      scopes: ["authoring:read", "authoring:write"]
    },
    course: "Curso de Redes",
    corrections: [{
      unidade: 1,
      conteudo: {
        ...correctedContent("Unidade transformada em prática"),
        role: "practice",
        response: {
          id: "choice-a",
          package: "aralearn.response.choice",
          version: "1.0.0",
          data: {
            question: "Qual alternativa aplica o conceito?",
            selectionMode: "single",
            selectionCriterion: "correct",
            options: [
              { id: "a", text: "Alternativa adequada", feedback: "Aplica o conceito." },
              { id: "b", text: "Alternativa inadequada", feedback: "Não aplica o conceito." }
            ],
            answerIds: ["a"]
          }
        },
        feedback: [{
          id: "feedback-a",
          package: "aralearn.resource.paragraph",
          version: "1.0.0",
          data: { text: "Compare a alternativa com o conceito explicado." }
        }]
      }
    }]
  }), (error) => error.code === "invalid_human_study_unit" &&
    /rematerialize a Parte/iu.test(error.message));
  assert.equal(adapter.commits.length, 0);
});

test("apenas um vínculo explicitamente selecionado e cheio aceita desdobramento sem trocar a identidade", async () => {
  const { preserveMatchingSourceIdentities } = await import("../../supabase/functions/_shared/aralearn-authoring/courseHumanMaterialization.js");
  const prior = existingSourceLink("anterior", "source-1", "anchor-1", "occ-1", "r1", "A");
  const full = { ...prior, linkId: "slot-1", occurrences: Array.from({ length: 16 }, (_, i) =>
    ({ ...prior.occurrences[0], occurrenceId: "p" + i, quote: i === 0 ? "A" : "Texto " + i })) };
  const extra = { ...prior, linkId: "slot-2", occurrences: [{ ...prior.occurrences[0], occurrenceId: "extra", quote: "B" }] };
  const run = (first, second, selected = 1) => preserveMatchingSourceIdentities([first, second], [prior],
    [{ vinculo: selected, ocorrencias: first.occurrences }, { ocorrencias: second.occurrences }]);
  const saved = run(full, extra);
  assert.deepEqual(saved.map(item => item.linkId), ["anterior", "slot-2"]);
  assert.equal(saved[0].occurrences[0].occurrenceId, "occ-1");
  assert.equal(saved[1].occurrences[0].quote, "B");
  for (const fn of [() => run(prior, extra), () => run(full, prior), () => run(full, extra, 2),
    () => run(full, { ...extra, roles: ["assessment_evidence"] }),
    () => run(full, extra, null), () => preserveMatchingSourceIdentities([full, extra], [prior], [{}, {}])]) {
    assert.throws(fn, { code: "ambiguous_human_source_link" });
  }
});
