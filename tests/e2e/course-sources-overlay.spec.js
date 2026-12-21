import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";

test("Fontes e arquivos mantém a moldura desde a abertura até a expansão do catálogo", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 440 });
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async () => {
    const { createCourseFilesDialog } = await import("/src/ui/CourseFilesDialog.js");
    const courseId = "e3060000-0000-4000-8000-000000000021";
    const unused = () => { throw new Error("Operação fora da consulta ao catálogo."); };
    const controller = {
      getCourse: () => new Promise(resolve => {
        window.finishFiles = () => resolve({ courseId, revision: 1, ownership: "owned", canEdit: true });
      }),
      loadCourseSources: async () => ({
        contract: "aralearn.course-sources.v3", bibliographyStyle: "abnt-2025", courseId,
        courseRevision: 1, mode: "catalog", query: { sourceId: null, targetKind: null, targetId: null },
        pdfStorage: { uniqueBytes: 0, maxUniqueBytes: 64 * 1024 * 1024 }, items: [], nextCursor: null
      }),
      mutateCourseSources: unused, loadCourseAnchoredAnnotations: unused, mutateCourseAnchoredAnnotations: unused
    };
    void createCourseFilesDialog({ root: document.querySelector("#app-root"), controller }).open(courseId, "sources");
  });
  const dialog = page.getByRole("dialog", { name: "Fontes e arquivos" });
  const close = dialog.getByRole("button", { name: "Fechar", exact: true });
  const bounds = () => Promise.all([dialog.boundingBox(), close.boundingBox()]);
  await expect(dialog).toContainText("Abrindo");
  const loading = await bounds();
  expect(loading[0].width).toBe(344);
  await page.evaluate(() => window.finishFiles());
  const summary = dialog.getByText("Estilo das referências", { exact: true });
  await expect(summary).toBeVisible();
  expect(await bounds()).toEqual(loading);
  const position = await summary.boundingBox();
  await summary.click();
  expect(await bounds()).toEqual(loading);
  expect(await summary.boundingBox()).toEqual(position);
  await close.click();
  await expect(dialog).toBeHidden();
});

