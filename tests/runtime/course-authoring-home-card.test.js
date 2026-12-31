import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { renderHomeScreen } from "../../src/ui/renderHomeScreen.js";

const fixture = JSON.parse(fs.readFileSync(
  new URL("../fixtures/package/project-minimal.json", import.meta.url),
  "utf8"
));

function clone(value) {
  return structuredClone(value);
}

function fixtureCourse(id = "", title = "") {
  const course = clone(fixture.courses[0]);
  if (id) course.id = id;
  if (title) course.title = title;
  return course;
}

function selectMarkup(html) {
  return html.match(/<select\b[\s\S]*?<\/select>/u)?.[0] || "";
}

function menuMarkup(html) {
  return html.match(/<div class="home-course-lifecycle-menu[\s\S]*?<\/div>/u)?.[0] || "";
}

function options(markup) {
  return [...markup.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/gu)].map((match) => ({
    attributes: match[1],
    text: match[2]
  }));
}

function buttonMarkup(html, action) {
  return html.match(new RegExp(
    '<button[^>]*data-action="' + action + '"[^>]*>[\\s\\S]*?<\\/button>',
    "u"
  ))?.[0] || "";
}

function buttonsFor(html, action) {
  return [...html.matchAll(new RegExp(
    '<button[^>]*data-action="' + action + '"[^>]*>[\\s\\S]*?<\\/button>',
    "gu"
  ))].map((match) => match[0]);
}

function factValue(html, key) {
  const match = html.match(new RegExp(
    'data-course-fact="' + key + '"[\\s\\S]*?class="progress-meta-item-value">([^<]*)<',
    "u"
  ));
  return match ? match[1] : "";
}

function ownerRender({
  course = fixtureCourse("own-1", "Curso próprio"),
  progress = { version: 1, lessons: {} },
  authoring = {},
  permission = { ownership: "owned", canCopy: true, availableOffline: true },
  runtimeStatus = {}
} = {}) {
  const authoringCourse = {
    id: course.id,
    title: course.title,
    objective: course.goal,
    draft: false,
    visibility: "private",
    ...(authoring.course || {})
  };
  return renderHomeScreen({
    project: { contract: "aralearn.course.v1", scope: "course", courses: [course] },
    progress,
    runtimeStatus,
    editorSupport: { coursePermissionsById: { [course.id]: permission } },
    authoring: {
      courses: authoring.courses || [authoringCourse],
      selectedId: authoring.selectedId ?? course.id,
      open: authoring.open === true,
      view: authoring.view || "course",
      collapsed: authoring.collapsed === true,
      access: authoring.access || { count: null, visibility: "private" },
      facts: authoring.facts || {},
      usageText: authoring.usageText || "",
      chatHtml: authoring.chatHtml || "",
      hasHistory: authoring.hasHistory === true,
      busy: authoring.busy === true
    }
  });
}

