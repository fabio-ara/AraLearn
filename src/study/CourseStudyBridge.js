import { practicesForEdit, requiredRepresentations } from "../domain/courseDesignParameters.js";

export class CourseStudyBridge {
  constructor({ controller } = {}) {
    if (!controller || typeof controller.listCourses !== "function" ||
        typeof controller.loadCourseDocument !== "function" ||
        typeof controller.clearCourse !== "function") {
      throw new TypeError("Controlador canônico de cursos obrigatório para Estudo.");
    }
    this.controller = controller;
  }

  listAccessibleCourses(options = {}) {
    return this.controller.listCourses(options);
  }

  async loadAssistanceConfiguration(courseId, { scope, selectedIds }) {
    const design = await this.controller.loadCourseDesign(courseId, { scope, limit: scope.kind === "lesson" ? 32 : 1 });
    if (scope.kind === "lesson" && !design.targetPlanItems) {
      // O vínculo é da microssequência. A lição só delimita a seleção.
      const ids = new Set(selectedIds ?? design.scopeContext.children.map(child => child.ref));
      if (!selectedIds && design.scopeContext.hasMoreChildren) {
        throw new Error("Selecione as microssequências que deseja editar.");
      }
      const required = [];
      const practiceByUnit = new Map();
      let plan;
      for (const ref of ids) {
        const child = { kind: "didactic_microsequence", ref };
        const subdesign = await this.controller.loadCourseDesign(courseId, { scope: child, limit: 1 });
        if (subdesign.courseId !== courseId || subdesign.courseRevision !== design.courseRevision) {
          throw new Error("O planejamento mudou. Sincronize e reabra a assistência.");
        }
        if (!subdesign.targetPlanItems?.evidenceRequirementIds?.length) continue;
        plan ??= await this.controller.loadAuthoringPlan(courseId);
        const data = await this.assistanceRequirements(courseId, child, subdesign, plan);
        for (const item of data.requiredRepresentations) required.push({ ...item, microsequenceId: ref });
        for (const [id, links] of data.practiceByUnit) practiceByUnit.set(id, links);
      }
      return { ...design, requiredRepresentations: required, practiceByUnit };
    }
    if (!design.targetPlanItems?.evidenceRequirementIds?.length) return design;
    return this.assistanceRequirements(courseId, scope, design, await this.controller.loadAuthoringPlan(courseId));
  }

  async assistanceRequirements(courseId, scope, design, plan) {
    const links = design.targetPlanItems?.evidenceRequirementIds;
    if (plan.courseRevision !== design.courseRevision || plan.courseId !== courseId) {
      throw new Error("O planejamento mudou. Sincronize e reabra a assistência.");
    }
    const requirements = requiredRepresentations(plan.plan, links);
    const practiceByUnit = new Map();
    if (requirements.some(item => item.unidades.length)) {
      const micro = scope.kind !== "study_unit" ? scope
        : design.scopeContext.ancestors.find(item => item.kind === "didactic_microsequence");
      if (!micro?.ref) throw new Error("Reabra a assistência na microssequência.");
      const seen = new Set();
      let cursor = null;
      do {
        const page = await this.controller.loadAuthoringStudyUnits(courseId, {
          expectedRevision: design.courseRevision, scope: { kind: micro.kind, id: micro.ref },
          cursor, limit: 24
        });
        if (page.courseId !== courseId || page.courseRevision !== design.courseRevision ||
            page.offline || page.stale || page.hasMore && (!page.nextCursor?.studyUnitId ||
              seen.has(page.nextCursor.studyUnitId))) {
          throw new Error("Não foi possível conferir as práticas. Sincronize e reabra a assistência.");
        }
        for (const item of page.items) {
          const practices = practicesForEdit(item);
          if (practices.length) practiceByUnit.set(item.studyUnit.id, practices);
        }
        cursor = page.hasMore ? page.nextCursor : null;
        if (cursor) seen.add(cursor.studyUnitId);
      } while (cursor);
    }
    return { ...design, requiredRepresentations: requirements, practiceByUnit };
  }

  loadCourseMedia(courseId, options = {}) {
    return this.controller.loadCourseMedia(courseId, options);
  }

  getCourseMediaDownload(values) {
    return this.controller.getCourseMediaDownload(values);
  }

  async loadCourse(courseId, options = {}) {
    const result = await this.controller.loadCourseDocument(courseId, options);
    return {
      courseId: result.course.courseId,
      revision: result.course.revision,
      course: result.course,
      rows: result.rows,
      document: result.document,
      offline: result.offline === true,
      stale: result.stale === true,
      ...(result.pendingReviewMicrosequenceIds?.length ? {
        pendingReviewMicrosequenceIds: [...result.pendingReviewMicrosequenceIds]
      } : {}),
      ...(result.retainedForReview === true ? {
        retainedForReview: true, availableRevision: result.availableRevision
      } : {}),
      ...(result.readOnly === true ? { readOnly: true } : {})
    };
  }

  clearCourse(courseId, options = {}) {
    return this.controller.clearCourse(courseId, options);
  }

  maintainCourse(values) {
    if (typeof this.controller.maintainCourse !== "function") {
      throw new TypeError("O ciclo de vida do curso não está disponível.");
    }
    return this.controller.maintainCourse(values);
  }

  async hasOfflineCourse(courseId, options = {}) {
    if (typeof this.controller.hasVerifiedCourseDocument !== "function") {
      throw new TypeError("A verificação da cópia offline não está disponível no controlador de Cursos.");
    }
    return this.controller.hasVerifiedCourseDocument(courseId, options);
  }

  listCachedCourses(options = {}) {
    return this.controller.listCachedCourses(options);
  }

  checkCourseAccess(courseId) {
    return this.controller.checkCourseAccess(courseId);
  }

  async loadCachedCourse(courseId) {
    const result = await this.controller.loadCachedCourseDocument(courseId);
    return result ? {
      ...result,
      courseId: result.course.courseId,
      revision: result.course.revision
    } : null;
  }

  getCourseSourceAttachmentDownload(values) {
    if (typeof this.controller.getCourseSourceAttachmentDownload !== "function") {
      throw new TypeError("O download de fontes não está disponível.");
    }
    return this.controller.getCourseSourceAttachmentDownload(values);
  }

  async loadStudyDraftRecovery(sourceCourseId = null) {
    if (typeof this.controller.loadStudyDraftRecovery !== "function") {
      throw new TypeError("A leitura de rascunhos recuperáveis não está disponível no controlador de Cursos.");
    }
    return this.controller.loadStudyDraftRecovery(sourceCourseId);
  }

  async recoverStudyDraft(sourceCourseId = null, expectedRecoveryId = null) {
    if (typeof this.controller.recoverStudyDraft !== "function") {
      throw new TypeError("A recuperação de rascunhos não está disponível no controlador de Cursos.");
    }
    return this.controller.recoverStudyDraft(sourceCourseId, expectedRecoveryId);
  }

  async clearStudyDraftRecovery(sourceCourseId = null, expectedRequestId = null, expectedRecoveryId = null) {
    if (typeof this.controller.clearStudyDraftRecovery !== "function") {
      throw new TypeError("O descarte de rascunhos recuperáveis não está disponível no controlador de Cursos.");
    }
    return this.controller.clearStudyDraftRecovery(sourceCourseId, expectedRequestId, expectedRecoveryId);
  }
}
