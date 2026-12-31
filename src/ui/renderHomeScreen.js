import { readLessonProgressEntry } from "../storage/progressStore.js";
import { isRunnableMicrosequence } from "../model/microsequenceStatus.js";
import { renderUiIcon } from "./renderUiIcons.js";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function entityId(entity) {
  return typeof entity?.id === "string" ? entity.id : "";
}

function countLessons(course) {
  return (course.modules || []).reduce(
    (total, moduleValue) => total + (moduleValue.lessons || []).length,
    0
  );
}

function countStudyUnitsInLesson(lesson) {
  return (lesson.microsequences || []).reduce((total, microsequence) =>
    isRunnableMicrosequence(microsequence)
      ? total + (microsequence.studyUnits || []).length
      : total, 0);
}

function countStudyUnits(course) {
  return (course.modules || []).reduce((courseTotal, moduleValue) =>
    courseTotal + (moduleValue.lessons || []).reduce(
      (moduleTotal, lesson) => moduleTotal + countStudyUnitsInLesson(lesson),
      0
    ), 0);
}

function countCompletedStudyUnits(course, progress) {
  return (course.modules || []).reduce((courseTotal, moduleValue) =>
    courseTotal + (moduleValue.lessons || []).reduce((moduleTotal, lesson) => {
      const entry = readLessonProgressEntry(progress, {
        courseId: entityId(course),
        moduleId: entityId(moduleValue),
        lessonId: entityId(lesson)
      });
      return moduleTotal + (entry?.completedStudyUnitIds?.length || 0);
    }, 0), 0);
}

function metric(icon, value, label) {
  return (
    '<span class="progress-meta-item" aria-label="' + escapeHtml(label) +
    '" title="' + escapeHtml(label) + '">' +
    renderUiIcon(icon, "progress-meta-item-icon") +
    '<span class="progress-meta-item-value">' + escapeHtml(value) + "</span></span>"
  );
}


function trimDisplayText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeAuthoringView(value) {
  return value === "plan" || value === "usage" ? value : "course";
}

const AUTHORING_VIEWS = [
  ["course", "Curso"],
  ["plan", "Plano e produção"],
  ["usage", "Tempo e consumo"]
];

function formatFactNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? String(value)
    : "—";
}

function renderAuthoringAccessIcon(kind, className = "home-tab-icon") {
  const shared = 'class="' + className + ' course-authoring-card-access-icon" viewBox="0 0 16 16"' +
    ' aria-hidden="true" focusable="false" fill="none" stroke="currentColor"' +
    ' stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"';
  if (kind === "globe") {
    return '<svg ' + shared + ' data-authoring-icon="globe">' +
      '<circle cx="8" cy="8" r="5.6"></circle>' +
      '<path d="M2.4 8h11.2M8 2.4c1.8 1.8 2.7 3.7 2.7 5.6S9.8 11.8 8 13.6C6.2 11.8 5.3 9.9 5.3 8S6.2 4.2 8 2.4z"></path>' +
      "</svg>";
  }
  return '<svg ' + shared + ' data-authoring-icon="lock">' +
    '<rect x="3.2" y="7" width="9.6" height="6.4" rx="1.4"></rect>' +
    '<path d="M5.3 7V5.1a2.7 2.7 0 0 1 5.4 0V7"></path>' +
    '<circle cx="8" cy="10" r=".8" fill="currentColor" stroke="none"></circle>' +
    "</svg>";
}

function authoringPresentation(entry, progress, permissions = {}, visitor = false) {
  const { course, authoringItem = null } = entry;
  const stats = coursePresentation(course, progress, permissions);
  const explicitOwnership = typeof permissions.ownership === "string" ? permissions.ownership : "";
  const owned = !visitor && (explicitOwnership === "owned" ||
    (!explicitOwnership && authoringItem !== null));
  const draft = owned && (authoringItem?.draft === true ||
    (authoringItem === null && course?.draft === true));
  const explicitTitle = owned ? trimDisplayText(authoringItem?.title) : "";
  const title = explicitTitle || trimDisplayText(course?.title) || "Curso";
  const objectiveSource = owned && typeof authoringItem?.objective === "string"
    ? authoringItem.objective
    : course?.goal;
  const goal = typeof objectiveSource === "string" ? objectiveSource.trim() : "";
  return {
    ...stats,
    title,
    goal,
    owned,
    draft,
    ownershipLabel: owned ? (draft ? "Rascunho" : "Curso próprio") : stats.ownershipLabel,
    canCopy: owned && draft ? false : stats.canCopy,
    authoringItem: owned ? authoringItem : null
  };
}

function mergeAuthoringCourseEntries(projectCourses, authoringCourses) {
  const ownById = new Map();
  for (const item of authoringCourses) {
    const id = entityId(item);
    if (!id || ownById.has(id)) continue;
    ownById.set(id, item);
  }
  const entries = [];
  const seen = new Set();
  for (const course of projectCourses) {
    const id = entityId(course);
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    entries.push({ course, authoringItem: id ? ownById.get(id) || null : null });
  }
  for (const item of authoringCourses) {
    const id = entityId(item);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    entries.push({
      course: { id, title: item.title, goal: item.objective, modules: [] },
      authoringItem: item
    });
  }
  return entries;
}

function renderAuthoringMenuItem({
  courseId,
  action = "",
  files = "",
  icon,
  label,
  visibleLabel = label,
  danger = false,
  autofocus = false,
  disabled = false,
  describedBy = ""
}) {
  const attributes = ['type="button"', 'role="menuitem"'];
  if (files) attributes.push('data-course-files="' + escapeHtml(files) + '"');
  else attributes.push('data-action="' + escapeHtml(action) + '"');
  if (danger) attributes.push('class="is-danger"', 'data-action-group="destructive"');
  attributes.push('data-course-id="' + escapeHtml(courseId) + '"');
  attributes.push('popovertarget="home-course-actions-menu"', 'popovertargetaction="hide"');
  if (autofocus && !disabled) attributes.push("autofocus");
  if (disabled) attributes.push('disabled aria-disabled="true"');
  attributes.push('aria-label="' + escapeHtml(label) + '"', 'title="' + escapeHtml(label) + '"');
  if (describedBy) attributes.push('aria-describedby="' + escapeHtml(describedBy) + '"');
  return '<button ' + attributes.join(" ") + ">" +
    renderUiIcon(icon, "home-tab-icon") +
    '<span class="course-authoring-card-menu-label">' + escapeHtml(visibleLabel) + "</span></button>";
}

