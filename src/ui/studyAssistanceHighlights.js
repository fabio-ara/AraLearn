// Mark text nodes only. Keep links, inputs, source markers and package handlers intact.
export function markStudySuggestions(reading, prepared, reveal) {
  if (!reading) return;
  for (const mark of reading.querySelectorAll("[data-study-suggestion]")) {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  }
  if (prepared?.scope !== "study_unit" && !prepared?.explanationOnly) return;
  const packages = [...reading.querySelectorAll("[data-package-instance-id]")];
  for (const { id, before, after } of prepared.rewrites || []) {
    const block = packages.find(node => node.dataset.packageInstanceId === id);
    if (!block || !before) continue;
    const doc = block.ownerDocument;
    const walker = doc.createTreeWalker(block, 4 /* SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest("button, a, label, textarea, [hidden], [contenteditable]")) continue;
      const offset = node.data.indexOf(before);
      if (offset < 0) continue;
      const part = node.splitText(offset);
      part.splitText(before.length);
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "study-suggestion";
      button.dataset.studySuggestion = "";
      button.setAttribute("aria-label", `Ver sugestão para “${before}”`);
      button.addEventListener("click", () => reveal({ before, after }));
      part.replaceWith(button);
      button.appendChild(part);
      break;
    }
  }
}
