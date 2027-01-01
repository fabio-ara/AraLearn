import { createUuid, UUID_PATTERN } from "../domain/identifiers.js";
import { acceptCourseProposal, authoringApi, beginCourseTurn, recordDecision, resolveCourseWrite, runCourseTurn } from "../assist/courseAuthoring.js";
import { canAmendChapter, canDivideChapter, canRecheckPractice, needsCourseRequest } from "../assist/courseAuthoringProgress.js";
import { loadCourseAuthoringFacts } from "../assist/courseAuthoringFacts.js";
import { readCourseDocument } from "../assist/courseAuthoringDocuments.js";
import { summarizeCourseAccess } from "./CourseSharingDialog.js";
import { AUTHORING_MODELS, authoringProfile } from "../assist/courseAuthoringProvider.js";
import { studyModelBudget } from "../domain/studyModelBudgets.js";
import { renderUiIcon } from "./renderUiIcons.js";
import { publicErrorMessage } from "./publicErrorMessage.js";
import { escapeHtml as escape, renderConversationText } from "./conversationText.js";

const prefix = "course.v1.conversation:";
const selectedKey = "course.v1.conversation-selection";
const pendingKey = "course.v1.pending-create";
const workKey = thread => "course.v1.authoring-work:" + thread;

// The conversation contains references. The separate recoverable working set
// holds pending uploads and the exact last command, never a provider transcript.
function persistentRow(row) {
  const reference = ({ id, name, type, hash, size, link }) => ({ id, name, type, hash, size, link, passages: [] });
  const saved = { ...row, documents: row.documents.map(reference), staged: row.staged.map(reference) };
  delete saved.accepting;
  delete saved.access;
  delete saved.queued;
  delete saved.suspended;
  for (const slot of ["job", "question", "proposal"]) {
    if (!row[slot]) continue;
    const turn = saved[slot] = { ...row[slot] };
    if (slot !== "proposal") turn.notes = [];
    for (const field of workFields) delete turn[field];
  }
  return saved;
}
const workFields = ["pending", "distribution", "material", "chapterSections", "prior", "extracts", "analysis", "repair", "requirementRepair", "reapply", "previousChoices", "controls", "screenDraft"];
function workingSet(row) {
  const files = [...row.staged, ...row.documents.filter(doc => !doc.link)];
  const turns = [];
  for (const turn of [row.job, row.question, row.proposal]) {
    if (!turn) continue;
    const fields = workFields.filter(key => turn[key] != null);
    if (fields.length) turns.push({ id: turn.id, ...Object.fromEntries(fields.map(key => [key, turn[key]])) });
  }
  return files.length || turns.length || row.suspended?.length ? { files, turns, suspended: row.suspended } : null;
}
function restoreWork(row, work) {
  if (!work) return;
  if (work.suspended?.length) row.suspended = work.suspended;
  for (const turn of [row.job, row.question, row.proposal]) {
    if (!turn) continue;
    const saved = work.turns?.find(item => item.id === turn.id) ?? (!work.turns && turn === row.job ? work : null);
    if (saved) for (const field of workFields) if (saved[field] != null) turn[field] = saved[field];
  }
}
const permissionKey = "course.v1.conversation-permission";
const icon = name => renderUiIcon(name, "home-tab-icon");
const action = (name, symbol, label, data = "") =>
  `<button type="button" class="icon-ghost" data-author="${name}" title="${escape(label)}" aria-label="${escape(label)}" ${data}>${icon(symbol)}</button>`;

function emptyRow(id, course) {
  return { id, thread: createUuid(), courseId: course ? id : null,
    title: course?.title || "Novo pedido", objective: course?.objective || "",
    open: !course, view: "course", collapsed: !course, draft: "", staged: [], documents: [],
    history: [], usage: [], position: null, version: 0 };
}

function usageText(row) {
  const lines = ["Medições desta instalação"];
  const totals = new Map();
  for (const item of row.usage) {
    const key = [item.providerId, item.model].join(" · ");
    const total = totals.get(key) ?? { tokens: 0, ms: 0, unknown: false };
    total.ms += item.elapsedMs ?? 0;
    if (Number.isFinite(item.input) && Number.isFinite(item.output)) total.tokens += item.input + item.output;
    else total.unknown = true;
    totals.set(key, total);
  }
  for (const [name, total] of totals) {
    lines.push(name + " · " + (total.ms / 1000).toLocaleString("pt-BR") + " s · " +
      total.tokens.toLocaleString("pt-BR") + " tokens medidos" + (total.unknown ? " · medição parcial" : ""));
  }
  lines.push(totals.size ? "Valor cobrado indisponível." : "Nenhuma medição disponível.");
  return lines.join("\n");
}