async function mountSources(page, { theme = "light", mode = "catalog", initialAnchorId = null, fileAccess = false, retired = false,
  deferredTarget = false, deferredUpload = false } = {}) {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async ({ theme, mode, initialAnchorId, fileAccess, retired, deferredTarget, deferredUpload }) => {
    document.documentElement.dataset.colorMode = theme;
    document.body.innerHTML = '<div id="app-root"><dialog open class="study-course-files"><div data-sources-host></div></dialog></div>';
    const { createCourseSourcesPanel } = await import("/src/ui/CourseSourcesPanel.js");
    const { createEmptyCourseSourceBibliographicMetadata } = await import("/src/domain/courseSources.js");
    const courseId = "e3060000-0000-4000-8000-000000000021";
    const targetId = "e3060000-0000-4000-8000-000000000022";
    let revision = 5;
    const source = { sourceId: "source-overlay", revision: 1, status: retired ? "retired" : "active", kind: "book",
      defaultRoles: ["technical_conceptual"], bibliographic: createEmptyCourseSourceBibliographicMetadata(),
      citationMode: "manual", title: "Fonte sintética: " + "título completo e legível ".repeat(10) + "FIM DO TÍTULO",
      authors: [{ literal: "Autoria sintética" }], publicationDate: "2026", identifier: null,
      language: "pt-BR", citationText: "Referência literal preservada. ".repeat(35) + "FIM DA REFERÊNCIA",
      url: "https://example.test/reference", editionOrVersion: null, origin: "external",
      availability: "open_access", verificationStatus: "author_verified", studyVisibility: "citation_and_link",
      publicFileAccess: "inherit", anchorCount: 1, createdAt: "2026-09-05T10:00:00.000Z" };
    const anchor = { anchorId: "anchor-overlay", revision: 1, sourceRevision: 1, status: "active",
      selector: { kind: "page_range", startPage: 10, endPage: 12 }, humanLocator: "Localização sintética",
      verificationExcerpt: null, contentHash: null, needsReverification: false, createdAt: source.createdAt };
    if (deferredUpload) {
      source.title = "Protocolos — fonte sintética";
      source.citationText = "Autoria sintética. Protocolos. 2026.";
    }
    const attachments = [];
    const pendingReads = new Map();
    let uploadConfirmed = false;
    let releaseUpload = null;
    window.sourceRequests = [];
    window.sourceReadRequests = [];
    window.sourceUploadRequests = [];
    window.failNextSourceWrite = false;
    let appliedReceipt = null;
    window.sourceAsyncControls = {
      pendingReads: () => [...pendingReads.keys()],
      releaseRead(readMode) {
        const release = pendingReads.get(readMode);
        if (!release) throw new Error("A leitura solicitada não está pendente.");
        pendingReads.delete(readMode);
        release();
      },
      async releaseUpload() {
        if (!releaseUpload) throw new Error("Nenhum upload pendente.");
        const release = releaseUpload;
        releaseUpload = null;
        await release();
      },
      snapshot: () => structuredClone({ revision, source, anchor, attachments, appliedReceipt })
    };
    const controller = {
      ...(fileAccess ? { async setCourseSourceFileAccess() { throw new Error("Esta prova visual não escreve permissões."); } } : {}),
      async mutateCourseAnchoredAnnotations() { throw new Error("Escritor fora do recorte sintético."); },
      async loadCourseSources(_courseId, options) {
        window.sourceReadRequests.push(structuredClone(options));
        const result = structuredClone({ contract: "aralearn.course-sources.v3", bibliographyStyle: "abnt-2025", courseId,
          courseRevision: revision, mode: options.mode,
          query: { sourceId: options.sourceId ?? null, targetKind: options.targetKind ?? null, targetId: options.targetId ?? null },
          pdfStorage: { uniqueBytes: attachments.reduce((sum, item) => sum + item.byteSize, 0), maxUniqueBytes: 64 * 1024 * 1024 },
          items: options.mode === "target" ? [{ targetKind: "plan_item", targetId, targetVersion: 3,
            sourceLinks: [], createdAt: source.createdAt }] : options.mode === "source"
            ? [{ ...source, anchors: [anchor], attachments }] : [source], nextCursor: null });
        if (deferredTarget && options.mode === "target" || uploadConfirmed && ["catalog", "source"].includes(options.mode)) {
          return new Promise(resolve => pendingReads.set(options.mode, () => resolve(result)));
        }
        return result;
      },
      ...(deferredUpload ? { async uploadCourseSourcePdf(request) {
        if (releaseUpload || uploadConfirmed || request.courseId !== courseId || request.sourceId !== source.sourceId ||
            request.expectedCourseRevision !== revision || request.sourceRevision !== source.revision || !(request.file instanceof File)) {
          throw new Error("Upload fora da tentativa sintética esperada.");
        }
        const { file, ...identity } = request;
        window.sourceUploadRequests.push({ ...structuredClone(identity), file: { name: file.name, size: file.size, type: file.type } });
        return new Promise(resolve => {
          releaseUpload = async () => {
            const bytes = await file.arrayBuffer();
            const contentHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
              .map(value => value.toString(16).padStart(2, "0")).join("");
            revision += 1;
            source.revision += 1;
            anchor.sourceRevision = source.revision;
            attachments.push({ contentHash, byteSize: bytes.byteLength, mediaType: "application/pdf",
              storagePath: `${courseId}/${contentHash}.pdf`, createdAt: source.createdAt, publicFileAccess: "inherit" });
            appliedReceipt = { contract: "aralearn.course-source-change.v1", courseId, courseRevision: revision,
              requestId: request.requestId, changed: true, idempotent: false,
              change: { type: "ingest_pdf", subjectId: source.sourceId, revision: source.revision } };
            uploadConfirmed = true;
            resolve(structuredClone(appliedReceipt));
          };
        });
      } } : {}),
      async loadCourseAnchoredAnnotations(_courseId, options) {
        return { contract: "aralearn.course-anchored-annotation-page.v1", courseId, courseRevision: revision,
          annotationSetVersion: 0, query: structuredClone(options.query), items: [], hasMore: false, nextCursor: null,
          summary: { matchingTotal: 0, byOrigin: {}, byChannel: {}, byState: {}, unclassifiedTotal: 0 } };
      },
      async mutateCourseSources(request) {
        window.sourceRequests.push(structuredClone(request));
        if (appliedReceipt?.requestId === request.requestId) return { ...appliedReceipt, idempotent: true };
        if (request.command.type !== "save_source") throw new Error("Escritor fora do recorte sintético.");
        if (request.expectedCourseRevision !== revision || request.command.expectedSourceRevision !== source.revision) throw new Error("CAS inválido.");
        Object.assign(source, request.command.source, { revision: source.revision + 1 });
        anchor.sourceRevision = source.revision;
        revision += 1;
        appliedReceipt = { contract: "aralearn.course-source-change.v1", courseId, courseRevision: revision,
          requestId: request.requestId, changed: true, idempotent: false,
          change: { type: "save_source", subjectId: source.sourceId, revision: source.revision } };
        if (window.failNextSourceWrite) {
          window.failNextSourceWrite = false;
          throw Object.assign(new Error("Resposta sintética perdida."), { code: "network_error", ambiguous: true });
        }
        return appliedReceipt;
      }
    };
    window.sourcesPanel = createCourseSourcesPanel({ root: document.querySelector("[data-sources-host]"), controller,
      courseId, courseRevision: revision, mode, ...(mode === "target" ? {
        targetKind: "plan_item", targetId, targetVersion: 3, targetLabel: "Item sintético" } : {}),
      ...(initialAnchorId ? { initialSourceId: source.sourceId, initialAnchorId } : {}) });
    window.sourcePanelOpening = window.sourcesPanel.open();
    if (!deferredTarget) await window.sourcePanelOpening;
  }, { theme, mode, initialAnchorId, fileAccess, retired, deferredTarget, deferredUpload });
}

