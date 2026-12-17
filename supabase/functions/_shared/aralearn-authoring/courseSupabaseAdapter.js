import { normalizeCourseAuthoringPartRequest, normalizeCourseAuthoringPartChange } from "../aralearn/runtime/domain/courseAuthoringParts.js";
import { normalizeCourseMetadata } from "../aralearn/runtime/domain/courseComposition.js";
import { CourseCopyError, normalizeCourseCopyRequest, normalizeCourseCopyResult } from "../aralearn/runtime/domain/courseCopy.js";
import { COURSE_MEDIA_BUCKET, COURSE_MEDIA_MAX_BYTES, CourseMediaError, inspectCourseAudioBytes,
  normalizeCourseAudioFileName, normalizeCourseAudioStoragePath, normalizeCourseMediaReference, normalizeCourseMediaRead,
  normalizeCourseMediaChange, normalizeCourseMediaCommand, normalizeCourseMediaDownload
} from "../aralearn/runtime/domain/courseMedia.js";
import { normalizeEditorialOrigin, normalizeEditorialInterventions } from "../aralearn/runtime/domain/courseEditorialProvenance.js";
import {
  AuthoringProfilesError, normalizeAuthoringProfileList, normalizeAuthoringProfileSave, normalizeAuthoringProfileDelete,
  normalizeAuthoringProfileChange, normalizeCourseAuthoringProfileRequest, normalizeCourseAuthoringProfilePreview,
  normalizeCourseAuthoringProfileChange
} from "../aralearn/runtime/domain/authoringProfiles.js";
import { AuthoringApiError, withDependencyDiagnostic, closedAuthoringRpcName } from "./errors.js";
import { expandPlanningTransport, expandReviewPlanningTransport } from "./coursePlanningTransport.js";
import { normalizeCourseContentInspection, normalizeCourseContentInspectionReport } from "../aralearn/runtime/domain/courseContentInspection.js";
import { normalizeCourseInspectionTriageOutline, normalizeCourseInspectionTriagePage } from "../aralearn/runtime/domain/courseInspectionTriage.js";
import { normalizeCourseContentReview, normalizeCourseContentReviewState, normalizeCourseContentReviewChange, normalizeCourseContentReviewPolicyChange }
  from "../aralearn/runtime/domain/courseContentReview.js";
import { createMapApprovalReference, openMapApprovalReference } from "./courseMapApproval.js";
import { applyCurricularMapSlice, normalizeCurricularMapSlice, inspectCurricularMapCompleteness,
  normalizeCurricularMapRead, normalizeCurricularMapChange }
  from "../aralearn/runtime/domain/courseCurricularMapSlices.js";
import { AuthoringProcessPreferencesError, normalizeAuthoringProcessPreferencesRead,
  normalizeAuthoringProcessPreferencesSave, normalizeAuthoringProcessPreferencesChange }
  from "../aralearn/runtime/domain/authoringProcessPreferences.js";
import { decodeJwtClaims } from "./security.js";
import { supabaseServerHeaders } from "./supabaseEnvironment.js";
import { SupabaseOAuthJwtVerifier } from "./oauthJwtVerifier.js";
import {
  COURSE_COMPONENT_CATALOG,
  COURSE_DESIGN_BATCH_OPERATION,
  CourseDesignParametersError,
  normalizeCourseDesignBatchChange,
  normalizeCourseDesignCommandBatch,
  normalizeCourseDesignChange,
  normalizeCourseDesignCommand,
  normalizeCourseDesignRecoveryReceipt,
  normalizeCourseDesignRead
} from "../aralearn/runtime/domain/courseDesignParameters.js";
import {
  COURSE_SOURCE_PDF_MEDIA_TYPE,
  COURSE_SOURCE_PDF_MAX_BYTES,
  CourseSourcesError,
  normalizeCourseSourcePdfDownload,
  normalizeCourseSourceAttachment,
  normalizeCourseSourceChange,
  normalizeCourseSourceBundleChange,
  normalizeCourseSourceCommand,
  normalizeCourseSourcePdfIngestion,
  normalizeCourseSourcePdfIngestionPreparation,
  normalizeCourseSourcePdfIngestionRequest,
  normalizeCourseSourcePdfSourceIntent,
  normalizeCourseSourcesRead,
  normalizeSourceAttributionApplications
} from "../aralearn/runtime/domain/courseSources.js";
import {
  CourseAnchoredAnnotationsError,
  normalizeCourseAnchoredAnnotationChange,
  normalizeCourseAnchoredAnnotationCommand,
  normalizeCourseAnchoredAnnotationPage,
  normalizeCourseAnchoredAnnotationQuery,
  normalizeCourseAnchoredAnnotationReadOptions,
  normalizeCourseObservationCorrectionReferences,
  normalizeCourseObservationCorrectionConfirmations,
  normalizeCourseObservationCorrection,
  normalizeCourseObservationComparison,
  COURSE_OBSERVATION_COMPARISON_MAX_BYTES
} from "../aralearn/runtime/domain/courseAnchoredAnnotations.js";
import {
  CourseAuthoringAnalyticsError,
  assembleCourseAuthoringAnalyticsPage,
  normalizeCourseAuthoringAnalyticsPage,
  normalizeCourseAuthoringAnalyticsQuery
} from "../aralearn/runtime/domain/courseAuthoringAnalytics.js";
import { CourseAuthoringBasisError, canonicalAuthoringValue } from "../aralearn/runtime/domain/courseAuthoringBasis.js";
import { normalizeCourseAuthoringComparisonRequest, normalizeCourseAuthoringSelection, buildCourseAuthoringComparison, assembleCourseAuthoringExportFromValidatedInputs, COURSE_AUTHORING_EXPORT_MAX_BYTES, serializeCourseAuthoringExport, recordValidatedCourseAuthoringExport } from "../aralearn/runtime/domain/courseAuthoringComparison.js";
import { composeCourseDocument } from "../aralearn/runtime/domain/courseEntities.js";
import { collectAppliedExplanationBases } from "../aralearn/runtime/domain/appliedExplanationBasis.js";

const DEFAULT_RESPONSE_LIMIT_BYTES = 2 * 1024 * 1024;
const sameCourseMedia = (left, right) => ["contentHash", "byteSize", "mediaType"].every(key => left?.[key] === right?.[key]);
const COURSE_AUTHORING_ANALYTICS_RESPONSE_LIMIT_BYTES = 8 * 1024 * 1024;
const COURSE_AUTHORING_EXPORT_ANALYTICS_RESPONSE_LIMIT_BYTES = COURSE_AUTHORING_EXPORT_MAX_BYTES;
const normalizedAuthoringAnalyticsReads = new WeakSet();
const normalizedCourseSourceReads = new WeakSet();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const INSPECTION_FIELDS = new Set([
  "contract", "courseId", "courseRevision", "scope", "totalCount", "scopeOptions",
  "items", "hasPrevious", "hasMore", "previousCursor", "nextCursor", "pageBytes"
]);
const INSPECTION_ITEM_FIELDS = new Set([
  "studyUnit", "version", "updatedAt", "ordinal", "curriculumPath", "authoringPart",
  "authorship"
]);
const INSPECTION_SCOPE_KINDS = new Set([
  "course", "authoring_part", "unassigned", "module", "lesson",
  "didactic_microsequence"
]);
const AUTHORING_PART_STATES = new Set([
  "planned", "partially_materialized", "materialized"
]);
const COURSE_DESIGN_RESPONSE_LIMIT_BYTES = 256 * 1024;
const COURSE_SOURCES_RESPONSE_LIMIT_BYTES = 256 * 1024;
const COURSE_ANCHORED_ANNOTATIONS_RESPONSE_LIMIT_BYTES = 256 * 1024;
const COURSE_REVIEW_PLAN_CONTRACT = "aralearn.course-review-plan.v1";
const COURSE_REVIEW_PLAN_SNAPSHOT_CONTRACT = "aralearn.course-review-plan.snapshot.v1";
const COURSE_REVIEW_PLAN_CACHE_TTL_MS = 15 * 60_000;
const COURSE_REVIEW_PLAN_CACHE_BYTE_BUDGET = 1_835_008;
const COURSE_REVIEW_PLAN_CACHE = new WeakMap();
const SOURCE_CURSOR_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/u;
const COURSE_SOURCE_ATTACHMENT_BUCKET = "course-source-pdfs";
const PERSON_AVATAR_BUCKET = "person-avatars";
const COURSE_SOURCE_DOWNLOAD_EXPIRY_SECONDS = 60;
const COURSE_SOURCE_PDF_VERIFICATION_TIMEOUT_MS = 20_000;
const COURSE_SOURCE_PDF_MAX_DELETE_CLAIMS = 8;
const INTERNAL_REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u;
const ACCOUNT_DELETION_CONFIRMATION = "EXCLUIR MINHA CONTA";
const ACCOUNT_DELETION_CONTRACT = "aralearn.account-deletion.v1";
const ACCOUNT_STORAGE_BATCH_SIZE = 100;
const ACCOUNT_MAX_COURSE_PAGES = 100;
const ACCOUNT_MAX_STORAGE_BATCHES = 100;
const PDF_HEADER = Object.freeze([0x25, 0x50, 0x44, 0x46, 0x2d]);

function first(value) {
  return Array.isArray(value) ? value[0] || null : value;
}

function exactRecord(value, fields) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === fields.size &&
    Object.keys(value).every((field) => fields.has(field));
}

function accountDeletionUnavailable() {
  return new AuthoringApiError(
    503,
    "account_deletion_unavailable",
    "Não foi possível confirmar a limpeza segura da conta."
  );
}

function accountDeletionInProgress() {
  return new AuthoringApiError(
    503,
    "account_deletion_in_progress",
    "A exclusão já começou e alguns arquivos podem ter sido removidos. " +
      "A conta pode já ter sido excluída ou ainda aguardar a etapa final; " +
      "tente novamente para confirmar ou concluir."
  );
}

function accountUuid(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(normalized)) throw accountDeletionUnavailable();
  return normalized;
}

function accountStorageObjectKey(item, prefix) {
  const rawName = typeof item?.name === "string" ? item.name.trim() : "";
  const objectKey = rawName.includes("/") ? rawName : `${prefix}${rawName}`;
  if (!rawName || objectKey === prefix || !objectKey.startsWith(prefix) ||
      objectKey.length > 2_048 || [...objectKey].some((character) => {
        const codePoint = character.codePointAt(0);
        return codePoint <= 31 || codePoint === 127;
      })) {
    throw accountDeletionUnavailable();
  }
  return objectKey;
}

function maintenanceObjectPath(value, bucket) {
  const normalized = String(value || "").trim();
  const pattern = bucket === PERSON_AVATAR_BUCKET
    ? /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/u
    : bucket === COURSE_SOURCE_ATTACHMENT_BUCKET
      ? /^[0-9a-f-]{36}\/[a-f0-9]{64}\.pdf$/u
      : bucket === COURSE_MEDIA_BUCKET ? /^[0-9a-f-]{36}\/[a-f0-9]{64}\.(?:wav|mp3)$/u : null;
  if (!pattern?.test(normalized) || normalized.length > 500) {
    throw new AuthoringApiError(
      503,
      "invalid_maintenance_state",
      "O inventário de Manutenção devolveu um objeto inválido."
    );
  }
  return normalized;
}

function accountDeletionResult(value) {
  const result = first(value);
  if (!exactRecord(result, new Set(["contract", "status"])) ||
      result.contract !== ACCOUNT_DELETION_CONTRACT || result.status !== "deleted") {
    throw accountDeletionUnavailable();
  }
  return { contract: result.contract, status: result.status };
}

function strictUuid(value) {
  return typeof value === "string" && value === value.trim().toLowerCase() &&
    UUID_PATTERN.test(value)
    ? value
    : null;
}


function positiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function nonNegativeSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validTimestamp(value, { nullable = false } = {}) {
  return nullable && value == null ||
    typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value));
}

function jsonRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function reviewPlanCacheKey(principal, courseId, explanationIds) {
  return JSON.stringify([principal?.actorId, courseId, explanationIds]);
}

function reviewPlanCacheRead(adapter, key, now) {
  const state = COURSE_REVIEW_PLAN_CACHE.get(adapter);
  if (!state || state.key !== key) return null;
  if (state.entry.expiresAt <= now) {
    COURSE_REVIEW_PLAN_CACHE.delete(adapter);
    return null;
  }
  return state.entry;
}

function reviewPlanCacheRemember(adapter, key, entry) {
  if (entry.bytes > COURSE_REVIEW_PLAN_CACHE_BYTE_BUDGET) {
    COURSE_REVIEW_PLAN_CACHE.delete(adapter);
    return;
  }
  COURSE_REVIEW_PLAN_CACHE.set(adapter, { key, entry });
}

function normalizeComponentPolicy(value, { RESOURCE_CATALOG, RESOURCE_PACKAGE_REGISTRY }) {
  const componentRefs = new Set(RESOURCE_PACKAGE_REGISTRY.listCatalog().map(
    ({ id, version }) => `${id}@${version}`
  ));
  if (!exactRecord(value, new Set([
    "catalogVersion", "availability", "allowedRefs", "excludedRefs", "preferredRefs"
  ])) || value.catalogVersion !== RESOURCE_CATALOG.catalogVersion ||
      !new Set(["all", "allow_only"]).has(value.availability)) {
    throw new AuthoringApiError(
      503,
      "component_catalog_drift",
      "A regra de componentes não corresponde ao catálogo ativo."
    );
  }
  const lists = {};
  for (const field of ["allowedRefs", "excludedRefs", "preferredRefs"]) {
    const refs = value[field];
    if (!Array.isArray(refs) || refs.length > 64 || new Set(refs).size !== refs.length ||
        refs.some((ref) => typeof ref !== "string" || !componentRefs.has(ref))) {
      throw new AuthoringApiError(
        503,
        "component_catalog_drift",
        "A regra de componentes contém referências fora do catálogo ativo."
      );
    }
    lists[field] = [...refs];
  }
  const allowed = new Set(lists.allowedRefs);
  const excluded = new Set(lists.excludedRefs);
  if (value.availability === "all" && lists.allowedRefs.length !== 0 ||
      value.availability === "allow_only" && lists.allowedRefs.length === 0 ||
      lists.allowedRefs.some((ref) => excluded.has(ref)) ||
      lists.preferredRefs.some((ref) => excluded.has(ref) ||
        value.availability === "allow_only" && !allowed.has(ref))) {
    throw new AuthoringApiError(
      503,
      "invalid_component_policy",
      "A regra efetiva de componentes é inválida."
    );
  }
  return {
    catalogVersion: value.catalogVersion,
    availability: value.availability,
    ...lists
  };
}

function courseSourceCommandSubjectId(command, courseId) {
  if (command.type === "set_bibliography_style") return courseId;
  return command.type === "save_source" || command.type === "retire_source" ||
    command.type === "remove_pdf"
    ? command.sourceId
    : command.type === "save_anchor" || command.type === "retire_anchor"
      ? command.anchorId
      : command.targetId;
}

function boundedInspectionId(value, { uuid = false } = {}) {
  const normalized = String(value || "").trim();
  return normalized && normalized.length <= 240 && (!uuid || UUID_PATTERN.test(normalized))
    ? normalized
    : null;
}

function normalizeInspectionScope(value) {
  if (!exactRecord(value, new Set(["kind", "id"]))) invalidInspectionRead();
  const kind = String(value.kind || "").trim();
  const id = value.id == null ? null : boundedInspectionId(value.id, {
    uuid: kind === "authoring_part"
  });
  if (!INSPECTION_SCOPE_KINDS.has(kind) ||
      ((kind === "course" || kind === "unassigned") !== (id === null))) {
    invalidInspectionRead();
  }
  return { kind, id };
}

function invalidInspectionRead() {
  throw new AuthoringApiError(
    503,
    "course_service_unavailable",
    "A página de inspeção do Curso é inválida."
  );
}

function normalizeInspectionPart(value) {
  if (value == null) return null;
  if (!exactRecord(value, new Set(["id", "position", "title", "state"]))) {
    invalidInspectionRead();
  }
  const id = boundedInspectionId(value.id, { uuid: true });
  const title = String(value.title || "");
  const state = String(value.state || "").trim();
  if (!id || !nonNegativeSafeInteger(value.position) || !title.trim() ||
      title.length > 300 || !AUTHORING_PART_STATES.has(state)) {
    invalidInspectionRead();
  }
  return { id, position: Number(value.position), title, state };
}

function normalizeCurriculumNode(value) {
  if (!exactRecord(value, new Set(["id", "position", "title"]))) {
    invalidInspectionRead();
  }
  const id = boundedInspectionId(value.id);
  const title = String(value.title || "");
  if (!id || !nonNegativeSafeInteger(value.position) || !title.trim() || title.length > 300) {
    invalidInspectionRead();
  }
  return { id, position: Number(value.position), title };
}

function normalizeInspectionCursor(value, expected) {
  if (!expected) {
    if (value != null) invalidInspectionRead();
    return null;
  }
  if (!exactRecord(value, new Set(["studyUnitId"]))) invalidInspectionRead();
  const studyUnitId = boundedInspectionId(value.studyUnitId);
  if (!studyUnitId) invalidInspectionRead();
  return { studyUnitId };
}

function validInspectionAnalysisIdeas(value) {
  if (!exactRecord(value, new Set(["introduced", "used", "revisited"]))) return false;
  for (const field of ["introduced", "used", "revisited"]) {
    const entries = value[field];
    if (!Array.isArray(entries) || entries.length > 64 || entries.some((entry) =>
      !exactRecord(entry, new Set(["name", "description"])) ||
      typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 2_000 ||
      typeof entry.description !== "string" || entry.description.length > 4_000)) {
      return false;
    }
  }
  return true;
}

function validInspectionPracticeEvidence(value) {
  return Array.isArray(value) && value.length <= 128 && value.every((entry) =>
    exactRecord(entry, new Set(["name", "description"])) &&
    typeof entry.name === "string" && entry.name.trim() && entry.name.length <= 2_000 &&
    typeof entry.description === "string" && entry.description.length <= 4_000);
}

function validInspectionDesignState(value) {
  if (!exactRecord(value, new Set(["application"]))) return false;
  const application = value.application;
  if (application === null) return true;
  if (!jsonRecord(application) ||
      new TextEncoder().encode(JSON.stringify(application)).byteLength > 65_536 ||
      !exactRecord(application, new Set([
        "mode", "componentRefs", "analysisIdeas",
        ...(Object.hasOwn(application, "practiceEvidence") ? ["practiceEvidence"] : [])
      ])) ||
      !new Set(["expository", "practice", "mixed"]).has(application.mode) ||
      !Array.isArray(application.componentRefs) || application.componentRefs.length > 64 ||
      application.componentRefs.some((componentRef) =>
        typeof componentRef !== "string" || !componentRef.trim() || componentRef.length > 500) ||
      !validInspectionAnalysisIdeas(application.analysisIdeas) ||
      Object.hasOwn(application, "practiceEvidence") &&
        !validInspectionPracticeEvidence(application.practiceEvidence)) return false;
  return true;
}

function normalizeInspectionPage(
  value,
  { courseId, expectedRevision, scopeKind, scopeId },
  validateCourseEntityContent
) {
  if (!exactRecord(value, INSPECTION_FIELDS) ||
      value.contract !== "aralearn.course-study-unit-inspection-page.v2" ||
      String(value.courseId || "").trim().toLowerCase() !== courseId ||
      Number(value.courseRevision) !== expectedRevision ||
      !nonNegativeSafeInteger(value.totalCount) ||
      !nonNegativeSafeInteger(value.pageBytes) || value.pageBytes > 1_750_000 ||
      typeof value.hasPrevious !== "boolean" || typeof value.hasMore !== "boolean" ||
      !Array.isArray(value.items) || value.items.length > 24 ||
      !exactRecord(value.scopeOptions, new Set([
        "authoringParts", "unassignedStudyUnitCount"
      ])) || !Array.isArray(value.scopeOptions.authoringParts) ||
      !nonNegativeSafeInteger(value.scopeOptions.unassignedStudyUnitCount)) {
    invalidInspectionRead();
  }
  const scope = normalizeInspectionScope(value.scope);
  if (scope.kind !== scopeKind || scope.id !== scopeId) invalidInspectionRead();
  const authoringParts = value.scopeOptions.authoringParts.map(normalizeInspectionPart);
  if (authoringParts.some((part, index) => part.position !== index) ||
      new Set(authoringParts.map(({ id }) => id)).size !== authoringParts.length) {
    invalidInspectionRead();
  }
  const items = value.items.map((item) => {
    const itemFields = new Set(INSPECTION_ITEM_FIELDS);
    for (const field of ["contentReview", "pendingAuthoringObservationCount", "designApplication", "designSnapshot"]) {
      if (item && Object.hasOwn(item, field)) itemFields.add(field);
    }
    if (!exactRecord(item, itemFields) || !jsonRecord(item.studyUnit) ||
        !exactRecord(item.curriculumPath, new Set([
          "module", "lesson", "didacticMicrosequence"
        ]))) {
      invalidInspectionRead();
    }
    const id = boundedInspectionId(item.studyUnit.id);
    const curriculumPath = {
      module: normalizeCurriculumNode(item.curriculumPath.module),
      lesson: normalizeCurriculumNode(item.curriculumPath.lesson),
      didacticMicrosequence: normalizeCurriculumNode(
        item.curriculumPath.didacticMicrosequence
      )
    };
    const authorship = item.authorship;
    if (!exactRecord(authorship, new Set([
      "createdOrigin", "lastRevisionOrigin", "design", ...(Object.hasOwn(authorship || {}, "interventions") ? ["interventions"] : [])
    ])) || ![null, "human", "ai", "gpt"].includes(authorship.createdOrigin) ||
        ![null, "human", "ai", "gpt"].includes(authorship.lastRevisionOrigin) ||
        !validInspectionDesignState(authorship.design)) {
      invalidInspectionRead();
    }
    if (!id || !positiveSafeInteger(item.studyUnit.position) ||
        !positiveSafeInteger(item.version) || !positiveSafeInteger(item.ordinal) ||
        !validTimestamp(item.updatedAt)) {
      invalidInspectionRead();
    }
    const studyUnitValidation = validateCourseEntityContent("study_unit", item.studyUnit);
    if (!studyUnitValidation.valid) invalidInspectionRead();
    const reviewMetadata = {};
    for (const field of ["designApplication", "designSnapshot"]) if (Object.hasOwn(item, field)) {
      if (item[field] !== null && (!jsonRecord(item[field]) ||
          new TextEncoder().encode(JSON.stringify(item[field])).byteLength > 65_536)) invalidInspectionRead();
      reviewMetadata[field] = structuredClone(item[field]);
    }
    if (Object.hasOwn(item, "contentReview")) {
      try {
        reviewMetadata.contentReview = normalizeCourseContentReviewState(item.contentReview);
      } catch {
        invalidInspectionRead();
      }
    }
    if (Object.hasOwn(item, "pendingAuthoringObservationCount")) {
      if (!nonNegativeSafeInteger(item.pendingAuthoringObservationCount)) invalidInspectionRead();
      reviewMetadata.pendingAuthoringObservationCount = item.pendingAuthoringObservationCount;
    }
    return {
      studyUnit: structuredClone(studyUnitValidation.normalized),
      ...reviewMetadata,
      version: Number(item.version),
      updatedAt: item.updatedAt,
      ordinal: Number(item.ordinal),
      curriculumPath,
      authoringPart: normalizeInspectionPart(item.authoringPart),
      authorship: { ...structuredClone(authorship), createdOrigin: normalizeEditorialOrigin(authorship.createdOrigin),
        lastRevisionOrigin: normalizeEditorialOrigin(authorship.lastRevisionOrigin),
        ...(authorship.interventions ? { interventions: normalizeEditorialInterventions(authorship.interventions) } : {}) }
    };
  });
  if (new Set(items.map(({ studyUnit }) => studyUnit.id)).size !== items.length) {
    invalidInspectionRead();
  }
  return {
    contract: value.contract,
    courseId,
    courseRevision: Number(value.courseRevision),
    scope,
    totalCount: Number(value.totalCount),
    scopeOptions: {
      authoringParts,
      unassignedStudyUnitCount: Number(value.scopeOptions.unassignedStudyUnitCount)
    },
    items,
    hasPrevious: value.hasPrevious,
    hasMore: value.hasMore,
    previousCursor: normalizeInspectionCursor(value.previousCursor, value.hasPrevious),
    nextCursor: normalizeInspectionCursor(value.nextCursor, value.hasMore),
    pageBytes: Number(value.pageBytes)
  };
}


