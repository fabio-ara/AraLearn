import assert from "node:assert/strict";
import test from "node:test";
import { renderConversationText } from "../../src/ui/conversationText.js";

test("a conversa preserva indentação, linhas vazias, linguagem e texto depois de cada bloco", () => {
  const html = renderConversationText([
    "Início", "```yaml", "turma:", "  alunos: 2", "", "  mesas: 1", "```",
    "Em outra linguagem", "```", "  x < y && y > z", "```", "Fim"
  ].join("\r\n"));
  assert.equal(html.match(/<pre>/gu).length, 2);
  assert.ok(html.includes("<span>yaml</span><pre><code>turma:\n  alunos: 2\n\n  mesas: 1</code></pre>"));
  assert.ok(html.includes("<code>  x &lt; y &amp;&amp; y &gt; z</code>"));
  assert.ok(html.includes("Em outra linguagem"));
  assert.ok(html.includes("Fim"));
  assert.doesNotMatch(html, /```/u);
});

test("delimitadores literais internos e cercas incompletas não apagam o resto da mensagem", () => {
  const html = renderConversationText("Use ``` no início.\n````txt\n```\n````\n```sql\nSELECT 1");
  assert.ok(html.includes("Use ``` no início."));
  assert.ok(html.includes("<code>```</code>"));
  assert.ok(html.includes("```sql\nSELECT 1"));
});

test("nem prosa, nem linguagem, nem código injetam marcação ou instruções interativas", () => {
  const html = renderConversationText("<button>\n```<svg>\n</code><a href='x'>link</a>\n```");
  assert.doesNotMatch(html, /<(button|svg|a\s)/u);
  assert.ok(html.includes("&lt;svg&gt;"));
  assert.ok(html.includes("&lt;/code&gt;&lt;a href=&#39;x&#39;&gt;"));
});