function renderAuthoringMenu({ presentation, offline, loading, hasHistory, isOwner, draft, busy }) {
  const courseId = entityId(presentation.course);
  const destructiveHintId = "home-course-destructive-" + courseId;
  const items = [];
  const add = (options) => items.push(renderAuthoringMenuItem({
    courseId,
    describedBy: options.danger ? destructiveHintId : "",
    ...options
  }));
  if (isOwner && !draft && !offline) {
    add({ files: "sources", icon: "folder", label: "Fontes e arquivos", disabled: busy });
    add({ files: "audio", icon: "audio", label: "Áudio do curso", disabled: busy });
  }
  if (presentation.canCopy && !offline && !draft) {
    add({ action: "copy-course", icon: "copy", label: "Copiar curso", visibleLabel: "Copiar", disabled: busy });
  }
  const completed = Number(presentation.completed || 0);
  if (completed > 0 && !draft) {
    add({ action: "reset-course-progress", icon: "reset", label: "Zerar progresso", visibleLabel: "Zerar progresso", danger: true, autofocus: !busy, disabled: busy });
  }
  if (isOwner && hasHistory) {
    add({ action: "author-clear", icon: "remove-state", label: "Limpar conversa", visibleLabel: "Limpar conversa", danger: true, disabled: busy });
  }
  if (isOwner && draft) {
    add({ action: "author-discard", icon: "trash", label: "Descartar rascunho", visibleLabel: "Descartar rascunho", danger: true, autofocus: completed === 0 && !busy, disabled: busy });
  }
  if (!draft) {
    if (isOwner) {
      add({ action: "delete-owned-course", icon: "trash", label: "Excluir este curso", visibleLabel: "Excluir curso", danger: true, autofocus: completed === 0 && !busy && !loading, disabled: busy || loading });
    } else if (presentation.publicCourse) {
      add({ action: "clear-local-course", icon: "sign-out", label: "Remover deste dispositivo", visibleLabel: "Remover do dispositivo", danger: true, autofocus: completed === 0 && !busy && !loading, disabled: busy || loading });
    } else {
      add({ action: "leave-shared-course", icon: "sign-out", label: "Sair deste curso", visibleLabel: "Sair do curso", danger: true, autofocus: completed === 0 && !busy && !loading, disabled: busy || loading });
    }
  }
  const hint = items.some((item) => item.includes('data-action-group="destructive"'))
    ? '<span class="visually-hidden" id="' + escapeHtml(destructiveHintId) + '">' +
      "Ações destrutivas deste curso.</span>" : "";
  return '<button class="icon-ghost course-authoring-card-menu-trigger" type="button"' +
    ' data-action="course-lifecycle-menu" data-course-id="' + escapeHtml(courseId) + '"' +
    ' popovertarget="home-course-actions-menu" popovertargetaction="toggle"' +
    ' title="Ações deste curso" aria-label="Ações deste curso" aria-haspopup="menu">' +
    renderUiIcon("more", "home-tab-icon") + "</button>" +
    '<div class="home-course-lifecycle-menu course-authoring-card-menu" id="home-course-actions-menu"' +
    ' popover="auto" role="menu" aria-label="Ações deste curso">' + items.join("") + hint + "</div>";
}

function renderAuthoringShareButton({ courseId, access, visibility, busy }) {
  const isPublic = visibility === "public";
  const confirmed = Number.isSafeInteger(access?.count) && access.count >= 0;
  const count = confirmed ? access.count : null;
  let label = isPublic ? "Acesso ao curso: público" : "Acesso ao curso: privado";
  if (!isPublic && confirmed) {
    label += "; " + String(count) + (count === 1
      ? " pessoa com acesso confirmada" : " pessoas com acesso confirmadas");
  }
  return '<button class="icon-ghost course-authoring-card-icon course-authoring-card-share" type="button"' +
    ' data-action="share-course" data-course-id="' + escapeHtml(courseId) + '"' +
    ' data-access-visibility="' + (isPublic ? "public" : "private") + '"' +
    ' title="' + escapeHtml(label) + '" aria-label="' + escapeHtml(label) + '"' +
    (busy ? ' disabled aria-disabled="true"' : "") + ">" +
    renderAuthoringAccessIcon(isPublic ? "globe" : "lock") +
    (!isPublic && confirmed
      ? '<span class="course-authoring-card-access-badge" aria-hidden="true">' + escapeHtml(String(count)) + "</span>"
      : "") + "</button>";
}

function renderAuthoringActions({ presentation, view, open, loading, homeError, offline, isStudiable, access, visibility, busy }) {
  const draft = presentation.draft === true;
  const courseId = entityId(presentation.course);
  const buttonCopy = loading ? "Abrindo…" : homeError ? "Tentar novamente" : "Abrir";
  const accessibleAction = buttonCopy + " " + presentation.title;
  const share = draft ? "" : renderAuthoringShareButton({ courseId, access, visibility, busy });
  const chat = '<button class="icon-ghost course-authoring-card-icon course-authoring-card-chat' +
    (open ? " is-active" : "") + '" type="button" data-action="author-chat"' +
    ' aria-controls="course-authoring-chat" aria-expanded="' + (open ? "true" : "false") + '"' +
    ' title="Conversa do curso" aria-label="Conversa do curso">' +
    renderUiIcon("prompt", "home-tab-icon") + "</button>";
  const playDisabled = loading || (offline && !presentation.availableOffline) || !isStudiable;
  const play = draft ? "" : '<button class="home-course-entry course-authoring-card-play" type="button"' +
    ' data-action="open-course" data-course-id="' + escapeHtml(courseId) + '"' +
    ' title="' + escapeHtml(accessibleAction) + '" aria-label="' + escapeHtml(accessibleAction) + '"' +
    (playDisabled ? ' disabled aria-disabled="true"' : "") + ">" +
    renderUiIcon(loading ? "rotate" : "play", "home-tab-icon") + "</button>";
  const views = AUTHORING_VIEWS.map(([value, label]) => {
    const active = value === view;
    return '<button class="course-authoring-card-view-button' + (active ? " is-active" : "") +
      '" type="button" data-action="author-view" data-view="' + value + '"' +
      ' aria-controls="course-authoring-view" aria-pressed="' + (active ? "true" : "false") + '"' +
      ' title="' + escapeHtml(label) + '" aria-label="' + escapeHtml(label) + '">' +
      renderUiIcon({ course: "book-open", plan: "outline", usage: "clock" }[value], "home-tab-icon") + "</button>";
  }).join("");
  return '<div class="course-authoring-card-actions" role="group" aria-label="Ações do curso">' +
    share +
    '<div class="course-authoring-card-views" role="group" aria-label="Vistas do curso">' +
    views + "</div>" + chat + play + "</div>";
}