function requiredUrl(value, label) {
  const source = String(value || "").trim().replace(/\/+$/u, "");
  if (!source) throw new Error(`${label} ausente.`);
  let parsed;
  try {
    parsed = new URL(source);
  } catch {
    throw new Error(`${label} inválida.`);
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error(`${label} inválida.`);
  }
  return source;
}

function claimText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function audienceIncludes(audience, expected) {
  return (Array.isArray(audience) ? audience : [audience])
    .some((value) => claimText(value) === expected);
}

function assertMcpClaims(claims, { issuer, resource, now = Math.floor(Date.now() / 1_000) }) {
  const clientId = strictUuid(claims?.client_id);
  const pairwiseSubject = strictUuid(claims?.sub);
  const pairwiseSessionId = strictUuid(claims?.session_id);
  const sourceSessionId = strictUuid(claims?.aralearn_session_id);
  const allowedFields = new Set([
    "aal", "aralearn_session_id", "aud", "client_id", "email", "exp", "iat",
    "is_anonymous", "iss", "nbf", "phone", "role", "scope", "session_id", "sub"
  ]);
  if (!claims || typeof claims !== "object" || Array.isArray(claims) ||
      Object.keys(claims).some((field) => !allowedFields.has(field)) ||
      claimText(claims?.iss) !== issuer || claims?.aud !== resource ||
      !clientId || !pairwiseSubject || !pairwiseSessionId || !sourceSessionId ||
      new Set([clientId, pairwiseSubject, pairwiseSessionId, sourceSessionId]).size !== 4 ||
      claims?.scope !== "offline_access" || claims?.role !== "authenticated" ||
      !new Set(["aal1", "aal2"]).has(claims?.aal) ||
      claims?.is_anonymous !== false || claims?.email !== "" || claims?.phone !== "" ||
      claims?.app_metadata != null || claims?.user_metadata != null || claims?.amr != null ||
      !Number.isSafeInteger(claims?.iat) || claims.iat > now + 30 ||
      !Number.isSafeInteger(claims?.exp) || claims.exp <= now ||
      claims.exp <= claims.iat || claims.exp - claims.iat > 7_200 ||
      (claims?.nbf != null && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now + 30))) {
    throw new AuthoringApiError(
      401,
      "invalid_oauth_token",
      "O access token não foi emitido para este recurso MCP."
    );
  }
  return { clientId, pairwiseSessionId, pairwiseSubject, sourceSessionId };
}

function normalizeMcpOAuthPrincipal(value, expectedClientId) {
  const result = first(value);
  const actorId = strictUuid(result?.actorId);
  const oauthClientId = strictUuid(result?.oauthClientId);
  if (!exactRecord(result, new Set(["contract", "actorId", "oauthClientId"])) ||
      result.contract !== "aralearn.mcp-oauth-principal.v1" ||
      !actorId || oauthClientId !== expectedClientId) {
    throw new AuthoringApiError(
      401,
      "invalid_oauth_token",
      "O access token não corresponde a uma autorização MCP ativa."
    );
  }
  return { actorId, oauthClientId };
}

function retryableStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

function databaseError(status, body, { administrative = false } = {}) {
  const code = String(body?.code || "");
  const databaseMessage = String(body?.message || "");
  // Uma chamada interna carrega a credencial administrativa do servidor, não a
  // sessão do usuário. Se o PostgREST rejeita essa credencial (401/PGRST3xx) ou o
  // papel de conexão (28000), a falha é do serviço, não uma sessão inválida do
  // usuário: vira indisponibilidade e não dispara logout no cliente.
  if (administrative && (status === 401 || code === "28000")) {
    return new AuthoringApiError(
      503,
      "course_service_unavailable",
      "O serviço de Cursos está temporariamente indisponível."
    );
  }
  if (status === 401 || code === "28000") {
    return new AuthoringApiError(401, "authentication_required", "Sessão inválida ou expirada.");
  }
  if (status === 403 || code === "42501") {
    return new AuthoringApiError(403, "not_authorized", "A operação não foi autorizada.");
  }
  if (new Set([
    "course_anchored_annotation_not_found",
    "course_anchored_annotation_target_not_found"
  ]).has(code)) {
    return new AuthoringApiError(
      404,
      code,
      code === "course_anchored_annotation_not_found"
        ? "A observação situada não existe."
        : "O alvo situado não existe neste Curso."
    );
  }
  if (code === "PT404") {
    return new AuthoringApiError(404, "PT404", "O recurso solicitado não foi encontrado.");
  }
  if (code === "PH409") {
    return new AuthoringApiError(409, "person_handle_unavailable", "Este identificador público já está em uso.");
  }
  if (code === "PD409") {
    return new AuthoringApiError(409, "course_design_research_conflict", "Resolva o conflito com a condição de pesquisa antes de aplicar a alteração.");
  }
  if (code === "PD410") {
    return new AuthoringApiError(409, "course_design_contextual_calibration_required", "Uma escolha automática ainda precisa de calibração contextual.");
  }
  if (code === "PN409") {
    return new AuthoringApiError(409, "authoring_profile_name_unavailable", "Já existe um perfil com este nome nesta conta.");
  }
  if (code === "PT409" && databaseMessage === "Esta gravação ainda compõe o estudo. Substitua ou retire suas faixas antes de remover o arquivo.") {
    return new AuthoringApiError(409, "course_audio_in_use", databaseMessage);
  }
  if (code === "23514" &&
      databaseMessage === "A tentativa do desenho pertence a outra alteração.") {
    return new AuthoringApiError(
      409,
      "course_design_recovery_mismatch",
      "A referência de recuperação pertence a outra tentativa ou Curso."
    );
  }
  if (code === "57014") {
    return new AuthoringApiError(
      503,
      "statement_timeout",
      "O banco cancelou a operação por limite de tempo; o resultado precisa ser reconciliado."
    );
  }
  if (code === "PT422") {
    const track = databaseMessage.match(/^(?:A faixa|O arquivo da faixa) ([1-9]\d*) /u)?.[1];
    if (track && databaseMessage.startsWith(`A faixa ${track} precisa de gravação antes de publicar ou compartilhar.`)) {
      return new AuthoringApiError(422, "course_audio_recording_required", `A faixa ${track} precisa de gravação. Gere ou forneça o arquivo e guarde-o no curso antes de publicar ou compartilhar.`);
    }
    if (track && databaseMessage.startsWith(`O arquivo da faixa ${track} não está disponível neste curso.`)) {
      return new AuthoringApiError(422, "course_audio_file_unavailable", `O arquivo da faixa ${track} não está disponível. Guarde uma gravação válida no curso antes de publicar ou compartilhar.`);
    }
    if (new Set([
      "O áudio necessário ao estudo não está liberado para o público. Defina a política de acesso aos arquivos antes de publicar.",
      "A política pública de arquivos ainda não permite escutar este áudio."
    ]).has(databaseMessage)) {
      return new AuthoringApiError(422, "course_audio_public_access_required", "Libere o acesso público aos arquivos de áudio necessários ao estudo antes de publicar este curso.");
    }
  }
  if (code === "40001" || code === "PT409") {
    return new AuthoringApiError(
      409,
      "stale_course_state",
      "O Curso mudou; releia o estado e tente novamente."
    );
  }
  if (code === "AR001") {
    return new AuthoringApiError(
      422,
      "account_storage_not_empty",
      "A exclusão aguarda a limpeza dos objetos privados da conta."
    );
  }
  if (code === "AR002") return new AuthoringApiError(422, "course_storage_not_empty", "A exclusão aguarda a limpeza dos áudios do Curso.");
  if (code === "23514" && databaseMessage.startsWith("A cota conjunta de 64 MiB")) {
    return new AuthoringApiError(413, "course_file_quota_exceeded", "O Curso atingiria a cota conjunta de 64 MiB de arquivos.");
  }
  if (code === "23514" &&
      databaseMessage.startsWith("A cota de 64 MiB de PDFs")) {
    return new AuthoringApiError(
      413,
      "course_source_pdf_quota_exceeded",
      "O Curso já atingiu a cota de 64 MiB de PDFs únicos."
    );
  }
  if (code === "23514" &&
      databaseMessage.startsWith("Uma revisão de Fonte aceita no máximo oito anexos PDF")) {
    return new AuthoringApiError(
      413,
      "course_source_pdf_attachment_limit",
      "Esta revisão da Fonte já possui o máximo de oito PDFs."
    );
  }
  if (code === "23514" && databaseMessage.startsWith("Identidade de inspeção incompatível")) {
    // A tentativa de inspeção já está vinculada ao parecer original: repetir com
    // outro parecer não é entrada inválida, é conflito de identidade.
    return new AuthoringApiError(
      409,
      "course_ai_inspection_identity_conflict",
      "Esta tentativa de inspeção pertence ao parecer original. Repita com a mesma referência e o mesmo parecer."
    );
  }
  if (code === "23514" && databaseMessage.startsWith("requestId reutilizado")) {
    return new AuthoringApiError(
      409,
      "request_id_conflict",
      "requestId já foi usado com outra operação ou outro conteúdo."
    );
  }
  if (status === 409 || code === "23505") {
    return new AuthoringApiError(409, "conflict", "A operação conflita com o estado existente.");
  }
  if (code === "PT413" && databaseMessage.startsWith("O comando instrucional excede o orçamento de ")) {
    // Recusa de transporte do comando instrucional: o lote permanece atômico e
    // a mensagem do banco já nomeia o orçamento e o caminho de divisão.
    return new AuthoringApiError(413, "course_command_too_large", databaseMessage);
  }
  if (status === 413 || code === "54000") {
    return new AuthoringApiError(413, "payload_too_large", "A alteração excede o limite aceito.");
  }
  if (code === "23514" && databaseMessage.startsWith("curricular_explanation_plan_required:")) {
    return new AuthoringApiError(422, "curricular_explanation_plan_required",
      "Defina o propósito e o planejamento da explicação antes de criar a microssequência ou aprovar o mapa. Preserve os planos existentes.");
  }
  if (code === "23514" &&
      databaseMessage.startsWith("A producao so pode ser organizada depois da aprovacao do mapa curricular.")) {
    return new AuthoringApiError(409, "curricular_map_not_approved",
      "A organização da produção exige o mapa curricular aprovado pela pessoa ou autonomia explícita solicitada para este curso.");
  }
  if (code === "23514" &&
      databaseMessage.startsWith("O mapa curricular precisa estar aprovado antes da materializacao.")) {
    return new AuthoringApiError(409, "curricular_map_not_approved",
      "A materialização exige o mapa curricular aprovado pela pessoa ou autonomia explícita solicitada para este curso.");
  }
  if (code === "23514" &&
      databaseMessage.startsWith("Uma dependencia curricular precisa estar produzida ou integrar o mesmo lote.")) {
    return new AuthoringApiError(409, "curricular_dependency_not_produced",
      "Há um pré-requisito curricular ainda sem unidade produzida fora deste lote. Produza essa dependência antes ou inclua as duas no mesmo pedido.");
  }
  if (code === "23514" &&
      databaseMessage.startsWith("Esta revisão de Fonte já usa") &&
      databaseMessage.includes("identidades de Âncora")) {
    return new AuthoringApiError(409, "course_source_anchor_capacity_reached", databaseMessage);
  }
  if (code === "23514" &&
      databaseMessage.startsWith("As âncoras desta revisão de Fonte somam mais de")) {
    return new AuthoringApiError(413, "course_source_anchor_budget_exceeded", databaseMessage);
  }
  if (code === "22023" && databaseMessage === "O parecer repete as seis verificações de outro alvo.") {
    return new AuthoringApiError(422, "invalid_course_learner_pass",
      "O parecer repete as seis verificações de outro alvo. Releia esta tela e justifique os julgamentos com o que ela ensina ou exige.");
  }
  if (status === 422 || code === "22023" || code === "23514") {
    return new AuthoringApiError(422, "invalid_course_command", "Os dados do Curso são inválidos.");
  }
  if (status === 429) {
    return new AuthoringApiError(429, "rate_limited", "Limite temporário excedido.");
  }
  return new AuthoringApiError(
    status >= 500 ? 503 : status || 500,
    "course_service_unavailable",
    "O serviço de Cursos não concluiu a operação."
  );
}

function actionOAuthDatabaseError(status, body, phase) {
  const code = String(body?.code || "");
  if (status === 429 || code === "P0001") {
    return new AuthoringApiError(
      429,
      "temporarily_unavailable",
      "O serviço OAuth atingiu um limite temporário."
    );
  }
  if (status >= 500 || status === 408 || code === "42501") {
    return new AuthoringApiError(
      503,
      "temporarily_unavailable",
      "O serviço OAuth está temporariamente indisponível."
    );
  }
  if (status >= 400 && status < 500) {
    const grant = phase === "grant";
    return new AuthoringApiError(
      400,
      grant ? "invalid_grant" : "invalid_request",
      grant
        ? "As credenciais ou a concessão OAuth são inválidas."
        : "A solicitação OAuth é inválida."
    );
  }
  return new AuthoringApiError(
    503,
    "temporarily_unavailable",
    "O serviço OAuth está temporariamente indisponível."
  );
}

function responseTooLarge() {
  return new AuthoringApiError(
    413,
    "course_response_too_large",
    "A resposta do serviço de Cursos excedeu o limite seguro."
  );
}

function invalidCourseSourcePdf() {
  return new AuthoringApiError(
    422,
    "invalid_course_source_pdf",
    "O objeto enviado não corresponde ao PDF declarado."
  );
}

function unavailableCourseSourcePdf() {
  return new AuthoringApiError(
    503,
    "course_storage_unavailable",
    "O Storage não permitiu verificar o PDF enviado."
  );
}

function uncertainCourseSourcePdfWrite() {
  return new AuthoringApiError(
    409,
    "course_source_pdf_write_uncertain",
    "A ingestão pode ter sido concluída, mas não foi possível confirmar com segurança " +
      "o PDF e a Fonte solicitados."
  );
}

function courseAnchoredAnnotationsResponseFailure(error) {
  if (error instanceof AuthoringApiError && new Set([
    "payload_too_large", "course_response_too_large"
  ]).has(error.code)) {
    return new AuthoringApiError(
      413,
      "course_anchored_annotations_response_too_large",
      "A resposta de observações excedeu 256 KiB. Use uma página menor."
    );
  }
  return error;
}


function normalizeCourseAuthoringAnalyticsInputValue(callback) {
  try {
    return callback();
  } catch (error) {
    if (error instanceof CourseAuthoringAnalyticsError || error instanceof CourseAuthoringBasisError) {
      throw new AuthoringApiError(422, error.code, error.message);
    }
    throw error;
  }
}

function normalizeCourseAuthoringAnalyticsDatabaseValue(callback) {
  try {
    return callback();
  } catch (error) {
    if (error instanceof CourseAuthoringAnalyticsError || error instanceof CourseAuthoringBasisError || error instanceof CourseSourcesError || error instanceof TypeError) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O serviço devolveu uma leitura de autoria inválida."
      );
    }
    throw error;
  }
}

async function readBoundedResponseText(response, limitBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > limitBytes) {
    await response.body?.cancel?.().catch(() => undefined);
    throw responseTooLarge();
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > limitBytes) throw responseTooLarge();
    return new TextDecoder().decode(bytes);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let source = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > limitBytes) {
        await reader.cancel().catch(() => undefined);
        throw responseTooLarge();
      }
      source += decoder.decode(value, { stream: true });
    }
    return source + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

async function readBoundedResponseBytes(response, limitBytes) {
  const declaredHeader = response.headers.get("content-length");
  const declared = declaredHeader === null ? null : Number(declaredHeader);
  if (declared !== null && (!Number.isSafeInteger(declared) || declared < 0 ||
      declared > limitBytes)) {
    await response.body?.cancel?.().catch(() => undefined);
    throw invalidCourseSourcePdf();
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > limitBytes) throw invalidCourseSourcePdf();
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > limitBytes) {
        await reader.cancel().catch(() => undefined);
        throw invalidCourseSourcePdf();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function validPdfHeader(bytes) {
  return bytes.byteLength >= PDF_HEADER.length &&
    PDF_HEADER.every((value, index) => bytes[index] === value);
}

function validPdfStructure(bytes) {
  if (!validPdfHeader(bytes)) return false;
  const source = new TextDecoder("latin1").decode(bytes);
  return /(?:^|\s)\d+\s+\d+\s+obj(?:\s|<)/u.test(source) &&
    /(?:^|\s)endobj(?:\s|$)/u.test(source) &&
    /(?:^|\s)startxref\s+\d+\s+%%EOF\s*$/u.test(source);
}

function courseSourcePdfBytes(value) {
  let bytes;
  try {
    if (value instanceof Uint8Array) {
      bytes = new Uint8Array(value);
    } else if (value instanceof ArrayBuffer) {
      bytes = new Uint8Array(value.slice(0));
    }
  } catch {
    throw invalidCourseSourcePdf();
  }
  if (bytes === undefined) {
    throw invalidCourseSourcePdf();
  }
  if (bytes.byteLength < 1 || bytes.byteLength > COURSE_SOURCE_PDF_MAX_BYTES ||
      !validPdfStructure(bytes)) {
    throw invalidCourseSourcePdf();
  }
  return bytes;
}

function courseSourcePdfAttachmentBinaryEquals(left, right) {
  return left?.contentHash === right?.contentHash &&
    left?.byteSize === right?.byteSize &&
    left?.mediaType === right?.mediaType;
}

function courseSourcePdfAttachmentEquals(left, right) {
  return courseSourcePdfAttachmentBinaryEquals(left, right) &&
    left?.storagePath === right?.storagePath;
}

function courseSourcePdfUploadConflict(status, body) {
  if (status !== 400 && status !== 409) return false;
  const description = [body?.statusCode, body?.error, body?.code, body?.message]
    .map((value) => String(value || ""))
    .join(" ")
    .toLowerCase();
  return /duplicate|already exists|resource already exists/u.test(description);
}

function deterministicCourseSourceUuid(hash) {
  const normalized = `${hash.slice(0, 12)}5${hash.slice(13, 16)}` +
    `${((Number.parseInt(hash[16], 16) & 0x3) | 0x8).toString(16)}${hash.slice(17, 32)}`;
  return [
    normalized.slice(0, 8),
    normalized.slice(8, 12),
    normalized.slice(12, 16),
    normalized.slice(16, 20),
    normalized.slice(20, 32)
  ].join("-");
}

async function sha256Hex(bytes) {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return [...digest]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

async function normalizedCourseSourcePdfIngestionIdentity({
  courseId,
  expectedCourseRevision,
  requestId,
  sourceIntent,
  fileIdentity
}) {
  const normalizedFileIdentity = (() => {
    if (!fileIdentity || typeof fileIdentity !== "object" || Array.isArray(fileIdentity)) {
      throw invalidCourseSourcePdf();
    }
    const fileId = typeof fileIdentity.fileId === "string" ? fileIdentity.fileId.trim() : "";
    const fileName = fileIdentity.fileName == null
      ? null
      : typeof fileIdentity.fileName === "string" ? fileIdentity.fileName.trim() : "";
    const mediaType = fileIdentity.mediaType == null
      ? null
      : typeof fileIdentity.mediaType === "string"
        ? fileIdentity.mediaType.trim().toLowerCase()
        : "";
    if (!fileId || fileId.length > 240 || fileName === "" ||
        fileName !== null && fileName.length > 500 ||
        mediaType !== null && mediaType !== COURSE_SOURCE_PDF_MEDIA_TYPE ||
        /\p{Cc}/u.test(fileId) || fileName !== null && /\p{Cc}/u.test(fileName)) {
      throw invalidCourseSourcePdf();
    }
    return { fileId, fileName, mediaType };
  })();
  const request = normalizeCourseSourcesInputValue(() =>
    normalizeCourseSourcePdfIngestionRequest({
      courseId,
      expectedCourseRevision,
      requestId,
      sourceIntent
    })
  );
  if (request.sourceIntent.mode !== "save" || request.sourceIntent.sourceId !== null) {
    return { ...request, fileIdentity: normalizedFileIdentity };
  }
  const identityHash = await sha256Hex(new TextEncoder().encode(
    `aralearn.course-source-pdf-ingestion.v1\0${request.courseId}\0${request.requestId}`
  ));
  return {
    ...request,
    fileIdentity: normalizedFileIdentity,
    sourceIntent: normalizeCourseSourcesInputValue(() =>
      normalizeCourseSourcePdfSourceIntent({
        ...request.sourceIntent,
        sourceId: deterministicCourseSourceUuid(identityHash)
      })
    )
  };
}

function withDeepLink(value, publicAppUrl, section = "planning") {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const result = structuredClone(value);
  const attach = (course) => {
    const courseId = String(course?.courseId || "").trim();
    return courseId
      ? {
          ...course,
          deepLink: `${publicAppUrl}/#/authoring/courses/${courseId}?section=${section}`
        }
      : course;
  };
  if (Array.isArray(result.items)) result.items = result.items.map(attach);
  if (result.course && typeof result.course === "object") result.course = attach(result.course);
  if (result.courseId) return attach(result);
  return result;
}

function withInspectionDeepLinks(value, publicAppUrl) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !Array.isArray(value.items)) return value;
  const result = structuredClone(value);
  result.items = result.items.map((item) => {
    const studyUnitId = String(item?.studyUnit?.id || "").trim();
    if (!studyUnitId) return item;
    return {
      ...item,
      deepLink: `${publicAppUrl}/#/authoring/courses/${result.courseId}` +
        `?section=content&studyUnitId=${encodeURIComponent(studyUnitId)}`
    };
  });
  return result;
}


function normalizeCourseDesignDatabaseValue(normalize) {
  try {
    return normalize();
  } catch (error) {
    if (!(error instanceof CourseDesignParametersError)) throw error;
    throw new AuthoringApiError(
      503,
      "course_service_unavailable",
      "O serviço devolveu um contrato de parâmetros inválido."
    );
  }
}

function normalizeProfileValue(normalize, { database = false } = {}) {
  try { return normalize(); }
  catch (error) {
    if (!(error instanceof AuthoringProfilesError) && !(error instanceof CourseDesignParametersError) &&
        !(error instanceof AuthoringProcessPreferencesError)) throw error;
    throw new AuthoringApiError(database ? 503 : 422,
      database ? "course_service_unavailable" : error.code,
      database ? "O serviço devolveu um contrato de perfil inválido." : error.message);
  }
}

function normalizeCourseDesignInputValue(normalize) {
  try {
    return normalize();
  } catch (error) {
    if (!(error instanceof CourseDesignParametersError)) throw error;
    throw new AuthoringApiError(422, error.code, error.message, error.details);
  }
}

function normalizeCourseSourcesDatabaseValue(normalize) {
  try {
    return normalize();
  } catch (error) {
    if (!(error instanceof CourseSourcesError)) throw error;
    throw new AuthoringApiError(
      503,
      "course_service_unavailable",
      "O serviço devolveu dados de Fontes inválidos."
    );
  }
}

function normalizeCourseSourcesInputValue(normalize) {
  try {
    return normalize();
  } catch (error) {
    if (!(error instanceof CourseSourcesError)) throw error;
    throw new AuthoringApiError(422, error.code, error.message, error.details);
  }
}

function normalizeCourseAnchoredAnnotationsDatabaseValue(normalize) {
  try {
    return normalize();
  } catch (error) {
    if (!(error instanceof CourseAnchoredAnnotationsError)) throw error;
    throw new AuthoringApiError(
      503,
      "course_service_unavailable",
      "O serviço devolveu dados de Observações inválidos."
    );
  }
}

function normalizeCourseAnchoredAnnotationsInputValue(normalize) {
  try {
    return normalize();
  } catch (error) {
    if (!(error instanceof CourseAnchoredAnnotationsError)) throw error;
    throw new AuthoringApiError(422, error.code, error.message, error.details);
  }
}