test("acrescenta cursos próprios ao fim sem duplicar ID nem alterar a ordem e distingue homônimos", () => {
  const received = fixtureCourse("received-1", "Título homônimo");
  const owned = fixtureCourse("owned-1", "Título homônimo");
  const project = { ...clone(fixture), courses: [received, owned] };
  const before = project.courses.map((course) => course.id);
  const html = renderHomeScreen({
    project,
    progress: { version: 1, lessons: {} },
    editorSupport: {
      coursePermissionsById: {
        "received-1": { ownership: "shared", canCopy: false },
        "owned-1": { ownership: "owned", canCopy: true, availableOffline: true }
      }
    },
    authoring: {
      courses: [
        { id: "owned-1", title: "Título homônimo", objective: "Objetivo próprio", draft: false, visibility: "private" },
        { id: "draft-1", title: "Título homônimo", objective: "Rascunho", draft: true, visibility: "private" },
        { id: "draft-2", title: "Novo curso…", objective: "Outro rascunho", draft: true, visibility: "private" },
        { id: "draft-1", title: "Duplicado ignorado", objective: "", draft: true, visibility: "private" }
      ],
      selectedId: "draft-1",
      open: false,
      view: "course",
      collapsed: false,
      access: { count: null, visibility: "private" },
      facts: {},
      usageText: "",
      chatHtml: "",
      hasHistory: false,
      busy: false
    }
  });
  const select = selectMarkup(html);
  const optionList = options(select);

  assert.equal((html.match(/<select\b/gu) || []).length, 1);
  assert.equal((html.match(/data-action="create-private-course"/gu) || []).length, 0);
  assert.equal(optionList.length, 5, "quatro cursos e a opção de novo curso");
  assert.deepEqual(
    optionList.slice(0, 4).map((option) => option.attributes.match(/value="([^"]*)"/u)?.[1]),
    ["received-1", "owned-1", "draft-1", "draft-2"]
  );
  assert.deepEqual(project.courses.map((course) => course.id), before);
  assert.equal(optionList[2].text, "Título homônimo · opção 3");
  assert.match(optionList[2].attributes, /\bselected\b/u);
  assert.match(optionList[0].attributes, /aria-label="Título homônimo, Curso compartilhado, opção 1"/u);
  assert.match(optionList[1].attributes, /aria-label="Título homônimo, Curso próprio, opção 2"/u);
  assert.match(optionList[2].attributes, /aria-label="Título homônimo, Rascunho, opção 3"/u);
  assert.match(optionList[3].attributes, /aria-label="Novo curso…, Rascunho"/u);
  assert.match(select, /<optgroup label="Criar curso"><option value=":new" aria-label="Criar novo curso">Novo curso…<\/option><\/optgroup>/u);
  assert.equal(optionList[3].text, "Novo curso…", "curso homônimo continua selecionável pelo próprio ID");
  assert.equal(optionList[4].text, "Novo curso…");
  assert.match(optionList[4].attributes, /value=":new"/u);
  assert.match(html, /<h2 class="card-title course-authoring-card-title">Título homônimo<\/h2>/u);
  assert.doesNotMatch(html, /home-course-ownership/u);
  assert.match(html, /Rascunho em preparação\. Ainda não há progresso de estudo/u);
  assert.equal(buttonsFor(html, "author-view").length, 3);
  assert.equal(buttonMarkup(html, "author-chat").length > 0, true);
  assert.equal((html.match(/data-action="share-course"/gu) || []).length, 0);
  assert.equal((html.match(/data-action="open-course"/gu) || []).length, 0);
});