function renderAuthoringCourseView(presentation) {
  let content = "";
  if (presentation.draft) {
    content += '<p class="muted tiny course-authoring-card-draft-note">' +
      "Rascunho em preparação. Ainda não há progresso de estudo.</p>";
  } else {
    content += '<p class="muted tiny progress-meta course-authoring-card-progress">' +
      metric("progress", presentation.completed + "/" + presentation.total,
        "Progresso: " + presentation.completed + " de " + presentation.total) +
      '<span class="progress-meta-separator" aria-hidden="true">·</span>' +
      metric("module", String(presentation.moduleCount), "Módulos") +
      '<span class="progress-meta-separator" aria-hidden="true">·</span>' +
      metric("lesson", String(presentation.lessonCount), "Lições") + "</p>";
  }
  if (presentation.goal) {
    content += '<p class="card-subtitle course-authoring-card-objective">' +
      escapeHtml(presentation.goal) + "</p>";
  }
  return content || '<p class="muted tiny course-authoring-card-empty-copy">' +
    "Sem objetivo ou progresso registrado.</p>";
}

function renderAuthoringPlanView(facts) {
  const source = facts && typeof facts === "object" ? facts : {};
  const rows = [
    ["modules", "module", "Módulos"],
    ["lessons", "lesson", "Lições"],
    ["microsequences", "microsequence", "Microssequências"],
    ["materialized", "microsequence", "Microssequências materializadas"],
    ["units", "study-unit", "Unidades distintas"],
    ["explanations", "info", "Explicações"],
    ["inspected", "review", "Alvos de inspeção satisfeitos"],
    ["expected", "review", "Alvos de inspeção esperados"]
  ];
  const metrics = rows.map(([key, icon, label]) =>
    '<span class="course-authoring-card-metric" data-course-fact="' + key + '">' +
    metric(icon, formatFactNumber(source[key]), label) + "</span>").join("");
  let content = '<div class="course-authoring-card-metrics" aria-label="Números do plano e da produção">' +
    metrics + "</div>";
  const summary = typeof source.summary === "string" ? source.summary.trim() : "";
  if (summary) content += '<p class="course-authoring-card-plan-summary">' + escapeHtml(summary) + "</p>";
  const outline = Array.isArray(source.outline)
    ? source.outline.filter((item) => item && typeof item === "object" && !Array.isArray(item)) : [];
  if (outline.length) {
    content += '<ol class="course-authoring-card-outline" aria-label="Estrutura do plano">' +
      outline.map((item) => {
        const title = trimDisplayText(item.title) || "—";
        const state = trimDisplayText(item.state);
        const meaning = { planned: "Planejado", materialized: "Produzido", partially_materialized: "Em produção", unknown: "Sem leitura" };
        return '<li class="course-authoring-card-outline-item"' +
          (state ? ' data-state="' + escapeHtml(state) + '"' : "") + ">" +
          '<span class="course-authoring-card-outline-title">' + escapeHtml(title) + "</span>" +
          (state ? '<span class="course-authoring-card-outline-state">' + escapeHtml(meaning[state] ?? state) + "</span>" : "") +
          "</li>";
      }).join("") + "</ol>";
  }
  return content;
}

function renderAuthoringUsageView(usageText) {
  const text = typeof usageText === "string" ? usageText : "";
  const value = text.trim() ? text : "—";
  return '<p class="course-authoring-card-usage-text">' + escapeHtml(value) + "</p>";
}

function renderAuthoringView({ presentation, view, facts, usageText, viewCollapsed }) {
  const label = AUTHORING_VIEWS.find(([value]) => value === view)?.[1] || "Curso";
  const content = view === "plan" ? renderAuthoringPlanView(facts) :
    view === "usage" ? renderAuthoringUsageView(usageText) : renderAuthoringCourseView(presentation);
  return '<div class="course-authoring-view course-authoring-card-view course-authoring-view-' + view +
    '" id="course-authoring-view" role="region" aria-label="' + escapeHtml(label) +
    '" tabindex="0" data-view="' + view + '"' + (viewCollapsed ? " hidden" : "") + ">" +
    '<div class="course-authoring-card-heading"><h2 class="card-title course-authoring-card-title">' +
    escapeHtml(presentation.title) + "</h2></div>" + content + "</div>";
}

function renderAuthoringChatPanel({ open, chatHtml }) {
  const content = open ? (typeof chatHtml === "string" ? chatHtml : "") : "";
  return '<div class="course-authoring-chat course-authoring-card-chat-panel" id="course-authoring-chat"' +
    ' role="region" aria-label="Conversa do curso"' + (open ? "" : " hidden") + ">" + content + "</div>";
}