function validateComponentCatalogProjection(value, { RESOURCE_CATALOG, RESOURCE_PACKAGE_REGISTRY }) {
  const componentCatalogOptions = COURSE_COMPONENT_CATALOG.options;
  const catalog = value?.componentCatalog;
  const options = Array.isArray(catalog?.options) ? catalog.options : [];
  const validOptions = options.length === componentCatalogOptions.length &&
    options.every((option, index) => {
      const expected = componentCatalogOptions[index];
      if (!exactRecord(option, new Set(["ref", "label", "purpose", "authoringEligibility"])) ||
          option.ref !== expected.ref || option.label !== expected.label ||
          option.purpose !== expected.purpose || option.authoringEligibility !== expected.authoringEligibility) return false;
      return true;
    });
  if (!jsonRecord(value) || !exactRecord(catalog, new Set(["version", "schemaFingerprint", "options"])) ||
      catalog.version !== RESOURCE_CATALOG.catalogVersion ||
      catalog.schemaFingerprint !== COURSE_COMPONENT_CATALOG.schemaFingerprint ||
      !validOptions) {
    throw new AuthoringApiError(
      503,
      "component_catalog_drift",
      "O catálogo aplicado ao Curso não corresponde ao catálogo ativo."
    );
  }
  const normalized = normalizeCourseDesignDatabaseValue(() => normalizeCourseDesignRead(value));
  const policies = [
    normalized.componentPolicy?.localAssignment?.policy,
    normalized.componentPolicy?.effectiveAssignment?.policy
  ].filter(Boolean);
  if (!policies.length) {
    throw new AuthoringApiError(
      503,
      "course_service_unavailable",
      "A leitura não contém regra efetiva de componentes."
    );
  }
  policies.forEach((policy) => normalizeComponentPolicy(
    policy,
    { RESOURCE_CATALOG, RESOURCE_PACKAGE_REGISTRY }
  ));
  if (new TextEncoder().encode(JSON.stringify(normalized)).byteLength >
      COURSE_DESIGN_RESPONSE_LIMIT_BYTES) {
    throw responseTooLarge();
  }
  return normalized;
}

function authoringChannel(principal) {
  if (principal?.authenticationKind === "application") return "application";
  if (new Set(["oauth", "action"]).has(principal?.authenticationKind)) return "mcp";
  throw new AuthoringApiError(401, "authentication_required", "A origem da Autoria é inválida.");
}

function storageObjectPath(value) {
  return String(value || "").split("/").map(encodeURIComponent).join("/");
}

function signedStorageUrl(baseUrl, value, { download = false, expectedPath = null } = {}) {
  const raw = String(value || "").trim();
  if (!raw) {
    throw new AuthoringApiError(
      503,
      "course_storage_unavailable",
      "O Storage não devolveu uma URL assinada."
    );
  }
  const url = new URL(raw.startsWith("http") ? raw : `${baseUrl}${raw}`);
  if (download) url.searchParams.set("download", "");
  if (!url.searchParams.has("token") || url.origin !== new URL(baseUrl).origin ||
      url.username || url.password || url.hash ||
      expectedPath !== null && url.pathname !== expectedPath) {
    throw new AuthoringApiError(
      503,
      "course_storage_unavailable",
      "O Storage não devolveu uma URL assinada válida."
    );
  }
  return url.toString();
}

function anchoredAnnotationChannel(principal) {
  if (principal?.authenticationKind === "application") return "authoring_interface";
  if (principal?.authenticationKind === "oauth" ||
      principal?.authenticationKind === "action") return "authoring_chat";
  throw new AuthoringApiError(401, "authentication_required", "O canal da observação é inválido.");
}


export class CourseSupabaseAdapter {
  /**
   * @param {{
   *   supabaseUrl?: string,
   *   publicSupabaseUrl?: string,
   *   oauthIssuer?: string,
   *   serverApiKey?: string,
   *   publishableKey?: string,
   *   publicAppUrl?: string,
   *   fetchImpl?: typeof globalThis.fetch,
   *   oauthJwtVerifier?: {verify(token: string, options?: {deadlineAt?: number|null}): Promise<object>},
   *   attempts?: number,
   *   requestTimeoutMs?: number,
   *   responseLimitBytes?: number
   * }} [options]
   */
  constructor({
    supabaseUrl,
    publicSupabaseUrl = supabaseUrl,
    oauthIssuer = "",
    serverApiKey,
    publishableKey,
    publicAppUrl,
    fetchImpl = globalThis.fetch,
    oauthJwtVerifier = null,
    attempts = 3,
    requestTimeoutMs = 8_000,
    responseLimitBytes = DEFAULT_RESPONSE_LIMIT_BYTES
  } = {}) {
    this.supabaseUrl = requiredUrl(supabaseUrl, "SUPABASE_URL");
    this.publicSupabaseUrl = requiredUrl(publicSupabaseUrl, "URL pública do Supabase");
    this.oauthIssuer = requiredUrl(oauthIssuer || `${this.supabaseUrl}/auth/v1`, "Issuer OAuth");
    this.serverApiKey = String(serverApiKey || "").trim();
    this.publishableKey = String(publishableKey || "").trim();
    this.publicAppUrl = requiredUrl(publicAppUrl, "URL pública do AraLearn");
    this.fetchImpl = fetchImpl;
    this.oauthJwtVerifier = oauthJwtVerifier || new SupabaseOAuthJwtVerifier({
      // No ambiente local, o issuer público aponta ao host do navegador e não
      // é alcançável de dentro do contêiner Edge. A chave vem da mesma instância
      // confiável usada pelo adapter; as claims continuam confrontadas abaixo
      // contra o issuer público exato anunciado ao cliente.
      issuer: `${this.supabaseUrl}/auth/v1`,
      fetchImpl,
      requestTimeoutMs
    });
    this.attempts = attempts;
    this.requestTimeoutMs = requestTimeoutMs;
    this.responseLimitBytes = Number(responseLimitBytes);
    if (!this.serverApiKey) throw new Error("A chave administrativa do Supabase está ausente.");
    if (!this.publishableKey) throw new Error("A chave pública do Supabase está ausente.");
    if (!Number.isSafeInteger(this.responseLimitBytes) || this.responseLimitBytes < 1) {
      throw new TypeError("O limite de resposta do serviço de Cursos é inválido.");
    }
  }