function markup(row, busy, warning, reenter) {
  const job = row.question ?? row.job;
  const acceptLabel = row.courseId ? "Aplicar proposta" : "Criar curso privado";
  const messages = row.history.map(item => `<article class="turn-${item.role}">
    <div${item.summary ? ' class="course-offer"' : ""}>${renderConversationText(item.summary ?? item.text)}${item.summary ?
      action("proposal-details", "info", "Ver proposta completa", 'aria-haspopup="dialog" data-id="' + escape(item.id) + '"') : ""}</div>${(item.files ?? []).map(name => "<small>" + escape(name) + "</small>").join("")}
    ${item.decision ? "<strong>" + escape(item.decision) + "</strong>" : ""}
    ${row.proposal && row.proposal.id === item.id ? `<div class="turn-actions">
      <span>${acceptLabel}?</span>
      ${action("decline", "remove-state", "Recusar", 'data-id="' + escape(item.id) + '"')}
      ${action("accept", "ready-state", acceptLabel, 'data-id="' + escape(item.id) + '"' + (reenter ? " disabled" : ""))}</div>` : ""}</article>`).join("");
  const files = row.staged.map(item => `<span>${escape(item.name)}${action("remove", "trash", "Retirar " + item.name, 'data-id="' + escape(item.id) + '"')}</span>`).join("");
  const status = busy ? `<span>${escape(job?.subject || "Conferindo")}</span>${action("pause", "excluded-state", "Pausar")}` :
    reenter ? '<span>Para criar o curso, entre novamente na mesma conta. O rascunho fica neste dispositivo.</span>' + action("reenter", "sign-in", "Entrar novamente") :
    !row.proposal && canDivideChapter(job, row.usage) ?
      `<span>O capítulo ficou longo para uma resposta. Retome para escrever por trechos.</span>${action("resume", "play", "Retomar")}` :
    !row.proposal && canAmendChapter(job, row.usage) ?
      `<span>Retome para corrigir os trechos do capítulo.</span>${action("resume", "play", "Retomar")}` :
    !row.proposal && canRecheckPractice(job, row.usage) ?
      `<span>Retome para conferir as atividades do rascunho.</span>${action("resume", "play", "Retomar")}` :
    !row.proposal && needsCourseRequest(job) ?
      `<span>${escape(job.progress.halted)}</span>${action("adjust", "edit", "Ajustar pedido")}` :
    job && !row.proposal ? `<span>Em pausa · ${escape(job.blocked || job.subject || job.checkpoint)}</span>${job.uncertain ?
      action("check-write", "search", "Conferir") : ""}${action("resume", "play", "Retomar")}` : "";
  return `<div class="course-turns" role="log" aria-label="Conversa de autoria" tabindex="0">${messages}</div>
    ${status || warning ? `<div class="course-turn-status" role="status">${warning ? "<span>" + escape(warning) + "</span>" : ""}${status}</div>` : ""}
    <div class="course-composer">${files ? '<div class="course-staged-files">' + files + "</div>" : ""}
    <textarea aria-label="Mensagem de autoria" data-field="course-message" rows="2"
       placeholder="${row.courseId ? "O que quer fazer no curso?" : "Descreva o curso…"}">${escape(row.draft)}</textarea>
    <div class="course-composer-buttons">${action("attach", "paperclip", "Anexar PDF ou TXT")}
      ${action("settings", "settings", "Configurar autoria por IA")}
      ${action("send", "arrow-up", "Enviar mensagem", reenter ? "disabled" : "")}</div></div>`;
}

// No queue, local conversation or provider settings are read until the server
// confirms the current account. Revocation leaves its checkpoints untouched.
export function createCourseConversation(options) {
  const { api, redraw } = options;
  const user = () => api.authClient.getSession()?.user?.id;
  const account = user();
  let active, checking, closed = false;
  const sameAccount = () => !closed && account && account === user();
  function disable() {
    if (!active) return;
    active.destroy();
    active = null;
    if (!closed) redraw();
  }
  async function checkAccess() {
    if (sameAccount()) {
      checking ??= authoringApi(api, "access", {}).finally(() => { checking = null; });
      const access = await checking.catch(() => null);
      if (sameAccount() && access?.enabled === true) return true;
    }
    disable();
    return false;
  }
  async function refresh() {
    if (!await checkAccess() || !sameAccount()) return;
    if (active) return active.refresh().catch(() => {});
    active = openCourseConversation(options, checkAccess, disable);
    await active.start();
  }
  const current = () => sameAccount() ? active : null;
  return {
    start: refresh, refresh,
    model: id => current()?.model(id),
    select: id => current()?.select(id),
    course: id => current()?.course(id),
    pause: id => current()?.pause(id),
    mount: card => current()?.mount(card),
    preserve: () => current()?.preserve(),
    removed: id => current()?.removed(id),
    handleBack: () => current()?.handleBack(),
    destroy() { closed = true; disable(); }
  };
}

