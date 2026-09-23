import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';

const source = page => page.evaluate(() => window.__fixture.snapshot().document.expressionSource);
const field = page => page.locator('math-field');
async function paste(page, value) {
  await page.evaluate(value => navigator.clipboard.writeText(value), value);
  await field(page).focus();
  await page.keyboard.press('Control+V');
}
async function screenshot(page, name) {
  if (!process.env.NNLAB_ARTIFACTS) return;
  await mkdir(process.env.NNLAB_ARTIFACTS, { recursive: true });
  await page.screenshot({ path: resolve(process.env.NNLAB_ARTIFACTS, name), fullPage: true });
}

test('E2.2: продуктовий MathLive-редактор одного виразу', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-editor-'));
  const servers = [];
  let browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      for (const server of servers) {
        server.closeAllConnections();
        if (server.listening) await new Promise(resolve => server.close(resolve));
      }
      await rm(temporary, { recursive: true, force: true });
    }
  });
  await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  async function serve(options) {
    const server = await createToolServer(options);
    servers.push(server); server.listen(0, '127.0.0.1'); await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  }
  const production = await serve({ tool: 'neural-network-lab' });
  const fixture = await serve({ tool: 'fixture', toolsDirectory: temporary });
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true });
  async function open(t, url = fixture, viewport = { width: 1366, height: 768 }) {
    const page = await browser.newPage({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
    page.setDefaultTimeout(5000); t.after(() => page.close());
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(url); await field(page).waitFor(); return page;
  }

  await t.test('production: клавіатура, keypad, локальні шрифти, теми й вузький екран', async t => {
    const page = await open(t, production);
    await field(page).focus(); await page.keyboard.type('1/2');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('+x^2');
    await page.keyboard.press('ArrowRight');
    assert.match(await field(page).evaluate(element => element.value), /\\frac(?:\{1\}\{2\}|12)\+x\^/);
    await page.getByRole('button', { name: 'Математична клавіатура' }).click();
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), true);
    const beforeKey = await field(page).evaluate(element => element.value);
    await page.locator('.ML__keyboard .MLK__keycap[aria-label="7"]').first().click();
    assert.notEqual(await field(page).evaluate(element => element.value), beforeKey);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
    for (const theme of ['light', 'dark']) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      await screenshot(page, `editor-${theme}-desktop.png`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await screenshot(page, 'editor-dark-narrow.png');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const fonts = await page.evaluate(() => performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname.startsWith('/fonts/')).map(entry => entry.name));
    assert.ok(fonts.length > 0);
    for (const url of fonts) { assert.equal(new URL(url).origin, production); assert.equal((await page.request.get(url)).status(), 200); }
  });

  await t.test('fixture: source, paste gate, undo/redo, фокус, resize/theme та remount', async t => {
    const page = await open(t);
    await field(page).focus(); await page.keyboard.type('f(');
    await page.waitForFunction(() => window.__fixture.snapshot().document.expressionSource.length > 0);
    assert.ok((await source(page)).length > 0, JSON.stringify(await page.evaluate(() => ({ field: document.querySelector('math-field').value, source: window.__fixture.snapshot().document.expressionSource, active: document.activeElement?.tagName }))));
    const draft = await source(page);
    const selection = await field(page).evaluate(element => element.selection);
    await page.getByRole('separator', { name: 'Функції', exact: true }).press('ArrowRight');
    await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption('dark');
    assert.equal(await source(page), draft);
    assert.deepEqual(await field(page).evaluate(element => element.selection), selection);
    await field(page).focus(); await page.keyboard.press('Control+A');
    await paste(page, '1/2');
    assert.match(await source(page), /frac/);
    const prior = await source(page);
    const beforeRejected = await field(page).evaluate(element => ({ selection: element.selection, undo: element.canUndo(), redo: element.canRedo() }));
    await paste(page, 'x+1\ny-1');
    assert.equal(await source(page), prior);
    assert.deepEqual(await field(page).evaluate(element => ({ selection: element.selection, undo: element.canUndo(), redo: element.canRedo() })), beforeRejected);
    await page.getByRole('alert').filter({ hasText: 'кілька виразів' }).waitFor();
    for (const invalid of ['\\frac{1}{}', '$x+1']) {
      await paste(page, invalid);
      assert.equal(await source(page), prior);
      assert.deepEqual(await field(page).evaluate(element => ({ selection: element.selection, undo: element.canUndo(), redo: element.canRedo() })), beforeRejected);
    }
    await paste(page, '\\frac{\n1\n}{\n2\n}');
    assert.match(await source(page), /frac/);
    const afterPaste = await source(page);
    await field(page).focus(); await page.keyboard.press('Control+Z');
    assert.equal(await source(page), draft);
    await page.keyboard.press('Control+Y');
    assert.equal(await source(page), afterPaste);
    await field(page).focus(); await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement?.tagName !== 'MATH-FIELD');
    assert.equal(await page.getByRole('button', { name: 'Математична клавіатура' }).evaluate(element => element === document.activeElement), true);
    await field(page).focus(); await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.tagName !== 'MATH-FIELD');
    assert.equal(await field(page).evaluate(element => element === document.activeElement), false);
    await field(page).focus(); await page.keyboard.press('Enter');
    assert.equal(await field(page).evaluate(element => element === document.activeElement), true);
    await page.getByRole('link', { name: 'Нейромережа', exact: true }).press('Enter');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Відкрити інспектор' }).click();
    await page.keyboard.press('Escape');
    const saved = await source(page);
    await page.evaluate(() => window.__fixture.unmount());
    await page.evaluate(() => window.__fixture.mount());
    await field(page).waitFor();
    assert.equal(await source(page), saved);
    assert.equal(await field(page).evaluate(element => element.value), saved);
    await page.evaluate(() => window.__fixture.store.replaceDocument({ ...window.__fixture.snapshot().document, expressionSource: 'x^2' }));
    assert.equal(await field(page).evaluate(element => element.value), 'x^2');
    await field(page).focus(); await page.keyboard.press('Control+A');
    await paste(page, '$\\frac{1}{2}$');
    const normalized = await source(page);
    const semantic = await field(page).evaluate(element => element.getValue('ascii-math'));
    await page.evaluate(value => window.__fixture.store.replaceDocument({ ...window.__fixture.snapshot().document, expressionSource: value }), normalized);
    assert.equal(await field(page).evaluate(element => element.getValue('ascii-math')), semantic);
    await field(page).focus(); await page.keyboard.press('Control+A');
    await paste(page, '\\(\\frac{1}{2}\\)');
    assert.match(await source(page), /frac/);
    for (const name of ['sigmoid', 'relu', 'identity']) {
      await field(page).focus(); await page.keyboard.press('Control+A');
      await paste(page, `${name}(x)`);
      assert.match(await source(page), new RegExp(`\\\\(?:operatorname|mathrm)\\{${name}\\}`));
    }
    await page.getByRole('button', { name: 'Математична клавіатура' }).click();
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), true);
    await page.evaluate(() => window.__fixture.unmount());
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
  });
});