  async #request(url, init, {
    retry = true,
    deadlineAt = null,
    timeoutMs = this.requestTimeoutMs,
    responseLimitBytes = this.responseLimitBytes,
    errorDomain = "course",
    dependencyRpc = null
  } = {}) {
    const oauthRequest = errorDomain === "oauth_request" || errorDomain === "oauth_grant";
    const administrative = errorDomain === "course_admin";
    const requestedAt = Date.now();
    let fetchesStarted = 0;
    let lastError = null;
    for (let attempt = 1; attempt <= this.attempts; attempt += 1) {
      const remaining = deadlineAt == null ? timeoutMs : deadlineAt - Date.now();
      // Diagnóstico fechado da dependência: anexado à própria exceção (nunca a
      // estado do adapter, compartilhado entre requisições concorrentes) e só
      // quando a chamada veio de `rpc()`. `attemptsStarted` conta fetches
      // realmente iniciados (0 = a dependência nem iniciou); `elapsedMs` mede o
      // total desta chamada de #request, não o tempo de cada tentativa.
      const decorate = (error, reason, remainingNow = null) => {
        if (dependencyRpc === null) return error;
        return withDependencyDiagnostic(error, {
          rpc: dependencyRpc,
          reason,
          attemptsStarted: fetchesStarted,
          attemptsAllowed: this.attempts,
          elapsedMs: Math.max(0, Date.now() - requestedAt),
          remainingMs: remainingNow === null ? null : Math.max(0, remainingNow)
        });
      };
      if (remaining <= 0) {
        throw decorate(
          oauthRequest
            ? new AuthoringApiError(
                503,
                "temporarily_unavailable",
                "O serviço OAuth está temporariamente indisponível."
              )
            : new AuthoringApiError(503, "service_timeout", "O prazo da operação terminou."),
          "deadline_exhausted",
          remaining
        );
      }
      const controller = new AbortController();
      // O limite agendado decide o motivo do abort: quando `remaining` é menor que
      // o timeout da tentativa, quem estourou foi o orçamento global, não a
      // tentativa individual.
      const budgetBound = remaining < timeoutMs;
      const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(timeoutMs, remaining)));
      try {
        fetchesStarted += 1;
        const response = await this.fetchImpl(url, { ...init, signal: controller.signal });
        // Uma restrição de franquia não se resolve repetindo a requisição nem
        // renovando credenciais. Interrompa antes de ler o corpo do provedor:
        // ele pode não ser JSON, ser extenso ou conter detalhes administrativos.
        if (response.status === 402) {
          await response.body?.cancel().catch(() => {});
          throw new AuthoringApiError(402, "course_service_restricted",
            "O serviço está restrito por limite de uso. Aguarde a liberação para retomar.");
        }
        const source = await readBoundedResponseText(response, responseLimitBytes);
        let body = null;
        try {
          body = source ? JSON.parse(source) : null;
        } catch {
          body = source;
        }
        if (response.ok) return body;
        const error = errorDomain === "oauth_request"
          ? actionOAuthDatabaseError(response.status, body, "request")
          : errorDomain === "oauth_grant"
            ? actionOAuthDatabaseError(response.status, body, "grant")
            : databaseError(response.status, body, { administrative });
        lastError = error;
        if (!retry || !retryableStatus(error.status) || attempt === this.attempts) throw error;
      } catch (error) {
        const normalized = controller.signal.aborted
          ? oauthRequest
            ? new AuthoringApiError(
                503,
                "temporarily_unavailable",
                "O serviço OAuth está temporariamente indisponível."
              )
            : new AuthoringApiError(503, "service_timeout", "O serviço não respondeu a tempo.")
          : error instanceof AuthoringApiError
            ? error
            : new AuthoringApiError(
                503,
                oauthRequest ? "temporarily_unavailable" : "course_service_unavailable",
                oauthRequest
                  ? "O serviço OAuth está temporariamente indisponível."
                  : "Não foi possível alcançar o serviço."
              );
        lastError = normalized;
        if (!retry || !new Set([
          "service_timeout", "course_service_unavailable", "temporarily_unavailable"
        ]).has(normalized.code) ||
            attempt === this.attempts) {
          throw decorate(
            normalized,
            controller.signal.aborted
              ? (budgetBound ? "budget_abort" : "attempt_abort")
              : "attempt_error",
            deadlineAt == null ? null : Math.max(0, deadlineAt - Date.now())
          );
        }
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 100));
    }
    throw lastError;
  }

  async #verifyCourseSourcePdf(attachment, {
    deadlineAt = null,
    requireStructure = false
  } = {}) {
    const remaining = deadlineAt == null
      ? COURSE_SOURCE_PDF_VERIFICATION_TIMEOUT_MS
      : deadlineAt - Date.now();
    if (remaining <= 0) {
      throw new AuthoringApiError(503, "service_timeout", "O prazo da operação terminou.");
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(1, Math.min(COURSE_SOURCE_PDF_VERIFICATION_TIMEOUT_MS, remaining))
    );
    try {
      const response = await this.fetchImpl(
        `${this.supabaseUrl}/storage/v1/object/authenticated/` +
          `${COURSE_SOURCE_ATTACHMENT_BUCKET}/${storageObjectPath(attachment.storagePath)}`,
        {
          method: "GET",
          headers: {
            ...supabaseServerHeaders(this.serverApiKey, { contentType: false }),
            "Cache-Control": "no-store"
          },
          cache: "no-store",
          signal: controller.signal
        }
      );
      if (!response.ok) {
        await response.body?.cancel?.().catch(() => undefined);
        if (response.status === 400 || response.status === 404) {
          throw invalidCourseSourcePdf();
        }
        throw unavailableCourseSourcePdf();
      }
      const bytes = await readBoundedResponseBytes(response, COURSE_SOURCE_PDF_MAX_BYTES);
      if (bytes.byteLength !== attachment.byteSize ||
          (requireStructure ? !validPdfStructure(bytes) : !validPdfHeader(bytes)) ||
          await sha256Hex(bytes) !== attachment.contentHash) {
        throw invalidCourseSourcePdf();
      }
    } catch (error) {
      if (error instanceof AuthoringApiError) throw error;
      throw unavailableCourseSourcePdf();
    } finally {
      clearTimeout(timer);
    }
  }

  async #prepareCourseSourcePdfIngestion({
    principal,
    courseId,
    expectedCourseRevision,
    requestId,
    sourceIntent,
    attachment,
    deadlineAt
  }) {
    const raw = first(await this.rpc("prepare_course_source_pdf_ingestion_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_revision: expectedCourseRevision,
      p_source_intent: sourceIntent,
      p_content_hash: attachment.contentHash,
      p_byte_size: attachment.byteSize,
      p_media_type: attachment.mediaType,
      p_request_id: requestId
    }, {
      deadlineAt,
      responseLimitBytes: 32 * 1024
    }));
    const preparation = normalizeCourseSourcesDatabaseValue(() =>
      normalizeCourseSourcePdfIngestionPreparation(raw)
    );
    const expectedSourceRevision = sourceIntent.mode === "existing"
      ? sourceIntent.sourceRevision
      : sourceIntent.expectedSourceRevision + 1;
    if (preparation.courseId !== courseId ||
        preparation.courseRevision !== expectedCourseRevision ||
        preparation.requestId !== requestId ||
        preparation.sourceId !== sourceIntent.sourceId ||
        preparation.sourceRevision !== expectedSourceRevision ||
        preparation.attachment.contentHash !== attachment.contentHash ||
        preparation.attachment.byteSize !== attachment.byteSize ||
        preparation.attachment.mediaType !== attachment.mediaType ||
        !preparation.alreadyLinked &&
          preparation.attachment.storagePath !== attachment.storagePath) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A preparação do PDF não corresponde à Fonte solicitada."
      );
    }
    return preparation;
  }

  async #uploadCourseFile(attachment, bytes, { deadlineAt = null, bucket = COURSE_SOURCE_ATTACHMENT_BUCKET } = {}) {
    const unavailable = bucket === COURSE_MEDIA_BUCKET
      ? () => new AuthoringApiError(503, "course_media_unavailable", "Não foi possível confirmar o envio do áudio; retome o mesmo pedido.")
      : unavailableCourseSourcePdf;
    const remaining = deadlineAt == null ? this.requestTimeoutMs : deadlineAt - Date.now();
    if (remaining <= 0) return "uncertain";
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(1, Math.min(this.requestTimeoutMs, remaining))
    );
    try {
      const response = await this.fetchImpl(
        `${this.supabaseUrl}/storage/v1/object/${bucket}/` +
          storageObjectPath(attachment.storagePath),
        {
          method: "POST",
          headers: {
            ...supabaseServerHeaders(this.serverApiKey, { contentType: false }),
            "Content-Type": attachment.mediaType,
            "Cache-Control": "no-store",
            "x-upsert": "false"
          },
          body: bytes,
          redirect: "error",
          signal: controller.signal
        }
      );
      const source = await readBoundedResponseText(response, 32 * 1024);
      let body = null;
      try {
        body = source ? JSON.parse(source) : null;
      } catch {
        body = source;
      }
      if (response.ok) return "created";
      if (courseSourcePdfUploadConflict(response.status, body)) return "conflict";
      if (retryableStatus(response.status)) return "uncertain";
      throw unavailable();
    } catch (error) {
      if (controller.signal.aborted || !(error instanceof AuthoringApiError)) {
        return "uncertain";
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async #finalizeCourseSourcePdfIngestion({
    principal,
    courseId,
    expectedCourseRevision,
    requestId,
    sourceIntent,
    attachment,
    fileIdentity,
    deadlineAt
  }) {
    const raw = first(await this.rpc("ingest_course_source_pdf_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_revision: expectedCourseRevision,
      p_source_intent: sourceIntent,
      p_attachment: attachment,
      p_file_identity: fileIdentity,
      p_channel: authoringChannel(principal),
      p_request_id: requestId
    }, {
      deadlineAt,
      timeoutMs: 40_000,
      responseLimitBytes: COURSE_SOURCES_RESPONSE_LIMIT_BYTES
    }));
    return await this.#confirmedCourseSourcePdfIngestion(raw, {
      courseId,
      expectedCourseRevision,
      requestId,
      sourceIntent,
      attachment,
      deadlineAt
    });
  }

  async #confirmedCourseSourcePdfIngestion(raw, {
    courseId,
    expectedCourseRevision,
    requestId,
    sourceIntent,
    attachment = null,
    deadlineAt
  }) {
    // Chegar aqui significa que a transação devolveu um resultado ou receipt:
    // qualquer falha posterior deixa o commit potencialmente durável. Nunca a
    // apresente como erro repetível, pois uma nova chamada usaria outra chave
    // idempotente e poderia criar uma Fonte duplicada.
    try {
      const result = normalizeCourseSourcesDatabaseValue(() =>
        normalizeCourseSourcePdfIngestion(raw)
      );
      const expectedSourceRevision = sourceIntent.mode === "existing"
        ? sourceIntent.sourceRevision
        : sourceIntent.expectedSourceRevision + 1;
      // A Fonte e o vínculo PDF são finalizados na mesma transação e avançam a
      // revisão do Curso uma única vez. `bibliographyChanged` descreve parte
      // dessa mudança; não é um segundo incremento independente.
      const expectedResultRevision = expectedCourseRevision +
        Number(result.changed);
      if (result.courseId !== courseId || result.requestId !== requestId ||
          result.courseRevision !== expectedResultRevision ||
          result.source.sourceId !== sourceIntent.sourceId ||
          result.source.sourceRevision !== expectedSourceRevision ||
          attachment !== null && !courseSourcePdfAttachmentEquals(result.attachment, attachment) &&
            !(result.idempotent && courseSourcePdfAttachmentBinaryEquals(
              result.attachment,
              attachment
            ))) {
        throw uncertainCourseSourcePdfWrite();
      }
      await this.#verifyCourseSourcePdf(result.attachment, {
        deadlineAt,
        requireStructure: true
      });
      return result;
    } catch (error) {
      if (error instanceof AuthoringApiError &&
          error.code === "course_source_pdf_write_uncertain") {
        throw error;
      }
      throw uncertainCourseSourcePdfWrite();
    }
  }

  async getCourseSourcePdfIngestionReceipt({
    principal,
    courseId,
    expectedCourseRevision,
    requestId,
    sourceIntent,
    fileIdentity,
    deadlineAt = null
  }) {
    const request = await normalizedCourseSourcePdfIngestionIdentity({
      courseId,
      expectedCourseRevision,
      requestId,
      sourceIntent,
      fileIdentity
    });
    const raw = first(await this.rpc(
      "get_course_source_pdf_ingestion_receipt_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_course_id: request.courseId,
        p_expected_revision: request.expectedCourseRevision,
        p_source_intent: request.sourceIntent,
        p_file_identity: request.fileIdentity,
        p_channel: authoringChannel(principal),
        p_request_id: request.requestId
      },
      { deadlineAt, responseLimitBytes: COURSE_SOURCES_RESPONSE_LIMIT_BYTES }
    ));
    if (raw === null) return null;
    return await this.#confirmedCourseSourcePdfIngestion(raw, {
      courseId: request.courseId,
      expectedCourseRevision: request.expectedCourseRevision,
      requestId: request.requestId,
      sourceIntent: request.sourceIntent,
      deadlineAt
    });
  }

  async #cancelCourseSourcePdfIngestion({
    principal,
    courseId,
    requestId,
    storagePath,
    deadlineAt
  }) {
    const result = first(await this.rpc("cancel_course_source_pdf_ingestion_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_storage_path: storagePath,
      p_request_id: requestId
    }, { deadlineAt, responseLimitBytes: 4 * 1024 }));
    if (typeof result !== "boolean") {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O serviço não confirmou o cancelamento da ingestão de PDF."
      );
    }
    return result;
  }


  async #deleteAccountWithJwt(accessToken, confirmation, { deadlineAt = null } = {}) {
    const result = await this.#request(
      `${this.supabaseUrl}/rest/v1/rpc/delete_my_account_v1`,
      {
        method: "POST",
        headers: {
          apikey: this.publishableKey,
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ p_confirmation: confirmation })
      },
      { deadlineAt, timeoutMs: 60_000, responseLimitBytes: 32 * 1024 }
    );
    return accountDeletionResult(result);
  }

  async #ownedCourseIdsForAccount(principal, { deadlineAt = null } = {}) {
    const courseIds = [];
    const seen = new Set();
    let cursor = null;
    for (let pageIndex = 0; pageIndex < ACCOUNT_MAX_COURSE_PAGES; pageIndex += 1) {
      const page = await this.listCourses({
        principal,
        limit: 50,
        beforeUpdatedAt: cursor?.beforeUpdatedAt ?? null,
        beforeId: cursor?.beforeId ?? null,
        deadlineAt
      });
      if (!exactRecord(page, new Set(["contract", "items", "hasMore", "nextCursor"])) ||
          page.contract !== "aralearn.course-list.v1" || !Array.isArray(page.items) ||
          page.items.length > 50 || typeof page.hasMore !== "boolean" ||
          (page.hasMore ? page.nextCursor == null : page.nextCursor !== null)) {
        throw accountDeletionUnavailable();
      }
      for (const item of page.items) {
        const courseId = accountUuid(item?.courseId);
        if (seen.has(courseId)) throw accountDeletionUnavailable();
        seen.add(courseId);
        courseIds.push(courseId);
      }
      if (!page.hasMore) return courseIds;
      if (!exactRecord(page.nextCursor, new Set(["beforeUpdatedAt", "beforeId"]))) {
        throw accountDeletionUnavailable();
      }
      const beforeUpdatedAt = String(page.nextCursor.beforeUpdatedAt || "").trim();
      const beforeId = accountUuid(page.nextCursor.beforeId);
      if (!beforeUpdatedAt || !Number.isFinite(Date.parse(beforeUpdatedAt))) {
        throw accountDeletionUnavailable();
      }
      cursor = { beforeUpdatedAt, beforeId };
    }
    throw accountDeletionUnavailable();
  }

  async #deleteAccountStoragePrefix(bucket, prefix, { deadlineAt = null } = {}) {
    for (let batch = 0; batch < ACCOUNT_MAX_STORAGE_BATCHES; batch += 1) {
      const items = await this.#request(
        `${this.supabaseUrl}/storage/v1/object/list/${bucket}`,
        {
          method: "POST",
          headers: supabaseServerHeaders(this.serverApiKey),
          body: JSON.stringify({
            prefix,
            limit: ACCOUNT_STORAGE_BATCH_SIZE,
            offset: 0,
            sortBy: { column: "name", order: "asc" }
          })
        },
        { errorDomain: "course_admin", deadlineAt, responseLimitBytes: 128 * 1024 }
      );
      if (!Array.isArray(items) || items.length > ACCOUNT_STORAGE_BATCH_SIZE) {
        throw accountDeletionUnavailable();
      }
      if (items.length === 0) return;
      const objectKeys = items.map((item) => accountStorageObjectKey(item, prefix));
      if (new Set(objectKeys).size !== objectKeys.length) {
        throw accountDeletionUnavailable();
      }
      await this.#request(
        `${this.supabaseUrl}/storage/v1/object/${bucket}`,
        {
          method: "DELETE",
          headers: supabaseServerHeaders(this.serverApiKey),
          body: JSON.stringify({ prefixes: objectKeys })
        },
        { errorDomain: "course_admin", deadlineAt, responseLimitBytes: 128 * 1024 }
      );
      if (items.length < ACCOUNT_STORAGE_BATCH_SIZE) return;
    }
    throw accountDeletionUnavailable();
  }

  async #deleteMaintenanceObject(bucket, objectPath, { deadlineAt = null } = {}) {
    const normalizedPath = maintenanceObjectPath(objectPath, bucket);
    await this.#request(
      `${this.supabaseUrl}/storage/v1/object/${bucket}`,
      {
        method: "DELETE",
        headers: supabaseServerHeaders(this.serverApiKey),
        body: JSON.stringify({ prefixes: [normalizedPath] })
      },
      { errorDomain: "course_admin", deadlineAt, responseLimitBytes: 128 * 1024 }
    );
  }

  async #deleteRemovedCourseSourcePdf({
    principal,
    courseId,
    requestId,
    deadlineAt = null
  }) {
    const claimed = first(await this.rpc(
      "claim_course_source_pdf_delete_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_request_id: requestId
      },
      { deadlineAt, responseLimitBytes: 4 * 1024 }
    ));
    if (claimed === null) return;
    if (!exactRecord(claimed, new Set(["storagePath"]))) {
      throw unavailableCourseSourcePdf();
    }
    const storagePath = maintenanceObjectPath(
      claimed.storagePath,
      COURSE_SOURCE_ATTACHMENT_BUCKET
    );
    await this.#deleteMaintenanceObject(
      COURSE_SOURCE_ATTACHMENT_BUCKET,
      storagePath,
      { deadlineAt }
    );
    const completed = first(await this.rpc(
      "complete_course_source_pdf_delete_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_request_id: requestId,
        p_storage_path: storagePath
      },
      { deadlineAt, responseLimitBytes: 4 * 1024 }
    ));
    if (completed !== true) throw unavailableCourseSourcePdf();
  }

  async resumeCourseSourcePdfDeletes({
    principal,
    courseId,
    sourceId,
    deadlineAt = null
  }) {
    let deleted = 0;
    for (let claimIndex = 0;
      claimIndex <= COURSE_SOURCE_PDF_MAX_DELETE_CLAIMS;
      claimIndex += 1) {
      const claimed = first(await this.rpc(
        sourceId == null ? "claim_pending_course_pdf_delete_for_actor_v1" :
          "claim_pending_course_source_pdf_delete_for_source_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          ...(sourceId == null ? {} : { p_source_id: sourceId })
        },
        { deadlineAt, responseLimitBytes: 4 * 1024 }
      ));
      if (claimed === null) return { deleted };
      if (!exactRecord(claimed, new Set(["requestId", "storagePath"])) ||
          typeof claimed.requestId !== "string" ||
          !INTERNAL_REQUEST_ID_PATTERN.test(claimed.requestId)) {
        throw unavailableCourseSourcePdf();
      }
      if (claimIndex === COURSE_SOURCE_PDF_MAX_DELETE_CLAIMS) {
        throw unavailableCourseSourcePdf();
      }
      const storagePath = maintenanceObjectPath(
        claimed.storagePath,
        COURSE_SOURCE_ATTACHMENT_BUCKET
      );
      await this.#deleteMaintenanceObject(
        COURSE_SOURCE_ATTACHMENT_BUCKET,
        storagePath,
        { deadlineAt }
      );
      const completed = first(await this.rpc(
        "complete_course_source_pdf_delete_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          p_request_id: claimed.requestId,
          p_storage_path: storagePath
        },
        { deadlineAt, responseLimitBytes: 4 * 1024 }
      ));
      if (completed !== true) throw unavailableCourseSourcePdf();
      deleted += 1;
    }
    throw unavailableCourseSourcePdf();
  }

  rpc(functionName, payload, options = {}) {
    return this.#request(`${this.supabaseUrl}/rest/v1/rpc/${functionName}`, {
      method: "POST",
      headers: supabaseServerHeaders(this.serverApiKey),
      body: JSON.stringify(payload)
    }, { errorDomain: "course_admin", ...options, dependencyRpc: closedAuthoringRpcName(functionName) });
  }

  async getPreparedHumanReadStamp({ principal, courseId, expectedRevision, deadlineAt }) {
    return first(await this.rpc('get_prepared_course_read_stamp_for_actor_v1', {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision
    }, { deadlineAt, responseLimitBytes: 4096 }));
  }

  async savePreparedHumanRead({ principal, readId, stamp, requestHash, digest, state,
    chunks, nextPage, envelope, finalNextDecision, deadlineAt }) {
    if (!Array.isArray(chunks) || !chunks.length) {
      throw new AuthoringApiError(422, 'invalid_prepared_read', 'Fragmentos da leitura preparada inválidos.');
    }
    const encoder = new TextEncoder();
    const saveDeadlineAt = Math.min(deadlineAt ?? Infinity, Date.now() + 40_000);
    const total = chunks.reduce((sum, chunk) => sum + (typeof chunk === 'string' ? chunk.length : 0), 0);
    const byteSize = chunks.reduce((sum, chunk) => sum + (typeof chunk === 'string' ? encoder.encode(chunk).length : 0), 0);
    let start = 0;
    let saved;
    for (let index = 0; index < chunks.length; index += 128) {
      const batch = chunks.slice(index, index + 128);
      const end = start + batch.reduce((sum, chunk) => sum + (typeof chunk === 'string' ? chunk.length : 0), 0);
      saved = first(await this.rpc('save_prepared_course_read_batch_for_actor_v1', {
        p_actor_id: principal.actorId, p_read_id: readId, p_stamp: stamp,
        p_request_hash: requestHash, p_digest: digest, p_state: state, p_chunks: batch,
        p_next_page: nextPage, p_envelope: envelope, p_final_next_decision: finalNextDecision,
        p_total: total, p_byte_size: byteSize, p_start: start, p_ordinal: index + 1
      }, { deadlineAt: saveDeadlineAt, timeoutMs: 40_000, responseLimitBytes: 4096, retry: false }));
      if (saved?.readId !== readId || saved.digest !== digest || saved.total !== total ||
          saved.received !== end || saved.ready !== (index + batch.length === chunks.length)) {
        throw new AuthoringApiError(503, 'course_service_unavailable', 'A preparação não corresponde à leitura solicitada.');
      }
      start = end;
    }
    return { readId: saved.readId, digest: saved.digest, total: saved.total };
  }

  async readPreparedHumanRead({ principal, readId, requestHash, state, deadlineAt }) {
    return first(await this.rpc('read_prepared_course_read_for_actor_v1', {
      p_actor_id: principal.actorId, p_read_id: readId, p_request_hash: requestHash, p_state: state
    }, { deadlineAt, responseLimitBytes: 160 * 1024 }));
  }

  async #userForJwt(jwt, { deadlineAt = null } = {}) {
    const user = await this.#request(`${this.supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: this.publishableKey,
        Authorization: `Bearer ${jwt}`
      }
    }, { retry: false, deadlineAt });
    if (!user?.id) {
      throw new AuthoringApiError(401, "authentication_required", "Sessão inválida ou expirada.");
    }
    return user;
  }

  #applicationActorFromClaims(jwt) {
    const claims = decodeJwtClaims(jwt);
    if (claimText(claims?.client_id) ||
        !audienceIncludes(claims?.aud, "authenticated")) {
      throw new AuthoringApiError(
        401,
        "invalid_application_token",
        "A sessão não foi emitida para a interface do AraLearn."
      );
    }
    const actorId = claimText(claims?.sub).toLowerCase();
    if (!UUID_PATTERN.test(actorId)) {
      throw new AuthoringApiError(
        401,
        "invalid_application_token",
        "A sessão não identifica uma conta válida."
      );
    }
    return actorId;
  }

  async resolveApplicationPrincipal(jwt, { deadlineAt = null } = {}) {
    const actorId = this.#applicationActorFromClaims(jwt);
    const user = await this.#userForJwt(jwt, { deadlineAt });
    if (actorId !== String(user.id).toLowerCase()) {
      throw new AuthoringApiError(
        401,
        "invalid_application_token",
        "A sessão não corresponde à conta autenticada."
      );
    }
    return {
      actorId,
      authenticationKind: "application",
      scopes: ["authoring:read", "authoring:write"]
    };
  }

  async resolveApplicationUser(jwt, { deadlineAt = null } = {}) {
    const principal = await this.resolveApplicationPrincipal(jwt, { deadlineAt });
    return { id: principal.actorId };
  }

  async createActionOAuthClientSetup({
    creatorUserId,
    clientName,
    clientSecretHash
  }, { deadlineAt = null } = {}) {
    return first(await this.rpc("create_authoring_action_oauth_client_setup_v4", {
      p_creator_user_id: creatorUserId,
      p_client_name: clientName,
      p_client_secret_hash: clientSecretHash
    }, { deadlineAt, errorDomain: "oauth_request" }));
  }

  async linkActionOAuthClient({
    creatorUserId,
    clientId,
    gptId
  }, { deadlineAt = null } = {}) {
    return first(await this.rpc("link_authoring_action_oauth_client_v4", {
      p_creator_user_id: creatorUserId,
      p_client_id: clientId,
      p_gpt_id: gptId
    }, { deadlineAt, errorDomain: "oauth_request" }));
  }

  async createActionOAuthAuthorization({
    clientId,
    redirectUri,
    state,
    scope
  }, { deadlineAt = null } = {}) {
    return first(await this.rpc("create_authoring_action_oauth_authorization_v4", {
      p_client_id: clientId,
      p_redirect_uri: redirectUri,
      p_state: state,
      p_scope: scope
    }, { deadlineAt, errorDomain: "oauth_request" }));
  }

  async getActionOAuthAuthorization({
    authorizationId,
    userId
  }, { deadlineAt = null } = {}) {
    return first(await this.rpc("get_authoring_action_oauth_authorization_v4", {
      p_authorization_id: authorizationId,
      p_user_id: userId
    }, { deadlineAt, errorDomain: "oauth_request" }));
  }

  async decideActionOAuthAuthorization({
    authorizationId,
    userId,
    action,
    codeHash = null
  }, { deadlineAt = null } = {}) {
    const functionName = action === "approve"
      ? "approve_authoring_action_oauth_authorization_v4"
      : "deny_authoring_action_oauth_authorization_v4";
    return first(await this.rpc(functionName, {
      p_authorization_id: authorizationId,
      p_user_id: userId,
      ...(action === "approve" ? { p_code_hash: codeHash } : {})
    }, { deadlineAt, errorDomain: "oauth_request" }));
  }

  async exchangeActionOAuthCode({
    clientId,
    clientSecretHash,
    codeHash,
    redirectUri,
    accessTokenHash,
    refreshTokenHash,
    grantId
  }, { deadlineAt = null } = {}) {
    return first(await this.rpc("exchange_authoring_action_oauth_code_v4", {
      p_client_id: clientId,
      p_client_secret_hash: clientSecretHash,
      p_code_hash: codeHash,
      p_redirect_uri: redirectUri,
      p_access_token_hash: accessTokenHash,
      p_refresh_token_hash: refreshTokenHash,
      p_grant_id: grantId
    }, { deadlineAt, errorDomain: "oauth_grant" }));
  }

  async exchangeActionOAuthRefresh({
    clientId,
    clientSecretHash,
    refreshTokenHash,
    accessTokenHash,
    newRefreshTokenHash
  }, { deadlineAt = null } = {}) {
    return first(await this.rpc("exchange_authoring_action_oauth_refresh_v4", {
      p_client_id: clientId,
      p_client_secret_hash: clientSecretHash,
      p_refresh_token_hash: refreshTokenHash,
      p_access_token_hash: accessTokenHash,
      p_new_refresh_token_hash: newRefreshTokenHash
    }, { deadlineAt, errorDomain: "oauth_grant" }));
  }

  async resolveActionPrincipal(accessTokenHash, { deadlineAt = null } = {}) {
    const principal = first(await this.rpc(
      "resolve_authoring_action_oauth_principal_v4",
      { p_access_token_hash: accessTokenHash },
      { deadlineAt, retry: false, responseLimitBytes: 16 * 1024 }
    ));
    if (!principal || principal.active === false) {
      throw new AuthoringApiError(
        401,
        "invalid_oauth_token",
        "O access token não corresponde a uma autorização Actions ativa."
      );
    }
    const actorId = principal.actorId || principal.actor_id
      || principal.actorUserId || principal.actor_user_id;
    if (!UUID_PATTERN.test(String(actorId || ""))) {
      throw new AuthoringApiError(401, "invalid_oauth_token", "Identidade Actions inválida.");
    }
    return {
      actorId,
      authenticationKind: "action",
      scopes: ["authoring:read", "authoring:write"],
      oauthClientId: principal.oauthClientId || principal.oauth_client_id
    };
  }

  async deleteMyAccount({ accessToken, confirmation, deadlineAt = null } = {}) {
    const token = String(accessToken || "").trim();
    if (!token) {
      throw new AuthoringApiError(401, "authentication_required", "Sessão inválida ou expirada.");
    }
    if (confirmation !== ACCOUNT_DELETION_CONFIRMATION) {
      throw new AuthoringApiError(
        422,
        "invalid_account_deletion",
        "A confirmação de exclusão da conta é inválida."
      );
    }
    this.#applicationActorFromClaims(token);
    try {
      return await this.#deleteAccountWithJwt(token, confirmation, { deadlineAt });
    } catch (error) {
      if (!(error instanceof AuthoringApiError && error.status === 422 &&
          error.code === "account_storage_not_empty")) {
        if (error instanceof AuthoringApiError &&
            (error.status === 408 || error.status === 429 || error.status >= 500)) {
          throw accountDeletionInProgress();
        }
        throw error;
      }
    }

    try {
      const principal = await this.resolveApplicationPrincipal(token, { deadlineAt });
      const actorId = accountUuid(principal.actorId);
      const courseIds = await this.#ownedCourseIdsForAccount(principal, { deadlineAt });
      for (const courseId of courseIds) {
        await this.maintainCourse({ principal, courseId, operation: "delete_owned_course", confirmed: true,
          requestId: `account-delete:${courseId}`, deadlineAt });
      }
      await this.#deleteAccountStoragePrefix(
        PERSON_AVATAR_BUCKET,
        `${actorId}/`,
        { deadlineAt }
      );
      return await this.#deleteAccountWithJwt(token, confirmation, { deadlineAt });
    } catch {
      // Depois de AR001, a limpeza física é deliberadamente retomável. Não se
      // pode afirmar se o commit final ocorreu nem apresentar o estado como se
      // nenhuma exclusão tivesse acontecido.
      throw accountDeletionInProgress();
    }
  }

  async resolvePrincipal(authentication, { deadlineAt = null } = {}) {
    if (authentication?.kind !== "oauth") {
      throw new AuthoringApiError(401, "oauth_required", "Conecte sua conta para usar a autoria.");
    }
    const claims = await this.oauthJwtVerifier.verify(authentication.credential, { deadlineAt });
    const identity = assertMcpClaims(claims, {
      issuer: this.oauthIssuer,
      resource: String(authentication.resource || "").trim()
    });
    let resolved;
    try {
      resolved = normalizeMcpOAuthPrincipal(await this.rpc(
        "resolve_mcp_oauth_principal_v1",
        {
          p_pairwise_sub: identity.pairwiseSubject,
          p_pairwise_session_id: identity.pairwiseSessionId,
          p_client_id: identity.clientId,
          p_source_session_id: identity.sourceSessionId
        },
        // RPC de leitura estável: revalida sessão, escopos e consentimento revogado
        // a cada tentativa. Repetir dentro do mesmo prazo não grava nem afrouxa a
        // revogação. Um 401 do PostgREST é falha de serviço: vira 503 e é repetível
        // sem tocar a autenticação do usuário; só as recusas de domínio 403/404
        // permanecem sem repetição.
        { deadlineAt, responseLimitBytes: 16 * 1024 }
      ), identity.clientId);
    } catch (error) {
      if (error instanceof AuthoringApiError &&
          new Set([401, 403, 404]).has(error.status)) {
        throw new AuthoringApiError(
          401,
          "invalid_oauth_token",
          "O access token não corresponde a uma autorização MCP ativa."
        );
      }
      throw error;
    }
    return {
      actorId: resolved.actorId,
      authenticationKind: "oauth",
      scopes: ["authoring:read", "authoring:write"],
      oauthClientId: resolved.oauthClientId
    };
  }

  async listCourses({
    principal,
    query = "",
    limit = 24,
    beforeUpdatedAt = null,
    beforeId = null,
    deadlineAt = null,
    copySourcesOnly = false
  }) {
    const result = first(await this.rpc(copySourcesOnly ? "list_copyable_courses_for_actor_v1" : "list_owned_courses_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_query: query || null,
      p_limit: limit,
      p_before_updated_at: beforeUpdatedAt,
      p_before_id: beforeId,
      ...(copySourcesOnly ? { p_course_id: null } : {})
    }, { deadlineAt }));
    if (copySourcesOnly && !Array.isArray(result?.items)) throw new AuthoringApiError(503, "course_service_unavailable", "A lista de cursos autorizados é inválida.");
    return withDeepLink(copySourcesOnly ? { ...result, items: result.items.filter(item => item?.canCopy === true) } : result, this.publicAppUrl);
  }

  async getPersonProfile({ principal, deadlineAt = null }) {
    return first(await this.rpc("get_person_profile_for_actor_v2", {
      p_actor_id: principal.actorId
    }, { deadlineAt }));
  }

  async updatePersonProfile({ principal, patch, deadlineAt = null }) {
    return first(await this.rpc("update_person_profile_for_actor_v2", {
      p_actor_id: principal.actorId,
      p_patch: patch
    }, { deadlineAt }));
  }

  async getCourse({ principal, courseId, includeOutline = true, deadlineAt = null, copySourcesOnly = false }) {
    if (copySourcesOnly) {
      const page = first(await this.rpc("list_copyable_courses_for_actor_v1", {
        p_actor_id: principal.actorId, p_query: null, p_limit: 1,
        p_before_updated_at: null, p_before_id: null, p_course_id: courseId
      }, { deadlineAt }));
      if (!Array.isArray(page?.items) || page.items.length > 1 ||
          (page.items.length === 1 && page.items[0]?.courseId !== courseId)) {
        throw new AuthoringApiError(503, "course_service_unavailable", "A origem autorizada da cópia é inválida.");
      }
      const course = page.items[0];
      if (course?.canCopy !== true) throw new AuthoringApiError(404, "course_not_found", "Curso inexistente ou cópia não autorizada.");
      return withDeepLink(course, this.publicAppUrl);
    }
    const result = first(await this.rpc("get_owned_course_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_include_outline: includeOutline
    }, { deadlineAt }));
    return withDeepLink(result, this.publicAppUrl);
  }

  async getCourseInstructionalPlan({
    principal,
    courseId,
    deadlineAt = null
  }) {
    const result = expandPlanningTransport(first(await this.rpc("get_owned_course_instructional_plan_for_actor_v5", {
      p_actor_id: principal.actorId,
      p_course_id: courseId
    }, { deadlineAt })));
    if (!jsonRecord(result) ||
        result.contract !== "aralearn.course-instructional-plan.v3" ||
        result.courseId !== courseId || !positiveSafeInteger(result.courseRevision) ||
        !jsonRecord(result.plan) || !positiveSafeInteger(result.plan.version) ||
        !jsonRecord(result.plan.curriculum) ||
        !Array.isArray(result.plan.curriculum.modules) ||
        !Array.isArray(result.plan.curriculumScopeItems) ||
        !Array.isArray(result.plan.instructionalAnalysisUnits)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O serviço devolveu um planejamento curricular inválido."
      );
    }
    const mapApprovalReference = result.plan.curriculumMapStatus === "absent" ? null
      : createMapApprovalReference({ principal, courseId, basis: result.approvalBasis });
    return withDeepLink({ ...result, mapApprovalReference }, this.publicAppUrl, "planning");
  }

  async getCourseInstructionalRepertoire({ principal, courseId, expectedRevision, deadlineAt = null }) {
    if (!positiveSafeInteger(expectedRevision)) {
      throw new AuthoringApiError(503, "course_service_unavailable", "A revisão do repertório é inválida.");
    }
    const result = first(await this.rpc("get_owned_course_instructional_repertoire_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision
    }, { deadlineAt, responseLimitBytes: 2 * 1024 * 1024 }));
    if (!jsonRecord(result) || result.contract !== "aralearn.course-instructional-repertoire.v1" ||
        result.courseId !== courseId || !positiveSafeInteger(result.courseRevision) ||
        !jsonRecord(result.plan) || !positiveSafeInteger(result.plan.version) ||
        !jsonRecord(result.plan.curriculum) || !Array.isArray(result.plan.curriculum.modules) ||
        !Array.isArray(result.plan.parts) || !Array.isArray(result.plan.curriculumScopeItems) ||
        !Array.isArray(result.plan.instructionalAnalysisUnits) || !Array.isArray(result.plan.evidenceRequirements)) {
      throw new AuthoringApiError(503, "course_service_unavailable", "O serviço devolveu um repertório inválido.");
    }
    if (result.courseRevision !== expectedRevision) {
      throw new AuthoringApiError(409, "course_revision_conflict", "O curso mudou durante a leitura do repertório.");
    }
    return withDeepLink(result, this.publicAppUrl, "planning");
  }

  async getCourseReviewPlan({
    principal,
    courseId,
    expectedRevision,
    explanationIds = [],
    deadlineAt = null
  }) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || !Array.isArray(explanationIds) ||
        explanationIds.length > 500 || explanationIds.some(id => typeof id !== "string" || !id.trim() || id.length > 240)) {
      throw new AuthoringApiError(503, "course_service_unavailable",
        "A seleção do planejamento estrutural de revisão é inválida.");
    }
    const selectedExplanationIds = [...new Set(explanationIds)].sort();
    const cacheKey = reviewPlanCacheKey(principal, courseId, selectedExplanationIds);
    const cached = reviewPlanCacheRead(this, cacheKey, Date.now());
    const response = first(await this.rpc("get_owned_course_review_plan_for_actor_v2", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_revision: expectedRevision,
      p_explanation_ids: selectedExplanationIds,
      p_if_none_match: cached?.fingerprint ?? null
    }, { deadlineAt }));
    const unavailable = () => new AuthoringApiError(
      503,
      "course_service_unavailable",
      "O serviço devolveu um plano estrutural de revisão inválido."
    );
    const snapshotFields = new Set([
      "contract", "courseId", "courseRevision", "planVersion", "fingerprint", "notModified"
    ]);
    const validSnapshot = jsonRecord(response) &&
      response.contract === COURSE_REVIEW_PLAN_SNAPSHOT_CONTRACT &&
      response.courseId === courseId && positiveSafeInteger(response.courseRevision) &&
      positiveSafeInteger(response.planVersion) &&
      typeof response.fingerprint === "string" && /^[0-9a-f]{64}$/u.test(response.fingerprint);
    if (validSnapshot && response.courseRevision !== expectedRevision) {
      COURSE_REVIEW_PLAN_CACHE.delete(this);
      throw new AuthoringApiError(409, "course_revision_conflict",
        "O curso mudou durante a leitura do plano estrutural de revisão.");
    }
    if (!validSnapshot) {
      COURSE_REVIEW_PLAN_CACHE.delete(this);
      throw unavailable();
    }
    if (response.notModified === true) {
      if (!exactRecord(response, snapshotFields) || !cached ||
          cached.courseRevision !== response.courseRevision ||
          cached.planVersion !== response.planVersion ||
          cached.fingerprint !== response.fingerprint) {
        COURSE_REVIEW_PLAN_CACHE.delete(this);
        throw unavailable();
      }
      const result = expandReviewPlanningTransport(JSON.parse(cached.representationJson));
      return withDeepLink({ ...result, sourceFingerprint: response.fingerprint }, this.publicAppUrl, "planning");
    }
    if (response.notModified !== false || !exactRecord(response,
      new Set([...snapshotFields, "representation"])) || !jsonRecord(response.representation)) {
      COURSE_REVIEW_PLAN_CACHE.delete(this);
      throw unavailable();
    }
    const result = expandReviewPlanningTransport(response.representation);
    if (!jsonRecord(result) ||
        result.contract !== COURSE_REVIEW_PLAN_CONTRACT ||
        result.courseId !== courseId || !positiveSafeInteger(result.courseRevision) ||
        result.courseRevision !== response.courseRevision ||
        !jsonRecord(result.plan) || !positiveSafeInteger(result.plan.version) ||
        result.plan.version !== response.planVersion ||
        !jsonRecord(result.plan.curriculum) ||
        !Array.isArray(result.plan.curriculum.modules) ||
        !Array.isArray(result.plan.curriculumScopeItems) ||
        !Array.isArray(result.plan.parts)) {
      COURSE_REVIEW_PLAN_CACHE.delete(this);
      throw unavailable();
    }
    const selectedIds = new Set(selectedExplanationIds);
    const allMicrosequences = result.plan.curriculum.modules.flatMap(moduleValue =>
      (moduleValue.lessons ?? []).flatMap(lesson => lesson.microsequences ?? []));
    if (allMicrosequences.some(microsequence => !selectedIds.has(microsequence.id) &&
        microsequence.explanation !== null)) {
      COURSE_REVIEW_PLAN_CACHE.delete(this);
      throw unavailable();
    }
    const representationJson = JSON.stringify(response.representation);
    const bytes = new TextEncoder().encode(representationJson).byteLength;
    reviewPlanCacheRemember(this, cacheKey, {
      courseRevision: response.courseRevision,
      planVersion: response.planVersion,
      fingerprint: response.fingerprint,
      representationJson,
      bytes,
      expiresAt: Date.now() + COURSE_REVIEW_PLAN_CACHE_TTL_MS
    });
    // Somente preparar_revisao consome esta projeção. Uma referência de aprovação
    // do mapa pertence ao leitor integral e não deve ser derivada aqui.
    return withDeepLink({ ...result, sourceFingerprint: response.fingerprint }, this.publicAppUrl, "planning");
  }

  async getCourseInspectionTriageOutline({ principal, courseId, expectedRevision, deadlineAt = null }) {
    const value = first(await this.rpc("get_owned_course_inspection_triage_outline_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision
    }, { deadlineAt, responseLimitBytes: 256 * 1024 }));
    try { return normalizeCourseInspectionTriageOutline(value, { courseId, expectedRevision }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "O índice compacto da triagem é inválido ou excede seu contrato."); }
  }

  async getCourseInspectionTriagePage({ principal, courseId, expectedRevision, scopeKind, scopeId = null,
    selectedUnitIds = null, cursorOrdinal = "0", limit = 8, deadlineAt = null }) {
    const value = first(await this.rpc("get_owned_course_inspection_triage_page_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision,
      p_scope_kind: scopeKind, p_scope_id: scopeId, p_selected_unit_ids: selectedUnitIds,
      p_cursor_ordinal: cursorOrdinal, p_limit: limit
    }, { deadlineAt, responseLimitBytes: 96 * 1024 }));
    try { return normalizeCourseInspectionTriagePage(value, { courseId, expectedRevision, cursorOrdinal }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "A página compacta de triagem é inválida ou excede seu contrato."); }
  }

  async listAuthoringProfiles({ principal, deadlineAt = null }) {
    const value = first(await this.rpc("list_authoring_profiles_for_actor_v1", {
      p_actor_id: principal.actorId
    }, { deadlineAt, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    return normalizeProfileValue(() => normalizeAuthoringProfileList(value), { database: true });
  }

  async getAuthoringProcessPreferences({ principal, deadlineAt = null }) {
    const value = first(await this.rpc("get_authoring_process_preferences_for_actor_v1", {
      p_actor_id: principal.actorId
    }, { deadlineAt, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    return normalizeProfileValue(() => normalizeAuthoringProcessPreferencesRead(value), { database: true });
  }

  async saveAuthoringProcessPreferences({ principal, deadlineAt = null, ...input }) {
    const command = normalizeProfileValue(() => normalizeAuthoringProcessPreferencesSave(input));
    const value = first(await this.rpc("save_authoring_process_preferences_for_actor_v1", {
      p_actor_id: principal.actorId, p_expected_revision: command.expectedRevision,
      p_preferences: command.preferences, p_request_id: command.requestId
    }, { deadlineAt, retry: false, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    return normalizeProfileValue(() => normalizeAuthoringProcessPreferencesChange(value, command), { database: true });
  }

  saveAuthoringProfile(value) {
    return this.#writeAuthoringProfile(value, false);
  }

  deleteAuthoringProfile(value) {
    return this.#writeAuthoringProfile(value, true);
  }

  async #writeAuthoringProfile({ principal, deadlineAt = null, ...input }, deleted) {
    const command = normalizeProfileValue(() => (deleted ? normalizeAuthoringProfileDelete : normalizeAuthoringProfileSave)(input));
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify({ operation: deleted ? "delete" : "save", ...command })));
    let value;
    try {
      value = first(await this.rpc(deleted ? "delete_authoring_profile_for_actor_v1" : "save_authoring_profile_for_actor_v1", {
        p_actor_id: principal.actorId, p_profile_id: command.profileId, p_expected_revision: command.expectedRevision,
        ...(deleted ? {} : { p_name: command.name, p_preferences: command.preferences }),
        p_request_id: command.requestId, p_request_hash: requestHash
      }, { deadlineAt, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    } catch (error) {
      if (error?.code === "stale_course_state") {
        throw new AuthoringApiError(409, "stale_authoring_profile", "O perfil mudou. Releia antes de salvar.");
      }
      throw error;
    }
    return normalizeProfileValue(() => normalizeAuthoringProfileChange(value, { ...command, deleted }), { database: true });
  }

  async previewCourseAuthoringProfile({ principal, deadlineAt = null, ...input }) {
    const command = normalizeProfileValue(() => normalizeCourseAuthoringProfileRequest(input));
    const value = first(await this.rpc("preview_course_authoring_profile_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: command.courseId,
      p_expected_course_revision: command.expectedCourseRevision,
      p_profile_id: command.profileId, p_profile_revision: command.profileRevision
    }, { deadlineAt, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    return normalizeProfileValue(() => normalizeCourseAuthoringProfilePreview(value, command), { database: true });
  }

  async applyCourseAuthoringProfile({ principal, deadlineAt = null, ...input }) {
    const command = normalizeProfileValue(() => normalizeCourseAuthoringProfileRequest(input, { apply: true }));
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify(command)));
    const value = first(await this.rpc("apply_course_authoring_profile_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: command.courseId,
      p_expected_course_revision: command.expectedCourseRevision,
      p_profile_id: command.profileId, p_profile_revision: command.profileRevision,
      p_exception_policy: command.exceptionPolicy, p_request_id: command.requestId,
      p_request_hash: requestHash, p_channel: authoringChannel(principal)
    }, { deadlineAt, timeoutMs: 40_000, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    return normalizeProfileValue(() => normalizeCourseAuthoringProfileChange(value, command), { database: true });
  }

  async getCourseDesign({
    principal,
    courseId,
    scopeKind,
    scopeRef = null,
    childLimit = 32,
    childCursor = null,
    deadlineAt = null
  }) {
    let result;
    try {
      result = first(await this.rpc("get_owned_course_design_for_actor_v3", {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_scope_kind: scopeKind,
        p_scope_ref: scopeRef,
        p_child_limit: childLimit,
        p_child_cursor: childCursor
      }, { deadlineAt, responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES }));
    } catch (error) {
      if (error instanceof AuthoringApiError && new Set([
        "payload_too_large", "course_response_too_large"
      ]).has(error.code)) {
        throw new AuthoringApiError(
          413,
          "course_design_response_too_large",
          "A leitura do desenho excedeu o limite de 256 KiB. Use um escopo mais específico."
        );
      }
      if (error instanceof AuthoringApiError && error.code === "invalid_course_command") {
        throw new AuthoringApiError(
          422,
          "invalid_course_design_query",
          "O escopo ou cursor não corresponde à navegação do desenho."
        );
      }
      throw error;
    }
    const resourceRuntime = await import(
      "../aralearn/runtime/resources/catalog/resourceCatalog.js"
    );
    const normalized = validateComponentCatalogProjection(result, resourceRuntime);
    const expectedScopeRef = scopeKind === "course" ? courseId : scopeRef;
    if (normalized.courseId !== courseId ||
        normalized.scopeContext.current.kind !== scopeKind ||
        normalized.scopeContext.current.ref !== expectedScopeRef) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A leitura do desenho não corresponde ao Curso e ao escopo solicitados."
      );
    }
    return normalized;
  }

  async getCourseSources({
    principal,
    courseId,
    expectedRevision,
    mode,
    sourceId = null,
    targetKind = null,
    targetId = null,
    cursor = null,
    limit = null,
    deadlineAt = null
  }) {
    const resolvedLimit = limit ?? (mode === "catalog" ? 10 : 1);
    if (mode !== "catalog" && resolvedLimit !== 1) {
      throw new AuthoringApiError(
        422,
        "invalid_course_sources_query",
        "A leitura corrente de Fonte ou alvo usa um único item."
      );
    }
    let result;
    try {
      result = first(await this.rpc("get_owned_course_sources_for_actor_v1", {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_expected_revision: expectedRevision,
        p_mode: mode,
        p_source_id: sourceId,
        p_target_kind: targetKind,
        p_target_id: targetId,
        p_cursor: cursor,
        p_limit: resolvedLimit
      }, {
        deadlineAt,
        responseLimitBytes: COURSE_SOURCES_RESPONSE_LIMIT_BYTES
      }));
    } catch (error) {
      if (error instanceof AuthoringApiError && new Set([
        "payload_too_large", "course_response_too_large"
      ]).has(error.code)) {
        throw new AuthoringApiError(
          413,
          "course_sources_response_too_large",
          "A leitura de Fontes excedeu o limite de 256 KiB. Use uma página menor."
        );
      }
      throw error;
    }
    const normalized = normalizeCourseSourcesDatabaseValue(() =>
      normalizeCourseSourcesRead(result)
    );
    const expectedQuery = { sourceId, targetKind, targetId };
    if (normalized.courseId !== courseId ||
        normalized.courseRevision !== expectedRevision ||
        normalized.mode !== mode ||
        normalized.query.sourceId !== expectedQuery.sourceId ||
        normalized.query.targetKind !== expectedQuery.targetKind ||
        normalized.query.targetId !== expectedQuery.targetId ||
        normalized.nextCursor !== null &&
          !SOURCE_CURSOR_PATTERN.test(normalized.nextCursor) ||
        mode !== "catalog" && (normalized.items.length > 1 ||
          normalized.nextCursor !== null) ||
        mode === "source" && normalized.items.some(({ sourceId: itemSourceId }) =>
          itemSourceId !== sourceId) ||
        mode === "target" && normalized.items.some((item) =>
          item.targetKind !== targetKind || item.targetId !== targetId)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A leitura de Fontes não corresponde ao Curso e à consulta solicitados."
      );
    }
    normalizedCourseSourceReads.add(normalized);
    return normalized;
  }

  #mediaValue(operation) {
    try { return operation(); }
    catch (error) {
      if (!(error instanceof CourseMediaError)) throw error;
      throw new AuthoringApiError(503, "course_media_unavailable", "O serviço devolveu dados de áudio inválidos.");
    }
  }

  #confirmedMedia(raw, { courseId, expectedCourseRevision, requestId, command }) {
    try {
      const result = normalizeCourseMediaChange(raw);
      if (result.courseId !== courseId || result.requestId !== requestId || result.operation !== command.type ||
          result.courseRevision !== expectedCourseRevision + (result.changed ? 1 : 0) ||
          command.type === "ingest_audio" && !sameCourseMedia(result.media, command.media) ||
          command.type === "remove_media" && result.media.contentHash !== command.contentHash) throw new CourseMediaError("Recibo divergente.");
      return result;
    } catch {
      throw new AuthoringApiError(409, "course_media_write_uncertain", "A confirmação do áudio ficou inconclusiva. Preserve o pedido e consulte a biblioteca.");
    }
  }

  async getCourseMedia({ principal, courseId, expectedRevision, mode, cursor = null, limit = 20, deadlineAt = null }) {
    if (mode === "catalog") await this.resumeCourseMediaDeletes({ principal, courseId, deadlineAt });
    const raw = first(await this.rpc("get_course_media_for_actor_v1", { p_actor_id: principal.actorId, p_course_id: courseId,
      p_expected_revision: expectedRevision, p_mode: mode, p_cursor: cursor, p_limit: limit }, { deadlineAt, responseLimitBytes: 65536 }));
    const result = this.#mediaValue(() => normalizeCourseMediaRead(raw));
    if (result.courseId !== courseId || result.courseRevision !== expectedRevision || result.mode !== mode || result.items.length > limit ||
        cursor !== null && result.items.some(item => item.contentHash <= cursor)) {
      throw new AuthoringApiError(503, "course_media_unavailable", "A leitura de áudio diverge do pedido.");
    }
    return result;
  }

  async executeCourseMediaCommand({ principal, courseId, expectedCourseRevision, requestId, command, deadlineAt = null }) {
    let normalized;
    try { normalized = normalizeCourseMediaCommand(command); }
    catch (error) { if (!(error instanceof CourseMediaError)) throw error; throw new AuthoringApiError(422, error.code, error.message); }
    const raw = first(await this.rpc("execute_course_media_for_actor_v1", { p_actor_id: principal.actorId,
      p_course_id: courseId, p_expected_revision: expectedCourseRevision, p_request_id: requestId, p_command: normalized }, { deadlineAt }));
    const result = this.#confirmedMedia(raw, { courseId, expectedCourseRevision, requestId, command: normalized });
    if (normalized.type === "remove_media") await this.resumeCourseMediaDeletes({ principal, courseId, deadlineAt });
    return result;
  }

  async resumeCourseMediaDeletes({ principal, courseId, deadlineAt = null }) {
    for (let index = 0; index < 100; index += 1) {
      const claimed = first(await this.rpc("claim_course_media_delete_for_actor_v1", {
        p_actor_id: principal.actorId, p_course_id: courseId, p_content_hash: null
      }, { deadlineAt, responseLimitBytes: 4096 }));
      if (claimed === null) return;
      if (!exactRecord(claimed, new Set(["contentHash", "storagePath"])) || !/^[a-f0-9]{64}$/u.test(claimed.contentHash) ||
          this.#mediaValue(() => normalizeCourseAudioStoragePath(claimed.storagePath, claimed)) !== claimed.storagePath) {
        throw new AuthoringApiError(503, "course_media_unavailable", "A remoção do áudio não foi confirmada.");
      }
      await this.#deleteMaintenanceObject(COURSE_MEDIA_BUCKET, claimed.storagePath, { deadlineAt });
      const completed = first(await this.rpc("complete_course_media_delete_for_actor_v1", { p_actor_id: principal.actorId,
        p_course_id: courseId, p_content_hash: claimed.contentHash }, { deadlineAt, responseLimitBytes: 4096 }));
      // The existing completion RPC returns void only after verifying Storage absence.
      if (completed !== null) throw new AuthoringApiError(503, "course_media_unavailable", "A remoção do áudio está pendente.");
    }
    throw new AuthoringApiError(503, "course_media_unavailable", "Há remoções pendentes; abra a biblioteca novamente.");
  }

  async #verifyCourseAudio(media, storagePath, { deadlineAt = null } = {}) {
    const controller = new AbortController();
    const remaining = deadlineAt === null ? 40_000 : Math.max(1, Math.min(40_000, deadlineAt - Date.now()));
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const response = await this.fetchImpl(`${this.supabaseUrl}/storage/v1/object/authenticated/${COURSE_MEDIA_BUCKET}/${storagePath}`, {
        headers: { ...supabaseServerHeaders(this.serverApiKey, { contentType: false }), "Cache-Control": "no-store" },
        cache: "no-store", redirect: "error", signal: controller.signal
      });
      if (!response.ok) { await response.body?.cancel?.(); throw new Error("Áudio indisponível."); }
      const actual = await readBoundedResponseBytes(response, COURSE_MEDIA_MAX_BYTES);
      inspectCourseAudioBytes(actual, { declaredMediaType: media.mediaType });
      if (actual.byteLength !== media.byteSize || await sha256Hex(actual) !== media.contentHash) throw new Error("Bytes divergentes.");
    } catch {
      throw new AuthoringApiError(503, "course_media_unavailable", "Os bytes do áudio ainda não foram confirmados; retome o mesmo pedido.");
    } finally { clearTimeout(timer); }
  }

  async ingestCourseAudio({ principal, courseId, expectedCourseRevision, requestId, bytes, mediaType, fileName, deadlineAt = null }) {
    let inspected;
    try {
      inspected = inspectCourseAudioBytes(bytes, { declaredMediaType: mediaType });
      fileName = normalizeCourseAudioFileName(fileName);
    } catch (error) { if (!(error instanceof CourseMediaError)) throw error; throw new AuthoringApiError(422, error.code, error.message); }
    const media = { contentHash: await sha256Hex(bytes), byteSize: inspected.byteSize, mediaType: inspected.mediaType };
    const command = { type: "ingest_audio", media, fileName };
    const identity = { courseId, expectedCourseRevision, requestId, command };
    let storagePath = `${courseId}/${media.contentHash}.${inspected.extension}`;
    await this.resumeCourseMediaDeletes({ principal, courseId, deadlineAt });
    let preparation;
    const prepare = async () => {
      const raw = first(await this.rpc("prepare_course_audio_for_actor_v1", { p_actor_id: principal.actorId,
        p_course_id: courseId, p_expected_revision: expectedCourseRevision, p_request_id: requestId,
        p_content_hash: media.contentHash, p_byte_size: media.byteSize, p_media_type: media.mediaType, p_file_name: fileName
      }, { deadlineAt, responseLimitBytes: 16384 }));
      if (exactRecord(raw, new Set(["receipt", "storagePath"]))) {
        storagePath = this.#mediaValue(() => normalizeCourseAudioStoragePath(raw.storagePath, media));
        return { receipt: this.#confirmedMedia(raw.receipt, identity) };
      }
      if (!exactRecord(raw, new Set(["receipt", "courseId", "courseRevision", "requestId", "media", "storagePath", "uploadRequired"])) ||
          raw.receipt !== null || raw.courseId !== courseId || raw.courseRevision !== expectedCourseRevision || raw.requestId !== requestId ||
          this.#mediaValue(() => normalizeCourseAudioStoragePath(raw.storagePath, media)) !== raw.storagePath ||
          typeof raw.uploadRequired !== "boolean" || raw.uploadRequired && raw.storagePath !== `${courseId}/${media.contentHash}.${inspected.extension}` ||
          !sameCourseMedia(this.#mediaValue(() => normalizeCourseMediaReference(raw.media)), media)) {
        throw new AuthoringApiError(503, "course_media_unavailable", "A preparação do áudio diverge do envio.");
      }
      storagePath = raw.storagePath;
      return raw;
    };
    preparation = await prepare();
    if (preparation.receipt) { await this.#verifyCourseAudio(media, storagePath, { deadlineAt }); return preparation.receipt; }
    for (let attempt = 1; preparation.uploadRequired; attempt += 1) {
      const outcome = await this.#uploadCourseFile({ ...media, storagePath }, bytes, { deadlineAt, bucket: COURSE_MEDIA_BUCKET });
      if (outcome === "created" || outcome === "conflict") break;
      preparation = await prepare();
      if (preparation.receipt) { await this.#verifyCourseAudio(media, storagePath, { deadlineAt }); return preparation.receipt; }
      if (preparation.uploadRequired && attempt >= this.attempts) throw new AuthoringApiError(503, "course_media_unavailable", "O envio não foi confirmado; retome o mesmo pedido.");
    }
    await this.#verifyCourseAudio(media, storagePath, { deadlineAt });
    const raw = first(await this.rpc("execute_course_media_for_actor_v1", { p_actor_id: principal.actorId,
      p_course_id: courseId, p_expected_revision: expectedCourseRevision, p_request_id: requestId, p_command: command }, { deadlineAt }));
    return this.#confirmedMedia(raw, identity);
  }

  async getCourseMediaDownload({ principal, courseId, expectedRevision, studyUnitId = null,
    targetKind = null, targetId = null, contentHash, deadlineAt = null }) {
    const isExplanation = targetKind === "microsequence_explanation";
    if (isExplanation ? studyUnitId !== null || typeof targetId !== "string" || !targetId.trim() || targetId !== targetId.trim() ||
        [...targetId].length > 240 || /\p{Cc}/u.test(targetId) : targetKind !== null || targetId !== null) {
      throw new AuthoringApiError(422, "invalid_course_media", "Alvo de áudio inválido.");
    }
    const target = isExplanation ? { targetKind, targetId } : { studyUnitId };
    const raw = first(await this.rpc(isExplanation ? "get_course_explanation_media_download_for_actor_v1" : "get_course_media_download_for_actor_v1", { p_actor_id: principal.actorId,
      p_course_id: courseId, p_expected_revision: expectedRevision,
      ...(isExplanation ? { p_microsequence_id: targetId } : { p_study_unit_id: studyUnitId }), p_content_hash: contentHash
    }, { deadlineAt, responseLimitBytes: 16384 }));
    const media = this.#mediaValue(() => normalizeCourseMediaReference(raw?.media));
    const path = this.#mediaValue(() => normalizeCourseAudioStoragePath(raw?.storagePath, media));
    if (!exactRecord(raw, new Set(["contract", "courseId", "courseRevision", "media", "storagePath", ...Object.keys(target)])) ||
        raw.contract !== "aralearn.course-media-download-internal.v1" || raw.courseId !== courseId || raw.courseRevision !== expectedRevision ||
        Object.entries(target).some(([key, value]) => raw[key] !== value) || media.contentHash !== contentHash || raw.storagePath !== path) {
      throw new AuthoringApiError(503, "course_media_unavailable", "O áudio não corresponde à leitura autorizada.");
    }
    const signed = await this.#request(`${this.supabaseUrl}/storage/v1/object/sign/${COURSE_MEDIA_BUCKET}/${path}`, {
      method: "POST", headers: supabaseServerHeaders(this.serverApiKey), body: JSON.stringify({ expiresIn: 60 })
    }, { errorDomain: "course_admin", retry: false, deadlineAt, responseLimitBytes: 16384 });
    return this.#mediaValue(() => normalizeCourseMediaDownload({ contract: "aralearn.course-media-download.v1", courseId,
      courseRevision: expectedRevision, ...target, media,
      signedUrl: signedStorageUrl(`${this.publicSupabaseUrl}/storage/v1`, signed?.signedURL, {
        expectedPath: `/storage/v1/object/sign/${COURSE_MEDIA_BUCKET}/${path}` }),
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    }, { projectUrl: this.publicSupabaseUrl }));
  }

  async ingestCourseSourcePdf({
    principal,
    courseId,
    expectedCourseRevision,
    requestId,
    sourceIntent,
    fileIdentity,
    bytes,
    mediaType,
    deadlineAt = null
  }) {
    const request = await normalizedCourseSourcePdfIngestionIdentity({
      courseId,
      expectedCourseRevision,
      requestId,
      sourceIntent,
      fileIdentity: fileIdentity ?? {
        fileId: `received-pdf:${requestId}`,
        fileName: null,
        mediaType: COURSE_SOURCE_PDF_MEDIA_TYPE
      }
    });
    if (mediaType !== COURSE_SOURCE_PDF_MEDIA_TYPE) throw invalidCourseSourcePdf();
    const pdfBytes = courseSourcePdfBytes(bytes);
    const contentHash = await sha256Hex(pdfBytes);
    const normalizedIntent = request.sourceIntent;
    let attachment = {
      contentHash,
      byteSize: pdfBytes.byteLength,
      mediaType: COURSE_SOURCE_PDF_MEDIA_TYPE,
      storagePath: `${request.courseId}/${contentHash}.pdf`
    };
    const finalize = () => this.#finalizeCourseSourcePdfIngestion({
      principal,
      courseId: request.courseId,
      expectedCourseRevision: request.expectedCourseRevision,
      requestId: request.requestId,
      sourceIntent: normalizedIntent,
      attachment,
      fileIdentity: request.fileIdentity,
      deadlineAt
    });
    let preparation;
    try {
      try {
        preparation = await this.#prepareCourseSourcePdfIngestion({
          principal,
          courseId: request.courseId,
          expectedCourseRevision: request.expectedCourseRevision,
          requestId: request.requestId,
          sourceIntent: normalizedIntent,
          attachment,
          deadlineAt
        });
        attachment = preparation.attachment;
      } catch (error) {
        if (error instanceof AuthoringApiError && error.code === "stale_course_state") {
          return await finalize();
        }
        throw error;
      }

      for (let attempt = 1; preparation.uploadRequired; attempt += 1) {
        const outcome = await this.#uploadCourseFile(attachment, pdfBytes, {
          deadlineAt
        });
        if (outcome === "created" || outcome === "conflict") break;
        try {
          preparation = await this.#prepareCourseSourcePdfIngestion({
            principal,
            courseId: request.courseId,
            expectedCourseRevision: request.expectedCourseRevision,
            requestId: request.requestId,
            sourceIntent: normalizedIntent,
            attachment,
            deadlineAt
          });
          attachment = preparation.attachment;
        } catch (error) {
          if (error instanceof AuthoringApiError && error.code === "stale_course_state") {
            return await finalize();
          }
          throw error;
        }
        if (preparation.uploadRequired && attempt >= this.attempts) {
          throw unavailableCourseSourcePdf();
        }
      }

      await this.#verifyCourseSourcePdf(attachment, {
        deadlineAt,
        requireStructure: true
      });
      return await finalize();
    } catch (error) {
      await this.#cancelCourseSourcePdfIngestion({
        principal,
        courseId: request.courseId,
        requestId: request.requestId,
        storagePath: attachment.storagePath,
        deadlineAt
      }).catch(() => undefined);
      throw error;
    }
  }

  async getCourseSourcePdfDownload({
    principal,
    courseId,
    expectedRevision,
    sourceId,
    sourceRevision,
    contentHash,
    deadlineAt = null
  }) {
    const raw = first(await this.rpc("get_course_source_pdf_download_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_course_revision: expectedRevision,
      p_source_id: sourceId,
      p_source_revision: sourceRevision,
      p_content_hash: contentHash
    }, {
      deadlineAt,
      responseLimitBytes: 32 * 1024
    }));
    const attachment = normalizeCourseSourcesDatabaseValue(() =>
      normalizeCourseSourceAttachment(raw?.attachment, { persisted: true, policy: false }));
    if (raw?.contract !== "aralearn.course-source-pdf-download.v1" ||
        raw.courseId !== courseId || raw.courseRevision !== expectedRevision ||
        raw.sourceId !== sourceId || raw.sourceRevision !== sourceRevision ||
        attachment.contentHash !== contentHash ||
        attachment.storagePath.split("/")[0] !== strictUuid(raw.storageOriginCourseId)) {
      throw new AuthoringApiError(503, "course_service_unavailable", "O PDF não corresponde à leitura autorizada.");
    }
    const storageBaseUrl = `${this.supabaseUrl}/storage/v1`;
    const publicStorageBaseUrl = `${this.publicSupabaseUrl}/storage/v1`;
    const signed = await this.#request(
      `${storageBaseUrl}/object/sign/${COURSE_SOURCE_ATTACHMENT_BUCKET}/` +
        storageObjectPath(raw?.attachment?.storagePath),
      {
        method: "POST",
        headers: supabaseServerHeaders(this.serverApiKey),
        body: JSON.stringify({ expiresIn: COURSE_SOURCE_DOWNLOAD_EXPIRY_SECONDS })
      },
      { errorDomain: "course_admin", retry: false, deadlineAt, responseLimitBytes: 16 * 1024 }
    );
    const normalized = normalizeCourseSourcesDatabaseValue(() =>
      normalizeCourseSourcePdfDownload({
        contract: "aralearn.course-source-pdf-download.v2",
        courseId, courseRevision: expectedRevision, sourceId, sourceRevision,
        attachment: { contentHash: attachment.contentHash, byteSize: attachment.byteSize,
          mediaType: attachment.mediaType },
        signedUrl: signedStorageUrl(
          publicStorageBaseUrl,
          signed?.signedURL,
          { expectedPath: `/storage/v1/object/sign/${COURSE_SOURCE_ATTACHMENT_BUCKET}/${storageObjectPath(attachment.storagePath)}` }
        ),
        expiresAt: new Date(
          Date.now() + COURSE_SOURCE_DOWNLOAD_EXPIRY_SECONDS * 1_000
        ).toISOString()
      })
    );
    if (normalized.courseId !== courseId ||
        normalized.courseRevision !== expectedRevision ||
        normalized.sourceId !== sourceId ||
        normalized.sourceRevision !== sourceRevision ||
        normalized.attachment.contentHash !== contentHash) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O download do PDF não corresponde ao Curso e à Fonte solicitados."
      );
    }
    return normalized;
  }

  async getCourseObservationComparison({ principal, courseId, annotationId, targetKind, targetId,
    expectedAnnotationVersion, expectedTargetSetVersion, deadlineAt = null }) {
    normalizeCourseAnchoredAnnotationsInputValue(() => normalizeCourseObservationCorrectionReferences([{
      annotationId, annotationVersion: expectedAnnotationVersion, targetKind, targetId
    }]));
    if (!Number.isSafeInteger(expectedTargetSetVersion) || expectedTargetSetVersion < 1) {
      throw new AuthoringApiError(422, "invalid_course_observation_comparison", "A versão do conjunto de alvos é inválida.");
    }
    let raw;
    try {
      raw = first(await this.rpc("get_course_observation_comparison_for_actor_v1", {
        p_actor_id: principal.actorId, p_course_id: courseId, p_annotation_id: annotationId,
        p_target_kind: targetKind, p_target_id: targetId,
        p_expected_annotation_version: expectedAnnotationVersion, p_expected_target_set_version: expectedTargetSetVersion
      }, { deadlineAt, responseLimitBytes: COURSE_OBSERVATION_COMPARISON_MAX_BYTES }));
    } catch (error) { throw courseAnchoredAnnotationsResponseFailure(error); }
    const normalized = normalizeCourseAnchoredAnnotationsDatabaseValue(() =>
      normalizeCourseObservationComparison(raw));
    if (normalized.courseId !== courseId || normalized.annotationId !== annotationId ||
        normalized.annotationVersion !== expectedAnnotationVersion || normalized.targetSetVersion !== expectedTargetSetVersion ||
        normalized.target.kind !== targetKind || normalized.target.id !== targetId) {
      throw new AuthoringApiError(503, "course_service_unavailable", "A comparação não corresponde à observação e ao alvo solicitados.");
    }
    return normalized;
  }

  async getCourseAnchoredAnnotations({
    principal,
    courseId,
    expectedCourseRevision,
    annotationSetVersion = null,
    query,
    cursor = null,
    limit = 12,
    deadlineAt = null
  }) {
    const options = normalizeCourseAnchoredAnnotationsInputValue(() =>
      normalizeCourseAnchoredAnnotationReadOptions({
        expectedCourseRevision,
        annotationSetVersion,
        query,
        cursor,
        limit
      })
    );
    let result;
    try {
      result = first(await this.rpc(
        "get_owned_course_anchored_annotations_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          p_expected_course_revision: options.expectedCourseRevision,
          p_annotation_set_version: options.annotationSetVersion,
          p_mode: options.query.mode,
          p_origins: options.query.origins,
          p_channels: options.query.channels,
          p_states: options.query.states,
          p_categories: options.query.categories,
          p_include_uncategorized: options.query.includeUncategorized,
          p_subject_ids: options.query.subjectIds,
          p_target_kind: options.query.hierarchy?.target.kind ?? null,
          p_target_id: options.query.hierarchy?.target.id ?? null,
          p_include_descendants: options.query.hierarchy?.includeDescendants ?? false,
          p_annotation_id: options.query.annotationId,
          p_cursor: options.cursor,
          p_limit: options.limit
        },
        {
          deadlineAt,
          responseLimitBytes: COURSE_ANCHORED_ANNOTATIONS_RESPONSE_LIMIT_BYTES
        }
      ));
    } catch (error) {
      throw courseAnchoredAnnotationsResponseFailure(error);
    }
    const normalized = normalizeCourseAnchoredAnnotationsDatabaseValue(() =>
      normalizeCourseAnchoredAnnotationPage(result)
    );
    if (normalized.courseId !== courseId ||
        normalized.courseRevision !== options.expectedCourseRevision ||
        options.annotationSetVersion !== null &&
          normalized.annotationSetVersion !== options.annotationSetVersion ||
        JSON.stringify(normalizeCourseAnchoredAnnotationQuery(normalized.query)) !==
          JSON.stringify(options.query) ||
        normalized.items.some((annotation) => annotation.courseId !== courseId)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A leitura de observações não corresponde ao Curso e à consulta solicitados."
      );
    }
    return normalized;
  }

  async getCourseAuthoringAnalytics({
    principal,
    courseId,
    expectedCourseRevision,
    query,
    responseLimitBytes = COURSE_AUTHORING_ANALYTICS_RESPONSE_LIMIT_BYTES,
    deadlineAt = null
  }) {
    const normalizedQuery = normalizeCourseAuthoringAnalyticsInputValue(() =>
      normalizeCourseAuthoringAnalyticsQuery(query)
    );
    let raw;
    try {
      raw = first(await this.rpc(
        "get_owned_course_authoring_analytics_for_actor_v4",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          p_expected_course_revision: expectedCourseRevision,
          p_query: normalizedQuery
        },
        {
          deadlineAt,
          responseLimitBytes
        }
      ));
    } catch (error) {
      if (error instanceof AuthoringApiError && new Set([
        "payload_too_large", "course_response_too_large"
      ]).has(error.code)) {
        throw new AuthoringApiError(
          413,
          "course_authoring_analytics_response_too_large",
          `A leitura de autoria excedeu ${Math.floor(responseLimitBytes / (1024 * 1024))} MiB. Use um escopo menor.`
        );
      }
      throw error;
    }
    const normalized = normalizeCourseAuthoringAnalyticsDatabaseValue(() =>
      assembleCourseAuthoringAnalyticsPage(raw, {
        publicAppUrl: this.publicAppUrl,
        expectedCourseId: courseId,
        expectedRevision: expectedCourseRevision,
        expectedQuery: normalizedQuery
      })
    );
    normalizedAuthoringAnalyticsReads.add(normalized);
    return normalized;
  }

  async listCourseEntities({
    principal,
    courseId,
    expectedRevision,
    limit = 50,
    afterEntityType = null,
    afterEntityId = null,
    deadlineAt = null
  }) {
    return first(await this.rpc("list_owned_course_entities_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_revision: expectedRevision,
      p_limit: limit,
      p_after_entity_type: afterEntityType,
      p_after_entity_id: afterEntityId
    }, { deadlineAt }));
  }

  async listCourseStudyUnits({
    principal,
    courseId,
    expectedRevision,
    scopeKind,
    scopeId = null,
    entry = null,
    anchorStudyUnitId = null,
    cursorStudyUnitId = null,
    direction = "forward",
    limit = 12,
    maxBytes = 512 * 1024,
    deadlineAt = null
  }) {
    if (entry != null && (entry !== "latest_updated" || anchorStudyUnitId != null ||
        cursorStudyUnitId != null || direction !== "forward")) {
      throw new AuthoringApiError(400, "invalid_pagination", "Entrada da inspeção inválida.");
    }
    const result = first(await this.rpc(
      "list_owned_course_study_units_for_actor_v2",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_expected_revision: expectedRevision,
        p_scope_kind: scopeKind,
        p_scope_id: scopeId,
        ...(entry == null ? {} : { p_entry: entry }),
        p_anchor_study_unit_id: anchorStudyUnitId,
        p_cursor_study_unit_id: cursorStudyUnitId,
        p_direction: direction,
        p_limit: limit,
        p_max_bytes: maxBytes
      },
      { deadlineAt }
    ));
    const { validateCourseEntityContent } = await import(
      "../aralearn/runtime/domain/courseEntities.js"
    );
    return withInspectionDeepLinks(normalizeInspectionPage(result, {
      courseId,
      expectedRevision,
      scopeKind,
      scopeId
    }, validateCourseEntityContent), this.publicAppUrl);
  }


  async listCourseAccess({ principal, courseId, deadlineAt = null }) {
    return first(await this.rpc("list_course_access_for_actor_v3", {
      p_actor_id: principal.actorId,
      p_course_id: courseId
    }, { deadlineAt }));
  }

  async searchCourseAccessPeople({ principal, courseId, query, limit, deadlineAt = null }) {
    const result = first(await this.rpc("search_course_access_people_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_query: query, p_limit: limit
    }, { deadlineAt }));
    const invalid = () => new AuthoringApiError(503, "course_service_unavailable", "A busca devolveu uma pessoa inválida.");
    if (result?.contract !== "aralearn.course-people-search.v1" || result.courseId !== courseId ||
        !Array.isArray(result.items) || result.items.length > Math.min(limit, 10) ||
        result.rateLimited != null && typeof result.rateLimited !== "boolean" ||
        result.rateLimited === true && result.items.length) throw invalid();
    const people = result.items.map((person) => {
      if (!exactRecord(person, new Set(["userId", "handle", "avatarObjectKey"])) ||
          !strictUuid(person.userId) || !/^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/u.test(person.handle) ||
          !person.handle.startsWith(query) || person.avatarObjectKey !== null &&
          (typeof person.avatarObjectKey !== "string" || !person.avatarObjectKey.startsWith(`${person.userId}/`) ||
            !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/u.test(person.avatarObjectKey))) throw invalid();
      return person;
    });
    if (new Set(people.map(({ userId }) => userId)).size !== people.length) throw invalid();
    const items = await Promise.all(people.map(async (person) => {
      let avatarUrl = null;
      if (person.avatarObjectKey !== null) {
        const signed = await this.#request(
          `${this.supabaseUrl}/storage/v1/object/sign/${PERSON_AVATAR_BUCKET}/` + storageObjectPath(person.avatarObjectKey),
          { method: "POST", headers: supabaseServerHeaders(this.serverApiKey),
            body: JSON.stringify({ expiresIn: 60 }) },
          { errorDomain: "course_admin", retry: false, deadlineAt, responseLimitBytes: 16 * 1024 }
        );
        avatarUrl = signedStorageUrl(`${this.publicSupabaseUrl}/storage/v1`, signed?.signedURL, {
          expectedPath: `/storage/v1/object/sign/${PERSON_AVATAR_BUCKET}/${storageObjectPath(person.avatarObjectKey)}`
        });
      }
      return { ...person, avatarUrl };
    }));
    return { contract: result.contract, courseId, items, rateLimited: result.rateLimited === true };
  }

  async setCourseVisibility({ principal, courseId, expectedRevision, visibility,
    publicFileAccess, confirmed, requestId, deadlineAt = null }) {
    return first(await this.rpc("set_course_visibility_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision,
      p_visibility: visibility, p_public_file_access: publicFileAccess,
      p_confirmed: confirmed, p_request_id: requestId
    }, { deadlineAt, retry: false }));
  }

  async setCourseSourceFileAccess({ principal, courseId, expectedRevision, sourceId,
    sourceRevision, contentHash = null, publicFileAccess, requestId, deadlineAt = null }) {
    return first(await this.rpc("set_course_source_file_access_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision,
      p_source_id: sourceId, p_source_revision: sourceRevision, p_content_hash: contentHash,
      p_public_file_access: publicFileAccess, p_request_id: requestId
    }, { deadlineAt, retry: false }));
  }

  async manageCourseAccess({
    principal,
    courseId,
    operation,
    handle = null,
    targetUserId = null,
    confirmed,
    canCopy = null,
    requestId,
    deadlineAt = null
  }) {
    return first(await this.rpc("manage_course_access_for_actor_v3", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_operation: operation,
      p_target_handle: handle,
      p_target_user_id: targetUserId,
      p_confirmed: confirmed,
      p_request_id: requestId,
      p_can_copy: canCopy
    }, { deadlineAt, retry: false }));
  }

  async maintainCourse({
    principal,
    courseId,
    operation,
    confirmed,
    requestId,
    deadlineAt = null
  }) {
    const execute = () => this.rpc("maintain_course_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_operation: operation,
      p_confirmed: confirmed,
      p_request_id: requestId
    }, { deadlineAt, timeoutMs: 60_000, retry: false });
    let result = first(await execute());
    if (result?.contract === "aralearn.course-lifecycle-preparation.v1") {
      if (!exactRecord(result, new Set(["contract", "courseId", "operation", "requestId", "status"])) ||
          result.courseId !== courseId || result.operation !== operation || operation !== "delete_owned_course" ||
          confirmed !== true || result.requestId !== requestId || result.status !== "files_pending") {
        throw accountDeletionUnavailable();
      }
      await this.resumeCourseSourcePdfDeletes({ principal, courseId, deadlineAt });
      await this.resumeCourseMediaDeletes({ principal, courseId, deadlineAt });
      result = first(await execute());
    }
    if (!exactRecord(result, new Set([
      "contract", "courseId", "operation", "status", "changed", "requestId"
    ])) || result.contract !== "aralearn.course-lifecycle.v1" ||
        result.courseId !== courseId || result.operation !== operation ||
        result.requestId !== requestId || typeof result.changed !== "boolean" ||
        !new Set(["completed", "already_absent"]).has(result.status)) {
      throw new AuthoringApiError(
        503,
        "invalid_course_lifecycle_state",
        "O serviço devolveu um ciclo de vida de Curso inválido."
      );
    }
    // Claims retain objects still referenced by another independent course.
    // Only a completed lifecycle can reach this response.
    return { ...result, fileCleanupPending: false };
  }

  async copyCourse({ principal, deadlineAt = null, ...input }) {
    let request;
    try { request = normalizeCourseCopyRequest(input); }
    catch (error) { if (!(error instanceof CourseCopyError)) throw error; throw new AuthoringApiError(422, error.code, error.message); }
    const raw = first(await this.rpc("copy_course_for_actor_v1", {
      p_actor_id: principal.actorId, p_source_course_id: request.sourceCourseId,
      p_expected_source_revision: request.expectedSourceRevision, p_title: request.title,
      p_confirmed: request.confirmed, p_request_id: request.requestId, p_requested_at: request.requestedAt
    }, { deadlineAt, timeoutMs: 40_000, responseLimitBytes: 16384, retry: false }));
    try { return normalizeCourseCopyResult(raw, request); }
    catch (error) { if (!(error instanceof CourseCopyError)) throw error; throw new AuthoringApiError(503, "invalid_course_copy_result", "A cópia não pôde ser confirmada; preserve o mesmo pedido para retomar."); }
  }

  async getCurrentMaintenance({ principal, limit = 100, deadlineAt = null }) {
    const result = first(await this.rpc("get_current_maintenance_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_limit: limit
    }, { deadlineAt, responseLimitBytes: 512 * 1024 }));
    if (!result || typeof result !== "object" || Array.isArray(result) ||
        result.contract !== "aralearn.current-maintenance.v1" ||
        result.role !== "administrator" ||
        !result.inventory || typeof result.inventory !== "object" ||
        !Array.isArray(result.inventory.items)) {
      throw new AuthoringApiError(
        503,
        "invalid_maintenance_state",
        "O serviço devolveu um estado de Manutenção inválido."
      );
    }
    return result;
  }

  async executeCurrentMaintenance({
    principal,
    operation,
    confirmed,
    limit = 100,
    classification = null,
    objectPath = null,
    deadlineAt = null
  }) {
    let result;
    if (operation === "run_retention") {
      result = first(await this.rpc("run_current_retention_for_actor_v1", {
        p_actor_id: principal.actorId,
        p_limit: limit,
        p_confirmed: confirmed
      }, { deadlineAt, timeoutMs: 60_000 }));
      if (result?.contract !== "aralearn.current-data-retention.v1") {
        throw new AuthoringApiError(
          503,
          "invalid_maintenance_state",
          "A retenção devolveu um resultado inválido."
        );
      }
    } else {
      const authorization = first(await this.rpc(
        "authorize_current_orphan_removal_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_classification: classification,
          p_object_path: objectPath,
          p_confirmed: confirmed
        },
        { deadlineAt }
      ));
      if (!authorization || authorization.authorized !== true ||
          authorization.contract !== "aralearn.current-maintenance-removal.v1" ||
          authorization.classification !== classification ||
          authorization.objectPath !== objectPath) {
        throw new AuthoringApiError(
          503,
          "invalid_maintenance_state",
          "A autorização de remoção do resíduo é inválida."
        );
      }
      await this.#deleteMaintenanceObject(
        authorization.bucketId,
        authorization.objectPath,
        { deadlineAt }
      );
      const completed = first(await this.rpc("complete_current_orphan_removal_for_actor_v1", {
        p_actor_id: principal.actorId, p_bucket_id: authorization.bucketId, p_object_path: authorization.objectPath
      }, { deadlineAt }));
      if (completed !== true) throw new AuthoringApiError(503, "invalid_maintenance_state", "A remoção física ainda não foi confirmada.");
      result = { ...authorization, removed: true };
    }
    return {
      contract: "aralearn.current-maintenance-action.v1",
      operation,
      result,
      state: await this.getCurrentMaintenance({ principal, limit: 100, deadlineAt })
    };
  }

  async createCourse({ principal, requestId, title, objective, deadlineAt = null }) {
    const result = first(await this.rpc("create_course_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_title: title,
      p_objective: objective,
      p_request_id: requestId
    }, { deadlineAt, retry: false }));
    return withDeepLink(result, this.publicAppUrl);
  }

  async getCourseContentReview({ principal, courseId, targetKind, targetId, deadlineAt = null }) {
    const value = first(await this.rpc("get_course_content_review_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_target_kind: targetKind, p_target_id: targetId
    }, { deadlineAt }));
    try { return normalizeCourseContentReview(value, { courseId, targetKind, targetId }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "A leitura de revisão não corresponde ao objeto."); }
  }

  async getCourseLearnerPass({ principal, courseId, scopeKind, scopeId, deadlineAt }) {
    const params = {
      p_actor_id: principal.actorId, p_course_id: courseId, p_scope_kind: scopeKind, p_scope_id: scopeId
    };
    // Cada lote confirmado sobrevive à perda da resposta. Só o último RPC
    // devolve a cobertura inteira, calculada em uma única versão do curso.
    let remaining = Infinity;
    while (deadlineAt == null || Date.now() < deadlineAt) {
      const value = first(await this.rpc("get_course_learner_pass_for_actor_v2", params, { deadlineAt }));
      if (value?.courseId === courseId && Array.isArray(value.targets) && !("pendingBases" in value)) return value;
      const count = value?.pendingBases;
      if (!Number.isSafeInteger(count) || count <= 0 || count >= remaining || Object.keys(value).length !== 1) break;
      remaining = count;
    }
    throw new AuthoringApiError(503, "course_service_unavailable",
      "A cobertura ainda não pôde ser conferida. Retome a revisão no mesmo recorte.");
  }

  async recordCourseLearnerPass({ principal, courseId, targetKind, targetId, expectedRevision, basisHash,
    pathHash, reading = null, report = null, requestId = null, deadlineAt }) {
    const value = first(await this.rpc("record_course_learner_pass_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision,
      p_target_kind: targetKind, p_target_id: targetId, p_basis_hash: basisHash, p_path_hash: pathHash,
      p_reading: reading, p_report: report, p_request_id: requestId
    }, { deadlineAt, retry: false }));
    if (typeof value?.idempotent !== "boolean") {
      throw new AuthoringApiError(503, "course_service_unavailable", "Repita o registro com a mesma referência e os mesmos dados.");
    }
    return report ? normalizeCourseContentInspection(value, { courseId, targetKind, targetId, expectedBasisHash: basisHash }) : value;
  }

  async getCourseContentInspection({ principal, courseId, targetKind, targetId, deadlineAt = null }) {
    const value = first(await this.rpc("get_course_ai_inspection_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_target_kind: targetKind, p_target_id: targetId
    }, { deadlineAt }));
    try { return normalizeCourseContentInspection(value, { courseId, targetKind, targetId }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "O parecer de inspeção não corresponde ao objeto."); }
  }

  async getCourseContentInspectionReceipt({ principal, courseId, targetKind, targetId, expectedBasisHash, report, requestId, deadlineAt = null }) {
    const normalized = normalizeCourseContentInspectionReport(report);
    const value = first(await this.rpc("get_course_ai_inspection_receipt_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_target_kind: targetKind, p_target_id: targetId,
      p_expected_basis_hash: expectedBasisHash, p_report: normalized, p_request_id: requestId
    }, { deadlineAt }));
    if (value === null) return null;
    try {
      const receipt = normalizeCourseContentInspection(value, { courseId, targetKind, targetId, expectedBasisHash });
      if (receipt.contract !== "aralearn.course-ai-inspection-change.v1" || receipt.idempotent !== true ||
          canonicalAuthoringValue(receipt.inspection.report) !== canonicalAuthoringValue(normalized)) throw new TypeError();
      return receipt;
    } catch { throw new AuthoringApiError(503, "course_service_unavailable", "O recibo de inspeção não corresponde à mesma tentativa."); }
  }

  async recordCourseContentInspection({ principal, courseId, targetKind, targetId, expectedBasisHash, report, requestId, deadlineAt = null }) {
    const normalized = normalizeCourseContentInspectionReport(report);
    const value = first(await this.rpc("record_course_ai_inspection_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_target_kind: targetKind, p_target_id: targetId,
      p_expected_basis_hash: expectedBasisHash, p_report: normalized, p_request_id: requestId
    }, { deadlineAt, retry: false }));
    try { return normalizeCourseContentInspection(value, { courseId, targetKind, targetId, expectedBasisHash }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "O parecer salvo precisa ser relido pela mesma referência."); }
  }

  async setCourseContentReview({ principal, courseId, targetKind, targetId, expectedBasisHash, reviewed, requestId, deadlineAt = null }) {
    const value = first(await this.rpc("set_course_content_review_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_target_kind: targetKind, p_target_id: targetId,
      p_expected_basis_hash: expectedBasisHash, p_reviewed: reviewed, p_request_id: requestId
    }, { deadlineAt, retry: false }));
    try { return normalizeCourseContentReviewChange(value, { courseId, targetKind, targetId, expectedBasisHash, reviewed }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "A revisão salva não pôde ser confirmada. Preserve a tentativa."); }
  }

  async setCourseContentReviewPolicy({ principal, courseId, expectedRevision, policy, requestId, deadlineAt = null }) {
    const value = first(await this.rpc("set_course_content_review_policy_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision,
      p_policy: policy, p_request_id: requestId
    }, { deadlineAt, retry: false }));
    try { return normalizeCourseContentReviewPolicyChange(value, { courseId, policy }); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "A política salva não pôde ser confirmada. Preserve a tentativa."); }
  }

  async commitCourseObservationCorrections({ principal, courseId, requestId, expectedRevision,
    expectedStudyUnitVersion = null, upserts, sourceAttributionApplications = [], applicationOrigin = null,
    observations, deadlineAt = null }) {
    const references = normalizeCourseAnchoredAnnotationsInputValue(() => normalizeCourseObservationCorrectionReferences(observations));
    if (!references.length) throw new AuthoringApiError(422, "invalid_course_observation_correction", "Identifique as versões tratadas pela correção.");
    const sources = normalizeCourseSourcesInputValue(() => normalizeSourceAttributionApplications(sourceAttributionApplications));
    const result = first(await this.rpc("commit_course_observation_corrections_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_expected_revision: expectedRevision,
      p_expected_study_unit_version: expectedStudyUnitVersion, p_upserts: upserts,
      p_source_attribution_applications: sources, p_channel: authoringChannel(principal),
      p_application_origin: applicationOrigin, p_request_id: requestId, p_observations: references
    }, { deadlineAt, timeoutMs: 40_000, retry: false }));
    const receipt = this.#observationCorrectionResult(result, { courseId, requestId });
    if (receipt.status !== "persisted" || JSON.stringify(receipt.observations.map(({ annotationId, annotationVersion, targetKind, targetId }) =>
      ({ annotationId, annotationVersion, targetKind, targetId }))) !== JSON.stringify(references)) {
      throw new AuthoringApiError(503, "course_service_unavailable", "A correção não confirmou as versões enviadas. Preserve a tentativa.");
    }
    return receipt;
  }

  #observationCorrectionResult(value, { courseId, requestId }) {
    const result = normalizeCourseAnchoredAnnotationsDatabaseValue(() => normalizeCourseObservationCorrection(value));
    if (result.courseId !== courseId || result.requestId !== requestId) {
      throw new AuthoringApiError(503, "course_service_unavailable", "O recibo pertence a outra correção.");
    }
    return result;
  }

  async getCourseObservationCorrection({ principal, courseId, requestId, deadlineAt = null }) {
    const result = first(await this.rpc("get_course_observation_correction_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_request_id: requestId
    }, { deadlineAt }));
    return this.#observationCorrectionResult(result, { courseId, requestId });
  }

  async confirmCourseObservationCorrection({ principal, courseId, requestId, confirmations, deadlineAt = null }) {
    const normalized = normalizeCourseAnchoredAnnotationsInputValue(() => normalizeCourseObservationCorrectionConfirmations(confirmations));
    const result = first(await this.rpc("confirm_course_observation_correction_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId, p_request_id: requestId, p_confirmations: normalized
    }, { deadlineAt, retry: false }));
    const receipt = this.#observationCorrectionResult(result, { courseId, requestId });
    if (receipt.status === "persisted" && normalized.some(confirmation => !receipt.observations.some(reference =>
      reference.annotationId === confirmation.annotationId && reference.annotationVersion === confirmation.annotationVersion &&
      reference.effectHash === confirmation.effectHash && (confirmation.targetKind === undefined ||
        reference.targetKind === confirmation.targetKind && reference.targetId === confirmation.targetId)))) {
      throw new AuthoringApiError(503, "course_service_unavailable", "A confirmação não corresponde às versões e aos efeitos enviados. Preserve a tentativa.");
    }
    return receipt;
  }

  async saveCourseCurricularMap({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    expectedPlanVersion,
    approved,
    curricularMap,
    requestFingerprint = null,
    deadlineAt = null
  }) {
    if (typeof approved !== "boolean" || !jsonRecord(curricularMap)) {
      throw new AuthoringApiError(
        422,
        "invalid_course_curricular_map",
        "O mapa curricular é inválido."
      );
    }
    const normalizedMap = structuredClone(curricularMap);
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify(requestFingerprint ?? {
      courseId,
      expectedCourseRevision,
      expectedPlanVersion,
      approved,
      curricularMap: normalizedMap
    })));
    const result = first(await this.rpc(
      "save_course_curricular_map_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_expected_course_revision: expectedCourseRevision,
        p_expected_plan_version: expectedPlanVersion,
        p_approved: approved,
        p_curricular_map: normalizedMap,
        p_request_id: requestId,
        p_request_hash: requestHash
      },
      { deadlineAt, timeoutMs: 40_000, responseLimitBytes: 32 * 1024, retry: false }
    ));
    const fields = new Set([
      "contract", "courseId", "courseRevision", "planVersion",
      "approval", "changed", "idempotent"
    ]);
    if (!exactRecord(result, fields) ||
        result.contract !== "aralearn.course-curricular-map-change.v1" ||
        result.courseId !== courseId ||
        result.approval !== (approved ? "approved" : "draft") ||
        typeof result.changed !== "boolean" || typeof result.idempotent !== "boolean" ||
        !positiveSafeInteger(result.courseRevision) ||
        !positiveSafeInteger(result.planVersion) ||
        result.courseRevision < expectedCourseRevision ||
        result.planVersion < expectedPlanVersion ||
        !result.idempotent && (
          result.courseRevision !== expectedCourseRevision + (result.changed ? 1 : 0) ||
          result.planVersion !== expectedPlanVersion + (result.changed ? 1 : 0)
        )) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação do mapa curricular é inválida."
      );
    }
    return withDeepLink(result, this.publicAppUrl, "planning");
  }

  async approveCourseCurricularMap({ principal, reference, courseId = null, deadlineAt = null }) {
    const basis = openMapApprovalReference(reference, principal);
    if (courseId !== null && basis.courseId !== courseId) {
      throw new AuthoringApiError(422, "invalid_map_approval_reference", "A referência pertence a outro curso.");
    }
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify(basis)));
    const validate = value => normalizeCurricularMapChange(value, { courseId: basis.courseId,
      expectedCourseRevision: basis.courseRevision, expectedPlanVersion: basis.planVersion, approval: "approved" });
    let result;
    try {
      result = first(await this.rpc("approve_course_curricular_map_for_actor_v1", {
        p_actor_id: principal.actorId, p_course_id: basis.courseId,
        p_expected_course_revision: basis.courseRevision, p_expected_plan_version: basis.planVersion,
        p_expected_basis_hash: basis.basisHash, p_request_id: basis.requestId, p_request_hash: requestHash
      }, { deadlineAt, timeoutMs: 40_000, responseLimitBytes: 32 * 1024, retry: false }));
      validate(result);
    } catch (error) {
      if (Number(error?.status) >= 400 && Number(error.status) < 500 && ![408, 425, 429].includes(Number(error.status))) throw error;
      let recovered = null;
      try {
        const receipt = first(await this.rpc("get_course_change_receipt_for_actor_v1", {
          p_actor_id: principal.actorId, p_course_id: basis.courseId, p_operation: "save_course_curricular_map_v1",
          p_request_id: basis.requestId, p_request_hash: requestHash
        }, { deadlineAt, responseLimitBytes: 32 * 1024 }));
        if (receipt?.status === "confirmed") recovered = validate(receipt.result);
      } catch { /* Preserve the original attempt when the reread also fails. */ }
      if (!recovered) throw new AuthoringApiError(409, "course_write_uncertain",
        "A aprovação ainda precisa ser reconciliada pela mesma referência.",
        { requestId: basis.requestId, targetCourseId: basis.courseId, operation: "approve_curricular_map" });
      result = recovered;
    }
    return withDeepLink(result, this.publicAppUrl, "planning");
  }

  async getCourseCurricularMap({ principal, courseId, deadlineAt = null }) {
    const value = first(await this.rpc("get_owned_course_curricular_map_for_actor_v1", {
      p_actor_id: principal.actorId, p_course_id: courseId
    }, { deadlineAt }));
    try {
      const { approvalBasis, ...read } = value;
      if (approvalBasis?.courseRevision !== read.courseRevision || approvalBasis?.planVersion !== read.planVersion) throw new TypeError("Base incoerente.");
      const mapApprovalReference = createMapApprovalReference({ principal, courseId, basis: approvalBasis });
      return normalizeCurricularMapRead({ ...read, mapApprovalReference, completeness: inspectCurricularMapCompleteness(read.map) }, courseId);
    } catch {
      throw new AuthoringApiError(503, "course_service_unavailable", "O mapa persistido não pôde ser verificado.");
    }
  }

  async saveCourseCurricularMapSlice({ principal, courseId, expectedCourseRevision, expectedPlanVersion, command, requestId, deadlineAt = null }) {
    let normalized;
    try { normalized = normalizeCurricularMapSlice(command); }
    catch (error) { throw new AuthoringApiError(422, "invalid_course_curricular_map_slice", error.message); }
    const fingerprint = { operation: "curricular_map_slice", courseId, expectedCourseRevision, expectedPlanVersion, command: normalized };
    const hash = await sha256Hex(new TextEncoder().encode(JSON.stringify(fingerprint)));
    const lookup = async () => {
      const receipt = first(await this.rpc("get_course_change_receipt_for_actor_v1", {
        p_actor_id: principal.actorId, p_course_id: courseId, p_operation: "save_course_curricular_map_v1",
        p_request_id: requestId, p_request_hash: hash
      }, { deadlineAt, responseLimitBytes: 32 * 1024 }));
      if (receipt?.status === "confirmed") {
        try { return normalizeCurricularMapChange(receipt.result, { courseId, expectedCourseRevision, expectedPlanVersion, approval: "draft" }); }
        catch { throw new AuthoringApiError(503, "course_service_unavailable", "O recibo não confirma este recorte curricular."); }
      }
      if (!exactRecord(receipt, new Set(["status"])) || receipt.status !== "absent") {
        throw new AuthoringApiError(503, "course_service_unavailable", "A tentativa do recorte não pôde ser reconciliada.");
      }
      return null;
    };
    const previous = await lookup();
    if (previous) return withDeepLink(previous, this.publicAppUrl, "planning");
    const current = await this.getCourseCurricularMap({ principal, courseId, deadlineAt });
    if (current.courseRevision !== expectedCourseRevision || current.planVersion !== expectedPlanVersion) {
      throw new AuthoringApiError(409, "stale_course_state", "O mapa mudou. Releia o recorte antes de editar.");
    }
    let map;
    try { map = applyCurricularMapSlice(current.map, normalized); }
    catch (error) { throw new AuthoringApiError(422, "invalid_course_curricular_map_slice", error.message); }
    try {
      return await this.saveCourseCurricularMap({ principal, courseId, expectedCourseRevision, expectedPlanVersion,
        approved: false, curricularMap: map, requestId, requestFingerprint: fingerprint, deadlineAt });
    } catch (error) {
      if (!(error instanceof TypeError) && Number(error?.status) < 500 && !["request_timeout", "course_service_unavailable"].includes(error?.code)) throw error;
      const confirmed = await lookup().catch(() => null);
      if (confirmed) return withDeepLink(confirmed, this.publicAppUrl, "planning");
      throw new AuthoringApiError(409, "course_write_uncertain", "O recorte ainda não teve confirmação. Preserve esta tentativa para reconciliar seu resultado.", {
        requestId, operation: "curricular_map_slice", targetCourseId: courseId
      });
    }
  }


  async saveCourseAuthoringPart({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    expectedPlanVersion,
    part,
    allowDraftMap = false,
    deadlineAt = null
  }) {
    let command;
    try { command = normalizeCourseAuthoringPartRequest({ courseId, requestId, expectedCourseRevision, expectedPlanVersion, part }); }
    catch (error) { throw new AuthoringApiError(422, "invalid_course_authoring_part", error.message); }
    const normalizedPart = command.part;
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify({
      courseId,
      expectedCourseRevision,
      expectedPlanVersion,
      part: normalizedPart
    })));
    const result = first(await this.rpc(
      "save_course_authoring_part_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_expected_course_revision: expectedCourseRevision,
        p_expected_plan_version: expectedPlanVersion,
        p_part: normalizedPart,
        p_request_id: requestId,
        p_request_hash: requestHash,
        p_allow_draft_map: allowDraftMap === true
      },
      { deadlineAt, timeoutMs: 40_000, responseLimitBytes: 32 * 1024, retry: false }
    ));
    let normalized;
    try { normalized = normalizeCourseAuthoringPartChange(result, command); }
    catch { throw new AuthoringApiError(503, "course_service_unavailable", "A confirmação da reorganização é inválida."); }
    return withDeepLink(normalized, this.publicAppUrl, "planning");
  }

  async applyCourseDesignCommand({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    command,
    deadlineAt = null
  }) {
    const normalizedCommand = normalizeCourseDesignInputValue(() =>
      normalizeCourseDesignCommand(command)
    );
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify({
      courseId,
      expectedCourseRevision,
      command: normalizedCommand
    })));
    const result = first(await this.rpc("apply_course_design_command_for_actor_v3", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_course_revision: expectedCourseRevision,
      p_command: normalizedCommand,
      p_request_id: requestId,
      p_request_hash: requestHash,
      p_channel: authoringChannel(principal)
    }, {
      deadlineAt,
      retry: false,
      timeoutMs: 40_000,
      responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES
    }));
    const normalized = normalizeCourseDesignDatabaseValue(() => normalizeCourseDesignChange(result));
    const expectedScope = normalizedCommand.scope || null;
    if (normalized.courseId !== courseId || normalized.requestId !== requestId ||
        normalized.change != null && (
          normalized.change.type !== normalizedCommand.type || expectedScope != null && (
            normalized.change.scope.kind !== expectedScope.kind ||
            normalized.change.scope.ref !== expectedScope.ref
          )
        )) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação do desenho não corresponde ao comando solicitado."
      );
    }
    return normalized;
  }

  async applyCourseDesignCommandBatch({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    commands,
    deadlineAt = null
  }) {
    const normalizedCommands = normalizeCourseDesignInputValue(() =>
      normalizeCourseDesignCommandBatch(commands)
    );
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify({
      courseId,
      expectedCourseRevision,
      commands: normalizedCommands
    })));
    const result = first(await this.rpc("apply_course_design_command_batch_for_actor_v3", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_course_revision: expectedCourseRevision,
      p_commands: normalizedCommands,
      p_request_id: requestId,
      p_request_hash: requestHash,
      p_channel: authoringChannel(principal)
    }, {
      deadlineAt,
      retry: false,
      timeoutMs: 40_000,
      responseLimitBytes: COURSE_DESIGN_RESPONSE_LIMIT_BYTES
    }));
    const normalized = normalizeCourseDesignDatabaseValue(() =>
      normalizeCourseDesignBatchChange(result)
    );
    const expectedFacts = normalizedCommands.map((command) => [
      command.type, command.scope.kind, command.scope.ref, command.parameterId ?? null
    ].join("\0")).sort();
    const actualFacts = normalized.changes.map((change) => [
      change.type, change.scope.kind, change.scope.ref, change.parameterId ?? null
    ].join("\0")).sort();
    const remainingFacts = new Map();
    for (const fact of expectedFacts) remainingFacts.set(fact, (remainingFacts.get(fact) ?? 0) + 1);
    const unexpectedFact = actualFacts.find((fact) => {
      const remaining = remainingFacts.get(fact) ?? 0;
      if (!remaining) return true;
      remainingFacts.set(fact, remaining - 1);
      return false;
    });
    if (normalized.courseId !== courseId || normalized.requestId !== requestId ||
        normalized.courseRevision !== expectedCourseRevision + normalized.changes.length ||
        unexpectedFact) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação do lote de desenho não corresponde aos comandos solicitados."
      );
    }
    return normalized;
  }

  async getCourseDesignBatchReceipt({ principal, courseId, requestId, deadlineAt = null }) {
    return await this.getCourseDesignRecoveryReceipt({ principal, courseId, requestId,
      operation: COURSE_DESIGN_BATCH_OPERATION, deadlineAt });
  }

  async getCourseDesignRecoveryReceipt({
    principal,
    courseId,
    requestId,
    operation,
    deadlineAt = null
  }) {
    const result = first(await this.rpc("get_course_design_recovery_receipt_for_actor_v1", {
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_operation: operation,
      p_request_id: requestId
    }, { deadlineAt, retry: false, responseLimitBytes: 256 * 1024 }));
    const normalized = normalizeCourseDesignDatabaseValue(() =>
      normalizeCourseDesignRecoveryReceipt(result, operation)
    );
    if (normalized.status === "confirmed" &&
        (normalized.result.courseId !== courseId || normalized.result.requestId !== requestId)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "O recibo recuperado pertence a outra tentativa de desenho."
      );
    }
    return normalized;
  }

  async executeCourseSourceCommand({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    command,
    deadlineAt = null
  }) {
    const normalizedCommand = normalizeCourseSourcesInputValue(() =>
      normalizeCourseSourceCommand(command)
    );
    if (normalizedCommand.type === "apply_source_bundle") {
      const bundleResult = first(await this.rpc(
        "execute_course_source_bundle_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          p_expected_revision: expectedCourseRevision,
          p_commands: normalizedCommand.commands,
          p_channel: authoringChannel(principal),
          p_request_id: requestId
        },
        {
          deadlineAt,
          retry: false,
          timeoutMs: 40_000,
          responseLimitBytes: COURSE_SOURCES_RESPONSE_LIMIT_BYTES
        }
      ));
      const normalized = normalizeCourseSourcesDatabaseValue(() =>
        normalizeCourseSourceBundleChange(bundleResult)
      );
      if (normalized.courseId !== courseId || normalized.requestId !== requestId ||
          normalized.courseRevision < expectedCourseRevision ||
          normalized.changed !== (normalized.courseRevision > expectedCourseRevision)) {
        throw new AuthoringApiError(
          503,
          "course_service_unavailable",
          "A confirmação do pacote de Fontes não corresponde ao comando solicitado."
        );
      }
      return normalized;
    }
    const execute = () => this.rpc(
      normalizedCommand.type === "remove_pdf"
        ? "remove_course_source_pdf_for_actor_v1"
        : "execute_course_source_command_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_expected_revision: expectedCourseRevision,
        p_command: normalizedCommand,
        p_channel: authoringChannel(principal),
        p_request_id: requestId
      }, {
        deadlineAt,
        retry: false,
        timeoutMs: 40_000,
        responseLimitBytes: COURSE_SOURCES_RESPONSE_LIMIT_BYTES
      }
    );
    const result = first(await execute());
    const normalized = normalizeCourseSourcesDatabaseValue(() =>
      normalizeCourseSourceChange(result)
    );
    if (normalized.courseId !== courseId || normalized.requestId !== requestId ||
        normalized.courseRevision !==
          expectedCourseRevision + (normalized.changed ? 1 : 0) ||
        normalized.change != null && (
          normalized.change.type !== normalizedCommand.type ||
          normalized.change.subjectId !== courseSourceCommandSubjectId(normalizedCommand, courseId) ||
          normalizedCommand.type === "set_target_sources" &&
            normalized.change.targetVersion !== normalizedCommand.expectedTargetVersion
        )) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação de Fontes não corresponde ao comando solicitado."
      );
    }
    if (normalizedCommand.type === "remove_pdf") {
      await this.#deleteRemovedCourseSourcePdf({
        principal,
        courseId,
        requestId,
        deadlineAt
      });
    }
    return normalized;
  }

  async executeCourseAnchoredAnnotationCommand({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    command,
    deadlineAt = null
  }) {
    const normalizedCommand = normalizeCourseAnchoredAnnotationsInputValue(() =>
      normalizeCourseAnchoredAnnotationCommand(command)
    );
    const requiresCourseRevision = new Set([
      "create_anchored_annotation",
      "retarget_anchored_annotation",
      "correct_anchored_annotation_subjects"
    ]).has(normalizedCommand.type);
    if (requiresCourseRevision !== (expectedCourseRevision !== null)) {
      throw new AuthoringApiError(
        422,
        "invalid_course_anchored_annotation_command",
        requiresCourseRevision
          ? "O comando exige a revisão corrente do Curso."
          : "O comando usa somente a versão da observação."
      );
    }
    const channel = anchoredAnnotationChannel(principal);
    let result;
    try {
      result = first(await this.rpc(
        "execute_course_anchored_annotation_command_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          p_expected_course_revision: expectedCourseRevision,
          p_command: normalizedCommand,
          p_channel: channel,
          p_request_id: requestId
        },
        {
          deadlineAt,
          timeoutMs: 40_000,
          retry: false,
          responseLimitBytes: COURSE_ANCHORED_ANNOTATIONS_RESPONSE_LIMIT_BYTES
        }
      ));
    } catch (error) {
      throw courseAnchoredAnnotationsResponseFailure(error);
    }
    const normalized = normalizeCourseAnchoredAnnotationsDatabaseValue(() =>
      normalizeCourseAnchoredAnnotationChange(result)
    );
    const annotation = normalized.annotation;
    if (normalized.courseId !== courseId || normalized.requestId !== requestId ||
        expectedCourseRevision !== null && (
          normalized.idempotent
            ? normalized.courseRevision < expectedCourseRevision
            : normalized.courseRevision !== expectedCourseRevision
        ) ||
        annotation !== null && (
          annotation.courseId !== courseId ||
          annotation.annotationId !== normalizedCommand.annotationId
        ) ||
        normalizedCommand.type === "create_anchored_annotation" &&
          annotation !== null && (
            annotation.target.kind !== normalizedCommand.target.kind ||
            annotation.target.id !== normalizedCommand.target.id ||
            annotation.provenance.origin !== "author" ||
            annotation.provenance.channel !== channel
          )) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação da observação não corresponde ao comando solicitado."
      );
    }
    return normalized;
  }

  async createCourseAnchoredAnnotations({
    principal,
    courseId,
    requestId,
    expectedCourseRevision,
    commands,
    deadlineAt = null
  }) {
    if (!Array.isArray(commands) || commands.length < 1 || commands.length > 64) {
      throw new AuthoringApiError(
        422,
        "invalid_course_anchored_annotation_batch",
        "Informe de 1 a 64 Observações para registrar."
      );
    }
    const normalizedCommands = commands.map((command) =>
      normalizeCourseAnchoredAnnotationsInputValue(() =>
        normalizeCourseAnchoredAnnotationCommand(command)
      ));
    if (normalizedCommands.some(({ type }) => type !== "create_anchored_annotation") ||
        new Set(normalizedCommands.map(({ annotationId }) => annotationId)).size !==
          normalizedCommands.length ||
        new Set(normalizedCommands.map(({ target }) => `${target.kind}\0${target.id}`)).size !==
          normalizedCommands.length) {
      throw new AuthoringApiError(
        422,
        "invalid_course_anchored_annotation_batch",
        "O registro em lote precisa criar uma Observação distinta por alvo."
      );
    }
    let result;
    try {
      result = first(await this.rpc(
        "create_course_anchored_annotations_for_actor_v1",
        {
          p_actor_id: principal.actorId,
          p_course_id: courseId,
          p_expected_course_revision: expectedCourseRevision,
          p_commands: normalizedCommands,
          p_channel: anchoredAnnotationChannel(principal),
          p_request_id: requestId
        },
        {
          deadlineAt,
          timeoutMs: 40_000,
          retry: false,
          responseLimitBytes: 32 * 1024
        }
      ));
    } catch (error) {
      throw courseAnchoredAnnotationsResponseFailure(error);
    }
    const fields = new Set([
      "contract", "courseId", "courseRevision", "annotationSetVersion",
      "requestId", "idempotent", "changed", "createdCount"
    ]);
    if (!jsonRecord(result) || Object.keys(result).length !== fields.size ||
        Object.keys(result).some((field) => !fields.has(field)) ||
        result.contract !== "aralearn.course-anchored-annotations-change.v1" ||
        result.courseId !== courseId || result.courseRevision !== expectedCourseRevision ||
        result.requestId !== requestId || typeof result.idempotent !== "boolean" ||
        result.changed !== true || result.createdCount !== normalizedCommands.length ||
        !Number.isSafeInteger(result.annotationSetVersion) ||
        result.annotationSetVersion < normalizedCommands.length) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação do registro de Observações é inválida."
      );
    }
    return result;
  }

  async materializeCourseAuthoringPart({
    principal,
    courseId,
    authoringPartId,
    requestId,
    expectedCourseRevision,
    expectedAuthoringPartVersion,
    planItemUpserts = [],
    targetPlanItems = [],
    units,
    explanations,
    placements,
    complete = true,
    allowDraftMap = false,
    deadlineAt = null
  }) {
    if (!Array.isArray(planItemUpserts) || planItemUpserts.length > 256 ||
        !Array.isArray(targetPlanItems) || targetPlanItems.length < 1 ||
        targetPlanItems.length > 64 ||
        !Array.isArray(units) || units.length > 64 || (!complete && units.length < 1) ||
        !Array.isArray(explanations) || explanations.length > 64 || !Array.isArray(placements) ||
        placements.length < units.length || (complete && units.length === 0 && placements.length === 0) ||
        typeof complete !== "boolean") {
      throw new AuthoringApiError(
        422,
        "invalid_course_part_materialization",
        "A Parte aceita de 1 a 64 Unidades novas ou alteradas; a conclusão pode reutilizar o acumulado."
      );
    }
    const normalizedPlanItemUpserts = structuredClone(planItemUpserts);
    const normalizedTargetPlanItems = structuredClone(targetPlanItems);
    const normalizedUnits = structuredClone(units);
    const normalizedExplanations = structuredClone(explanations);
    const normalizedPlacements = structuredClone(placements);
    if (new TextEncoder().encode(JSON.stringify({
      planItemUpserts: normalizedPlanItemUpserts,
      targetPlanItems: normalizedTargetPlanItems,
      units: normalizedUnits,
      explanations: normalizedExplanations, placements: normalizedPlacements, complete
    })).byteLength > 1_500_000) {
      throw new AuthoringApiError(
        413,
        "course_part_materialization_too_large",
        "A Parte excede o limite de materialização atômica."
      );
    }
    const requestHash = await sha256Hex(new TextEncoder().encode(JSON.stringify({
      courseId,
      authoringPartId,
      expectedCourseRevision,
      expectedAuthoringPartVersion,
      planItemUpserts: normalizedPlanItemUpserts,
      targetPlanItems: normalizedTargetPlanItems,
      units: normalizedUnits,
      explanations: normalizedExplanations, placements: normalizedPlacements, complete
    })));
    const result = first(await this.rpc(
      "materialize_course_authoring_part_for_actor_v2",
      {
        p_actor_id: principal.actorId,
        p_course_id: courseId,
        p_authoring_part_id: authoringPartId,
        p_expected_course_revision: expectedCourseRevision,
        p_expected_authoring_part_version: expectedAuthoringPartVersion,
        p_plan_item_upserts: normalizedPlanItemUpserts,
        p_target_plan_items: normalizedTargetPlanItems,
        p_units: normalizedUnits,
        p_explanations: normalizedExplanations,
        p_placements: normalizedPlacements,
        p_complete: complete,
        p_request_id: requestId,
        p_request_hash: requestHash,
        p_allow_draft_map: allowDraftMap === true
      },
      {
        deadlineAt,
        timeoutMs: 60_000,
        retry: false,
        responseLimitBytes: 32 * 1024
      }
    ));
    const allowed = new Set([
      "contract", "courseId", "courseRevision", "authoringPartId",
      "changed", "studyUnitCount", "idempotent"
    ]);
    if (!jsonRecord(result) ||
        Object.keys(result).length !== allowed.size ||
        Object.keys(result).some((field) => !allowed.has(field)) ||
        result.contract !== "aralearn.course-part-materialization.v1" ||
        result.courseId !== courseId || result.authoringPartId !== authoringPartId ||
        result.studyUnitCount !== normalizedUnits.length ||
        typeof result.changed !== "boolean" || typeof result.idempotent !== "boolean" ||
        !Number.isSafeInteger(result.courseRevision) ||
        result.courseRevision < expectedCourseRevision ||
        !result.idempotent &&
          result.courseRevision !== expectedCourseRevision + (result.changed ? 1 : 0)) {
      throw new AuthoringApiError(
        503,
        "course_service_unavailable",
        "A confirmação da materialização da Parte é inválida."
      );
    }
    return {
      ...result,
      deepLink: `${this.publicAppUrl}/#/authoring/courses/${encodeURIComponent(courseId)}` +
        `?section=content${normalizedUnits.length
          ? `&studyUnitId=${encodeURIComponent(normalizedUnits[0].studyUnitId)}` : ""}`
    };
  }

  // Consulta somente-leitura do recibo da materialização. Não materializa, não
  // apaga e não reaplica: distingue recibo confirmado, escrita em voo, ausência
  // de recibo e recibo expirado. O leitor genérico com hash obrigatório
  // (get_course_change_receipt_for_actor_v1) permanece intocado.
  async getCoursePartMaterializationReceipt({ principal, courseId, requestId, deadlineAt = null }) {
    if (typeof courseId !== "string" || !UUID_PATTERN.test(courseId) ||
        typeof requestId !== "string" || !INTERNAL_REQUEST_ID_PATTERN.test(requestId)) {
      throw new AuthoringApiError(422, "invalid_materialization_recovery",
        "Use a recuperação exata devolvida pela materialização deste curso.");
    }
    const value = first(await this.rpc(
      "get_course_part_materialization_receipt_for_actor_v1",
      { p_actor_id: principal.actorId, p_course_id: courseId, p_request_id: requestId },
      { deadlineAt, responseLimitBytes: 32 * 1024 }
    ));
    return this.#partMaterializationReceipt(value, { courseId, requestId });
  }

  #partMaterializationReceipt(value, { courseId, requestId }) {
    if (!jsonRecord(value) ||
        value.contract !== "aralearn.course-part-materialization-receipt.v1" ||
        !new Set(["confirmed", "in_flight", "not_recorded", "expired"]).has(value.status) ||
        value.courseId !== courseId || value.requestId !== requestId) {
      throw new AuthoringApiError(503, "course_service_unavailable",
        "A consulta da materialização não pôde ser verificada.");
    }
    if (value.status !== "confirmed") return { status: value.status };
    const result = value.result;
    const allowed = new Set(["contract", "courseId", "courseRevision", "authoringPartId",
      "changed", "studyUnitCount", "idempotent"]);
    if (!jsonRecord(result) || Object.keys(result).length !== allowed.size ||
        Object.keys(result).some((field) => !allowed.has(field)) ||
        result.contract !== "aralearn.course-part-materialization.v1" ||
        result.courseId !== courseId || !UUID_PATTERN.test(String(result.authoringPartId)) ||
        typeof result.changed !== "boolean" || result.idempotent !== true ||
        !Number.isSafeInteger(result.courseRevision) || result.courseRevision < 1 ||
        !Number.isSafeInteger(result.studyUnitCount) || result.studyUnitCount < 0) {
      throw new AuthoringApiError(503, "course_service_unavailable",
        "O recibo da materialização é inválido.");
    }
    return { status: "confirmed", result: structuredClone(result) };
  }

  // Descoberta somente-leitura das tentativas de materialização desta Parte no
  // Curso, em páginas com continuação. Localiza o recibo do próprio ator quando a
  // resposta se perdeu antes do corpo e o requestId não é conhecido, sem escrever,
  // sem apagar, sem reaplicar e sem eleger a tentativa mais recente. Os totais do
  // recorte vêm do banco: a página nunca decide sozinha se há ambiguidade.
  async discoverCoursePartMaterializationReceipts({ principal, courseId, authoringPartId = null,
    cursor = null, deadlineAt = null }) {
    if (typeof courseId !== "string" || !UUID_PATTERN.test(courseId) ||
        authoringPartId !== null &&
          (typeof authoringPartId !== "string" || !UUID_PATTERN.test(authoringPartId)) ||
        cursor !== null && (typeof cursor !== "string" ||
          !/^[01]\|[0-9]{1,19}\|[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(cursor))) {
      throw new AuthoringApiError(422, "invalid_materialization_discovery",
        "Informe o Curso e, quando conhecida, a Parte, com a continuação devolvida pela própria descoberta.");
    }
    const value = first(await this.rpc(
      "discover_course_part_materialization_receipts_for_actor_v1",
      { p_actor_id: principal.actorId, p_course_id: courseId, p_authoring_part_id: authoringPartId,
        p_limit: 32, p_cursor: cursor },
      { deadlineAt, responseLimitBytes: 96 * 1024 }
    ));
    return this.#partMaterializationDiscovery(value, { courseId, authoringPartId, cursor });
  }

  #partMaterializationDiscovery(value, { courseId, authoringPartId, cursor: fromCursor }) {
    const failure = () => new AuthoringApiError(503, "course_service_unavailable",
      "A descoberta do recibo da materialização não pôde ser verificada.");
    if (!jsonRecord(value) ||
        value.contract !== "aralearn.course-part-materialization-discovery.v1" ||
        value.courseId !== courseId ||
        String(value.authoringPartId ?? "").toLowerCase() !== String(authoringPartId ?? "").toLowerCase() ||
        !["candidate", "ambiguous", "none"].includes(value.status) ||
        !Array.isArray(value.items) || value.items.length > 32 ||
        !Number.isSafeInteger(value.candidateCount) || value.candidateCount < 0 ||
        !Number.isSafeInteger(value.expiredCount) || value.expiredCount < 0 ||
        !Number.isSafeInteger(value.illegible) || value.illegible < 0 ||
        typeof value.hasMore !== "boolean") throw failure();
    const cursor = value.nextCursor ?? null;
    if (cursor !== null && (typeof cursor !== "string" ||
        !/^[01]\|[0-9]{1,19}\|[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(cursor))) throw failure();
    // Continuação e fim de recorte são a mesma afirmação vista de dois lados.
    if (value.hasMore !== (cursor !== null)) throw failure();
    const items = value.items.map((item) => {
      if (!jsonRecord(item) || Object.keys(item).length !== 7 ||
          typeof item.requestId !== "string" || !INTERNAL_REQUEST_ID_PATTERN.test(item.requestId) ||
          typeof item.authoringPartId !== "string" || !UUID_PATTERN.test(item.authoringPartId) ||
          !Number.isSafeInteger(item.courseRevision) || item.courseRevision < 1 ||
          typeof item.changed !== "boolean" ||
          !Number.isSafeInteger(item.studyUnitCount) || item.studyUnitCount < 0 ||
          typeof item.expired !== "boolean" || typeof item.createdAt !== "string" ||
          !Number.isFinite(Date.parse(item.createdAt))) return null;
      return { requestId: item.requestId, authoringPartId: item.authoringPartId.toLowerCase(),
        courseRevision: item.courseRevision, changed: item.changed,
        studyUnitCount: item.studyUnitCount, createdAt: item.createdAt, expired: item.expired };
    });
    if (items.includes(null)) throw failure();
    if (new Set(items.map(item => item.requestId)).size !== items.length) throw failure();
    const shown = items.filter(item => !item.expired).length;
    // A página não reivindica mais tentativas do que o recorte tem, e a vigente
    // única precisa estar nela: as vigentes vêm antes das expiradas.
    if (shown > value.candidateCount || items.length - shown > value.expiredCount) throw failure();
    if ((value.status === "candidate") !== (value.candidateCount === 1)) throw failure();
    if (value.status === "ambiguous" && value.candidateCount < 2) throw failure();
    // A unicidade é do recorte: a vigente única abre a leitura, mas uma página
    // posterior pode conter apenas recibos fora de vigência.
    if (value.status === "candidate" && fromCursor === null && shown !== 1) throw failure();
    if (value.status === "candidate" && shown > 1) throw failure();
    if (value.status === "none" && shown !== 0) throw failure();
    if (authoringPartId !== null && items.some(item =>
      item.authoringPartId !== authoringPartId.toLowerCase())) throw failure();
    return { status: value.status, items, candidateCount: value.candidateCount,
      expiredCount: value.expiredCount, illegible: value.illegible, hasMore: value.hasMore,
      nextCursor: cursor };
  }

  async commitCourseComposition({
    principal,
    courseId,
    requestId,
    expectedRevision,
    expectedStudyUnitVersion = null,
    expectedMicrosequenceVersion = null,
    applicationOrigin = null,
    upserts = [],
    deletes = [],
    sourceAttributionApplications = [],
    courseMetadata = null,
    deadlineAt = null
  }) {
    const channel = authoringChannel(principal);
    const hasExpectedStudyUnitVersion = expectedStudyUnitVersion !== null;
    const hasApplicationOrigin = applicationOrigin !== null;
    const explanationApplication = channel === "application" && expectedMicrosequenceVersion !== null &&
      !hasExpectedStudyUnitVersion && applicationOrigin === "manual" &&
      Number.isSafeInteger(expectedMicrosequenceVersion) && expectedMicrosequenceVersion > 0 &&
      upserts.length === 1 && upserts[0]?.entityType === "microsequence" &&
      deletes.length === 0 && courseMetadata === null;
    const contextualApplication = channel === "application" &&
      hasExpectedStudyUnitVersion && hasApplicationOrigin;
    const genericApplication = channel === "application" &&
      !hasExpectedStudyUnitVersion && !hasApplicationOrigin;
    if (expectedMicrosequenceVersion !== null && !explanationApplication ||
      channel === "application" && !genericApplication && !explanationApplication && (
      !contextualApplication ||
      !new Set(["manual", "provider_assistance"]).has(applicationOrigin) ||
      !Number.isSafeInteger(expectedStudyUnitVersion) || expectedStudyUnitVersion < 1 ||
      upserts.length !== 1 || upserts[0]?.entityType !== "study_unit" ||
      deletes.length !== 0
    ) || channel === "mcp" && (
      applicationOrigin !== null || expectedStudyUnitVersion !== null
    )) {
      throw new AuthoringApiError(
        422,
        "invalid_course_composition_origin",
        "A origem ou o escopo da composição é inválido."
      );
    }
    let metadata = null;
    if (courseMetadata !== null) {
      if (hasExpectedStudyUnitVersion || hasApplicationOrigin) {
        throw new AuthoringApiError(422, "invalid_course_metadata", "A edição focal não altera a identidade do curso.");
      }
      try { metadata = normalizeCourseMetadata(courseMetadata); }
      catch { throw new AuthoringApiError(422, "invalid_course_metadata", "A identidade do curso é inválida."); }
    }
    const normalizedApplications = normalizeCourseSourcesInputValue(() =>
      normalizeSourceAttributionApplications(sourceAttributionApplications)
    );
    const rpcInput = {
      ...(metadata === null ? {} : { p_course_metadata: metadata }),
      p_actor_id: principal.actorId,
      p_course_id: courseId,
      p_expected_revision: expectedRevision,
      p_expected_study_unit_version: expectedStudyUnitVersion,
      ...(expectedMicrosequenceVersion === null ? {} : { p_expected_microsequence_version: expectedMicrosequenceVersion }),
      p_upserts: upserts,
      p_deletes: deletes,
      p_source_attribution_applications: normalizedApplications,
      p_channel: channel,
      p_application_origin: applicationOrigin,
      p_request_id: requestId
    };
    const result = first(await this.rpc(
      "commit_course_composition_for_actor_v1",
      rpcInput,
      { deadlineAt, timeoutMs: 40_000, retry: false }
    ));
    return withDeepLink(result, this.publicAppUrl);
  }

  async recoverOwnedCourseCopy({
    principal,
    sourceCourseId,
    requestId,
    expectedSourceCourseRevision,
    expectedStudyUnitVersion,
    didacticMicrosequenceId,
    studyUnit,
    applicationOrigin,
    deadlineAt = null
  }) {
    if (authoringChannel(principal) !== "application" ||
        strictUuid(sourceCourseId) !== sourceCourseId ||
        !positiveSafeInteger(expectedSourceCourseRevision) ||
        !positiveSafeInteger(expectedStudyUnitVersion) ||
        typeof didacticMicrosequenceId !== "string" ||
        !didacticMicrosequenceId || didacticMicrosequenceId !== didacticMicrosequenceId.trim() ||
        [...didacticMicrosequenceId].length > 240 ||
        !new Set(["manual", "provider_assistance"]).has(applicationOrigin)) {
      throw new AuthoringApiError(
        422,
        "invalid_owned_course_copy_recovery",
        "A consulta de recuperação é inválida."
      );
    }
    const { validateCourseEntityContent } = await import(
      "../aralearn/runtime/domain/courseEntities.js"
    );
    const validation = validateCourseEntityContent("study_unit", studyUnit);
    if (!validation.valid) {
      throw new AuthoringApiError(
        422,
        "invalid_course_contract",
        "A Unidade não satisfaz o contrato didático do Curso.",
        { errors: validation.errors.slice(0, 12) }
      );
    }
    const normalizedStudyUnit = validation.normalized;
    const content = { ...normalizedStudyUnit };
    delete content.id;
    delete content.position;
    const upsert = {
      entityType: "study_unit",
      entityId: normalizedStudyUnit.id,
      parentType: "microsequence",
      parentId: didacticMicrosequenceId,
      position: normalizedStudyUnit.position,
      content
    };
    const raw = await this.rpc(
      "recover_owned_course_copy_for_actor_v1",
      {
        p_actor_id: principal.actorId,
        p_source_course_id: sourceCourseId,
        p_expected_source_revision: expectedSourceCourseRevision,
        p_expected_study_unit_version: expectedStudyUnitVersion,
        p_upsert: upsert,
        p_application_origin: applicationOrigin,
        p_request_id: requestId
      },
      { deadlineAt, timeoutMs: 40_000 }
    );
    const { normalizeOwnedCourseCopyRecoveryReceipt } = await import(
      "../aralearn/runtime/domain/courseComposition.js"
    );
    try {
      return normalizeOwnedCourseCopyRecoveryReceipt(first(raw), {
        sourceCourseId, requestId, expectedSourceCourseRevision, expectedStudyUnitVersion,
        didacticMicrosequenceId, studyUnit: normalizedStudyUnit, origin: applicationOrigin
      });
    } catch {
      throw new AuthoringApiError(503, "course_service_unavailable", "Resposta de recuperação inválida.");
    }
  }

  async compareCourseAuthoring({ principal, left, right, deadlineAt = null }) {
    const selection = normalizeCourseAuthoringAnalyticsInputValue(() => normalizeCourseAuthoringComparisonRequest({ left, right }));
    if (selection.left.courseId === selection.right.courseId && selection.left.expectedRevision !== selection.right.expectedRevision) {
      throw new AuthoringApiError(409, "stale_course_state", "Um curso não pode ser comparado em edições diferentes.");
    }
    const readings = [];
    for (const item of [selection.left, selection.right]) {
      readings.push(await this.getCourseAuthoringAnalytics({ principal, courseId: item.courseId, expectedCourseRevision: item.expectedRevision, query: { scope: item.scope }, deadlineAt }));
    }
    // Both fixed revisions must still be current after the last read; ACL is rechecked by the owner reader.
    for (const item of [selection.left, selection.right]) {
      const current = await this.getCourse({ principal, courseId: item.courseId, includeOutline: false, deadlineAt });
      if (current?.courseId !== item.courseId || current.revision !== item.expectedRevision) throw new AuthoringApiError(409, "stale_course_state", "Um dos cursos mudou; releia a comparação.");
    }
    return normalizeCourseAuthoringAnalyticsDatabaseValue(() => buildCourseAuthoringComparison({ left: readings[0], right: readings[1] }));
  }

  async getCourseAuthoringExport({ principal, courseId, expectedRevision, scope = { kind: "course", ref: null }, deadlineAt = null }) {
    const selection = normalizeCourseAuthoringAnalyticsInputValue(() => normalizeCourseAuthoringSelection({ courseId, expectedRevision, scope }));
    let analytics = await this.getCourseAuthoringAnalytics({ principal, courseId, expectedCourseRevision: selection.expectedRevision,
      query: { scope: selection.scope }, responseLimitBytes: COURSE_AUTHORING_EXPORT_ANALYTICS_RESPONSE_LIMIT_BYTES, deadlineAt });
    if (!normalizedAuthoringAnalyticsReads.has(analytics)) {
      analytics = normalizeCourseAuthoringAnalyticsPage(analytics, {
        expectedCourseId: courseId,
        expectedRevision: selection.expectedRevision,
        expectedQuery: { scope: selection.scope }
      });
    }
    const course = await this.getCourse({ principal, courseId, includeOutline: false, deadlineAt });
    if (course?.courseId !== courseId || course.revision !== expectedRevision) throw new AuthoringApiError(409, "stale_course_state", "O curso mudou; releia antes de exportar.");
    const rows = []; const cursors = new Set(); let cursor = null; let bytes = 0;
    for (;;) {
      const page = await this.listCourseEntities({ principal, courseId, expectedRevision, limit: 50, afterEntityType: cursor?.entityType ?? null, afterEntityId: cursor?.entityId ?? null, deadlineAt });
      if (page?.contract !== "aralearn.course-entities.v1" || page.courseId !== courseId || page.revision !== expectedRevision || !Array.isArray(page.items) || typeof page.hasMore !== "boolean" || (page.hasMore ? !page.nextCursor : page.nextCursor != null)) throw new AuthoringApiError(503, "course_service_unavailable", "A exportação recebeu uma página inconsistente.");
      bytes += new TextEncoder().encode(JSON.stringify(page.items)).byteLength;
      if (bytes > COURSE_AUTHORING_EXPORT_MAX_BYTES) throw new AuthoringApiError(413, "course_export_too_large", "A exportação excede o limite de 32 MiB.");
      rows.push(...page.items);
      if (!page.hasMore) break;
      cursor = page.nextCursor;
      const key = JSON.stringify(cursor);
      if (!page.items.length || cursors.has(key) || typeof cursor.entityType !== "string" || typeof cursor.entityId !== "string") throw new AuthoringApiError(503, "course_service_unavailable", "A paginação da exportação não avançou.");
      cursors.add(key);
    }
    const explanationSources = [];
    for (const row of rows.filter(row => row.entityType === "microsequence" && row.content?.explanation)) {
      const read = await this.getCourseSources({ principal, courseId, expectedRevision,
        mode: "target", sourceId: null, targetKind: "microsequence_explanation", targetId: row.entityId,
        cursor: null, limit: 1, deadlineAt });
      explanationSources.push(normalizedCourseSourceReads.has(read) ? read :
        normalizeCourseSourcesDatabaseValue(() => normalizeCourseSourcesRead(read)));
    }
    const current = await this.getCourse({ principal, courseId, includeOutline: false, deadlineAt });
    if (current?.courseId !== courseId || current.revision !== expectedRevision) throw new AuthoringApiError(409, "stale_course_state", "O curso mudou durante a exportação.");
    let result;
    try {
      result = assembleCourseAuthoringExportFromValidatedInputs({ analytics, document: composeCourseDocument({ id: courseId, title: course.title, goal: course.goal }, rows, { allowIncompleteCurriculum: true }), explanationSources,
        appliedExplanationBases: collectAppliedExplanationBases(rows, courseId),
        contentReviews: rows.filter(row => row.contentReview != null && (row.entityType === "study_unit" || row.entityType === "microsequence" && row.content?.explanation))
          .map(row => ({ targetKind: row.entityType === "study_unit" ? "study_unit" : "microsequence_explanation", targetId: row.entityId, contentReview: row.contentReview })) });
    } catch {
      throw new AuthoringApiError(503, "course_service_unavailable", "O serviço devolveu um artefato de curso inválido.");
    }
    try { serializeCourseAuthoringExport(result); }
    catch { throw new AuthoringApiError(413, "course_export_too_large", "A exportação excede o limite de 32 MiB."); }
    return recordValidatedCourseAuthoringExport(result);
  }
}
