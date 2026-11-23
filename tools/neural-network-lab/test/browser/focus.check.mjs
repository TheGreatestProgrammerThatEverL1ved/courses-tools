import { chooseTheme } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';
import { observeWorkers, waitForPong } from './worker-observer.mjs';

const panels = [['functions', 'Функції'], ['graphs', 'Графіки'], ['network', 'Нейромережа'], ['controls', 'Пульт']];
const opener = page => page.getByRole('button', { name: 'Відкрити інспектор', exact: true });
const dialog = page => page.getByRole('dialog', { name: 'Інспектор', exact: true });
const close = page => page.getByRole('button', { name: 'Закрити', exact: true });
const nav = (page, name) => page.getByRole('navigation', { name: 'Перейти до панелі' }).getByRole('link', { name, exact: true });
const snapshot = page => page.evaluate(() => window.__fixture.snapshot());
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function focused(locator) {
  assert.equal(await locator.evaluate(element => element === document.activeElement), true,
    JSON.stringify(await locator.page().evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 180), shadow: document.activeElement?.shadowRoot?.activeElement?.outerHTML.slice(0, 180) }))));
}
async function visibleFocus(locator) {
  await focused(locator);
  assert.equal(await locator.evaluate(element => {
    const style = getComputedStyle(element);
    return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
  }), true, JSON.stringify(await locator.evaluate(element => ({ outer: element.outerHTML.slice(0, 180), style: getComputedStyle(element).outline, active: document.activeElement?.outerHTML.slice(0, 180) }))));
}
async function tabTo(page, locator) {
  const count=await page.locator('a,button,input,select,textarea,math-field,summary,[tabindex]').count();
  for (let index = 0; index < count+1; index++) {
    const fromMathLive = await page.evaluate(() => document.activeElement?.tagName === 'MATH-FIELD');
    await page.keyboard.press('Tab');
    if (fromMathLive) await page.waitForFunction(() => document.activeElement?.tagName !== 'MATH-FIELD');
    if (await locator.evaluate(element => element === document.activeElement)) return;
  }
  assert.fail('Елемент недосяжний через Tab');
}
async function artifact(page, name) {
  if (!process.env.NNLAB_ARTIFACTS) return;
  const directory = resolve(process.env.NNLAB_ARTIFACTS);
  await mkdir(directory, { recursive: true });
  // Modal і backdrop належать viewport; fullPage спотворює їх на прокрученій сторінці.
  await page.screenshot({ path: join(directory, name), fullPage: await page.locator('dialog[open]').count() === 0 });
}
async function modalContainsFocus(page) {
  assert.equal(await page.locator('dialog[open]').evaluate(element => element.matches(':modal') && element.contains(document.activeElement)), true);
}
async function closed(page, target = opener(page)) {
  await page.locator('dialog').waitFor({ state: 'detached' });
  await focused(target);
  assert.notEqual(await page.locator('html').evaluate(element => getComputedStyle(element).overflowY), 'hidden');
}