function renderOwnedAuthoringCard({ presentation, view, open, collapsed, access, facts, usageText, chatHtml, busy, offline, loading, homeError }) {
  const courseId = entityId(presentation.course);
  const draft = presentation.draft === true;
  const authoringItem = presentation.authoringItem;
  const accessVisibility = access?.visibility === "public" || access?.visibility === "private"
    ? access.visibility : authoringItem?.visibility === "public" ? "public" : "private";
  const viewCollapsed = open && collapsed;
  const isStudiable = !draft && Number(presentation.total) > 0;
  const progressFill = draft ? "" :
    '<div class="card-progress-fill" style="width:' + String(presentation.percentage) + '%"' +
    ' role="progressbar" aria-label="Progresso de ' + escapeHtml(presentation.title) + '"' +
    ' aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + String(presentation.percentage) + '"></div>';
  const actions = renderAuthoringActions({
    presentation, view, open, loading, homeError, offline, isStudiable, access,
    visibility: accessVisibility, busy
  });
  const viewMarkup = renderAuthoringView({ presentation, view, facts, usageText, viewCollapsed });
  const chat = renderAuthoringChatPanel({ open, chatHtml });
  return '<article class="progress-card home-course-selector-preview course-authoring-card-body"' +
    ' data-course-id="' + escapeHtml(courseId) + '" data-authoring-view="' + view + '"' +
    (busy ? ' aria-busy="true"' : "") + ">" + progressFill +
    '<div class="course-authoring-card-layout' + (viewCollapsed ? " is-view-collapsed" : "") + '">' +
    viewMarkup + actions + chat + "</div>" +
    (loading ? '<p class="home-course-loading" role="status">Preparando este curso…</p>' : "") + "</article>";
}

function renderAuthoringHomeCard({ project, progress, editorSupport, authoring, selectedCourseId, runtimeStatus, loadingCourseId, homeError, visitor }) {
  const projectCourses = Array.isArray(project?.courses) ? project.courses : [];
  const authoringCourses = Array.isArray(authoring.courses) ? authoring.courses : [];
  const entries = mergeAuthoringCourseEntries(projectCourses, authoringCourses);
  const permissionsById = editorSupport?.coursePermissionsById || {};
  const presentations = entries.map((entry) =>
    authoringPresentation(entry, progress, permissionsById[entityId(entry.course)] || {}, visitor));
  const labels = optionLabels(presentations);
  let selectedIndex = -1;
  for (const candidate of [authoring.selectedId, selectedCourseId]) {
    if (typeof candidate !== "string" || !candidate) continue;
    selectedIndex = presentations.findIndex((item) => entityId(item.course) === candidate);
    if (selectedIndex >= 0) break;
  }
  if (selectedIndex < 0 && presentations.length) selectedIndex = 0;
  const selected = selectedIndex >= 0 ? presentations[selectedIndex] : null;
  const selectedId = selected ? entityId(selected.course) : "";
  const loading = Boolean(selectedId && loadingCourseId === selectedId);
  const options = selected
    ? presentations.map((item, index) =>
      '<option value="' + escapeHtml(entityId(item.course)) + '"' +
      ' aria-label="' + escapeHtml(labels[index].accessible) + '"' +
      (index === selectedIndex ? " selected" : "") + ">" +
      escapeHtml(labels[index].visible) + "</option>").join("")
    : '<option value="" selected disabled>Nenhum curso ainda</option>';
  const newCourseGroup = '<optgroup label="Criar curso">' +
    '<option value=":new" aria-label="Criar novo curso">Novo curso…</option></optgroup>';
  const selectMarkup = '<select id="home-course-select" data-field="home-course-select"' +
    ' aria-label="Selecionar curso"' + (loading ? " disabled" : "") + ">" +
    options + newCourseGroup + "</select>";
  const isOwner = Boolean(selected?.owned);
  const draft = isOwner && selected.draft === true;
  const offline = runtimeStatus?.offline === true;
  const busy = authoring.busy === true;
  const menuMarkup = selected ? renderAuthoringMenu({
    presentation: selected, offline, loading,
    hasHistory: isOwner && authoring.hasHistory === true, isOwner, draft, busy
  }) : "";
  const statusMarkup = selected
    ? '<p class="visually-hidden" role="status" aria-live="polite">Curso selecionado: ' +
      escapeHtml(labels[selectedIndex].accessible) + ".</p>" : "";
  let bodyMarkup;
  if (!selected) {
    bodyMarkup = '<div class="course-authoring-card-empty">' +
      '<h2 class="card-title course-authoring-card-title">Nenhum curso ainda</h2>' +
      '<p class="card-subtitle course-authoring-card-empty-copy">' +
      "Escolha “Novo curso…” no seletor para criar seu primeiro curso.</p></div>";
  } else if (isOwner) {
    bodyMarkup = renderOwnedAuthoringCard({
      presentation: selected,
      view: normalizeAuthoringView(authoring.view),
      open: authoring.open === true,
      collapsed: authoring.collapsed === true,
      access: authoring.access && typeof authoring.access === "object" ? authoring.access : {},
      facts: authoring.facts && typeof authoring.facts === "object" ? authoring.facts : {},
      usageText: authoring.usageText,
      chatHtml: authoring.chatHtml,
      busy, offline, loading, homeError
    });
  } else {
    bodyMarkup = renderCoursePreview(
      { presentation: selected, runtimeStatus, loading, error: homeError },
      { includeLifecycleMenu: false }
    );
  }
  return {
    markup: '<section class="clean-card home-course-selector-card course-authoring-card" aria-labelledby="home-course-selector-label">' +
      '<div class="course-authoring-card-selector">' +
      '<label id="home-course-selector-label" class="home-course-selector-label" for="home-course-select">' +
      renderUiIcon("study", "home-tab-icon") + "<span>Curso</span></label>" +
      '<div class="course-authoring-card-select-row">' + selectMarkup + menuMarkup + "</div>" +
      "</div>" + statusMarkup + bodyMarkup + "</section>",
    selected, selectedId, loading
  };
}


function coursePresentation(course, progress, permissions = {}) {
  const hasLoadedComposition = (course.modules || []).length > 0;
  const total = hasLoadedComposition
    ? countStudyUnits(course)
    : Number(permissions.studyUnitCount || 0);
  const completed = hasLoadedComposition
    ? countCompletedStudyUnits(course, progress)
    : Number(permissions.completedStudyUnitCount || 0);
  const moduleCount = hasLoadedComposition
    ? (course.modules || []).length
    : Number(permissions.moduleCount || 0);
  const lessonCount = hasLoadedComposition
    ? countLessons(course)
    : Number(permissions.lessonCount || 0);
  const percentage = total ? Math.round((completed / total) * 100) : 0;
  const owned = permissions.ownership === "owned";
  return {
    course,
    title: String(course.title || "Curso").trim() || "Curso",
    goal: String(course.goal || "").trim(),
    total,
    completed,
    moduleCount,
    lessonCount,
    percentage,
    owned,
    canCopy: permissions.canCopy === true,
    publicCourse: permissions.ownership === "public",
    ownershipLabel: owned ? "Curso próprio" : permissions.ownership === "public" ? "Curso público" : "Curso compartilhado",
    availableOffline: permissions.availableOffline === true
  };
}

