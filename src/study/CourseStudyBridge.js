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

  loadAssistanceConfiguration(courseId, { scope }) {
    return this.controller.loadCourseDesign(courseId, { scope, limit: 1 });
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
