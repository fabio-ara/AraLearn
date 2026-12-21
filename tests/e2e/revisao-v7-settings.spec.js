import { test, expect } from '@playwright/test';

const runtimeConfig = 'globalThis.__ARALEARN_ENV__ = { supabaseUrl: "https://project.supabase.test", supabasePublishableKey: "sb_publishable_test" };';
const approvedGroups = ['Conta', 'Aparência', 'Sincronização e dados deste dispositivo', 'Conectar assistente'];

async function bootstrap(page) {
  await page.route('**/runtime-config.js', route => route.fulfill({ contentType: 'application/javascript', body: runtimeConfig }));
  await page.route('**/main.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto('/');
}

async function expectIconOnly(locator, label, { icons = 1 } = {}) {
  await expect(locator).toHaveAttribute('aria-label', label);
  await expect(locator).toHaveAttribute('title', label);
  await expect(locator).toHaveText('');
  await expect(locator.locator('svg')).toHaveCount(icons);
}

async function mountVisitor(page, { clearDeviceData = true } = {}) {
  await bootstrap(page);
  await page.evaluate(async ({ clearDeviceData }) => {
    document.body.innerHTML = '<div id="app-root"><button id="settings-opener" data-action="open-settings">Abrir Configurações</button><div id="settings-root"></div></div>';
    const { renderVisitorSettings } = await import('/src/ui/VisitorSettings.js');
    window.settingsHarness = { signInCalls: 0, clearCalls: 0, confirmed: true };
    window.settings = renderVisitorSettings(document.querySelector('#settings-root'), {
      onSignIn: () => { window.settingsHarness.signInCalls += 1; },
      onClearDeviceData: clearDeviceData ? async () => { window.settingsHarness.clearCalls += 1; } : undefined,
      confirmValue: () => window.settingsHarness.confirmed
    });
    document.querySelector('#settings-opener').addEventListener('click', () => window.settings.open());
    await document.fonts.ready;
  }, { clearDeviceData });
  await page.locator('#settings-opener').click();
}

async function mountAssistant(page) {
  await bootstrap(page);
  await page.evaluate(async () => {
    document.body.innerHTML = '<div id="app-root"><section class="account-settings-overlay contextual-settings">' +
      '<div class="account-settings-sheet courses-home-screen" role="dialog" aria-modal="true" aria-labelledby="panel-title" tabindex="-1">' +
      '<header class="account-settings-header"><div class="account-settings-title-row">' +
      '<h1 class="account-settings-title" id="panel-title">Conectar assistente</h1></div></header>' +
      '<div class="account-settings-content"><div id="assistant-root"></div></div></div></section></div>';
    const { mountAssistantConnectionSettings } = await import('/src/ui/AssistantConnectionSettings.js');
    mountAssistantConnectionSettings(document.querySelector('#assistant-root'));
    await document.fonts.ready;
  });
}

test('P004/P005/O002: grupos aprovados permanecem e os dois destinos têm ícones distintos', async ({ page }, info) => {
  await mountVisitor(page);
  const rows = page.locator('[data-visitor-view="main"] button');
  await expect(rows).toHaveText(approvedGroups);
  const deviceIcon = await rows.nth(2).locator('svg').first().innerHTML();
  const assistantIcon = await rows.nth(3).locator('svg').first().innerHTML();
  expect(deviceIcon === assistantIcon).toBe(false);
  await expect(rows.nth(3).locator('svg').first()).toHaveAttribute('aria-hidden', 'true');
  await rows.nth(2).click();
  await page.keyboard.press('Escape');
  await expect(rows.nth(2)).toBeFocused();
  await page.screenshot({ path: info.outputPath('configuracoes-grupos.png'), fullPage: true });
});

test('D001/O035: Conta aciona onSignIn direto e as demais ações do visitante são icon-only, nomeadas e funcionais', async ({ page }, info) => {
  await mountVisitor(page);
  const signIn = page.getByRole('button', { name: 'Conta', exact: true });
  await expect(signIn).toHaveAttribute('data-visitor-signin', '');
  await expect(signIn).toHaveText('Conta');
  await expect(page.locator('[data-visitor-view="account"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Entrar ou criar conta', exact: true })).toHaveCount(0);
  await signIn.focus();
  await expect(signIn).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.settingsHarness.signInCalls)).toBe(1);
  await expect(page.locator('[data-visitor-settings]')).toBeVisible();
  await expect(page.locator('[data-visitor-view="main"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-visitor-settings]')).toBeHidden();
  await expect(page.locator('#settings-opener')).toBeFocused();
  await page.locator('#settings-opener').click();
  await page.getByRole('button', { name: 'Sincronização e dados deste dispositivo', exact: true }).click();
  await expectIconOnly(page.locator('[data-visitor-clear-device]'), 'Remover dados sem conta deste dispositivo');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Aparência', exact: true }).click();
  await expectIconOnly(page.locator('[data-visitor-theme="light"]'), 'Tema claro');
  await page.screenshot({ path: info.outputPath('configuracoes-visitante-acoes.png'), fullPage: true });
});