function openCourseConversation({ root, editorRoot, api, controller, store, session, redraw, onChanged, onReenter }, checkAccess, disable) {
  const account = api.authClient.getSession()?.user?.id;
  const rows = new Map();
  const owned = new Map();
  const busy = new Map();
  const notices = new Map();
  const slots = new Map();
  let selectedId = "";
  let selectedByUser = false;
  let creationExpired = false;
  let destroyed = false;
  let pending = null;
  let authorized = null;
  let loadToken = 0;
  let settings;
  let proposalDetails;
  const accountCurrent = () => !destroyed && api.authClient.getSession()?.user?.id === account;
  const current = row => accountCurrent() && rows.get(row.id) === row;
  const active = () => rows.get(selectedId);
  const update = row => {
    if (accountCurrent() && (!row || row === active())) redraw();
  };
  function warn(row, text) {
    if (current(row)) {
      notices.set(row.thread, text);
      update(row);
    }
  }
  const storageError = row => warn(row, "Não foi possível guardar as últimas mudanças neste dispositivo. Confira o espaço e as outras abas.");
  function needsLogin(row, error) {
    if (row.courseId || !current(row) || error?.code !== "course_creation_session_expired") return false;
    creationExpired = true;
    notices.delete(row.thread);
    update();
    return true;
  }
  function queue(row, write) {
    const previous = slots.get(row.thread) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(write);
    slots.set(row.thread, next);
    return next;
  }
  function save(row, render = true) {
    if (render) update(row);
    return queue(row, async () => {
      if (!current(row)) return;
      const saved = persistentRow({ ...row, version: row.version + 1 });
      const payload = workingSet(row);
      const key = prefix + row.id;
      const work = workKey(row.thread);
      await store.updateCaches([key, work], values => {
        if ((values[key]?.version ?? 0) !== row.version) throw new Error("Conversa alterada em outra sessão.");
        return { [key]: saved, [work]: payload };
      });
      row.version = saved.version;
    });
  }
  function persist(row, render = true) {
    void save(row, render).catch(() => storageError(row));
  }
  async function moveCreated(row, courseId, command) {
    await queue(row, async () => {
      if (!current(row)) return;
      const oldId = row.id;
      const before = prefix + oldId;
      const after = prefix + courseId;
      const next = { ...row, id: courseId, courseId, title: command.title,
        objective: command.objective, version: 1, legacy: null, collapsed: true, job: row.job ? { ...row.job, creation: null } : null };
      const work = workKey(row.thread);
      const keys = [before, after, selectedKey, work];
      if (row.legacy) keys.push(pendingKey);
      await store.updateCaches(keys, values => {
        if (values[after] || values[before]?.thread !== row.thread ||
            values[before]?.version !== row.version ||
            (row.legacy && values[pendingKey]?.requestId !== command.requestId)) throw new Error("Criação em conferência.");
        return { [before]: null, [after]: persistentRow(next), [work]: workingSet(next),
          ...(row.legacy ? { [pendingKey]: null } : {}),
          ...(values[selectedKey] === oldId ? { [selectedKey]: courseId } : {}) };
      });
      rows.delete(oldId);
      Object.assign(row, { id: courseId, courseId, title: next.title, objective: next.objective, collapsed: true, legacy: null, version: 1 });
      owned.set(courseId, { id: courseId, title: row.title, objective: row.objective, visibility: "private" });
      rows.set(courseId, row);
      if (selectedId === oldId) selectedId = courseId;
      update();
      void reloadDetails(row);
    });
  }
  const configFor = () => {
    const value = session.read();
    return authorized && value.apiKey && authorized.providerId === value.providerId &&
      authorized.model === value.model && Object.hasOwn(AUTHORING_MODELS, value.providerId) &&
      AUTHORING_MODELS[value.providerId].includes(value.model) && authorized.key === value.apiKey ? value : null;
  };
  function pause(row) {
    busy.get(row.thread)?.abort();
  }
  async function run(row) {
    const config = configFor();
    const turn = row.question ?? row.job;
    if (!config || turn?.pair?.model !== config.model || turn?.pair?.providerId !== config.providerId) {
      openSettings(row);
      return;
    }
    if (busy.has(row.thread) || !turn || !current(row) || row.proposal) return;
    delete turn.blocked;
    const task = new AbortController();
    busy.set(row.thread, task);
    // While a long generation is outstanding, revocation also stops the
    // provider request. Once idle we only check on a new turn or foreground.
    const monitor = setInterval(() => { if (current(row)) void checkAccess(); }, 30_000);
    notices.delete(row.thread);
    try {
      await save(row);
      // Check before spending on a new proposal. Only acceptance binds
      // a generation. A pending creation must reconcile its original request.
      if (!row.courseId && !row.job?.creation) await api.getCourseCreationGeneration();
      if (task.signal.aborted || !current(row)) return;
      await runCourseTurn({ row, api, config, signal: task.signal, checkAccess,
        requestGo: input => api.requestGoAuthoring(input),
        active: () => current(row) && configFor()?.apiKey === config.apiKey,
        save: () => save(row), created: moveCreated,
        changed: async () => {
          if (!current(row)) return;
          await reloadDetails(row);
          await onChanged();
        },
        onUsage: async value => {
          if (current(row)) {
            row.usage.push(value);
            await save(row, false);
          }
        }
      });
    } catch (error) {
      if (!current(row)) return;
      if (error.code === "authoring_disabled") return disable();
      if (needsLogin(row, error)) return;
      if (error.code === "course_revision_conflict" || error.status === 410) {
        row.history.push({ role: "status", text: error.status === 410 ?
          "O pedido de criação expirou. Confira os dados e faça um novo pedido." :
          "O curso mudou. Confira a versão atual antes de fazer outra proposta." });
        if (turn === row.question) row.question = null;
        else if (turn.scope && error.status !== 410) turn.blocked = "O curso mudou. Envie o ajuste que deseja fazer.";
        else {
          if (turn.scope) (row.suspended ??= []).push(turn);
          row.job = null;
        }
        void reloadDetails(row);
      } else if (!task.signal.aborted) {
        if (turn.blocked) notices.delete(row.thread);
        else if (error.code === "provider_timeout") {
          notices.set(row.thread, "O serviço de IA demorou a responder. A solicitação ficou em pausa.");
        }
        else notices.set(row.thread, publicErrorMessage(error, turn.pending || turn.creation ?
          "Gravação em conferência. Retome para verificar o resultado." :
          "Não foi possível continuar. Confira a conexão e o serviço de IA."));
      }
    } finally {
      clearInterval(monitor);
      busy.delete(row.thread);
      if (current(row)) persist(row);
    }
  }
  async function reloadDetails(row) {
    if (current(row) && !row.courseId && row.open && row.proposal && !creationExpired) {
      try { await api.getCourseCreationGeneration(); }
      catch (error) { needsLogin(row, error); }
      return;
    }
    if (!current(row) || !row.courseId || !owned.has(row.id)) return;
    const gen = (row.generation ?? 0) + 1;
    row.generation = gen;
    const id = row.courseId;
    const valid = () => current(row) && gen === row.generation && owned.has(id);
    const access = controller.listCourseAccess(id).then(value => {
      if (valid()) {
        row.access = summarizeCourseAccess(value);
        row.access.visibility ??= owned.get(id).visibility;
        update(row);
      }
    }).catch(() => { if (valid()) { row.access = null; update(row); } });
    if (row.view === "plan" || row.proposal) {
      try {
        const facts = await loadCourseAuthoringFacts(api, id);
        if (valid()) {
          row.facts = facts;
          if (row.proposal && row.proposal.revision !== facts.revision) recordDecision(row, "Invalidada por mudança do curso");
          persist(row);
        }
      } catch {
        if (valid()) {
          row.facts = { ...row.facts, summary: row.facts ? "Última leitura disponível. Atualização pendente." : "Plano indisponível." };
          update(row);
        }
      }
    }
    await access;
  }
  async function refresh() {
    const token = ++loadToken;
    const courses = new Map();
    const pages = new Set();
    let cursor = null;
    do {
      const key = JSON.stringify(cursor);
      if (pages.has(key)) throw new Error("Paginação repetida.");
      pages.add(key);
      const page = await controller.listCourses({ cursor });
      if (!accountCurrent() || token !== loadToken) return;
      for (const item of page.items) if (item.ownership === "owned" && item.canEdit) {
        courses.set(item.courseId, { ...item, id: item.courseId, objective: item.goal });
      }
      cursor = page.hasMore ? page.nextCursor : null;
    } while (cursor);
    owned.clear();
    for (const [id, item] of courses) {
      owned.set(id, item);
      if (rows.has(id)) Object.assign(rows.get(id), { title: item.title, objective: item.objective });
    }
    for (const row of rows.values()) if (row.courseId && !owned.has(row.id)) pause(row);
    if (owned.has(selectedId) && !active()) rows.set(selectedId, emptyRow(selectedId, owned.get(selectedId)));
    update();
    if (active()) void reloadDetails(active());
  }
  async function start() {
    try {
      const [saved, id, permission, legacy] = await Promise.all([
        store.readCachePrefix(prefix), store.getCache(selectedKey), store.getCache(permissionKey), store.getCache(pendingKey)
      ]);
      if (!accountCurrent()) return;
      if (permission && permission.model === session.read().model && permission.providerId === session.read().providerId &&
          permission.connectionId && permission.connectionId === session.connection(permission.providerId).connectionId) {
        authorized = { ...permission, key: session.read().apiKey };
      }
      await Promise.all(saved.map(async ({ value }) => {
        if (!value?.id || !value.thread || rows.has(value.id)) return;
        const work = await store.getCache(workKey(value.thread));
        if (!accountCurrent() || rows.has(value.id)) return;
        for (const doc of [...value.documents, ...value.staged]) {
          const recovered = work?.files?.find(file => file.id === doc.id && file.hash === doc.hash);
          if (recovered) Object.assign(doc, recovered);
          else if (!doc.link && !doc.passages.length) notices.set(value.thread, "Anexe novamente " + doc.name + ".");
        }
        restoreWork(value, work);
        rows.set(value.id, value);
      }));
      if (legacy?.requestId) {
        const key = "pending:" + legacy.requestId;
        const row = rows.get(key) ?? emptyRow(key);
        row.legacy = legacy;
        row.title = legacy.title;
        row.open = true;
        rows.set(key, row);
      }
      if (!selectedByUser && id) selectedId = id;
      await refresh();
    } catch {
      if (accountCurrent()) { pending = "Não foi possível atualizar o acervo e as conversas."; update(); }
    }
  }
  function select(id) {
    selectedByUser = true;
    const old = active();
    if (old && !old.courseId && !old.legacy && !old.draft && !old.staged.length && !old.history.length && !old.job) {
      rows.delete(old.id);
      void store.putCache(prefix + old.id, null);
    }
    if (id === ":new") {
      id = "draft:" + createUuid();
      rows.set(id, emptyRow(id));
    }
    selectedId = id;
    if (!rows.has(id) && owned.has(id)) rows.set(id, emptyRow(id, owned.get(id)));
    const row = active();
    void store.putCache(selectedKey, id).catch(() => row && storageError(row));
    update();
    if (row) {
      void reloadDetails(row);
      if (!row.courseId) editorRoot.querySelector("[data-field=course-message]")?.focus();
    }
  }
  function model(fallback) {
    if (!selectedId) selectedId = fallback || owned.keys().next().value || rows.keys().next().value || "";
    if (!rows.has(selectedId) && owned.has(selectedId)) rows.set(selectedId, emptyRow(selectedId, owned.get(selectedId)));
    const courses = [...owned.values()];
    let index = 0;
    for (const row of rows.values()) if (!row.courseId) {
      const firstLine = (row.history[0]?.text || row.draft || "").split(/\r?\n/u)
        .map(line => line.trim()).find(line => line && !line.startsWith("```")) || "";
      const preview = firstLine.length > 56 ? firstLine.slice(0, 55).trimEnd() + "…" : firstLine;
      courses.push({ id: row.id, draft: true, title: row.legacy ? "Criação pendente · " + row.title :
        "Rascunho " + (++index) + (preview ? " · " + preview : ""), objective: "" });
    }
    const row = active();
    const base = { courses, selectedId };
    if (!row || row.courseId && !owned.has(row.id)) return base;
    const running = busy.has(row.thread);
    const chatHtml = row.legacy ? `<p>${escape(row.legacy.title)}</p><p>${escape(row.legacy.objective)}</p>
      ${action("recover", "ready-state", "Confirmar o mesmo pedido")}<p>${escape(notices.get(row.thread))}</p>` :
      markup(row, running, notices.get(row.thread) || pending, creationExpired && !row.courseId);
    return { ...base, open: row.open, view: row.view, collapsed: row.open && row.collapsed,
      access: row.access ?? { count: null, visibility: owned.get(row.id)?.visibility },
      facts: row.facts, usageText: usageText(row), chatHtml, hasHistory: row.history.length > 0,
      busy: running };
  }
  // The study shell replaces its DOM on sync, including during typing or a menu choice.
  function preserve() {
    const card = editorRoot.querySelector(".course-authoring-card");
    if (!card) return null;
    const field = card.querySelector("[data-field=course-message]");
    const focused = card.ownerDocument.activeElement;
    return {
      course: card.querySelector("select")?.value,
      menu: Boolean(card.querySelector(":popover-open")),
      action: card.contains(focused) ? focused.dataset.action : null,
      view: focused?.dataset.view,
      author: card.contains(focused) ? focused.dataset.author : null,
      selection: field && focused === field ? [field.selectionStart, field.selectionEnd] : null,
      tab: card.querySelector("#course-authoring-view")?.dataset.view,
      scroll: card.querySelector("#course-authoring-view")?.scrollTop
    };
  }
  function mount(previous) {
    const row = active();
    if (!row || row.courseId && !owned.has(row.id)) return;
    const log = editorRoot.querySelector(".course-turns");
    if (log) {
      const last = log.lastElementChild;
      if (row.position == null && last?.classList.contains("turn-assistant") && last.clientHeight > log.clientHeight) {
        log.scrollTop = last.getBoundingClientRect().top - log.getBoundingClientRect().top;
      } else log.scrollTop = row.position ?? log.scrollHeight;
      log.onscroll = () => {
        if (row !== active() || !log.isConnected) return;
        const position = log.scrollHeight - log.scrollTop - log.clientHeight <= 3 ? null : log.scrollTop;
        if (position !== row.position) { row.position = position; persist(row, false); }
      };
    }
    const textarea = editorRoot.querySelector("[data-field=course-message]");
    const view = editorRoot.querySelector("#course-authoring-view");
    if (view && !view.hidden) {
      view.scrollTop = row.scroll?.[row.view] ?? 0;
      view.onscroll = () => {
        if (row !== active() || !view.isConnected || view.dataset.view !== row.view) return;
        row.scroll ??= {};
        if (row.scroll[row.view] === view.scrollTop) return;
        row.scroll[row.view] = view.scrollTop;
        persist(row, false);
      };
    }
    if (previous && previous.course === row.id) {
      const menu = editorRoot.querySelector("#home-course-actions-menu");
      if (previous.menu && menu) menu.showPopover?.();
      if (view && previous.tab === row.view && previous.scroll) view.scrollTop = previous.scroll;
      if (textarea && previous.selection) {
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(...previous.selection);
      } else if (previous.action || previous.author) {
        const target = [...editorRoot.querySelectorAll(".course-authoring-card button")].find(el =>
          el.dataset.view === previous.view && (previous.action ? el.dataset.action === previous.action :
            el.dataset.author === previous.author));
        target?.focus({ preventScroll: true });
      }
    }
    if (textarea) {
      textarea.oninput = () => {
        row.draft = textarea.value;
        persist(row, false);
      };
      textarea.onkeydown = event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
          event.preventDefault();
          void handle(row, "send").catch(() => storageError(row));
        }
      };
    }
  }
  function openSettings(row) {
    if (settings) return;
    const dialog = root.ownerDocument.createElement("dialog");
    settings = dialog;
    dialog.className = "course-ia-dialog";
    dialog.setAttribute("aria-labelledby", "course-ai-title");
    dialog.innerHTML = `<form>
      <header>${action("back", "arrow-left", "Voltar à conversa")}<h2 id="course-ai-title">Serviço de IA</h2>
        <button type="submit" class="icon-ghost" aria-label="Guardar configuração">${icon("save")}</button></header>
      <div class="course-ia-field">
        <label>Serviço<select name="provider"><option value="deepseek">DeepSeek</option>
          <option value="opencode-go">OpenCode Go</option>
          <option value="vercel">Vercel Token Pass</option></select></label>
        ${action("info", "info", "Informações sobre a chave, o envio e o consumo", 'aria-haspopup="dialog" aria-controls="course-ia-info"')}
      </div>
      <label>Modelo<select name="model"></select></label>
      <div class="course-ia-field">
        <label>Chave de API<input name="key" type="password" autocomplete="off" spellcheck="false"></label>
        ${action("forget", "trash", "Apagar chave")}
      </div>
      <label><input type="checkbox" name="sync"> Guardar a chave na minha conta</label>
      <label><input type="checkbox" name="consent"> Autorizo o envio de dados e o consumo pago para criar cursos neste dispositivo.</label>
      <p role="status"></p></form>
      <dialog class="course-assistance-info" id="course-ia-info" aria-labelledby="course-ia-info-title">
        <header><h2 id="course-ia-info-title">Serviço de IA</h2>
          ${action("close-info", "remove-state", "Fechar informações")}</header>
        <div>
          <p class="service-terms"></p>
          <p>O serviço recebe seu pedido, o contexto da conversa, dados do curso e trechos dos anexos.</p>
          <p class="connection-terms"></p>
          <p>Para cancelar a chave, revogue-a no serviço de IA.</p>
        </div>
      </dialog>`;
    root.append(dialog);
    const form = dialog.querySelector("form");
    const fields = form.elements;
    const details = dialog.querySelector("#course-ia-info");
    const more = form.querySelector("[data-author=info]");
    const forget = form.querySelector("[data-author=forget]");
    more.onclick = () => details.showModal();
    details.querySelector("[data-author=close-info]").onclick = () => details.close();
    details.onclose = () => more.focus();
    fields.provider.value = session.read().providerId || "deepseek";
    const feedback = form.querySelector("[role=status]");
    const load = () => {
      const provider = fields.provider.value;
      const connection = session.connection(provider);
      const go = provider === "opencode-go";
      const models = AUTHORING_MODELS[provider];
      fields.model.replaceChildren(...models.map(model =>
        new Option(studyModelBudget({ providerId: provider, model }).label, model)));
      if (models.includes(connection.model)) fields.model.value = connection.model;
      fields.key.value = "";
      fields.key.placeholder = connection.apiKey ? "Chave configurada" : "Informe a chave";
      fields.sync.checked = connection.account === true;
      fields.sync.disabled = provider !== "deepseek" || fields.sync.checked;
      fields.sync.closest("label").hidden = provider !== "deepseek";
      forget.hidden = !connection.apiKey;
      forget.title = connection.account ? "Apagar chave da conta" : "Apagar chave deste dispositivo";
      forget.setAttribute("aria-label", forget.title);
      feedback.textContent = "";
      details.querySelector(".service-terms").textContent = provider === "vercel"
        ? "Os pedidos vão diretamente ao Vercel AI Gateway e usam apenas a franquia do Token Pass. Sem franquia, a autoria pausa."
        : go
        ? "A chave e os pedidos passam pelo servidor do AraLearn a cada envio ao OpenCode Go. O serviço usa sua cota e pode cobrar excedentes conforme seu plano."
        : "A DeepSeek cobra pelos tokens enviados e recebidos. Um pedido pode gerar várias chamadas diretas. Você pode pausar.";
      details.querySelector(".connection-terms").textContent = provider !== "deepseek"
        ? "A chave fica neste dispositivo e vale para autoria e assistência."
        : "A chave vale para autoria e assistência. Na conta, ela fica criptografada e disponível nos seus aparelhos. Autorize a criação em cada um.";
      const active = configFor();
      fields.consent.checked = active?.providerId === provider && active.model === fields.model.value;
    };
    function close() {
      form.reset();
      dialog.close();
      dialog.remove();
      settings = null;
      editorRoot.querySelector("[data-author=settings]")?.focus();
    }
    fields.provider.onchange = load;
    fields.model.onchange = () => { fields.consent.checked = false; };
    fields.key.oninput = () => { fields.consent.checked = false; };
    dialog.oncancel = event => {
      if (event.target !== dialog) return;
      event.preventDefault();
      close();
    };
    dialog.querySelector("[data-author=back]").onclick = close;
    forget.onclick = async () => {
      const id = fields.provider.value;
      for (const task of busy.values()) task.abort();
      if (authorized?.providerId === id) {
        authorized = null;
        await store.putCache(permissionKey, null);
      }
      try {
        await session.forget(id);
        load();
        feedback.textContent = "Chave removida.";
      } catch { feedback.textContent = "Não foi possível confirmar a remoção da chave."; }
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const providerId = fields.provider.value;
      if (!accountCurrent() || !Object.hasOwn(AUTHORING_MODELS, providerId) ||
          !AUTHORING_MODELS[providerId].includes(fields.model.value)) return;
      const model = fields.model.value;
      const apiKey = fields.key.value.trim() || session.connection(providerId).apiKey;
      const consent = fields.consent.checked;
      if (consent && !apiKey) { feedback.textContent = "Informe a chave do serviço."; return; }
      const pair = { providerId, model };
      for (const task of busy.values()) task.abort();
      authorized = null;
      try {
        session.update({ ...pair, apiKey });
        if (apiKey) await session.remember({ sync: fields.sync.checked });
        const permission = consent ? { ...pair, connectionId: session.connection(providerId).connectionId } : null;
        await store.putCache(permissionKey, permission);
        if (permission) authorized = { ...permission, key: apiKey };
        close();
        warn(row, consent ? "Configuração guardada." : "Envio por IA desativado.");
      } catch { feedback.textContent = "Não foi possível guardar a configuração."; }
    };
    load();
    dialog.showModal();
  }
  function attach(row) {
    const input = root.ownerDocument.createElement("input");
    input.type = "file";
    input.accept = ".txt,.pdf,text/plain,application/pdf";
    input.multiple = true;
    input.onchange = async () => {
      for (const file of input.files) {
        try {
          const document = await readCourseDocument(file);
          if (!current(row)) return;
          if (![...row.staged, ...row.documents].some(item => item.hash === document.hash)) {
            row.staged.push(document);
            recordDecision(row, "Substituída após mudança nos anexos");
            await save(row);
          }
        } catch { warn(row, "Não foi possível preparar " + file.name + ". Confira o formato, o tamanho e a proteção."); }
      }
    };
    input.click();
  }
  function showProposal(row, id) {
    const item = row.history.find(message => message.id === id && message.summary);
    if (!item || proposalDetails) return;
    const dialog = root.ownerDocument.createElement("dialog");
    proposalDetails = dialog;
    dialog.className = "course-assistance-info course-proposal-details";
    dialog.setAttribute("aria-labelledby", "course-offer-title");
    dialog.innerHTML = `<header><h2 id="course-offer-title">Proposta</h2>
      ${action("close-details", "remove-state", "Fechar proposta")}</header><div tabindex="0"></div>`;
    dialog.querySelector("div").innerHTML = renderConversationText(item.text);
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.onclose = () => {
      dialog.remove();
      proposalDetails = null;
      if (row === active()) editorRoot.querySelector("[data-field=course-message]")?.focus({ preventScroll: true });
    };
    root.append(dialog);
    dialog.showModal();
  }
  async function handle(row, name, node) {
    if (!current(row) || row !== active() || row.courseId && !owned.has(row.id)) return;
    const id = node?.dataset.id;
    if (name === "author-chat") {
      row.open = !row.open;
      row.collapsed = false;
      persist(row);
      if (row.open) void reloadDetails(row);
    } else if (name === "author-view") {
      const view = node.dataset.view;
      row.collapsed = row.open && view === row.view && !row.collapsed;
      row.view = view;
      persist(row);
      if (view === "plan") void reloadDetails(row);
    } else if (name === "reenter" && creationExpired && !row.courseId) {
      if (busy.size || [...rows.values()].some(item => item.accepting)) {
        return warn(row, "Pause a autoria em andamento antes de entrar novamente.");
      }
      if (!globalThis.confirm("Sair apenas neste dispositivo e entrar novamente? As conversas e os anexos salvos ficam disponíveis para a mesma conta.")) return;
      await save(row, false);
      await Promise.all(slots.values());
      if (current(row) && row === active() && !busy.size) await onReenter();
    } else if (name === "adjust") {
      editorRoot.querySelector("[data-field=course-message]")?.focus();
    } else if (name === "settings") openSettings(row);
    else if (name === "proposal-details") showProposal(row, id);
    else if (name === "check-write" && row.job?.uncertain && !busy.has(row.thread)) {
      const operation = row.job.pending?.body?.operationId;
      const facts = await loadCourseAuthoringFacts(api, row.courseId);
      if (!current(row) || row !== active() || busy.has(row.thread) || !operation ||
          operation !== row.job?.pending?.body?.operationId) return;
      if (!globalThis.confirm("Tentativa em conferência\n" + row.job.subject + "\n\n" + facts.summary +
          "\n\nJá conferiu o material salvo e quer encerrar esta tentativa? O pedido ficará em pausa. Nenhuma aula será apagada.")) return;
      row.accepting = true;
      try {
        await resolveCourseWrite(row, api, operation);
        notices.delete(row.thread);
      } catch {
        warn(row, "A tentativa ainda está em conferência. Retome para consultar novamente.");
      } finally {
        row.accepting = false;
        persist(row);
      }
    }
    else if (name === "pause") pause(row);
    else if (name === "attach") attach(row);
    else if (name === "remove") {
      row.staged = row.staged.filter(item => item.id !== id);
      persist(row);
    } else if (name === "decline" && id === row.proposal?.id) {
      recordDecision(row, "Recusada");
      persist(row);
    } else if (name === "author-clear" || name === "author-discard") {
      const discard = name === "author-discard";
      if (row.legacy || row.accepting || row.job?.creation || row.job?.pending || (discard && row.courseId)) {
        warn(row, "Confira a operação em andamento antes de apagar.");
        return;
      }
      if (!globalThis.confirm(discard ? "Descartar este rascunho do dispositivo?" :
        "Limpar a conversa de “" + row.title + "” neste dispositivo? Aulas, progresso, consumo e texto não enviado serão preservados.")) return;
      pause(row);
      row.job = row.proposal = row.question = null;
      delete row.suspended;
      row.history = [];
      row.documents = [];
      row.position = null;
      notices.delete(row.thread);
      if (discard) {
        rows.delete(row.id);
        await queue(row, () => store.updateCaches([prefix + row.id, workKey(row.thread)], () =>
          ({ [prefix + row.id]: null, [workKey(row.thread)]: null })));
        select(owned.keys().next().value || "");
      } else await save(row);
    } else if (name === "recover" && row.legacy) {
      if (busy.has(row.thread)) return;
      busy.set(row.thread, new AbortController());
      try {
        const original = await store.getCache(pendingKey);
        if (JSON.stringify(original) !== JSON.stringify(row.legacy)) return;
        await save(row);
        if (!await checkAccess() || !current(row)) return;
        const result = await api.createCourse(original);
        if (!UUID_PATTERN.test(result?.courseId)) throw new Error();
        await moveCreated(row, result.courseId, original);
        row.legacy = null;
        await save(row);
        await onChanged();
      } catch { warn(row, "Não foi possível confirmar a criação."); }
      finally { busy.delete(row.thread); update(); }
    } else if (["send", "accept", "resume"].includes(name)) {
      if (creationExpired && !row.courseId) return;
      if (busy.has(row.thread)) {
        if (name === "send" && row.draft.trim()) { row.queued = true; pause(row); }
        return;
      }
      if (row.accepting) return;
      const config = configFor();
      if (!config) { openSettings(row); return; }
      const pair = { providerId: config.providerId, model: config.model, profile: authoringProfile(config) };
      if (name === "send") {
        if (!row.draft.trim() && !row.staged.length) return;
        beginCourseTurn(row, pair);
        row.position = null;
      } else if (name === "accept") {
        try { await acceptCourseProposal(row, id, api); }
        catch (error) {
          persist(row);
          if (needsLogin(row, error)) return;
          warn(row, error.status || error instanceof TypeError
            ? publicErrorMessage(error, "Não foi possível conferir a proposta. Tente novamente.")
            : "A proposta precisa ser revista. Confira o curso, o pedido e os anexos.");
          return;
        }
      }
      await run(row);
      if (row.queued && current(row)) {
        row.queued = false;
        if (row === active() && row.draft.trim()) await handle(row, "send");
      }
    }
  }
  const click = event => {
    const element = event.target.closest?.("[data-author], [data-action^=author-]");
    if (!element || !event.isTrusted) return;
    const row = active();
    if (row) void handle(row, element.dataset.author || element.dataset.action, element)
      .catch(() => storageError(row));
  };
  // WebView can resize only the visual viewport while the layout viewport
  // still extends below the keyboard. Constrain just the active chat card.
  const viewport = editorRoot.ownerDocument.defaultView?.visualViewport;
  let frame;
  function fitKeyboard() {
    if (!viewport || frame || destroyed) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (destroyed) return;
      const card = editorRoot.querySelector(".course-authoring-card");
      if (!card) return;
      const input = editorRoot.ownerDocument.activeElement;
      if (!card.contains(input) || input.dataset.field !== "course-message" || viewport.scale > 1.05) {
        card.style.removeProperty("max-height");
        return;
      }
      const bottom = viewport.offsetTop + viewport.height;
      const available = Math.floor(bottom - card.getBoundingClientRect().top - 8);
      card.style.maxHeight = Math.max(260, available) + "px";
      const composer = input.closest(".course-composer");
      if (composer && composer.getBoundingClientRect().bottom > bottom) {
        composer.scrollIntoView({ block: "end", inline: "nearest" });
      }
    });
  }
  viewport?.addEventListener("resize", fitKeyboard);
  editorRoot.addEventListener("focusin", fitKeyboard);
  editorRoot.addEventListener("focusout", fitKeyboard);
  editorRoot.addEventListener("click", click);
  return {
    model, mount, preserve, start, select, refresh,
    course: id => owned.get(id),
    pause: id => rows.has(id) && pause(rows.get(id)),
    async removed(id) {
      const row = rows.get(id);
      if (row) { pause(row); rows.delete(id); }
      owned.delete(id);
      if (selectedId === id) selectedId = "";
      if (row) await queue(row, () => store.updateCaches([prefix + id, workKey(row.thread)], () =>
        ({ [prefix + id]: null, [workKey(row.thread)]: null })));
      else await store.putCache(prefix + id, null);
      if (await store.getCache(selectedKey) === id) await store.putCache(selectedKey, null);
    },
    handleBack() {
      if (proposalDetails) { proposalDetails.close(); return true; }
      if (settings) {
        const info = settings.querySelector("#course-ia-info");
        if (info.open) info.close();
        else settings.querySelector("[data-author=back]").click();
        return true;
      }
      const row = active();
      if (row?.open && editorRoot.querySelector("#course-authoring-chat")) {
        row.open = false;
        row.collapsed = false;
        persist(row);
        editorRoot.querySelector("[data-action=author-chat]")?.focus();
        return true;
      }
      return false;
    },
    destroy() {
      destroyed = true;
      for (const operation of busy.values()) operation.abort();
      authorized = null;
      settings?.remove();
      proposalDetails?.remove();
      if (frame) cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", fitKeyboard);
      editorRoot.removeEventListener("focusin", fitKeyboard);
      editorRoot.removeEventListener("focusout", fitKeyboard);
      editorRoot.removeEventListener("click", click);
      rows.clear();
    }
  };
}