function optionLabels(presentations) {
  const counts = new Map();
  for (const item of presentations) {
    const key = item.title.toLocaleLowerCase("pt-BR");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const occurrences = new Map();
  return presentations.map((item) => {
    const key = item.title.toLocaleLowerCase("pt-BR");
    const occurrence = (occurrences.get(key) || 0) + 1;
    occurrences.set(key, occurrence);
    const suffix = counts.get(key) > 1 ? ` · opção ${occurrence}` : "";
    return {
      visible: `${item.title}${suffix}`,
      accessible: `${item.title}, ${item.ownershipLabel}` +
        (suffix ? `, opção ${occurrence}` : "")
    };
  });
}

function renderCoursePreview({
  presentation,
  runtimeStatus,
  loading = false,
  error = ""
}, { includeLifecycleMenu = true } = {}) {
  const {
    course,
    title,
    goal,
    total,
    completed,
    moduleCount,
    lessonCount,
    percentage,
    owned,
    canCopy,
    publicCourse,
    ownershipLabel,
    availableOffline
  } = presentation;
  const action = "Abrir";
  const offline = runtimeStatus?.offline === true;
  const unavailableOffline = offline && !availableOffline;
  const buttonCopy = loading ? "Abrindo…" : error ? "Tentar novamente" : action;
  const accessibleAction = buttonCopy + " " + title;
  const destructiveHintId = "home-course-destructive-" + entityId(course);
  const lifecycleAction = owned
    ? {
        action: "delete-owned-course",
        label: "Excluir este curso",
      }
    : publicCourse ? { action: "clear-local-course", label: "Remover deste dispositivo" } : {
        action: "leave-shared-course",
        label: "Sair deste curso",
      };
  const lifecycleMenuMarkup = includeLifecycleMenu
    ? '<button class="icon-ghost home-course-lifecycle-trigger" type="button"' +
      ' data-action="course-lifecycle-menu" data-course-id="' + escapeHtml(entityId(course)) +
      '" popovertarget="home-course-actions-menu" popovertargetaction="toggle"' +
      ' title="Ações deste curso" aria-label="Ações deste curso" aria-haspopup="menu">' +
      renderUiIcon("more", "home-tab-icon") + "</button>" +
      '<div class="home-course-lifecycle-menu" id="home-course-actions-menu" popover="auto" role="menu"' +
      ' aria-label="Ações deste curso">' +
      (owned && !offline ? '<button type="button" role="menuitem" data-action="share-course" data-course-id="' +
        escapeHtml(entityId(course)) + '" popovertarget="home-course-actions-menu" popovertargetaction="hide"' +
        ' title="Compartilhar curso" aria-label="Compartilhar curso">' +
        renderUiIcon("account-add", "home-tab-icon") + "</button>" +
        ["sources", "audio"].map((kind, index) => {
          const label = index ? "Áudio do curso" : "Fontes e arquivos";
          return '<button type="button" role="menuitem" data-course-files="' + kind +
            '" data-course-id="' + escapeHtml(entityId(course)) + '"' +
            ' popovertarget="home-course-actions-menu" popovertargetaction="hide"' +
            ' title="' + label + '" aria-label="' + label + '">' +
            renderUiIcon(index ? "audio" : "folder", "home-tab-icon") + "</button>";
        }).join("") : "") +
      (canCopy && !offline
        ? '<button type="button" role="menuitem" data-action="copy-course" data-course-id="' +
          escapeHtml(entityId(course)) + '" popovertarget="home-course-actions-menu" popovertargetaction="hide"' +
          ' aria-label="Copiar curso" title="Copiar curso">' +
          renderUiIcon("copy", "home-tab-icon") + "</button>" : "") +
      (completed > 0
        ? '<button class="is-danger" type="button" role="menuitem" data-action="reset-course-progress"' +
          ' data-action-group="destructive" data-course-id="' +
          escapeHtml(entityId(course)) + '" popovertarget="home-course-actions-menu"' +
          ' popovertargetaction="hide" autofocus aria-label="Zerar progresso" title="Zerar progresso"' +
          ' aria-describedby="' + escapeHtml(destructiveHintId) + '">' + renderUiIcon("reset", "home-tab-icon") + "</button>"
        : "") +
      '<button class="is-danger" type="button" role="menuitem" data-action-group="destructive" data-action="' +
      lifecycleAction.action + '" data-course-id="' + escapeHtml(entityId(course)) + '"' +
      ' popovertarget="home-course-actions-menu" popovertargetaction="hide"' +
      (completed > 0 ? "" : " autofocus") + (loading ? ' disabled aria-disabled="true"' : "") +
      ' aria-label="' + escapeHtml(lifecycleAction.label) + '" title="' + escapeHtml(lifecycleAction.label) + '"' +
      (completed > 0 ? ' aria-describedby="' + escapeHtml(destructiveHintId) + '"' : "") + ">" +
      renderUiIcon(owned ? "trash" : "sign-out", "home-tab-icon") + "</button></div>" +
      '<span class="visually-hidden" id="' + escapeHtml(destructiveHintId) + '"><span>' +
      "Ações destrutivas deste curso.</span></span>"
    : "";
  return (
    '<article class="progress-card home-course-selector-preview" data-course-id="' +
    escapeHtml(entityId(course)) + '">' +
    '<div class="card-progress-fill" style="width:' + String(percentage) +
    '%" role="progressbar" aria-label="Progresso de ' + escapeHtml(title) +
    '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
    String(percentage) + '"></div>' +
    '<div class="home-course-preview-copy" tabindex="0" role="region" aria-label="Descrição do curso">' +
    '<div class="home-course-title-row"><p class="home-course-ownership" aria-label="' +
    escapeHtml(ownershipLabel) + '">' +
    renderUiIcon(owned ? "key" : publicCourse ? "study" : "account-add", "home-course-origin-icon") +
    '<span class="visually-hidden">' + escapeHtml(ownershipLabel) + "</span></p>" +
    '<h2 class="card-title">' + escapeHtml(title) + "</h2></div>" +
    (goal ? '<p class="card-subtitle">' + escapeHtml(goal) + "</p>" : "") +
    '<p class="muted tiny progress-meta">' +
    metric("progress", completed + "/" + total, "Progresso: " + completed + " de " + total) +
    '<span class="progress-meta-separator" aria-hidden="true">·</span>' +
    metric("module", String(moduleCount), "Módulos") +
    '<span class="progress-meta-separator" aria-hidden="true">·</span>' +
    metric("lesson", String(lessonCount), "Lições") +
    "</p></div>" +
    '<div class="home-course-preview-actions">' +
    lifecycleMenuMarkup +
    '<button class="home-course-entry" type="button" data-action="open-course" data-course-id="' +
    escapeHtml(entityId(course)) + '" title="' + escapeHtml(accessibleAction) +
    '" aria-label="' + escapeHtml(accessibleAction) + '"' +
    (loading || unavailableOffline ? ' disabled aria-disabled="true"' : "") + ">" +
    renderUiIcon(loading ? "rotate" : "play", "home-tab-icon") + "</button></div>" +
    (loading ? '<p class="home-course-loading" role="status">Preparando este curso…</p>' : "") +
    "</article>"
  );
}

function validReviewItem(item) {
  return Array.isArray(item?.entityPath) && item.entityPath.length === 5 &&
    item.entityPath.every((value) => typeof value === "string" && value.length > 0);
}

function renderReviewQueue(
  reviewItems,
  hasMore = false,
  selectedCourseId = "",
  open = false
) {
  const items = (Array.isArray(reviewItems) ? reviewItems : [])
    .filter(validReviewItem)
    .filter((item) => item.entityPath[0] === selectedCourseId);
  if (!items.length && !hasMore) return "";
  return (
    '<details class="study-review-queue clean-card"' + (open ? " open" : "") + '>' +
    '<summary><span>' + renderUiIcon("review", "home-tab-icon") +
    '</span><strong>Rever</strong><span class="muted tiny">' +
    escapeHtml(items.length ? String(items.length) : "mais") + "</span></summary>" +
    '<div class="study-review-list">' + (items.length
      ? items.map((item) => {
      const [courseId, moduleId, lessonId, microsequenceId, studyUnitId] = item.entityPath;
      const title = String(item.title || "Unidade marcada");
      return (
        '<article class="study-review-item"><button class="study-review-open" type="button" data-action="open-review-item"' +
        ' data-course-id="' + escapeHtml(courseId) + '" data-module-id="' + escapeHtml(moduleId) +
        '" data-lesson-id="' + escapeHtml(lessonId) + '" data-microsequence-id="' +
        escapeHtml(microsequenceId) + '" data-study-unit-id="' + escapeHtml(studyUnitId) +
        '" aria-label="Abrir para rever: ' + escapeHtml(title) + '">' +
        renderUiIcon("review", "home-tab-icon") + '<span><strong>' + escapeHtml(title) +
        "</strong>" + (item.context ? '<small>' + escapeHtml(item.context) + "</small>" : "") +
        "</span></button>" +
        '<button class="icon-ghost study-review-remove" type="button" data-action="remove-review-item"' +
        ' data-course-id="' + escapeHtml(courseId) + '" data-module-id="' + escapeHtml(moduleId) +
        '" data-lesson-id="' + escapeHtml(lessonId) + '" data-microsequence-id="' +
        escapeHtml(microsequenceId) + '" data-study-unit-id="' + escapeHtml(studyUnitId) +
        '" title="Retirar de Rever" aria-label="Retirar de Rever: ' + escapeHtml(title) + '">' +
        renderUiIcon("remove-state", "home-tab-icon") + "</button></article>"
      );
    }).join("")
      : '<p class="muted tiny study-review-empty">Nenhuma unidade de estudo marcada neste curso.</p>') +
    (hasMore
      ? '<button class="open-mini study-review-more" type="button" data-action="load-more-review-items"' +
        ' aria-label="Mostrar mais" title="Mostrar mais">' +
        renderUiIcon("add", "home-tab-icon") + '</button>'
      : "") + "</div></details>"
  );
}

function formatStudyHistoryDate(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value.trim();
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "long", year: "numeric"
  }).format(date);
}