test("titular recebe faixa com um só acesso, três vistas, conversa e play apenas para estudo real", () => {
  const course = fixtureCourse("own-real", "Título integral <b>sem corte</b>");
  const moduleValue = course.modules[0];
  const lesson = moduleValue.lessons[0];
  const microsequence = lesson.microsequences[0];
  const unit = microsequence.studyUnits[0];
  const lessonKey = course.id + "::" + moduleValue.id + "::" + lesson.id;
  const html = ownerRender({
    course,
    progress: {
      version: 1,
      lessons: {
        [lessonKey]: { cursorStudyUnitId: unit.id, completedStudyUnitIds: [unit.id] }
      }
    },
    authoring: {
      course: {
        title: "Título integral <b>sem corte</b>",
        objective: "Objetivo pessoal <forte>",
        visibility: "private"
      },
      open: false,
      view: "course",
      collapsed: true,
      access: { count: 3, visibility: "private" },
      hasHistory: true,
      chatHtml: "<p data-secret-chat>não deve aparecer</p>"
    }
  });
  const menu = menuMarkup(html);
  const share = buttonMarkup(html, "share-course");
  const play = buttonMarkup(html, "open-course");
  const chat = buttonMarkup(html, "author-chat");
  const views = buttonsFor(html, "author-view");

  assert.equal((html.match(/<select\b/gu) || []).length, 1);
  assert.ok(html.indexOf("</select>") < html.indexOf('data-action="course-lifecycle-menu"'));
  assert.match(html, /class="icon-ghost course-authoring-card-menu-trigger"[^>]*data-action="course-lifecycle-menu"[^>]*title="Ações deste curso"[^>]*aria-label="Ações deste curso"/u);
  assert.equal((html.match(/data-action="create-private-course"/gu) || []).length, 0);
  assert.doesNotMatch(menu, /data-action="share-course"/u);
  assert.doesNotMatch(menu, /data-action="author-discard"/u);
  assert.match(menu, /data-course-files="sources"[\s\S]*?>Fontes e arquivos<\/span>/u);
  assert.match(menu, /data-course-files="audio"[\s\S]*?>Áudio do curso<\/span>/u);
  assert.match(menu, /data-action="copy-course"[\s\S]*?>Copiar<\/span>/u);
  assert.match(menu, /data-action="reset-course-progress"[\s\S]*?>Zerar progresso<\/span>/u);
  assert.match(menu, /data-action="author-clear"[\s\S]*?>Limpar conversa<\/span>/u);
  assert.match(menu, /data-action="delete-owned-course"[\s\S]*?>Excluir curso<\/span>/u);
  assert.match(menu, /aria-label="Excluir este curso"/u);

  assert.equal((html.match(/data-action="share-course"/gu) || []).length, 1);
  assert.match(share, /data-access-visibility="private"/u);
  assert.match(share, /data-authoring-icon="lock"/u);
  assert.doesNotMatch(share, /data-authoring-icon="globe"/u);
  assert.match(share, /class="course-authoring-card-access-badge" aria-hidden="true">3</u);
  assert.match(share, /aria-label="Acesso ao curso: privado; 3 pessoas com acesso confirmadas"/u);

  assert.deepEqual(
    views.map((markup) => markup.match(/data-view="([^"]+)"/u)?.[1]),
    ["course", "plan", "usage"]
  );
  assert.deepEqual(
    views.map((markup) => markup.match(/title="([^"]+)"/u)?.[1]),
    ["Curso", "Plano e produção", "Tempo e consumo"]
  );
  assert.match(views[0], /class="[^"]*is-active[^"]*"|class="[^"]*is-active/u);
  assert.match(views[0], /aria-pressed="true"/u);
  assert.match(views[1], /aria-pressed="false"/u);

  assert.match(chat, /aria-controls="course-authoring-chat"/u);
  assert.match(chat, /aria-expanded="false"/u);
  assert.match(chat, /title="Conversa do curso"/u);
  assert.match(html, /<div class="course-authoring-chat course-authoring-card-chat-panel" id="course-authoring-chat" role="region" aria-label="Conversa do curso" hidden><\/div>/u);
  assert.doesNotMatch(html, /data-secret-chat/u);

  assert.ok(play.length > 0);
  assert.doesNotMatch(play, /\bdisabled\b/u);
  assert.match(play, /^<button class="home-course-entry course-authoring-card-play"/u);
  assert.match(play, /aria-label="Abrir Título integral &lt;b&gt;sem corte&lt;\/b&gt;"/u);

  assert.match(html, /<h2 class="card-title course-authoring-card-title">Título integral &lt;b&gt;sem corte&lt;\/b&gt;<\/h2>/u);
  assert.doesNotMatch(html, /home-course-ownership/u);
  assert.doesNotMatch(html, /data-action="key"/u);
  assert.match(html, /<p class="card-subtitle course-authoring-card-objective">Objetivo pessoal &lt;forte&gt;<\/p>/u);
  assert.match(html, /<div class="card-progress-fill" style="width:50%"/u);
  assert.match(html, /aria-label="Progresso: 1 de 2"/u);
  assert.match(html, />1\/2<\/span>/u);
  assert.match(html, /<div class="course-authoring-view course-authoring-card-view course-authoring-view-course"[^>]*data-view="course">/u);
  assert.doesNotMatch(html, /is-view-collapsed/u);
  assert.doesNotMatch(html, /id="course-authoring-view"[^>]*hidden/u);
  assert.ok(html.includes("Objetivo pessoal &lt;forte&gt;"));
});