async function mountCitationEditor(page, { theme, targetKind, bibliographyStyle }) {
  await page.route("**/main.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async ({ theme, targetKind, bibliographyStyle }) => {
    document.documentElement.dataset.colorMode = theme;
    document.body.innerHTML = '<div class="course-source-target-overlay"><div data-sources-host></div></div>';
    const { createCourseSourcesPanel } = await import("/src/ui/CourseSourcesPanel.js");
    const { createEmptyCourseSourceBibliographicMetadata, normalizeCourseSourceCommand } = await import("/src/domain/courseSources.js");
    const { resolveCourseSourceOccurrence } = await import("/src/domain/courseSourceOccurrences.js");
    const courseId = "e3060000-0000-4000-8000-000000000031";
    const targetId = "e3060000-0000-4000-8000-000000000032";
    const createdAt = "2026-09-11T10:00:00.000Z";
    const content = { title: "As camadas e suas relações", content: [{ id: "text-a", package: "aralearn.resource.paragraph",
      version: "1.0.0", data: { text: "No primeiro caso, regras compartilhadas permitem a comunicação. No segundo caso, regras compartilhadas exigem uma interpretação comum." } }],
      response: null, feedback: [] };
    const source = { sourceId: "source-existing", revision: 1, status: "active", kind: "book", defaultRoles: ["technical_conceptual"],
      bibliographic: { ...createEmptyCourseSourceBibliographicMetadata(), publisher: "Editora Sintética", publisherPlace: "São Paulo" },
      citationMode: "generated", title: "Redes e comunicação", authors: [{ family: "Silva", given: "Ana" }], publicationDate: "2026",
      identifier: null, language: "pt-BR", citationText: null, url: "https://example.test/redes.pdf", editionOrVersion: null,
      origin: "external", availability: "restricted", verificationStatus: "author_verified", studyVisibility: "citation_and_link",
      publicFileAccess: "inherit", anchorCount: 0, createdAt, anchors: [], attachments: [] };
    const sources = new Map([[source.sourceId, source]]);
    const original = { linkId: "existing-general", sourceId: source.sourceId, relation: "supported_by", roles: ["technical_conceptual"], anchors: [], occurrences: [] };
    let links = [original];
    let revision = 5;
    window.sourceEditorProof = { writes: [], uploads: [], reads: [], documents: [], saved: null, original: structuredClone(original) };
    const receipt = (requestId, type, subjectId, subjectRevision) => ({ contract: "aralearn.course-source-change.v1", courseId,
      courseRevision: revision, requestId, changed: true, idempotent: false,
      change: { type, subjectId, ...(type === "set_target_sources" ? { targetVersion: subjectRevision } : { revision: subjectRevision }) } });
    const controller = {
      async loadCourseSources(_courseId, options) {
        const items = options.mode === "target" ? [{ targetKind, targetId, targetVersion: 3, sourceLinks: links, createdAt }]
          : options.mode === "source" ? [sources.get(options.sourceId)]
          : [...sources.values()].map(value => Object.fromEntries(Object.entries(value).filter(([key]) => !["anchors", "attachments"].includes(key))));
        return structuredClone({ contract: "aralearn.course-sources.v3", bibliographyStyle, courseId, courseRevision: revision,
          mode: options.mode, query: { sourceId: options.sourceId ?? null, targetKind: options.targetKind ?? null, targetId: options.targetId ?? null },
          pdfStorage: { uniqueBytes: 0, maxUniqueBytes: 64 * 1024 * 1024 }, items, nextCursor: null });
      },
      async loadCourseAnchoredAnnotations(_courseId, options) {
        return { contract: "aralearn.course-anchored-annotation-page.v1", courseId, courseRevision: revision,
          annotationSetVersion: 0, query: structuredClone(options.query), items: [], hasMore: false, nextCursor: null,
          summary: { matchingTotal: 0, byOrigin: {}, byChannel: {}, byState: {}, unclassifiedTotal: 0 } };
      },
      async mutateCourseSources(request) {
        if (request.expectedCourseRevision !== revision) throw new Error("CAS de curso inválido.");
        const command = normalizeCourseSourceCommand(request.command);
        window.sourceEditorProof.writes.push(structuredClone(request));
        if (command.type === "save_source") {
          if (command.expectedSourceRevision !== 0 || sources.has(command.sourceId)) throw new Error("Fonte já existe.");
          sources.set(command.sourceId, { ...source, ...command.source, sourceId: command.sourceId, anchors: [], attachments: [] });
          revision++;
          return receipt(request.requestId, command.type, command.sourceId, 1);
        }
        if (command.type === 'save_anchor') {
          const item = sources.get(command.sourceId);
          if (command.sourceRevision !== item.revision || command.expectedAnchorRevision !== 0) throw new Error('CAS da passagem inválido.');
          item.anchors.push({anchorId: command.anchorId, revision: 1, sourceRevision: item.revision,
            status: 'active', selector: command.selector, contentHash: command.contentHash, humanLocator: command.humanLocator,
            verificationExcerpt: command.verificationExcerpt, needsReverification: false, createdAt});
          item.anchorCount = item.anchors.length; revision++;
          return receipt(request.requestId, command.type, command.anchorId, 1);
        }
        if (command.type === "set_target_sources") {
          if (command.targetKind !== targetKind || command.targetId !== targetId || command.expectedTargetVersion !== 3) throw new Error("Alvo incorreto.");
          for (const link of command.sourceLinks) for (const occurrence of link.occurrences) {
            if (resolveCourseSourceOccurrence(content, occurrence, { targetKind }).status !== "resolved") throw new Error("Trecho não localizado.");
          }
          links = structuredClone(command.sourceLinks);
          window.sourceEditorProof.saved = structuredClone(links);
          revision++;
          return receipt(request.requestId, command.type, targetId, 3);
        }
        throw new Error("Comando fora desta prova.");
      },
      async uploadCourseSourcePdf(request) {
        const item = sources.get(request.sourceId);
        if (request.expectedCourseRevision !== revision || request.sourceRevision !== item.revision) throw new Error("CAS de PDF inválido.");
        const bytes = await request.file.arrayBuffer();
        const contentHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(value => value.toString(16).padStart(2, "0")).join("");
        window.sourceEditorProof.uploads.push({ sourceId: item.sourceId, filename: request.file.name, bytes: [...new Uint8Array(bytes)], contentHash });
        item.attachments.push({ contentHash, byteSize: bytes.byteLength, mediaType: "application/pdf", storagePath: `${courseId}/${contentHash}.pdf`, createdAt, publicFileAccess: "inherit" });
        item.revision++; revision++;
        return receipt(request.requestId, "ingest_pdf", item.sourceId, item.revision);
      },
      async getCourseSourceAttachmentDownload(request) {
        window.sourceEditorProof.reads.push(structuredClone(request));
        return { signedUrl: "https://example.test/authorized.pdf?token=synthetic&download=" };
      }
    };
    window.sourcesPanel = createCourseSourcesPanel({ root: document.querySelector("[data-sources-host]"), controller,
      courseId, courseRevision: revision, mode: "target", targetKind, targetId, targetVersion: 3,
      targetLabel: `${targetKind === "microsequence_explanation" ? "Explicação" : "Unidade"} · As camadas e suas relações`,
      targetExplanation: content, targetStudyUnit: content,
      downloadUrl: (url, attachment) => window.sourceEditorProof.documents.push({ url, contentHash: attachment.contentHash }) });
    await window.sourcesPanel.open();
  }, { theme, targetKind, bibliographyStyle });
}

