import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

for (const kind of ['memory_layout', 'truth_table']) test(`${kind}: forma canônica e digitação equivalente na prática do Estudo`, async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/main.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  for (const file of ['support/studyExplanationFixture.js', 'fixtures/package/project-minimal.json']) {
    await page.route(`**/tests/${file}`, route => route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : 'application/json',
      body: readFileSync(new URL(`../${file}`, import.meta.url), 'utf8') }));
  }
  const values = kind === 'memory_layout' ? ['0x100f', '0X00100F'] : ['false', 'F'];
  for (const [variant, answer] of values.entries()) {
    await page.goto('/');
    await page.evaluate(async kind => {
      const { mountStudyExplanationFixture } = await import('/tests/support/studyExplanationFixture.js');
      const memory = kind === 'memory_layout';
      const representation = { id: 'representation', package: `aralearn.resource.${kind}`, version: '1.0.0', data: memory
        ? { prompt: 'O bloco ocupa 16 bytes, com extremos inclusivos. Complete seu último endereço.', addressBase: 'hexadecimal', addressOrder: 'ascending',
          segments: [{ id: 'block', start: '0x1000', end: '0x100f', label: 'Bloco de 16 bytes', kind: 'custom', description: 'Memória endereçada a bytes' }] }
        : { prompt: 'Complete a negação de P.', variables: ['P'], derivedColumns: ['¬P'], rows: [{ values: ['true'], results: ['false'] }] } };
      const response = { id: 'response', package: 'aralearn.response.gap', version: '1.0.0', data: { blanks: [{ id: 'value', targetInstanceId: 'representation',
        targetPath: memory ? 'segments[0].end' : 'rows[0].results[0]', responseMode: 'text', answer: memory ? '0x100f' : 'false' }] } };
      document.body.innerHTML = '<div id="app-root"><div id="aralearn-editor-root"></div></div>';
      await mountStudyExplanationFixture(document.querySelector('#aralearn-editor-root'), { unit: 'practice', resourceContent: [representation], practiceResponse: response });
    }, kind);
    await page.locator('[data-action="complete-input"]').fill(answer);
    // O comentário só aparece depois de conferir a resposta.
    await page.getByRole('button', { name: 'Conferir resposta', exact: true }).click();
    await expect(page.locator('.study-continue-popup')).toBeVisible();
    await expect(page.locator('.inline-feedback.err')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`${kind}-${variant}.png`) });
  }
});