function renderStudyHistory(studyHistory, visitor) {
  if (visitor || !Array.isArray(studyHistory) || !studyHistory.length) return "";
  return (
    '<details class="study-review-queue clean-card study-history-receipts">' +
    '<summary aria-label="Comprovantes de estudo: ' + studyHistory.length +
    (studyHistory.length === 1 ? ' comprovante' : ' comprovantes') + '">' +
    '<span>' + renderUiIcon("study", "home-tab-icon") + '</span>' +
    '<strong>Comprovantes de estudo</strong>' +
    '<span class="muted tiny">' + String(studyHistory.length) + '</span></summary>' +
    '<div class="study-review-list study-history-list">' +
    studyHistory.map((entry) =>
      '<article class="study-history-course">' +
      '<div class="study-history-course-heading">' +
      '<h3 class="study-history-course-title">' + escapeHtml(entry?.title ?? "") + '</h3>' +
      '<time class="study-history-date muted tiny" datetime="' + escapeHtml(entry?.updatedAt ?? "") + '">' +
      escapeHtml(formatStudyHistoryDate(entry?.updatedAt)) + '</time></div>' +
      '<ul class="study-history-units">' +
      (Array.isArray(entry?.units) ? entry.units : []).map((unit) =>
        '<li class="study-history-unit" data-cursor="' + String(unit?.cursor === true) + '">' +
        '<span class="study-history-lesson">' + escapeHtml(unit?.lesson ?? "") + '</span>' +
        '<span class="study-history-unit-title">' + escapeHtml(unit?.title ?? "") + '</span>' +
        (unit?.cursor === true ? '<span class="study-history-cursor">Última posição desta lição</span>' : "") +
        '</li>').join("") +
      '</ul></article>').join("") +
    '</div></details>'
  );
}