test("acesso público usa globo sem contagem e badge só aparece quando a contagem privada está confirmada", () => {
  const pub = ownerRender({
    authoring: { access: { count: 5, visibility: "public" } }
  });
  const pubShare = buttonMarkup(pub, "share-course");
  assert.match(pubShare, /data-access-visibility="public"/u);
  assert.match(pubShare, /data-authoring-icon="globe"/u);
  assert.doesNotMatch(pubShare, /data-authoring-icon="lock"/u);
  assert.doesNotMatch(pubShare, /course-authoring-card-access-badge/u);
  assert.doesNotMatch(pubShare, />5</u);
  assert.match(pubShare, /aria-label="Acesso ao curso: público"/u);

  const unknown = ownerRender({
    authoring: { access: { count: null, visibility: "private" } }
  });
  const unknownShare = buttonMarkup(unknown, "share-course");
  assert.match(unknownShare, /data-authoring-icon="lock"/u);
  assert.doesNotMatch(unknownShare, /course-authoring-card-access-badge/u);

  const zero = ownerRender({
    authoring: { access: { count: 0, visibility: "private" } }
  });
  const zeroShare = buttonMarkup(zero, "share-course");
  assert.match(zeroShare, /course-authoring-card-access-badge" aria-hidden="true">0</u);

  const fallbackVisibility = ownerRender({
    authoring: { access: {}, course: { visibility: "public" } }
  });
  assert.match(buttonMarkup(fallbackVisibility, "share-course"), /data-authoring-icon="globe"/u);
});

test("rascunho recebe só conversa, vistas e chat; plano mostra métricas com travessão, resumo e estrutura escapados", () => {
  const html = ownerRender({
    authoring: {
      courses: [{ id: "draft-only", title: "Novo curso…", objective: "Aprender X", draft: true, visibility: "private" }],
      selectedId: "draft-only",
      open: true,
      view: "plan",
      collapsed: false,
      hasHistory: true,
      facts: {
        modules: 2,
        lessons: 5,
        microsequences: null,
        materialized: 0,
        units: 7,
        explanations: "3",
        inspected: 3,
        summary: "Resumo <forte> & objetivo",
        outline: [{ title: "Módulo <script>", state: "rascunho <teste>" }]
      },
      chatHtml: '<div data-chat-trusted="1"><em>ok</em></div>'
    }
  });
  const menu = menuMarkup(html);
  const chat = buttonMarkup(html, "author-chat");
  const views = buttonsFor(html, "author-view");

  assert.equal((html.match(/data-action="share-course"/gu) || []).length, 0);
  assert.equal((html.match(/data-action="open-course"/gu) || []).length, 0);
  assert.equal(views.length, 3);
  assert.ok(chat.length > 0);
  assert.match(chat, /aria-expanded="true"/u);
  assert.match(html, /<div class="course-authoring-chat course-authoring-card-chat-panel" id="course-authoring-chat" role="region" aria-label="Conversa do curso"><div data-chat-trusted="1"><em>ok<\/em><\/div><\/div>/u);
  assert.match(menu, /data-action="author-clear"[\s\S]*?>Limpar conversa<\/span>/u);
  assert.match(menu, /data-action="author-discard"[\s\S]*?>Descartar rascunho<\/span>/u);
  assert.deepEqual(
    [...menu.matchAll(/data-(?:action|course-files)="([^"]+)"/gu)].map((match) => match[1]),
    ["author-clear", "author-discard"]
  );
  assert.doesNotMatch(html, /role="progressbar"/u);

  assert.equal(factValue(html, "modules"), "2");
  assert.equal(factValue(html, "lessons"), "5");
  assert.equal(factValue(html, "microsequences"), "—");
  assert.equal(factValue(html, "materialized"), "0");
  assert.equal(factValue(html, "units"), "7");
  assert.equal(factValue(html, "explanations"), "—");
  assert.equal(factValue(html, "inspected"), "3");
  assert.equal(factValue(html, "expected"), "—");
  for (const key of ["modules", "lessons", "microsequences", "materialized", "units", "explanations", "inspected", "expected"]) {
    const markup = html.match(new RegExp('data-course-fact="' + key + '"[\\s\\S]*?<\\/span><\\/span>', "u"))?.[0] || "";
    assert.match(markup, /<svg class="progress-meta-item-icon"/u, key);
  }
  assert.match(html, /aria-label="Unidades distintas"/u);
  assert.match(html, /aria-label="Alvos de inspeção satisfeitos"/u);
  assert.match(html, /aria-label="Alvos de inspeção esperados"/u);
  assert.doesNotMatch(html, /%|proporção|porcentagem/iu);

  assert.match(html, /<div class="course-authoring-view course-authoring-card-view course-authoring-view-plan"[^>]*data-view="plan">/u);
  assert.match(html, /<p class="course-authoring-card-plan-summary">Resumo &lt;forte&gt; &amp; objetivo<\/p>/u);
  assert.doesNotMatch(html, /Resumo <forte>/u);
  assert.match(html, /<li class="course-authoring-card-outline-item" data-state="rascunho &lt;teste&gt;"><span class="course-authoring-card-outline-title">Módulo &lt;script&gt;<\/span><span class="course-authoring-card-outline-state">rascunho &lt;teste&gt;<\/span><\/li>/u);
  assert.doesNotMatch(html, /<script>/u);
});

test("vista ativa só recolhe com a conversa aberta e o uso permanece escapado", () => {
  const collapsedOpen = ownerRender({
    authoring: {
      open: true,
      collapsed: true,
      view: "usage",
      usageText: "<b>2 h</b> & uso",
      chatHtml: "<span data-chat-usage>conversa</span>"
    }
  });
  assert.match(collapsedOpen, /class="course-authoring-card-layout is-view-collapsed"/u);
  assert.match(collapsedOpen, /id="course-authoring-view"[^>]*hidden/u);
  assert.match(collapsedOpen, /data-view="usage"/u);
  assert.match(collapsedOpen, /<p class="course-authoring-card-usage-text">&lt;b&gt;2 h&lt;\/b&gt; &amp; uso<\/p>/u);
  assert.doesNotMatch(collapsedOpen, /<b>2 h<\/b>/u);
  assert.match(collapsedOpen, /<span data-chat-usage>conversa<\/span>/u);
  assert.match(buttonMarkup(collapsedOpen, "author-chat"), /aria-expanded="true"/u);

  const collapsedClosed = ownerRender({
    authoring: {
      open: false,
      collapsed: true,
      view: "usage",
      usageText: "<i>1 h</i>",
      chatHtml: "<span data-chat-hidden>sigiloso</span>"
    }
  });
  assert.doesNotMatch(collapsedClosed, /is-view-collapsed/u);
  assert.doesNotMatch(collapsedClosed, /id="course-authoring-view"[^>]*hidden/u);
  assert.match(collapsedClosed, /<p class="course-authoring-card-usage-text">&lt;i&gt;1 h&lt;\/i&gt;<\/p>/u);
  assert.doesNotMatch(collapsedClosed, /data-chat-hidden/u);
  assert.match(buttonMarkup(collapsedClosed, "author-chat"), /aria-expanded="false"/u);
});

test("curso recebido e visitante ficam sem autoria ou controle de acesso", () => {
  const shared = fixtureCourse("shared-1", "Curso recebido");
  const pub = fixtureCourse("pub-1", "Curso público");
  const project = { ...clone(fixture), courses: [shared, pub] };
  const authoring = {
    courses: [
      { id: "draft-extra", title: "Rascunho extra", objective: "Não aparece", draft: true, visibility: "private" }
    ],
    selectedId: "shared-1",
    open: true,
    view: "plan",
    collapsed: false,
    access: { count: 4, visibility: "private" },
    facts: { modules: 9 },
    usageText: "uso",
    chatHtml: "<p data-received-chat>não pode</p>",
    hasHistory: true,
    busy: false
  };
  const permissions = {
    "shared-1": { ownership: "shared", canCopy: true, availableOffline: true },
    "pub-1": { ownership: "public", canCopy: false, availableOffline: true }
  };
  const received = renderHomeScreen({
    project,
    progress: { version: 1, lessons: {} },
    editorSupport: { coursePermissionsById: permissions },
    authoring
  });
  const receivedMenu = menuMarkup(received);
  assert.equal((received.match(/<select\b/gu) || []).length, 1);
  assert.match(selectMarkup(received), /option value=":new"/u);
  assert.equal((received.match(/data-action="course-lifecycle-menu"/gu) || []).length, 1);
  assert.ok(received.indexOf("</select>") < received.indexOf('data-action="course-lifecycle-menu"'));
  assert.doesNotMatch(received, /data-action="share-course"/u);
  assert.doesNotMatch(received, /data-action="author-view"/u);
  assert.doesNotMatch(received, /data-action="author-chat"/u);
  assert.doesNotMatch(received, /data-action="author-clear"/u);
  assert.doesNotMatch(received, /data-action="author-discard"/u);
  assert.doesNotMatch(received, /data-received-chat/u);
  assert.doesNotMatch(received, /course-authoring-view/u);
  assert.match(receivedMenu, /data-action="copy-course"/u);
  assert.match(receivedMenu, /data-action="leave-shared-course"[\s\S]*?>Sair do curso<\/span>/u);
  assert.match(received, /class="progress-card home-course-selector-preview"/u);
  assert.match(received, /aria-label="Curso compartilhado"/u);
  assert.equal((received.match(/data-action="open-course"/gu) || []).length, 1);
  assert.match(buttonMarkup(received, "open-course"), /^<button[^>]*data-action="open-course"/u);

  const visitor = renderHomeScreen({
    project,
    progress: { version: 1, lessons: {} },
    editorSupport: {
      coursePermissionsById: {
        ...permissions,
        "shared-1": { ownership: "owned", canCopy: true, availableOffline: true }
      }
    },
    selectedCourseId: "shared-1",
    authoring,
    visitor: true
  });
  const visitorOptions = options(selectMarkup(visitor));
  assert.deepEqual(
    visitorOptions.map((option) => option.attributes.match(/value="([^"]*)"/u)?.[1]),
    ["shared-1", "pub-1"]
  );
  assert.doesNotMatch(selectMarkup(visitor), /:new|Novo curso…/u);
  assert.doesNotMatch(visitor, /data-action="create-private-course"/u);
  assert.doesNotMatch(visitor, /data-action="share-course"/u);
  assert.doesNotMatch(visitor, /author-view|author-chat|author-clear|author-discard/u);
  assert.doesNotMatch(visitor, /data-received-chat|Rascunho extra/u);
  assert.doesNotMatch(visitor, /course-authoring-card/u);
});

test("ausência de acervo ainda oferece a opção de novo curso sem botão de adição", () => {
  const html = renderHomeScreen({
    project: { contract: "aralearn.course.v1", scope: "course", courses: [] },
    progress: { version: 1, lessons: {} },
    authoring: {
      courses: [],
      selectedId: null,
      open: false,
      view: "course",
      collapsed: false,
      access: { count: null, visibility: "private" },
      facts: {},
      usageText: "",
      chatHtml: "",
      hasHistory: false,
      busy: false
    }
  });
  const select = selectMarkup(html);
  const optionList = options(select);
  assert.equal(optionList.length, 2);
  assert.match(optionList[0].attributes, /value=""/u);
  assert.match(optionList[0].attributes, /selected/u);
  assert.match(optionList[0].attributes, /disabled/u);
  assert.equal(optionList[0].text, "Nenhum curso ainda");
  assert.match(optionList[1].attributes, /value=":new"/u);
  assert.equal(optionList[1].text, "Novo curso…");
  assert.match(select, /<optgroup label="Criar curso">/u);
  assert.equal((html.match(/data-action="create-private-course"/gu) || []).length, 0);
  assert.equal((html.match(/data-action="course-lifecycle-menu"/gu) || []).length, 0);
  assert.doesNotMatch(html, /data-action="share-course"/u);
  assert.match(html, /class="course-authoring-card-empty"/u);
  assert.match(html, /Escolha “Novo curso…” no seletor para criar seu primeiro curso\./u);
});

test("ocupado preserva a estrutura, marca aria-busy e bloqueia ações mutáveis sem travar vistas ou conversa", () => {
  const html = ownerRender({
    authoring: { busy: true, hasHistory: true, access: { count: 2, visibility: "private" } }
  });
  assert.match(html, /<article class="[^"]*course-authoring-card-body"[^>]*aria-busy="true"/u);
  assert.match(buttonMarkup(html, "share-course"), /\bdisabled\b/u);
  for (const action of ["reset-course-progress", "author-clear", "delete-owned-course"]) {
    const markup = buttonMarkup(html, action);
    if (markup) assert.match(markup, /\bdisabled\b/u);
  }
  const menu = menuMarkup(html);
  for (const markup of [...menu.matchAll(/<button\b[\s\S]*?<\/button>/gu)].map((match) => match[0])) {
    assert.match(markup, /\bdisabled\b/u);
  }
  assert.doesNotMatch(buttonMarkup(html, "author-chat"), /\bdisabled\b/u);
  for (const markup of buttonsFor(html, "author-view")) {
    assert.doesNotMatch(markup, /\bdisabled\b/u);
  }
});