for (const width of [390, 430, 1280]) for (const [theme, targetKind, bibliographyStyle] of [["light", "microsequence_explanation", "abnt-2025"], ["dark", "study_unit", "apa7"]]) {
  test(`Fonte nova recebe documento e link e exige trecho exato em ${targetKind} ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await mountCitationEditor(page, { theme, targetKind, bibliographyStyle });
    await expect(page.getByRole("heading", { name: "Fontes", exact: true })).toBeVisible();
    const addSource = page.getByRole("button", { name: "Adicionar fonte", exact: true });
    const addSourceBox = await addSource.boundingBox();
    expect(addSourceBox.width).toBeGreaterThanOrEqual(44);
    expect(addSourceBox.height).toBeGreaterThanOrEqual(44);
    await addSource.click();
    const catalogReference = page.locator('.course-source-card [data-source-action="open-source"]');
    await expect(catalogReference).toContainText(bibliographyStyle === "abnt-2025" ? "SILVA, A." : "Silva, A. (2026)");
    await expect(catalogReference).toContainText("Redes e comunicação");
    await page.screenshot({ path: testInfo.outputPath(`citation-catalog-${width}-${theme}.png`) });
    await page.getByRole("button", { name: "Nova fonte: documento ou link", exact: true }).click();
    const form = page.locator('[data-source-form="source"]');
    await expect(form.getByRole("heading", { name: "Documento ou link", exact: true })).toBeVisible();
    await form.getByLabel("Título, quando conhecido", { exact: true }).fill("Leitura complementar sintética");
    await form.getByLabel("Link", { exact: true }).fill("https://example.test/leitura.pdf");
    const pdf = Buffer.from("%PDF-1.4\n% Arquivo sintético da prova de envio\n%%EOF\n");
    await form.locator("[data-source-new-pdf-input]").setInputFiles({ name: "leitura.pdf", mimeType: "application/pdf", buffer: pdf });
    await expect(form).toContainText("leitura.pdf");
    await expect(form.locator("input[name=title]")).toHaveCSS("font-weight", "400");
    await expect(form.locator("select[name=citationMode]")).toHaveCSS("font-weight", "400");
    await page.screenshot({ path: testInfo.outputPath(`citation-intake-${width}-${theme}.png`) });
    await form.getByRole("button", { name: "Salvar fonte", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.sourceEditorProof.uploads.length)).toBe(1);
    const document = page.getByRole("link", { name: /^Documento/ });
    await expect(document).toBeVisible();
    await document.click();
    await expect.poll(() => page.evaluate(() => window.sourceEditorProof.documents.length)).toBe(1);
    await page.getByText('Âncoras na fonte', {exact: true}).click();
    await page.getByRole('button', {name: 'Adicionar âncora', exact: true}).click();
    const anchorForm = page.locator('[data-source-form="anchor"]');
    await anchorForm.locator('[name="startPage"]').fill('1');
    await anchorForm.locator('[name="endPage"]').fill('1');
    await anchorForm.getByLabel('Arquivo a que este trecho se refere').selectOption({index: 1});
    await anchorForm.getByLabel('Localizador para pessoas').fill('Página 1, segundo parágrafo');
    await anchorForm.getByLabel('Trecho para conferência').fill('Regras compartilhadas exigem uma interpretação comum.');
    await anchorForm.getByRole('button', {name: 'Salvar âncora', exact: true}).click();
    await expect(anchorForm).toHaveCount(0);
    await page.getByRole("button", { name: "Citar esta fonte no texto", exact: true }).click();
    const selectedText = page.locator("[data-source-occurrence-selection]");
    await expect(selectedText).toBeFocused();
    await expect(selectedText).toBeInViewport({ ratio: 0.5 });
    await expect(page.getByRole("button", { name: "Salvar fontes", exact: true })).toBeDisabled();
    const quote = "regras compartilhadas";
    await selectedText.evaluate((node, quote) => {
      const start = node.value.lastIndexOf(quote);
      node.setSelectionRange(start, start + quote.length);
    }, quote);
    await expect(page.getByText("O número 2 aparecerá automaticamente após o trecho.", { exact: true })).toHaveCount(0);
    const geometry = await selectedText.evaluate(node => { const box = node.getBoundingClientRect(); const parent = node.closest(".course-source-target-body").getBoundingClientRect(); return { left: box.left - parent.left, right: parent.right - box.right, weight: getComputedStyle(node).fontWeight }; });
    expect(geometry.left).toBeGreaterThanOrEqual(6);
    expect(geometry.right).toBeGreaterThanOrEqual(6);
    expect(geometry.weight).toBe("400");
    await page.screenshot({ path: testInfo.outputPath(`citation-selection-${width}-${theme}.png`) });
    await page.getByRole("button", { name: "Vincular trecho selecionado", exact: true }).click();
    await expect(page.getByText(quote, { exact: true })).toBeVisible();
    await page.locator('[data-source-target-anchor]').check();
    await page.getByRole("button", { name: "Salvar fontes", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.sourceEditorProof.saved?.length)).toBe(2);
    const proof = await page.evaluate(() => window.sourceEditorProof);
    expect(proof.saved[0]).toEqual(proof.original);
    expect(proof.saved[1].anchors).toEqual([{anchorId: proof.writes.find(item => item.command.type === 'save_anchor').command.anchorId}]);
    expect(proof.saved[1].occurrences).toHaveLength(1);
    expect(proof.saved[1].occurrences[0]).toMatchObject({ slot: "content", resourceId: "text-a", path: "text", quote,
      suffix: " exigem uma interpretação comum." });
    expect(proof.saved[1].occurrences[0].prefix).toContain("No segundo caso, ");
    expect(proof.uploads[0].bytes).toEqual([...pdf]);
    expect(proof.reads[0].contentHash).toBe(proof.uploads[0].contentHash);
    expect(proof.documents[0].url).toBe("https://example.test/authorized.pdf?token=synthetic");
    expect(proof.writes.find(item => item.command.type === "save_source").command.source.url).toBe("https://example.test/leitura.pdf");
    await expect.poll(() => page.evaluate(() => window.sourcesPanel.hasPendingDraft())).toBe(false);
    await expect(page.locator('[data-source-target-dialog]')).not.toContainText("content / text-a / text");
  });
}

for (const width of [390, 430, 1280]) for (const theme of ["light", "dark"]) {
  test(`Acesso a documentos usa tokens da área de fontes em ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await mountSources(page, { theme, fileAccess: true });
    const opener = page.locator('[data-source-action="open-source"]');
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.locator("[data-source-detail-dialog]");
    await dialog.locator('[data-source-disclosure="files"] > summary').click();
    const access = dialog.locator(".course-source-file-access");
    const before = await dialog.boundingBox();
    await access.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(access).toHaveAttribute("open", "");
    await expect(access.locator("select")).toBeVisible();
    await expect(access).toContainText("Cada documento pode ter uma escolha de acesso própria.");
    const alignment = await access.evaluate(node => {
      const range = document.createRange(); range.selectNodeContents(node.querySelector("summary"));
      return [range.getBoundingClientRect().left, node.querySelector("p").getBoundingClientRect().left, node.querySelector("label").getBoundingClientRect().left];
    });
    expect(Math.max(...alignment) - Math.min(...alignment)).toBeLessThanOrEqual(1);
    const markerLine = await access.locator("summary").evaluate(node => {
      const text = getComputedStyle(node), marker = getComputedStyle(node, "::before");
      return { text: text.lineHeight, marker: marker.lineHeight };
    });
    expect(markerLine.marker).toBe(markerLine.text);
    await expect(dialog.getByRole("heading", { name: "Documentos", exact: true })).toBeVisible();
    expect(await access.evaluate(node => node.closest(".course-authoring-section"))).toBeNull();
    expect(await access.locator("option").evaluateAll(nodes => nodes.map(node => node.value))).toEqual(["inherit", "restricted", "available"]);
    const colors = await access.evaluate(node => {
      const probe = document.createElement("span");
      probe.style.borderColor = "var(--border-default)";
      probe.style.color = "var(--text-secondary)";
      probe.style.backgroundColor = "var(--surface-raised)";
      probe.style.outlineColor = "var(--focus-ring)";
      node.append(probe);
      const expected = getComputedStyle(probe);
      const controls = [...node.querySelectorAll("select, button")].map(control => {
        const style = getComputedStyle(control);
        const box = control.getBoundingClientRect();
        return { y: box.y, bottom: box.bottom, width: box.width, height: box.height, radius: parseFloat(style.borderRadius),
          fontSize: parseFloat(style.fontSize), fontWeight: Number(style.fontWeight), color: style.color, background: style.backgroundColor };
      });
      const summary = getComputedStyle(node.querySelector("summary"));
      const result = { border: getComputedStyle(node).borderTopColor, text: getComputedStyle(node.querySelector("p")).color,
        expectedBorder: expected.borderTopColor, expectedText: expected.color, expectedSurface: expected.backgroundColor,
        focusColor: summary.outlineColor, focusWidth: parseFloat(summary.outlineWidth), expectedFocus: expected.outlineColor, controls,
        support: [...node.querySelectorAll("summary, label, p, small")].map(element => {
          const style = getComputedStyle(element);
          return { fontSize: parseFloat(style.fontSize), fontWeight: Number(style.fontWeight) };
        }) };
      probe.remove();
      return result;
    });
    expect(colors.border).toBe(colors.expectedBorder);
    expect(colors.text).toBe(colors.expectedText);
    expect(colors.focusColor).toBe(colors.expectedFocus);
    expect(colors.focusWidth).toBe(2);
    const focusInset = await access.evaluate(node => {
      const summary = node.querySelector("summary");
      const style = getComputedStyle(summary);
      return summary.getBoundingClientRect().left - node.getBoundingClientRect().left
        - parseFloat(style.outlineWidth) - parseFloat(style.outlineOffset);
    });
    expect(focusInset).toBeGreaterThanOrEqual(4);
    expect(colors.controls[0].background).toBe(colors.expectedSurface);
    expect(Math.abs(colors.controls[0].y - colors.controls[1].y)).toBeLessThanOrEqual(1);
    expect(Math.abs(colors.controls[0].bottom - colors.controls[1].bottom)).toBeLessThanOrEqual(1);
    for (const support of colors.support) {
      expect(support.fontSize).toBe(13);
      expect(support.fontWeight).toBeLessThanOrEqual(600);
    }
    for (const control of colors.controls) {
      expect(control.width).toBeGreaterThanOrEqual(44);
      expect(control.height).toBeGreaterThanOrEqual(44);
      expect(control.radius).toBeGreaterThanOrEqual(10);
      expect(control.fontSize).toBe(13);
      expect(control.fontWeight).toBeLessThanOrEqual(600);
      expect(control.color).not.toBe(control.background);
    }
    const after = await dialog.boundingBox();
    for (const key of ["x", "y", "width", "height"]) expect(Math.abs(after[key] - before[key])).toBeLessThanOrEqual(1);
    const back = await dialog.getByRole("button", { name: "Voltar ao catálogo", exact: true }).boundingBox();
    expect(back.width).toBeGreaterThanOrEqual(44);
    expect(back.height).toBeGreaterThanOrEqual(44);
    for (const control of [access.locator("select"), access.getByRole("button", { name: "Aplicar acesso ao arquivo", exact: true })]) {
      await page.keyboard.press("Tab");
      await expect(control).toBeFocused();
      expect(await control.evaluate(node => getComputedStyle(node).outlineColor)).toBe(colors.expectedFocus);
    }
    await access.locator("summary").focus();
    await access.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`source-file-tokens-${width}-${theme}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
    expect(await page.evaluate(() => window.sourceRequests)).toEqual([]);
    await mountSources(page, { theme, fileAccess: true, retired: true });
    await page.locator('[data-source-action="open-source"]').click();
    await dialog.locator('[data-source-disclosure="files"] > summary').click();
    await access.locator("summary").click();
    for (const control of [access.locator("select"), access.getByRole("button", { name: "Aplicar acesso ao arquivo", exact: true })]) {
      await expect(control).toBeDisabled();
      const box = await control.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await control.evaluate(node => getComputedStyle(node).cursor)).toBe("not-allowed");
      expect(await control.evaluate(node => getComputedStyle(node).opacity)).toBe("1");
    }
  });
}

for (const width of [360, 390, 430, 1280]) for (const theme of ["light", "dark"]) {
  test(`Fontes revela detalhes sem alterar o quadro em ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await mountSources(page, { theme });
    const opener = page.locator('[data-source-action="open-source"]');
    const catalog = page.locator(".course-source-catalog");
    await expect(catalog).toContainText("Referência literal preservada");
    await expect(catalog.locator(".course-source-status")).toHaveCount(0);
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.locator("[data-source-detail-dialog]");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Fonte", exact: true })).toBeVisible();
    expect(await dialog.locator("h2").evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeLessThanOrEqual(16);
    await expect(page.locator(".course-sources-panel")).toHaveAttribute("inert", "");
    await expect(dialog.getByText("FIM DA REFERÊNCIA", { exact: false })).toBeVisible();
    const before = await dialog.boundingBox();
    await dialog.locator(".course-source-display-title").focus();
    await page.keyboard.press("End");
    await dialog.getByText("Referência e dados", { exact: true }).click();
    await expect(dialog.getByText("FIM DA REFERÊNCIA", { exact: false })).toBeVisible();
    await dialog.getByText("Âncoras na fonte", { exact: true }).first().click();
    await dialog.getByText("Observações", { exact: true }).first().click();
    const after = await dialog.boundingBox();
    for (const key of ["x", "y", "width", "height"]) expect(Math.abs(after[key] - before[key])).toBeLessThanOrEqual(1);
    const last = dialog.locator('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary').filter({ visible: true }).last();
    await last.focus();
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`sources-${width}-${theme}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await page.getByRole("button", { name: "Nova fonte", exact: true }).click();
    await expect(dialog).toBeVisible();
    const newBox = await dialog.boundingBox();
    for (const key of ["x", "y", "width", "height"]) expect(Math.abs(newBox[key] - before[key])).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toContainText("ainda não foram salvas");
    await page.getByRole("button", { name: "Descartar e fechar" }).click();
    await expect(page.getByRole("button", { name: "Nova fonte", exact: true })).toBeFocused();
    expect(await page.evaluate(() => window.sourceRequests)).toEqual([]);
  });
}

test("Fonte conserva rascunho, CAS e pedido após resposta perdida", async ({ page }) => {
  await mountSources(page);
  await page.locator('[data-source-action="open-source"]').click();
  const dialog = page.locator("[data-source-detail-dialog]");
  await dialog.getByRole("button", { name: "Editar fonte", exact: true }).click();
  const citation = dialog.locator('[name="citationText"]');
  await citation.fill("Referência literal em rascunho, sem resumo.");
  await citation.evaluate(node => node.setSelectionRange(5, 14));
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(citation).toHaveValue("Referência literal em rascunho, sem resumo.");
  await expect(citation).toBeFocused();
  expect(await citation.evaluate(node => [node.selectionStart, node.selectionEnd])).toEqual([5, 14]);
  await page.evaluate(() => { window.failNextSourceWrite = true; });
  await dialog.getByRole("button", { name: "Salvar fonte", exact: true }).click();
  await expect(dialog).toContainText("Confirme novamente");
  await expect(citation).toHaveValue("Referência literal em rascunho, sem resumo.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toContainText("A alteração pode ter sido salva");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Confirmar a mesma operação", exact: true }).click();
  await expect(dialog.locator('[data-source-action="edit-source"]')).toBeVisible();
  const requests = await page.evaluate(() => window.sourceRequests);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0].expectedCourseRevision).toBe(5);
  expect(requests[0].command.expectedSourceRevision).toBe(1);
  await dialog.getByText("Referência e dados", { exact: true }).click();
  await expect(dialog).toContainText("Referência literal em rascunho, sem resumo.");
});

test("Fonte mantém vínculo contextual e abre âncora de entrada", async ({ page }) => {
  await mountSources(page, { mode: "target" });
  await expect(page.locator(".course-source-catalog")).toHaveCount(0);
  await page.getByRole("button", { name: "Adicionar fonte", exact: true }).click();
  await page.locator('[data-source-action="add-target-source"]').click();
  const linkId = await page.locator('[data-source-action="remove-target-source"]').getAttribute("data-link-id");
  const opener = page.locator('.course-source-target-link [data-source-action="open-source"]');
  await opener.click();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await expect(page.locator('[data-source-action="remove-target-source"]')).toHaveAttribute("data-link-id", linkId);
  expect(await page.evaluate(() => window.sourcesPanel.hasPendingDraft())).toBe(true);
  await mountSources(page, { initialAnchorId: "anchor-overlay" });
  await expect(page.locator('[data-source-disclosure="anchors"]')).toHaveAttribute("open", "");
  await expect(page.locator("[data-source-deep-linked-anchor]")).toContainText("Localização sintética · Páginas 10–12");
});

test("Vincular fonte aguarda a atribuição inicial e conserva vínculo e foco após a leitura", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountSources(page, { mode: "target", deferredTarget: true });
  await page.getByRole("button", { name: "Adicionar fonte", exact: true }).click();
  const add = page.locator('[data-source-action="add-target-source"]');
  await expect(add).toBeVisible();
  await expect(add).toBeDisabled();
  await expect(page.getByText("Carregando atribuição…", { exact: true })).toBeVisible();
  await expect(page.locator(".course-source-target-link")).toHaveCount(0);
  expect(await page.evaluate(() => window.sourceAsyncControls.pendingReads())).toEqual(["target"]);
  expect(await page.evaluate(() => window.sourceReadRequests.map(value => value.mode))).toEqual(["catalog", "target"]);
  await page.evaluate(async () => {
    window.sourceAsyncControls.releaseRead("target");
    await window.sourcePanelOpening;
  });
  await expect(add).toBeEnabled();
  await add.focus();
  await page.keyboard.press("Enter");
  const link = page.locator(".course-source-target-link");
  await expect(link).toHaveCount(1);
  await expect(link.getByText("Carregando âncoras…", { exact: true })).toHaveCount(0);
  await expect(add).toBeFocused();
  const remove = link.locator('[data-source-action="remove-target-source"]');
  const linkId = await remove.getAttribute("data-link-id");
  expect(linkId).toBeTruthy();
  await expect(link.locator("[data-source-target-relation]")).toHaveValue("supported_by");
  const opener = link.locator('[data-source-action="open-source"]');
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-source-detail-dialog]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await expect(link).toHaveCount(1);
  await expect(remove).toHaveAttribute("data-link-id", linkId);
  expect(await page.evaluate(() => window.sourcesPanel.hasPendingDraft())).toBe(true);
  expect(await page.evaluate(() => window.sourceRequests)).toEqual([]);
});

for (const width of [390, 430]) test(`Upload documento conserva rascunho e geometria nas releituras atrasadas em ${width}`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 844 });
  await mountSources(page, { deferredUpload: true });
  await page.locator('[data-source-action="open-source"]').click();
  const dialog = page.locator("[data-source-detail-dialog]");
  await dialog.locator('[data-source-disclosure="files"] > summary').click();
  await dialog.locator('[data-source-disclosure="anchors"] > summary').click();
  await dialog.getByRole("button", { name: "Editar âncora", exact: true }).click();
  const form = dialog.locator('[data-source-form="anchor"]');
  const excerpt = form.locator('[name="verificationExcerpt"]');
  const locatorText = "Capítulo de protocolos — localização ainda não salva";
  const excerptText = "Trecho em rascunho: regras compartilhadas e programas que as implementam.";
  await form.locator('[name="startPage"]').fill("11");
  await form.locator('[name="endPage"]').fill("13");
  await form.locator('[name="humanLocator"]').fill(locatorText);
  await excerpt.fill(excerptText);
  expect(await page.evaluate(() => window.sourcesPanel.hasPendingDraft())).toBe(true);
  const stableGeometry = async () => page.evaluate(() => {
    const selectors = [".course-sources-panel > header", "[data-source-bibliography-settings]", "[data-source-detail-dialog]"];
    return selectors.map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { selector, x, y, width, height };
    });
  });
  const idleGeometry = await stableGeometry();
  await page.screenshot({ path: testInfo.outputPath(`source-anchor-document-idle-${width}.png`) });
  const pdfPath = fileURLToPath(new URL("../fixtures/pdf/edital-dataprev-2026-perfil-13-pagina-44.pdf", import.meta.url));
  await dialog.locator("[data-source-pdf-input]").setInputFiles(pdfPath);
  await expect.poll(() => page.evaluate(() => window.sourceUploadRequests.length)).toBe(1);
  await expect(form.getByRole("button", { name: "Salvar âncora", exact: true })).toBeDisabled();
  await expect(excerpt).toBeEditable();
  await excerpt.scrollIntoViewIfNeeded();
  await excerpt.focus();
  await excerpt.evaluate(node => node.setSelectionRange(7, 24));
  const scrollBefore = await dialog.locator(".course-source-detail-body").evaluate(node => node.scrollTop);
  const excerptBox = await excerpt.boundingBox();
  const assertGeometry = async () => {
    const current = await stableGeometry();
    for (let index = 0; index < current.length; index += 1) {
      for (const key of ["x", "y", "width", "height"]) expect(Math.abs(current[index][key] - idleGeometry[index][key]),
        `${current[index].selector} ${key} mudou de ${idleGeometry[index][key]} para ${current[index][key]}`).toBeLessThanOrEqual(1);
    }
    const box = await excerpt.boundingBox();
    for (const key of ["x", "y", "width", "height"]) expect(Math.abs(box[key] - excerptBox[key])).toBeLessThanOrEqual(1);
  };
  expect(scrollBefore).toBeGreaterThan(0);
  const assertDraft = async () => {
    await assertGeometry();
    await expect(form).toBeVisible();
    await expect(form.locator('[name="selectorKind"]')).toHaveValue("page_range");
    await expect(form.locator('[name="startPage"]')).toHaveValue("11");
    await expect(form.locator('[name="endPage"]')).toHaveValue("13");
    await expect(form.locator('[name="contentHash"]')).toHaveValue("");
    await expect(form.locator('[name="humanLocator"]')).toHaveValue(locatorText);
    await expect(excerpt).toHaveValue(excerptText);
    await expect(excerpt).toBeFocused();
    expect(await excerpt.evaluate(node => [node.selectionStart, node.selectionEnd])).toEqual([7, 24]);
    const scrollAfter = await dialog.locator(".course-source-detail-body").evaluate(node => node.scrollTop);
    expect(scrollAfter).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.sourcesPanel.hasPendingDraft())).toBe(true);
  };
  await assertDraft();
  await page.screenshot({ path: testInfo.outputPath(`source-anchor-document-pending-${width}.png`) });
  expect(await page.evaluate(() => window.sourceAsyncControls.snapshot().revision)).toBe(5);
  await page.evaluate(() => window.sourceAsyncControls.releaseUpload());
  await expect.poll(() => page.evaluate(() => window.sourceAsyncControls.pendingReads())).toEqual(["catalog"]);
  await assertDraft();
  await page.evaluate(() => window.sourceAsyncControls.releaseRead("catalog"));
  await expect.poll(() => page.evaluate(() => window.sourceAsyncControls.pendingReads())).toEqual(["source"]);
  await assertDraft();
  await page.evaluate(() => window.sourceAsyncControls.releaseRead("source"));
  await expect(dialog.locator('[data-source-action="download-attachment"]')).toHaveCount(1);
  await expect(form.getByRole("button", { name: "Salvar âncora", exact: true })).toBeEnabled();
  await assertDraft();
  await page.screenshot({ path: testInfo.outputPath(`source-anchor-document-refreshed-${width}.png`) });
  const result = await page.evaluate(() => ({ ...window.sourceAsyncControls.snapshot(),
    uploads: window.sourceUploadRequests, reads: window.sourceReadRequests, writes: window.sourceRequests }));
  expect(result.uploads).toHaveLength(1);
  expect(result.uploads[0]).toMatchObject({ expectedCourseRevision: 5, sourceRevision: 1,
    sourceId: "source-overlay", file: { name: "edital-dataprev-2026-perfil-13-pagina-44.pdf", type: "application/pdf" } });
  expect(result.uploads[0].file.size).toBeGreaterThan(0);
  expect(result.revision).toBe(6);
  expect(result.source.revision).toBe(2);
  expect(result.appliedReceipt).toMatchObject({ requestId: result.uploads[0].requestId, courseRevision: 6,
    changed: true, change: { type: "ingest_pdf", subjectId: "source-overlay", revision: 2 } });
  expect(result.anchor).toMatchObject({ anchorId: "anchor-overlay", revision: 1, sourceRevision: 2,
    selector: { kind: "page_range", startPage: 10, endPage: 12 }, humanLocator: "Localização sintética",
    verificationExcerpt: null, contentHash: null });
  expect(result.attachments).toHaveLength(1);
  expect(result.attachments[0].byteSize).toBe(result.uploads[0].file.size);
  expect(result.reads.filter(value => value.mode === "catalog").map(value => value.expectedRevision)).toEqual([5, 6]);
  expect(result.reads.filter(value => value.mode === "source").map(value => value.expectedRevision)).toEqual([5, 6]);
  expect(result.writes).toEqual([]);
});