export function renderRuntimeStatusControl(status = {}, {
  popoverId = "study-runtime-status-popover"
} = {}) {
  const offline = status.offline === true;
  const stale = status.stale === true;
  const pending = status.pending === true;
  const localOnly = status.localOnly === true || status.visitor === true;
  const manual = status.synchronizationMode === "manual";
  const synchronizing = status.synchronizing === true;
  const conflict = Boolean(status.conflict);
  const failed = Boolean(status.syncError);
  const deferred = status.deferred === true;
  const canTriggerSync = !localOnly && !offline && !failed && !conflict && !synchronizing;
  const state = localOnly ? "local" : offline ? "offline" : conflict ? "conflict" :
    failed ? "failed" : synchronizing ? "syncing" : pending || deferred ? "pending" :
      manual ? "manual" : stale ? "stale" : "synced";
  const label = localOnly ? "Neste dispositivo" : offline ? "Sem conexão" :
    conflict ? "Sincronização exige uma decisão" : failed ? "Falha na sincronização" :
      synchronizing ? "Sincronizando" : pending || deferred ? "Sincronização pendente" :
        manual ? "Sincronização manual" : stale ? "Atualização pendente" : "Sincronizado";
  const message = localOnly
    ? "Seu progresso e suas marcações ficam neste dispositivo enquanto você estuda como visitante."
    : offline
      ? status.availableOffline === false
        ? "Sem conexão. Conecte-se para abrir este curso."
        : pending
          ? "Sem conexão. Suas alterações aguardam sincronização."
          : "Sem conexão. A cópia deste dispositivo continua disponível."
      : conflict
        ? "Há alterações que precisam ser conciliadas. Seu estado local foi preservado."
        : failed
          ? String(status.syncError)
          : synchronizing
            ? "Enviando alterações e consultando atualizações."
            : deferred
              ? "A atualização do curso aguarda você salvar ou descartar o rascunho aberto."
              : pending
                ? "Suas alterações aguardam sincronização. Use a nuvem para sincronizar agora."
                : manual
                  ? "Atualizações automáticas estão pausadas. Use a nuvem para sincronizar agora."
                  : stale
                    ? "Há uma atualização do curso pendente. Use a nuvem para atualizar."
                    : "Sincronizado com a nuvem.";
  const syncConsequenceId = popoverId + "-consequence";
  const syncConsequence = synchronizing
    ? "Enviando alterações pendentes e consultando atualizações."
    : canTriggerSync
      ? "Clicar neste estado envia alterações pendentes e consulta atualizações."
      : "Este controle abre os detalhes do estado; não inicia envio neste momento.";
  const controlTitle = canTriggerSync ? label + ". " + syncConsequence : label;
  const conflictValue = status.conflict;
  const conflictControls = conflictValue?.id && conflictValue?.courseId
    ? '<p>O mesmo estado foi alterado de formas diferentes. Escolha qual alteração manter; as marcas independentes serão preservadas.</p>' +
      '<dl><dt>Neste dispositivo</dt><dd>' + Number(conflictValue.local?.completedCount || 0) +
      ' unidades concluídas · ' + Number(conflictValue.local?.reviewCount || 0) + ' marcas Rever</dd>' +
      '<dt>Na nuvem</dt><dd>' + Number(conflictValue.remote?.completedCount || 0) +
      ' unidades concluídas · ' + Number(conflictValue.remote?.reviewCount || 0) + ' marcas Rever</dd></dl>' +
      [["local", "Manter minhas alterações"], ["remote", "Usar as alterações da nuvem"]].map(([resolution, text]) =>
        '<button class="account-settings-subview-entry" type="button" data-action="resolve-study-sync-conflict" data-resolution="' + resolution +
        '" data-course-id="' + escapeHtml(conflictValue.courseId) + '" data-conflict-id="' +
        escapeHtml(conflictValue.id) + '" aria-label="' + escapeHtml(text) + '" title="' + escapeHtml(text) + '">' +
        renderUiIcon(resolution === "local" ? "ready-state" : "cloud", "home-tab-icon") + '</button>').join("")
    : "";
  return '<button class="icon-ghost study-runtime-status-control" type="button"' +
    (localOnly || offline || failed || conflict ? "" : ' data-action="synchronize-study"') +
    ' data-runtime-state="' + state + '" popovertarget="' + escapeHtml(popoverId) + '"' +
    ' popovertargetaction="toggle" title="' + escapeHtml(controlTitle) + '" aria-label="' + escapeHtml(label) + '"' +
    ((canTriggerSync || synchronizing) ? ' aria-describedby="' + escapeHtml(syncConsequenceId) + '"' : '') +
    ((canTriggerSync || synchronizing) ? ' data-sync-effect="flush-and-refresh"' : '') +
    (synchronizing ? ' aria-busy="true"' : "") + '>' +
    renderUiIcon(localOnly || offline ? "offline" : failed || conflict ? "cloud-alert" : "cloud", "home-tab-icon") + '</button>' +
    '<div class="study-runtime-status-popover" id="' + escapeHtml(popoverId) + '" popover="auto"' +
    ' role="region" aria-label="Estado da sincronização">' +
    '<div class="study-runtime-status-heading"><span>' + label + '</span>' +
    '<button class="icon-ghost" type="button" popovertarget="' + escapeHtml(popoverId) + '"' +
    ' popovertargetaction="hide" aria-label="Fechar estado da sincronização" title="Fechar">' +
    renderUiIcon("remove-state", "home-tab-icon") + '</button></div>' +
    '<p id="' + escapeHtml(syncConsequenceId) + '" class="visually-hidden"><span>' + escapeHtml(syncConsequence) + '</span></p>' +
    '<p role="status">' + escapeHtml(message) + '</p>' + conflictControls +
    (failed && !localOnly && !conflict
      ? '<button class="study-runtime-status-retry" type="button" data-action="synchronize-study"' +
        ' popovertarget="' + escapeHtml(popoverId) + '" popovertargetaction="hide"' +
        ' aria-label="Tentar novamente" title="Tentar novamente" data-sync-effect="flush-and-refresh">' +
        renderUiIcon("rotate", "home-tab-icon") + '</button>'
      : "") + '</div>';
}

