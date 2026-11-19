import { chooseTheme, tabToControl } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';

test('E2.6: штатна довідка, MathLive source та справжній compute Worker', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-activations-'));
  const servers = [];
  let browser;
  const evidence = { node: process.version, chrome: '', calculations: [] };
  t.after(async () => {
    try {
      await browser?.close();
      if (process.env.NNLAB_ARTIFACTS) {
        await mkdir(process.env.NNLAB_ARTIFACTS, { recursive: true });
        await writeFile(resolve(process.env.NNLAB_ARTIFACTS, 'activations-browser.json'), JSON.stringify(evidence, null, 2));
      }
    } finally {
      for (const server of servers) {
        server.closeAllConnections();
        if (server.listening) await new Promise(resolve => server.close(resolve));
      }
      await rm(temporary, { recursive: true, force: true });
    }
  });
  for (const [directory, tool] of [['fixture', 'editor'], ['scheduler-fixture', 'compute']]) {
    await build({ ...config, configFile: false, root: resolve(import.meta.dirname, directory), logLevel: 'warn',
      build: { ...config.build, outDir: join(temporary, tool, 'dist'), emptyOutDir: true } });
  }
  async function serve(options) {
    const server = await createToolServer(options);
    servers.push(server); server.listen(0, '127.0.0.1'); await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  }
  const production = await serve({ tool: 'neural-network-lab' });
  const editor = await serve({ tool: 'editor', toolsDirectory: temporary });
  const compute = await serve({ tool: 'compute', toolsDirectory: temporary });
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true });
  evidence.chrome = browser.version();
  async function open(t, url, beforeClose = async () => {}) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => {
      try { await beforeClose(page); }
      finally { await page.close(); }
      assert.deepEqual(errors, []);
    });
    await page.goto(url); return page;
  }
  async function screenshot(page, name) {
    if (!process.env.NNLAB_ARTIFACTS) return;
    await mkdir(process.env.NNLAB_ARTIFACTS, { recursive: true });
    await page.screenshot({ path: resolve(process.env.NNLAB_ARTIFACTS, name), fullPage: true });
  }
  async function worker(t) {
    const page = await open(t, compute, async page => {
      await page.evaluate(() => window.__compute.dispose());
      await page.waitForFunction(() => window.__compute.state().phase === 'disposed');
    });
    await page.evaluate(() => window.__compute.create('default'));
    let revision = 0;
    return { page, evaluate: async rows => {
      const id = await page.evaluate(({ rows, mathRevision }) => window.__compute.submit({ rows }, {
        documentEpoch: 1, mathRevision, inputRevision: 0, viewportRevision: 0,
      }), { rows, mathRevision: revision++ });
      const done = await page.evaluate(id => window.__compute.completions[id], id);
      assert.equal(done.status, 'current', JSON.stringify(done));
      assert.equal(done.publication.result.ok, true);
      evidence.calculations.push({ rows, result: done.publication.result.value });
      return done.publication.result.value.rows;
    } };
  }
  function scalar(row, expected) {
    assert.ok(row.result.ok && row.result.value.kind === 'scalar', JSON.stringify(row));
    assert.ok(Math.abs(row.result.value.value - expected) <= 1e-14 * Math.max(1, Math.abs(expected)), JSON.stringify(row));
  }

  await t.test('довідка у production: Tab/Shift+Tab, Enter/Space, дві теми та вузький екран', async t => {
    const page = await open(t, production);
    const summary = page.locator('.activation-help summary');
    const help = page.locator('.activation-help');
    const field = page.locator('math-field');
    await field.focus(); await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement?.classList.contains('keypad-toggle'));
    await page.keyboard.press('Tab');
    await tabToControl(page,page.getByRole('checkbox',{name:'Показувати графік',exact:true}));
    assert.equal(await page.getByRole('checkbox', { name: 'Показувати графік', exact: true }).evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.curve-style-controls summary').evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.point-style-controls summary').evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
    await page.keyboard.press('Tab'); assert.equal(await summary.evaluate(el => el === document.activeElement), true);
    assert.equal(await help.evaluate(el => el.open), false);
    await page.keyboard.press('Enter'); assert.equal(await help.evaluate(el => el.open), true);
    assert.equal(await page.locator('.activation-help dt').count(), 3);
    assert.match(await help.innerText(), /зважена сума входів плюс bias/);
    assert.match(await help.innerText(), /Нелінійно/);
    assert.match(await help.innerText(), /identity\(x\) = x/);
    assert.match(await help.innerText(), /relu\(x\) = max\(0, x\)/);
    const cdp = await page.context().newCDPSession(page);
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const disclosure = nodes.find(node => node.role?.value === 'DisclosureTriangle' && node.name?.value === 'Функції активації: довідка');
    assert.ok(disclosure, 'Native summary has an accessible disclosure role/name');
    assert.equal(disclosure.properties.find(property => property.name === 'expanded')?.value.value, true);
    await cdp.detach();
    for (const width of [1366, 390, 320]) for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width, height: 900 });
      await chooseTheme(page,theme);
      await summary.focus(); await page.keyboard.press('Space'); await page.keyboard.press('Space');
      assert.equal(await help.evaluate(el => el.open), true);
      const focus = await summary.evaluate(el => ({ visible: el.matches(':focus-visible'), outline: getComputedStyle(el).outlineWidth }));
      assert.equal(focus.visible, true); assert.equal(focus.outline, '3px');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.equal(await help.evaluate(el => el.scrollWidth > el.clientWidth), false);
      await screenshot(page, `activations-${theme}-${width}.png`);
      // The last entry remains reachable, including in the desktop scroll pane.
      await page.locator('.activation-help dt').last().scrollIntoViewIfNeeded();
      assert.equal(await page.locator('.activation-help dt').last().isVisible(), true);
    }
    await summary.focus(); await page.keyboard.press('Space');
    assert.equal(await help.evaluate(el => el.open), false);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.locator('.point-style-controls summary').evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.locator('.curve-style-controls summary').evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Shift+Tab');
    await tabToControl(page,page.getByRole('checkbox',{name:'Показувати графік',exact:true}));
    assert.equal(await page.getByRole('checkbox', { name: 'Показувати графік', exact: true }).evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
    await page.keyboard.press('Shift+Tab');
    await tabToControl(page,page.getByRole('button',{name:'Математична клавіатура',exact:true}),32,'Shift+Tab');
    assert.equal(await page.getByRole('button', { name: 'Математична клавіатура' }).evaluate(el => el === document.activeElement), true);
  });

  await t.test('keyboard shortcuts, paste, copy/paste, remount: фактичний source обчислює module Worker', async t => {
    const page = await open(t, editor);
    const compute = await worker(t);
    const field = page.locator('math-field');
    const source = () => page.evaluate(() => window.__fixture.snapshot().document.items.find(i => i.kind === 'math').source);
    async function check(expected) {
      const saved = await source();
      assert.equal(await field.evaluate(el => el.value), saved);
      scalar((await compute.evaluate([{ id: 'call', source: saved }]))[0], expected);
      return saved;
    }
    for (const [name, argument, expected] of [['identity', '-3', -3], ['relu', '3', 3], ['sigmoid', '1', 0.7310585786300049]]) {
      await field.focus(); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
      await page.keyboard.type(`${name}(${argument})`);
      await page.keyboard.press('Enter');
      const saved = await check(expected);
      assert.match(saved, /\\(?:operatorname|mathrm)/);
      await page.evaluate(() => window.__fixture.unmount()); await page.evaluate(() => window.__fixture.mount());
      await field.waitFor(); assert.equal(await source(), saved); await check(expected);
      await field.focus(); await page.keyboard.press('Control+A'); await page.keyboard.press('Control+C');
      const clipboard = await page.evaluate(() => navigator.clipboard.readText()); assert.match(clipboard, /^\$\$/);
      await page.keyboard.press('Backspace'); await page.keyboard.press('Control+V'); await check(expected);
    }
    for (const [input, expected] of [
      ['sigmoid(0)+identity(relu(-3))', 0.5],
      ['$$\\operatorname{sigmoid}(-1000)$$', 0],
      ['$$\\mathrm{sigmoid}(1000)$$', 1],
      ['$$\\operatorname{\\mathrm{relu}}(-2)$$', 0],
    ]) {
      await page.evaluate(value => navigator.clipboard.writeText(value), input);
      await field.focus(); await page.keyboard.press('Control+A'); await page.keyboard.press('Control+V');
      await check(expected);
      await page.keyboard.type('+0'); await check(expected);
    }
    assert.equal(compute.page.workers().length, 1);
    const actualWorker = compute.page.workers()[0]; assert.match(actualWorker.url(), /\/assets\/compute\.worker-.*\.js$/);
    assert.deepEqual(await actualWorker.evaluate(() => {
      let module = false; try { self.importScripts(); } catch (error) { module = error instanceof TypeError; }
      return { dedicated: self instanceof DedicatedWorkerGlobalScope, document: typeof document, module };
    }), { dedicated: true, document: 'undefined', module: true });
    await screenshot(page, 'activations-source.png');
  });

  await t.test('Worker: nested user functions, reserved names, diagnostics, переставлення та recovery', async t => {
    const compute = await worker(t);
    const input = [
      { id: 'call', source: '\\operatorname{identity}(f(2))+\\mathrm{sigmoid}(0)' },
      { id: 'a', source: 'a=3' }, { id: 'h', source: 'h(t)=\\operatorname{relu}(a+t)' }, { id: 'f', source: 'f(a)=h(a)' },
      { id: 'bad-definition', source: '\\mathrm{relu}(x)=77' },
      { id: 'bad-argument', source: '\\operatorname{relu}(1/0)' },
      { id: 'bad-arity', source: '\\operatorname{sigmoid}(1,2)' },
      { id: 'bad-name', source: '\\operatorname{softmax}(1)' },
      { id: 'bare', source: '\\operatorname{sigmoid}' },
      { id: 'exact', source: '(-8)^{\\operatorname{identity}(1/3)}' },
      { id: 'rounded', source: '(-8)^{\\operatorname{sigmoid}(1000)}' },
    ];
    const rows = await compute.evaluate(input); scalar(rows[0], 5.5); scalar(rows.find(r => r.id === 'exact'), -2);
    for (const [id, code] of [['bad-definition', 'invalid-definition'], ['bad-argument', 'domain-error'],
      ['bad-arity', 'invalid-arity'], ['bad-name', 'invalid-symbol'], ['bare', 'function-requires-call'], ['rounded', 'domain-error']]) {
      const result = rows.find(row => row.id === id).result; assert.equal(result.ok, false); assert.equal(result.diagnostic.code, code);
    }
    assert.equal(rows.find(row => row.id === 'bad-argument').result.diagnostic.reason, 'divide-by-zero');
    assert.deepEqual((await compute.evaluate([...input].reverse())).reverse(), rows);
    scalar((await compute.evaluate([{ id: 'repaired', source: '\\operatorname{relu}(3)' }]))[0], 3);
  });
});
