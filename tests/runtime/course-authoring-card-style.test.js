import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { auditStyleText } from "../../scripts/auditFrontendStyles.mjs";

const css = fs.readFileSync(
  new URL("../../public/course-authoring.css", import.meta.url),
  "utf8"
);

function rulesWithoutComments() {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//gu, "");
  return [...stripped.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map((match) => ({
    selector: match[1].trim(),
    body: match[2]
  }));
}

function ruleBody(selector) {
  return rulesWithoutComments()
    .filter((rule) => rule.selector.split(",").some((part) => part.trim() === selector))
    .map((rule) => rule.body)
    .join(" ");
}

test("CSS de autoria usa tokens, não usa !important e fica confinado ao cartão da Home", () => {
  const audit = auditStyleText(css);
  assert.equal(audit.literalColors.hex, 0);
  assert.equal(audit.literalColors.rgb, 0);
  assert.equal(audit.literalColors.hsl, 0);
  assert.equal(audit.importantDeclarations, 0);
  assert.ok(audit.customPropertyUses > 20);

  const rules = rulesWithoutComments();
  assert.ok(rules.length > 20);
  for (const rule of rules) {
    assert.doesNotMatch(rule.selector, /^\s*@/u);
    for (const selector of rule.selector.split(",").map((part) => part.trim())) {
      assert.match(selector, /\.course-authoring-card\b/u, selector);
    }
  }
  assert.doesNotMatch(css, /\.study-|\.runtime-|\.package-|\.editor-|\.account-/u);
});

test("CSS mantém quadro estável, rolagem isolada das vistas e alvos de toque de 44px", () => {
  const card = ruleBody(".home-course-selector-card.course-authoring-card");
  assert.match(card, /display:\s*flex/u);
  assert.match(card, /flex-direction:\s*column/u);
  assert.match(card, /min-height:\s*0/u);
  assert.match(card, /overflow:\s*hidden/u);

  const body = ruleBody(".course-authoring-card .course-authoring-card-body");
  assert.match(body, /flex:\s*1 1 auto/u);
  assert.match(body, /display:\s*flex/u);
  assert.match(body, /flex-direction:\s*column/u);
  assert.match(body, /min-height:\s*0/u);

  const layout = ruleBody(".course-authoring-card .course-authoring-card-layout");
  assert.match(layout, /flex:\s*1 1 auto/u);
  assert.match(layout, /flex-direction:\s*column/u);
  assert.match(layout, /min-height:\s*0/u);

  const view = ruleBody(".course-authoring-card .course-authoring-view");
  assert.match(view, /flex:\s*1 1 0/u);
  assert.match(view, /min-height:\s*0/u);
  assert.match(view, /overflow-y:\s*auto/u);
  assert.match(view, /overscroll-behavior:\s*contain/u);

  const chat = ruleBody(".course-authoring-card .course-authoring-chat");
  assert.match(chat, /flex:\s*1 1 0/u);
  assert.match(chat, /min-height:\s*0/u);
  assert.match(chat, /overflow-y:\s*auto/u);

  const collapsed = ruleBody(
    ".course-authoring-card .course-authoring-card-layout.is-view-collapsed .course-authoring-view"
  );
  assert.match(collapsed, /display:\s*none/u);

  for (const selector of [
    ".course-authoring-card .course-authoring-card-select-row > select",
    ".course-authoring-card .course-authoring-card-select-row > .course-authoring-card-menu-trigger",
    ".course-authoring-card .course-authoring-card-icon",
    ".course-authoring-card .course-authoring-card-view-button",
    ".course-authoring-card .course-authoring-card-menu > button",
    ".course-authoring-card .course-authoring-card-play"
  ]) {
    assert.match(ruleBody(selector), /min-height:\s*var\(--tap\)/u, selector);
  }
});