function renderHomeTopbar(runtimeStatus) {
  return (
    '<header class="topbar home-topbar">' +
    '<div class="topbar-space"></div>' +
    '<h1 class="topbar-title"><span class="brand-title">' +
    // Mesmo desenho do favicon. A atualização da barra pode ocorrer sem rede.
    '<svg class="brand-mark" viewBox="0 0 108 108" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M24 28H84"/><path d="M40 22V34M66 22V34"/><path d="M24 42H84"/><path d="M54 36V48"/><path d="M30 56H78"/><path d="M40 56C40 72 34 82 24 88"/><path d="M52 56V88"/><path d="M66 56V78C66 85 70 88 76 88H82V78"/></g></svg>' +
    '<span class="brand-text">AraLearn</span></span></h1>' +
    '<div class="lesson-top-actions">' + (runtimeStatus ? renderRuntimeStatusControl(runtimeStatus) : "") +
    '<button class="icon-ghost" type="button" data-action="open-settings"' +
    ' title="Configurações" aria-label="Configurações" aria-haspopup="dialog">' +
    renderUiIcon("account", "home-tab-icon") + "</button></div></header>"
  );
}

export function renderHomeArea({ profile = false, runtimeStatus, content }) {
  return '<section class="screen">' + renderHomeTopbar(runtimeStatus) +
    '<main class="screen-content courses-home-screen navigation-screen">' +
    renderAreaNavigation(profile) + content + "</main></section>";
}

export function renderHomeMessage(title, text, { focusable = false } = {}) {
  return '<section class="clean-card home-empty-card"><h2 class="card-title"' +
    (focusable ? ' tabindex="-1"' : "") + ">" + escapeHtml(title) + "</h2>" +
    '<p class="empty-state-copy">' + escapeHtml(text) + "</p></section>";
}

export function renderHomeScreen({
  project,
  progress,
  reviewItems = [],
  reviewHasMore = false,
  reviewQueueOpen = false,
  studyHistory = null,
  runtimeStatus = {},
  selectedCourseId = null,
  homeLoadingCourseId = "",
  homeError = "",
  homeNotice = "",
  reviewUndo = null,
  visitor = false,
  editorSupport = {},
  authoring = null
}) {
  const authoringEnabled = authoring !== null && authoring !== undefined &&
    typeof authoring === "object" && !Array.isArray(authoring) && !visitor;
  let selectMarkup;
  let selected;
  let selectedId;
  if (authoringEnabled) {
    const rendered = renderAuthoringHomeCard({
      project,
      progress,
      editorSupport,
      authoring,
      selectedCourseId,
      runtimeStatus,
      loadingCourseId: homeLoadingCourseId,
      homeError,
      visitor
    });
    selectMarkup = rendered.markup;
    selected = rendered.selected;
    selectedId = rendered.selectedId;
  } else {
    const courses = Array.isArray(project?.courses) ? project.courses : [];
    const permissionsById = editorSupport.coursePermissionsById || {};
    const presentations = courses.map((course) => {
      const permission = permissionsById[course.id] || {};
      const effectivePermission = visitor
        ? {
            ...permission,
            ...(permission.ownership === "owned" ? { ownership: "public" } : {}),
            canCopy: false
          }
        : permission;
      return coursePresentation(course, progress, effectivePermission);
    });
    selected = presentations.find((item) => entityId(item.course) === selectedCourseId) ||
      presentations[0] || null;
    const labels = optionLabels(presentations);
    selectedId = selected ? entityId(selected.course) : "";
    const selectLoading = Boolean(selectedId && homeLoadingCourseId === selectedId);
    selectMarkup = selected
      ? '<section class="clean-card home-course-selector-card" aria-labelledby="home-course-selector-label">' +
        '<label id="home-course-selector-label" class="home-course-selector-label" for="home-course-select">' +
        renderUiIcon("study", "home-tab-icon") + '<span>Curso</span></label>' +
        '<select id="home-course-select" data-field="home-course-select" aria-label="Selecionar curso"' +
        (selectLoading ? " disabled" : "") + ">" + presentations.map((item, index) =>
          '<option value="' + escapeHtml(entityId(item.course)) + '"' +
          ' aria-label="' + escapeHtml(labels[index].accessible) + '"' +
          (entityId(item.course) === selectedId ? " selected" : "") + ">" +
          escapeHtml(labels[index].visible) + "</option>").join("") + "</select>" +
        '<p class="visually-hidden" role="status" aria-live="polite">Curso selecionado: ' +
        escapeHtml(selected.title) + ".</p>" +
        renderCoursePreview({
          presentation: selected,
          runtimeStatus,
          loading: selectLoading,
          error: homeError
        }) + "</section>"
      : renderHomeMessage(visitor ? "Cursos públicos" : "Seus cursos",
        visitor ? "Nenhum curso público está disponível para estudo." : "Nenhum curso está disponível para estudo nesta conta.");
  }
  const topbarRuntimeStatus = selected
    ? { ...runtimeStatus, availableOffline: selected.availableOffline }
    : runtimeStatus;
  if (visitor) topbarRuntimeStatus.localOnly = true;
  const content =
    '<div class="study-home-feedback-layer">' +
    (homeNotice ? '<div class="study-home-feedback is-notice" role="status"><span>' +
      escapeHtml(homeNotice) + "</span>" + (reviewUndo
        ? '<button class="open-mini" type="button" data-action="undo-review-removal" aria-label="Desfazer" title="Desfazer">' +
          renderUiIcon("rotate", "home-tab-icon") + "</button>"
        : "") + "</div>" : "") +
    (homeError ? '<p class="study-home-feedback is-error" role="alert">' +
      escapeHtml(homeError) + "</p>" : "") +
    "</div>" +
    selectMarkup +
    renderReviewQueue(reviewItems, reviewHasMore, selectedId, reviewQueueOpen) +
    renderStudyHistory(studyHistory, visitor);
  return renderHomeArea({ runtimeStatus: topbarRuntimeStatus, content });
}

function renderAreaNavigation(profile) {
  const choice = (name, icon, active, action) => {
    const label = 'aria-label="' + name + '" title="' + name + '"';
    const symbol = renderUiIcon(icon, "home-tab-icon");
    return active
      ? '<span class="is-active" role="img" aria-current="page" ' + label + '>' + symbol + '</span>'
      : '<button type="button" data-action="' + action + '" ' + label + '>' + symbol + '</button>';
  };
  return '<nav class="home-product-switch" aria-label="Área principal">' +
    choice("Estudo", "study", !profile, "open-study") +
    choice("Perfil", "tags", profile, "open-profile") + "</nav>";
}
