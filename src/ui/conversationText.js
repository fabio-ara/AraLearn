export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/gu, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Conversation text is untrusted. Recognize only complete, line-delimited
// fences. Keep the original message, including study notation, untouched.
export function renderConversationText(value) {
  const lines = String(value ?? "").split(/\r\n?|\n/u);
  const blocks = [];
  let start = 0;
  const prose = end => {
    if (start < end) blocks.push("<div>" + escapeHtml(lines.slice(start, end).join("\n")) + "</div>");
  };
  for (let i = 0; i < lines.length; i++) {
    const open = /^ {0,3}(`{3,})([^`]*)$/u.exec(lines[i]);
    if (!open) continue;
    let end = i + 1;
    while (end < lines.length) {
      const close = /^ {0,3}(`{3,})[ \t]*$/u.exec(lines[end]);
      if (close && close[1].length >= open[1].length) break;
      end++;
    }
    if (end === lines.length) break;
    prose(i);
    const language = open[2].trim().split(/\s+/u, 1)[0];
    const label = language ? "<span>" + escapeHtml(language) + "</span>" : "";
    const code = escapeHtml(lines.slice(i + 1, end).join("\n"));
    blocks.push(`<div class="conversation-code">${label}<pre><code>${code}</code></pre></div>`);
    start = end + 1;
    i = end;
  }
  prose(lines.length);
  return '<div class="conversation-text">' + blocks.join("") + "</div>";
}
