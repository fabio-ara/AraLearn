import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CourseApiClient } from "../../src/supabase/CourseApiClient.js";
import { createCourseCopyRequestIdentity } from "../../src/domain/courseCopy.js";
import { createConfirmedLocalUser, signInLocalUser, removeLocalUser, createLocalFixtureClient,
  recordLocalFixtureFiles, restRpc } from "../support/localSupabaseE2e.js";
import { createEmptyCourseSourceBibliographicMetadata } from "../../src/domain/courseSources.js";
import { createSyntheticWave, createAudioCourseRows, AUDIO_UNIT_ID, CALCULATOR_UNIT_ID } from "../fixtures/package/course-audio.js";

const enabled = process.env.ARALEARN_TEST_REAL_LOCAL_COPY_FILES === "1";
const sha256 = bytes => createHash("sha256").update(new Uint8Array(bytes)).digest("hex");

function syntheticPdf(marker) {
  const stream = `BT /F1 12 Tf 30 60 Td (Synthetic copy ${marker}) Tj ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(document)); document += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(document);
  document += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  document += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document);
}

test("API local: leitura sem cópia, cópia autorizada conserva PDF/WAV, revogação e progresso isolados", {
  skip: !enabled && "Exige ARALEARN_TEST_REAL_LOCAL_COPY_FILES=1; usa somente stack local e fixtures próprias.", timeout: 180000
}, async () => {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const statusCommand = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "npx";
  const statusArguments = process.platform === "win32"
    ? ["/d", "/s", "/c", "npx --yes supabase@2.115.0 status --output json"]
    : ["--yes", "supabase@2.115.0", "status", "--output", "json"];
  const localEnvironment = process.env.ARALEARN_SUPABASE_URL || process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  const status = localEnvironment ? {
    API_URL: process.env.ARALEARN_SUPABASE_URL,
    ANON_KEY: process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY,
    SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY
  } : JSON.parse(execFileSync(statusCommand, statusArguments,
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  const expectedPort = String(process.env.ARALEARN_TEST_REAL_LOCAL_COPY_FILES_PORT || "54321");
  assert.match(expectedPort, /^[1-9]\d{0,4}$/u);
  assert.ok(Number(expectedPort) <= 65535);
  assert.ok([`http://127.0.0.1:${expectedPort}`, `http://localhost:${expectedPort}`].includes(status.API_URL),
    "A API deve corresponder à porta local explicitamente escolhida para a fixture.");
  assert.ok(status.ANON_KEY && status.SERVICE_ROLE_KEY, "Credenciais efêmeras locais completas são obrigatórias.");
  const origin = "http://127.0.0.1:4182";
  const marker = randomUUID();
  const proof = { marker, type: "API e Storage locais reais; fixture sintética", checks: [], courseIds: [], userIds: [], cleanup: [] };
  const courses = new Map();
  const config = { projectUrl: status.API_URL, publishableKey: status.ANON_KEY, adminKey: status.SERVICE_ROLE_KEY };
  let ownerId, recipientId, learnerId, api, recipientApi, recipientBase, primaryError, phase = "readiness";
  let interruptedId;
  const attempts = [];
  const requests = new Map();
  const removalId = courseId => {
    if (!requests.has(courseId)) requests.set(courseId, randomUUID());
    return requests.get(courseId);
  };
  const removeCourse = async courseId => {
    const active = courses.get(courseId);
    const client = active?.client || api;
    const receipt = await client.maintainCourse({ courseId, operation: "delete_owned_course", confirmed: true, requestId: removalId(courseId) });
    assert.equal(receipt.fileCleanupPending, false);
    assert.ok(["completed", "already_absent"].includes(receipt.status)); courses.delete(courseId);
    proof.cleanup.push({ courseId, status: "completed" });
  };
  const clientFor = accessToken => new CourseApiClient({ projectUrl: status.API_URL, publishableKey: status.ANON_KEY,
    authClient: { getAccessToken: async () => accessToken },
    fetchImpl: async (url, options) => {
      assert.equal(new URL(url).origin, status.API_URL);
      const headers = new Headers(options.headers); headers.set("Origin", origin);
      const response = await fetch(url, { ...options, headers, redirect: "manual" });
      if (interruptedId && options.method === "DELETE" &&
          new URL(url).pathname.endsWith(`/courses/${interruptedId}`)) {
        attempts.push(JSON.parse(options.body).requestId);
        if (attempts.length === 1 && response.ok) {
          await response.arrayBuffer();
          throw new TypeError("Resposta final perdida no ensaio local.");
        }
      }
      return response;
    } });
  try {
    const health = await fetch(`${status.API_URL}/functions/v1/aralearn-course-api/v1/courses`, { headers: { Origin: origin, apikey: status.ANON_KEY } });
    assert.equal(health.status, 401, "A stack local deve ter Edge ativo e JWT obrigatório.");
    phase = "own account";
    const email = `copy-files-${marker}@example.test`, password = `Synthetic-306-${randomUUID()}-A9!`;
    const createdUser = await createConfirmedLocalUser(config, { email, password, marker });
    assert.equal(createdUser.response.status, 200);
    const owner = createdUser.payload;
    ownerId = owner.id; proof.userIds.push(ownerId);
    const signedIn = await signInLocalUser(config, { email, password });
    assert.equal(signedIn.response.status, 200);
    const session = signedIn.payload;
    api = await createLocalFixtureClient(config, { ownerId, accessToken: session.access_token, origin,
      client: clientFor(session.access_token) });
    const sourceId = "source-copy-files", anchorId = "page-copy-files", linkId = "link-copy-files";
    const original = await api.createCourse({ title: `Arquivos sintéticos ${marker}`, objective: "Conferir cópia independente de arquivos.", requestId: randomUUID() });
    const courseId = original.courseId; courses.set(courseId, { client: api, ownerId }); proof.courseIds.push(courseId);
    let revision = 1;
    const wave = createSyntheticWave({ frequency: 400 + Number.parseInt(marker.slice(0, 4), 16) / 100, seconds: 0.15 });
    const pdf = syntheticPdf(marker);
    const media = { contentHash: sha256(wave), byteSize: wave.byteLength, mediaType: "audio/wav" };
    const pdfHash = sha256(pdf);
    proof.files = [{ kind: "wav", ...media }, { kind: "pdf", contentHash: pdfHash, byteSize: pdf.length }];
    recordLocalFixtureFiles(config, { ownerId, courseId, files: proof.files });
    phase = "audio ingestion";
    revision = (await api.uploadCourseAudio({ courseId, expectedCourseRevision: revision, requestId: randomUUID(),
      file: new File([wave], "sinal-sintetico.wav", { type: "audio/wav" }) })).courseRevision;
    phase = "source and PDF";
    revision = (await api.mutateCourseSources({ courseId, expectedRevision: revision, requestId: randomUUID(), sourceCommand: {
      type: "save_source", sourceId, expectedSourceRevision: 0, source: {
        kind: "document", defaultRoles: ["technical_conceptual"], title: "Documento sintético da cópia", authors: [],
        publicationDate: null, identifier: null, language: "pt-BR", citationMode: "manual", citationText: "Documento sintético para a prova local.",
        bibliographic: createEmptyCourseSourceBibliographicMetadata(), url: null, editionOrVersion: null,
        origin: "author_provided", availability: "private", verificationStatus: "author_verified", studyVisibility: "citation_and_link"
      }
    } })).courseRevision;
    revision = (await api.uploadCourseSourcePdf({ courseId, expectedRevision: revision, sourceId, sourceRevision: 1,
      requestId: randomUUID(), file: new File([pdf], "fonte-sintetica.pdf", { type: "application/pdf" }) })).courseRevision;
    revision = (await api.mutateCourseSources({ courseId, expectedRevision: revision, requestId: randomUUID(), sourceCommand: {
      type: "save_anchor", sourceId, sourceRevision: 1, anchorId, expectedAnchorRevision: 0, contentHash: pdfHash,
      selector: { kind: "page_range", startPage: 1, endPage: 1 }, humanLocator: "Página 1", verificationExcerpt: null
    } })).courseRevision;
    phase = "unit with audio and source link";
    const rows = createAudioCourseRows(courseId, media, media);
    const audio = rows.find(row => row.entityId === AUDIO_UNIT_ID).content.content.find(instance => instance.package === "aralearn.resource.audio");
    audio.data.tracks = audio.data.tracks.filter(track => track.id === "tone-wave");
    const sourceLinks = [{ linkId, sourceId, relation: "informed_by", roles: ["technical_conceptual"], anchors: [{ anchorId }], occurrences: [] }];
    revision = (await api.commitCourseStructuralComposition({ courseId, expectedRevision: revision, requestId: randomUUID(), upserts: rows, deletes: [],
      sourceAttributionApplications: rows.filter(row => row.entityType === "study_unit")
        .map(row => ({ studyUnitId: row.entityId, sourceLinks: row.entityId === AUDIO_UNIT_ID ? sourceLinks : [] })) })).courseRevision;
    const download = async (id, expectedRevision, client = api) => {
      const pdfResult = await client.getCourseSourceAttachmentDownload({ courseId: id, expectedRevision, sourceId, sourceRevision: 1, contentHash: pdfHash });
      const audioResult = await client.getCourseMediaDownload({ courseId: id, expectedRevision, studyUnitId: AUDIO_UNIT_ID, contentHash: media.contentHash });
      for (const [result, expected] of [[pdfResult, pdfHash], [audioResult, media.contentHash]]) {
        assert.equal(new URL(result.signedUrl).origin, status.API_URL);
        if (expected === media.contentHash) {
          const response = await fetch(result.signedUrl, { cache: "no-store", redirect: "manual" });
          assert.equal(response.status, 200);
          const bytes = Buffer.from(await response.arrayBuffer());
          assert.equal(sha256(bytes), expected);
          assert.equal(bytes.subarray(0, 4).toString("ascii"), "RIFF");
          assert.equal(bytes.subarray(8, 12).toString("ascii"), "WAVE");
        } else {
          const response = await fetch(result.signedUrl, { cache: "no-store", redirect: "manual" });
          assert.equal(response.status, 200);
          const bytes = Buffer.from(await response.arrayBuffer());
          assert.equal(sha256(bytes), expected);
          assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-");
          assert.match(bytes.toString("latin1"), new RegExp(`Synthetic copy ${marker}`, "u"));
        }
      }
      return [pdfResult.signedUrl, audioResult.signedUrl];
    };
    const storageRead = async signed => {
      const url = new URL(signed); assert.equal(url.origin, status.API_URL);
      assert.match(url.pathname, /^\/storage\/v1\/object\/sign\/(?:course-source-pdfs|course-media)\//u);
      url.pathname = url.pathname.replace("/object/sign/", "/object/authenticated/"); url.search = "";
      return fetch(url, { headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}` }, cache: "no-store", redirect: "manual" });
    };
    const storageListPage = async (bucket, prefix, offset) => {
      const url = new URL(`/storage/v1/object/list/${bucket}`, status.API_URL);
      assert.equal(url.origin, status.API_URL);
      const response = await fetch(url, {
        method: "POST",
        headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }),
        cache: "no-store", redirect: "manual"
      });
      assert.equal(response.status, 200);
      const page = await response.json();
      assert.ok(Array.isArray(page) && page.length <= 100);
      return page;
    };
    const storageInventory = async () => {
      const inventory = [];
      const visit = async (bucket, prefix) => {
        let offset = 0;
        for (;;) {
          const page = await storageListPage(bucket, prefix, offset);
          for (const item of page) {
            const name = String(item?.name || "").trim();
            assert.ok(name, "Storage devolveu nome vazio no inventário.");
            const path = name.startsWith(prefix) ? name : `${prefix}${name}`;
            assert.ok(path.startsWith(prefix) && !path.includes("\\") && !path.includes(".."));
            if (item?.id == null) {
              const nested = path.endsWith("/") ? path : `${path}/`;
              assert.ok(nested.length > prefix.length, "Storage devolveu diretório recursivo inválido.");
              await visit(bucket, nested);
            } else {
              const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
              inventory.push({ bucket, path, id: String(item.id),
                size: Number(metadata.size ?? metadata.contentLength ?? 0),
                mediaType: String(metadata.mimetype ?? metadata.mimeType ?? "") });
            }
          }
          if (page.length < 100) break;
          offset += page.length;
        }
      };
      for (const bucket of ["course-source-pdfs", "course-media"]) await visit(bucket, "");
      return inventory.sort((left, right) => `${left.bucket}/${left.path}`.localeCompare(`${right.bucket}/${right.path}`));
    };
    const attachmentSnapshot = async (id = courseId, expectedRevision = revision, client = api) => {
      const sources = await client.loadCourseSources(id, { expectedRevision, mode: "source", sourceId });
      const mediaCatalog = await client.loadCourseMedia(id, { expectedRevision, mode: "catalog" });
      const source = sources.items[0];
      assert.ok(source, "A Fonte sintética precisa estar legível para o inventário de anexos.");
      return {
        attachments: source.attachments.map(({ contentHash, byteSize, mediaType, storagePath }) =>
          ({ contentHash, byteSize, mediaType, storagePath })),
        media: mediaCatalog.items.map(({ contentHash, byteSize, mediaType, fileName }) =>
          ({ contentHash, byteSize, mediaType, fileName })),
        anchors: source.anchors.map(({ anchorId: id, status, contentHash }) => ({ anchorId: id, status, contentHash }))
      };
    };
    const lessonId = rows.find(row => row.entityType === "lesson").entityId;
    assert.ok(lessonId, "A fixture precisa de uma Lição para a prova de progresso.");
    const sourceProgress = await api.mutatePersonalState({ courseId, expectedRevision: 0, requestId: randomUUID(), operations: [
      { kind: "set", collection: "progress.lessons", path: lessonId,
        value: { cursorStudyUnitId: CALCULATOR_UNIT_ID, completedStudyUnitIds: [CALCULATOR_UNIT_ID] } },
      { kind: "set", collection: "reviewMarks", path: CALCULATOR_UNIT_ID, value: "2026-12-30T12:34:56.000Z" }
    ] });
    const sourcePersonal = await api.loadPersonalState(courseId);
    assert.equal(sourcePersonal.revision, sourceProgress.revision);
    assert.deepEqual(sourcePersonal.state.progress.lessons[lessonId],
      { cursorStudyUnitId: CALCULATOR_UNIT_ID, completedStudyUnitIds: [CALCULATOR_UNIT_ID] });
    assert.equal(sourcePersonal.state.reviewMarks[CALCULATOR_UNIT_ID], "2026-12-30T12:34:56.000Z");

    phase = "shared reader without copy";
    const recipientEmail = `copy-reader-${marker}@example.test`;
    const recipientPassword = `Synthetic-306-${randomUUID()}-B8!`;
    const createdRecipient = await createConfirmedLocalUser(config, { email: recipientEmail, password: recipientPassword, marker });
    assert.equal(createdRecipient.response.status, 200);
    const recipient = createdRecipient.payload;
    recipientId = recipient.id; proof.userIds.push(recipientId);
    const recipientSignedIn = await signInLocalUser(config, { email: recipientEmail, password: recipientPassword });
    assert.equal(recipientSignedIn.response.status, 200);
    const recipientToken = recipientSignedIn.payload.access_token;
    recipientBase = clientFor(recipientToken);
    recipientApi = await createLocalFixtureClient(config, { ownerId: recipientId, accessToken: recipientToken, origin, client: recipientBase });
    const recipientHandle = `copy-reader-${recipientId.slice(0, 8)}`;
    await recipientApi.updatePersonProfile({ handle: recipientHandle });
    assert.equal((await recipientApi.getPersonProfile()).handle, recipientHandle);
    const readGrant = await api.grantCourseAccess({ courseId, userId: recipientId, handle: recipientHandle, canCopy: false, confirmed: true });
    assert.equal(readGrant.person?.canCopy, false);
    const sharedSource = await recipientApi.getCourse(courseId);
    assert.equal(sharedSource.ownership, "shared");
    assert.equal(sharedSource.canEdit, false);
    assert.equal(sharedSource.canCopy, false);
    assert.equal(sharedSource.revision, revision);
    const sharedEntities = await recipientApi.getCourseEntities(courseId, { revision: sharedSource.revision });
    assert.ok(sharedEntities.items.some(row => row.entityType === "study_unit" && row.entityId === AUDIO_UNIT_ID));
    await download(courseId, sharedSource.revision, recipientApi);
    const recipientVisible = (await recipientApi.listCourses()).items;
    assert.ok(recipientVisible.some(item => item.courseId === courseId && item.canCopy === false && item.canEdit === false));

    phase = "shared learner progress";
    // A private course with another student's progress is protected from
    // removal. Use a separate disposable reader so we can retire that account
    // without also deleting the independently owned copy.
    const learner = { email: `learner-${marker}@example.test`, password: `Learner-${randomUUID()}-C4!` };
    const createdLearner = await createConfirmedLocalUser(config, { ...learner, marker });
    assert.equal(createdLearner.response.status, 200);
    learnerId = createdLearner.payload.id;
    proof.userIds.push(learnerId);
    const login = await signInLocalUser(config, learner);
    assert.equal(login.response.status, 200);
    const learnerApi = clientFor(login.payload.access_token);
    const handle = `learner-${learnerId.slice(0, 8)}`;
    await learnerApi.updatePersonProfile({ handle });
    await api.grantCourseAccess({ courseId, userId: learnerId, handle, canCopy: false, confirmed: true });
    const sharedProgress = await learnerApi.mutatePersonalState({ courseId, expectedRevision: 0, requestId: randomUUID(), operations: [
      { kind: "set", collection: "progress.lessons", path: lessonId,
        value: { cursorStudyUnitId: AUDIO_UNIT_ID, completedStudyUnitIds: [AUDIO_UNIT_ID] } },
      { kind: "set", collection: "reviewMarks", path: AUDIO_UNIT_ID, value: "2026-12-30T13:15:00.000Z" }
    ] });
    const sharedPersonal = await learnerApi.loadPersonalState(courseId);
    assert.equal(sharedPersonal.revision, sharedProgress.revision);
    assert.deepEqual(sharedPersonal.state.progress.lessons[lessonId],
      { cursorStudyUnitId: AUDIO_UNIT_ID, completedStudyUnitIds: [AUDIO_UNIT_ID] });
    assert.equal(sharedPersonal.state.reviewMarks[AUDIO_UNIT_ID], "2026-12-30T13:15:00.000Z");
    assert.deepEqual((await api.loadPersonalState(courseId)).state, sourcePersonal.state);

    phase = "copy blocked without permission";
    const ownedBefore = (await recipientApi.listCourses({ ownerOnly: true })).items;
    const visibleBefore = (await recipientApi.listCourses()).items;
    const attachmentsBefore = await attachmentSnapshot();
    const objectsBefore = await storageInventory();
    assert.equal(ownedBefore.length, 0);
    const attemptDeniedCopy = async title => {
      const outcome = await recipientBase.copyCourse({ sourceCourseId: courseId, expectedSourceRevision: revision,
        title, confirmed: true, ...createCourseCopyRequestIdentity() })
        .then(result => ({ result, error: null }), error => ({ result: null, error }));
      if (outcome.result) {
        courses.set(outcome.result.targetCourseId, { client: recipientBase, ownerId: recipientId });
        proof.courseIds.push(outcome.result.targetCourseId);
      }
      return outcome;
    };
    const blockedOutcome = await attemptDeniedCopy(`Cópia bloqueada ${marker}`);
    assert.ok(blockedOutcome.error, "A cópia sem permissão deveria ser recusada.");
    assert.equal(blockedOutcome.error.status, 404);
    assert.deepEqual((await recipientApi.listCourses({ ownerOnly: true })).items, ownedBefore);
    assert.deepEqual((await recipientApi.listCourses()).items, visibleBefore);
    assert.deepEqual(await attachmentSnapshot(), attachmentsBefore);
    assert.deepEqual(await storageInventory(), objectsBefore);

    phase = "authorize copy";
    const copyGrant = await api.grantCourseAccess({ courseId, userId: recipientId, handle: recipientHandle, canCopy: true, confirmed: true });
    assert.equal(copyGrant.person?.canCopy, true);
    const copyableSource = await recipientApi.getCourse(courseId);
    assert.equal(copyableSource.canCopy, true);
    assert.equal(copyableSource.canEdit, false);

    phase = "copy and independent read";
    const originalUrls = await download(courseId, revision);
    const request = { sourceCourseId: courseId, expectedSourceRevision: revision, title: `Cópia de arquivos ${marker}`, confirmed: true, ...createCourseCopyRequestIdentity() };
    const copied = await recipientApi.copyCourse(request); const copyId = copied.targetCourseId;
    recordLocalFixtureFiles(config, { ownerId: recipientId, courseId: copyId, files: proof.files });
    courses.set(copyId, { client: recipientApi, ownerId: recipientId }); proof.courseIds.push(copyId);
    assert.equal((await recipientApi.copyCourse(request)).targetCourseId, copyId);
    const copyDescriptor = await recipientApi.getCourse(copyId, { ownerOnly: true });
    assert.equal(copyDescriptor.title, request.title);
    assert.equal(copyDescriptor.ownership, "owned");
    assert.equal(copyDescriptor.canEdit, true);
    const copyEntities = await recipientApi.getCourseEntities(copyId, { revision: 1 });
    assert.ok(copyEntities.items.some(row => row.entityType === "study_unit" && row.entityId === AUDIO_UNIT_ID));
    const contentShape = page => page.items.map(row => ({ entityType: row.entityType, entityId: row.entityId,
      parentType: row.parentType, parentId: row.parentId, position: row.position, content: row.content }))
      .sort((left, right) => `${left.entityType}:${left.entityId}`.localeCompare(`${right.entityType}:${right.entityId}`));
    assert.deepEqual(contentShape(copyEntities), contentShape(sharedEntities));
    const copiedUrls = await download(copyId, 1, recipientApi);
    const exportCopy = await recipientApi.exportCourseAuthoring({ courseId: copyId, expectedRevision: 1, scope: { kind: "course", ref: null } });
    assert.equal(exportCopy.analytics.basis.sources[0].anchors[0].contentHash, pdfHash);
    assert.deepEqual(exportCopy.analytics.basis.studyUnits.find(unit => unit.studyUnitRef === AUDIO_UNIT_ID).sourceLinks, sourceLinks);
    assert.deepEqual(await attachmentSnapshot(copyId, 1, recipientApi), attachmentsBefore);
    assert.deepEqual(await storageInventory(), objectsBefore);

    phase = "progress isolation";
    assert.equal(await recipientApi.loadPersonalState(copyId), null, "A cópia não herda estado pessoal da origem.");
    const copyProgress = await recipientApi.mutatePersonalState({ courseId: copyId, expectedRevision: 0, requestId: randomUUID(), operations: [
      { kind: "set", collection: "progress.lessons", path: lessonId,
        value: { cursorStudyUnitId: CALCULATOR_UNIT_ID, completedStudyUnitIds: [CALCULATOR_UNIT_ID] } },
      { kind: "set", collection: "reviewMarks", path: CALCULATOR_UNIT_ID, value: "2026-12-30T13:45:00.000Z" }
    ] });
    const copyPersonal = await recipientApi.loadPersonalState(copyId);
    assert.equal(copyPersonal.revision, copyProgress.revision);
    assert.deepEqual(copyPersonal.state.progress.lessons[lessonId],
      { cursorStudyUnitId: CALCULATOR_UNIT_ID, completedStudyUnitIds: [CALCULATOR_UNIT_ID] });
    assert.equal(copyPersonal.state.reviewMarks[CALCULATOR_UNIT_ID], "2026-12-30T13:45:00.000Z");
    assert.equal(Object.hasOwn(copyPersonal.state.reviewMarks, AUDIO_UNIT_ID), false);
    assert.deepEqual((await learnerApi.loadPersonalState(courseId)).state, sharedPersonal.state);
    assert.equal(await recipientApi.loadPersonalState(courseId), null);
    assert.deepEqual((await api.loadPersonalState(courseId)).state, sourcePersonal.state);

    phase = "revoke source access";
    const revocation = await api.revokeCourseAccess({ courseId, userId: recipientId, confirmed: true });
    assert.equal(revocation.changed, true);
    assert.equal(revocation.person?.canCopy, false);
    const assertSourceDenied = error => {
      assert.ok(error, "A origem revogada deveria ficar inacessível.");
      assert.ok(error.status === 404 || error.status === 400 && error.code === "PT404",
        `Negação inesperada da origem: HTTP ${error.status} ${error.code || ""}`.trim());
      return true;
    };
    const deniedSource = await recipientApi.getCourse(courseId).then(() => null, error => error);
    assertSourceDenied(deniedSource);
    await assert.rejects(() => recipientApi.loadPersonalState(courseId), assertSourceDenied);
    await assert.rejects(() => recipientApi.getCourseSourceAttachmentDownload({
      courseId, expectedRevision: revision, sourceId, sourceRevision: 1, contentHash: pdfHash
    }), error => error.status === 404);
    await assert.rejects(() => recipientApi.getCourseMediaDownload({
      courseId, expectedRevision: revision, studyUnitId: AUDIO_UNIT_ID, contentHash: media.contentHash
    }), error => error.status === 404);
    const visibleAfterRevoke = (await recipientApi.listCourses()).items;
    assert.equal(visibleAfterRevoke.some(item => item.courseId === courseId), false);
    assert.equal(visibleAfterRevoke.some(item => item.courseId === copyId), true);
    const ownedAfterRevoke = (await recipientApi.listCourses({ ownerOnly: true })).items;
    const revokedCopyOutcome = await attemptDeniedCopy(`Cópia revogada ${marker}`);
    assert.ok(revokedCopyOutcome.error, "A cópia após revogar o acesso deveria ser recusada.");
    assert.equal(revokedCopyOutcome.error.status, 404);
    assert.deepEqual((await recipientApi.listCourses({ ownerOnly: true })).items, ownedAfterRevoke);
    assert.deepEqual((await recipientApi.listCourses()).items, visibleAfterRevoke);
    const ownerStillReads = await api.getCourse(courseId);
    assert.equal(ownerStillReads.canEdit, true);
    assert.equal(ownerStillReads.revision, revision);
    await download(courseId, revision);
    const reopenedCopy = await recipientApi.getCourse(copyId);
    assert.equal(reopenedCopy.courseId, copyId);
    assert.equal(reopenedCopy.ownership, "owned");
    await download(copyId, 1, recipientApi);
    const reopenedCopyProgress = await recipientApi.loadPersonalState(copyId);
    assert.equal(reopenedCopyProgress.revision, copyPersonal.revision);
    assert.deepEqual(reopenedCopyProgress.state, copyPersonal.state);
    assert.deepEqual((await api.loadPersonalState(courseId)).state, sourcePersonal.state);
    proof.checks.push("Leitura sem cópia, bloqueio sem novos destinos/anexos/objetos, cópia e replay com PDF/WAV e revogação com cópia e progresso isolados foram confirmados.");

    phase = "protect shared progress";
    await assert.rejects(removeCourse(courseId), { code: "stale_course_state", status: 409 });
    assert.deepEqual((await learnerApi.loadPersonalState(courseId)).state, sharedPersonal.state);
    await download(courseId, revision);
    await removeLocalUser(config, learnerId);
    proof.cleanup.push({ userId: learnerId, status: "deleted" });
    learnerId = null;
    phase = "remove original"; await removeCourse(courseId);
    await download(copyId, 1, recipientApi);
    assert.deepEqual((await recipientApi.loadPersonalState(copyId)).state, copyPersonal.state);
    proof.checks.push("Destino baixa ambos os arquivos após exclusão concluída da origem.");
    // Interrompe entre a preparação SQL e a remoção dos bytes da última cópia sintética.
    phase = "prepare last reference";
    const pending = await restRpc(config, "maintain_course_for_actor_v1", {
      p_actor_id: recipientId, p_course_id: copyId, p_operation: "delete_owned_course",
      p_confirmed: true, p_request_id: removalId(copyId)
    }, config.adminKey);
    assert.equal(pending.response.status, 200);
    assert.equal(pending.payload.status, "files_pending");
    assert.equal(pending.payload.courseId, copyId);
    assert.equal(pending.payload.requestId, removalId(copyId));
    for (const url of copiedUrls) {
      const response = await storageRead(url);
      assert.equal(response.status, 200);
      await response.arrayBuffer();
    }
    interruptedId = copyId;
    phase = "remove last reference"; await removeCourse(copyId);
    assert.deepEqual(attempts, [removalId(copyId), removalId(copyId)]);
    for (const url of new Set([...originalUrls, ...copiedUrls])) {
      const response = await storageRead(url);
      assert.ok([400, 404].includes(response.status), `Objeto sintético permaneceu: HTTP ${response.status}`);
      const body = await response.json(); assert.match(String(body.error ?? body.message ?? ""), /not.?found|does not exist|object.*missing/iu);
    }
    proof.checks.push("Após a última referência, Storage autenticado confirma ausência de ambos os objetos próprios.");
  } catch (error) {
    primaryError = error; proof.failure = { phase, name: error.name, code: error.code ?? null, status: error.status ?? null };
  } finally {
    if (learnerId) {
      try { await removeLocalUser(config, learnerId); proof.cleanup.push({ userId: learnerId, status: "deleted" }); }
      catch (error) { primaryError ||= error; proof.cleanup.push({ userId: learnerId, status: "pending", code: error.code ?? null }); }
    }
    for (const courseId of [...courses.keys()]) {
      try { await removeCourse(courseId); }
      catch (error) { primaryError ||= error; proof.cleanup.push({ courseId, status: "pending", code: error.code ?? null }); }
    }
    if (courses.size === 0) {
      for (const userId of [recipientId, ownerId]) {
        if (!userId) continue;
        try { await removeLocalUser(config, userId); proof.cleanup.push({ userId, status: "deleted" }); }
        catch (error) { primaryError ||= error; proof.cleanup.push({ userId, status: "pending", code: error.code ?? null }); }
      }
    }
    proof.ok = !primaryError;
    if (process.env.ARALEARN_LOCAL_COPY_PROOF_PATH) await writeFile(process.env.ARALEARN_LOCAL_COPY_PROOF_PATH, JSON.stringify(proof, null, 2));
  }
  if (primaryError) throw new Error(`Prova local de arquivos falhou em ${phase}: ${primaryError.code ?? primaryError.name}; consulte o ledger privado sem credenciais.`);
});