test('O036: a perda de dados sem conta sinaliza risco, confirma e mantém o retorno', async ({ page }) => {
  await mountVisitor(page);
  await page.getByRole('button', { name: 'Sincronização e dados deste dispositivo', exact: true }).click();
  const action = page.locator('[data-visitor-clear-device]');
  await expect(action).toHaveClass(/is-danger/u);
  await expect(page.locator('[data-visitor-view="device"] .account-device-data-actions button')).toHaveCount(1);
  const dangerColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--status-danger)';
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
  const painted = await action.evaluate(node => ({ color: getComputedStyle(node).color, border: getComputedStyle(node).borderTopColor }));
  expect(painted.color).toBe(dangerColor);
  expect(painted.border).toBe(dangerColor);
  await page.evaluate(() => { window.settingsHarness.confirmed = false; });
  await action.click();
  expect(await page.evaluate(() => window.settingsHarness.clearCalls)).toBe(0);
  await page.evaluate(() => { window.settingsHarness.confirmed = true; });
  await action.click();
  expect(await page.evaluate(() => window.settingsHarness.clearCalls)).toBe(1);
  await expect(page.locator('[data-visitor-status]')).toContainText('Removendo os dados sem conta deste dispositivo');
  await expect(page.locator('[data-visitor-signin].is-danger')).toHaveCount(0);
  await expect(page.locator('[data-visitor-theme].is-danger')).toHaveCount(0);
});

test('D001: o painel do assistente é icon-only e mostra somente a conexão MCP', async ({ page }, info) => {
  await mountAssistant(page);
  await expectIconOnly(page.locator('[data-assistant-copy]'), 'Copiar endereço');
  await expect(page.getByLabel('Endereço MCP', { exact: true }))
    .toHaveValue('https://project.supabase.test/functions/v1/aralearn-authoring-mcp');
  await expect(page.locator('[data-assistant-mcp]')).toContainText('Adicione este endereço nas conexões do seu assistente');
  await expect(page.getByRole('link', { name: 'Como conectar (nova aba)', exact: true }))
    .toHaveAttribute('href', 'https://github.com/fabio-ara/AraLearn/blob/main/docs/conectar-assistente.md');
  await expect(page.locator('[data-assistant-status]')).toHaveAttribute('role', 'status');
  await expect(page.locator('[data-assistant-status]')).toHaveAttribute('aria-live', 'polite');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
    value: { writeText: async value => { window.copiedAssistantAddress = value; } } }));
  await page.locator('[data-assistant-copy]').click();
  await expect(page.locator('[data-assistant-status]')).toContainText('Endereço copiado');
  expect(await page.evaluate(() => window.copiedAssistantAddress))
    .toBe('https://project.supabase.test/functions/v1/aralearn-authoring-mcp');
  await expect(page.getByText('Conexão por OpenAPI', { exact: true })).toHaveCount(0);
  await expect(page.locator('details, summary, form, [data-openapi-details], [data-openapi-field], [data-openapi-register], [data-openapi-link]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('configuracoes-assistente.png'), fullPage: true });
});

test('D001: visitante acessa o endereço MCP sem seletor legado nem sessão', async ({ page }) => {
  await mountAssistant(page);
  await expect(page.getByLabel('Endereço MCP', { exact: true }))
    .toHaveValue('https://project.supabase.test/functions/v1/aralearn-authoring-mcp');
  await expect(page.locator('[data-assistant-copy]')).toBeEnabled();
  await expect(page.getByText('Conexão por OpenAPI', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Entrar ou criar conta', exact: true })).toHaveCount(0);
});

test('D002: o painel MCP mantém foco e leitura sem campos legados', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await mountAssistant(page);
  const copy = page.locator('[data-assistant-copy]');
  const field = await page.locator('[data-assistant-address]').boundingBox();
  const icon = await copy.boundingBox();
  expect(icon.x).toBeGreaterThan(field.x + field.width);
  expect(icon.y).toBeCloseTo(field.y, 0);
  expect(icon.width).toBeGreaterThanOrEqual(44);
  await copy.focus();
  await expect(copy).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Como conectar (nova aba)', exact: true })).toBeFocused();
  await expect(page.locator('[data-openapi-field], [data-openapi-register], input[type="password"]')).toHaveCount(0);
  const insideContent = await page.evaluate(() => {
    const input = document.querySelector('[data-assistant-address]');
    const content = document.querySelector('.account-settings-content');
    const rect = input.getBoundingClientRect();
    const box = content.getBoundingClientRect();
    return rect.width > 0 && rect.top >= box.top - 0.5 && rect.bottom <= box.bottom + 0.5;
  });
  expect(insideContent).toBe(true);
});
