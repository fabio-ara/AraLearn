import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const COURSE_ID = "10000000-0000-4000-8000-000000000001";
const SMALL_HASH = "a".repeat(64);

async function prepare(page) {
  const root = process.cwd();
  for (const file of ["styles.css", "study-dialogs.css"]) {
    await page.route(`**/${file}`, route => route.fulfill({
      contentType: "text/css", path: path.join(root, "public", file)
    }));
  }
  await page.route("**/src/**", async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname).slice(1);
    const target = path.resolve(root, relative);
    if (!target.startsWith(path.resolve(root, "src") + path.sep)) return route.abort();
    await route.fulfill({
      contentType: "application/javascript",
      body: await fs.readFile(target, "utf8")
    });
  });
  await page.route("**/tests/helpers/courseAuthoringAnalyticsFixture.js", route =>
    route.fulfill({
      contentType: "application/javascript",
      path: path.join(root, "tests/helpers/courseAuthoringAnalyticsFixture.js")
    }));
  await page.route("**/main.js", route => route.fulfill({
    contentType: "application/javascript", body: ""
  }));
  await page.goto("/");
  await page.setViewportSize({ width: 390, height: 844 });
}

async function createPanelShell(page, id) {
  await page.evaluate(panelId => {
    document.documentElement.dataset.colorMode = "light";
    document.body.innerHTML = `<div class="app-shell"><main class="study-course-files"><div id="${panelId}"></div></main></div>`;
  }, id);
}

test("Áudio: tamanho, cancelamento explícito, feedback e foco permanecem legíveis", async ({ page }, info) => {
  await prepare(page);
  await createPanelShell(page, "audio-probe");
  await page.evaluate(async ({ courseId, smallHash }) => {
    const { createCourseAudioPanel } = await import("/src/ui/CourseAudioPanel.js");
    const { createDefaultCourseAudioConfig } = await import("/src/domain/courseMedia.js");
    let revision = 1;
    const controller = {
      async loadCourseMedia() {
        return { contract: "aralearn.course-media.v1", courseId, courseRevision: revision,
          mode: "catalog", audioConfig: createDefaultCourseAudioConfig(),
          storage: { uniqueBytes: 512, maxUniqueBytes: 64 * 1024 * 1024 },
          items: [{ contentHash: smallHash, byteSize: 48 * 1024, mediaType: "audio/wav", fileName: "Saída curta.wav" }], nextCursor: null };
      },
      async mutateCourseMedia(request) {
        revision += 1;
        return { contract: "aralearn.course-media-change.v1", courseId, courseRevision: revision,
          requestId: request.requestId, idempotent: false, changed: true, operation: "remove_media",
          media: { contentHash: smallHash, byteSize: 48 * 1024, mediaType: "audio/wav" }, fileName: "Saída curta.wav" };
      }
    };
    window.revisionPanels = { panel: createCourseAudioPanel({
      root: document.querySelector("#audio-probe"), controller, courseId, courseRevision: 1,
      loadSpeechProvider: async () => ({ GEMINI_SPEECH_VOICES: ["Kore"] })
    }) };
    await window.revisionPanels.panel.open();
  }, { courseId: COURSE_ID, smallHash: SMALL_HASH });

  const panel = page.getByRole("region", { name: "Áudio", exact: true });
  await expect(panel).toContainText("48 KiB");
  await expect(panel).not.toContainText("0.0 MiB");
  await page.screenshot({ path: info.outputPath("audio-library.png"), fullPage: true });

  await panel.getByRole("button", { name: "Remover Saída curta.wav" }).click();
  const cancel = panel.getByRole("button", { name: "Cancelar remoção do áudio" });
  const confirm = panel.getByRole("button", { name: "Remover arquivo" });
  await expect(cancel).toBeVisible();
  await expect(cancel).toHaveText("");
  await expect(confirm).toHaveClass(/is-danger/u);
  await cancel.focus();
  await expect(cancel).toBeFocused();
  await expect(cancel.evaluate(node => getComputedStyle(node).outlineWidth)).resolves.toBe("3px");
  await cancel.click();
  await expect(confirm).toBeHidden();
  await panel.getByRole("button", { name: "Remover Saída curta.wav" }).click();
  await panel.getByRole("button", { name: "Remover arquivo" }).click();
  await expect(panel).toContainText("Arquivo de áudio removido.");
  await page.evaluate(() => window.revisionPanels.panel.destroy());
});