test('E1.5: modal, переходи між панелями й ізоляція стану', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-focus-'));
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
    const server = await createToolServer(options); servers.push(server);
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  }
  const production = await serve({ tool: 'neural-network-lab' });
  const fixture = await serve({ tool: 'fixture', toolsDirectory: temporary });
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  async function open(t, url = production) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, colorScheme: 'light' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    await observeWorkers(page);
    await page.goto(url); await waitForPong(page); await settle(page);
    return page;
  }

  await t.test('production: миша/Enter/Space, назва, початковий фокус, Tab, Escape, close та backdrop', async t => {
    const page = await open(t);
    assert.equal(await page.evaluate(() => typeof window.__fixture), 'undefined');
    await opener(page).click();
    await dialog(page).waitFor(); await focused(close(page));
    assert.equal(await dialog(page).getByRole('heading', { name: 'Інспектор', exact: true }).count(), 1);
    assert.match(await dialog(page).innerText(), /Поки немає об’єктів для перегляду/);
    assert.equal(await dialog(page).locator('input, select, textarea').count(), 0);
    for (const key of ['Tab', 'Shift+Tab', 'Tab', 'Shift+Tab']) {
      await page.keyboard.press(key); await focused(close(page));
    }
    await page.mouse.click(3, 3);
    assert.equal(await dialog(page).count(), 1);
    await page.keyboard.press('Tab'); await modalContainsFocus(page);
    // Реальний click по навігації потрапляє у backdrop, а не у сторінку позаду.
    const link = page.locator('.panel-navigation a').first();
    const box = await link.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press('Tab'); await modalContainsFocus(page);
    // Навіть помилкова програмна активація позаду не переводить фокус із modal.
    await link.evaluate(element => element.click()); await modalContainsFocus(page);
    await page.keyboard.press('Escape'); await closed(page);
    await page.keyboard.press('Enter'); await focused(close(page));
    await close(page).click(); await closed(page);
    await page.keyboard.press('Space'); await focused(close(page));
    await page.keyboard.press('Enter'); await closed(page);
    await page.keyboard.press('Tab');
    await focused(page.getByRole('separator', { name: 'Нейромережа', exact: true }));
  });

  await t.test('production: повний keyboard-only шлях у двох темах, desktop і narrow, усі панелі та scroll', async t => {
    for (const theme of ['light', 'dark']) {
      for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
        const page = await open(t);
        await page.setViewportSize(viewport);
        // Увесь сценарій після завантаження — лише натискання клавіш, без focus()/click().
        for (const [, name] of panels) {
          await page.keyboard.press('Tab'); await visibleFocus(nav(page, name));
        }
        await page.keyboard.press('Tab');
        await focused(page.locator('.header-menu > summary').first());
        await page.keyboard.press('Enter');await page.keyboard.press('Tab');
        await focused(page.getByRole('combobox', { name: 'Тема', exact: true }));
        await page.keyboard.press(theme === 'dark' ? 'End' : 'Home');
        if (theme === 'light') await page.keyboard.press('ArrowDown');
        for (const [id, name] of panels) {
          await tabTo(page, nav(page, name)); await page.keyboard.press('Enter');
          const panel = page.locator(`#${id}-panel`);
          await page.waitForFunction(id => document.activeElement?.id === `${id}-panel`, id);
          await settle(page);
          assert.equal(await panel.evaluate(element => element === document.activeElement), true, `Перехід до ${id}: ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 180))}`);
          await visibleFocus(panel);
          const box = await panel.boundingBox();
          assert.ok(box.y >= 0 && box.y + box.height <= viewport.height + 1,JSON.stringify({id,viewport,box,scroll:await page.evaluate(()=>({y:scrollY,height:document.documentElement.scrollHeight}))}));
        }
        if (viewport.width < 960) assert.ok(await page.evaluate(() => scrollY > 0));
        await artifact(page, `focus-${theme}-panel-${viewport.width}.png`);
        await tabTo(page, nav(page, 'Нейромережа')); await page.keyboard.press('Enter');
        await page.keyboard.press('Tab'); await visibleFocus(opener(page));
        await page.keyboard.press('Enter'); await visibleFocus(close(page));
        for (const key of ['Tab', 'Shift+Tab', 'Tab']) { await page.keyboard.press(key); await modalContainsFocus(page); }
        await artifact(page, `focus-${theme}-dialog-${viewport.width}.png`);
        await page.keyboard.press('Escape'); await visibleFocus(opener(page));
        await page.keyboard.press('Space'); await page.keyboard.press('Enter'); await closed(page);
        assert.equal(new URL(page.url()).hash, '');
      }
    }
  });

  await t.test('production: дві теми, narrow/low viewport, фокус і доступна кнопка закриття', async t => {
    const page = await open(t);
    for (const theme of ['light', 'dark']) {
      await chooseTheme(page,theme);
      for (const viewport of [{ width: 1366, height: 768 }, { width: 320, height: 640 }, { width: 960, height: 360 }, { width: 320, height: 240 }]) {
        await page.setViewportSize(viewport); await settle(page);
        await opener(page).press('Enter'); await visibleFocus(close(page));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        assert.equal(await dialog(page).evaluate(element => element.scrollWidth > element.clientWidth), false);
        const box = await close(page).boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height);
        assert.equal(await close(page).evaluate(element => {
          const box = element.getBoundingClientRect();
          return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
        }), true);
        await artifact(page, `focus-${theme}-dialog-${viewport.width}x${viewport.height}.png`);
        await page.keyboard.press('Escape'); await closed(page);
      }
    }
  });

  await t.test('fixture: кілька Tab-елементів, звичайний текст, динамічний hidden і fallback opener', async t => {
    const page = await open(t, fixture);
    for (const mode of ['visible', 'hidden', 'removed']) {
      await page.evaluate(() => { window.__inspector = window.__fixture.mountInspectorFixture(false); });
      const launch = page.getByRole('button', { name: 'Відкрити тестовий інспектор', exact: true });
      await launch.click(); await focused(close(page));
      const input = page.getByRole('textbox', { name: 'Тестовий текст', exact: true });
      const link = page.getByRole('link', { name: 'Тестове посилання', exact: true });
      const finish = page.getByRole('button', { name: 'Завершити перегляд', exact: true });
      await page.keyboard.press('Tab'); await focused(input);
      await page.keyboard.type('first'); await page.keyboard.press('Control+A'); await page.keyboard.type('next');
      assert.equal(await input.inputValue(), 'next');
      await page.keyboard.press('Tab'); await focused(link);
      await page.keyboard.press('Tab'); await focused(finish);
      await page.keyboard.press('Tab'); await focused(close(page));
      for (const target of [finish, link, input, close(page)]) { await page.keyboard.press('Shift+Tab'); await focused(target); }
      // Перелік меж Tab обчислюється заново, коли вміст змінюється.
      await finish.evaluate(element => { element.hidden = true; });
      await page.keyboard.press('Shift+Tab'); await focused(link);
      await page.keyboard.press('Tab'); await focused(close(page));
      if (mode === 'hidden') await page.evaluate(() => window.__inspector.hideOpener());
      if (mode === 'removed') await page.evaluate(() => window.__inspector.removeOpener());
      await page.keyboard.press('Escape');
      await closed(page, mode === 'visible' ? launch : page.locator('#fixture-fallback'));
      await page.evaluate(() => window.__inspector.unmount());
    }
    // Продуктова fallback-ціль перевіряється окремо від тестового заголовка.
    await opener(page).click();
    await page.locator('.inspector-opener').evaluate(element => { element.style.visibility = 'hidden'; });
    await page.keyboard.press('Escape'); await closed(page, page.locator('#network-panel'));
  });

  await t.test('fixture: snapshot/selection/чернетка/history/ревізії/epoch/layout, redo й Worker незмінні', async t => {
    const page = await open(t, fixture);
    await page.getByRole('separator', { name: 'Функції', exact: true }).press('ArrowRight');
    const before = await snapshot(page);
    assert.equal(before.session.numericDraft.text, '1e-'); assert.equal(before.history.redoDepth, 1);
    assert.equal(before.session.selectedEntityId, before.document.entities[0].id);
    const worker = page.workers()[0];
    const traffic = await page.evaluate(() => window.__workerTraffic);
    async function interactions() {
      await page.evaluate(() => window.__fixture.checkpoint());
      const notifications = await page.evaluate(() => window.__fixture.notifications());
      for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport);
        for (const [id, name] of panels) { await nav(page, name).press('Enter'); await focused(page.locator(`#${id}-panel`)); }
        for (let cycle = 0; cycle < 3; cycle++) {
          await opener(page).press('Enter'); await page.keyboard.press('Tab');
          await page.keyboard.press(cycle % 2 ? 'Enter' : 'Escape'); await closed(page);
        }
      }
      assert.equal(await page.evaluate(() => window.__fixture.unchanged()), true);
      assert.equal(await page.evaluate(() => window.__fixture.notifications()), notifications);
      assert.equal(page.workers()[0], worker);
      assert.deepEqual(await page.evaluate(() => window.__workerTraffic), traffic);
    }
    await interactions(); assert.deepEqual(await snapshot(page), before);
    assert.equal(await page.evaluate(() => window.__fixture.store.redo()), true);
    assert.equal((await snapshot(page)).document.entities[0].value, 9);
    await page.evaluate(() => {
      const store = window.__fixture.store; store.undo();
      const id = store.getSnapshot().document.entities[0].id;
      store.setNumericDraft(id, '1e-'); store.beginTransaction();
      store.updateTransaction({ type: 'set-values', values: [{ id, value: 4 }] });
      store.setNumericDraft(id, '2e-');
    });
    await interactions();
    assert.equal((await snapshot(page)).history.transactionActive, true);
    await page.evaluate(() => window.__fixture.store.cancelTransaction());
    assert.deepEqual(await snapshot(page).then(value => [value.document, value.session, value.workspace, value.history]),
      [before.document, before.session, before.workspace, before.history]);
  });

  await t.test('fixture: повторні StrictMode mount/unmount відкритого dialog та всього App знімають modal/scroll lock', async t => {
    const page = await open(t, fixture);
    for (let cycle = 0; cycle < 3; cycle++) {
      await page.evaluate(() => { window.__inspector = window.__fixture.mountInspectorFixture(false); });
      const launch = page.getByRole('button', { name: 'Відкрити тестовий інспектор', exact: true });
      await launch.click(); await focused(close(page));
      await page.evaluate(() => window.__inspector.dismiss()); await closed(page, launch);
      await launch.click(); await page.evaluate(() => window.__inspector.unmount());
      assert.equal(await page.locator('dialog:modal').count(), 0);
      await nav(page, 'Функції').press('Enter'); await focused(page.locator('#functions-panel'));
      await opener(page).click(); await focused(close(page));
      await page.evaluate(() => window.__fixture.unmount());
      assert.equal(await page.locator('dialog:modal').count(), 0);
      assert.notEqual(await page.locator('html').evaluate(element => getComputedStyle(element).overflowY), 'hidden');
      assert.equal(await page.evaluate(() => window.__fixture.subscriptions()), 0);
      await page.waitForFunction(() => window.__workerTraffic.every(record => record.terminated));
      // Відкритий dialog не лишає обробника Escape чи Tab після unmount.
      await page.keyboard.press('Escape'); await page.keyboard.press('Tab');
      await page.evaluate(() => window.__fixture.mount()); await waitForPong(page);
      // P7 playback added one owner to the eight workspace/file/session/feature
      // subscriptions; all nine must still disappear on every unmount above.
      assert.equal(await page.evaluate(() => window.__fixture.subscriptions()), 9);
      await nav(page, 'Нейромережа').press('Enter'); await page.keyboard.press('Tab'); await focused(opener(page));
    }
  });

  await t.test('fixture: довгий довільний вміст прокручується, остання дія й sticky close доступні в обох темах', async t => {
    const page = await open(t, fixture);
    await page.setViewportSize({ width: 320, height: 240 });
    for (const theme of ['light', 'dark']) {
      await chooseTheme(page,theme);
      await page.evaluate(() => { window.__inspector = window.__fixture.mountInspectorFixture(true); });
      await page.getByRole('button', { name: 'Відкрити тестовий інспектор', exact: true }).press('Enter');
      await visibleFocus(close(page));
      await artifact(page, `focus-${theme}-long-start.png`);
      for (let index = 0; index < 3; index++) await page.keyboard.press('Tab');
      await focused(page.getByRole('button', { name: 'Завершити перегляд', exact: true }));
      assert.ok(await page.locator('dialog').evaluate(element => element.scrollTop > 0));
      assert.equal(await page.locator('dialog').evaluate(element => element.scrollWidth > element.clientWidth), false);
      const box = await close(page).boundingBox(); assert.ok(box.y >= 0 && box.y + box.height <= 240);
      await artifact(page, `focus-${theme}-long-end.png`);
      for (const target of [page.getByRole('link', { name: 'Тестове посилання', exact: true }),
        page.getByRole('textbox', { name: 'Тестовий текст', exact: true })]) {
        await page.keyboard.press('Shift+Tab'); await focused(target);
        assert.equal(await target.evaluate(element => {
          const box = element.getBoundingClientRect();
          return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
        }), true, 'Сфокусований вміст не перекритий sticky-заголовком');
      }
      await close(page).click();
      await closed(page, page.getByRole('button', { name: 'Відкрити тестовий інспектор', exact: true }));
      await page.evaluate(() => window.__inspector.unmount());
    }
  });
});
